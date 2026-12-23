/**
 * Marks Entry, mounted at /api/v1/marks (admins and teachers).
 *
 *   GET  /context?sessionId                 sessions, and the classes / sections / tests the user may open
 *   GET  /sheet?sessionId&classId&sectionId&testKey     students x subjects of one test
 *   PUT  /sheet                              save changed cells (all checked first; any error saves nothing)
 *   GET  /excel?...same as sheet              Excel sheet to fill
 *   POST /excel  (multipart: file + same)    upload the filled sheet (whole file rejected on any error)
 *   GET  /term?sessionId&classId&sectionId&termKey      attendance, remark, co-scholastic grades of a term
 *   PUT  /term                               save term data (admin and class teacher)
 *   POST /lock                               lock / unlock a class + test (admin)
 *   GET  /status?sessionId                   entry progress per class, section and test
 *   GET  /logs?sessionId&classId             change log
 */
import { Router, Response, NextFunction } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { AuthenticatedRequest } from '../../types/auth.types';
import { buildMultiRowValues, chunkArray } from '../../utils/batchSql';
import { feePool as pool, withTx, one, many, h, ok, badRequest, AppError, feeErrorHandler, Db } from '../fees/fee.lib';
import {
  who, withStaff, scopeOf, canSee, canSubject, isClassTeacher, groupOf, testOf, termOf, studentsOf, sectionOf,
  isLocked, parseValue, showValue, logEntry, Who, Scope, Group, Value, cs,
} from './marks.lib';
import { buildMarksExcel, readMarksExcel } from './marks.excel';

const router = Router();

// Student: view own entered marks across published/active tests in current session
router.get('/my-results', authenticateToken as any, requireRole(['STUDENT']) as any, h(async (req, res) => {
  const u = (req as AuthenticatedRequest).user!;
  if (!u.profileId) throw new AppError(404, 'PROFILE_NOT_FOUND', 'Student profile not found');
  const sessions = await many(pool, `SELECT id, label, is_current FROM academic_years WHERE school_id = $1 AND is_active ORDER BY start_date DESC`, [u.schoolId]);
  const sessionId = (typeof req.query.sessionId === 'string' && uuid.safeParse(req.query.sessionId).success ? req.query.sessionId : null)
    ?? sessions.find((s) => s.is_current)?.id ?? sessions[0]?.id ?? null;
  if (!sessionId) { ok(res, { sessionId: null, results: [] }); return; }
  const rows = await many(pool, `
    SELECT m.test_key, m.subject_key, m.marks, m.is_absent, m.updated_at,
           g.structure
      FROM exam_marks m
      JOIN fee_enrollments se ON se.student_id = m.student_id AND se.session_id = m.session_id AND se.school_id = m.school_id
      JOIN exam_group_classes gc ON gc.session_id = m.session_id AND gc.class_id = se.class_id
      JOIN exam_groups g ON g.id = gc.group_id AND g.school_id = m.school_id
     WHERE m.school_id = $1 AND m.session_id = $2 AND m.student_id = $3
     ORDER BY m.test_key, m.subject_key`, [u.schoolId, sessionId, u.profileId]);
  ok(res, { sessionId, results: rows });
}));

router.use(authenticateToken, requireRole(['ADMIN', 'TEACHER']) as any);

const uuid = z.string().uuid();
const key = z.string().regex(/^[a-z0-9_-]{2,40}$/);
const sheetQ = z.object({ sessionId: uuid, classId: uuid, sectionId: uuid, testKey: key, subjectId: uuid.optional() });
const termQ = z.object({ sessionId: uuid, classId: uuid, sectionId: uuid, termKey: key });

async function session(db: Db, schoolId: string, sessionId: string) {
  const y = await one(db, 'SELECT id, label FROM academic_years WHERE id = $1 AND school_id = $2', [sessionId, schoolId]);
  if (!y) throw badRequest('BAD_SESSION', 'Session not found');
  return y;
}

/** User, scope and class group for one class-section; refuses a class-section the user has no access to. */
async function open(req: AuthenticatedRequest, db: Db, q: { sessionId: string; classId: string; sectionId: string }) {
  const w = await withStaff(db, who(req));
  await session(db, w.schoolId, q.sessionId);
  const names = await sectionOf(db, w.schoolId, q.classId, q.sectionId);
  const scope = await scopeOf(db, w, q.sessionId);
  if (!canSee(scope, q.classId, q.sectionId)) {
    throw new AppError(
      403,
      'NO_SUBJECT_ALLOCATION',
      `No subject allocation was found for you in ${names.className} ${names.sectionName} for the selected session. Ask the admin to check Teacher Allocations.`,
    );
  }
  const group = await groupOf(db, w.schoolId, q.sessionId, q.classId);
  return { w, scope, group, names };
}

