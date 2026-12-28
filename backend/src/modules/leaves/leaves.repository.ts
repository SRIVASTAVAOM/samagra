import { pool } from '../../config/db.config';

export interface StaffLeaveRecord {
  id: string;
  school_id: string;
  staff_id: string;
  employee_code: string;
  staff_name: string;
  wing_id: string | null;
  wing_name: string | null;
  leave_type: 'SICK' | 'CASUAL' | 'EARNED';
  start_date: string;
  end_date: string;
  reason: string;
  status: 'PENDING' | 'RECOMMENDED' | 'APPROVED' | 'REJECTED';
  coordinator_recommendation: string | null;
  recommended_by_name: string | null;
  recommended_at: string | null;
  management_comment: string | null;
  sanctioned_by_identifier: string | null;
  sanctioned_at: string | null;
  document_url?: string | null;
  attachment_name?: string | null;
  created_at: string;
}

export interface StudentLeaveRecord {
  id: string;
  school_id: string;
  student_id: string;
  admission_number: string;
  roll_number?: string;
  student_name: string;
  class_id?: string;
  class_name: string;
  section_id?: string;
  section_name: string;
  start_date: string;
  end_date: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  document_url?: string | null;
  attachment_name?: string | null;
  remarks?: string | null;
  reviewed_by_staff_id?: string | null;
  reviewed_by_user_id?: string | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  created_at: string;
}

export interface StudentLeaveFilters {
  status?: string;
  timeframe?: string; // 'this_week' | 'this_month' | 'all'
  startDate?: string;
  endDate?: string;
  search?: string;
}

export interface StaffLeaveFilters {
  status?: string;
  timeframe?: string; // 'this_week' | 'this_month' | 'all'
  startDate?: string;
  endDate?: string;
  search?: string;
}

export class LeavesRepository {
  /**
   * Look up a target staff profile with its school_id.
   */
  static async getStaffMemberById(staffId: string): Promise<{
    id: string;
    user_id: string;
    school_id: string;
    first_name: string;
    last_name: string;
    employee_code: string;
  } | null> {
    const { rows } = await pool.query(
      `SELECT sp.id, sp.user_id, u.school_id, sp.first_name, sp.last_name, sp.employee_code
       FROM staff_profiles sp
       JOIN users u ON sp.user_id = u.id
       WHERE sp.id = $1
       LIMIT 1;`,
      [staffId]
    );
    return rows[0] || null;
  }

  /**
   * Look up a staff profile ID by authenticated userId.
   */
  static async getStaffProfileIdByUserId(userId: string): Promise<string | null> {
    const { rows } = await pool.query(
      `SELECT id FROM staff_profiles WHERE user_id = $1 LIMIT 1;`,
      [userId]
    );
    return rows[0]?.id || null;
  }

  /**
   * Submit a new staff leave application.
   */
  static async createStaffLeave(
    schoolId: string,
    staffId: string,
    leaveType: 'SICK' | 'CASUAL' | 'EARNED',
    startDate: string,
    endDate: string,
    reason: string,
    documentUrl?: string | null,
    attachmentName?: string | null
  ): Promise<StaffLeaveRecord> {
    const query = `
      INSERT INTO staff_leaves (
        school_id, staff_id, leave_type, start_date, end_date, reason, status, document_url, attachment_name
      ) VALUES ($1, $2, $3, $4, $5, $6, 'PENDING', $7, $8)
      RETURNING *, start_date::text AS start_date, end_date::text AS end_date;
    `;
    const { rows } = await pool.query(query, [
      schoolId,
      staffId,
      leaveType,
      startDate,
      endDate,
      reason,
      documentUrl || null,
      attachmentName || null,
    ]);
    return rows[0];
  }

