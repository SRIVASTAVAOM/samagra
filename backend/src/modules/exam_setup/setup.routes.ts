/**
 * Exam Setup (masters), mounted at /api/v1/exam-setup. School Admin only.
 *
 *   GET  /context?sessionId=        sessions, classes, subjects, scales, groups, signatures, remarks
 *   Grade scales      POST /scales, PUT /scales/:id, DELETE /scales/:id
 *   Class groups      POST /groups, PUT /groups/:id, DELETE /groups/:id, POST /groups/copy
 *   Signatures        POST /signatures, PUT /signatures/:id, DELETE /signatures/:id, PUT /signature-map
 *   Remarks bank      POST /remarks, PUT /remarks/:id, DELETE /remarks/:id
 */
import { Router } from 'express';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { feePool as pool, withTx, one, many, h, ok, me, badRequest, notFound, conflict, feeErrorHandler, Db } from '../fees/fee.lib';
import { structureSchema, scaleSchema, DEFAULT_SCALES, cbseTemplate, emptyStructure, Structure } from './setup.schema';

const router = Router();
router.use(authenticateToken, requireRole(['ADMIN']) as any);

const id = z.coerce.number().int().positive();
const uuid = z.string().uuid();
const CLASS_ORDER = `c.sort_order NULLS LAST, NULLIF(regexp_replace(c.name, '\\D', '', 'g'), '')::int NULLS FIRST, c.name`;

