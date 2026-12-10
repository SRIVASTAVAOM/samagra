import { pool } from '../../config/db.config';

export type LogDiaryVisibility = 'ALL' | 'STAFF_ONLY';

export interface LogDiaryListParams {
  schoolId: string;
  sessionId?: string | null;
  allSessions?: boolean;
  logDate?: string;
  fromDate?: string;
  toDate?: string;
  classId?: string;
  sectionId?: string | null;
  includeNullSection?: boolean;
  subjectId?: string;
  teacherId?: string;
  visibility?: LogDiaryVisibility;
  page?: number;
  limit?: number;
}

export interface CreateLogDiaryData {
  schoolId: string;
  sessionId?: string | null;
  logDate: string;
  classId: string;
  sectionId?: string | null;
  subjectId?: string | null;
  teacherId?: string | null;
  periodNumber?: number | null;
  topicTaught: string;
  classwork?: string | null;
  homework?: string | null;
  remarks?: string | null;
  attachmentUrl?: string | null;
  visibility: LogDiaryVisibility;
  createdBy: string;
}

export interface UpdateLogDiaryData {
  logDate?: string;
  classId?: string;
  sectionId?: string | null;
  subjectId?: string | null;
  teacherId?: string | null;
  periodNumber?: number | null;
  topicTaught?: string;
  classwork?: string | null;
  homework?: string | null;
  remarks?: string | null;
  attachmentUrl?: string | null;
  visibility?: LogDiaryVisibility;
  editNote?: string | null;
  updatedBy: string;
}

const ENRICHED_SELECT = `
  SELECT
    e.id,
    e.school_id,
    e.session_id,
    ay.label AS session_label,
    TO_CHAR(e.log_date, 'YYYY-MM-DD') AS log_date,
    e.class_id,
    c.name AS class_name,
    e.section_id,
    sec.name AS section_name,
    e.subject_id,
    sub.name AS subject_name,
    sub.code AS subject_code,
    e.teacher_id,
    COALESCE(
      NULLIF(TRIM(CONCAT(tsp.first_name, ' ', tsp.last_name)), ''),
      NULLIF(TRIM(taup.full_name), ''),
      NULLIF(TRIM(tu.display_name), ''),
      tu.identifier
    ) AS teacher_name,
    e.period_number,
    e.topic_taught,
    e.classwork,
    e.homework,
    e.remarks,
    e.attachment_url,
    e.visibility,
    e.created_by,
    COALESCE(
      NULLIF(TRIM(CONCAT(csp.first_name, ' ', csp.last_name)), ''),
      NULLIF(TRIM(caup.full_name), ''),
      NULLIF(TRIM(cu.display_name), ''),
      cu.identifier
    ) AS created_by_name,
    e.updated_by,
    COALESCE(
      NULLIF(TRIM(CONCAT(usp.first_name, ' ', usp.last_name)), ''),
      NULLIF(TRIM(uaup.full_name), ''),
      NULLIF(TRIM(uu.display_name), ''),
      uu.identifier
    ) AS updated_by_name,
    e.edit_note,
    e.created_at,
    e.updated_at
  FROM public.log_diary_entries e
  LEFT JOIN public.academic_years ay ON ay.id = e.session_id
  LEFT JOIN public.classes c ON c.id = e.class_id
  LEFT JOIN public.sections sec ON sec.id = e.section_id
  LEFT JOIN public.subjects sub ON sub.id = e.subject_id
  LEFT JOIN public.users tu ON tu.id = e.teacher_id
  LEFT JOIN public.staff_profiles tsp ON tsp.user_id = tu.id
  LEFT JOIN public.admin_user_profiles taup ON taup.user_id = tu.id
  LEFT JOIN public.users cu ON cu.id = e.created_by
  LEFT JOIN public.staff_profiles csp ON csp.user_id = cu.id
  LEFT JOIN public.admin_user_profiles caup ON caup.user_id = cu.id
  LEFT JOIN public.users uu ON uu.id = e.updated_by
  LEFT JOIN public.staff_profiles usp ON usp.user_id = uu.id
  LEFT JOIN public.admin_user_profiles uaup ON uaup.user_id = uu.id
`;

export class LogDiaryRepository {
  static async resolveCurrentSessionId(schoolId: string): Promise<string | null> {
    const { rows } = await pool.query(
      `SELECT id
       FROM public.academic_years
       WHERE school_id = $1 AND is_current = TRUE
       ORDER BY start_date DESC
       LIMIT 1`,
      [schoolId]
    );
    return rows[0]?.id ?? null;
  }

  static async getStudentClassSection(
    userId: string,
    schoolId: string
  ): Promise<{ classId: string | null; sectionId: string | null }> {
    const { rows } = await pool.query(
      `SELECT sp.current_class_id AS class_id, sp.current_section_id AS section_id
       FROM public.student_profiles sp
       JOIN public.users u ON u.id = sp.user_id
       WHERE sp.user_id = $1 AND u.school_id = $2
       LIMIT 1`,
      [userId, schoolId]
    );
    return {
      classId: rows[0]?.class_id ?? null,
      sectionId: rows[0]?.section_id ?? null,
    };
  }