  /**
   * Get a single staff leave record by ID with full joins (deduplicated assignment).
   */
  static async getStaffLeaveById(id: string): Promise<StaffLeaveRecord | null> {
    const query = `
      SELECT 
        sl.*,
        sl.start_date::text AS start_date,
        sl.end_date::text AS end_date,
        sp.employee_code,
        CONCAT(sp.first_name, ' ', sp.last_name) AS staff_name,
        COALESCE(sa.wing_id, c.wing_id) AS wing_id,
        w.name AS wing_name,
        NULLIF(TRIM(CONCAT(rec_sp.first_name, ' ', rec_sp.last_name)), '') AS recommended_by_name,
        u.identifier AS sanctioned_by_identifier
      FROM staff_leaves sl
      JOIN staff_profiles sp ON sl.staff_id = sp.id
      LEFT JOIN LATERAL (
        SELECT wing_id, class_id
        FROM staff_assignments
        WHERE staff_id = sp.id
        ORDER BY created_at DESC
        LIMIT 1
      ) sa ON true
      LEFT JOIN classes c ON sa.class_id = c.id
      LEFT JOIN wings w ON COALESCE(sa.wing_id, c.wing_id) = w.id
      LEFT JOIN staff_profiles rec_sp ON sl.recommended_by_staff_id = rec_sp.id
      LEFT JOIN users u ON sl.sanctioned_by_user_id = u.id
      WHERE sl.id = $1;
    `;
    const { rows } = await pool.query(query, [id]);
    return rows[0] || null;
  }

  /**
   * Get teacher's own leave applications (deduplicated assignment).
   */
  static async getStaffLeavesByStaffId(staffId: string): Promise<StaffLeaveRecord[]> {
    const query = `
      SELECT 
        sl.*,
        sl.start_date::text AS start_date,
        sl.end_date::text AS end_date,
        sp.employee_code,
        CONCAT(sp.first_name, ' ', sp.last_name) AS staff_name,
        COALESCE(sa.wing_id, c.wing_id) AS wing_id,
        w.name AS wing_name,
        NULLIF(TRIM(CONCAT(rec_sp.first_name, ' ', rec_sp.last_name)), '') AS recommended_by_name,
        u.identifier AS sanctioned_by_identifier
      FROM staff_leaves sl
      JOIN staff_profiles sp ON sl.staff_id = sp.id
      LEFT JOIN LATERAL (
        SELECT wing_id, class_id
        FROM staff_assignments
        WHERE staff_id = sp.id
        ORDER BY created_at DESC
        LIMIT 1
      ) sa ON true
      LEFT JOIN classes c ON sa.class_id = c.id
      LEFT JOIN wings w ON COALESCE(sa.wing_id, c.wing_id) = w.id
      LEFT JOIN staff_profiles rec_sp ON sl.recommended_by_staff_id = rec_sp.id
      LEFT JOIN users u ON sl.sanctioned_by_user_id = u.id
      WHERE sl.staff_id = $1
      ORDER BY sl.created_at DESC;
    `;
    const { rows } = await pool.query(query, [staffId]);
    return rows;
  }

  /**
   * Get leave applications for teachers in a specific wing (for Coordinator).
   */
  static async getStaffLeavesByWingId(schoolId: string, wingId: string): Promise<StaffLeaveRecord[]> {
    const query = `
      SELECT 
        sl.*,
        sl.start_date::text AS start_date,
        sl.end_date::text AS end_date,
        sp.employee_code,
        CONCAT(sp.first_name, ' ', sp.last_name) AS staff_name,
        COALESCE(sa.wing_id, c.wing_id) AS wing_id,
        w.name AS wing_name,
        NULLIF(TRIM(CONCAT(rec_sp.first_name, ' ', rec_sp.last_name)), '') AS recommended_by_name,
        u.identifier AS sanctioned_by_identifier
      FROM staff_leaves sl
      JOIN staff_profiles sp ON sl.staff_id = sp.id
      JOIN LATERAL (
        SELECT sa_inner.wing_id, sa_inner.class_id
        FROM staff_assignments sa_inner
        LEFT JOIN classes c_inner ON sa_inner.class_id = c_inner.id
        WHERE sa_inner.staff_id = sp.id
          AND COALESCE(sa_inner.wing_id, c_inner.wing_id) = $2
        ORDER BY sa_inner.created_at DESC
        LIMIT 1
      ) sa ON true
      LEFT JOIN classes c ON sa.class_id = c.id
      JOIN wings w ON COALESCE(sa.wing_id, c.wing_id) = w.id
      LEFT JOIN staff_profiles rec_sp ON sl.recommended_by_staff_id = rec_sp.id
      LEFT JOIN users u ON sl.sanctioned_by_user_id = u.id
      WHERE sl.school_id = $1 AND w.school_id = $1
      ORDER BY sl.created_at DESC;
    `;
    const { rows } = await pool.query(query, [schoolId, wingId]);
    return rows;
  }

