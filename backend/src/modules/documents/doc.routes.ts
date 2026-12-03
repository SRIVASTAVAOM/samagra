/**
 * Document Template Engine routes, mounted at /api/v1/documents.
 *
 *   Templates (School Admin for own school; Super Admin for any school via ?schoolId=)
 *     GET  /types                              document types and their fields
 *     GET  /templates/:type                    current design (or the default), versions
 *     GET  /templates/:type/versions/:id       one saved version
 *     POST /templates/:type                    save a new version
 *     POST /templates/:type/preview            PDF of a design with sample or student data
 *     GET  /assets, POST /assets, GET /assets/:id/file   letterhead, logo, signature, stamp
 *
 *   Transfer Certificate (School Admin)
 *     GET  /tc/prefill/:studentId              data from the ERP + fee balance + months
 *     POST /tc/preview                         PDF before issuing
 *     POST /tc/issue                           number, freeze data + version, TC status, fees zero from month
 *     GET  /tc/issued                          history
 *     GET  /tc/issued/:id/pdf?copy=duplicate   original or duplicate print
 *     POST /tc/issued/:id/cancel               cancel with reason; status and fees restored
 */
import { Router, Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { PDFDocument } from 'pdf-lib';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { AuthenticatedRequest } from '../../types/auth.types';
import { feePool as pool, withTx, one, many, h, ok, AppError, badRequest, notFound, conflict, feeErrorHandler, today, isoDate, Db } from '../fees/fee.lib';
import { generateDues } from '../fees/dues.engine';
import { DOC_TYPES, Layout, layoutSchema, defaultTcLayout, sampleValues } from './doc.fields';
import { renderPdf, Asset } from './doc.render';
import { prefillStudent, dmy, toIso } from './doc.data';

const router = Router();
router.use(authenticateToken);

const MAX_ASSET = 5 * 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_ASSET, files: 1 } });
const ALLOWED = ['image/png', 'image/jpeg', 'application/pdf'];

interface Ctx { schoolId: string; userId: string; isSuper: boolean }

/** School of the request: own school for School Admin; ?schoolId= / body.schoolId for Super Admin. */
async function ctx(req: AuthenticatedRequest, opts: { superAllowed?: boolean } = { superAllowed: true }): Promise<Ctx> {
  const u = req.user;
  if (!u) throw new AppError(401, 'UNAUTHORIZED', 'Please sign in');
  const isSuper = u.roles?.includes('SUPER_ADMIN');
  if (isSuper && opts.superAllowed) {
    const sid = String((req.query.schoolId as string) || (req.body && req.body.schoolId) || '');
    if (!z.string().uuid().safeParse(sid).success) throw badRequest('SCHOOL_REQUIRED', 'Choose a school');
    if (!(await one(pool, 'SELECT 1 FROM schools WHERE id = $1', [sid]))) throw notFound('School');
    return { schoolId: sid, userId: u.userId, isSuper: true };
  }
  if (!u.roles?.includes('ADMIN') || !u.schoolId) throw new AppError(403, 'FORBIDDEN', 'Only a school admin can do this');
  return { schoolId: u.schoolId, userId: u.userId, isSuper: false };
}

function docType(t: string) {
  const type = String(t).toUpperCase();
  if (!DOC_TYPES[type]) throw notFound('Document type');
  return type;
}

function defaultLayout(type: string): Layout {
  if (type === 'TC') return defaultTcLayout();
  throw notFound('Document type');
}

async function loadAssets(db: Db, schoolId: string, layout: Layout): Promise<Map<number, Asset>> {
  const ids = [layout.background.assetId, ...layout.items.map((i) => i.assetId)].filter((x): x is number => !!x);
  if (!ids.length) return new Map();
  const rows = await many(db, 'SELECT id, mime_type, data FROM document_assets WHERE school_id = $1 AND id = ANY($2::bigint[])', [schoolId, ids]);
  return new Map(rows.map((r) => [Number(r.id), { id: Number(r.id), mime_type: r.mime_type, data: r.data }]));
}

async function checkAssets(db: Db, schoolId: string, layout: Layout) {
  const ids = [layout.background.assetId, ...layout.items.map((i) => i.assetId)].filter((x): x is number => !!x);
  const found = await loadAssets(db, schoolId, layout);
  if (ids.some((i) => !found.has(i))) throw badRequest('BAD_ASSET', 'An image in the design was not found. Upload it again');
  return found;
}

