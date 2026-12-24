/**
 * Daily Expense for the school office (/api/v1/expenses). Admin only; limited admins need the "/expenses" menu,
 * and Super Admin must have turned the module on.
 *
 *   GET  /context               school name and address (voucher), today's date, heads, buses
 *   POST /heads · POST /heads/common · PUT /heads/:id
 *   GET  /?from&to&headId       entries with day and head totals
 *   POST /                      new entry, always dated today
 *   PUT  /:id                   edit, only today's entry, reason needed
 *   POST /:id/cancel            cancel, reason needed
 *   GET  /:id/history           edits and cancel
 *   POST /bill                  upload a bill photo (field "photo")
 */
import { NextFunction, Request, Response, Router } from 'express';
import multer from 'multer';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { CloudinaryService } from '../../services/cloudinary.service';
import { validateUploadedFile } from '../../utils/fileValidation';
import { badRequest, conflict, Db, feeErrorHandler, feePool as pool, h, many, notFound, ok, one, today, withTx } from '../fees/fee.lib';
import { cancelBody, COMMON_HEADS, editBlock, editBody, expenseBody, headBody, idParam, rangeQuery, rowById, rowsBetween, summarize, User, userOf } from './expense.lib';

const router = Router();
router.use(authenticateToken, requireRole(['ADMIN']));

const HEADS = 'SELECT id, name, for_bus, is_active FROM expense_heads WHERE school_id = $1 ORDER BY is_active DESC, lower(name)';

const nameOf = async (db: Db, u: User): Promise<string> =>
  (await one<{ full_name: string }>(db, 'SELECT full_name FROM admin_user_profiles WHERE user_id = $1', [u.userId]))?.full_name ?? u.identifier;

/** The head must be in use (or be the one already on the entry); the bus must be the school's and is kept only for a bus head. */
async function checkRefs(db: Db, u: User, headId: number, busId: number | null | undefined, oldHeadId?: number): Promise<number | null> {
  const head = await one<{ for_bus: boolean; is_active: boolean }>(db, 'SELECT for_bus, is_active FROM expense_heads WHERE id = $1 AND school_id = $2', [headId, u.schoolId]);
  if (!head) throw notFound('Head');
  if (!head.is_active && headId !== oldHeadId) throw badRequest('HEAD_OFF', 'This head is not in use now');
  if (!head.for_bus || !busId) return null;
  if (!(await one(db, 'SELECT id FROM buses WHERE id = $1 AND school_id = $2', [busId, u.schoolId]))) throw notFound('Bus');
  return busId;
}

router.get('/context', h(async (req, res) => {
  const u = userOf(req);
  const [school, heads, buses] = await Promise.all([
    one(pool, 'SELECT name, address, contact_phone AS phone FROM schools WHERE id = $1', [u.schoolId]),
    many(pool, HEADS, [u.schoolId]),
    many(pool, 'SELECT id, bus_no FROM buses WHERE school_id = $1 ORDER BY bus_no', [u.schoolId]),
  ]);
  ok(res, { today: today(), school, heads, buses });
}));

// ---------------------------------------------------------------------------
// Heads
// ---------------------------------------------------------------------------
const checkHeadName = async (u: User, name: string, exceptId = 0) => {
  if (await one(pool, 'SELECT id FROM expense_heads WHERE school_id = $1 AND lower(name) = lower($2) AND id <> $3', [u.schoolId, name, exceptId])) {
    throw conflict('HEAD_EXISTS', `"${name}" is already in the list`);
  }
};
router.post('/heads', h(async (req, res) => {
  const u = userOf(req), b = headBody.parse(req.body);
  await checkHeadName(u, b.name);
  ok(res, await one(pool, 'INSERT INTO expense_heads (school_id, name, for_bus) VALUES ($1, $2, $3) RETURNING id, name, for_bus, is_active', [u.schoolId, b.name, b.for_bus]), 201);
}));
router.post('/heads/common', h(async (req, res) => {
  const u = userOf(req);
  for (const c of COMMON_HEADS) {
    await pool.query('INSERT INTO expense_heads (school_id, name, for_bus) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [u.schoolId, c.name, c.for_bus]);
  }
  ok(res, await many(pool, HEADS, [u.schoolId]), 201);
}));
router.put('/heads/:id', h(async (req, res) => {
  const u = userOf(req), id = idParam.parse(req.params.id), b = headBody.parse(req.body);
  await checkHeadName(u, b.name, id);
  const r = await one(pool, 'UPDATE expense_heads SET name = $3, for_bus = $4, is_active = $5 WHERE id = $1 AND school_id = $2 RETURNING id, name, for_bus, is_active', [id, u.schoolId, b.name, b.for_bus, b.is_active]);
  if (!r) throw notFound('Head');
  ok(res, r);
}));

// ---------------------------------------------------------------------------
// Bill photo
// ---------------------------------------------------------------------------
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const readPhoto = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }).single('photo');
const photo = (req: Request, res: Response, next: NextFunction) => readPhoto(req, res, (err: unknown) => {
  if (!err) return next();
  next(badRequest('BAD_PHOTO', (err as { code?: string }).code === 'LIMIT_FILE_SIZE' ? 'The photo must be 5 MB or less' : 'Could not read the photo'));
});
router.post('/bill', photo, h(async (req, res) => {
  const u = userOf(req), file = (req as unknown as { file?: { buffer: Buffer; originalname: string; mimetype: string } }).file;
  if (!file) throw badRequest('NO_PHOTO', 'Choose a photo');
  const v = validateUploadedFile({ buffer: file.buffer, fileName: file.originalname, allowedMimes: PHOTO_TYPES, declaredMime: file.mimetype });
  if (!v.valid) throw badRequest('BAD_PHOTO', v.error);
  const up = await CloudinaryService.uploadPhoto(file.buffer, { fileName: v.safeFileName, mimeType: v.verifiedMime, userId: u.userId, subfolder: 'expense_bills' });
  ok(res, { url: up.secureUrl }, 201);
}));