/** Scholastic subjects of a test, with whether this user may enter them. */
function subjectsFor(g: Group, scope: Scope, classId: string, sectionId: string, testKey: string, subjectId?: string) {
  const sectionKey = cs(classId, sectionId);
  const selectedSubjectName = subjectId
    ? scope.subjectNamesById.get(sectionKey)?.get(subjectId)
    : undefined;
  return g.structure.subjects
    .filter((s) => s.kind === 'SCHOLASTIC' && !s.skipTests.includes(testKey))
    .filter((s) => !subjectId || s.subjectId === subjectId ||
      (s.subjectId === null && selectedSubjectName !== undefined && s.name.trim().toLowerCase() === selectedSubjectName))
    .map((s) => ({ key: s.key, name: s.name, subjectId: s.subjectId, editable: canSubject(scope, classId, sectionId, s.subjectId, s.name) }))
    // Subject teachers see only their own subjects; the admin and class teacher see all
    .filter((s) => isClassTeacher(scope, classId, sectionId) || s.editable);
}

function sheetIssues(
  scope: Scope,
  classId: string,
  sectionId: string,
  testName: string,
  subjectCount: number,
  studentCount: number,
  locked: boolean,
) {
  const issues: { code: string; message: string }[] = [];
  if (locked) {
    issues.push({ code: 'LOCKED', message: `${testName} is locked for this class. Ask the admin to unlock it` });
  }
  if (!studentCount) {
    issues.push({
      code: 'NO_ACTIVE_STUDENTS',
      message: `No active student enrollments were found for this class and section in the selected session. Check student enrollments before entering marks.`,
    });
  }
  if (!subjectCount) {
    issues.push(isClassTeacher(scope, classId, sectionId)
      ? {
          code: 'NO_TEST_SUBJECTS',
          message: `No scholastic subjects are available for ${testName}. Check the subjects and skipped tests in Exam Setup.`,
        }
      : {
          code: 'NO_SUBJECT_ALLOCATION',
          message: `No subject is allocated to you for ${testName} in this class, section, and session. Ask the admin to check Teacher Allocations.`,
        });
  }
  return issues;
}

// ---------------------------------------------------------------------------
router.get('/context', h(async (req, res) => {
  const w = await withStaff(pool, who(req));
  const sessions = await many(pool, `SELECT id, label, is_current FROM academic_years WHERE school_id = $1 AND is_active ORDER BY start_date DESC`, [w.schoolId]);
  const sessionId = (typeof req.query.sessionId === 'string' && uuid.safeParse(req.query.sessionId).success ? req.query.sessionId : null)
    ?? sessions.find((s) => s.is_current)?.id ?? sessions[0]?.id ?? null;
  if (!sessionId) { ok(res, { sessions, sessionId: null, isAdmin: w.admin, classes: [] }); return; }
  await session(pool, w.schoolId, sessionId);
  const scope = await scopeOf(pool, w, sessionId);
  const sectionIds = [...new Set(
    [...scope.classTeacher, ...scope.subjects.keys()]
      .map((section) => section.slice(section.indexOf('|') + 1))
      .filter(Boolean),
  )];
  const rows = await many(pool, `
    SELECT c.id AS class_id, c.name AS class_name, g.group_id, g.structure,
           s.id AS section_id, s.name AS section_name,
           COALESCE((SELECT json_agg(l.test_key ORDER BY l.test_key) FROM exam_locks l WHERE l.school_id = $1 AND l.session_id = $2 AND l.class_id = c.id), '[]') AS locked
      FROM classes c
      JOIN sections s ON s.class_id = c.id
      LEFT JOIN LATERAL (
        SELECT eg.id AS group_id, eg.structure
          FROM exam_group_classes gc
          JOIN exam_groups eg ON eg.id = gc.group_id AND eg.school_id = $1
         WHERE gc.session_id = $2 AND gc.class_id = c.id
         ORDER BY eg.id
         LIMIT 1
      ) g ON TRUE
     WHERE c.school_id = $1
       AND (
         s.id = ANY($3::uuid[])
         OR ($4::boolean AND g.group_id IS NOT NULL
             AND (s.is_active OR EXISTS (SELECT 1 FROM fee_enrollments e WHERE e.section_id = s.id AND e.session_id = $2)))
       )
     ORDER BY c.sort_order NULLS LAST,
              NULLIF(regexp_replace(c.name, '\\D', '', 'g'), '')::int NULLS FIRST,
              c.name, s.name`, [w.schoolId, sessionId, sectionIds, scope.admin]);
  type ContextClass = {
    id: string;
    name: string;
    groupId: number | null;
    configured: boolean;
    locked: string[];
    sections: {
      id: string;
      name: string;
      role: 'ADMIN' | 'CLASS_TEACHER' | 'SUBJECT_TEACHER';
      subjectIdsByTest: Record<string, string[]>;
    }[];
    terms: { key: string; name: string; attendance: 'AUTO' | 'MANUAL'; tests: { key: string; name: string; maxMarks: number }[] }[];
  };
  const classesById = new Map<string, ContextClass>();
  for (const r of rows) {
    const structure = r.structure as Group['structure'] | null;
    let cls = classesById.get(r.class_id);
    if (!cls) {
      cls = {
        id: r.class_id,
        name: r.class_name,
        groupId: r.group_id === null ? null : Number(r.group_id),
        configured: r.group_id !== null,
        locked: Array.isArray(r.locked) ? r.locked as string[] : [],
        sections: [],
        terms: structure?.terms.map((t) => ({
          key: t.key,
          name: t.name,
          attendance: t.attendance.mode,
          tests: t.tests.map((x) => ({ key: x.key, name: x.name, maxMarks: x.maxMarks })),
        })) ?? [],
      };
      classesById.set(r.class_id, cls);
    }
    const sectionKey = cs(r.class_id, r.section_id);
    const allocatedSubjectIds = [...(scope.subjects.get(sectionKey) ?? [])];
    const allocatedSubjectNames = scope.subjectNamesById.get(sectionKey) ?? new Map<string, string>();
    const subjectIdsByTest = Object.fromEntries((structure?.terms ?? []).flatMap((term) =>
      term.tests.map((test) => {
        const subjectIds = new Set<string>();
        for (const subject of structure?.subjects ?? []) {
          if (subject.kind !== 'SCHOLASTIC' || subject.skipTests.includes(test.key)) continue;
          const subjectName = subject.name.trim().toLowerCase();
          const allowed = isClassTeacher(scope, r.class_id, r.section_id) ||
            (subject.subjectId
              ? scope.subjects.get(sectionKey)?.has(subject.subjectId) === true
              : scope.subjectNames.get(sectionKey)?.has(subjectName) === true);
          if (!allowed) continue;
          if (subject.subjectId) {
            subjectIds.add(subject.subjectId);
          } else {
            for (const subjectId of allocatedSubjectIds) {
              if (allocatedSubjectNames.get(subjectId) === subjectName) subjectIds.add(subjectId);
            }
          }
        }
        return [test.key, [...subjectIds]];
      }),
    ));
    cls.sections.push({
      id: r.section_id,
      name: r.section_name,
      role: scope.admin ? 'ADMIN' : scope.classTeacher.has(cs(r.class_id, r.section_id)) ? 'CLASS_TEACHER' : 'SUBJECT_TEACHER',
      subjectIdsByTest,
    });
  }
  const classes = [...classesById.values()];
  ok(res, { sessions, sessionId, isAdmin: w.admin, classes });
}));

