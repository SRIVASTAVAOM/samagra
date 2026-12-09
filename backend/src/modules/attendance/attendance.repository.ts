import { pool } from '../../config/db.config';

export interface StudentAttendanceItem {
  student_id: string;
  status: 'PRESENT' | 'ABSENT';
  remarks?: string;
}

export interface StudentAttendanceRecord {
  id: string;
  student_id: string;
  admission_number: string;
  roll_number: string | null;
  student_name: string;
  class_id: string;
  section_id: string;
  attendance_date: string;
  status: 'PRESENT' | 'ABSENT';
  remarks: string | null;
  marked_by_name: string;
  updated_at?: string | null;
}

export interface StaffAttendanceRecord {
  id: string;
  staff_id: string;
  employee_code: string;
  staff_name: string;
  attendance_date: string;
  status: 'PRESENT' | 'ABSENT';
  in_time: string | null;
  out_time: string | null;
  remarks: string | null;
}

export interface StaffAttendanceMarkItem {
  staff_id: string;
  status: 'PRESENT' | 'ABSENT';
  in_time?: string | null;
  out_time?: string | null;
  remarks?: string | null;
}

export class AttendanceRepository {
  /**
   * Batch mark or update student attendance for a class/section on a given date.
   * Runs in a single atomic transaction.
   */
  static async markStudentAttendance(
    schoolId: string,
    classId: string,
    sectionId: string,
    markedByStaffId: string,
    attendanceDate: string,
    records: StudentAttendanceItem[],
    expectedUpdatedAt?: string
  ): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Optimistic concurrency check: if expectedUpdatedAt provided, reject stale batch overwrites
      if (expectedUpdatedAt) {
        const checkRes = await client.query(
          `SELECT MAX(updated_at) AS latest_updated_at
           FROM student_attendance_records
           WHERE school_id = $1 AND class_id = $2 AND section_id = $3 AND attendance_date = $4
           FOR UPDATE;`,
          [schoolId, classId, sectionId, attendanceDate]
        );

        const latestUpdatedAt = checkRes.rows[0]?.latest_updated_at;
        if (latestUpdatedAt) {
          const latestMs = new Date(latestUpdatedAt).getTime();
          const expectedMs = new Date(expectedUpdatedAt).getTime();
          // If existing records were updated more than 1 second after expectedUpdatedAt, flag conflict
          if (latestMs - expectedMs > 1000) {
            const conflictErr: any = new Error('ATTENDANCE_CONFLICT');
            conflictErr.latestUpdatedAt = new Date(latestUpdatedAt).toISOString();
            throw conflictErr;
          }
        }
      }

