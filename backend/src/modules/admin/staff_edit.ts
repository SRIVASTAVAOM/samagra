/**
 * Edit Staff: bank details, "class teacher of" and "subjects taught" of one staff member.
 * The other fields are saved by AdminRepository.updateStaff, which calls saveStaffEdit in the same transaction.
 */
import { Request, Response } from 'express';
import { z } from 'zod';
import { sendErrorResponse } from '../../utils/errorResponse';
import { accessOf } from '../admin_users/access.guard';
import { Db, feePool as pool, many, one } from '../fees/fee.lib';
import { logActivity, PayUser } from '../payroll/payroll.lib';

const uuid = z.string().uuid();
const section = z.object({ class_id: uuid, section_id: uuid });
const subject = section.extend({ subject_id: uuid });

/** A field that is not sent stays as it is; a blank bank field is cleared. */
const editSchema = z.object({
  bank_account_no: z.string().nullable().optional()
    .transform((v) => (v === undefined ? undefined : (v ?? '').replace(/\s+/g, '') || null))
    .refine((v) => !v || /^\d{6,20}$/.test(v), 'Bank account no. must be 6 to 20 digits'),
  bank_ifsc: z.string().nullable().optional()
    .transform((v) => (v === undefined ? undefined : (v ?? '').trim().toUpperCase() || null))
    .refine((v) => !v || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), 'IFSC code must be 11 characters, like SBIN0001234'),
  class_teacher_of: z.array(section).max(50).optional(),
  subjects_taught: z.array(subject).max(200).optional(),
  /** true after the admin agreed to take over a class or subject from another teacher */
  replace_assigned: z.boolean().optional(),
});
export type StaffEdit = z.infer<typeof editSchema>;

type SectionRow = z.infer<typeof section>;
type SubjectRow = z.infer<typeof subject>;