async function ensureScales(db: Db, schoolId: string) {
  const n = await one(db, 'SELECT count(*)::int AS n FROM exam_grade_scales WHERE school_id = $1', [schoolId]);
  if (n.n > 0) return;
  for (const s of DEFAULT_SCALES) {
    await db.query(`INSERT INTO exam_grade_scales (school_id, name, kind, bands) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [schoolId, s.name, s.kind, JSON.stringify(s.bands)]);
  }
}

async function session(db: Db, schoolId: string, sessionId?: string) {
  const y = sessionId
    ? await one(db, 'SELECT id, label, start_date, end_date, is_current FROM academic_years WHERE id = $1 AND school_id = $2', [sessionId, schoolId])
    : await one(db, 'SELECT id, label, start_date, end_date, is_current FROM academic_years WHERE school_id = $1 ORDER BY is_current DESC, start_date DESC LIMIT 1', [schoolId]);
  if (!y) throw badRequest('NO_SESSION', 'Add a session in Masters → Session first');
  return y;
}

/** Checks school ownership of classes, subjects and scales used by a group. */
async function checkGroupRefs(db: Db, schoolId: string, classIds: string[], s: Structure | null, scaleIds: (number | null | undefined)[]) {
  if (classIds.length) {
    const r = await one(db, 'SELECT count(*)::int AS n FROM classes WHERE school_id = $1 AND id = ANY($2::uuid[])', [schoolId, classIds]);
    if (r.n !== new Set(classIds).size) throw badRequest('BAD_CLASS', 'One of the classes was not found. Reload and try again');
  }
  const subjIds = (s?.subjects ?? []).map((x) => x.subjectId).filter((x): x is string => !!x);
  if (subjIds.length) {
    const r = await one(db, 'SELECT count(*)::int AS n FROM subjects WHERE school_id = $1 AND id = ANY($2::uuid[])', [schoolId, subjIds]);
    if (r.n !== new Set(subjIds).size) throw badRequest('BAD_SUBJECT', 'One of the subjects was not found. Reload and try again');
  }
  for (const sid of scaleIds) {
    if (!sid) continue;
    if (!(await one(db, 'SELECT 1 FROM exam_grade_scales WHERE id = $1 AND school_id = $2', [sid, schoolId]))) throw badRequest('BAD_SCALE', 'Grading scale not found');
  }
}

/** Classes may belong to one group per session. */
async function checkClassesFree(db: Db, schoolId: string, sessionId: string, classIds: string[], groupId: number | null) {
  if (!classIds.length) return;
  const taken = await many(db, `
    SELECT c.name AS class_name, g.name AS group_name FROM exam_group_classes gc JOIN exam_groups g ON g.id = gc.group_id JOIN classes c ON c.id = gc.class_id
     WHERE gc.session_id = $1 AND g.school_id = $4 AND gc.class_id = ANY($2::uuid[]) AND ($3::bigint IS NULL OR gc.group_id <> $3)`, [sessionId, classIds, groupId, schoolId]);
  if (taken.length) throw badRequest('CLASS_IN_GROUP', `${taken.map((t) => `${t.class_name} is already in ${t.group_name}`).join('; ')}`);
}

async function groups(db: Db, schoolId: string, sessionId: string) {
  return many(db, `
    SELECT g.id, g.name, g.scholastic_scale_id, g.co_scholastic_scale_id, g.structure, g.updated_at,
           COALESCE((SELECT json_agg(gc.class_id ORDER BY ${CLASS_ORDER}) FROM exam_group_classes gc JOIN classes c ON c.id = gc.class_id WHERE gc.group_id = g.id), '[]') AS class_ids
      FROM exam_groups g WHERE g.school_id = $1 AND g.session_id = $2 ORDER BY g.name`, [schoolId, sessionId]);
}

// =================== CONTEXT ===================

router.get('/context', h(async (req, res) => {
  const u = me(req);
  const q = z.object({ sessionId: uuid.optional() }).parse(req.query);
  await ensureScales(pool, u.schoolId);
  const y = await session(pool, u.schoolId, q.sessionId);
  const [sessions, classes, subjects, scales, grp, signatures, map, remarks] = await Promise.all([
    many(pool, 'SELECT id, label, start_date, end_date, is_current FROM academic_years WHERE school_id = $1 AND (is_active OR is_current) ORDER BY start_date DESC', [u.schoolId]),
    many(pool, `SELECT c.id, c.name, COALESCE((SELECT json_agg(json_build_object('id', s.id, 'name', s.name) ORDER BY s.name) FROM sections s WHERE s.class_id = c.id), '[]') AS sections
                  FROM classes c WHERE c.school_id = $1 ORDER BY ${CLASS_ORDER}`, [u.schoolId]),
    many(pool, `SELECT id, name, code FROM subjects WHERE school_id = $1 AND COALESCE(is_active, TRUE) ORDER BY name`, [u.schoolId]),
    many(pool, 'SELECT id, name, kind, bands FROM exam_grade_scales WHERE school_id = $1 ORDER BY kind, name', [u.schoolId]),
    groups(pool, u.schoolId, y.id),
    many(pool, `SELECT s.id, s.role, s.name, s.asset_id FROM exam_signatures s WHERE s.school_id = $1 ORDER BY s.role, s.name`, [u.schoolId]),
    many(pool, `SELECT class_id, section_id, role, signature_id FROM exam_signature_map WHERE school_id = $1`, [u.schoolId]),
    many(pool, 'SELECT id, text, sort_order FROM exam_remarks WHERE school_id = $1 ORDER BY sort_order, id', [u.schoolId]),
  ]);
  ok(res, { session: y, sessions, classes, subjects, scales, groups: grp, signatures, signatureMap: map, remarks });
}));

// =================== GRADE SCALES ===================

router.post('/scales', h(async (req, res) => {
  const u = me(req); const b = scaleSchema.parse(req.body);
  if (await one(pool, 'SELECT 1 FROM exam_grade_scales WHERE school_id = $1 AND lower(name) = lower($2)', [u.schoolId, b.name])) throw conflict('DUPLICATE', `A scale named ${b.name} already exists`);
  ok(res, await one(pool, `INSERT INTO exam_grade_scales (school_id, name, kind, bands) VALUES ($1,$2,$3,$4) RETURNING id, name, kind, bands`,
    [u.schoolId, b.name, b.kind, JSON.stringify(b.bands)]), 201);
}));

router.put('/scales/:id', h(async (req, res) => {
  const u = me(req); const sid = id.parse(req.params.id); const b = scaleSchema.parse(req.body);
  const cur = await one(pool, 'SELECT kind FROM exam_grade_scales WHERE id = $1 AND school_id = $2', [sid, u.schoolId]);
  if (!cur) throw notFound('Grading scale');
  if (cur.kind !== b.kind && await one(pool, 'SELECT 1 FROM exam_groups WHERE school_id = $2 AND (scholastic_scale_id = $1 OR co_scholastic_scale_id = $1)', [sid, u.schoolId])) {
    throw badRequest('SCALE_IN_USE', 'This scale is used by a class group, so its type cannot be changed');
  }
  if (await one(pool, 'SELECT 1 FROM exam_grade_scales WHERE school_id = $1 AND lower(name) = lower($2) AND id <> $3', [u.schoolId, b.name, sid])) throw conflict('DUPLICATE', `A scale named ${b.name} already exists`);
  ok(res, await one(pool, `UPDATE exam_grade_scales SET name = $2, kind = $3, bands = $4, updated_at = now() WHERE id = $1 AND school_id = $5 RETURNING id, name, kind, bands`,
    [sid, b.name, b.kind, JSON.stringify(b.bands), u.schoolId]));
}));

router.delete('/scales/:id', h(async (req, res) => {
  const u = me(req); const sid = id.parse(req.params.id);
  const used = await one(pool, `SELECT g.name FROM exam_groups g WHERE g.school_id = $2 AND (g.scholastic_scale_id = $1 OR g.co_scholastic_scale_id = $1) LIMIT 1`, [sid, u.schoolId]);
  if (used) throw badRequest('SCALE_IN_USE', `This scale is used by class group ${used.name}`);
  const r = await pool.query('DELETE FROM exam_grade_scales WHERE id = $1 AND school_id = $2', [sid, u.schoolId]);
  if (!r.rowCount) throw notFound('Grading scale');
  ok(res, { id: sid });
}));

// =================== CLASS GROUPS ===================

router.post('/groups', h(async (req, res) => {
  const u = me(req);
  const b = z.object({ sessionId: uuid, name: z.string().trim().min(1).max(80), template: z.enum(['CBSE', 'EMPTY']).default('CBSE'), classIds: z.array(uuid).max(50).default([]) }).parse(req.body);
  const y = await session(pool, u.schoolId, b.sessionId);
  await ensureScales(pool, u.schoolId);
  const out = await withTx(async (c) => {
    if (await one(c, 'SELECT 1 FROM exam_groups WHERE school_id = $3 AND session_id = $1 AND lower(name) = lower($2)', [y.id, b.name, u.schoolId])) throw conflict('DUPLICATE', `A class group named ${b.name} already exists in ${y.label}`);
    await checkGroupRefs(c, u.schoolId, b.classIds, null, []);
    await checkClassesFree(c, u.schoolId, y.id, b.classIds, null);
    const subjects = await many(c, 'SELECT id, name FROM subjects WHERE school_id = $1 AND COALESCE(is_active, TRUE)', [u.schoolId]);
    const structure = b.template === 'CBSE' ? cbseTemplate(subjects) : emptyStructure();
    const sch = await one(c, `SELECT id FROM exam_grade_scales WHERE school_id = $1 AND kind = 'SCHOLASTIC' ORDER BY id LIMIT 1`, [u.schoolId]);
    const co = await one(c, `SELECT id FROM exam_grade_scales WHERE school_id = $1 AND kind = 'CO_SCHOLASTIC' ORDER BY id LIMIT 1`, [u.schoolId]);
    const g = await one(c, `INSERT INTO exam_groups (school_id, session_id, name, scholastic_scale_id, co_scholastic_scale_id, structure, updated_by)
                            VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [u.schoolId, y.id, b.name, sch?.id ?? null, co?.id ?? null, JSON.stringify(structure), u.userId]);
    for (const cid of new Set(b.classIds)) await c.query('INSERT INTO exam_group_classes (group_id, session_id, class_id) VALUES ($1,$2,$3)', [g.id, y.id, cid]);
    return (await groups(c, u.schoolId, y.id)).find((x) => Number(x.id) === Number(g.id));
  });
  ok(res, out, 201);
}));


