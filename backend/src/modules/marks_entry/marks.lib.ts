/**
 * Marks Entry: who may enter what, the class group of a class, students of a
 * sheet, and checking one value.
 *
 * Access
 *   Admin            every class, subject, term data and the lock
 *   Class teacher    own class-section: every subject, attendance, remarks, co-scholastic grades
 *   Subject teacher  only subjects given in Teacher Allocations for that session and class-section
 * A subject of the class group that is not linked to the Subjects master can be
 * entered only by the admin and the class teacher.
 */
import { Pool, PoolClient } from 'pg';
import { AppError, badRequest, notFound, one, many } from '../fees/fee.lib';
import { AuthenticatedRequest } from '../../types/auth.types';
import { Structure } from '../exam_setup/setup.schema';

type Db = Pool | PoolClient;

export interface Who { userId: string; schoolId: string; admin: boolean; staffId: string | null }

export function who(req: AuthenticatedRequest): Who {
  const u = req.user;
  if (!u) throw new AppError(401, 'UNAUTHORIZED', 'Please sign in');
  if (!u.schoolId) throw new AppError(403, 'FORBIDDEN', 'No school is linked to this account');
  return { userId: u.userId, schoolId: u.schoolId, admin: (u.roles ?? []).includes('ADMIN'), staffId: null };
}

/** Teacher's staff profile (null for an admin without one). */
export async function withStaff(db: Db, w: Who): Promise<Who> {
  const s = await one(
    db,
    `SELECT sp.id
       FROM staff_profiles sp
       JOIN users u ON u.id = sp.user_id
      WHERE sp.user_id = $1 AND u.school_id = $2`,
    [w.userId, w.schoolId]
  );
  return { ...w, staffId: s?.id ?? null };
}

export interface Scope {
  admin: boolean;
  /** "classId|sectionId" where the user is class teacher */
  classTeacher: Set<string>;
  /** "classId|sectionId" -> subject ids from Teacher Allocations of this session */
  subjects: Map<string, Set<string>>;
  /** "classId|sectionId" -> normalized subject names from Teacher Allocations */
  subjectNames: Map<string, Set<string>>;
  /** "classId|sectionId" -> subject id -> normalized name from Teacher Allocations */
  subjectNamesById: Map<string, Map<string, string>>;
}

export const cs = (classId: string, sectionId: string | null) => `${classId}|${sectionId ?? ''}`;

export async function scopeOf(db: Db, w: Who, sessionId: string): Promise<Scope> {
  const scope: Scope = {
    admin: w.admin,
    classTeacher: new Set(),
    subjects: new Map(),
    subjectNames: new Map(),
    subjectNamesById: new Map(),
  };
  if (w.admin || !w.staffId) return scope;
  for (const r of await many(
    db,
    `SELECT sa.class_id, sa.section_id
       FROM staff_assignments sa
       JOIN classes c ON c.id = sa.class_id AND c.school_id = $2
      WHERE sa.staff_id = $1 AND sa.assignment_type = 'CLASS_TEACHER' AND sa.class_id IS NOT NULL`,
    [w.staffId, w.schoolId]
  )) {
    scope.classTeacher.add(cs(r.class_id, r.section_id));
  }
  for (const r of await many(
    db,
    `SELECT tsa.class_id, tsa.section_id, tsa.subject_id, sub.name AS subject_name
       FROM teacher_subject_allocations tsa
       JOIN classes c ON c.id = tsa.class_id AND c.school_id = $3
       JOIN subjects sub ON sub.id = tsa.subject_id AND sub.school_id = $3
      WHERE tsa.staff_id = $1
        AND (tsa.academic_year_id = $2 OR tsa.academic_year_id IS NULL)
     UNION
     SELECT ts.class_id, ts.section_id, ts.subject_id, sub.name AS subject_name
       FROM timetable_slots ts
       JOIN classes c ON c.id = ts.class_id AND c.school_id = $3
       JOIN subjects sub ON sub.id = ts.subject_id AND sub.school_id = $3
      WHERE ts.teacher_id = $1 AND ts.school_id = $3
        AND (ts.academic_year_id = $2 OR ts.academic_year_id IS NULL)
        AND ts.subject_id IS NOT NULL`,
    [w.staffId, sessionId, w.schoolId]
  )) {
    const k = cs(r.class_id, r.section_id);
    if (!scope.subjects.has(k)) scope.subjects.set(k, new Set());
    scope.subjects.get(k)!.add(r.subject_id);
    if (!scope.subjectNames.has(k)) scope.subjectNames.set(k, new Set());
    const subjectName = String(r.subject_name).trim().toLowerCase();
    scope.subjectNames.get(k)!.add(subjectName);
    if (!scope.subjectNamesById.has(k)) scope.subjectNamesById.set(k, new Map());
    scope.subjectNamesById.get(k)!.set(r.subject_id, subjectName);
  }
  return scope;
}

export const isClassTeacher = (s: Scope, classId: string, sectionId: string | null) => s.admin || s.classTeacher.has(cs(classId, sectionId));

/** May the user enter marks of this subject in this class-section? */
export function canSubject(s: Scope, classId: string, sectionId: string | null, subjectId: string | null, subjectName?: string) {
  if (isClassTeacher(s, classId, sectionId)) return true;
  const k = cs(classId, sectionId);
  if (subjectId) return !!s.subjects.get(k)?.has(subjectId);
  return !!subjectName && !!s.subjectNames.get(k)?.has(subjectName.trim().toLowerCase());
}

