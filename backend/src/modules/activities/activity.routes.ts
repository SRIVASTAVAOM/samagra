/**
 * Activity calendar and photos (/api/v1/activities), for the web panel and the mobile app.
 * Super Admin must have turned the module on; limited admins need the "/academics/activity" menu.
 *
 *   GET    /context             role, activity types, photo limit, classes
 *   GET    /?from&to            activities this person may see
 *   GET    /:id                 one activity with its photos
 *   POST   / · PUT /:id · DELETE /:id · POST /bulk      admin
 *   POST   /:id/photos          one photo (field "photo"): admin, or a teacher when the activity allows it
 *   PATCH  /photos/:photoId     caption and "show on website": admin
 *   DELETE /photos/:photoId     admin, or the teacher who uploaded it
 */
import crypto from 'crypto';
import { NextFunction, Request, Response, Router } from 'express';
import multer from 'multer';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { enforceTenantScope } from '../../middlewares/scope.middleware';
import type { AuthenticatedRequest } from '../../types/auth.types';
import { CloudinaryService } from '../../services/cloudinary.service';
import { validateUploadedFile } from '../../utils/fileValidation';
import { AppError, badRequest, conflict, Db, feeErrorHandler, feePool as pool, h, many, notFound, ok, one, withTx } from '../fees/fee.lib';
import {
  Activity, activityBody, ActivityInput, ACTIVITY_TYPES, bulkBody, canDeletePhoto, canUpload, findActivity, idParam, listActivities,
  MAX_PHOTOS, photoBody, rangeQuery, readBulk, User, userOf,
} from './activity.lib';
import { popupUpdateBody, toAdminPopup } from './popup.helpers';

const router = Router();
router.use(authenticateToken, requireRole(['ADMIN', 'TEACHER', 'STUDENT']));
const adminOnly = requireRole(['ADMIN']);

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const readPhoto = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }).single('photo');
const photoFile = (req: Request, res: Response, next: NextFunction) => readPhoto(req, res, (err: unknown) => {
  if (!err) return next();
  next(badRequest('BAD_PHOTO', (err as { code?: string }).code === 'LIMIT_FILE_SIZE' ? 'The photo must be 5 MB or less' : 'Could not read the photo'));
});

const CLASSES = 'SELECT id, name FROM classes WHERE school_id = $1 AND is_active ORDER BY sort_order NULLS LAST, name';
const PHOTO = 'id, url, caption, on_website, uploaded_by, uploaded_by_name, created_at';

const nameOf = async (db: Db, u: User): Promise<string> => {
  const r = await one<{ name: string | null }>(db, `
    SELECT COALESCE((SELECT full_name FROM admin_user_profiles WHERE user_id = $1),
                    (SELECT TRIM(CONCAT(first_name, ' ', last_name)) FROM staff_profiles WHERE user_id = $1)) AS name`, [u.userId]);
  return (r?.name || u.identifier).slice(0, 150);
};

const need = async (db: Db, u: User, id: number): Promise<Activity> => {
  const a = await findActivity(db, u, id);
  if (!a) throw notFound('Activity');
  return a;
};

interface PhotoRow { id: number; url: string; caption: string | null; on_website: boolean; uploaded_by: string | null; uploaded_by_name: string | null; created_at: string }
/** The uploader's user id stays on the server; the screen only needs to know if the photo can be deleted. */
const photoView = (u: User, { uploaded_by, ...p }: PhotoRow) => ({ ...p, can_delete: canDeletePhoto(u, uploaded_by) });

router.get('/context', h(async (req, res) => {
  const u = userOf(req);
  ok(res, { role: u.role, types: ACTIVITY_TYPES, max_photos: MAX_PHOTOS, classes: u.role === 'STUDENT' ? [] : await many(pool, CLASSES, [u.schoolId]) });
}));

/** Admin gallery overview: all activity photos for the authenticated school (with on_website status). */
router.get('/photos', adminOnly, enforceTenantScope(), h(async (req, res) => {
  const schoolId = req.user!.schoolId;
  const rows = await many(pool, `
    SELECT p.id, p.activity_id, a.name AS activity_name, a.type AS activity_type,
           a.start_date, a.end_date, p.url, p.caption, p.on_website, p.uploaded_by_name, p.created_at
      FROM activity_photos p
      JOIN school_activities a ON a.id = p.activity_id
     WHERE a.school_id = $1
     ORDER BY a.start_date DESC, p.id DESC`, [schoolId]);
  ok(res, rows);
}));

