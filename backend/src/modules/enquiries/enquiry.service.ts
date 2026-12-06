import { z } from 'zod';
import { pool } from '../../config/db.config';
import { TokenPayload } from '../../types/auth.types';

export const ENQUIRY_STATUSES = ['NEW', 'FOLLOW_UP', 'VISITED', 'ADMITTED', 'CLOSED'] as const;

const optionalText = (max: number) =>
  z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));
const optionalDate = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Date must be YYYY-MM-DD');
const mobile = z.string().trim().regex(/^[6-9]\d{9}$/, 'Mobile number must be 10 digits');

export const createEnquirySchema = z.object({
  enquiry_date: optionalDate,
  student_name: z.string().trim().min(2, 'Student name is required').max(120),
  gender: z.enum(['Male', 'Female', 'Other']).optional().nullable(),
  date_of_birth: optionalDate,
  class_sought: z.string().trim().min(1, 'Class is required').max(50),
  previous_school: optionalText(150),
  previous_class: optionalText(50),
  father_name: z.string().trim().min(2, 'Father name is required').max(120),
  mother_name: optionalText(120),
  mobile,
  alternate_mobile: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^[6-9]\d{9}$/.test(v), 'Alternate mobile must be 10 digits'),
  email: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || z.string().email().safeParse(v).success, 'Email is not valid'),
  address: optionalText(500),
  city: optionalText(80),
  source: optionalText(30),
  reference_name: optionalText(120),
  transport_needed: z.boolean().optional().default(false),
  follow_up_date: optionalDate,
  remarks: optionalText(1000),
});

export const updateStatusSchema = z.object({
  status: z.enum(ENQUIRY_STATUSES),
  follow_up_date: optionalDate,
  remarks: optionalText(1000),
});

export type CreateEnquiryInput = z.infer<typeof createEnquirySchema>;
export type UpdateStatusInput = z.infer<typeof updateStatusSchema>;

const COLUMNS = `id, enquiry_no, TO_CHAR(enquiry_date, 'YYYY-MM-DD') AS enquiry_date, student_name, gender,
  TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS date_of_birth, class_sought, previous_school, previous_class,
  father_name, mother_name, mobile, alternate_mobile, email, address, city, source, reference_name,
  transport_needed, TO_CHAR(follow_up_date, 'YYYY-MM-DD') AS follow_up_date, status, remarks, created_at`;

export class EnquiryService {
  static async list(user: TokenPayload, filters: { status?: string; search?: string }) {
    const params: unknown[] = [user.schoolId];
    const where = ['school_id = $1'];
    if (filters.status && (ENQUIRY_STATUSES as readonly string[]).includes(filters.status)) {
      params.push(filters.status);
      where.push(`status = $${params.length}`);
    }
    if (filters.search?.trim()) {
      params.push(`%${filters.search.trim()}%`);
      const p = `$${params.length}`;
      where.push(`(student_name ILIKE ${p} OR father_name ILIKE ${p} OR mobile ILIKE ${p} OR enquiry_no ILIKE ${p})`);
    }
    const { rows } = await pool.query(
      `SELECT ${COLUMNS} FROM admission_enquiries WHERE ${where.join(' AND ')}
       ORDER BY enquiry_date DESC, id DESC LIMIT 500`,
      params
    );
    const counts = await pool.query(
      `SELECT status, COUNT(*)::int AS count FROM admission_enquiries WHERE school_id = $1 GROUP BY status`,
      [user.schoolId]
    );
    return { items: rows, counts: Object.fromEntries(counts.rows.map((r) => [r.status, r.count])) };
  }

  static async create(user: TokenPayload, input: CreateEnquiryInput) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // One enquiry number at a time per school, so two desks never get the same number.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`enquiry-no:${user.schoolId}`]);

      const year = (input.enquiry_date ?? new Date().toISOString().slice(0, 10)).slice(0, 4);
      const prefix = `ENQ-${year}-`;
      const last = await client.query(
        `SELECT enquiry_no FROM admission_enquiries
         WHERE school_id = $1 AND enquiry_no LIKE $2 ORDER BY enquiry_no DESC LIMIT 1`,
        [user.schoolId, `${prefix}%`]
      );
      const next = last.rows.length ? Number(String(last.rows[0].enquiry_no).slice(prefix.length)) + 1 : 1;
      const enquiryNo = `${prefix}${String(next).padStart(4, '0')}`;

      const { rows } = await client.query(
        `INSERT INTO admission_enquiries (
           school_id, enquiry_no, enquiry_date, student_name, gender, date_of_birth, class_sought,
           previous_school, previous_class, father_name, mother_name, mobile, alternate_mobile, email,
           address, city, source, reference_name, transport_needed, follow_up_date, status, remarks, created_by)
         VALUES ($1, $2, COALESCE($3::date, CURRENT_DATE), $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
           $15, $16, $17, $18, $19, $20, $21, $22, $23)
         RETURNING ${COLUMNS}`,
        [
          user.schoolId, enquiryNo, input.enquiry_date, input.student_name, input.gender ?? null,
          input.date_of_birth, input.class_sought, input.previous_school, input.previous_class,
          input.father_name, input.mother_name, input.mobile, input.alternate_mobile, input.email,
          input.address, input.city, input.source, input.reference_name, input.transport_needed,
          input.follow_up_date, input.follow_up_date ? 'FOLLOW_UP' : 'NEW', input.remarks, user.userId,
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

  static async updateStatus(user: TokenPayload, id: number, input: UpdateStatusInput) {
    const { rows } = await pool.query(
      `UPDATE admission_enquiries
          SET status = $3,
              follow_up_date = $4,
              remarks = COALESCE($5, remarks),
              updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND school_id = $2
        RETURNING ${COLUMNS}`,
      [id, user.schoolId, input.status, input.follow_up_date, input.remarks]
    );
    return rows[0] ?? null;
  }
}