export class StaffEditError extends Error {
  constructor(public statusCode: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

export function readStaffEdit(data: unknown): StaffEdit {
  const r = editSchema.safeParse(data);
  if (!r.success) throw new StaffEditError(400, 'BAD_STAFF_DETAILS', r.error.issues[0].message);
  return r.data;
}

const keyOf = (r: SectionRow & { subject_id?: string }) => [r.class_id, r.section_id, r.subject_id ?? ''].join('|');

/** What to add and what to remove to get from the stored rows to the sent rows. */
export function changes<T extends SectionRow & { subject_id?: string }>(stored: T[], sent: T[]): { add: T[]; remove: T[] } {
  const want = new Map(sent.map((r) => [keyOf(r), r]));
  const have = new Map(stored.map((r) => [keyOf(r), r]));
  return {
    add: [...want].filter(([k]) => !have.has(k)).map(([, r]) => r),
    remove: [...have].filter(([k]) => !want.has(k)).map(([, r]) => r),
  };
}

const classTeacherOf = (db: Db, staffId: string) => many<SectionRow>(db, `
  SELECT DISTINCT class_id, section_id FROM staff_assignments
   WHERE staff_id = $1 AND assignment_type = 'CLASS_TEACHER' AND class_id IS NOT NULL AND section_id IS NOT NULL`, [staffId]);

const subjectsTaught = (db: Db, staffId: string) => many<SubjectRow>(db, `
  SELECT DISTINCT class_id, section_id, subject_id FROM teacher_subject_allocations WHERE staff_id = $1`, [staffId]);

/** Name of the class and section, only when both belong to the school. */
async function sectionName(db: Db, schoolId: string, r: SectionRow): Promise<string> {
  const row = await one<{ name: string }>(db, `
    SELECT c.name || ' ' || s.name AS name FROM sections s JOIN classes c ON c.id = s.class_id
     WHERE s.id = $1 AND c.id = $2 AND c.school_id = $3`, [r.section_id, r.class_id, schoolId]);
  if (!row) throw new StaffEditError(400, 'BAD_CLASS', 'A selected class or section was not found. Choose it again.');
  return row.name;
}

const teacherName = `TRIM(CONCAT(sp.first_name, ' ', sp.last_name))`;

/** Runs inside the caller's transaction; the caller has checked that the staff member belongs to the school. */
export async function saveStaffEdit(db: Db, u: PayUser, staffId: string, e: StaffEdit): Promise<void> {
  if (e.bank_account_no !== undefined || e.bank_ifsc !== undefined) {
    const old = await one<Record<string, string | null>>(db,
      'SELECT bank_account_no, bank_ifsc FROM staff_profiles WHERE id = $1 FOR UPDATE', [staffId]);
    for (const field of ['bank_account_no', 'bank_ifsc'] as const) {
      const value = e[field];
      if (value === undefined || (old?.[field] || null) === value) continue;
      await db.query(`UPDATE staff_profiles SET ${field} = $2 WHERE id = $1`, [staffId, value]);
      await logActivity(db, u, { action: 'BANK_UPDATE', entity: 'staff', staffId, field, oldValue: old?.[field], newValue: value });
    }
  }

  const teacher = e.class_teacher_of && changes(await classTeacherOf(db, staffId), e.class_teacher_of);
  const subjects = e.subjects_taught && changes(await subjectsTaught(db, staffId), e.subjects_taught);

  // Someone else already has it: say who, and change nothing until the admin agrees
  const taken: string[] = [];
  for (const r of teacher?.add ?? []) {
    const name = await sectionName(db, u.schoolId, r);
    const other = await one<{ name: string }>(db, `
      SELECT ${teacherName} AS name FROM staff_assignments sa JOIN staff_profiles sp ON sp.id = sa.staff_id
       WHERE sa.class_id = $1 AND sa.section_id = $2 AND sa.assignment_type = 'CLASS_TEACHER' AND sa.staff_id <> $3 LIMIT 1`,
      [r.class_id, r.section_id, staffId]);
    if (other) taken.push(`${name}: class teacher is ${other.name}`);
  }
  for (const r of subjects?.add ?? []) {
    const name = await sectionName(db, u.schoolId, r);
    const sub = await one<{ name: string }>(db, 'SELECT name FROM subjects WHERE id = $1 AND school_id = $2', [r.subject_id, u.schoolId]);
    if (!sub) throw new StaffEditError(400, 'BAD_SUBJECT', 'A selected subject was not found. Choose it again.');
    const other = await one<{ name: string }>(db, `
      SELECT ${teacherName} AS name FROM teacher_subject_allocations t JOIN staff_profiles sp ON sp.id = t.staff_id
       WHERE t.class_id = $1 AND t.section_id = $2 AND t.subject_id = $3 AND t.staff_id <> $4 LIMIT 1`,
      [r.class_id, r.section_id, r.subject_id, staffId]);
    if (other) taken.push(`${name}, ${sub.name}: taught by ${other.name}`);
  }
  if (taken.length && !e.replace_assigned) {
    throw new StaffEditError(409, 'ALREADY_ASSIGNED', `Already assigned to another teacher. ${taken.join('; ')}`, { taken });
  }

  for (const r of teacher?.remove ?? []) {
    await db.query(`DELETE FROM staff_assignments WHERE staff_id = $1 AND class_id = $2 AND section_id = $3 AND assignment_type = 'CLASS_TEACHER'`,
      [staffId, r.class_id, r.section_id]);
  }
  for (const r of teacher?.add ?? []) {
    await db.query(`DELETE FROM staff_assignments WHERE class_id = $1 AND section_id = $2 AND assignment_type = 'CLASS_TEACHER'`, [r.class_id, r.section_id]);
    await db.query(`INSERT INTO staff_assignments (staff_id, class_id, section_id, assignment_type) VALUES ($1, $2, $3, 'CLASS_TEACHER')`,
      [staffId, r.class_id, r.section_id]);
  }

  for (const r of subjects?.remove ?? []) {
    await db.query('DELETE FROM teacher_subject_allocations WHERE staff_id = $1 AND class_id = $2 AND section_id = $3 AND subject_id = $4',
      [staffId, r.class_id, r.section_id, r.subject_id]);
  }
  if (subjects?.add.length) {
    const year = await one<{ id: string }>(db,
      'SELECT id FROM academic_years WHERE school_id = $1 ORDER BY is_current DESC, created_at DESC LIMIT 1', [u.schoolId]);
    if (!year) throw new StaffEditError(400, 'NO_YEAR', 'Add an academic year before assigning subjects.');
    for (const r of subjects.add) {
      await db.query('INSERT INTO class_subjects (class_id, subject_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r.class_id, r.subject_id]);
      await db.query('DELETE FROM teacher_subject_allocations WHERE class_id = $1 AND section_id = $2 AND subject_id = $3',
        [r.class_id, r.section_id, r.subject_id]);
      await db.query(`INSERT INTO teacher_subject_allocations (staff_id, class_id, section_id, subject_id, academic_year_id) VALUES ($1, $2, $3, $4, $5)`,
        [staffId, r.class_id, r.section_id, r.subject_id, year.id]);
    }
  }
}

/** GET /api/v1/admin/staff/:id/edit-details : not part of the staff list, because other screens read that list. */
export async function getStaffEdit(req: Request, res: Response): Promise<void> {
  try {
    const u = (req as Request & { user: PayUser }).user;
    const access = await accessOf(u.userId);
    if (access.limited && !access.keys.has('/staff')) throw new StaffEditError(403, 'FORBIDDEN', 'You do not have access to staff details');
    const id = uuid.parse(req.params.id);
    const bank = await one(pool, `SELECT sp.bank_account_no, sp.bank_ifsc FROM staff_profiles sp JOIN users us ON us.id = sp.user_id
                                   WHERE sp.id = $1 AND us.school_id = $2`, [id, u.schoolId]);
    if (!bank) throw new StaffEditError(404, 'NOT_FOUND', 'Staff member not found');
    const [class_teacher_of, subjects_taught] = await Promise.all([
      many(pool, `SELECT DISTINCT sa.class_id, sa.section_id, c.name AS class_name, s.name AS section_name
                    FROM staff_assignments sa JOIN classes c ON c.id = sa.class_id JOIN sections s ON s.id = sa.section_id
                   WHERE sa.staff_id = $1 AND sa.assignment_type = 'CLASS_TEACHER' ORDER BY 3, 4`, [id]),
      many(pool, `SELECT DISTINCT t.class_id, t.section_id, t.subject_id, c.name AS class_name, s.name AS section_name, sub.name AS subject_name
                    FROM teacher_subject_allocations t JOIN classes c ON c.id = t.class_id JOIN sections s ON s.id = t.section_id
                    JOIN subjects sub ON sub.id = t.subject_id WHERE t.staff_id = $1 ORDER BY 4, 5, 6`, [id]),
    ]);
    res.json({ success: true, data: { ...bank, class_teacher_of, subjects_taught } });
  } catch (error) {
    sendErrorResponse(res, error, 'Failed to load staff details', { context: 'getStaffEdit' });
  }
}