/**
 * Once marks or term data exist for a class group, Exam Setup cannot change what
 * they depend on: a test with marks keeps its term and max marks; a subject with
 * marks keeps its kind and cannot skip those tests; a term with term data stays;
 * a class with entries stays in the group. Renaming and adding are allowed.
 */
async function checkFrozen(c: Db, schoolId: string, gid: number, before: Structure, after: Structure | null, classIds: string[] | null) {
  const used = await many(c, `
    SELECT DISTINCT m.class_id, cl.name AS class_name, m.term_key, m.test_key, m.subject_key FROM exam_marks m JOIN classes cl ON cl.id = m.class_id WHERE m.group_id = $1 AND m.school_id = $2`, [gid, schoolId]);
  const term = await many(c, `
    SELECT DISTINCT t.class_id, cl.name AS class_name, t.term_key, g.k AS subject_key
      FROM exam_term_data t JOIN classes cl ON cl.id = t.class_id LEFT JOIN LATERAL jsonb_object_keys(t.grades) AS g(k) ON TRUE
     WHERE t.group_id = $1 AND t.school_id = $2`, [gid, schoolId]);
  if (!used.length && !term.length) return;
  const classesOf = (rows: { class_name: string }[]) => [...new Set(rows.map((r) => r.class_name))].join(', ');
  if (!after) throw badRequest('IN_USE', `Marks are already entered for ${classesOf([...used, ...term])}. This class group cannot be deleted`);
  const testsBefore = new Map(before.terms.flatMap((t) => t.tests.map((x) => [x.key, { ...x, term: t.key }] as const)));
  const testsAfter = new Map(after.terms.flatMap((t) => t.tests.map((x) => [x.key, { ...x, term: t.key, termName: t.name }] as const)));
  const subjectsAfter = new Map(after.subjects.map((x) => [x.key, x]));
  const subjectsBefore = new Map(before.subjects.map((x) => [x.key, x]));
  const termsAfter = new Set(after.terms.map((t) => t.key));
  const problems: string[] = [];
  for (const k of new Set(used.map((r) => r.test_key))) {
    const b = testsBefore.get(k); const a = testsAfter.get(k);
    const rows = used.filter((r) => r.test_key === k);
    if (!a) { problems.push(`${b?.name ?? 'A test'} cannot be removed: marks are entered for ${classesOf(rows)}`); continue; }
    if (b && a.maxMarks !== b.maxMarks) problems.push(`Max marks of ${a.name} cannot change from ${b.maxMarks}: marks are entered for ${classesOf(rows)}`);
    if (a.term !== rows[0].term_key) problems.push(`${a.name} cannot move to another term: marks are entered for ${classesOf(rows)}`);
  }
  for (const k of new Set(used.map((r) => r.subject_key))) {
    const a = subjectsAfter.get(k); const b = subjectsBefore.get(k);
    const rows = used.filter((r) => r.subject_key === k);
    if (!a) { problems.push(`${b?.name ?? 'A subject'} cannot be removed: marks are entered for ${classesOf(rows)}`); continue; }
    if (a.kind !== 'SCHOLASTIC') problems.push(`${a.name} cannot become co-scholastic: marks are entered for ${classesOf(rows)}`);
    for (const t of new Set(rows.map((r) => r.test_key))) {
      if (a.skipTests.includes(t)) problems.push(`${a.name} cannot skip ${testsAfter.get(t)?.name ?? 'a test'}: marks are entered for ${classesOf(rows.filter((r) => r.test_key === t))}`);
    }
  }
  for (const k of new Set(term.map((r) => r.term_key))) {
    if (!termsAfter.has(k)) problems.push(`${before.terms.find((t) => t.key === k)?.name ?? 'A term'} cannot be removed: attendance, remarks or grades are entered for ${classesOf(term.filter((r) => r.term_key === k))}`);
  }
  for (const k of new Set(term.map((r) => r.subject_key).filter(Boolean))) {
    const a = subjectsAfter.get(k);
    const rows = term.filter((r) => r.subject_key === k);
    if (!a) problems.push(`${subjectsBefore.get(k)?.name ?? 'A subject'} cannot be removed: grades are entered for ${classesOf(rows)}`);
    else if (a.kind !== 'CO_SCHOLASTIC') problems.push(`${a.name} cannot become scholastic: grades are entered for ${classesOf(rows)}`);
  }
  if (classIds) {
    const keep = new Set(classIds);
    for (const r of [...used, ...term]) if (!keep.has(r.class_id)) problems.push(`${r.class_name} cannot be taken out of this group: marks are already entered for it`);
  }
  const unique = [...new Set(problems)];
  if (unique.length) throw badRequest('IN_USE', unique.join('. '), unique);
}