function sendPdf(res: Response, pdf: Buffer, name: string, inline = true) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${name.replace(/[^A-Za-z0-9._-]/g, '_')}.pdf"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
}

async function currentTemplate(db: Db, schoolId: string, type: string) {
  return one(db, `
    SELECT t.id, t.name, t.current_version_id, v.version_no, v.layout, v.created_at AS version_created_at
      FROM document_templates t LEFT JOIN document_template_versions v ON v.id = t.current_version_id
     WHERE t.school_id = $1 AND t.doc_type = $2`, [schoolId, type]);
}

// =================== NUMBERING ===================

interface NumberSettings { prefix: string; includeSession: boolean; digits: number }

async function numberSettings(db: Db, schoolId: string, type: string): Promise<NumberSettings> {
  const r = await one(db, 'SELECT prefix, include_session, digits FROM document_number_settings WHERE school_id = $1 AND doc_type = $2', [schoolId, type]);
  return r ? { prefix: r.prefix, includeSession: r.include_session, digits: r.digits } : { prefix: DOC_TYPES[type].prefix, includeSession: true, digits: 4 };
}

/** TC/2026-27/0001, or TC/0001 without the session part */
function formatNo(s: NumberSettings, session: { s: string; e: string }, n: number) {
  return [s.prefix, ...(s.includeSession ? [`${session.s.slice(0, 4)}-${session.e.slice(2, 4)}`] : []), String(n).padStart(s.digits, '0')].join('/');
}

/** Session a student's document is numbered in: their enrollment's, else the current session. */
async function numberSession(db: Db, schoolId: string, sessionId: string | null | undefined) {
  const y = sessionId
    ? await one(db, 'SELECT id, start_date::text AS s, end_date::text AS e, label FROM academic_years WHERE id = $1', [sessionId])
    : await one(db, 'SELECT id, start_date::text AS s, end_date::text AS e, label FROM academic_years WHERE school_id = $1 ORDER BY is_current DESC, start_date DESC LIMIT 1', [schoolId]);
  if (!y) throw badRequest('NO_SESSION', 'Add a session in Masters → Session first');
  return y as { id: string; s: string; e: string; label: string };
}

/** The series continues across sessions when the session is not part of the number. */
async function nextNumber(db: Db, schoolId: string, type: string, session: { id: string; s: string; e: string }) {
  const st = await numberSettings(db, schoolId, type);
  const key = st.includeSession ? session.id : null;
  const r = await one(db, `SELECT COALESCE(MAX(last_no), 0) AS n FROM document_counters WHERE school_id = $1 AND doc_type = $2 AND ($3::uuid IS NULL OR session_id = $3)`,
    [schoolId, type, key]);
  const n = Number(r?.n ?? 0) + 1;
  return { settings: st, next: n, docNo: formatNo(st, session, n) };
}

// =================== TYPES AND TEMPLATES ===================

router.get('/types', h(async (req, res) => {
  await ctx(req);
  ok(res, Object.entries(DOC_TYPES).map(([type, d]) => ({ type, name: d.name, fields: d.fields })));
}));

router.get('/templates/:type', h(async (req, res) => {
  const c = await ctx(req); const type = docType(String(req.params.type));
  const t = await currentTemplate(pool, c.schoolId, type);
  const versions = t ? await many(pool, `
    SELECT v.id, v.version_no, v.note, v.created_at, COALESCE(u.full_name, 'System') AS created_by_name,
           (SELECT count(*)::int FROM issued_documents d WHERE d.template_version_id = v.id) AS issued
      FROM document_template_versions v LEFT JOIN v_fee_users u ON u.id = v.created_by
     WHERE v.template_id = $1 ORDER BY v.version_no DESC`, [t.id]) : [];
  ok(res, {
    type, name: DOC_TYPES[type].name, saved: !!t?.current_version_id,
    versionNo: t?.version_no ?? null, layout: t?.layout ?? defaultLayout(type), versions,
  });
}));

router.get('/templates/:type/default', h(async (req, res) => {
  await ctx(req);
  ok(res, defaultLayout(docType(String(req.params.type))));
}));