  /**
   * Get all teacher leaves for Management / Admin with optional filters.
   */
  static async getAllStaffLeavesForManagement(
    schoolId: string,
    filters?: StaffLeaveFilters
  ): Promise<StaffLeaveRecord[]> {
    const params: any[] = [schoolId];
    let idx = 2;
    let extraClauses = '';

    if (filters?.status && filters.status.toUpperCase() !== 'ALL') {
      extraClauses += ` AND sl.status = $${idx++}`;
      params.push(filters.status.toUpperCase());
    }

    if (filters?.timeframe === 'this_week') {
      extraClauses += ` AND sl.start_date >= DATE_TRUNC('week', CURRENT_DATE) AND sl.start_date < DATE_TRUNC('week', CURRENT_DATE) + INTERVAL '7 days'`;
    } else if (filters?.timeframe === 'this_month') {
      extraClauses += ` AND sl.start_date >= DATE_TRUNC('month', CURRENT_DATE) AND sl.start_date < DATE_TRUNC('month', CURRENT_DATE) + INTERVAL '1 month'`;
    }

    if (filters?.startDate) {
      extraClauses += ` AND sl.start_date >= $${idx++}`;
      params.push(filters.startDate);
    }
    if (filters?.endDate) {
      extraClauses += ` AND sl.end_date <= $${idx++}`;
      params.push(filters.endDate);
    }

    if (filters?.search && filters.search.trim()) {
      const term = `%${filters.search.trim()}%`;
      extraClauses += ` AND (CONCAT(sp.first_name, ' ', sp.last_name) ILIKE $${idx} OR sp.employee_code ILIKE $${idx} OR sl.reason ILIKE $${idx})`;
      params.push(term);
      idx++;
    }

    const query = `
      SELECT 
        sl.*,
        sl.start_date::text AS start_date,
        sl.end_date::text AS end_date,
        sp.employee_code,
        CONCAT(sp.first_name, ' ', sp.last_name) AS staff_name,
        COALESCE(sa.wing_id, c.wing_id) AS wing_id,
        w.name AS wing_name,
        NULLIF(TRIM(CONCAT(rec_sp.first_name, ' ', rec_sp.last_name)), '') AS recommended_by_name,
        u.identifier AS sanctioned_by_identifier
      FROM staff_leaves sl
      JOIN staff_profiles sp ON sl.staff_id = sp.id
      LEFT JOIN LATERAL (
        SELECT wing_id, class_id
        FROM staff_assignments
        WHERE staff_id = sp.id
        ORDER BY created_at DESC
        LIMIT 1
      ) sa ON true
      LEFT JOIN classes c ON sa.class_id = c.id
      LEFT JOIN wings w ON COALESCE(sa.wing_id, c.wing_id) = w.id
      LEFT JOIN staff_profiles rec_sp ON sl.recommended_by_staff_id = rec_sp.id
      LEFT JOIN users u ON sl.sanctioned_by_user_id = u.id
      WHERE sl.school_id = $1 ${extraClauses}
      ORDER BY sl.created_at DESC;
    `;
    const { rows } = await pool.query(query, params);
    return rows;
  }