      if (records.length > 0) {
        const studentIds = records.map((r) => r.student_id);
        const uniqueStudentIds = [...new Set(studentIds)];
        const eligibleRes = await client.query(
          `WITH active_session AS (
             SELECT id
             FROM academic_years
             WHERE school_id = $1 AND is_current = TRUE AND is_active = TRUE
             ORDER BY start_date DESC NULLS LAST, id
             LIMIT 1
           )
           SELECT COUNT(DISTINCT requested.student_id)::int AS count
           FROM UNNEST($2::uuid[]) AS requested(student_id)
           JOIN student_profiles stp ON stp.id = requested.student_id AND stp.is_active = TRUE
           JOIN users u ON u.id = stp.user_id AND u.school_id = $1 AND u.is_active = TRUE
           JOIN active_session ay ON TRUE
           JOIN fee_enrollments e ON e.student_id = stp.id AND e.school_id = $1
             AND e.session_id = ay.id AND e.class_id = $3 AND e.section_id = $4
             AND e.exit_status IS NULL AND e.exit_date IS NULL
           JOIN classes c ON c.id = e.class_id AND c.school_id = $1 AND c.is_active = TRUE
           JOIN sections sec ON sec.id = e.section_id AND sec.class_id = c.id AND sec.is_active = TRUE
           WHERE NOT EXISTS (
             SELECT 1 FROM issued_documents d
             WHERE d.student_id = stp.id AND d.doc_type = 'TC' AND d.status = 'ISSUED'
           );`,
          [schoolId, uniqueStudentIds, classId, sectionId]
        );
        if (eligibleRes.rows[0]?.count !== uniqueStudentIds.length) {
          throw new Error('INVALID_STUDENT_ENROLLMENT');
        }

        const statuses = records.map((r) => r.status);
        const remarks = records.map((r) => r.remarks ?? null);

        await client.query(
          `INSERT INTO student_attendance_records (
            school_id, student_id, class_id, section_id, attendance_date, status, marked_by_staff_id, remarks, updated_at
          )
          SELECT 
            $1, 
            s.student_id, 
            $2, 
            $3, 
            $4::date, 
            s.status, 
            $5, 
            s.remarks, 
            CURRENT_TIMESTAMP
          FROM UNNEST($6::uuid[], $7::varchar[], $8::text[]) AS s(student_id, status, remarks)
          ON CONFLICT (student_id, attendance_date)
          DO UPDATE SET
            class_id = EXCLUDED.class_id,
            section_id = EXCLUDED.section_id,
            status = EXCLUDED.status,
            marked_by_staff_id = EXCLUDED.marked_by_staff_id,
            remarks = EXCLUDED.remarks,
            updated_at = CURRENT_TIMESTAMP;`,
          [
            schoolId,
            classId,
            sectionId,
            attendanceDate,
            markedByStaffId,
            studentIds,
            statuses,
            remarks,
          ]
        );
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Retrieves attendance records for a specific class & section on a given date.
   */
  static async getClassAttendance(
    schoolId: string,
    classId: string,
    sectionId: string,
    attendanceDate: string
  ): Promise<StudentAttendanceRecord[]> {
    const query = `
      WITH active_session AS (
        SELECT id
        FROM academic_years
        WHERE school_id = $1 AND is_current = TRUE AND is_active = TRUE
        ORDER BY start_date DESC NULLS LAST, id
        LIMIT 1
      )
      SELECT 
        sar.id,
        stp.id AS student_id,
        stp.admission_number,
        stp.roll_number,
        CONCAT(stp.first_name, ' ', stp.last_name) AS student_name,
        e.class_id,
        e.section_id,
        COALESCE(TO_CHAR(sar.attendance_date, 'YYYY-MM-DD'), $4::text) AS attendance_date,
        sar.status,
        sar.remarks,
        CONCAT(sp.first_name, ' ', sp.last_name) AS marked_by_name,
        sar.updated_at
      FROM student_profiles stp
      JOIN users u ON stp.user_id = u.id AND u.school_id = $1 AND u.is_active = TRUE
      JOIN active_session ay ON TRUE
      JOIN fee_enrollments e ON e.student_id = stp.id AND e.school_id = $1
        AND e.session_id = ay.id AND e.class_id = $2 AND e.section_id = $3
        AND e.exit_status IS NULL AND e.exit_date IS NULL
      JOIN classes c ON e.class_id = c.id AND c.school_id = $1 AND c.is_active = TRUE
      JOIN sections sec ON e.section_id = sec.id AND sec.class_id = c.id AND sec.is_active = TRUE
      LEFT JOIN student_attendance_records sar 
        ON stp.id = sar.student_id AND sar.attendance_date = $4 AND sar.school_id = $1
        AND sar.class_id = e.class_id AND sar.section_id = e.section_id
      LEFT JOIN staff_profiles sp 
        ON sar.marked_by_staff_id = sp.id
      WHERE stp.is_active = TRUE
        AND NOT EXISTS (
          SELECT 1 FROM issued_documents d
          WHERE d.student_id = stp.id AND d.doc_type = 'TC' AND d.status = 'ISSUED'
        )
      ORDER BY stp.roll_number ASC, stp.first_name ASC;
    `;

    const { rows } = await pool.query(query, [schoolId, classId, sectionId, attendanceDate]);
    return rows;
  }

  /**
   * Retrieves student's own attendance history.
   */
  static async getStudentAttendanceHistory(
    schoolId: string,
    studentId: string
  ): Promise<StudentAttendanceRecord[]> {
    const query = `
      SELECT 
        sar.id,
        sar.student_id,
        stp.admission_number,
        stp.roll_number,
        CONCAT(stp.first_name, ' ', stp.last_name) AS student_name,
        sar.class_id,
        sar.section_id,
        TO_CHAR(sar.attendance_date, 'YYYY-MM-DD') AS attendance_date,
        sar.status,
        sar.remarks,
        CONCAT(sp.first_name, ' ', sp.last_name) AS marked_by_name
      FROM student_attendance_records sar
      JOIN student_profiles stp ON sar.student_id = stp.id
      LEFT JOIN staff_profiles sp ON sar.marked_by_staff_id = sp.id
      WHERE sar.student_id = $1 AND sar.school_id = $2
      ORDER BY sar.attendance_date DESC;
    `;

    const { rows } = await pool.query(query, [studentId, schoolId]);
    return rows;
  }

  /**
   * Retrieves teacher's own attendance history.
   */
  static async getStaffAttendanceHistory(
    schoolId: string,
    staffId: string
  ): Promise<StaffAttendanceRecord[]> {
    const query = `
      SELECT 
        sar.id,
        sar.staff_id,
        sp.employee_code,
        CONCAT(sp.first_name, ' ', sp.last_name) AS staff_name,
        TO_CHAR(sar.attendance_date, 'YYYY-MM-DD') AS attendance_date,
        sar.status,
        sar.in_time,
        sar.out_time,
        sar.remarks
      FROM staff_attendance_records sar
      JOIN staff_profiles sp ON sar.staff_id = sp.id
      WHERE sar.staff_id = $1 AND sar.school_id = $2
      ORDER BY sar.attendance_date DESC;
    `;

    const { rows } = await pool.query(query, [staffId, schoolId]);
    return rows;
  }

  /**
   * Retrieves attendance of all staff in a specific wing on a given date (for Coordinator).
   */
  static async getWingStaffAttendance(
    schoolId: string,
    wingId: string,
    attendanceDate: string
  ): Promise<StaffAttendanceRecord[]> {
    const query = `
      -- Staff of a wing: assigned to the wing, or to a class of the wing (assignments made in the
      -- app often have no wing of their own); each staff member once, scoped to school_id
      SELECT * FROM (
        SELECT DISTINCT ON (sp.id)
          sar.id,
          sp.id AS staff_id,
          sp.employee_code,
          CONCAT(sp.first_name, ' ', sp.last_name) AS staff_name,
          sp.first_name,
          COALESCE(TO_CHAR(sar.attendance_date, 'YYYY-MM-DD'), $3::text) AS attendance_date,
          COALESCE(sar.status, 'ABSENT') AS status,
          sar.in_time,
          sar.out_time,
          sar.remarks
        FROM staff_profiles sp
        JOIN users u ON sp.user_id = u.id
        JOIN staff_assignments sa ON sp.id = sa.staff_id
        LEFT JOIN classes c ON c.id = sa.class_id
        JOIN wings w ON COALESCE(sa.wing_id, c.wing_id) = w.id
        LEFT JOIN staff_attendance_records sar
          ON sp.id = sar.staff_id AND sar.attendance_date = $3::date AND sar.school_id = $1
        WHERE u.school_id = $1 AND w.school_id = $1 AND COALESCE(sa.wing_id, c.wing_id) = $2
        ORDER BY sp.id
      ) x
      ORDER BY x.first_name ASC;
    `;

    const { rows } = await pool.query(query, [schoolId, wingId, attendanceDate]);
    return rows;
  }

  /**
   * Retrieves all staff members in the school with their attendance status for a given date.
   * Can be optionally filtered by wingId (for Management).
   */
  static async getAllStaffAttendance(
    schoolId: string,
    attendanceDate: string,
    wingId?: string
  ): Promise<any[]> {
    const query = `
      SELECT * FROM (
        SELECT DISTINCT ON (sp.id)
          sp.id AS staff_id,
          sp.employee_code,
          CONCAT(sp.first_name, ' ', sp.last_name) AS staff_name,
          sa.assignment_type,
          COALESCE(w.id, sa.wing_id) AS wing_id,
          w.name AS wing_name,
          COALESCE(TO_CHAR(sar.attendance_date, 'YYYY-MM-DD'), $2::text) AS attendance_date,
          sar.status,
          sar.in_time,
          sar.out_time,
          sar.remarks
        FROM staff_profiles sp
        JOIN users u ON sp.user_id = u.id AND u.school_id = $1
        LEFT JOIN staff_assignments sa ON sp.id = sa.staff_id
        LEFT JOIN wings w ON sa.wing_id = w.id
        LEFT JOIN staff_attendance_records sar 
          ON sp.id = sar.staff_id AND sar.attendance_date = $2::date
        WHERE ($3::uuid IS NULL OR sa.wing_id = $3::uuid)
        ORDER BY sp.id, sp.first_name
      ) sub
      ORDER BY sub.staff_name ASC;
    `;

    const { rows } = await pool.query(query, [schoolId, attendanceDate, wingId ?? null]);
    return rows;
  }

  /**
   * Batch mark or update staff attendance records (Management).
   * Runs in a single atomic transaction.
   */
  static async markStaffAttendance(
    schoolId: string,
    attendanceDate: string,
    records: StaffAttendanceMarkItem[]
  ): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      if (records.length > 0) {
        const staffIds = records.map((r) => r.staff_id);
        const requestedStaffIds = new Set(staffIds);
        const schoolStaffRes = await client.query(
          `SELECT sp.id
           FROM staff_profiles sp
           JOIN users u ON u.id = sp.user_id
           WHERE sp.id = ANY($1::uuid[])
             AND u.school_id = $2`,
          [staffIds, schoolId]
        );
        if (new Set(schoolStaffRes.rows.map((row) => row.id)).size !== requestedStaffIds.size) {
          throw new Error('STAFF_NOT_IN_SCHOOL');
        }

        const statuses = records.map((r) => r.status);
        const inTimes = records.map((r) => r.in_time ?? null);
        const outTimes = records.map((r) => r.out_time ?? null);
        const remarks = records.map((r) => r.remarks ?? null);

        const upsertRes = await client.query(
          `INSERT INTO staff_attendance_records (
            school_id, staff_id, attendance_date, status, in_time, out_time, remarks
          )
          SELECT 
            $1, 
            s.staff_id, 
            $2::date, 
            s.status, 
            s.in_time::time, 
            s.out_time::time, 
            s.remarks
          FROM UNNEST($3::uuid[], $4::varchar[], $5::text[], $6::text[], $7::text[]) 
            AS s(staff_id, status, in_time, out_time, remarks)
          WHERE EXISTS (
            SELECT 1
            FROM staff_profiles sp
            JOIN users u ON u.id = sp.user_id
            WHERE sp.id = s.staff_id
              AND u.school_id = $1
          )
          ON CONFLICT (staff_id, attendance_date)
          DO UPDATE SET
            status = EXCLUDED.status,
            in_time = COALESCE(EXCLUDED.in_time, staff_attendance_records.in_time),
            out_time = COALESCE(EXCLUDED.out_time, staff_attendance_records.out_time),
            remarks = EXCLUDED.remarks
          WHERE staff_attendance_records.school_id = EXCLUDED.school_id
          RETURNING staff_id;`,
          [
            schoolId,
            attendanceDate,
            staffIds,
            statuses,
            inTimes,
            outTimes,
            remarks,
          ]
        );
        if (new Set(upsertRes.rows.map((row) => row.staff_id)).size !== requestedStaffIds.size) {
          throw new Error('STAFF_ATTENDANCE_SCOPE_CONFLICT');
        }
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