router.get('/templates/:type/versions/:id', h(async (req, res) => {
  const c = await ctx(req); const type = docType(String(req.params.type));
  const v = await one(pool, `
    SELECT v.id, v.version_no, v.layout FROM document_template_versions v JOIN document_templates t ON t.id = v.template_id
     WHERE v.id = $1 AND t.school_id = $2 AND t.doc_type = $3`, [z.coerce.number().int().parse(req.params.id), c.schoolId, type]);
  if (!v) throw notFound('Template version');
  ok(res, v);
}));

router.post('/templates/:type', h(async (req, res) => {
  const c = await ctx(req); const type = docType(String(req.params.type));
  const b = z.object({ layout: layoutSchema, note: z.string().trim().max(200).optional() }).parse(req.body);
  await checkAssets(pool, c.schoolId, b.layout);
  const fieldKeys = new Set([...DOC_TYPES[type].fields.map((f) => f.key), ...b.layout.customFields.map((f) => f.key)]);
  const bad = b.layout.flow.fields.find((f) => !fieldKeys.has(f.key));
  if (bad) throw badRequest('BAD_FIELD', `Unknown field: ${bad.key}`);
  const out = await withTx(async (cl) => {
    await cl.query('SELECT pg_advisory_xact_lock(1003, hashtext($1::text))', [`${c.schoolId}:${type}`]);
    let t = await one(cl, 'SELECT id FROM document_templates WHERE school_id = $1 AND doc_type = $2', [c.schoolId, type]);
    if (!t) t = await one(cl, `INSERT INTO document_templates (school_id, doc_type, name, created_by) VALUES ($1,$2,$3,$4) RETURNING id`,
      [c.schoolId, type, DOC_TYPES[type].name, c.userId]);
    const n = await one(cl, 'SELECT COALESCE(MAX(version_no), 0) + 1 AS n FROM document_template_versions WHERE template_id = $1', [t.id]);
    const v = await one(cl, `INSERT INTO document_template_versions (template_id, version_no, layout, note, created_by)
                             VALUES ($1,$2,$3,$4,$5) RETURNING id, version_no`, [t.id, n.n, JSON.stringify(b.layout), b.note ?? null, c.userId]);
    await cl.query('UPDATE document_templates SET current_version_id = $2, updated_at = now() WHERE id = $1', [t.id, v.id]);
    return v;
  });
  ok(res, { versionId: Number(out.id), versionNo: out.version_no }, 201);
}));

router.post('/templates/:type/preview', h(async (req, res) => {
  const c = await ctx(req); const type = docType(String(req.params.type));
  const b = z.object({ layout: layoutSchema, studentId: z.string().uuid().optional() }).parse(req.body);
  const assets = await loadAssets(pool, c.schoolId, b.layout);
  let values = sampleValues(type, b.layout);
  if (b.studentId) {
    const p = await prefillStudent(pool, c.schoolId, b.studentId);
    if (!p) throw notFound('Student');
    const nx = await nextNumber(pool, c.schoolId, type, await numberSession(pool, c.schoolId, p.enrollment?.session_id));
    values = { ...values, ...p.values, tc_no: nx.docNo, issue_date: dmy(today()) };
  } else {
    const s = await one(pool, 'SELECT name, address, contact_phone, contact_email FROM schools WHERE id = $1', [c.schoolId]);
    values = { ...values, school_name: s?.name ?? values.school_name, school_address: s?.address ?? values.school_address,
      school_phone: s?.contact_phone ?? values.school_phone, school_email: s?.contact_email ?? values.school_email,
      tc_no: (await nextNumber(pool, c.schoolId, type, await numberSession(pool, c.schoolId, null))).docNo };
  }
  sendPdf(res, await renderPdf(b.layout, values, assets, { watermark: 'Preview', labels: { title: `${DOC_TYPES[type].name} preview` } }), 'preview');
}));

// =================== ASSETS ===================

router.get('/assets', h(async (req, res) => {
  const c = await ctx(req);
  ok(res, await many(pool, `SELECT id, kind, file_name, mime_type, size_bytes, created_at FROM document_assets WHERE school_id = $1 ORDER BY id DESC`, [c.schoolId]));
}));