/** Any access to this class-section at all? */
export const canSee = (s: Scope, classId: string, sectionId: string | null) =>
  isClassTeacher(s, classId, sectionId) || (s.subjects.get(cs(classId, sectionId))?.size ?? 0) > 0;

export interface Group { id: number; name: string; structure: Structure; co_scholastic_scale_id: number | null }

/** The class group (Exam Setup) of a class in a session. */
export async function groupOf(db: Db, schoolId: string, sessionId: string, classId: string): Promise<Group> {
  const g = await one(db, `
    SELECT g.id, g.name, g.structure, g.co_scholastic_scale_id FROM exam_group_classes gc JOIN exam_groups g ON g.id = gc.group_id
     WHERE gc.session_id = $1 AND gc.class_id = $2 AND g.school_id = $3`, [sessionId, classId, schoolId]);
  if (!g) throw badRequest('NO_EXAM_SETUP', 'This class has no Exam Setup in this session. Add it to a class group in Exam Setup first');
  return { ...g, id: Number(g.id) };
}

export function testOf(g: Group, testKey: string) {
  for (const t of g.structure.terms) {
    const x = t.tests.find((y) => y.key === testKey);
    if (x) return { term: t, test: x };
  }
  throw notFound('Test');
}

export function termOf(g: Group, termKey: string) {
  const t = g.structure.terms.find((x) => x.key === termKey);
  if (!t) throw notFound('Term');
  return t;
}

/** Students of a class-section in a session who have not left (TC / Left / Passed Out are not shown). */
export async function studentsOf(db: Db, schoolId: string, sessionId: string, classId: string, sectionId: string | null) {
  return many(db, `
    SELECT sp.id, sp.admission_number AS adm_no, sp.roll_number AS roll_no,
           TRIM(CONCAT(sp.first_name, ' ', sp.last_name)) AS name
      FROM fee_enrollments e
      JOIN student_profiles sp ON sp.id = e.student_id
      JOIN users u ON u.id = sp.user_id
     WHERE e.school_id = $1 AND e.session_id = $2 AND e.class_id = $3 AND e.section_id IS NOT DISTINCT FROM $4
       AND e.exit_status IS NULL AND sp.is_active = TRUE AND u.is_active = TRUE
     ORDER BY NULLIF(regexp_replace(COALESCE(sp.roll_number, ''), '\\D', '', 'g'), '')::int NULLS LAST, sp.roll_number, sp.first_name, sp.last_name`,
    [schoolId, sessionId, classId, sectionId]);
}

export async function sectionOf(db: Db, schoolId: string, classId: string, sectionId: string | null) {
  const c = await one(db, 'SELECT id, name FROM classes WHERE id = $1 AND school_id = $2', [classId, schoolId]);
  if (!c) throw notFound('Class');
  if (!sectionId) return { className: c.name as string, sectionName: '' };
  const s = await one(db, 'SELECT name FROM sections WHERE id = $1 AND class_id = $2', [sectionId, classId]);
  if (!s) throw notFound('Section');
  return { className: c.name as string, sectionName: s.name as string };
}

export async function isLocked(db: Db, schoolId: string, sessionId: string, classId: string, testKey: string) {
  return one(db, `SELECT l.locked_at, COALESCE(p.full_name, fu.full_name) AS locked_by_name
                    FROM exam_locks l LEFT JOIN admin_user_profiles p ON p.user_id = l.locked_by LEFT JOIN v_fee_users fu ON fu.id = l.locked_by
                   WHERE l.school_id = $1 AND l.session_id = $2 AND l.class_id = $3 AND l.test_key = $4`, [schoolId, sessionId, classId, testKey]);
}

export type Value = { absent: true; marks: null } | { absent: false; marks: number };

/**
 * One cell: blank -> null (no value), "AB" -> absent, else a number from 0 to max
 * in steps of 0.5. Returns an error message for anything else.
 */
export function parseValue(raw: unknown, max: number): Value | null | string {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (s === '') return null;
  if (s.toUpperCase() === 'AB') return { absent: true, marks: null };
  if (!/^\d+(\.\d+)?$/.test(s)) return `'${s}' is not marks (use a number, or AB for absent)`;
  const n = Number(s);
  if (n * 2 !== Math.trunc(n * 2)) return `${s}: marks can be whole or .5 only`;
  if (n > max) return `${s} is more than the maximum ${max}`;
  return { absent: false, marks: n };
}

export const showValue = (v: { is_absent: boolean; marks: string | number | null } | null | undefined) =>
  !v ? 'blank' : v.is_absent ? 'AB' : String(Number(v.marks));

export async function logEntry(db: Db, w: Who, sessionId: string, classId: string, sectionId: string | null, action: string, messages: string[]) {
  if (!messages.length) return;
  await db.query(
    `INSERT INTO exam_entry_logs (school_id, session_id, class_id, section_id, action, message, changed_by)
     SELECT $1, $2, $3, $4, $5, m, $6 FROM unnest($7::text[]) AS m`,
    [w.schoolId, sessionId, classId, sectionId, action, w.userId, messages]);
}