router.get('/sheet', h(async (req, res) => {
  const q = sheetQ.parse(req.query);
  const { w, scope, group, names } = await open(req, pool, q);
  const { term, test } = testOf(group, q.testKey);
  const subjects = subjectsFor(group, scope, q.classId, q.sectionId, q.testKey, q.subjectId);
  const students = await studentsOf(pool, w.schoolId, q.sessionId, q.classId, q.sectionId);
  const rows = await many(pool, `SELECT student_id, subject_key, marks, is_absent FROM exam_marks WHERE school_id = $4 AND session_id = $1 AND test_key = $2 AND student_id = ANY($3::uuid[])`,
    [q.sessionId, q.testKey, students.map((s) => s.id), w.schoolId]);
  const marks: Record<string, Record<string, number | 'AB'>> = {};
  for (const r of rows) (marks[r.student_id] ??= {})[r.subject_key] = r.is_absent ? 'AB' : Number(r.marks);
  const lock = await isLocked(pool, w.schoolId, q.sessionId, q.classId, q.testKey);
  const status = sheetIssues(scope, q.classId, q.sectionId, test.name, subjects.length, students.length, !!lock);
  ok(res, {
    configured: true,
    className: names.className, sectionName: names.sectionName, groupName: group.name,
    term: { key: term.key, name: term.name }, test: { key: test.key, name: test.name, maxMarks: test.maxMarks },
    subjects: subjects.map(({ subjectId: _s, ...x }) => x), students, marks,
    locked: lock ? { at: lock.locked_at, by: lock.locked_by_name ?? 'Admin' } : null,
    status,
    canEdit: !lock && students.length > 0 && subjects.some((subject) => subject.editable),
    reason: status[0]?.message ?? null,
    canLock: scope.admin,
  });
}));

type Entry = { studentId: string; subjectKey: string; value: unknown };

