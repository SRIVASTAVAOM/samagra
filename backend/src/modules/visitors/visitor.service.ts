import { z } from 'zod';
import { pool } from '../../config/db.config';
import { TokenPayload } from '../../types/auth.types';

const optionalText = (max: number) =>
  z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));

/** Photos are resized in the browser; ~400 KB of base64 is far more than a 480px JPEG needs. */
const MAX_PHOTO_LENGTH = 400_000;

export const createVisitorSchema = z
  .object({
    visitor_type: z.enum(['PARENT', 'OTHER']),
    visitor_name: z.string().trim().min(2, 'Visitor name is required').max(120),
    mobile: z.string().trim().regex(/^[6-9]\d{9}$/, 'Mobile number must be 10 digits'),
    address: optionalText(300),
    persons_count: z.coerce.number().int().min(1, 'At least 1 person').max(50).optional().default(1),
    purpose: z.string().trim().min(2, 'Purpose of visit is required').max(60),
    whom_to_meet: optionalText(120),
    student_name: optionalText(120),
    student_class: optionalText(50),
    id_proof_type: optionalText(30),
    id_proof_no: optionalText(40),
    vehicle_no: optionalText(20),
    remarks: optionalText(1000),
    photo: z
      .string()
      .optional()
      .nullable()
      .transform((v) => (v ? v : null))
      .refine((v) => v === null || /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v), 'Photo must be an image')
      .refine((v) => v === null || v.length <= MAX_PHOTO_LENGTH, 'Photo is too large'),
  })
  .superRefine((v, ctx) => {
    if (v.visitor_type === 'PARENT' && !v.student_name) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['student_name'], message: 'Student name is required for a parent visit' });
    }
  });

export type CreateVisitorInput = z.infer<typeof createVisitorSchema>;

const COLUMNS = `id, visitor_no, visitor_type, visitor_name, mobile, address, persons_count, purpose, whom_to_meet,
  student_name, student_class, id_proof_type, id_proof_no, vehicle_no, photo, remarks, check_in_at, check_out_at`;

export class VisitorService {
  /** Visits checked in on one IST date (default today), newest first. */
  static async list(user: TokenPayload, filters: { date?: string; search?: string; inside?: boolean }) {
    const params: unknown[] = [user.schoolId];
    const where = ['school_id = $1'];
    const date = filters.date && /^\d{4}-\d{2}-\d{2}$/.test(filters.date) ? filters.date : null;
    params.push(date);
    where.push(`(check_in_at AT TIME ZONE 'Asia/Kolkata')::date = COALESCE($2::date, (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date)`);
    if (filters.inside) where.push('check_out_at IS NULL');
    if (filters.search?.trim()) {
      params.push(`%${filters.search.trim()}%`);
      const p = `$${params.length}`;
      where.push(`(visitor_name ILIKE ${p} OR mobile ILIKE ${p} OR visitor_no ILIKE ${p} OR student_name ILIKE ${p})`);
    }
    const { rows } = await pool.query(
      `SELECT ${COLUMNS} FROM visitors WHERE ${where.join(' AND ')} ORDER BY check_in_at DESC, id DESC LIMIT 300`,
      params
    );
    return rows;
  }

  static async create(user: TokenPayload, input: CreateVisitorInput) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`visitor-no:${user.schoolId}`]);
      const yearRes = await client.query(`SELECT TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata', 'YYYY') AS y`);
      const prefix = `VIS-${yearRes.rows[0].y}-`;
      const last = await client.query(
        `SELECT visitor_no FROM visitors WHERE school_id = $1 AND visitor_no LIKE $2 ORDER BY visitor_no DESC LIMIT 1`,
        [user.schoolId, `${prefix}%`]
      );
      const next = last.rows.length ? Number(String(last.rows[0].visitor_no).slice(prefix.length)) + 1 : 1;
      const visitorNo = `${prefix}${String(next).padStart(4, '0')}`;

      const isParent = input.visitor_type === 'PARENT';
      const { rows } = await client.query(
        `INSERT INTO visitors (school_id, visitor_no, visitor_type, visitor_name, mobile, address, persons_count,
           purpose, whom_to_meet, student_name, student_class, id_proof_type, id_proof_no, vehicle_no, photo,
           remarks, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         RETURNING ${COLUMNS}`,
        [
          user.schoolId, visitorNo, input.visitor_type, input.visitor_name, input.mobile, input.address,
          input.persons_count, input.purpose, input.whom_to_meet,
          isParent ? input.student_name : null, isParent ? input.student_class : null,
          input.id_proof_type, input.id_proof_no, input.vehicle_no?.toUpperCase() ?? null, input.photo,
          input.remarks, user.userId,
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

  static async checkOut(user: TokenPayload, id: number) {
    const { rows } = await pool.query(
      `UPDATE visitors SET check_out_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND school_id = $2 AND check_out_at IS NULL
        RETURNING ${COLUMNS}`,
      [id, user.schoolId]
    );
    return rows[0] ?? null;
  }
}