  /**
   * Coordinator adds a recommendation to a staff leave.
   */
  static async recommendStaffLeave(
    schoolId: string,
    leaveId: string,
    coordinatorStaffId: string,
    recommendation: string
  ): Promise<void> {
    const query = `
      UPDATE staff_leaves
      SET 
        status = 'RECOMMENDED',
        coordinator_recommendation = $2,
        recommended_by_staff_id = $3,
        recommended_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND school_id = $4;
    `;
    await pool.query(query, [leaveId, recommendation, coordinatorStaffId, schoolId]);
  }

  /**
   * Management sanctions (APPROVE / REJECT) a staff leave.
   */
  static async sanctionStaffLeave(
    schoolId: string,
    leaveId: string,
    userId: string,
    decision: 'APPROVED' | 'REJECTED',
    comment: string | null
  ): Promise<void> {
    const query = `
      UPDATE staff_leaves
      SET 
        status = $2,
        management_comment = $3,
        sanctioned_by_user_id = $4,
        sanctioned_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND school_id = $5;
    `;
    await pool.query(query, [leaveId, decision, comment, userId, schoolId]);
  }

  /**
   * Get student's class and section enrollment from student_profiles
   */
  static async getStudentEnrollment(
    studentProfileId: string,
    schoolId: string
  ): Promise<{ class_id: string; section_id: string } | null> {
    const query = `
      SELECT sp.current_class_id AS class_id, sp.current_section_id AS section_id
      FROM student_profiles sp
      JOIN users u ON sp.user_id = u.id
      WHERE sp.id = $1 AND u.school_id = $2 AND sp.current_class_id IS NOT NULL AND sp.current_section_id IS NOT NULL
      LIMIT 1;
    `;
    const { rows } = await pool.query(query, [studentProfileId, schoolId]);
    return rows[0] || null;
  }

  /**
   * Submit a student leave application.
   */
  static async createStudentLeave(
    schoolId: string,
    studentId: string,
    classId: string,
    sectionId: string,
    startDate: string,
    endDate: string,
    reason: string,
    documentUrl?: string | null,
    attachmentName?: string | null
  ): Promise<StudentLeaveRecord> {
    const query = `
      INSERT INTO student_leaves (
        school_id, student_id, class_id, section_id, start_date, end_date, reason, status, document_url, attachment_name
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING', $8, $9)
      RETURNING *;
    `;
    const { rows } = await pool.query(query, [
      schoolId,
      studentId,
      classId,
      sectionId,
      startDate,
      endDate,
      reason,
      documentUrl || null,
      attachmentName || null,
    ]);
    return rows[0];
  }

  /**
   * Get student's own leave applications.
   */
  static async getStudentLeavesByStudentId(studentId: string): Promise<StudentLeaveRecord[]> {
    const query = `
      SELECT 
        sl.*,
        stp.admission_number,
        stp.roll_number,
        CONCAT(stp.first_name, ' ', stp.last_name) AS student_name,
        c.name AS class_name,
        s.name AS section_name,
        COALESCE(
          CONCAT(stf.first_name, ' ', stf.last_name),
          CONCAT(u.identifier, ' (Management)'),
          'Management'
        ) AS reviewed_by_name
      FROM student_leaves sl
      JOIN student_profiles stp ON sl.student_id = stp.id
      JOIN classes c ON sl.class_id = c.id
      JOIN sections s ON sl.section_id = s.id
      LEFT JOIN staff_profiles stf ON sl.reviewed_by_staff_id = stf.id
      LEFT JOIN users u ON sl.reviewed_by_user_id = u.id
      WHERE sl.student_id = $1
      ORDER BY sl.created_at DESC;
    `;
    const { rows } = await pool.query(query, [studentId]);
    return rows;
  }

