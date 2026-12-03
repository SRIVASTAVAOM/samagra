import { z } from 'zod';
import { pool } from '../../config/db.config';
import { TokenPayload } from '../../types/auth.types';

export const APPLICANT_STATUSES = ['APPLIED', 'SHORTLISTED', 'INTERVIEW', 'SELECTED', 'REJECTED', 'ON_HOLD', 'JOINED'] as const;

export const MAX_DOC_BYTES = 5 * 1024 * 1024;
export const MAX_DOCS = 8;
export const ALLOWED_DOC_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const optionalText = (max: number) =>
  z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));
const optionalDate = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Date must be YYYY-MM-DD');
const optionalNumber = (max: number, label: string) =>
  z
    .union([z.number(), z.string()])
    .optional()
    .nullable()
    .transform((v) => (v === '' || v === null || v === undefined ? null : Number(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= max), `${label} is not valid`);
const optionalMobile = (label: string) =>
  z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^[6-9]\d{9}$/.test(v), `${label} must be 10 digits`);

export const createApplicantSchema = z.object({
  applied_on: optionalDate,
  full_name: z.string().trim().min(2, 'Applicant name is required').max(120),
  gender: z.enum(['Male', 'Female', 'Other']).optional().nullable().or(z.literal('').transform(() => null)),
  date_of_birth: optionalDate,
  mobile: z.string().trim().regex(/^[6-9]\d{9}$/, 'Mobile number must be 10 digits'),
  alternate_mobile: optionalMobile('Alternate mobile'),
  email: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || z.string().email().safeParse(v).success, 'Email is not valid'),
  address: optionalText(300),
  city: optionalText(80),
  post_applied: z.string().trim().min(2, 'Post applied for is required').max(80),
  subject: optionalText(80),
  qualification: optionalText(150),
  experience_years: optionalNumber(60, 'Experience'),
  last_organisation: optionalText(150),
  current_salary: optionalNumber(10_000_000, 'Current salary'),
  expected_salary: optionalNumber(10_000_000, 'Expected salary'),
  notice_period: optionalText(40),
  source: optionalText(40),
  interview_date: optionalDate,
  remarks: optionalText(1000),
});

export const updateStatusSchema = z.object({
  status: z.enum(APPLICANT_STATUSES),
  interview_date: optionalDate,
  remarks: optionalText(1000),
});

export type CreateApplicantInput = z.infer<typeof createApplicantSchema>;
export type UploadedDoc = { docType: string; fileName: string; mimeType: string; buffer: Buffer };

const COLUMNS = `a.id, a.applicant_no, TO_CHAR(a.applied_on, 'YYYY-MM-DD') AS applied_on, a.full_name, a.gender,
  TO_CHAR(a.date_of_birth, 'YYYY-MM-DD') AS date_of_birth, a.mobile, a.alternate_mobile, a.email, a.address, a.city,
  a.post_applied, a.subject, a.qualification, a.experience_years::float AS experience_years, a.last_organisation,
  a.current_salary::float AS current_salary, a.expected_salary::float AS expected_salary, a.notice_period, a.source,
  a.status, TO_CHAR(a.interview_date, 'YYYY-MM-DD') AS interview_date, a.remarks, a.created_at`;

const DOCS_JSON = `COALESCE((
    SELECT json_agg(json_build_object('id', d.id, 'doc_type', d.doc_type, 'file_name', d.file_name,
                                      'mime_type', d.mime_type, 'size_bytes', d.size_bytes) ORDER BY d.id)
    FROM job_applicant_documents d WHERE d.applicant_id = a.id), '[]'::json) AS documents`;