// ---------------------------------------------------------------------------
// Website popup banner (admin, scoped to authenticated school)
// ---------------------------------------------------------------------------
router.get('/popup', adminOnly, enforceTenantScope(), h(async (req, res) => {
  const schoolId = req.user!.schoolId;
  const row = await one<{ popup_config: Record<string, unknown> | null }>(
    pool,
    'SELECT popup_config FROM schools WHERE id = $1 LIMIT 1',
    [schoolId]
  );
  ok(res, toAdminPopup(row?.popup_config));
}));

router.put('/popup', adminOnly, enforceTenantScope(), h(async (req, res) => {
  const schoolId = req.user!.schoolId;
  const b = popupUpdateBody.parse(req.body ?? {});
  const patch = {
    enabled: b.enabled,
    title: b.title,
    session_label: b.session_label,
    phone: b.phone,
    cta_text: b.cta_text,
    cta_href: b.cta_href,
    expires_at: b.expires_at,
    updated_at: new Date().toISOString(),
  };
  // Atomically merge text/toggle fields so concurrent image uploads are never wiped.
  const row = await one<{ popup_config: Record<string, unknown> | null }>(
    pool,
    `UPDATE schools
        SET popup_config = COALESCE(popup_config, '{}'::jsonb) || $2::jsonb
      WHERE id = $1
      RETURNING popup_config`,
    [schoolId, JSON.stringify(patch)]
  );
  if (!row) throw notFound('School');
  ok(res, toAdminPopup(row.popup_config));
}));

router.post('/popup/image', adminOnly, enforceTenantScope(), photoFile, h(async (req, res) => {
  const u = userOf(req);
  const file = (req as unknown as { file?: { buffer: Buffer; originalname: string; mimetype: string } }).file;
  if (!file) throw badRequest('NO_PHOTO', 'Choose an image');
  const v = validateUploadedFile({
    buffer: file.buffer,
    fileName: file.originalname,
    allowedMimes: PHOTO_TYPES,
    declaredMime: file.mimetype,
  });
  if (!v.valid) throw badRequest('BAD_PHOTO', v.error);

  const up = await CloudinaryService.uploadPhoto(file.buffer, {
    fileName: file.originalname,
    mimeType: v.verifiedMime,
    userId: u.userId,
    subfolder: 'popups',
  });

  const patch = {
    image_url: up.secureUrl || up.url,
    image_public_id: up.publicId,
    updated_at: new Date().toISOString(),
  };

  let result: { updated: Record<string, unknown> | null; oldPublicId: string | null };
  try {
    result = await withTx(async (c) => {
      const existing = await one<{ popup_config: Record<string, unknown> | null }>(
        c,
        'SELECT popup_config FROM schools WHERE id = $1 FOR UPDATE',
        [u.schoolId]
      );
      if (!existing) throw notFound('School');
      const oldPublicId = typeof existing.popup_config?.image_public_id === 'string'
        ? existing.popup_config.image_public_id
        : null;
      const updated = await one<{ popup_config: Record<string, unknown> | null }>(
        c,
        `UPDATE schools
            SET popup_config = COALESCE(popup_config, '{}'::jsonb) || $2::jsonb
          WHERE id = $1
          RETURNING popup_config`,
        [u.schoolId, JSON.stringify(patch)]
      );
      return { updated: updated?.popup_config ?? null, oldPublicId };
    });
  } catch (e) {
    try {
      await CloudinaryService.deletePhoto(up.publicId);
    } catch (cleanupErr) {
      console.warn('[popup/image] Failed to clean up new Cloudinary asset:', (cleanupErr as Error)?.message);
    }
    throw e;
  }

  if (result.oldPublicId && result.oldPublicId !== up.publicId) {
    try {
      await CloudinaryService.deletePhoto(result.oldPublicId);
    } catch (cleanupErr) {
      console.warn('[popup/image] Failed to delete previous Cloudinary asset:', (cleanupErr as Error)?.message);
    }
  }

  ok(res, toAdminPopup(result.updated));
}));