  /**
   * Get student leaves for a specific class & section (for Class Teacher).
   */
  static async getClassStudentLeaves(
    schoolId: string,
    classId: string,
    sectionId: string,
    filterParam?: StudentLeaveFilters | string
  ): Promise<StudentLeaveRecord[]> {
    const filters: StudentLeaveFilters =
      typeof filterParam === 'string' ? { status: filterParam } : filterParam || {};

    const params: any[] = [schoolId, classId, sectionId];
    let idx = 4;
    let extraClauses = '';

    if (filters.status && filters.status.toUpperCase() !== 'ALL') {
      extraClauses += ` AND sl.status = $${idx++}`;
      params.push(filters.status.toUpperCase());
    }

    if (filters.timeframe === 'this_week') {
      extraClauses += ` AND sl.start_date >= DATE_TRUNC('week', CURRENT_DATE) AND sl.start_date < DATE_TRUNC('week', CURRENT_DATE) + INTERVAL '7 days'`;
    } else if (filters.timeframe === 'this_month') {
      extraClauses += ` AND sl.start_date >= DATE_TRUNC('month', CURRENT_DATE) AND sl.start_date < DATE_TRUNC('month', CURRENT_DATE) + INTERVAL '1 month'`;
    }

    if (filters.startDate) {
      extraClauses += ` AND sl.start_date >= $${idx++}`;
      params.push(filters.startDate);
    }
    if (filters.endDate) {
      extraClauses += ` AND sl.end_date <= $${idx++}`;
      params.push(filters.endDate);
    }

    if (filters.search && filters.search.trim()) {
      const term = `%${filters.search.trim()}%`;
      extraClauses += ` AND (CONCAT(stp.first_name, ' ', stp.last_name) ILIKE $${idx} OR stp.admission_number ILIKE $${idx} OR stp.roll_number ILIKE $${idx})`;
      params.push(term);
      idx++;
    }

    const query = `
      SELECT 
        sl.*,
        stp.admission_number,
        stp.roll_number,
        CONCAT(stp.first_name, ' ', stp.last_name) AS student_name,
        c.name AS class_name,
        s.name AS section_name,
        COALESCE(
          CONCAT(stf.first_name, ' ', stf.last_name),
          CONCAT(u.identifier, ' (Management)'),
          'Management'
        ) AS reviewed_by_name
      FROM student_leaves sl
      JOIN student_profiles stp ON sl.student_id = stp.id
      JOIN classes c ON sl.class_id = c.id
      JOIN sections s ON sl.section_id = s.id
      LEFT JOIN staff_profiles stf ON sl.reviewed_by_staff_id = stf.id
      LEFT JOIN users u ON sl.reviewed_by_user_id = u.id
      WHERE sl.school_id = $1 AND c.school_id = $1 AND sl.class_id = $2 AND sl.section_id = $3 ${extraClauses}
      ORDER BY sl.created_at DESC;
    `;
    const { rows } = await pool.query(query, params);
    return rows;
  }

  /**
   * Get all student leaves across school (for Admin / Management queue).
   */
  static async getAllSchoolStudentLeaves(
    schoolId: string,
    filterParam?: StudentLeaveFilters | string
  ): Promise<StudentLeaveRecord[]> {
    const filters: StudentLeaveFilters =
      typeof filterParam === 'string' ? { status: filterParam } : filterParam || {};

    const params: any[] = [schoolId];
    let idx = 2;
    let extraClauses = '';

    if (filters.status && filters.status.toUpperCase() !== 'ALL') {
      extraClauses += ` AND sl.status = $${idx++}`;
      params.push(filters.status.toUpperCase());
    }

    if (filters.timeframe === 'this_week') {
      extraClauses += ` AND sl.start_date >= DATE_TRUNC('week', CURRENT_DATE) AND sl.start_date < DATE_TRUNC('week', CURRENT_DATE) + INTERVAL '7 days'`;
    } else if (filters.timeframe === 'this_month') {
      extraClauses += ` AND sl.start_date >= DATE_TRUNC('month', CURRENT_DATE) AND sl.start_date < DATE_TRUNC('month', CURRENT_DATE) + INTERVAL '1 month'`;
    }

    if (filters.startDate) {
      extraClauses += ` AND sl.start_date >= $${idx++}`;
      params.push(filters.startDate);
    }
    if (filters.endDate) {
      extraClauses += ` AND sl.end_date <= $${idx++}`;
      params.push(filters.endDate);
    }

    if (filters.search && filters.search.trim()) {
      const term = `%${filters.search.trim()}%`;
      extraClauses += ` AND (CONCAT(stp.first_name, ' ', stp.last_name) ILIKE $${idx} OR stp.admission_number ILIKE $${idx} OR stp.roll_number ILIKE $${idx})`;
      params.push(term);
      idx++;
    }

    const query = `
      SELECT 
        sl.*,
        stp.admission_number,
        stp.roll_number,
        CONCAT(stp.first_name, ' ', stp.last_name) AS student_name,
        c.name AS class_name,
        s.name AS section_name,
        COALESCE(
          CONCAT(stf.first_name, ' ', stf.last_name),
          CONCAT(u.identifier, ' (Management)'),
          'Management'
        ) AS reviewed_by_name
      FROM student_leaves sl
      JOIN student_profiles stp ON sl.student_id = stp.id
      JOIN classes c ON sl.class_id = c.id
      JOIN sections s ON sl.section_id = s.id
      LEFT JOIN staff_profiles stf ON sl.reviewed_by_staff_id = stf.id
      LEFT JOIN users u ON sl.reviewed_by_user_id = u.id
      WHERE sl.school_id = $1 ${extraClauses}
      ORDER BY sl.created_at DESC;
    `;
    const { rows } = await pool.query(query, params);
    return rows;
  }

