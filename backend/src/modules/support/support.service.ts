import { pool } from '../../config/db.config';
import { TokenPayload } from '../../types/auth.types';

export interface ComplaintItem {
  id: string;
  title: string;
  category: string;
  description: string;
  status: 'PENDING' | 'IN_REVIEW' | 'RESOLVED';
  resolution_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface FeedbackItem {
  id: string;
  category: string;
  rating: number;
  feedback_text: string;
  created_at: string;
}

export interface CreatePlatformTicketInput {
  module_name: string;
  page_route?: string | null;
  source_platform: string;
  subject: string;
  description: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  screenshot_data?: string | null;
  technical_meta: Record<string, unknown>;
}

export class SupportService {
  private static async resolveStudentId(user: TokenPayload): Promise<string> {
    if (user.profileId) {
      return user.profileId;
    }
    if (user.userId) {
      const { rows } = await pool.query(
        `SELECT stp.id
         FROM student_profiles stp
         JOIN users u ON stp.user_id = u.id
         WHERE stp.user_id = $1
           AND ($2::uuid IS NULL OR u.school_id = $2::uuid)
         LIMIT 1;`,
        [user.userId, user.schoolId || null]
      );
      if (rows[0]?.id) {
        return rows[0].id;
      }
    }
    throw new Error('PROFILE_NOT_FOUND');
  }

  static async getStudentComplaints(user: TokenPayload): Promise<ComplaintItem[]> {
    const studentId = await this.resolveStudentId(user);

    const query = `
      SELECT id, title, category, description, status, resolution_notes, created_at, updated_at
      FROM student_complaints
      WHERE student_id = $1 AND school_id = $2
      ORDER BY created_at DESC;
    `;
    const { rows } = await pool.query(query, [studentId, user.schoolId]);
    return rows;
  }

  static async submitComplaint(
    user: TokenPayload,
    data: { title: string; category: string; description: string }
  ): Promise<ComplaintItem> {
    const studentId = await this.resolveStudentId(user);

    const validCategories = ['ACADEMIC', 'FACILITY', 'DISCIPLINE', 'TRANSPORT', 'OTHER'];
    if (!validCategories.includes(data.category)) {
      throw new Error('INVALID_CATEGORY');
    }

    const trimmedTitle = typeof data.title === 'string' ? data.title.trim() : '';
    if (trimmedTitle.length === 0) {
      throw new Error('TITLE_REQUIRED');
    }
    if (trimmedTitle.length > 255) {
      throw new Error('TITLE_TOO_LONG');
    }

    const trimmedDescription = typeof data.description === 'string' ? data.description.trim() : '';
    if (trimmedDescription.length === 0) {
      throw new Error('DESCRIPTION_REQUIRED');
    }

    const query = `
      INSERT INTO student_complaints (school_id, student_id, title, category, description, status)
      VALUES ($1, $2, $3, $4, $5, 'PENDING')
      RETURNING id, title, category, description, status, resolution_notes, created_at, updated_at;
    `;
    const { rows } = await pool.query(query, [
      user.schoolId,
      studentId,
      trimmedTitle,
      data.category,
      trimmedDescription,
    ]);

    return rows[0];
  }

  static async getStudentFeedback(user: TokenPayload): Promise<FeedbackItem[]> {
    const studentId = await this.resolveStudentId(user);

    const query = `
      SELECT id, category, rating, feedback_text, created_at
      FROM school_feedback
      WHERE student_id = $1 AND school_id = $2
      ORDER BY created_at DESC;
    `;
    const { rows } = await pool.query(query, [studentId, user.schoolId]);
    return rows;
  }

  static async submitFeedback(
    user: TokenPayload,
    data: { category: string; rating: number; feedback_text: string }
  ): Promise<FeedbackItem> {
    const studentId = await this.resolveStudentId(user);

    const validCategories = ['CURRICULUM', 'TEACHING', 'FACILITIES', 'ACTIVITIES', 'GENERAL'];
    if (!validCategories.includes(data.category)) {
      throw new Error('INVALID_CATEGORY');
    }

    if (
      typeof data.rating !== 'number' ||
      !Number.isInteger(data.rating) ||
      data.rating < 1 ||
      data.rating > 5
    ) {
      throw new Error('INVALID_RATING');
    }

    const trimmedFeedback = typeof data.feedback_text === 'string' ? data.feedback_text.trim() : '';
    if (trimmedFeedback.length === 0) {
      throw new Error('FEEDBACK_TEXT_REQUIRED');
    }

    const query = `
      INSERT INTO school_feedback (school_id, student_id, category, rating, feedback_text)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, category, rating, feedback_text, created_at;
    `;
    const { rows } = await pool.query(query, [
      user.schoolId,
      studentId,
      data.category,
      data.rating,
      trimmedFeedback,
    ]);

    return rows[0];
  }