  static async classBelongsToSchool(classId: string, schoolId: string): Promise<boolean> {
    const { rows } = await pool.query(
      'SELECT 1 FROM public.classes WHERE id = $1 AND school_id = $2 LIMIT 1',
      [classId, schoolId]
    );
    return rows.length > 0;
  }

  static async sectionBelongsToClass(sectionId: string, classId: string): Promise<boolean> {
    const { rows } = await pool.query(
      'SELECT 1 FROM public.sections WHERE id = $1 AND class_id = $2 LIMIT 1',
      [sectionId, classId]
    );
    return rows.length > 0;
  }

  static async subjectBelongsToSchool(subjectId: string, schoolId: string): Promise<boolean> {
    const { rows } = await pool.query(
      'SELECT 1 FROM public.subjects WHERE id = $1 AND school_id = $2 LIMIT 1',
      [subjectId, schoolId]
    );
    return rows.length > 0;
  }

  static async userBelongsToSchool(userId: string, schoolId: string): Promise<boolean> {
    const { rows } = await pool.query(
      'SELECT 1 FROM public.users WHERE id = $1 AND school_id = $2 LIMIT 1',
      [userId, schoolId]
    );
    return rows.length > 0;
  }

  static async findById(id: string, schoolId: string) {
    const { rows } = await pool.query(
      `${ENRICHED_SELECT}
       WHERE e.id = $1 AND e.school_id = $2
       LIMIT 1`,
      [id, schoolId]
    );
    return rows[0] || null;
  }

  static async listEntries(params: LogDiaryListParams) {
    const values: unknown[] = [params.schoolId];
    const where: string[] = ['e.school_id = $1'];

    const addParam = (val: unknown): string => {
      values.push(val);
      return `$${values.length}`;
    };

    if (!params.allSessions) {
      const effectiveSessionId =
        params.sessionId !== undefined
          ? params.sessionId
          : await this.resolveCurrentSessionId(params.schoolId);
      if (effectiveSessionId) {
        const p = addParam(effectiveSessionId);
        where.push(`e.session_id = ${p}::uuid`);
      }
    }

    if (params.logDate) {
      const p = addParam(params.logDate);
      where.push(`e.log_date = ${p}::date`);
    }
    if (params.fromDate) {
      const p = addParam(params.fromDate);
      where.push(`e.log_date >= ${p}::date`);
    }
    if (params.toDate) {
      const p = addParam(params.toDate);
      where.push(`e.log_date <= ${p}::date`);
    }
    if (params.classId) {
      const p = addParam(params.classId);
      where.push(`e.class_id = ${p}::uuid`);
    }
    if (params.sectionId) {
      const p = addParam(params.sectionId);
      if (params.includeNullSection) {
        where.push(`(e.section_id = ${p}::uuid OR e.section_id IS NULL)`);
      } else {
        where.push(`e.section_id = ${p}::uuid`);
      }
    }
    if (params.subjectId) {
      const p = addParam(params.subjectId);
      where.push(`e.subject_id = ${p}::uuid`);
    }
    if (params.teacherId) {
      const p = addParam(params.teacherId);
      where.push(`e.teacher_id = ${p}::uuid`);
    }
    if (params.visibility) {
      const p = addParam(params.visibility);
      where.push(`e.visibility = ${p}`);
    }

    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(100, Math.max(1, params.limit ?? 25));
    const offset = (page - 1) * limit;

    const whereSql = `WHERE ${where.join(' AND ')}`;
    const countRes = await pool.query(
      `SELECT COUNT(*)::int AS total FROM public.log_diary_entries e ${whereSql}`,
      values
    );
    const total: number = countRes.rows[0]?.total ?? 0;

    const limitParam = addParam(limit);
    const offsetParam = addParam(offset);

    const { rows } = await pool.query(
      `${ENRICHED_SELECT}
       ${whereSql}
       ORDER BY e.log_date DESC, e.period_number ASC NULLS LAST, e.created_at DESC
       LIMIT ${limitParam} OFFSET ${offsetParam}`,
      values
    );

    return {
      entries: rows,
      total,
      page,
      limit,
    };
  }