  /**
   * Get a single student leave record by ID.
   */
  static async getStudentLeaveById(id: string): Promise<StudentLeaveRecord | null> {
    const query = `
      SELECT 
        sl.*,
        stp.admission_number,
        stp.roll_number,
        CONCAT(stp.first_name, ' ', stp.last_name) AS student_name,
        c.name AS class_name,
        s.name AS section_name,
        COALESCE(
          CONCAT(stf.first_name, ' ', stf.last_name),
          CONCAT(u.identifier, ' (Management)'),
          'Management'
        ) AS reviewed_by_name
      FROM student_leaves sl
      JOIN student_profiles stp ON sl.student_id = stp.id
      JOIN classes c ON sl.class_id = c.id
      JOIN sections s ON sl.section_id = s.id
      LEFT JOIN staff_profiles stf ON sl.reviewed_by_staff_id = stf.id
      LEFT JOIN users u ON sl.reviewed_by_user_id = u.id
      WHERE sl.id = $1;
    `;
    const { rows } = await pool.query(query, [id]);
    return rows[0] || null;
  }

  /**
   * Update student leave status (supported for both Class Teacher and Admin / Management).
   */
  static async updateStudentLeaveStatus(
    id: string,
    status: 'APPROVED' | 'REJECTED',
    reviewer: { staffId?: string | null; userId?: string | null },
    remarks?: string | null
  ): Promise<StudentLeaveRecord | null> {
    const query = `
      UPDATE student_leaves
      SET 
        status = $2,
        remarks = $3,
        reviewed_by_staff_id = $4,
        reviewed_by_user_id = $5,
        reviewed_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
      RETURNING *;
    `;
    await pool.query(query, [
      id,
      status,
      remarks || null,
      reviewer.staffId || null,
      reviewer.userId || null,
    ]);
    return await this.getStudentLeaveById(id);
  }