/** Checks every cell first; saves only when all are fine. Returns how many cells changed. */
async function saveMarks(c: Db, w: Who, scope: Scope, group: Group, q: z.infer<typeof sheetQ>, entries: Entry[], action: 'MARKS' | 'IMPORT', rowLabel?: (e: Entry) => string) {
  const { term, test } = testOf(group, q.testKey);
  if (await isLocked(c, w.schoolId, q.sessionId, q.classId, q.testKey)) {
    throw new AppError(423, 'LOCKED', `${test.name} is locked for this class. Ask the admin to unlock it`);
  }
  const students = new Map((await studentsOf(c, w.schoolId, q.sessionId, q.classId, q.sectionId)).map((s) => [s.id, s]));
  const availableSubjects = subjectsFor(group, scope, q.classId, q.sectionId, q.testKey, q.subjectId);
  const issues = sheetIssues(scope, q.classId, q.sectionId, test.name, availableSubjects.length, students.size, false);
  const blocker = issues[0];
  if (blocker) throw badRequest(blocker.code, blocker.message);
  const subjects = new Map(availableSubjects.map((s) => [s.key, s]));
  const errors: { row?: string; student?: string; subject?: string; message: string }[] = [];
  const valid: { e: Entry; v: Value | null }[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    const st = students.get(e.studentId);
    const sub = subjects.get(e.subjectKey);
    const where = rowLabel ? rowLabel(e) : undefined;
    if (!st) { errors.push({ row: where, message: 'Student is not in this class-section (or has left)' }); continue; }
    if (!sub) { errors.push({ row: where, student: st.name, message: 'This subject is not in this test' }); continue; }
    if (!sub.editable) { errors.push({ row: where, student: st.name, subject: sub.name, message: `You cannot enter ${sub.name}` }); continue; }
    const k = `${e.studentId}|${e.subjectKey}`;
    if (seen.has(k)) { errors.push({ row: where, student: st.name, subject: sub.name, message: 'Entered twice' }); continue; }
    seen.add(k);
    const v = parseValue(e.value, test.maxMarks);
    if (typeof v === 'string') { errors.push({ row: where, student: st.name, subject: sub.name, message: v }); continue; }
    valid.push({ e, v });
  }
  if (errors.length) {
    const first = errors.slice(0, 8).map((x) => [x.row, x.student, x.subject].filter(Boolean).join(' / ') + `: ${x.message}`);
    throw badRequest('INVALID_MARKS', `Nothing was saved: ${errors.length} cell${errors.length === 1 ? ' has' : 's have'} a problem. ${first.join('; ')}${errors.length > 8 ? ' …' : ''}`, errors);
  }
  const old = new Map((await many(c, `SELECT student_id, subject_key, marks, is_absent FROM exam_marks
      WHERE school_id = $4 AND session_id = $1 AND test_key = $2 AND student_id = ANY($3::uuid[]) FOR UPDATE`,
    [q.sessionId, q.testKey, [...new Set(valid.map((x) => x.e.studentId))], w.schoolId])).map((r) => [`${r.student_id}|${r.subject_key}`, r]));
  const logs: string[] = [];
  const toDelete: Array<{ studentId: string; subjectKey: string }> = [];
  const toUpsert: Array<{ studentId: string; subjectKey: string; marks: number | null; absent: boolean }> = [];
  for (const { e, v } of valid) {
    const before = old.get(`${e.studentId}|${e.subjectKey}`);
    const was = showValue(before);
    const now = v === null ? 'blank' : v.absent ? 'AB' : String(v.marks);
    if (was === now) continue;
    if (v === null) {
      toDelete.push({ studentId: e.studentId, subjectKey: e.subjectKey });
    } else {
      toUpsert.push({ studentId: e.studentId, subjectKey: e.subjectKey, marks: v.marks, absent: v.absent });
    }
    const st = students.get(e.studentId)!;
    logs.push(`${st.name} (${st.adm_no}) · ${subjects.get(e.subjectKey)!.name} · ${test.name}: ${was} → ${now}`);
  }
  for (const chunk of chunkArray(toDelete, 250)) {
    await c.query(
      `DELETE FROM exam_marks em
        USING UNNEST($4::uuid[], $5::text[]) AS del(student_id, subject_key)
        WHERE em.school_id = $1 AND em.session_id = $2 AND em.test_key = $3
          AND em.student_id = del.student_id AND em.subject_key = del.subject_key`,
      [w.schoolId, q.sessionId, q.testKey, chunk.map((d) => d.studentId), chunk.map((d) => d.subjectKey)]
    );
  }
  for (const chunk of chunkArray(toUpsert, 250)) {
    const params: unknown[] = [];
    for (const u of chunk) {
      params.push(
        w.schoolId, q.sessionId, group.id, q.classId, q.sectionId, u.studentId,
        term.key, q.testKey, u.subjectKey, u.marks, u.absent, w.userId
      );
    }
    const valuesSql = buildMultiRowValues(chunk.length, 12);
    await c.query(
      `INSERT INTO exam_marks (
         school_id, session_id, group_id, class_id, section_id, student_id,
         term_key, test_key, subject_key, marks, is_absent, updated_by
       ) VALUES ${valuesSql}
       ON CONFLICT (session_id, student_id, test_key, subject_key) DO UPDATE SET
         marks = EXCLUDED.marks, is_absent = EXCLUDED.is_absent, group_id = EXCLUDED.group_id, class_id = EXCLUDED.class_id,
         section_id = EXCLUDED.section_id, term_key = EXCLUDED.term_key, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      params
    );
  }
  await logEntry(c, w, q.sessionId, q.classId, q.sectionId, action, logs);
  return logs.length;
}

router.put('/sheet', h(async (req, res) => {
  const b = sheetQ.extend({
    entries: z.array(z.object({ studentId: uuid, subjectKey: key, value: z.union([z.string().max(20), z.number(), z.null()]) })).max(5000),
  }).parse(req.body);
  const changed = await withTx(async (c) => {
    const { w, scope, group } = await open(req, c, b);
    return saveMarks(c, w, scope, group, b, b.entries, 'MARKS');
  });
  ok(res, { changed, configured: true, locked: false, canEdit: true, reason: null });
}));

// ---------------------------------------------------------------------------
router.get('/excel', h(async (req, res) => {
  const q = sheetQ.parse(req.query);
  const { w, scope, group, names } = await open(req, pool, q);
  const { term, test } = testOf(group, q.testKey);
  const subjects = subjectsFor(group, scope, q.classId, q.sectionId, q.testKey, q.subjectId).filter((s) => s.editable);
  if (!subjects.length) throw badRequest('NO_SUBJECTS', 'You have no subject to enter in this test');
  const students = await studentsOf(pool, w.schoolId, q.sessionId, q.classId, q.sectionId);
  const rows = await many(pool, `SELECT student_id, subject_key, marks, is_absent FROM exam_marks WHERE school_id = $4 AND session_id = $1 AND test_key = $2 AND student_id = ANY($3::uuid[])`, [q.sessionId, q.testKey, students.map((s) => s.id), w.schoolId]);
  const marks = new Map(rows.map((r) => [`${r.student_id}|${r.subject_key}`, r.is_absent ? 'AB' : Number(r.marks)]));
  const y = await session(pool, req.user!.schoolId, q.sessionId);
  const buf = await buildMarksExcel({
    title: `${names.className} ${names.sectionName} · ${term.name} · ${test.name} (max ${test.maxMarks}) · ${y.label}`,
    meta: { sessionId: q.sessionId, classId: q.classId, sectionId: q.sectionId, testKey: q.testKey },
    maxMarks: test.maxMarks, subjects, students, value: (sid, sk) => marks.get(`${sid}|${sk}`) ?? null,
  });
  const file = `Marks ${names.className} ${names.sectionName} ${test.name}`.replace(/[^A-Za-z0-9 _-]/g, '').replace(/\s+/g, ' ').trim();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${file}.xlsx"`);
  res.send(buf);
}));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
router.post('/excel', (req, res: Response, next: NextFunction) => {
  upload.single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) { res.status(400).json({ success: false, error: err.code === 'LIMIT_FILE_SIZE' ? 'The Excel file must be 5 MB or smaller' : 'Upload failed' }); return; }
    if (err) { next(err); return; }
    next();
  });
}, h(async (req, res) => {
  const q = sheetQ.parse(req.body);
  const file = (req as AuthenticatedRequest & { file?: Express.Multer.File }).file;
  if (!file) throw badRequest('NO_FILE', 'Choose the filled Excel file');
  if (!/\.xlsx$/i.test(file.originalname)) throw badRequest('BAD_FILE', 'Upload the .xlsx file downloaded from Marks Entry');
  const out = await withTx(async (c) => {
    const { w, scope, group, names } = await open(req, c, q);
    const { test } = testOf(group, q.testKey);
    const sheet = await readMarksExcel(file.buffer);
    if (sheet.meta.sessionId !== q.sessionId || sheet.meta.classId !== q.classId || sheet.meta.sectionId !== q.sectionId || sheet.meta.testKey !== q.testKey) {
      throw badRequest('WRONG_FILE', `This file is for another class, section or test. Download the sheet for ${names.className} ${names.sectionName} · ${test.name} and fill that`);
    }
    const students = await studentsOf(c, w.schoolId, q.sessionId, q.classId, q.sectionId);
    const byAdm = new Map(students.map((s) => [String(s.adm_no).trim().toLowerCase(), s]));
    const entries: (Entry & { row: number })[] = [];
    const problems: string[] = [];
    for (const r of sheet.rows) {
      const st = byAdm.get(r.admNo.toLowerCase());
      if (!st) { problems.push(`Row ${r.row}: admission no ${r.admNo} is not in ${names.className} ${names.sectionName}`); continue; }
      // Blank cells leave the saved marks as they are
      for (const [subjectKey, value] of Object.entries(r.values)) if (value !== null && String(value).trim() !== '') entries.push({ row: r.row, studentId: st.id, subjectKey, value });
    }
    if (problems.length) throw badRequest('INVALID_MARKS', `File not imported: ${problems.slice(0, 8).join('; ')}${problems.length > 8 ? ' …' : ''}`, problems);
    const changed = await saveMarks(c, w, scope, group, q, entries, 'IMPORT', (e) => `Row ${(e as Entry & { row: number }).row}`);
    return { changed, rows: sheet.rows.length };
  });
  ok(res, out);
}));