router.get('/assets/:id/file', h(async (req, res) => {
  const c = await ctx(req);
  const a = await one(pool, 'SELECT mime_type, data FROM document_assets WHERE id = $1 AND school_id = $2', [z.coerce.number().int().parse(req.params.id), c.schoolId]);
  if (!a) throw notFound('File');
  res.setHeader('Content-Type', a.mime_type);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.send(a.data);
}));

router.post('/assets', (req, res, next) => {
  upload.single('file')(req, res, (err: unknown) => {
    if (err) {
      const tooBig = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE';
      res.status(400).json({ success: false, code: 'UPLOAD', error: tooBig ? 'The file is larger than 5 MB' : 'Upload failed' });
      return;
    }
    next();
  });
}, h(async (req, res) => {
  const c = await ctx(req);
  const kind = z.enum(['LETTERHEAD', 'LOGO', 'SIGNATURE', 'STAMP', 'IMAGE']).parse(String(req.body?.kind ?? '').toUpperCase());
  const file = (req as any).file as Express.Multer.File | undefined;
  if (!file) throw badRequest('NO_FILE', 'Choose a file');
  if (!ALLOWED.includes(file.mimetype)) throw badRequest('BAD_FILE', 'Use a PNG, JPG or PDF file');
  // Check that the file can be placed on a PDF before saving it
  try {
    const d = await PDFDocument.create();
    if (file.mimetype === 'image/png') await d.embedPng(file.buffer);
    else if (file.mimetype === 'image/jpeg') await d.embedJpg(file.buffer);
    else {
      const [pg] = await d.embedPdf(file.buffer, [0]);
      d.addPage().drawPage(pg);
      await d.save();
    }
  } catch {
    throw badRequest('BAD_FILE', 'This file could not be read. Save it again as PNG, JPG or PDF and upload');
  }
  const row = await one(pool, `
    INSERT INTO document_assets (school_id, kind, file_name, mime_type, size_bytes, data, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, kind, file_name, mime_type, size_bytes, created_at`,
  [c.schoolId, kind, file.originalname.slice(0, 255), file.mimetype, file.size, file.buffer, c.userId]);
  ok(res, row, 201);
}));

// =================== TRANSFER CERTIFICATE ===================

const tcValues = z.record(z.string().max(60), z.string().max(1000));

async function activeTc(db: Db, studentId: string) {
  return one(db, `SELECT id, doc_no FROM issued_documents WHERE student_id = $1 AND doc_type = 'TC' AND status = 'ISSUED'`, [studentId]);
}

/** Values to print: ERP data, then the admin's edits for known fields, then the system fields. */
function mergeValues(layout: Layout, erp: Record<string, string>, edits: Record<string, string>) {
  const allowed = new Set([...DOC_TYPES.TC.fields.filter((f) => !['tc_no', 'issue_date'].includes(f.key)).map((f) => f.key),
    ...layout.customFields.map((f) => f.key)]);
  const out = { ...erp };
  for (const [k, v] of Object.entries(edits)) if (allowed.has(k)) out[k] = v.trim();
  return out;
}

router.get('/tc/number-settings', h(async (req, res) => {
  const c = await ctx(req, { superAllowed: false });
  const session = await numberSession(pool, c.schoolId, null);
  const nx = await nextNumber(pool, c.schoolId, 'TC', session);
  ok(res, { ...nx.settings, example: nx.docNo });
}));

router.put('/tc/number-settings', h(async (req, res) => {
  const c = await ctx(req, { superAllowed: false });
  const b = z.object({
    prefix: z.string().trim().min(1).max(15).regex(/^[A-Za-z0-9-]+$/, 'Use letters, numbers and - only'),
    includeSession: z.boolean(), digits: z.number().int().min(1).max(8),
  }).parse(req.body);
  await pool.query(`
    INSERT INTO document_number_settings (school_id, doc_type, prefix, include_session, digits, updated_by) VALUES ($1,'TC',$2,$3,$4,$5)
    ON CONFLICT (school_id, doc_type) DO UPDATE SET prefix = EXCLUDED.prefix, include_session = EXCLUDED.include_session,
      digits = EXCLUDED.digits, updated_by = EXCLUDED.updated_by, updated_at = now()`, [c.schoolId, b.prefix, b.includeSession, b.digits, c.userId]);
  const nx = await nextNumber(pool, c.schoolId, 'TC', await numberSession(pool, c.schoolId, null));
  ok(res, { ...nx.settings, example: nx.docNo });
}));