router.delete('/popup/image', adminOnly, enforceTenantScope(), h(async (req, res) => {
  const schoolId = req.user!.schoolId;
  const patch = {
    image_url: null,
    image_public_id: null,
    updated_at: new Date().toISOString(),
  };

  const result = await withTx(async (c) => {
    const existing = await one<{ popup_config: Record<string, unknown> | null }>(
      c,
      'SELECT popup_config FROM schools WHERE id = $1 FOR UPDATE',
      [schoolId]
    );
    if (!existing) throw notFound('School');
    const oldPublicId = typeof existing.popup_config?.image_public_id === 'string'
      ? existing.popup_config.image_public_id
      : null;
    const updated = await one<{ popup_config: Record<string, unknown> | null }>(
      c,
      `UPDATE schools
          SET popup_config = COALESCE(popup_config, '{}'::jsonb) || $2::jsonb
        WHERE id = $1
        RETURNING popup_config`,
      [schoolId, JSON.stringify(patch)]
    );
    return { updated: updated?.popup_config ?? null, oldPublicId };
  });

  if (result.oldPublicId) {
    try {
      await CloudinaryService.deletePhoto(result.oldPublicId);
    } catch (cleanupErr) {
      console.warn('[popup/image] Failed to delete removed Cloudinary asset:', (cleanupErr as Error)?.message);
    }
  }

  ok(res, toAdminPopup(result.updated));
}));

router.get('/', h(async (req, res) => {
  const u = userOf(req), q = rangeQuery.parse(req.query);
  ok(res, await listActivities(pool, u, q.from, q.to));
}));

router.get('/:id', h(async (req, res) => {
  const u = userOf(req), a = await need(pool, u, idParam.parse(req.params.id));
  const photos = await many<PhotoRow>(pool, `SELECT ${PHOTO} FROM activity_photos WHERE activity_id = $1 ORDER BY id`, [a.id]);
  ok(res, { ...a, can_upload: canUpload(u, a), photos: photos.map((p) => photoView(u, p)) });
}));