router.put('/groups/:id', h(async (req, res) => {
  const u = me(req); const gid = id.parse(req.params.id);
  const b = z.object({
    name: z.string().trim().min(1).max(80), classIds: z.array(uuid).max(50),
    scholasticScaleId: z.number().int().positive().nullable(), coScholasticScaleId: z.number().int().positive().nullable(),
    structure: structureSchema,
  }).parse(req.body);
  const out = await withTx(async (c) => {
    const g = await one(c, 'SELECT id, session_id, structure FROM exam_groups WHERE id = $1 AND school_id = $2 FOR UPDATE', [gid, u.schoolId]);
    if (!g) throw notFound('Class group');
    await checkFrozen(c, u.schoolId, gid, g.structure as Structure, b.structure, b.classIds);
    if (await one(c, 'SELECT 1 FROM exam_groups WHERE school_id = $4 AND session_id = $1 AND lower(name) = lower($2) AND id <> $3', [g.session_id, b.name, gid, u.schoolId])) throw conflict('DUPLICATE', `A class group named ${b.name} already exists`);
    await checkGroupRefs(c, u.schoolId, b.classIds, b.structure, [b.scholasticScaleId, b.coScholasticScaleId]);
    if (b.scholasticScaleId && (await one(c, 'SELECT kind FROM exam_grade_scales WHERE id = $1 AND school_id = $2', [b.scholasticScaleId, u.schoolId])).kind !== 'SCHOLASTIC') throw badRequest('BAD_SCALE', 'Choose a scholastic scale for marks');
    if (b.coScholasticScaleId && (await one(c, 'SELECT kind FROM exam_grade_scales WHERE id = $1 AND school_id = $2', [b.coScholasticScaleId, u.schoolId])).kind !== 'CO_SCHOLASTIC') throw badRequest('BAD_SCALE', 'Choose a co-scholastic scale for grades');
    await checkClassesFree(c, u.schoolId, g.session_id, b.classIds, gid);
    await c.query(`UPDATE exam_groups SET name = $2, scholastic_scale_id = $3, co_scholastic_scale_id = $4, structure = $5, updated_by = $6, updated_at = now() WHERE id = $1 AND school_id = $7`,
      [gid, b.name, b.scholasticScaleId, b.coScholasticScaleId, JSON.stringify(b.structure), u.userId, u.schoolId]);
    await c.query('DELETE FROM exam_group_classes WHERE group_id = $1', [gid]);
    for (const cid of new Set(b.classIds)) await c.query('INSERT INTO exam_group_classes (group_id, session_id, class_id) VALUES ($1,$2,$3)', [gid, g.session_id, cid]);
    return (await groups(c, u.schoolId, g.session_id)).find((x) => Number(x.id) === gid);
  });
  ok(res, out);
}));