router.get('/tc/prefill/:studentId', h(async (req, res) => {
  const c = await ctx(req, { superAllowed: false });
  const p = await prefillStudent(pool, c.schoolId, z.string().uuid().parse(req.params.studentId));
  if (!p) throw notFound('Student');
  const t = await currentTemplate(pool, c.schoolId, 'TC');
  const issued = await activeTc(pool, p.student.id);
  const nx = await nextNumber(pool, c.schoolId, 'TC', await numberSession(pool, c.schoolId, p.enrollment?.session_id));
  ok(res, { ...p, templateSaved: !!t?.current_version_id, layout: t?.layout ?? null, issued, suggestedNo: nx.docNo });
}));

router.get('/tc/students', h(async (req, res) => {
  const c = await ctx(req, { superAllowed: false });
  const q = z.object({ q: z.string().trim().min(1).max(80) }).parse(req.query);
  ok(res, await many(pool, `
    SELECT sp.id, sp.admission_number, TRIM(CONCAT(sp.first_name, ' ', sp.last_name)) AS name, sp.father_name,
           c.name AS class_name, s.name AS section,
           (SELECT d.doc_no FROM issued_documents d WHERE d.student_id = sp.id AND d.doc_type = 'TC' AND d.status = 'ISSUED') AS tc_no
      FROM student_profiles sp JOIN users u ON u.id = sp.user_id
      LEFT JOIN classes c ON c.id = sp.current_class_id LEFT JOIN sections s ON s.id = sp.current_section_id
     WHERE u.school_id = $1 AND (sp.admission_number ILIKE '%' || $2 || '%' OR CONCAT(sp.first_name, ' ', sp.last_name) ILIKE '%' || $2 || '%'
           OR sp.father_name ILIKE '%' || $2 || '%')
     ORDER BY (sp.admission_number = $2) DESC, sp.first_name LIMIT 15`, [c.schoolId, q.q]));
}));

router.post('/tc/preview', h(async (req, res) => {
  const c = await ctx(req, { superAllowed: false });
  const b = z.object({ studentId: z.string().uuid(), values: tcValues.default({}), issueDate: z.string().regex(isoDate).optional(),
    docNo: z.string().trim().max(60).optional() }).parse(req.body);
  const t = await currentTemplate(pool, c.schoolId, 'TC');
  if (!t?.current_version_id) throw badRequest('NO_TEMPLATE', 'Save the TC template in Masters → Document Templates first');
  const layout = t.layout as Layout;
  const p = await prefillStudent(pool, c.schoolId, b.studentId);
  if (!p) throw notFound('Student');
  const tcNo = b.docNo || (await nextNumber(pool, c.schoolId, 'TC', await numberSession(pool, c.schoolId, p.enrollment?.session_id))).docNo;
  const values = { ...mergeValues(layout, p.values, b.values), tc_no: tcNo, issue_date: dmy(b.issueDate ?? today()) };
  sendPdf(res, await renderPdf(layout, values, await loadAssets(pool, c.schoolId, layout), { watermark: 'Preview', labels: { title: 'Transfer Certificate' } }), 'tc-preview');
}));