// ---------------------------------------------------------------------------
// Calendar entries (admin)
// ---------------------------------------------------------------------------
async function setClasses(db: Db, u: User, id: number, classIds: string[]) {
  await db.query('DELETE FROM activity_classes WHERE activity_id = $1', [id]);
  if (!classIds.length) return;
  const r = await db.query('INSERT INTO activity_classes (activity_id, class_id) SELECT $1::bigint, id FROM classes WHERE school_id = $2 AND id = ANY($3::uuid[])', [id, u.schoolId, classIds]);
  if (r.rowCount !== classIds.length) throw notFound('Class');
}
async function insertActivity(db: Db, u: User, b: ActivityInput): Promise<number> {
  const r = await one<{ id: number }>(db, `
    INSERT INTO school_activities (school_id, name, type, start_date, end_date, details, whole_school, student_view, teacher_view, teacher_upload, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
  [u.schoolId, b.name, b.type, b.start_date, b.end_date, b.details || null, b.whole_school, b.student_view, b.teacher_view, b.teacher_upload, u.userId]);
  await setClasses(db, u, r!.id, b.class_ids);
  return r!.id;
}

router.post('/', adminOnly, h(async (req, res) => {
  const u = userOf(req), b = activityBody.parse(req.body);
  const id = await withTx((c) => insertActivity(c, u, b));
  ok(res, await need(pool, u, id), 201);
}));

/** The whole file is saved, or nothing when any row has a mistake. */
router.post('/bulk', adminOnly, h(async (req, res) => {
  const u = userOf(req), { rows } = bulkBody.parse(req.body);
  const [classes, existing] = await Promise.all([
    many<{ id: string; name: string }>(pool, CLASSES, [u.schoolId]),
    many<{ name: string; start_date: string }>(pool, 'SELECT name, start_date FROM school_activities WHERE school_id = $1', [u.schoolId]),
  ]);
  const { items, errors } = readBulk(rows, classes, existing);
  if (errors.length) throw badRequest('BAD_ROWS', `${errors.length} row(s) need correction. Nothing was saved.`, errors);
  await withTx(async (c) => { for (const b of items) await insertActivity(c, u, b); });
  ok(res, { added: items.length }, 201);
}));

router.put('/:id', adminOnly, h(async (req, res) => {
  const u = userOf(req), id = idParam.parse(req.params.id), b = activityBody.parse(req.body);
  await withTx(async (c) => {
    const r = await c.query(`
      UPDATE school_activities SET name = $3, type = $4, start_date = $5, end_date = $6, details = $7, whole_school = $8,
             student_view = $9, teacher_view = $10, teacher_upload = $11, updated_at = now()
       WHERE id = $1 AND school_id = $2`,
    [id, u.schoolId, b.name, b.type, b.start_date, b.end_date, b.details || null, b.whole_school, b.student_view, b.teacher_view, b.teacher_upload]);
    if (!r.rowCount) throw notFound('Activity');
    await setClasses(c, u, id, b.class_ids);
  });
  ok(res, await need(pool, u, id));
}));

router.delete('/:id', adminOnly, h(async (req, res) => {
  const u = userOf(req), id = idParam.parse(req.params.id);
  const files = await withTx(async (c) => {
    if (!(await one(c, 'SELECT id FROM school_activities WHERE id = $1 AND school_id = $2 FOR UPDATE', [id, u.schoolId]))) throw notFound('Activity');
    const photos = await many<{ public_id: string }>(c, 'SELECT public_id FROM activity_photos WHERE activity_id = $1', [id]);
    await c.query('DELETE FROM school_activities WHERE id = $1', [id]);
    return photos;
  });
  await Promise.all(files.map((f) => CloudinaryService.deletePhoto(f.public_id)));
  ok(res, { deleted: true });
}));

// ---------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------
const full = () => conflict('PHOTO_LIMIT', `An activity can have up to ${MAX_PHOTOS} photos`);

/** Checked before the file is read, so a person without permission cannot send files. */
const mayUpload = async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const u = userOf(req as AuthenticatedRequest), a = await need(pool, u, idParam.parse(req.params.id));
    if (!canUpload(u, a)) throw new AppError(403, 'NO_UPLOAD', 'Photo upload is not allowed for this activity');
    if (a.photo_count >= MAX_PHOTOS) throw full();
    next();
  } catch (e) { next(e); }
};

router.post('/:id/photos', mayUpload, photoFile, h(async (req, res) => {
  const u = userOf(req), id = idParam.parse(req.params.id);
  const file = (req as unknown as { file?: { buffer: Buffer; originalname: string; mimetype: string } }).file;
  if (!file) throw badRequest('NO_PHOTO', 'Choose a photo');
  const v = validateUploadedFile({ buffer: file.buffer, fileName: file.originalname, allowedMimes: PHOTO_TYPES, declaredMime: file.mimetype });
  if (!v.valid) throw badRequest('BAD_PHOTO', v.error);
  const up = await CloudinaryService.uploadPhoto(file.buffer, { fileName: crypto.randomUUID(), mimeType: v.verifiedMime, userId: u.userId, subfolder: 'activities' });
  try {
    const row = await withTx(async (c) => {
      // One photo at a time for an activity, so two people uploading together cannot cross the limit
      await one(c, 'SELECT id FROM school_activities WHERE id = $1 AND school_id = $2 FOR UPDATE', [id, u.schoolId]);
      const a = await need(c, u, id);
      if (!canUpload(u, a)) throw new AppError(403, 'NO_UPLOAD', 'Photo upload is not allowed for this activity');
      if (a.photo_count >= MAX_PHOTOS) throw full();
      return one<PhotoRow>(c, `INSERT INTO activity_photos (activity_id, url, public_id, uploaded_by, uploaded_by_name) VALUES ($1, $2, $3, $4, $5) RETURNING ${PHOTO}`,
        [id, up.secureUrl, up.publicId, u.userId, await nameOf(c, u)]);
    });
    ok(res, photoView(u, row!), 201);
  } catch (e) {
    await CloudinaryService.deletePhoto(up.publicId);
    throw e;
  }
}));

router.patch('/photos/:photoId', adminOnly, enforceTenantScope(), h(async (req, res) => {
  const u = userOf(req), id = idParam.parse(req.params.photoId), b = photoBody.parse(req.body);
  const row = await one<PhotoRow>(pool, `
    UPDATE activity_photos p SET caption = CASE WHEN $3 THEN $4 ELSE caption END, on_website = COALESCE($5, on_website)
     WHERE p.id = $1 AND EXISTS (SELECT 1 FROM school_activities a WHERE a.id = p.activity_id AND a.school_id = $2)
    RETURNING ${PHOTO}`,
  [id, u.schoolId, b.caption !== undefined, b.caption || null, b.on_website ?? null]);
  if (!row) throw notFound('Photo');
  ok(res, photoView(u, row));
}));

router.delete('/photos/:photoId', enforceTenantScope(), h(async (req, res) => {
  const u = userOf(req), id = idParam.parse(req.params.photoId);
  const p = await one<{ public_id: string; uploaded_by: string | null }>(pool, `
    SELECT p.public_id, p.uploaded_by FROM activity_photos p JOIN school_activities a ON a.id = p.activity_id
     WHERE p.id = $1 AND a.school_id = $2`, [id, u.schoolId]);
  if (!p) throw notFound('Photo');
  if (!canDeletePhoto(u, p.uploaded_by)) throw new AppError(403, 'NOT_YOURS', 'You can delete only the photos you uploaded');
  await pool.query('DELETE FROM activity_photos WHERE id = $1', [id]);
  await CloudinaryService.deletePhoto(p.public_id);
  ok(res, { deleted: true });
}));

router.use(feeErrorHandler);
export default router;