// ---------------------------------------------------------------------------
router.get('/term', h(async (req, res) => {
  const q = termQ.parse(req.query);
  const { w, scope, group, names } = await open(req, pool, q);
  const term = termOf(group, q.termKey);
  const students = await studentsOf(pool, w.schoolId, q.sessionId, q.classId, q.sectionId);
  const data = await many(pool, `SELECT student_id, days_present, working_days, remark, grades FROM exam_term_data
      WHERE school_id = $4 AND session_id = $1 AND term_key = $2 AND student_id = ANY($3::uuid[])`, [q.sessionId, q.termKey, students.map((s) => s.id), w.schoolId]);
  const coSubjects = group.structure.subjects.filter((s) => s.kind === 'CO_SCHOLASTIC').map((s) => ({ key: s.key, name: s.name }));
  const scale = group.co_scholastic_scale_id
    ? await one(pool, 'SELECT bands FROM exam_grade_scales WHERE id = $1 AND school_id = $2', [group.co_scholastic_scale_id, w.schoolId]) : null;
  const grades = scale ? (scale.bands as { grade: string; description?: string }[]).map((b) => ({ grade: b.grade, description: b.description ?? '' }))
    : ['A', 'B', 'C', 'D', 'E'].map((g) => ({ grade: g, description: '' }));
  // Automatic attendance from the attendance register between the term dates
  let auto: Record<string, { present: number; total: number }> = {};
  if (term.attendance.mode === 'AUTO' && term.attendance.from && term.attendance.to) {
    const a = await many(pool, `
      SELECT student_id, count(*) FILTER (WHERE status = 'PRESENT')::int AS present, count(*)::int AS total
        FROM student_attendance_records WHERE school_id = $4 AND student_id = ANY($1::uuid[]) AND attendance_date BETWEEN $2 AND $3 GROUP BY student_id`,
      [students.map((s) => s.id), term.attendance.from, term.attendance.to, w.schoolId]);
    auto = Object.fromEntries(a.map((r) => [r.student_id, { present: r.present, total: r.total }]));
  }
  const remarks = await many(pool, 'SELECT text FROM exam_remarks WHERE school_id = $1 ORDER BY sort_order NULLS LAST, text', [req.user!.schoolId]);
  ok(res, {
    className: names.className, sectionName: names.sectionName,
    term: { key: term.key, name: term.name, attendance: term.attendance },
    canEdit: isClassTeacher(scope, q.classId, q.sectionId),
    students, coSubjects, grades, remarks: remarks.map((r) => r.text), auto,
    data: Object.fromEntries(data.map((d) => [d.student_id, {
      daysPresent: d.days_present === null ? null : Number(d.days_present), workingDays: d.working_days === null ? null : Number(d.working_days),
      remark: d.remark ?? '', grades: d.grades ?? {},
    }])),
  });
}));