router.post('/tc/issue', h(async (req, res) => {
  const c = await ctx(req, { superAllowed: false });
  const b = z.object({
    studentId: z.string().uuid(), values: tcValues.default({}),
    issueDate: z.string().regex(isoDate).optional(), exitPeriodId: z.number().int().positive().nullable().optional(),
    docNo: z.string().trim().min(1).max(60).regex(/^[A-Za-z0-9/-]+$/, 'TC No.: use letters, numbers, / and - only').optional(),
  }).parse(req.body);
  const issueDate = b.issueDate ?? today();
  if (issueDate > today()) throw badRequest('FUTURE_DATE', 'Issue date cannot be in the future');

  const out = await withTx(async (cl) => {
    await cl.query('SELECT pg_advisory_xact_lock(1004, hashtext($1::text))', [b.studentId]);
    if (await activeTc(cl, b.studentId)) throw conflict('TC_EXISTS', 'A TC has already been issued to this student. Cancel it first to issue a new one');
    const t = await currentTemplate(cl, c.schoolId, 'TC');
    if (!t?.current_version_id) throw badRequest('NO_TEMPLATE', 'Save the TC template in Masters → Document Templates first');
    const layout = t.layout as Layout;
    const p = await prefillStudent(cl, c.schoolId, b.studentId);
    if (!p) throw notFound('Student');
    const values = mergeValues(layout, p.values, b.values);

    // TC month: unpaid dues from this month onward become zero
    let exitPeriodId: number | null = null;
    if (p.enrollment && p.periods.length) {
      if (!b.exitPeriodId) throw badRequest('MONTH_REQUIRED', 'Choose the TC month');
      if (!p.periods.some((x) => x.id === b.exitPeriodId)) throw badRequest('BAD_MONTH', 'The TC month does not belong to the student\'s session');
      exitPeriodId = b.exitPeriodId;
    }

    // Number: the next in the series unless typed by the admin; the series continues from the highest used
    await cl.query(`SELECT pg_advisory_xact_lock(1005, hashtext($1::text))`, [`${c.schoolId}:TC`]);
    const session = await numberSession(cl, c.schoolId, p.enrollment?.session_id);
    const sessionId = session.id;
    const nx = await nextNumber(cl, c.schoolId, 'TC', session);
    const docNo = b.docNo || nx.docNo;
    if (await one(cl, `SELECT 1 FROM issued_documents WHERE school_id = $1 AND doc_type = 'TC' AND lower(doc_no) = lower($2)`, [c.schoolId, docNo])) {
      throw conflict('DUPLICATE_NO', `TC No. ${docNo} is already used. Next free number: ${nx.docNo}`);
    }
    // Typed numbers in the same format move the series forward
    const seq = docNo === nx.docNo ? nx.next : (() => {
      const head = formatNo(nx.settings, session, 0).replace(/0+$/, '');
      return docNo.startsWith(head) && /^\d+$/.test(docNo.slice(head.length)) ? Number(docNo.slice(head.length)) : 0;
    })();
    if (seq > 0) {
      await cl.query(`INSERT INTO document_counters (school_id, doc_type, session_id, last_no) VALUES ($1,'TC',$2,$3)
                      ON CONFLICT (school_id, doc_type, session_id) DO UPDATE SET last_no = GREATEST(document_counters.last_no, EXCLUDED.last_no)`,
      [c.schoolId, sessionId, seq]);
    }
    values.tc_no = docNo;
    values.issue_date = dmy(issueDate);

    const row = await one(cl, `
      INSERT INTO issued_documents (school_id, doc_type, student_id, session_id, enrollment_id, doc_no, issue_date, template_version_id,
                                    data, exit_period_id, issued_by)
      VALUES ($1,'TC',$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id, doc_no`,
    [c.schoolId, b.studentId, sessionId, p.enrollment?.id ?? null, docNo, issueDate, t.current_version_id, JSON.stringify(values), exitPeriodId, c.userId]);

    // Student app login is switched off while the TC stands
    const login = await one(cl, `UPDATE users u SET is_active = FALSE FROM student_profiles sp
                                  WHERE sp.id = $1 AND u.id = sp.user_id AND u.is_active RETURNING u.id`, [b.studentId]);
    if (login) await cl.query('UPDATE issued_documents SET login_disabled = TRUE WHERE id = $1', [row.id]);

    let feeConflicts = 0;
    if (p.enrollment) {
      const leaving = toIso(values.leaving_date) ?? issueDate;
      await cl.query(`UPDATE fee_enrollments SET exit_status = 'TC', exit_period_id = $2, exit_date = $3 WHERE id = $1`, [p.enrollment.id, exitPeriodId, leaving]);
      const r = await generateDues(cl, { schoolId: c.schoolId, sessionId: p.enrollment.session_id, enrollmentId: p.enrollment.id });
      feeConflicts = r.conflicts?.length ?? 0;
    }
    return { id: Number(row.id), docNo: row.doc_no, feeConflicts };
  });
  ok(res, out, 201);
}));