// ---------------------------------------------------------------------------
// Entries
// ---------------------------------------------------------------------------
router.get('/', h(async (req, res) => {
  const u = userOf(req), q = rangeQuery.parse(req.query);
  const rows = await rowsBetween(pool, u.schoolId, q.from, q.to, q.headId);
  ok(res, { from: q.from, to: q.to, today: today(), ...summarize(rows), rows });
}));

router.post('/', h(async (req, res) => {
  const u = userOf(req), b = expenseBody.parse(req.body);
  const id = await withTx(async (c) => {
    const busId = await checkRefs(c, u, b.head_id, b.bus_id);
    // One voucher number at a time for a school
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`expense-voucher:${u.schoolId}`]);
    const r = await one<{ id: number }>(c, `
      INSERT INTO expenses (school_id, voucher_no, expense_date, head_id, bus_id, detail, paid_to, amount, bill_url, created_by, created_by_name)
      SELECT $1::uuid, COALESCE(MAX(voucher_no), 0) + 1, $2::date, $3::bigint, $4::bigint, $5::varchar, $6::varchar, $7::numeric, $8::text, $9::uuid, $10::varchar
        FROM expenses WHERE school_id = $1::uuid
      RETURNING id`,
    [u.schoolId, today(), b.head_id, busId, b.detail, b.paid_to || null, b.amount, b.bill_url || null, u.userId, await nameOf(c, u)]);
    return r!.id;
  });
  ok(res, await rowById(pool, u.schoolId, id), 201);
}));

const lockEntry = async (db: Db, u: User, id: number) => {
  if (!(await one(db, 'SELECT id FROM expenses WHERE id = $1 AND school_id = $2 FOR UPDATE', [id, u.schoolId]))) throw notFound('Entry');
  return (await rowById(db, u.schoolId, id))!;
};
const log = async (db: Db, u: User, id: number, action: 'EDIT' | 'CANCEL', reason: string, old: unknown) =>
  db.query('INSERT INTO expense_logs (expense_id, action, reason, old_values, user_id, user_name) VALUES ($1, $2, $3, $4::jsonb, $5, $6)',
    [id, action, reason, old ? JSON.stringify(old) : null, u.userId, await nameOf(db, u)]);

router.put('/:id', h(async (req, res) => {
  const u = userOf(req), id = idParam.parse(req.params.id), b = editBody.parse(req.body);
  await withTx(async (c) => {
    const old = await lockEntry(c, u, id);
    const block = editBlock(old, today());
    if (block) throw conflict('NOT_EDITABLE', block);
    const busId = await checkRefs(c, u, b.head_id, b.bus_id, old.head_id);
    await c.query('UPDATE expenses SET head_id = $2, bus_id = $3, detail = $4, paid_to = $5, amount = $6, bill_url = $7, updated_at = now() WHERE id = $1',
      [id, b.head_id, busId, b.detail, b.paid_to || null, b.amount, b.bill_url || null]);
    await log(c, u, id, 'EDIT', b.reason, { head: old.head, bus_no: old.bus_no, detail: old.detail, paid_to: old.paid_to, amount: old.amount, bill_url: old.bill_url });
  });
  ok(res, await rowById(pool, u.schoolId, id));
}));

router.post('/:id/cancel', h(async (req, res) => {
  const u = userOf(req), id = idParam.parse(req.params.id), b = cancelBody.parse(req.body);
  await withTx(async (c) => {
    if ((await lockEntry(c, u, id)).is_cancelled) throw conflict('CANCELLED', 'This entry is already cancelled');
    await c.query('UPDATE expenses SET is_cancelled = TRUE, updated_at = now() WHERE id = $1', [id]);
    await log(c, u, id, 'CANCEL', b.reason, null);
  });
  ok(res, await rowById(pool, u.schoolId, id));
}));

router.get('/:id/history', h(async (req, res) => {
  const u = userOf(req), id = idParam.parse(req.params.id);
  ok(res, await many(pool, `
    SELECT l.id, l.action, l.reason, l.old_values, l.user_name, l.created_at
      FROM expense_logs l JOIN expenses e ON e.id = l.expense_id
     WHERE l.expense_id = $1 AND e.school_id = $2 ORDER BY l.id DESC`, [id, u.schoolId]));
}));

router.use(feeErrorHandler);
export default router;
