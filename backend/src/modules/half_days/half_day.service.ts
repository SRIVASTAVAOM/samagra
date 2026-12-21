import { z } from 'zod';
import { pool } from '../../config/db.config';
import { TokenPayload } from '../../types/auth.types';
import { currentTransportForStudentSql } from '../fees/transport_stop.sql';

const optionalText = (max: number) =>
  z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));
const optionalUuid = z
  .string()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^[0-9a-fA-F-]{36}$/.test(v), 'Invalid id');

export const createHalfDaySchema = z
  .object({
    person_type: z.enum(['STUDENT', 'STAFF']),
    student_id: optionalUuid,
    staff_id: optionalUuid,
    person_name: z.string().trim().min(2, 'Name is required').max(120),
    ref_no: optionalText(40),
    class_or_designation: optionalText(80),
    reason: z.string().trim().min(2, 'Reason is required').max(300),
    leave_at: z
      .string()
      .optional()
      .nullable()
      .transform((v) => (v ? v : null))
      .refine((v) => v === null || !Number.isNaN(Date.parse(v)), 'Leaving time is not valid'),
    return_time: optionalText(40),
    picked_by_name: optionalText(120),
    picked_by_relation: optionalText(40),
    picked_by_mobile: z
      .string()
      .trim()
      .optional()
      .nullable()
      .transform((v) => (v ? v : null))
      .refine((v) => v === null || /^[6-9]\d{9}$/.test(v), 'Mobile number must be 10 digits'),
    approved_by: optionalText(120),
    remarks: optionalText(1000),
  })
  .superRefine((v, ctx) => {
    if (v.person_type === 'STUDENT') {
      if (!v.picked_by_name) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['picked_by_name'], message: 'Picked up by is required for a student' });
      if (!v.picked_by_relation) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['picked_by_relation'], message: 'Relation is required for a student' });
      if (!v.picked_by_mobile) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['picked_by_mobile'], message: 'Mobile number of the person picking up is required' });
    }
  });

export type CreateHalfDayInput = z.infer<typeof createHalfDaySchema>;

// transport_info: the student's current { stop, route, bus_no } from Fees > Transport (NULL = no transport / staff).
const COLUMNS = `id, pass_no, person_type, student_id, staff_id, person_name, ref_no, class_or_designation, reason,
  leave_at, return_time, picked_by_name, picked_by_relation, picked_by_mobile, approved_by, remarks, created_at,
  CASE WHEN half_days.student_id IS NULL THEN NULL
       ELSE ${currentTransportForStudentSql('half_days.student_id', 'half_days.school_id')} END AS transport_info`;

export class HalfDayService {
  /** Passes of one IST date (default today), newest first. */
  static async list(user: TokenPayload, filters: { date?: string; type?: string; search?: string }) {
    const date = filters.date && /^\d{4}-\d{2}-\d{2}$/.test(filters.date) ? filters.date : null;
    const params: unknown[] = [user.schoolId, date];
    const where = [
      'school_id = $1',
      `(leave_at AT TIME ZONE 'Asia/Kolkata')::date = COALESCE($2::date, (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date)`,
    ];
    if (filters.type === 'STUDENT' || filters.type === 'STAFF') {
      params.push(filters.type);
      where.push(`person_type = $${params.length}`);
    }
    if (filters.search?.trim()) {
      params.push(`%${filters.search.trim()}%`);
      const p = `$${params.length}`;
      where.push(`(person_name ILIKE ${p} OR pass_no ILIKE ${p} OR ref_no ILIKE ${p} OR picked_by_name ILIKE ${p})`);
    }
    const { rows } = await pool.query(
      `SELECT ${COLUMNS} FROM half_days WHERE ${where.join(' AND ')} ORDER BY leave_at DESC, id DESC LIMIT 300`,
      params
    );
    return rows;
  }

  static async create(user: TokenPayload, input: CreateHalfDayInput) {
    const isStudent = input.person_type === 'STUDENT';

    // A linked profile must belong to this school.
    if (isStudent && input.student_id) {
      const ok = await pool.query(
        `SELECT 1 FROM student_profiles sp JOIN users u ON u.id = sp.user_id WHERE sp.id = $1 AND u.school_id = $2`,
        [input.student_id, user.schoolId]
      );
      if (!ok.rows.length) throw Object.assign(new Error('Student not found'), { statusCode: 404 });
    }
    if (!isStudent && input.staff_id) {
      const ok = await pool.query(
        `SELECT 1 FROM staff_profiles sp JOIN users u ON u.id = sp.user_id WHERE sp.id = $1 AND u.school_id = $2`,
        [input.staff_id, user.schoolId]
      );
      if (!ok.rows.length) throw Object.assign(new Error('Staff member not found'), { statusCode: 404 });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`gate-pass-no:${user.schoolId}`]);
      const yearRes = await client.query(
        `SELECT TO_CHAR(COALESCE($1::timestamptz, CURRENT_TIMESTAMP) AT TIME ZONE 'Asia/Kolkata', 'YYYY') AS y`,
        [input.leave_at]
      );
      const prefix = `GP-${yearRes.rows[0].y}-`;
      const last = await client.query(
        `SELECT pass_no FROM half_days WHERE school_id = $1 AND pass_no LIKE $2 ORDER BY pass_no DESC LIMIT 1`,
        [user.schoolId, `${prefix}%`]
      );
      const next = last.rows.length ? Number(String(last.rows[0].pass_no).slice(prefix.length)) + 1 : 1;
      const passNo = `${prefix}${String(next).padStart(4, '0')}`;

      const { rows } = await client.query(
        `INSERT INTO half_days (school_id, pass_no, person_type, student_id, staff_id, person_name, ref_no,
           class_or_designation, reason, leave_at, return_time, picked_by_name, picked_by_relation,
           picked_by_mobile, approved_by, remarks, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10::timestamptz, CURRENT_TIMESTAMP), $11, $12, $13,
           $14, $15, $16, $17)
         RETURNING ${COLUMNS}`,
        [
          user.schoolId, passNo, input.person_type,
          isStudent ? input.student_id : null, isStudent ? null : input.staff_id,
          input.person_name, input.ref_no, input.class_or_designation, input.reason, input.leave_at,
          isStudent ? null : input.return_time,
          isStudent ? input.picked_by_name : null, isStudent ? input.picked_by_relation : null,
          isStudent ? input.picked_by_mobile : null,
          input.approved_by, input.remarks, user.userId,
        ]
      );
      await client.query('COMMIT');
      return rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