router.put('/term', h(async (req, res) => {
  const b = termQ.extend({
    entries: z.array(z.object({
      studentId: uuid,
      daysPresent: z.number().min(0).max(400).nullable(), workingDays: z.number().min(0).max(400).nullable(),
      remark: z.string().trim().max(500, 'Remark can be at most 500 characters').default(''),
      grades: z.record(key, z.string().trim().max(10).nullable()).default({}),
    })).max(1000),
  }).parse(req.body);
  const changed = await withTx(async (c) => {
    const { w, scope, group } = await open(req, c, b);
    if (!isClassTeacher(scope, b.classId, b.sectionId)) throw new AppError(403, 'FORBIDDEN', 'Only the class teacher or the admin can enter attendance, remarks and grades');
    const term = termOf(group, b.termKey);
    const manual = term.attendance.mode === 'MANUAL';
    const students = new Map((await studentsOf(c, w.schoolId, b.sessionId, b.classId, b.sectionId)).map((s) => [s.id, s]));
    const coKeys = new Map(group.structure.subjects.filter((s) => s.kind === 'CO_SCHOLASTIC').map((s) => [s.key, s.name]));
    const scale = group.co_scholastic_scale_id ? await one(c, 'SELECT bands FROM exam_grade_scales WHERE id = $1 AND school_id = $2', [group.co_scholastic_scale_id, w.schoolId]) : null;
    const allowed = new Set(scale ? (scale.bands as { grade: string }[]).map((x) => x.grade) : ['A', 'B', 'C', 'D', 'E']);
    const errors: string[] = [];
    for (const e of b.entries) {
      const st = students.get(e.studentId);
      if (!st) { errors.push('A student is not in this class-section (or has left)'); continue; }
      if (manual && e.daysPresent !== null && e.workingDays !== null && e.daysPresent > e.workingDays) errors.push(`${st.name}: days present is more than working days`);
      if (manual && ((e.daysPresent ?? 0) * 2 % 1 !== 0 || (e.workingDays ?? 0) * 2 % 1 !== 0)) errors.push(`${st.name}: days can be whole or .5 only`);
      for (const [k, g] of Object.entries(e.grades)) {
        if (!coKeys.has(k)) errors.push(`${st.name}: unknown co-scholastic subject`);
        else if (g && !allowed.has(g)) errors.push(`${st.name}: ${coKeys.get(k)} grade ${g} is not in the grading scale (${[...allowed].join(', ')})`);
      }
    }
    if (errors.length) throw badRequest('INVALID_TERM', `Nothing was saved: ${errors.slice(0, 8).join('; ')}${errors.length > 8 ? ' …' : ''}`, errors);
    const old = new Map((await many(c, `SELECT * FROM exam_term_data WHERE school_id = $4 AND session_id = $1 AND term_key = $2 AND student_id = ANY($3::uuid[]) FOR UPDATE`,
      [b.sessionId, b.termKey, b.entries.map((e) => e.studentId), w.schoolId])).map((r) => [r.student_id, r]));
    const logs: string[] = [];
    const termDeleteIds: string[] = [];
    const termUpsert: Array<{ studentId: string; dp: number | null; wd: number | null; remark: string | null; gradesJson: string }> = [];
    for (const e of b.entries) {
      const st = students.get(e.studentId)!;
      const grades = Object.fromEntries(Object.entries(e.grades).filter(([, g]) => g));
      const dp = manual ? e.daysPresent : null; const wd = manual ? e.workingDays : null;
      const o = old.get(e.studentId);
      const before = o ? { dp: o.days_present === null ? null : Number(o.days_present), wd: o.working_days === null ? null : Number(o.working_days), remark: o.remark ?? '', grades: o.grades ?? {} } : { dp: null, wd: null, remark: '', grades: {} };
      const parts: string[] = [];
      if (manual && (before.dp !== dp || before.wd !== wd)) parts.push(`attendance ${before.dp ?? '-'}/${before.wd ?? '-'} → ${dp ?? '-'}/${wd ?? '-'}`);
      if (before.remark !== e.remark) parts.push('remark changed');
      for (const k of new Set([...Object.keys(before.grades), ...Object.keys(grades)])) {
        const g0 = (before.grades as Record<string, string>)[k] ?? '-'; const g1 = grades[k] ?? '-';
        if (g0 !== g1) parts.push(`${coKeys.get(k) ?? k} ${g0} → ${g1}`);
      }
      if (!parts.length) continue;
      if (dp === null && wd === null && !e.remark && !Object.keys(grades).length) {
        termDeleteIds.push(e.studentId);
      } else {
        termUpsert.push({ studentId: e.studentId, dp, wd, remark: e.remark || null, gradesJson: JSON.stringify(grades) });
      }
      logs.push(`${st.name} (${st.adm_no}) · ${term.name}: ${parts.join('; ')}`);
    }
    if (termDeleteIds.length > 0) {
      await c.query(
        'DELETE FROM exam_term_data WHERE school_id = $1 AND session_id = $2 AND term_key = $3 AND student_id = ANY($4::uuid[])',
        [w.schoolId, b.sessionId, b.termKey, termDeleteIds]
      );
    }
    for (const chunk of chunkArray(termUpsert, 250)) {
      const params: unknown[] = [];
      for (const u of chunk) {
        params.push(
          w.schoolId, b.sessionId, group.id, b.classId, b.sectionId, u.studentId,
          b.termKey, u.dp, u.wd, u.remark, u.gradesJson, w.userId
        );
      }
      const valuesSql = buildMultiRowValues(chunk.length, 12);
      await c.query(
        `INSERT INTO exam_term_data (
           school_id, session_id, group_id, class_id, section_id, student_id,
           term_key, days_present, working_days, remark, grades, updated_by
         ) VALUES ${valuesSql}
         ON CONFLICT (session_id, student_id, term_key) DO UPDATE SET
           days_present = EXCLUDED.days_present, working_days = EXCLUDED.working_days,
           remark = EXCLUDED.remark, grades = EXCLUDED.grades, group_id = EXCLUDED.group_id, class_id = EXCLUDED.class_id,
           section_id = EXCLUDED.section_id, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        params
      );
    }
    await logEntry(c, w, b.sessionId, b.classId, b.sectionId, 'TERM', logs);
    return logs.length;
  });
  ok(res, { changed });
}));

// ---------------------------------------------------------------------------
router.post('/lock', h(async (req, res) => {
  const b = z.object({ sessionId: uuid, classId: uuid, testKey: key, locked: z.boolean() }).parse(req.body);
  const w = who(req);
  if (!w.admin) throw new AppError(403, 'FORBIDDEN', 'Only the admin can lock or unlock marks');
  await withTx(async (c) => {
    await session(c, w.schoolId, b.sessionId);
    const names = await sectionOf(c, w.schoolId, b.classId, null);
    const group = await groupOf(c, w.schoolId, b.sessionId, b.classId);
    const { test } = testOf(group, b.testKey);
    if (b.locked) {
      const r = await c.query(`INSERT INTO exam_locks (school_id, session_id, class_id, test_key, locked_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
        [w.schoolId, b.sessionId, b.classId, b.testKey, w.userId]);
      if (r.rowCount) await logEntry(c, w, b.sessionId, b.classId, null, 'LOCK', [`Locked ${test.name} of ${names.className}`]);
    } else {
      const r = await c.query('DELETE FROM exam_locks WHERE school_id = $4 AND session_id = $1 AND class_id = $2 AND test_key = $3', [b.sessionId, b.classId, b.testKey, w.schoolId]);
      if (r.rowCount) await logEntry(c, w, b.sessionId, b.classId, null, 'UNLOCK', [`Unlocked ${test.name} of ${names.className}`]);
    }
  });
  ok(res, { locked: b.locked });
}));

router.get('/status', h(async (req, res) => {
  const sessionId = uuid.parse(req.query.sessionId);
  const w = await withStaff(pool, who(req));
  await session(pool, w.schoolId, sessionId);
  const scope = await scopeOf(pool, w, sessionId);
  const groups = await many(pool, `
    SELECT c.id AS class_id, c.name AS class_name, g.structure
      FROM exam_group_classes gc JOIN exam_groups g ON g.id = gc.group_id JOIN classes c ON c.id = gc.class_id
     WHERE gc.session_id = $1 AND g.school_id = $2
     ORDER BY c.sort_order NULLS LAST, NULLIF(regexp_replace(c.name, '\\D', '', 'g'), '')::int NULLS FIRST, c.name`, [sessionId, w.schoolId]);
  const strength = await many(pool, `
    SELECT e.class_id, e.section_id, s.name AS section_name, count(*)::int AS n FROM fee_enrollments e JOIN sections s ON s.id = e.section_id
     WHERE e.school_id = $1 AND e.session_id = $2 AND e.exit_status IS NULL GROUP BY e.class_id, e.section_id, s.name ORDER BY s.name`, [w.schoolId, sessionId]);
  const filled = await many(pool, `
    SELECT e.class_id, e.section_id, m.test_key, count(*)::int AS n FROM exam_marks m
      JOIN fee_enrollments e ON e.student_id = m.student_id AND e.session_id = m.session_id AND e.school_id = m.school_id AND e.exit_status IS NULL
     WHERE m.school_id = $2 AND m.session_id = $1 GROUP BY e.class_id, e.section_id, m.test_key`, [sessionId, w.schoolId]);
  const locks = new Set((await many(pool, 'SELECT class_id, test_key FROM exam_locks WHERE school_id = $2 AND session_id = $1', [sessionId, w.schoolId])).map((r) => `${r.class_id}|${r.test_key}`));
  const fill = new Map(filled.map((r) => [`${r.class_id}|${r.section_id}|${r.test_key}`, r.n]));
  const out = [];
  for (const g of groups) {
    const s = g.structure as Group['structure'];
    for (const sec of strength.filter((x) => x.class_id === g.class_id)) {
      if (!canSee(scope, g.class_id, sec.section_id)) continue;
      const tests = s.terms.flatMap((t) => t.tests.map((x) => {
        const subjects = s.subjects.filter((y) => y.kind === 'SCHOLASTIC' && !y.skipTests.includes(x.key)).length;
        return { termName: t.name, key: x.key, name: x.name, expected: subjects * sec.n, filled: fill.get(`${g.class_id}|${sec.section_id}|${x.key}`) ?? 0, locked: locks.has(`${g.class_id}|${x.key}`) };
      }));
      out.push({ classId: g.class_id, className: g.class_name, sectionId: sec.section_id, sectionName: sec.section_name, students: sec.n, tests });
    }
  }
  ok(res, out);
}));

router.get('/logs', h(async (req, res) => {
  const q = z.object({ sessionId: uuid, classId: uuid }).parse(req.query);
  const w = await withStaff(pool, who(req));
  const scope = await scopeOf(pool, w, q.sessionId);
  const allowedSections = scope.admin ? null : [...new Set([...scope.classTeacher, ...scope.subjects.keys()].filter((k) => k.startsWith(`${q.classId}|`)).map((k) => k.split('|')[1]))];
  if (allowedSections && !allowedSections.length) throw new AppError(403, 'FORBIDDEN', 'You are not a teacher of this class');
  ok(res, await many(pool, `
    SELECT l.id, l.action, l.message, l.changed_at, COALESCE(p.full_name, fu.full_name, 'System') AS changed_by_name
      FROM exam_entry_logs l LEFT JOIN admin_user_profiles p ON p.user_id = l.changed_by LEFT JOIN v_fee_users fu ON fu.id = l.changed_by
     WHERE l.school_id = $1 AND l.session_id = $2 AND l.class_id = $3 AND ($4::uuid[] IS NULL OR l.section_id = ANY($4::uuid[]) OR l.section_id IS NULL)
     ORDER BY l.changed_at DESC, l.id DESC LIMIT 300`, [w.schoolId, q.sessionId, q.classId, allowedSections]));
}));

router.use(feeErrorHandler);
export default router;