router.get('/tc/issued', h(async (req, res) => {
  const c = await ctx(req, { superAllowed: false });
  const q = z.object({ q: z.string().trim().max(80).optional(), status: z.enum(['ISSUED', 'CANCELLED']).optional(), sessionId: z.string().uuid().optional() }).parse(req.query);
  ok(res, await many(pool, `
    SELECT d.id, d.doc_no, d.issue_date::text AS issue_date, d.status, d.print_count, d.issued_at, d.cancelled_at, d.cancel_reason,
           d.data->>'student_name' AS student_name, d.data->>'admission_number' AS admission_number,
           d.data->>'current_class' AS class_name, d.data->>'father_name' AS father_name,
           v.version_no, COALESCE(u.full_name, '') AS issued_by_name, COALESCE(cu.full_name, '') AS cancelled_by_name,
           y.label AS session_name, p.name AS exit_month
      FROM issued_documents d JOIN document_template_versions v ON v.id = d.template_version_id
      LEFT JOIN v_fee_users u ON u.id = d.issued_by LEFT JOIN v_fee_users cu ON cu.id = d.cancelled_by
      LEFT JOIN academic_years y ON y.id = d.session_id LEFT JOIN fee_periods p ON p.id = d.exit_period_id
     WHERE d.school_id = $1 AND d.doc_type = 'TC' AND ($2::text IS NULL OR d.status = $2)
       AND ($4::uuid IS NULL OR d.session_id = $4)
       AND ($3::text IS NULL OR d.doc_no ILIKE '%' || $3 || '%' OR d.data->>'student_name' ILIKE '%' || $3 || '%'
            OR d.data->>'admission_number' ILIKE '%' || $3 || '%')
     ORDER BY d.issued_at DESC LIMIT 1000`, [c.schoolId, q.status ?? null, q.q || null, q.sessionId ?? null]));
}));

router.get('/tc/issued/:id/pdf', h(async (req, res) => {
  const c = await ctx(req, { superAllowed: false });
  const id = z.coerce.number().int().parse(req.params.id);
  const duplicate = req.query.copy === 'duplicate';
  const d = await one(pool, `
    SELECT d.doc_no, d.status, d.data, v.layout FROM issued_documents d JOIN document_template_versions v ON v.id = d.template_version_id
     WHERE d.id = $1 AND d.school_id = $2 AND d.doc_type = 'TC'`, [id, c.schoolId]);
  if (!d) throw notFound('TC');
  const layout = d.layout as Layout;
  const watermark = d.status === 'CANCELLED' ? 'Cancelled' : duplicate ? 'Duplicate' : undefined;
  const pdf = await renderPdf(layout, d.data, await loadAssets(pool, c.schoolId, layout), { watermark, labels: { title: `Transfer Certificate ${d.doc_no}` } });
  await pool.query('UPDATE issued_documents SET print_count = print_count + 1 WHERE id = $1', [id]);
  sendPdf(res, pdf, `TC ${d.doc_no}${duplicate ? ' duplicate' : ''}`, req.query.download !== '1');
}));

router.post('/tc/issued/:id/cancel', h(async (req, res) => {
  const c = await ctx(req, { superAllowed: false });
  const id = z.coerce.number().int().parse(req.params.id);
  const b = z.object({ reason: z.string().trim().min(3).max(500) }).parse(req.body);
  await withTx(async (cl) => {
    const d = await one(cl, `SELECT id, status, enrollment_id, student_id, login_disabled FROM issued_documents WHERE id = $1 AND school_id = $2 AND doc_type = 'TC' FOR UPDATE`, [id, c.schoolId]);
    if (!d) throw notFound('TC');
    if (d.status === 'CANCELLED') throw badRequest('ALREADY_CANCELLED', 'This TC is already cancelled');
    await cl.query(`UPDATE issued_documents SET status = 'CANCELLED', cancelled_by = $2, cancelled_at = now(), cancel_reason = $3 WHERE id = $1`, [id, c.userId, b.reason]);
    if (d.login_disabled) {
      await cl.query('UPDATE users u SET is_active = TRUE FROM student_profiles sp WHERE sp.id = $1 AND u.id = sp.user_id', [d.student_id]);
    }
    if (d.enrollment_id) {
      const e = await one(cl, `UPDATE fee_enrollments SET exit_status = NULL, exit_period_id = NULL, exit_date = NULL
                               WHERE id = $1 AND exit_status = 'TC' RETURNING session_id`, [d.enrollment_id]);
      if (e) await generateDues(cl, { schoolId: c.schoolId, sessionId: e.session_id, enrollmentId: Number(d.enrollment_id) });
    }
  });
  ok(res, { id, status: 'CANCELLED' });
}));

router.use(feeErrorHandler);

export default router;