  static async createPlatformTicket(user: TokenPayload, data: CreatePlatformTicketInput) {
    if (!user.userId || !user.schoolId) {
      throw new Error('SCHOOL_ADMIN_CONTEXT_NOT_FOUND');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const { rows: adminRows } = await client.query(
        `SELECT s.name AS school_name, s.code AS school_code,
                COALESCE(NULLIF(BTRIM(u.display_name), ''),
                         NULLIF(BTRIM(p.full_name), ''),
                         NULLIF(BTRIM(u.identifier), '')) AS raised_by_name,
                u.phone AS raised_by_phone,
                u.email AS raised_by_email
         FROM schools s
         JOIN users u ON u.id = $2 AND u.school_id = s.id AND u.is_active = TRUE
         LEFT JOIN admin_user_profiles p ON p.user_id = u.id AND p.school_id = s.id
         WHERE s.id = $1
           AND EXISTS (
             SELECT 1
             FROM user_roles ur
             JOIN roles r ON r.id = ur.role_id
             WHERE ur.user_id = u.id AND r.name = 'ADMIN'
           )
         LIMIT 1;`,
        [user.schoolId, user.userId]
      );
      const admin = adminRows[0];
      if (!admin) {
        throw new Error('SCHOOL_ADMIN_CONTEXT_NOT_FOUND');
      }

      const moduleName = data.module_name.trim().replace(/\s+/g, ' ');
      const subject = data.subject.trim().replace(/\s+/g, ' ');
      const normalizedModule = moduleName.toLowerCase();
      const normalizedSubject = subject.toLowerCase();

      await client.query(
        'SELECT pg_advisory_xact_lock(1045, hashtext($1))',
        [`${user.schoolId}:${normalizedModule}:${normalizedSubject}`]
      );
      const { rows: duplicateRows } = await client.query(
        `SELECT id, ticket_no, status, subject
         FROM platform_support_tickets
         WHERE school_id = $1
           AND LOWER(regexp_replace(BTRIM(module_name), '[[:space:]]+', ' ', 'g')) = $2
           AND LOWER(regexp_replace(BTRIM(subject), '[[:space:]]+', ' ', 'g')) = $3
           AND status IN ('OPEN', 'IN_PROGRESS')
         ORDER BY created_at DESC
         LIMIT 1;`,
        [user.schoolId, normalizedModule, normalizedSubject]
      );

      const { rows: yearRows } = await client.query(
        'SELECT EXTRACT(YEAR FROM CURRENT_DATE)::int AS year'
      );
      const ticketPrefix = `SUP-${yearRows[0].year}`;
      await client.query(
        'SELECT pg_advisory_xact_lock(1046, hashtext($1))',
        [ticketPrefix]
      );
      const { rows: sequenceRows } = await client.query(
        `SELECT COALESCE(MAX(substring(ticket_no FROM char_length($1) + 2)::bigint), 0) + 1 AS next_number
         FROM platform_support_tickets
         WHERE ticket_no LIKE $1 || '-%';`,
        [ticketPrefix]
      );
      const ticketNo = `${ticketPrefix}-${String(sequenceRows[0].next_number).padStart(4, '0')}`;

      const { rows: ticketRows } = await client.query(
        `INSERT INTO platform_support_tickets (
           ticket_no, school_id, raised_by_user_id, raised_by_name, raised_by_role,
           raised_by_phone, raised_by_email, module_name, page_route, source_platform,
           subject, description, priority, screenshot_data, technical_meta
         )
         VALUES ($1, $2, $3, $4, 'ADMIN', $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb)
         RETURNING *;`,
        [
          ticketNo,
          user.schoolId,
          user.userId,
          admin.raised_by_name,
          admin.raised_by_phone,
          admin.raised_by_email,
          moduleName,
          data.page_route?.trim() || null,
          data.source_platform,
          subject,
          data.description.trim(),
          data.priority,
          data.screenshot_data || null,
          JSON.stringify(data.technical_meta),
        ]
      );

      await client.query('COMMIT');
      return {
        ticket: {
          ...ticketRows[0],
          school_name: admin.school_name,
          school_code: admin.school_code,
        },
        duplicateWarning: duplicateRows[0] || null,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  static async getMySchoolPlatformTickets(user: TokenPayload) {
    if (!user.schoolId) {
      throw new Error('SCHOOL_ADMIN_CONTEXT_NOT_FOUND');
    }

    const { rows } = await pool.query(
      `SELECT t.*, s.name AS school_name, s.code AS school_code
       FROM platform_support_tickets t
       JOIN schools s ON s.id = t.school_id
       WHERE t.school_id = $1
       ORDER BY t.created_at DESC;`,
      [user.schoolId]
    );
    return rows;
  }

  static async submitPlatformTicketFeedback(
    user: TokenPayload,
    ticketId: string,
    data: { rating: number; feedback_comment?: string | null }
  ) {
    if (!user.schoolId) {
      throw new Error('SCHOOL_ADMIN_CONTEXT_NOT_FOUND');
    }

    const feedbackComment = data.feedback_comment?.trim() || null;
    const { rows } = await pool.query(
      `UPDATE platform_support_tickets
       SET feedback_rating = $1,
           feedback_comment = $2,
           feedback_submitted_at = CURRENT_TIMESTAMP
       WHERE id = $3::uuid
         AND school_id = $4::uuid
         AND status = 'RESOLVED'
         AND feedback_rating IS NULL
       RETURNING *;`,
      [data.rating, feedbackComment, ticketId, user.schoolId]
    );
    return rows[0] || null;
  }
}