  static async getDailySummary(schoolId: string, logDate: string, sessionId?: string | null) {
    const resolvedSessionId =
      sessionId !== undefined ? sessionId : await this.resolveCurrentSessionId(schoolId);

    const statsValues: unknown[] = [schoolId, logDate];
    let sessionClause = '';
    if (resolvedSessionId) {
      statsValues.push(resolvedSessionId);
      sessionClause = `AND session_id = $${statsValues.length}::uuid`;
    }

    const statsRes = await pool.query(
      `SELECT
         COUNT(*)::int AS total_entries,
         COUNT(*) FILTER (WHERE updated_by IS NOT NULL OR updated_at > created_at)::int AS edited_entries
       FROM public.log_diary_entries
       WHERE school_id = $1
         AND log_date = $2::date
         ${sessionClause}`,
      statsValues
    );

    const pendingValues: unknown[] = [schoolId, logDate];
    let pendingSessionClause = '';
    if (resolvedSessionId) {
      pendingValues.push(resolvedSessionId);
      pendingSessionClause = `AND e.session_id = $${pendingValues.length}::uuid`;
    }

    const pendingRes = await pool.query(
      `SELECT
         c.id AS class_id,
         c.name AS class_name,
         s.id AS section_id,
         s.name AS section_name
       FROM public.classes c
       LEFT JOIN public.sections s ON s.class_id = c.id AND s.is_active = TRUE
       WHERE c.school_id = $1
         AND c.is_active = TRUE
         AND NOT EXISTS (
           SELECT 1
           FROM public.log_diary_entries e
           WHERE e.school_id = $1
             AND e.log_date = $2::date
             ${pendingSessionClause}
             AND e.class_id = c.id
             AND (
               s.id IS NULL
               OR e.section_id IS NULL
               OR e.section_id = s.id
             )
         )
       ORDER BY c.sort_order NULLS LAST, NULLIF(regexp_replace(c.name, '\\D', '', 'g'), '')::int NULLS FIRST, c.name, s.name NULLS FIRST`,
      pendingValues
    );

    return {
      log_date: logDate,
      session_id: resolvedSessionId,
      total_entries: statsRes.rows[0]?.total_entries ?? 0,
      edited_entries: statsRes.rows[0]?.edited_entries ?? 0,
      pending_classes_count: pendingRes.rows.length,
      pending_classes: pendingRes.rows,
    };
  }

  static async createEntry(data: CreateLogDiaryData) {
    const resolvedSessionId =
      data.sessionId !== undefined
        ? data.sessionId
        : await this.resolveCurrentSessionId(data.schoolId);

    const { rows } = await pool.query(
      `INSERT INTO public.log_diary_entries (
        school_id, session_id, log_date, class_id, section_id, subject_id, teacher_id,
        period_number, topic_taught, classwork, homework, remarks, attachment_url,
        visibility, created_by
      ) VALUES (
        $1, $2, $3::date, $4, $5, $6, $7,
        $8, $9, $10, $11, $12, $13,
        $14, $15
      ) RETURNING id`,
      [
        data.schoolId,
        resolvedSessionId,
        data.logDate,
        data.classId,
        data.sectionId ?? null,
        data.subjectId ?? null,
        data.teacherId ?? null,
        data.periodNumber ?? null,
        data.topicTaught,
        data.classwork ?? null,
        data.homework ?? null,
        data.remarks ?? null,
        data.attachmentUrl ?? null,
        data.visibility,
        data.createdBy,
      ]
    );

    return this.findById(rows[0].id, data.schoolId);
  }

  static async updateEntry(id: string, schoolId: string, data: UpdateLogDiaryData) {
    const assignments: string[] = ['updated_at = NOW()'];
    const values: unknown[] = [];

    const setCol = (col: string, val: unknown, cast = '') => {
      values.push(val);
      assignments.push(`${col} = $${values.length}${cast}`);
    };

    if (data.logDate !== undefined) setCol('log_date', data.logDate, '::date');
    if (data.classId !== undefined) setCol('class_id', data.classId, '::uuid');
    if (data.sectionId !== undefined) setCol('section_id', data.sectionId, '::uuid');
    if (data.subjectId !== undefined) setCol('subject_id', data.subjectId, '::uuid');
    if (data.teacherId !== undefined) setCol('teacher_id', data.teacherId, '::uuid');
    if (data.periodNumber !== undefined) setCol('period_number', data.periodNumber);
    if (data.topicTaught !== undefined) setCol('topic_taught', data.topicTaught);
    if (data.classwork !== undefined) setCol('classwork', data.classwork);
    if (data.homework !== undefined) setCol('homework', data.homework);
    if (data.remarks !== undefined) setCol('remarks', data.remarks);
    if (data.attachmentUrl !== undefined) setCol('attachment_url', data.attachmentUrl);
    if (data.visibility !== undefined) setCol('visibility', data.visibility);
    if (data.editNote !== undefined) setCol('edit_note', data.editNote);
    setCol('updated_by', data.updatedBy, '::uuid');

    values.push(id);
    const idParam = `$${values.length}`;
    values.push(schoolId);
    const schoolParam = `$${values.length}`;

    const { rows } = await pool.query(
      `UPDATE public.log_diary_entries
       SET ${assignments.join(', ')}
       WHERE id = ${idParam}::uuid AND school_id = ${schoolParam}::uuid
       RETURNING id`,
      values
    );
    if (rows.length === 0) return null;

    return this.findById(id, schoolId);
  }

  static async deleteEntry(id: string, schoolId: string): Promise<boolean> {
    const { rows } = await pool.query(
      `DELETE FROM public.log_diary_entries
       WHERE id = $1::uuid AND school_id = $2::uuid
       RETURNING id`,
      [id, schoolId]
    );
    return rows.length > 0;
  }
}