router.delete('/groups/:id', h(async (req, res) => {
  const u = me(req); const gid = id.parse(req.params.id);
  await withTx(async (c) => {
    const g = await one(c, 'SELECT structure FROM exam_groups WHERE id = $1 AND school_id = $2 FOR UPDATE', [gid, u.schoolId]);
    if (!g) throw notFound('Class group');
    await checkFrozen(c, u.schoolId, gid, g.structure as Structure, null, null);
    await c.query('DELETE FROM exam_groups WHERE id = $1 AND school_id = $2', [gid, u.schoolId]);
  });
  ok(res, { id: gid });
}));

/** Copies all class groups of one session to another (new keys; classes that are free). */
router.post('/groups/copy', h(async (req, res) => {
  const u = me(req);
  const b = z.object({ fromSessionId: uuid, toSessionId: uuid }).parse(req.body);
  if (b.fromSessionId === b.toSessionId) throw badRequest('SAME_SESSION', 'Choose two different sessions');
  const from = await session(pool, u.schoolId, b.fromSessionId); const to = await session(pool, u.schoolId, b.toSessionId);
  const out = await withTx(async (c) => {
    const src = await groups(c, u.schoolId, from.id);
    if (!src.length) throw badRequest('NOTHING', `${from.label} has no class groups to copy`);
    let copied = 0; const skipped: string[] = [];
    for (const g of src) {
      if (await one(c, 'SELECT 1 FROM exam_groups WHERE school_id = $3 AND session_id = $1 AND lower(name) = lower($2)', [to.id, g.name, u.schoolId])) { skipped.push(g.name); continue; }
      // New keys so the copy is independent; attendance dates are cleared (new session dates differ)
      const map = new Map<string, string>();
      const nk = (old: string) => { if (!map.has(old)) map.set(old, `${old.split('_')[0]}_${randomUUID().slice(0, 8)}`); return map.get(old)!; };
      const s = g.structure as Structure;
      const structure: Structure = {
        terms: s.terms.map((t) => ({ ...t, key: nk(t.key), attendance: { mode: t.attendance.mode === 'AUTO' ? 'MANUAL' : t.attendance.mode, from: null, to: null },
          tests: t.tests.map((x) => ({ ...x, key: nk(x.key) })), columns: t.columns.map((x) => ({ ...x, key: nk(x.key), tests: x.tests.map(nk) })) })),
        subjects: s.subjects.map((x) => ({ ...x, key: nk(x.key), skipTests: x.skipTests.map(nk) })),
        reportTypes: s.reportTypes.map((r) => ({ ...r, key: nk(r.key), terms: r.terms.map(nk) })),
        final: s.final,
      };
      const ng = await one(c, `INSERT INTO exam_groups (school_id, session_id, name, scholastic_scale_id, co_scholastic_scale_id, structure, updated_by)
                               VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [u.schoolId, to.id, g.name, g.scholastic_scale_id, g.co_scholastic_scale_id, JSON.stringify(structure), u.userId]);
      for (const cid of g.class_ids as string[]) {
        await c.query('INSERT INTO exam_group_classes (group_id, session_id, class_id) VALUES ($1,$2,$3) ON CONFLICT (session_id, class_id) DO NOTHING', [ng.id, to.id, cid]);
      }
      copied++;
    }
    return { copied, skipped };
  });
  ok(res, out);
}));

// =================== SIGNATURES ===================

const sigSchema = z.object({ role: z.enum(['PRINCIPAL', 'COORDINATOR', 'CLASS_TEACHER']), name: z.string().trim().min(1).max(120), assetId: z.number().int().positive().nullable() });

async function checkAsset(db: Db, schoolId: string, assetId: number | null) {
  if (!assetId) return;
  const a = await one(db, `SELECT mime_type FROM document_assets WHERE id = $1 AND school_id = $2`, [assetId, schoolId]);
  if (!a) throw badRequest('BAD_ASSET', 'Signature image not found. Upload it again');
  if (!['image/png', 'image/jpeg'].includes(a.mime_type)) throw badRequest('BAD_ASSET', 'Use a PNG or JPG image for a signature');
}

router.post('/signatures', h(async (req, res) => {
  const u = me(req); const b = sigSchema.parse(req.body);
  await checkAsset(pool, u.schoolId, b.assetId);
  if (b.role === 'PRINCIPAL' && await one(pool, `SELECT 1 FROM exam_signatures WHERE school_id = $1 AND role = 'PRINCIPAL'`, [u.schoolId])) {
    throw conflict('PRINCIPAL_EXISTS', 'The principal signature already exists. Edit it instead');
  }
  if (await one(pool, 'SELECT 1 FROM exam_signatures WHERE school_id = $1 AND role = $2 AND lower(name) = lower($3)', [u.schoolId, b.role, b.name])) throw conflict('DUPLICATE', `${b.name} already exists`);
  ok(res, await one(pool, `INSERT INTO exam_signatures (school_id, role, name, asset_id) VALUES ($1,$2,$3,$4) RETURNING id, role, name, asset_id`, [u.schoolId, b.role, b.name, b.assetId]), 201);
}));

router.put('/signatures/:id', h(async (req, res) => {
  const u = me(req); const sid = id.parse(req.params.id);
  const b = z.object({ name: z.string().trim().min(1).max(120), assetId: z.number().int().positive().nullable() }).parse(req.body);
  await checkAsset(pool, u.schoolId, b.assetId);
  const cur = await one(pool, 'SELECT role FROM exam_signatures WHERE id = $1 AND school_id = $2', [sid, u.schoolId]);
  if (!cur) throw notFound('Signature');
  if (await one(pool, 'SELECT 1 FROM exam_signatures WHERE school_id = $1 AND role = $2 AND lower(name) = lower($3) AND id <> $4', [u.schoolId, cur.role, b.name, sid])) throw conflict('DUPLICATE', `${b.name} already exists`);
  ok(res, await one(pool, 'UPDATE exam_signatures SET name = $2, asset_id = $3 WHERE id = $1 AND school_id = $4 RETURNING id, role, name, asset_id', [sid, b.name, b.assetId, u.schoolId]));
}));

router.delete('/signatures/:id', h(async (req, res) => {
  const u = me(req); const sid = id.parse(req.params.id);
  const r = await pool.query('DELETE FROM exam_signatures WHERE id = $1 AND school_id = $2', [sid, u.schoolId]);
  if (!r.rowCount) throw notFound('Signature');
  ok(res, { id: sid });
}));

/** Coordinator of a class (sectionId null) or class teacher of a section; signatureId null removes it. */
router.put('/signature-map', h(async (req, res) => {
  const u = me(req);
  const b = z.object({ role: z.enum(['COORDINATOR', 'CLASS_TEACHER']), classId: uuid, sectionId: uuid.nullable(), signatureId: z.number().int().positive().nullable() }).parse(req.body);
  if (b.role === 'COORDINATOR' && b.sectionId) throw badRequest('BAD_SCOPE', 'A coordinator is set for the whole class');
  if (b.role === 'CLASS_TEACHER' && !b.sectionId) throw badRequest('BAD_SCOPE', 'Choose the section for a class teacher');
  if (!(await one(pool, 'SELECT 1 FROM classes WHERE id = $1 AND school_id = $2', [b.classId, u.schoolId]))) throw notFound('Class');
  if (b.sectionId && !(await one(pool, 'SELECT 1 FROM sections WHERE id = $1 AND class_id = $2', [b.sectionId, b.classId]))) throw notFound('Section');
  await withTx(async (c) => {
    await c.query(`DELETE FROM exam_signature_map WHERE school_id = $4 AND class_id = $1 AND section_id IS NOT DISTINCT FROM $2 AND role = $3`, [b.classId, b.sectionId, b.role, u.schoolId]);
    if (b.signatureId) {
      const s = await one(c, 'SELECT role FROM exam_signatures WHERE id = $1 AND school_id = $2', [b.signatureId, u.schoolId]);
      if (!s) throw notFound('Signature');
      if (s.role !== b.role) throw badRequest('BAD_ROLE', `Choose a ${b.role === 'COORDINATOR' ? 'coordinator' : 'class teacher'} signature`);
      await c.query('INSERT INTO exam_signature_map (school_id, class_id, section_id, role, signature_id) VALUES ($1,$2,$3,$4,$5)', [u.schoolId, b.classId, b.sectionId, b.role, b.signatureId]);
    }
  });
  ok(res, b);
}));

// =================== REMARKS BANK ===================

const remark = z.object({ text: z.string().trim().min(2).max(300) });

router.post('/remarks', h(async (req, res) => {
  const u = me(req); const b = remark.parse(req.body);
  if (await one(pool, 'SELECT 1 FROM exam_remarks WHERE school_id = $1 AND lower(text) = lower($2)', [u.schoolId, b.text])) throw conflict('DUPLICATE', 'This remark already exists');
  const n = await one(pool, 'SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM exam_remarks WHERE school_id = $1', [u.schoolId]);
  ok(res, await one(pool, 'INSERT INTO exam_remarks (school_id, text, sort_order) VALUES ($1,$2,$3) RETURNING id, text, sort_order', [u.schoolId, b.text, n.n]), 201);
}));

router.put('/remarks/:id', h(async (req, res) => {
  const u = me(req); const rid = id.parse(req.params.id); const b = remark.parse(req.body);
  if (await one(pool, 'SELECT 1 FROM exam_remarks WHERE school_id = $1 AND lower(text) = lower($2) AND id <> $3', [u.schoolId, b.text, rid])) throw conflict('DUPLICATE', 'This remark already exists');
  const r = await one(pool, 'UPDATE exam_remarks SET text = $3 WHERE id = $1 AND school_id = $2 RETURNING id, text, sort_order', [rid, u.schoolId, b.text]);
  if (!r) throw notFound('Remark');
  ok(res, r);
}));

router.delete('/remarks/:id', h(async (req, res) => {
  const u = me(req); const rid = id.parse(req.params.id);
  const r = await pool.query('DELETE FROM exam_remarks WHERE id = $1 AND school_id = $2', [rid, u.schoolId]);
  if (!r.rowCount) throw notFound('Remark');
  ok(res, { id: rid });
}));

router.use(feeErrorHandler);
export default router;