  /**
   * Get student leaves across one or more class & section pairs (for Class Teacher with multiple homerooms).
   */
  static async getHomeroomsStudentLeaves(
    schoolId: string,
    homerooms: Array<{ class_id: string; section_id: string }>,
    filterParam?: StudentLeaveFilters | string
  ): Promise<StudentLeaveRecord[]> {
    if (homerooms.length === 0) return [];

    const filters: StudentLeaveFilters =
      typeof filterParam === 'string' ? { status: filterParam } : filterParam || {};

    const params: any[] = [schoolId];
    let idx = 2;

    const pairClauses = homerooms.map((h) => {
      const clause = `(sl.class_id = $${idx} AND sl.section_id = $${idx + 1})`;
      params.push(h.class_id, h.section_id);
      idx += 2;
      return clause;
    });

    let extraClauses = ` AND (${pairClauses.join(' OR ')})`;

    if (filters.status && filters.status.toUpperCase() !== 'ALL') {
      extraClauses += ` AND sl.status = $${idx++}`;
      params.push(filters.status.toUpperCase());
    }

    if (filters.timeframe === 'this_week') {
      extraClauses += ` AND sl.start_date >= DATE_TRUNC('week', CURRENT_DATE) AND sl.start_date < DATE_TRUNC('week', CURRENT_DATE) + INTERVAL '7 days'`;
    } else if (filters.timeframe === 'this_month') {
      extraClauses += ` AND sl.start_date >= DATE_TRUNC('month', CURRENT_DATE) AND sl.start_date < DATE_TRUNC('month', CURRENT_DATE) + INTERVAL '1 month'`;
    }

    if (filters.startDate) {
      extraClauses += ` AND sl.start_date >= $${idx++}`;
      params.push(filters.startDate);
    }
    if (filters.endDate) {
      extraClauses += ` AND sl.end_date <= $${idx++}`;
      params.push(filters.endDate);
    }

    if (filters.search && filters.search.trim()) {
      const term = `%${filters.search.trim()}%`;
      extraClauses += ` AND (CONCAT(stp.first_name, ' ', stp.last_name) ILIKE $${idx} OR stp.admission_number ILIKE $${idx} OR stp.roll_number ILIKE $${idx})`;
      params.push(term);
      idx++;
    }

    const query = `
      SELECT 
        sl.*,
        stp.admission_number,
        stp.roll_number,
        CONCAT(stp.first_name, ' ', stp.last_name) AS student_name,
        c.name AS class_name,
        s.name AS section_name,
        COALESCE(
          CONCAT(stf.first_name, ' ', stf.last_name),
          CONCAT(u.identifier, ' (Management)'),
          'Management'
        ) AS reviewed_by_name
      FROM student_leaves sl
      JOIN student_profiles stp ON sl.student_id = stp.id
      JOIN classes c ON sl.class_id = c.id
      JOIN sections s ON sl.section_id = s.id
      LEFT JOIN staff_profiles stf ON sl.reviewed_by_staff_id = stf.id
      LEFT JOIN users u ON sl.reviewed_by_user_id = u.id
      WHERE sl.school_id = $1 AND c.school_id = $1 ${extraClauses}
      ORDER BY sl.created_at DESC;
    `;
    const { rows } = await pool.query(query, params);
    return rows;
  }

  /**
   * Get all homeroom assignments for a staff member assigned as CLASS_TEACHER.
   */
  static async getTeacherHomerooms(
    staffId: string,
    schoolId?: string
  ): Promise<Array<{ class_id: string; section_id: string; class_name: string; section_name: string }>> {
    const params: any[] = [staffId];
    let schoolFilter = '';
    if (schoolId) {
      params.push(schoolId);
      schoolFilter = 'AND c.school_id = $2';
    }
    const query = `
      SELECT 
        sa.class_id,
        c.name AS class_name,
        sa.section_id,
        s.name AS section_name
      FROM staff_assignments sa
      JOIN classes c ON sa.class_id = c.id
      JOIN sections s ON sa.section_id = s.id
      WHERE sa.staff_id = $1
        AND sa.assignment_type = 'CLASS_TEACHER'
        AND sa.class_id IS NOT NULL
        AND sa.section_id IS NOT NULL
        ${schoolFilter}
      ORDER BY sa.created_at DESC;
    `;
    const { rows } = await pool.query(query, params);
    return rows;
  }

  /**
   * Get homeroom assignment for a staff member if assigned as CLASS_TEACHER.
   */
  static async getTeacherHomeroom(
    staffId: string,
    schoolId?: string
  ): Promise<{ class_id: string; section_id: string; class_name: string; section_name: string } | null> {
    const homerooms = await this.getTeacherHomerooms(staffId, schoolId);
    return homerooms[0] || null;
  }
}