export class HrmService {
  static async list(user: TokenPayload, f: { from?: string; to?: string; status?: string; post?: string; search?: string }) {
    const params: unknown[] = [user.schoolId];
    const where = ['a.school_id = $1'];
    const isDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
    if (isDate(f.from)) { params.push(f.from); where.push(`a.applied_on >= $${params.length}::date`); }
    if (isDate(f.to)) { params.push(f.to); where.push(`a.applied_on <= $${params.length}::date`); }
    if (f.status && (APPLICANT_STATUSES as readonly string[]).includes(f.status)) {
      params.push(f.status); where.push(`a.status = $${params.length}`);
    }
    if (f.post?.trim()) { params.push(f.post.trim()); where.push(`a.post_applied = $${params.length}`); }
    if (f.search?.trim()) {
      params.push(`%${f.search.trim()}%`);
      const p = `$${params.length}`;
      where.push(`(a.full_name ILIKE ${p} OR a.mobile ILIKE ${p} OR a.applicant_no ILIKE ${p} OR a.subject ILIKE ${p} OR a.qualification ILIKE ${p})`);
    }
    const { rows } = await pool.query(
      `SELECT ${COLUMNS}, ${DOCS_JSON} FROM job_applicants a WHERE ${where.join(' AND ')}
       ORDER BY a.applied_on DESC, a.id DESC LIMIT 1000`,
      params
    );
    const posts = await pool.query(
      `SELECT DISTINCT post_applied FROM job_applicants WHERE school_id = $1 ORDER BY post_applied`,
      [user.schoolId]
    );
    return { items: rows, posts: posts.rows.map((r) => r.post_applied as string) };
  }

  static async create(user: TokenPayload, input: CreateApplicantInput, docs: UploadedDoc[]) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`applicant-no:${user.schoolId}`]);
      const year = (input.applied_on ?? new Date().toISOString().slice(0, 10)).slice(0, 4);
      const prefix = `APP-${year}-`;
      const last = await client.query(
        `SELECT applicant_no FROM job_applicants WHERE school_id = $1 AND applicant_no LIKE $2 ORDER BY applicant_no DESC LIMIT 1`,
        [user.schoolId, `${prefix}%`]
      );
      const next = last.rows.length ? Number(String(last.rows[0].applicant_no).slice(prefix.length)) + 1 : 1;
      const applicantNo = `${prefix}${String(next).padStart(4, '0')}`;

      const ins = await client.query(
        `INSERT INTO job_applicants (school_id, applicant_no, applied_on, full_name, gender, date_of_birth, mobile,
           alternate_mobile, email, address, city, post_applied, subject, qualification, experience_years,
           last_organisation, current_salary, expected_salary, notice_period, source, status, interview_date,
           remarks, created_by)
         VALUES ($1, $2, COALESCE($3::date, CURRENT_DATE), $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
           $16, $17, $18, $19, $20, $21, $22, $23, $24)
         RETURNING id`,
        [
          user.schoolId, applicantNo, input.applied_on, input.full_name, input.gender ?? null, input.date_of_birth,
          input.mobile, input.alternate_mobile, input.email, input.address, input.city, input.post_applied,
          input.subject, input.qualification, input.experience_years, input.last_organisation, input.current_salary,
          input.expected_salary, input.notice_period, input.source,
          input.interview_date ? 'INTERVIEW' : 'APPLIED', input.interview_date, input.remarks, user.userId,
        ]
      );
      const id = ins.rows[0].id;
      for (const d of docs) {
        await client.query(
          `INSERT INTO job_applicant_documents (applicant_id, doc_type, file_name, mime_type, size_bytes, content)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [id, d.docType, d.fileName, d.mimeType, d.buffer.length, d.buffer]
        );
      }
      const { rows } = await client.query(`SELECT ${COLUMNS}, ${DOCS_JSON} FROM job_applicants a WHERE a.id = $1`, [id]);
      await client.query('COMMIT');
      return rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  static async updateStatus(user: TokenPayload, id: number, input: z.infer<typeof updateStatusSchema>) {
    const { rows } = await pool.query(
      `UPDATE job_applicants a
          SET status = $3,
              interview_date = COALESCE($4::date, a.interview_date),
              remarks = COALESCE($5, a.remarks),
              updated_at = CURRENT_TIMESTAMP
        WHERE a.id = $1 AND a.school_id = $2
        RETURNING ${COLUMNS}, ${DOCS_JSON}`,
      [id, user.schoolId, input.status, input.interview_date, input.remarks]
    );
    return rows[0] ?? null;
  }

  /** One document, only if its applicant belongs to the user's school. */
  static async getDocument(user: TokenPayload, applicantId: number, docId: number) {
    const { rows } = await pool.query(
      `SELECT d.file_name, d.mime_type, d.content
         FROM job_applicant_documents d
         JOIN job_applicants a ON a.id = d.applicant_id
        WHERE d.id = $1 AND d.applicant_id = $2 AND a.school_id = $3`,
      [docId, applicantId, user.schoolId]
    );
    return rows[0] ?? null;
  }
}
