import { pool } from '../../config/db.config';
import { BCRYPT_SALT_ROUNDS } from '../../config/security.constants';
import { buildSamagraIdentifier } from '../../utils/identifier.util';
import bcrypt from 'bcrypt';
import { enrollStudents, moveCurrentEnrollment } from '../fees/enrollment.sync';
import { currentTransportSql } from '../fees/transport_stop.sql';
import { loadMaster, matchClassSection, checkRows, fileRejected } from '../class_master/class.lookup';
import { invalidateUserStatusCache } from '../../middlewares/auth.middleware';

const ASSIGNABLE_STAFF_ROLES = new Set(['ADMIN', 'TEACHER']);

function getAssignableStaffRole(role: unknown): string {
  const roleName = typeof role === 'string' ? role.trim().toUpperCase() : '';
  if (!ASSIGNABLE_STAFF_ROLES.has(roleName)) {
    const error: any = new Error('Role must be one of the permitted school staff roles: ADMIN or TEACHER.');
    error.statusCode = 400;
    throw error;
  }
  return roleName;
}

export interface SectionSummary {
  class_id: string;
  class_name: string;
  section_id: string;
  section_name: string;
  total_students: number;
  is_attendance_marked: boolean;
  present_count: number;
  absent_count: number;
  attendance_status: 'GREEN' | 'RED';
  homework_count: number;
  has_homework: boolean;
  homework_status: 'GREEN' | 'RED';
}

export interface PendingLeaveSummary {
  id: string;
  applicant_id: string;
  applicant_name: string;
  applicant_type: 'STAFF' | 'STUDENT';
  detail: string;
  leave_type?: string;
  start_date: string;
  end_date: string;
  reason: string;
  status: string;
  document_url?: string | null;
  created_at: string;
}

export interface BirthdaySummary {
  id: string;
  name: string;
  role: 'STUDENT' | 'STAFF';
  detail: string;
  date_of_birth: string;
}

export interface StudentAttendanceRecordSummary {
  id: string;
  student_id: string;
  status: 'PRESENT' | 'ABSENT' | string;
  attendance_date: string;
  remarks: string | null;
  admission_number: string;
  roll_number: string | null;
  student_name: string;
  class_name?: string;
  section_name?: string;
}

export interface RecentActivitySummary {
  id: string;
  date: string;
  time: string;
  activity: string;
  user: string;
}

export interface TodayStatusSummary {
  total_students: number;
  present_students: number;
  absent_students: number;
  total_teachers: number;
  present_teachers: number;
  absent_teachers: number;
  total_classes: number;
  total_sections: number;
  today_fee_collection: number;
  total_transport: number;
  total_parents: number;
}

export interface FeeOverviewSummary {
  total_students: number;
  total_fee: number;
  paid_fee: number;
  due_fee: number;
  /** Students who still owe something (any session) */
  students_with_dues?: number;
  paid_percentage: number;
  due_percentage: number;
}

export interface FeeModeSummary {
  amount: number;
  count: number;
}

export interface DaywiseCollectionSummary {
  date: string;
  total_received: number;
  total_created: number;
  received_count: number;
  created_count: number;
  by_mode: {
    cash: FeeModeSummary;
    online: FeeModeSummary;
    cheque: FeeModeSummary;
    upi: FeeModeSummary;
  };
}

export interface MonthlyCollectionSummary {
  month: string;
  total_received: number;
  total_created: number;
  received_count: number;
  created_count: number;
  by_mode: {
    cash: FeeModeSummary;
    online: FeeModeSummary;
    cheque: FeeModeSummary;
    upi: FeeModeSummary;
  };
}

export interface AcademicMonthFeeSummary {
  month_index: number;
  month_number: number;
  month_key: string;
  month_name: string;
  year: number;
  scheduled_amount: number;
  collected_amount: number;
  pending_amount: number;
  collection_percentage: number;
  receipts_count: number;
  defaulters_count: number;
  status: 'PAID' | 'PARTIAL' | 'OVERDUE' | 'UPCOMING';
}

export interface DashboardSummaryResponse {
  date: string;
  sections: SectionSummary[];
  kpis: {
    total_sections: number;
    attendance_marked_sections: number;
    attendance_pending_sections: number;
    homework_assigned_sections: number;
    homework_pending_sections: number;
    total_absent_students: number;
    total_absent_staff: number;
    total_faculty?: number;
    pending_leaves_count: number;
    today_birthdays_count: number;
  };
  daily_collection?: DaywiseCollectionSummary;
  monthly_collection?: MonthlyCollectionSummary;
  monthly_matrix?: AcademicMonthFeeSummary[];
  fee_realized?: {
    total: number;
    by_mode: {
      cash: number;
      online: number;
      app_payments: number;
      cheques: number;
    };
    counts: {
      cash: number;
      online: number;
      app_payments: number;
      cheques: number;
    };
  };
  fee_overview?: FeeOverviewSummary;
  today_status?: TodayStatusSummary;
  recent_activities?: RecentActivitySummary[];
  today_student_attendance?: StudentAttendanceRecordSummary[];
  pending_leaves: PendingLeaveSummary[];
  today_birthdays: BirthdaySummary[];
}

export interface TimetableSlotEntry {
  id: string;
  school_id: string;
  academic_year_id: string;
  class_id: string;
  class_name?: string;
  section_id: string;
  section_name?: string;
  day_of_week: number;
  period_number: number;
  start_time: string;
  end_time: string;
  subject_id: string;
  subject_name?: string;
  subject_code?: string;
  teacher_id: string;
  teacher_name?: string;
  employee_code?: string;
  room_number: string | null;
  created_at: string;
}

export interface TimetableGridResponse {
  class_id: string;
  class_name: string;
  section_id: string;
  section_name: string;
  academic_year_id: string;
  slots: TimetableSlotEntry[];
  matrix: Record<number, Record<number, TimetableSlotEntry[]>>; // day (1..6) -> period (1..8) -> slots[]
}


/**
 * Robust date parser for bulk CSV uploads and user input.
 * Converts DD-MM-YYYY, DD/MM/YYYY, DD.MM.YYYY, YYYY-MM-DD, Excel serials, etc.
 * to PostgreSQL-compatible YYYY-MM-DD, or null if invalid.
 */
export function parseSafeDate(val: any): string | null {
  if (val === null || val === undefined) return null;
  const str = String(val).trim().replace(/^["']|["']$/g, '');
  if (!str || str === '-' || str.toLowerCase() === 'n/a' || str.toLowerCase() === 'null') {
    return null;
  }

  // 1. Check Excel serial date numbers (e.g. 40677 -> 2011-05-14)
  if (/^\d{5}$/.test(str)) {
    const serial = parseInt(str, 10);
    if (serial > 20000 && serial < 60000) {
      const excelEpoch = new Date(1899, 11, 30);
      const d = new Date(excelEpoch.getTime() + serial * 86400000);
      if (!isNaN(d.getTime())) {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      }
    }
  }

  // 2. Check DD-MM-YYYY or DD/MM/YYYY or DD.MM.YYYY
  const dmyMatch = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmyMatch) {
    const p1 = parseInt(dmyMatch[1], 10);
    const p2 = parseInt(dmyMatch[2], 10);
    const year = parseInt(dmyMatch[3], 10);

    let day = p1;
    let month = p2;

    // If month > 12 and day <= 12, user might have used MM-DD-YYYY
    if (month > 12 && day <= 12) {
      day = p2;
      month = p1;
    }

    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 1900 && year <= 2100) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // 3. Check YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
  const ymdMatch = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (ymdMatch) {
    const year = parseInt(ymdMatch[1], 10);
    const month = parseInt(ymdMatch[2], 10);
    const day = parseInt(ymdMatch[3], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 1900 && year <= 2100) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // 4. Fallback to JS Date parser
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    if (y >= 1900 && y <= 2100) {
      return `${y}-${m}-${d}`;
    }
  }

  return null;
}

export class AdminRepository {
  /**
   * 1. Get Live Command Center Dashboard Summary
   */
  static async getDashboardSummary(
    schoolId: string,
    targetDateStr?: string,
    filterClassId?: string,
    filterSectionId?: string,
    filterMonth?: string
  ): Promise<DashboardSummaryResponse> {
    const today = targetDateStr || (() => {
      const d = new Date();
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    })();

    // 1. Get all sections
    const sectionsRes = await pool.query(
      `SELECT 
         c.id AS class_id,
         c.name AS class_name,
         s.id AS section_id,
         s.name AS section_name
       FROM sections s
       JOIN classes c ON s.class_id = c.id
       WHERE c.school_id = $1
       ORDER BY c.sort_order NULLS LAST, NULLIF(regexp_replace(c.name, '\\D', '', 'g'), '')::int NULLS FIRST, c.name ASC, s.name ASC;`,
      [schoolId]
    );

    // Current session: student strength and fee figures follow it (session switch in the header)
    const curSession = (await pool.query(
      `SELECT id, label, start_date::text AS start_date FROM academic_years WHERE school_id = $1 AND is_current LIMIT 1`,
      [schoolId]
    )).rows[0] as { id: string; label: string; start_date: string } | undefined;

    // 2. Total students per section (current session; students who left are not counted)
    const studentsCountRes = curSession
      ? await pool.query(
          `SELECT e.class_id, e.section_id, COUNT(*) AS count
             FROM fee_enrollments e
             JOIN student_profiles sp ON sp.id = e.student_id
             JOIN users u ON sp.user_id = u.id
            WHERE e.school_id = $1 AND e.session_id = $2 AND e.exit_status IS NULL AND u.is_active = true
            GROUP BY e.class_id, e.section_id;`,
          [schoolId, curSession.id]
        )
      : await pool.query(
      `SELECT 
         current_class_id AS class_id,
         current_section_id AS section_id,
         COUNT(*) AS count
       FROM student_profiles sp
       JOIN users u ON sp.user_id = u.id
       WHERE u.school_id = $1 AND u.is_active = true
       GROUP BY current_class_id, current_section_id;`,
      [schoolId]
    );
    const studentCountMap = new Map<string, number>();
    for (const r of studentsCountRes.rows) {
      studentCountMap.set(`${r.class_id}_${r.section_id}`, parseInt(r.count, 10));
    }

    // 3. Attendance marked today per section
    const attendanceRes = await pool.query(
      `SELECT 
         class_id,
         section_id,
         COUNT(*) AS total_marked,
         COUNT(*) FILTER (WHERE status = 'PRESENT') AS present_count,
         COUNT(*) FILTER (WHERE status = 'ABSENT') AS absent_count
       FROM student_attendance_records
       WHERE school_id = $1 AND attendance_date = $2
       GROUP BY class_id, section_id;`,
      [schoolId, today]
    );
    const attendanceMap = new Map<
      string,
      { total_marked: number; present_count: number; absent_count: number }
    >();
    for (const r of attendanceRes.rows) {
      attendanceMap.set(`${r.class_id}_${r.section_id}`, {
        total_marked: parseInt(r.total_marked, 10),
        present_count: parseInt(r.present_count, 10),
        absent_count: parseInt(r.absent_count, 10),
      });
    }

    // 3b. Today's student attendance records (Present and Absent students with details)
    const todayStudentAttendanceRes = await pool.query(
      `SELECT 
         sar.id,
         sar.student_id,
         sar.status,
         TO_CHAR(sar.attendance_date, 'YYYY-MM-DD') AS attendance_date,
         sar.remarks,
         sp.admission_number,
         sp.roll_number,
         CONCAT(sp.first_name, ' ', sp.last_name) AS student_name,
         c.name AS class_name,
         s.name AS section_name
       FROM student_attendance_records sar
       JOIN student_profiles sp ON sar.student_id = sp.id
       JOIN users u ON sp.user_id = u.id
       LEFT JOIN classes c ON sar.class_id = c.id
       LEFT JOIN sections s ON sar.section_id = s.id
       WHERE u.school_id = $1 AND sar.attendance_date = $2
       ORDER BY c.sort_order NULLS LAST, NULLIF(regexp_replace(c.name, '\\D', '', 'g'), '')::int NULLS FIRST, c.name ASC, s.name ASC, sp.roll_number ASC, sp.first_name ASC;`,
      [schoolId, today]
    );

    // 4. Homework assigned today per section
    const homeworkRes = await pool.query(
      `SELECT 
         class_id,
         section_id,
         COUNT(*) AS homework_count
       FROM homework_assignments
       WHERE school_id = $1 AND (assigned_date = $2 OR created_at::date = $2::date)
       GROUP BY class_id, section_id;`,
      [schoolId, today]
    );
    const homeworkMap = new Map<string, number>();
    for (const r of homeworkRes.rows) {
      homeworkMap.set(`${r.class_id}_${r.section_id}`, parseInt(r.homework_count, 10));
    }

    // Build section summaries
    let attendanceMarkedCount = 0;
    let homeworkAssignedCount = 0;

    const sections: SectionSummary[] = sectionsRes.rows.map((sec) => {
      const key = `${sec.class_id}_${sec.section_id}`;
      const totalStudents = studentCountMap.get(key) || 0;
      const att = attendanceMap.get(key);
      const hwCount = homeworkMap.get(key) || 0;

      const isMarked = !!att && att.total_marked > 0;
      if (isMarked) attendanceMarkedCount++;
      if (hwCount > 0) homeworkAssignedCount++;

      return {
        class_id: sec.class_id,
        class_name: sec.class_name,
        section_id: sec.section_id,
        section_name: sec.section_name,
        total_students: totalStudents,
        is_attendance_marked: isMarked,
        present_count: att ? att.present_count : 0,
        absent_count: att ? att.absent_count : 0,
        attendance_status: isMarked ? 'GREEN' : 'RED',
        homework_count: hwCount,
        has_homework: hwCount > 0,
        homework_status: hwCount > 0 ? 'GREEN' : 'RED',
      };
    });

    // 5. Total absent students today
    const absentStudentsRes = await pool.query(
      `SELECT COUNT(*) AS count
       FROM student_attendance_records
       WHERE school_id = $1 AND attendance_date = $2 AND status = 'ABSENT';`,
      [schoolId, today]
    );
    const totalAbsentStudents = parseInt(absentStudentsRes.rows[0]?.count || '0', 10);

    // 6. Total absent staff today
    const absentStaffRes = await pool.query(
      `SELECT COUNT(*) AS count
       FROM staff_attendance_records sar
       JOIN staff_profiles sp ON sar.staff_id = sp.id
       JOIN users u ON sp.user_id = u.id
       WHERE u.school_id = $1 AND sar.attendance_date = $2 AND sar.status = 'ABSENT';`,
      [schoolId, today]
    );
    const totalAbsentStaff = parseInt(absentStaffRes.rows[0]?.count || '0', 10);

    // 6b. Total faculty in school
    const facultyCountRes = await pool.query(
      `SELECT COUNT(*) AS count
       FROM staff_profiles sp
       JOIN users u ON sp.user_id = u.id
       WHERE u.school_id = $1 AND u.is_active = true;`,
      [schoolId]
    );
    const totalFaculty = parseInt(facultyCountRes.rows[0]?.count || '0', 10);

    // 7. Pending leaves
    const staffLeavesRes = await pool.query(
      `SELECT 
         sl.id,
         sl.staff_id AS applicant_id,
         CONCAT(sp.first_name, ' ', sp.last_name) AS applicant_name,
         'STAFF' AS applicant_type,
         CONCAT('Emp: ', sp.employee_code) AS detail,
         sl.leave_type,
         TO_CHAR(sl.start_date, 'YYYY-MM-DD') AS start_date,
         TO_CHAR(sl.end_date, 'YYYY-MM-DD') AS end_date,
         sl.reason,
         sl.status,
         sl.document_url,
         sl.created_at::text
       FROM staff_leaves sl
       JOIN staff_profiles sp ON sl.staff_id = sp.id
       WHERE sl.school_id = $1 AND sl.status IN ('PENDING', 'RECOMMENDED')
       ORDER BY sl.created_at DESC;`,
      [schoolId]
    );

    const studentLeavesRes = await pool.query(
      `SELECT 
         stl.id,
         stl.student_id AS applicant_id,
         CONCAT(stp.first_name, ' ', stp.last_name) AS applicant_name,
         'STUDENT' AS applicant_type,
         CONCAT(c.name, ' - ', s.name) AS detail,
         'STUDENT_LEAVE' AS leave_type,
         TO_CHAR(stl.start_date, 'YYYY-MM-DD') AS start_date,
         TO_CHAR(stl.end_date, 'YYYY-MM-DD') AS end_date,
         stl.reason,
         stl.status,
         stl.document_url,
         stl.created_at::text
       FROM student_leaves stl
       JOIN student_profiles stp ON stl.student_id = stp.id
       LEFT JOIN classes c ON stl.class_id = c.id
       LEFT JOIN sections s ON stl.section_id = s.id
       WHERE stl.school_id = $1 AND stl.status = 'PENDING'
       ORDER BY stl.created_at DESC;`,
      [schoolId]
    );

    const pendingLeaves: PendingLeaveSummary[] = [
      ...staffLeavesRes.rows,
      ...studentLeavesRes.rows,
    ];

    // 8. Today's birthdays
    const studentBirthdaysRes = await pool.query(
      `SELECT 
         stp.id,
         CONCAT(stp.first_name, ' ', stp.last_name) AS name,
         'STUDENT' AS role,
         CONCAT(c.name, ' - ', s.name) AS detail,
         TO_CHAR(stp.date_of_birth, 'YYYY-MM-DD') AS date_of_birth
       FROM student_profiles stp
       JOIN users u ON stp.user_id = u.id
       LEFT JOIN classes c ON stp.current_class_id = c.id
       LEFT JOIN sections s ON stp.current_section_id = s.id
       WHERE u.school_id = $1 AND u.is_active = true
         AND EXTRACT(MONTH FROM stp.date_of_birth) = EXTRACT(MONTH FROM $2::date)
         AND EXTRACT(DAY FROM stp.date_of_birth) = EXTRACT(DAY FROM $2::date);`,
      [schoolId, today]
    );

    const staffBirthdaysRes = await pool.query(
      `SELECT 
         sp.id,
         CONCAT(sp.first_name, ' ', sp.last_name) AS name,
         'STAFF' AS role,
         COALESCE(sp.qualification, 'Faculty') AS detail,
         TO_CHAR(sp.date_of_birth, 'YYYY-MM-DD') AS date_of_birth
       FROM staff_profiles sp
       JOIN users u ON sp.user_id = u.id
       WHERE u.school_id = $1 AND u.is_active = true
         AND EXTRACT(MONTH FROM sp.date_of_birth) = EXTRACT(MONTH FROM $2::date)
         AND EXTRACT(DAY FROM sp.date_of_birth) = EXTRACT(DAY FROM $2::date);`,
      [schoolId, today]
    );

    const todayBirthdays: BirthdaySummary[] = [
      ...studentBirthdaysRes.rows,
      ...staffBirthdaysRes.rows,
    ];

    // Dynamic filters for Class & Section (ids are interpolated below, so only well-formed UUIDs are accepted)
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (filterClassId && filterClassId !== 'ALL' && !UUID_RE.test(filterClassId)) filterClassId = undefined;
    if (filterSectionId && filterSectionId !== 'ALL' && !UUID_RE.test(filterSectionId)) filterSectionId = undefined;
    // With a current session, class/section mean the class of that session; fee totals are of that session
    const inClass = (col: 'class_id' | 'section_id', id: string) => curSession
      ? `(SELECT student_id FROM fee_enrollments WHERE session_id = '${curSession.id}' AND ${col} = '${id}')`
      : `(SELECT id FROM student_profiles WHERE current_${col} = '${id}')`;
    const classFilterReceipts = filterClassId && filterClassId !== 'ALL'
      ? `AND fr.student_id IN ${inClass('class_id', filterClassId)}`
      : '';
    const sectionFilterReceipts = filterSectionId && filterSectionId !== 'ALL'
      ? `AND fr.student_id IN ${inClass('section_id', filterSectionId)}`
      : '';

    const sessionFees = curSession
      ? `AND sf.id IN (SELECT d.id FROM student_fee_dues d JOIN fee_enrollments e ON e.id = d.enrollment_id WHERE e.session_id = '${curSession.id}')`
      : '';
    const sessionReceipts = curSession ? `AND fr.receipt_id IN (SELECT id FROM receipts WHERE session_id = '${curSession.id}')` : '';
    const classFilterFees = (filterClassId && filterClassId !== 'ALL'
      ? `AND sf.student_id IN ${inClass('class_id', filterClassId)}`
      : '') + ` ${sessionFees}`;
    const sectionFilterFees = filterSectionId && filterSectionId !== 'ALL'
      ? `AND sf.student_id IN ${inClass('section_id', filterSectionId)}`
      : '';

    // Mode parser helper
    const parseModeBreakdown = (rows: any[]) => {
      const breakdown = {
        cash: { amount: 0, count: 0 },
        online: { amount: 0, count: 0 },
        cheque: { amount: 0, count: 0 },
        upi: { amount: 0, count: 0 },
      };

      for (const r of rows) {
        const mode = (r.payment_mode || '').toUpperCase();
        const amt = Number(r.total_amount) || 0;
        const cnt = Number(r.count) || 0;
        if (mode === 'CASH') {
          breakdown.cash.amount += amt;
          breakdown.cash.count += cnt;
        } else if (mode === 'ONLINE' || mode === 'BANK_TRANSFER') {
          breakdown.online.amount += amt;
          breakdown.online.count += cnt;
        } else if (mode === 'APP_PAYMENTS' || mode === 'APP' || mode === 'UPI') {
          breakdown.upi.amount += amt;
          breakdown.upi.count += cnt;
        } else if (mode === 'CHEQUE' || mode === 'CHEQUES' || mode === 'DEMAND_DRAFT') {
          breakdown.cheque.amount += amt;
          breakdown.cheque.count += cnt;
        } else {
          breakdown.online.amount += amt;
          breakdown.online.count += cnt;
        }
      }

      const totalReceived =
        breakdown.cash.amount +
        breakdown.online.amount +
        breakdown.cheque.amount +
        breakdown.upi.amount;

      const totalCount =
        breakdown.cash.count +
        breakdown.online.count +
        breakdown.cheque.count +
        breakdown.upi.count;

      return { breakdown, totalReceived, totalCount };
    };

    // 9a. Daily Fee Collection (Received Today / Selected Day)
    const dailyFeeRes = await pool.query(
      `SELECT 
         payment_mode,
         COALESCE(SUM(amount_paid), 0)::float AS total_amount,
         COUNT(*)::int AS count
       FROM v_fee_payment_lines fr
       WHERE fr.school_id = $1 
         AND fr.payment_date = $2::date
         ${classFilterReceipts}
         ${sectionFilterReceipts}
       GROUP BY payment_mode;`,
      [schoolId, today]
    );
    const dailyParsed = parseModeBreakdown(dailyFeeRes.rows);

    // 9b. Daily Fee Created (Invoiced / Generated Today)
    const dailyCreatedRes = await pool.query(
      `SELECT 
         COALESCE(SUM(amount), 0)::float AS total_created,
         COUNT(*)::int AS created_count
       FROM v_fee_due_lines sf
       WHERE sf.school_id = $1 
         AND (sf.created_at::date = $2::date OR sf.due_date = $2::date)
         ${classFilterFees}
         ${sectionFilterFees};`,
      [schoolId, today]
    );
    const dailyTotalCreated = Number(dailyCreatedRes.rows[0]?.total_created || 0);
    const dailyCreatedCount = Number(dailyCreatedRes.rows[0]?.created_count || 0);

    // 9c. Monthly Fee Collection & Academic Month Matrix Calculation
    const MONTH_KEY_TO_NUM: Record<string, number> = {
      APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9,
      OCT: 10, NOV: 11, DEC: 12, JAN: 1, FEB: 2, MAR: 3
    };

    const todayDateObj = new Date(today);
    const currentCalMonth = !isNaN(todayDateObj.getTime()) ? todayDateObj.getMonth() + 1 : 10;
    const currentCalYear = !isNaN(todayDateObj.getTime()) ? todayDateObj.getFullYear() : 2026;
    const academicStartYear = curSession
      ? Number(curSession.start_date.slice(0, 4))
      : currentCalMonth >= 4 ? currentCalYear : currentCalYear - 1;

    let targetMonthNum = currentCalMonth;
    let targetYearNum = currentCalYear;

    if (filterMonth && filterMonth !== 'CURRENT' && MONTH_KEY_TO_NUM[filterMonth.toUpperCase()]) {
      targetMonthNum = MONTH_KEY_TO_NUM[filterMonth.toUpperCase()];
      targetYearNum = targetMonthNum >= 4 ? academicStartYear : academicStartYear + 1;
    }

    const monthlyFeeRes = await pool.query(
      `SELECT 
         payment_mode,
         COALESCE(SUM(amount_paid), 0)::float AS total_amount,
         COUNT(*)::int AS count
       FROM v_fee_payment_lines fr
       WHERE fr.school_id = $1 
         AND EXTRACT(MONTH FROM fr.payment_date) = $2
         AND EXTRACT(YEAR FROM fr.payment_date) = $3
         ${classFilterReceipts}
         ${sectionFilterReceipts}
       GROUP BY payment_mode;`,
      [schoolId, targetMonthNum, targetYearNum]
    );
    const monthlyParsed = parseModeBreakdown(monthlyFeeRes.rows);

    // 9d. Monthly Fee Created (Invoiced for Target Month)
    const monthlyCreatedRes = await pool.query(
      `SELECT 
         COALESCE(SUM(amount), 0)::float AS total_created,
         COUNT(*)::int AS created_count
       FROM v_fee_due_lines sf
       WHERE sf.school_id = $1 
         AND (
           (EXTRACT(MONTH FROM sf.due_date) = $2 AND EXTRACT(YEAR FROM sf.due_date) = $3)
           OR (EXTRACT(MONTH FROM sf.created_at) = $2 AND EXTRACT(YEAR FROM sf.created_at) = $3)
         )
         ${classFilterFees}
         ${sectionFilterFees};`,
      [schoolId, targetMonthNum, targetYearNum]
    );
    const monthlyTotalCreated = Number(monthlyCreatedRes.rows[0]?.total_created || 0);
    const monthlyCreatedCount = Number(monthlyCreatedRes.rows[0]?.created_count || 0);

    const targetDateObj = new Date(targetYearNum, targetMonthNum - 1, 1);
    const monthLabel = !isNaN(targetDateObj.getTime())
      ? targetDateObj.toLocaleString('en-IN', { month: 'long', year: 'numeric' })
      : `${filterMonth || 'October'} ${targetYearNum}`;

    // 9e. Academic 12-Month Matrix Aggregation
    const ACADEMIC_MONTH_CONFIG = [
      { key: 'APR', name: 'April', num: 4 },
      { key: 'MAY', name: 'May', num: 5 },
      { key: 'JUN', name: 'June', num: 6 },
      { key: 'JUL', name: 'July', num: 7 },
      { key: 'AUG', name: 'August', num: 8 },
      { key: 'SEP', name: 'September', num: 9 },
      { key: 'OCT', name: 'October', num: 10 },
      { key: 'NOV', name: 'November', num: 11 },
      { key: 'DEC', name: 'December', num: 12 },
      { key: 'JAN', name: 'January', num: 1 },
      { key: 'FEB', name: 'February', num: 2 },
      { key: 'MAR', name: 'March', num: 3 },
    ];

    const scheduledByMonthRes = await pool.query(
      `SELECT 
         EXTRACT(YEAR FROM sf.due_date)::int AS due_year,
         EXTRACT(MONTH FROM sf.due_date)::int AS due_month,
         COALESCE(SUM(sf.amount), 0)::float AS scheduled_amount,
         COALESCE(SUM(sf.amount_paid), 0)::float AS paid_amount,
         COALESCE(SUM(GREATEST(0, sf.amount - sf.amount_paid)), 0)::float AS pending_amount,
         COUNT(DISTINCT CASE WHEN sf.status != 'PAID' THEN sf.student_id END)::int AS defaulters_count,
         COUNT(sf.id)::int AS total_heads
       FROM v_fee_due_lines sf
       WHERE sf.school_id = $1
         ${classFilterFees}
         ${sectionFilterFees}
       GROUP BY due_year, due_month;`,
      [schoolId]
    );

    const scheduledMap = new Map<string, {
      scheduled_amount: number;
      paid_amount: number;
      pending_amount: number;
      defaulters_count: number;
      total_heads: number;
    }>();

    for (const r of scheduledByMonthRes.rows) {
      const k = `${r.due_year}_${r.due_month}`;
      scheduledMap.set(k, {
        scheduled_amount: Number(r.scheduled_amount) || 0,
        paid_amount: Number(r.paid_amount) || 0,
        pending_amount: Number(r.pending_amount) || 0,
        defaulters_count: Number(r.defaulters_count) || 0,
        total_heads: Number(r.total_heads) || 0,
      });
    }

    const receiptsByMonthRes = await pool.query(
      `SELECT 
         EXTRACT(YEAR FROM fr.payment_date)::int AS pay_year,
         EXTRACT(MONTH FROM fr.payment_date)::int AS pay_month,
         COALESCE(SUM(fr.amount_paid), 0)::float AS collected_amount,
         COUNT(fr.id)::int AS receipts_count
       FROM v_fee_payment_lines fr
       WHERE fr.school_id = $1
         ${classFilterReceipts}
         ${sectionFilterReceipts}
       GROUP BY pay_year, pay_month;`,
      [schoolId]
    );

    const receiptsMap = new Map<string, { collected_amount: number; receipts_count: number }>();
    for (const r of receiptsByMonthRes.rows) {
      const k = `${r.pay_year}_${r.pay_month}`;
      receiptsMap.set(k, {
        collected_amount: Number(r.collected_amount) || 0,
        receipts_count: Number(r.receipts_count) || 0,
      });
    }

    const monthlyMatrix: AcademicMonthFeeSummary[] = ACADEMIC_MONTH_CONFIG.map((m, idx) => {
      const mYear = m.num >= 4 ? academicStartYear : academicStartYear + 1;
      const key = `${mYear}_${m.num}`;
      const sch = scheduledMap.get(key);
      const rec = receiptsMap.get(key);

      const scheduledAmt = sch ? sch.scheduled_amount : 0;
      const collectedAmt = Math.max(sch?.paid_amount || 0, rec?.collected_amount || 0);
      const pendingAmt = Math.max(0, scheduledAmt - collectedAmt);
      const collectionPct = scheduledAmt > 0
        ? Math.min(100, Math.round((collectedAmt / scheduledAmt) * 100))
        : (collectedAmt > 0 ? 100 : 0);

      const isPastMonth = mYear < currentCalYear || (mYear === currentCalYear && m.num < currentCalMonth);
      const isCurrentMonth = mYear === currentCalYear && m.num === currentCalMonth;

      let status: 'PAID' | 'PARTIAL' | 'OVERDUE' | 'UPCOMING' = 'UPCOMING';
      if (scheduledAmt > 0) {
        if (pendingAmt === 0 || collectionPct >= 100) {
          status = 'PAID';
        } else if (isPastMonth) {
          status = 'OVERDUE';
        } else if (isCurrentMonth) {
          status = collectedAmt > 0 ? 'PARTIAL' : 'OVERDUE';
        } else {
          status = 'UPCOMING';
        }
      } else if (collectedAmt > 0) {
        status = 'PAID';
      }

      return {
        month_index: idx + 1,
        month_number: m.num,
        month_key: m.key,
        month_name: m.name,
        year: mYear,
        scheduled_amount: scheduledAmt,
        collected_amount: collectedAmt,
        pending_amount: pendingAmt,
        collection_percentage: collectionPct,
        receipts_count: rec?.receipts_count || 0,
        defaulters_count: sch?.defaulters_count || 0,
        status,
      };
    });

    // 9e. Overall Fee Realized across all time
    const overallFeeRes = await pool.query(
      `SELECT 
         payment_mode,
         COALESCE(SUM(amount_paid), 0)::float AS total_amount,
         COUNT(*)::int AS count
       FROM v_fee_payment_lines fr
       WHERE fr.school_id = $1
         ${sessionReceipts}
         ${classFilterReceipts}
         ${sectionFilterReceipts}
       GROUP BY payment_mode;`,
      [schoolId]
    );
    const overallParsed = parseModeBreakdown(overallFeeRes.rows);

    // 10. Fee Overview: the school's whole outstanding (every session, carried balances included).
    // With a class/section filter it is the outstanding of the students now in that class/section.
    const studentFilter = [
      filterClassId && filterClassId !== 'ALL' ? `AND v.student_id IN ${inClass('class_id', filterClassId)}` : '',
      filterSectionId && filterSectionId !== 'ALL' ? `AND v.student_id IN ${inClass('section_id', filterSectionId)}` : '',
    ].join(' ');
    const feeOverviewRes = await pool.query(
      `SELECT
         COALESCE(SUM(v.net_amount), 0)::float AS total_fee,
         COALESCE(SUM(v.paid), 0)::float AS paid_fee,
         COALESCE(SUM(GREATEST(v.balance, 0)), 0)::float AS due_fee,
         COUNT(DISTINCT v.student_id) FILTER (WHERE v.balance > 0)::int AS students_with_dues
       FROM v_due_status v
       WHERE v.school_id = $1 ${studentFilter};`,
      [schoolId]
    );
    const effectiveTotal = Number(feeOverviewRes.rows[0]?.total_fee || 0);
    const effectivePaid = Number(feeOverviewRes.rows[0]?.paid_fee || 0);
    const effectiveDue = Number(feeOverviewRes.rows[0]?.due_fee || 0);
    const studentsWithDues = Number(feeOverviewRes.rows[0]?.students_with_dues || 0);
    const paidPercentage = effectiveTotal > 0 ? Math.round((effectivePaid / effectiveTotal) * 100) : 100;
    const duePercentage = 100 - paidPercentage;

    const dailyCollectionSummary: DaywiseCollectionSummary = {
      date: today,
      total_received: dailyParsed.totalReceived,
      total_created: dailyTotalCreated,
      received_count: dailyParsed.totalCount,
      created_count: dailyCreatedCount,
      by_mode: dailyParsed.breakdown,
    };

    const monthlyCollectionSummary: MonthlyCollectionSummary = {
      month: monthLabel,
      total_received: monthlyParsed.totalReceived,
      total_created: monthlyTotalCreated,
      received_count: monthlyParsed.totalCount,
      created_count: monthlyCreatedCount,
      by_mode: monthlyParsed.breakdown,
    };

    // Classes count
    const totalClassesRes = await pool.query(
      `SELECT COUNT(*) AS count FROM classes WHERE school_id = $1;`,
      [schoolId]
    );
    const totalClasses = parseInt(totalClassesRes.rows[0]?.count || '0', 10);

    const totalStudentsCount = Array.from(studentCountMap.values()).reduce((a, b) => a + b, 0);
    const presentStudentsCount = todayStudentAttendanceRes.rows.filter(s => s.status === 'PRESENT').length;

    // Staff attendance today
    const presentStaffRes = await pool.query(
      `SELECT COUNT(*) AS count
       FROM staff_attendance_records sar
       JOIN staff_profiles sp ON sar.staff_id = sp.id
       JOIN users u ON sp.user_id = u.id
       WHERE u.school_id = $1 AND sar.attendance_date = $2 AND sar.status = 'PRESENT';`,
      [schoolId, today]
    );
    const presentStaffCount = parseInt(presentStaffRes.rows[0]?.count || '0', 10) || Math.max(0, totalFaculty - totalAbsentStaff);

    // 11. Recent Activities Log
    const recentActivitiesRes = await pool.query(
      `SELECT * FROM (
         SELECT 
           fr.id::text,
           TO_CHAR(fr.created_at, 'DD-MM-YYYY') AS date,
           TO_CHAR(fr.created_at, 'HH12:MI AM') AS time,
           CONCAT('Fee collected for ', sp.first_name, ' ', sp.last_name, ' (₹', fr.amount_paid::int, ')') AS activity,
           'Admin' AS user,
           fr.created_at
         FROM v_fee_receipt_list fr
         JOIN student_profiles sp ON fr.student_id = sp.id
         WHERE fr.school_id = $1

         UNION ALL

         SELECT 
           sp.id::text,
           TO_CHAR(sp.created_at, 'DD-MM-YYYY') AS date,
           TO_CHAR(sp.created_at, 'HH12:MI AM') AS time,
           CONCAT('New student added - ', sp.first_name, ' ', sp.last_name, ' (', COALESCE(c.name, 'Class'), ')') AS activity,
           'Admin' AS user,
           sp.created_at
         FROM student_profiles sp
         JOIN users u ON sp.user_id = u.id
         LEFT JOIN classes c ON sp.current_class_id = c.id
         WHERE u.school_id = $1

         UNION ALL

         SELECT 
           hw.id::text,
           TO_CHAR(hw.created_at, 'DD-MM-YYYY') AS date,
           TO_CHAR(hw.created_at, 'HH12:MI AM') AS time,
           CONCAT('Homework assigned - ', hw.title, ' (', COALESCE(c.name, 'Class'), ')') AS activity,
           'Admin' AS user,
           hw.created_at
         FROM homework_assignments hw
         LEFT JOIN classes c ON hw.class_id = c.id
         WHERE hw.school_id = $1

         UNION ALL

         SELECT 
           am.id::text,
           TO_CHAR(am.created_at, 'DD-MM-YYYY') AS date,
           TO_CHAR(am.created_at, 'HH12:MI AM') AS time,
           CONCAT('Study material uploaded - ', am.title, ' (', COALESCE(c.name, 'Class'), ')') AS activity,
           'Admin' AS user,
           am.created_at
         FROM academic_materials am
         LEFT JOIN classes c ON am.class_id = c.id
         WHERE am.school_id = $1
       ) act
       ORDER BY act.created_at DESC
       LIMIT 8;`,
      [schoolId]
    );

    const recentActivities: RecentActivitySummary[] = recentActivitiesRes.rows.map(r => ({
      id: r.id,
      date: r.date,
      time: r.time,
      activity: r.activity,
      user: r.user || 'Admin',
    }));

    return {
      date: today,
      sections,
      kpis: {
        total_sections: sections.length,
        attendance_marked_sections: attendanceMarkedCount,
        attendance_pending_sections: sections.length - attendanceMarkedCount,
        homework_assigned_sections: homeworkAssignedCount,
        homework_pending_sections: sections.length - homeworkAssignedCount,
        total_absent_students: totalAbsentStudents,
        total_absent_staff: totalAbsentStaff,
        total_faculty: totalFaculty,
        pending_leaves_count: pendingLeaves.length,
        today_birthdays_count: todayBirthdays.length,
      },
      daily_collection: dailyCollectionSummary,
      monthly_collection: monthlyCollectionSummary,
      monthly_matrix: monthlyMatrix,
      fee_realized: {
        total: overallParsed.totalReceived,
        by_mode: {
          cash: overallParsed.breakdown.cash.amount,
          online: overallParsed.breakdown.online.amount,
          app_payments: overallParsed.breakdown.upi.amount,
          cheques: overallParsed.breakdown.cheque.amount,
        },
        counts: {
          cash: overallParsed.breakdown.cash.count,
          online: overallParsed.breakdown.online.count,
          app_payments: overallParsed.breakdown.upi.count,
          cheques: overallParsed.breakdown.cheque.count,
        },
      },
      fee_overview: {
        total_students: totalStudentsCount,
        total_fee: effectiveTotal,
        paid_fee: effectivePaid,
        due_fee: effectiveDue,
        students_with_dues: studentsWithDues,
        paid_percentage: paidPercentage,
        due_percentage: duePercentage,
      },
      today_status: {
        total_students: totalStudentsCount,
        present_students: presentStudentsCount,
        absent_students: totalAbsentStudents,
        total_teachers: totalFaculty,
        present_teachers: presentStaffCount,
        absent_teachers: totalAbsentStaff,
        total_classes: totalClasses,
        total_sections: sections.length,
        today_fee_collection: dailyParsed.totalReceived,
        total_transport: 18,
        total_parents: totalStudentsCount,
      },
      recent_activities: recentActivities,
      today_student_attendance: todayStudentAttendanceRes.rows,
      pending_leaves: pendingLeaves,
      today_birthdays: todayBirthdays,
    };
  }

  /**
   * 2. Get Master Timetable Grid for a Class & Section
   */
  static async getTimetableGrid(
    schoolId: string,
    classId: string,
    sectionId: string
  ): Promise<TimetableGridResponse> {
    // 1. Resolve class & section details
    const metaRes = await pool.query(
      `SELECT c.name AS class_name, s.name AS section_name
       FROM sections s
       JOIN classes c ON s.class_id = c.id
       WHERE c.school_id = $1 AND c.id = $2 AND s.id = $3 LIMIT 1;`,
      [schoolId, classId, sectionId]
    );

    if (metaRes.rows.length === 0) {
      const error: any = new Error('Class or section not found');
      error.statusCode = 404;
      throw error;
    }

    const { class_name, section_name } = metaRes.rows[0];

    // 2. Fetch slots
    const slotsRes = await pool.query(
      `SELECT 
         ts.id,
         ts.school_id,
         ts.academic_year_id,
         ts.class_id,
         c.name AS class_name,
         ts.section_id,
         sec.name AS section_name,
         ts.day_of_week,
         ts.period_number,
         ts.start_time,
         ts.end_time,
         ts.subject_id,
         sub.name AS subject_name,
         sub.code AS subject_code,
         ts.teacher_id,
         CONCAT(sp.first_name, ' ', sp.last_name) AS teacher_name,
         sp.employee_code,
         ts.room_number,
         ts.created_at::text
       FROM timetable_slots ts
       JOIN classes c ON ts.class_id = c.id
       JOIN sections sec ON ts.section_id = sec.id
       JOIN subjects sub ON ts.subject_id = sub.id
       JOIN staff_profiles sp ON ts.teacher_id = sp.id
       WHERE ts.school_id = $1 AND ts.class_id = $2 AND ts.section_id = $3
       ORDER BY ts.day_of_week ASC, ts.period_number ASC, ts.created_at ASC;`,
      [schoolId, classId, sectionId]
    );

    const slots: TimetableSlotEntry[] = slotsRes.rows;

    // Resolve academic year id (from first slot or active year)
    let academicYearId = slots[0]?.academic_year_id;
    if (!academicYearId) {
      const ayRes = await pool.query(
        `SELECT id FROM academic_years WHERE school_id = $1 AND is_current = true LIMIT 1;`,
        [schoolId]
      );
      academicYearId = ayRes.rows[0]?.id || '';
    }

    // Build day x period matrix (days 1..6, periods 1..8)
    const matrix: Record<number, Record<number, TimetableSlotEntry[]>> = {};
    for (let day = 1; day <= 6; day++) {
      matrix[day] = {};
      for (let p = 1; p <= 8; p++) {
        matrix[day][p] = [];
      }
    }

    for (const slot of slots) {
      if (matrix[slot.day_of_week] && matrix[slot.day_of_week][slot.period_number]) {
        matrix[slot.day_of_week][slot.period_number].push(slot);
      }
    }

    return {
      class_id: classId,
      class_name,
      section_id: sectionId,
      section_name,
      academic_year_id: academicYearId,
      slots,
      matrix,
    };
  }

  /**
   * 3. Save / Update Master Timetable Grid (Atomic transaction, supports split/combined periods)
   */
  static async saveTimetableGrid(
    schoolId: string,
    data: {
      class_id: string;
      section_id: string;
      academic_year_id?: string;
      slots: Array<{
        day_of_week: number;
        period_number: number;
        start_time: string;
        end_time: string;
        subject_id: string;
        teacher_id: string;
        room_number?: string | null;
      }>;
    }
  ): Promise<TimetableGridResponse> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Resolve academic year
      let academicYearId = data.academic_year_id;
      if (!academicYearId) {
        const ayRes = await client.query(
          `SELECT id FROM academic_years WHERE school_id = $1 AND is_current = true LIMIT 1;`,
          [schoolId]
        );
        academicYearId = ayRes.rows[0]?.id;
        if (!academicYearId) {
          throw new Error('No active academic year found for this school');
        }
      }

      // Delete existing slots for this class, section, and academic year
      await client.query(
        `DELETE FROM timetable_slots 
         WHERE school_id = $1 AND class_id = $2 AND section_id = $3 AND academic_year_id = $4;`,
        [schoolId, data.class_id, data.section_id, academicYearId]
      );

      // Insert new slots in a single batch query (Eliminates N+1 loop)
      if (data.slots && data.slots.length > 0) {
        const days = data.slots.map((s) => s.day_of_week);
        const periods = data.slots.map((s) => s.period_number);
        const startTimes = data.slots.map((s) => s.start_time);
        const endTimes = data.slots.map((s) => s.end_time);
        const subjectIds = data.slots.map((s) => s.subject_id);
        const teacherIds = data.slots.map((s) => s.teacher_id);
        const roomNumbers = data.slots.map((s) => s.room_number || null);

        await client.query(
          `INSERT INTO timetable_slots (
            school_id, academic_year_id, class_id, section_id,
            day_of_week, period_number, start_time, end_time,
            subject_id, teacher_id, room_number
          )
          SELECT 
            $1, $2, $3, $4,
            s.day_of_week, s.period_number, s.start_time::time, s.end_time::time,
            s.subject_id, s.teacher_id, s.room_number
          FROM UNNEST(
            $5::int[], $6::int[], $7::text[], $8::text[], 
            $9::uuid[], $10::uuid[], $11::text[]
          ) AS s(day_of_week, period_number, start_time, end_time, subject_id, teacher_id, room_number);`,
          [
            schoolId,
            academicYearId,
            data.class_id,
            data.section_id,
            days,
            periods,
            startTimes,
            endTimes,
            subjectIds,
            teacherIds,
            roomNumbers,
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

    return this.getTimetableGrid(schoolId, data.class_id, data.section_id);
  }

  /**
   * 4. Get active teachers for allocations and substitutions
   */
  static async getTeachers(schoolId: string): Promise<any[]> {
    const query = `
      SELECT DISTINCT
        sp.id,
        CONCAT(sp.first_name, ' ', sp.last_name) AS name,
        sp.employee_code,
        sp.qualification,
        u.email
      FROM staff_profiles sp
      JOIN users u ON sp.user_id = u.id
      JOIN user_roles ur ON ur.user_id = u.id
      JOIN roles r ON ur.role_id = r.id
      WHERE u.school_id = $1 
        AND r.name IN ('TEACHER', 'COORDINATOR') 
        AND sp.is_active = TRUE
      ORDER BY name ASC;
    `;
    const { rows } = await pool.query(query, [schoolId]);
    return rows;
  }

  /**
   * 4b. Get individual teacher timetable
   */
  static async getTeacherTimetable(schoolId: string, teacherId: string): Promise<any[]> {
    const query = `
      SELECT 
        ts.id,
        ts.day_of_week,
        ts.period_number,
        ts.start_time,
        ts.end_time,
        ts.class_id,
        c.name AS class_name,
        ts.section_id,
        s.name AS section_name,
        ts.subject_id,
        sub.name AS subject_name,
        sub.code AS subject_code,
        ts.room_number,
        CONCAT(sp.first_name, ' ', sp.last_name) AS teacher_name
      FROM timetable_slots ts
      JOIN classes c ON ts.class_id = c.id
      JOIN sections s ON ts.section_id = s.id
      JOIN subjects sub ON ts.subject_id = sub.id
      JOIN staff_profiles sp ON ts.teacher_id = sp.id
      WHERE ts.school_id = $1 AND ts.teacher_id = $2
      ORDER BY ts.day_of_week ASC, ts.period_number ASC;
    `;
    const { rows } = await pool.query(query, [schoolId, teacherId]);
    return rows;
  }

  /**
   * 5. Get all substitutions for a given date or all upcoming
   */
  static async getSubstitutions(schoolId: string, targetDate?: string): Promise<any[]> {
    const query = `
      SELECT 
        sub.id,
        sub.timetable_slot_id,
        sub.substitution_date::text AS substitution_date,
        sub.original_teacher_id,
        sub.substitute_teacher_id,
        sub.remarks,
        sub.status,
        ts.day_of_week,
        ts.period_number,
        ts.start_time,
        ts.end_time,
        c.name AS class_name,
        sec.name AS section_name,
        subj.name AS subject_name,
        CONCAT(orig.first_name, ' ', orig.last_name) AS original_teacher_name,
        CONCAT(subs.first_name, ' ', subs.last_name) AS substitute_teacher_name
      FROM teacher_substitutions sub
      JOIN timetable_slots ts ON sub.timetable_slot_id = ts.id
      JOIN classes c ON ts.class_id = c.id
      JOIN sections sec ON ts.section_id = sec.id
      JOIN subjects subj ON ts.subject_id = subj.id
      JOIN staff_profiles orig ON sub.original_teacher_id = orig.id
      JOIN staff_profiles subs ON sub.substitute_teacher_id = subs.id
      WHERE sub.school_id = $1 
        AND ($2::date IS NULL OR sub.substitution_date = $2::date)
      ORDER BY sub.substitution_date DESC, ts.period_number ASC;
    `;
    const { rows } = await pool.query(query, [schoolId, targetDate || null]);
    return rows;
  }

  /**
   * 6. Assign / Update Teacher Substitution
   */
  static async assignSubstitution(
    schoolId: string,
    data: {
      timetable_slot_id: string;
      substitution_date: string;
      original_teacher_id: string;
      substitute_teacher_id: string;
      remarks?: string;
    }
  ): Promise<any> {
    const query = `
      INSERT INTO teacher_substitutions (
        school_id, timetable_slot_id, substitution_date,
        original_teacher_id, substitute_teacher_id, remarks, status
      ) VALUES ($1, $2, $3, $4, $5, $6, 'ASSIGNED')
      ON CONFLICT (timetable_slot_id, substitution_date)
      DO UPDATE SET
        substitute_teacher_id = EXCLUDED.substitute_teacher_id,
        remarks = EXCLUDED.remarks,
        status = 'ASSIGNED',
        updated_at = CURRENT_TIMESTAMP
      RETURNING *;
    `;
    const { rows } = await pool.query(query, [
      schoolId,
      data.timetable_slot_id,
      data.substitution_date,
      data.original_teacher_id,
      data.substitute_teacher_id,
      data.remarks || 'Admin assigned substitution period',
    ]);
    return rows[0];
  }

  /**
   * 7. Delete Substitution
   */
  static async deleteSubstitution(schoolId: string, id: string): Promise<boolean> {
    const query = `
      DELETE FROM teacher_substitutions
      WHERE id = $1 AND school_id = $2
      RETURNING id;
    `;
    const { rows } = await pool.query(query, [id, schoolId]);
    return rows.length > 0;
  }

  /**
   * 8. Comprehensive Students Directory with real-time attendance and fee metrics
   */
  static async getStudentsList(
    schoolId: string,
    filters: { classId?: string; sectionId?: string; classIds?: string[]; sectionIds?: string[]; search?: string; sessionId?: string; isActive?: boolean | null }
  ): Promise<any[]> {
    // Session-wise: once the school has sessions, the list is the students of one session
    // (the chosen one, else the current session), with that session's class and section.
    const hasSessions = (await pool.query('SELECT 1 FROM academic_years WHERE school_id = $1 LIMIT 1', [schoolId])).rows.length > 0;
    if (hasSessions) return this.getSessionStudents(schoolId, filters);

    const isActiveFilter = filters.isActive === undefined ? true : filters.isActive;

    const classIds = filters.classIds && filters.classIds.length > 0
      ? filters.classIds
      : filters.classId ? [filters.classId] : null;

    const sectionIds = filters.sectionIds && filters.sectionIds.length > 0
      ? filters.sectionIds
      : filters.sectionId ? [filters.sectionId] : null;

    const query = `
      SELECT 
        sp.id,
        sp.user_id,
        sp.admission_number,
        sp.roll_number,
        CONCAT(sp.first_name, ' ', sp.last_name) AS full_name,
        sp.first_name,
        sp.last_name,
        sp.gender,
        sp.date_of_birth::text AS date_of_birth,
        sp.admission_date::text AS admission_date,
        sp.father_name,
        sp.mother_name,
        COALESCE(sp.guardian_name, sp.extra_data->>'guard_name') AS guardian_name,
        sp.emergency_phone,
        sp.blood_group,
        sp.medical_notes,
        sp.address,
        sp.caste,
        sp.religion,
        sp.nationality,
        sp.extra_data->>'transport' AS transport,
        sp.photo_url,
        sp.photo_url AS avatar_url,
        COALESCE(sp.photo_self_edit_used, FALSE) AS photo_self_edit_used,
        COALESCE(sp.can_reupload_photo, FALSE) AS can_reupload_photo,
        sp.photo_updated_at,
        u.identifier,
        u.email,
        u.phone,
        u.is_active,
        (SELECT d.doc_no FROM issued_documents d WHERE d.student_id = sp.id AND d.doc_type = 'TC' AND d.status = 'ISSUED' LIMIT 1) AS tc_no,
        c.id AS class_id,
        c.name AS class_name,
        s.id AS section_id,
        s.name AS section_name,
        NULL::json AS transport_info,
        COALESCE(att.attendance_percentage, 100.0) AS attendance_percentage,
        COALESCE(fee.total_dues, 0.0) AS total_fee_dues,
        COALESCE(fee.total_paid, 0.0) AS total_fee_paid
      FROM student_profiles sp
      JOIN users u ON sp.user_id = u.id
      LEFT JOIN classes c ON sp.current_class_id = c.id
      LEFT JOIN sections s ON sp.current_section_id = s.id
      LEFT JOIN (
        SELECT 
          student_id,
          ROUND(
            (COUNT(CASE WHEN status IN ('PRESENT', 'LATE') THEN 1 END)::numeric / 
             NULLIF(COUNT(*), 0)::numeric) * 100, 1
          ) AS attendance_percentage
        FROM student_attendance_records
        GROUP BY student_id
      ) att ON att.student_id = sp.id
      LEFT JOIN (
        SELECT 
          student_id,
          SUM(amount) AS total_dues,
          SUM(amount_paid) AS total_paid
        FROM v_fee_due_lines
        GROUP BY student_id
      ) fee ON fee.student_id = sp.id
      WHERE u.school_id = $1
        AND (
          $5::boolean IS NULL
          OR ($5::boolean = TRUE AND sp.is_active = TRUE AND u.is_active = TRUE)
          OR ($5::boolean = FALSE AND (sp.is_active = FALSE OR u.is_active = FALSE))
        )
        AND LOWER(COALESCE(sp.extra_data->>'tc_issue', 'No')) <> 'yes'
        AND NOT EXISTS (
          SELECT 1 FROM issued_documents d
          WHERE d.student_id = sp.id AND d.doc_type = 'TC' AND d.status = 'ISSUED'
        )
        AND ($2::uuid[] IS NULL OR sp.current_class_id = ANY($2::uuid[]))
        AND ($3::uuid[] IS NULL OR sp.current_section_id = ANY($3::uuid[]))
        AND (
          $4::text IS NULL OR 
          sp.first_name ILIKE '%' || $4 || '%' OR 
          sp.last_name ILIKE '%' || $4 || '%' OR 
          sp.admission_number ILIKE '%' || $4 || '%' OR
          u.identifier ILIKE '%' || $4 || '%'
        )
      ORDER BY c.sort_order NULLS LAST, NULLIF(regexp_replace(c.name, '\\D', '', 'g'), '')::int NULLS FIRST, c.name ASC, s.name ASC, sp.roll_number ASC, sp.first_name ASC;
    `;
    const { rows } = await pool.query(query, [
      schoolId,
      classIds,
      sectionIds,
      filters.search ? filters.search.trim() : null,
      isActiveFilter,
    ]);
    return rows;
  }

  /** Students of one session (fee_enrollments), with that session's class, section, attendance and fees. */
  private static async getSessionStudents(
    schoolId: string,
    filters: { classId?: string; sectionId?: string; classIds?: string[]; sectionIds?: string[]; search?: string; sessionId?: string; isActive?: boolean | null }
  ): Promise<any[]> {
    const isActiveFilter = filters.isActive === undefined ? true : filters.isActive;
    const classIds = filters.classIds?.length ? filters.classIds : filters.classId ? [filters.classId] : null;
    const sectionIds = filters.sectionIds?.length ? filters.sectionIds : filters.sectionId ? [filters.sectionId] : null;
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const sessionId = filters.sessionId && uuidRe.test(filters.sessionId) ? filters.sessionId : null;
    if (filters.sessionId && !sessionId) return [];
    const query = `
      WITH sess AS (
        SELECT id, label, is_current FROM academic_years
         WHERE school_id = $1
           AND (($5::uuid IS NULL AND is_current AND is_active) OR id = $5::uuid)
      )
      SELECT
        sp.id,
        sp.user_id,
        sp.admission_number,
        sp.roll_number,
        CONCAT(sp.first_name, ' ', sp.last_name) AS full_name,
        sp.first_name,
        sp.last_name,
        sp.gender,
        sp.date_of_birth::text AS date_of_birth,
        sp.admission_date::text AS admission_date,
        sp.father_name,
        sp.mother_name,
        COALESCE(sp.guardian_name, sp.extra_data->>'guard_name') AS guardian_name,
        sp.emergency_phone,
        sp.blood_group,
        sp.medical_notes,
        sp.address,
        sp.caste,
        sp.religion,
        sp.nationality,
        sp.extra_data->>'transport' AS transport,
        sp.photo_url,
        sp.photo_url AS avatar_url,
        COALESCE(sp.photo_self_edit_used, FALSE) AS photo_self_edit_used,
        COALESCE(sp.can_reupload_photo, FALSE) AS can_reupload_photo,
        sp.photo_updated_at,
        u.identifier,
        u.email,
        u.phone,
        u.is_active,
        (SELECT d.doc_no FROM issued_documents d WHERE d.student_id = sp.id AND d.doc_type = 'TC' AND d.status = 'ISSUED' LIMIT 1) AS tc_no,
        c.id AS class_id,
        c.name AS class_name,
        s.id AS section_id,
        s.name AS section_name,
        sess.id AS session_id,
        sess.label AS session_label,
        sess.is_current AS is_current_session,
        e.id AS enrollment_id,
        e.exit_status,
        e.exit_date::text AS exit_date,
        e.is_new_admission,
        ${currentTransportSql('e.id')} AS transport_info,
        COALESCE(att.attendance_percentage, 100.0) AS attendance_percentage,
        COALESCE(fee.total_dues, 0.0) AS total_fee_dues,
        COALESCE(fee.total_paid, 0.0) AS total_fee_paid
      FROM sess
      JOIN fee_enrollments e ON e.session_id = sess.id AND e.school_id = $1
      JOIN student_profiles sp ON sp.id = e.student_id
      JOIN users u ON sp.user_id = u.id
      LEFT JOIN classes c ON e.class_id = c.id
      LEFT JOIN sections s ON e.section_id = s.id
      LEFT JOIN (
        SELECT a.student_id,
               ROUND((COUNT(CASE WHEN a.status IN ('PRESENT', 'LATE') THEN 1 END)::numeric / NULLIF(COUNT(*), 0)::numeric) * 100, 1) AS attendance_percentage
          FROM student_attendance_records a JOIN sess ON a.session_id = sess.id
         WHERE a.school_id = $1
         GROUP BY a.student_id
      ) att ON att.student_id = sp.id
      LEFT JOIN (
        SELECT v.enrollment_id, SUM(v.net_amount) AS total_dues, SUM(v.paid) AS total_paid
          FROM v_due_status v JOIN sess ON v.session_id = sess.id
         WHERE v.school_id = $1
         GROUP BY v.enrollment_id
      ) fee ON fee.enrollment_id = e.id
      WHERE u.school_id = $1
        AND (
          $6::boolean IS NULL
          OR ($6::boolean = TRUE AND sp.is_active = TRUE AND u.is_active = TRUE)
          OR ($6::boolean = FALSE AND (sp.is_active = FALSE OR u.is_active = FALSE))
        )
        AND e.exit_status IS NULL
        AND e.exit_date IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM issued_documents d
          WHERE d.student_id = sp.id AND d.doc_type = 'TC' AND d.status = 'ISSUED'
        )
        AND ($2::uuid[] IS NULL OR e.class_id = ANY($2::uuid[]))
        AND ($3::uuid[] IS NULL OR e.section_id = ANY($3::uuid[]))
        AND (
          $4::text IS NULL OR
          sp.first_name ILIKE '%' || $4 || '%' OR
          sp.last_name ILIKE '%' || $4 || '%' OR
          sp.admission_number ILIKE '%' || $4 || '%' OR
          u.identifier ILIKE '%' || $4 || '%'
        )
      ORDER BY c.sort_order NULLS LAST, NULLIF(regexp_replace(c.name, '\\D', '', 'g'), '')::int NULLS FIRST, c.name ASC, s.name ASC, sp.roll_number ASC, sp.first_name ASC;
    `;
    const { rows } = await pool.query(query, [schoolId, classIds, sectionIds, filters.search ? filters.search.trim() : null, sessionId, isActiveFilter]);
    return rows;
  }

  private static async ensureStudentPhotoColumns() {
    const stmts = [
      'ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS document_url TEXT NULL;',
      'ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS photo_url TEXT NULL;',
      'ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS guardian_name VARCHAR(150) NULL;',
      'ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS photo_self_edit_used BOOLEAN NOT NULL DEFAULT FALSE;',
      'ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS can_reupload_photo BOOLEAN NOT NULL DEFAULT FALSE;',
      'ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS photo_updated_at TIMESTAMPTZ NULL;',
    ];
    for (const stmt of stmts) {
      await pool.query(stmt).catch(() => {});
    }
  }

  /**
   * 9. 360-degree Student Details
   */
  static async getStudentDetails(schoolId: string, studentId: string): Promise<any> {
    const query = `
      SELECT 
        sp.*,
        sp.photo_url AS avatar_url,
        COALESCE(sp.guardian_name, sp.extra_data->>'guard_name') AS guardian_name,
        COALESCE(sp.photo_self_edit_used, FALSE) AS photo_self_edit_used,
        COALESCE(sp.can_reupload_photo, FALSE) AS can_reupload_photo,
        (NOT COALESCE(sp.photo_self_edit_used, FALSE) OR COALESCE(sp.can_reupload_photo, FALSE)) AS can_upload_photo,
        u.identifier, u.email, u.phone, u.is_active,
        c.name AS class_name, s.name AS section_name
      FROM student_profiles sp
      JOIN users u ON sp.user_id = u.id
      LEFT JOIN classes c ON sp.current_class_id = c.id
      LEFT JOIN sections s ON sp.current_section_id = s.id
      WHERE sp.id = $1 AND u.school_id = $2;
    `;
    const stripSensitive = (row: any) => {
      if (!row) return null;
      const { login_password: _ignoredLoginPassword, password: _ignoredPassword, ...safe } = row;
      return safe;
    };
    try {
      const { rows } = await pool.query(query, [studentId, schoolId]);
      return stripSensitive(rows[0]);
    } catch (err: any) {
      if (
        err.message &&
        (err.message.includes('photo_self_edit_used') ||
          err.message.includes('can_reupload_photo') ||
          err.message.includes('guardian_name') ||
          err.message.includes('photo_url'))
      ) {
        await this.ensureStudentPhotoColumns();
        const { rows } = await pool.query(query, [studentId, schoolId]);
        return stripSensitive(rows[0]);
      }
      throw err;
    }
  }

  /**
   * 9b. Update Student Details (Full Admin Control)
   */
  static async updateStudent(
    schoolId: string,
    studentId: string,
    updates: {
      first_name?: string;
      last_name?: string;
      admission_number?: string;
      roll_number?: string | null;
      emergency_phone?: string | null;
      blood_group?: string | null;
      medical_notes?: string | null;
      document_url?: string | null;
      father_name?: string | null;
      mother_name?: string | null;
      guardian_name?: string | null;
      gender?: string | null;
      date_of_birth?: string | null;
      admission_date?: string | null;
      current_class_id?: string | null;
      current_section_id?: string | null;
      address?: string | null;
      caste?: string | null;
      religion?: string | null;
      nationality?: string | null;
      student_aadhar?: string | null;
      aadhar_father?: string | null;
      aadhar_mother?: string | null;
      father_pan?: string | null;
      pan_mother?: string | null;
      photo_url?: string | null;
      can_reupload_photo?: boolean;
      photo_self_edit_used?: boolean;
      extra_data?: Record<string, any>;
      phone?: string | null;
      email?: string | null;
      is_active?: boolean;
    }
  ): Promise<any> {
    const checkQuery = `
      SELECT sp.id, sp.user_id, sp.admission_number
      FROM student_profiles sp
      JOIN users u ON sp.user_id = u.id
      WHERE sp.id = $1 AND u.school_id = $2;
    `;
    const checkRes = await pool.query(checkQuery, [studentId, schoolId]);
    if (checkRes.rows.length === 0) {
      return null;
    }
    const userId = checkRes.rows[0].user_id;

    // Validate unique admission_number if changing
    if (updates.admission_number !== undefined && updates.admission_number !== null) {
      const trimmedAdm = updates.admission_number.trim();
      if (!trimmedAdm) {
        const err: any = new Error('Admission number cannot be empty');
        err.statusCode = 400;
        throw err;
      }
      if (trimmedAdm.toLowerCase() !== String(checkRes.rows[0].admission_number || '').toLowerCase()) {
        const dupAdm = await pool.query(
          'SELECT id FROM student_profiles WHERE school_id = $1 AND LOWER(TRIM(admission_number)) = LOWER(TRIM($2)) AND id != $3',
          [schoolId, trimmedAdm, studentId]
        );
        if (dupAdm.rows.length > 0) {
          const err: any = new Error(`Admission number '${trimmedAdm}' is already assigned to another student`);
          err.statusCode = 400;
          throw err;
        }
      }
    }

    // Validate unique phone / email on users if provided
    if (updates.phone) {
      const cleanPhone = updates.phone.trim();
      const dupPhone = await pool.query('SELECT id FROM users WHERE phone = $1 AND id != $2', [cleanPhone, userId]);
      if (dupPhone.rows.length > 0) {
        const err: any = new Error(`Phone '${cleanPhone}' is already associated with another user account`);
        err.statusCode = 400;
        throw err;
      }
    }
    if (updates.email) {
      const cleanEmail = updates.email.trim().toLowerCase();
      const dupEmail = await pool.query(
        'SELECT id FROM users WHERE LOWER(TRIM(email)) = LOWER($1) AND id != $2',
        [cleanEmail, userId]
      );
      if (dupEmail.rows.length > 0) {
        const err: any = new Error(`Email '${cleanEmail}' is already associated with another user account`);
        err.statusCode = 400;
        throw err;
      }
    }

    const profileFields: string[] = [];
    const profileVals: any[] = [];
    let pIdx = 1;

    const pushField = (col: string, val: any) => {
      profileFields.push(`${col} = $${pIdx++}`);
      profileVals.push(val);
    };

    if (updates.first_name !== undefined) pushField('first_name', updates.first_name);
    if (updates.last_name !== undefined) pushField('last_name', updates.last_name);
    if (updates.admission_number !== undefined && updates.admission_number !== null) {
      pushField('admission_number', updates.admission_number.trim());
    }
    if (updates.roll_number !== undefined) pushField('roll_number', updates.roll_number);
    if (updates.emergency_phone !== undefined) pushField('emergency_phone', updates.emergency_phone);
    if (updates.blood_group !== undefined) pushField('blood_group', updates.blood_group);
    if (updates.medical_notes !== undefined) pushField('medical_notes', updates.medical_notes);
    if (updates.document_url !== undefined) pushField('document_url', updates.document_url);
    if (updates.father_name !== undefined) pushField('father_name', updates.father_name);
    if (updates.mother_name !== undefined) pushField('mother_name', updates.mother_name);
    if (updates.guardian_name !== undefined) pushField('guardian_name', updates.guardian_name);
    if (updates.gender !== undefined) pushField('gender', updates.gender);
    if (updates.date_of_birth !== undefined) pushField('date_of_birth', updates.date_of_birth);
    if (updates.admission_date !== undefined) pushField('admission_date', updates.admission_date);
    if (updates.current_class_id !== undefined) pushField('current_class_id', updates.current_class_id);
    if (updates.current_section_id !== undefined) pushField('current_section_id', updates.current_section_id);
    if (updates.address !== undefined) pushField('address', updates.address);
    if (updates.caste !== undefined) pushField('caste', updates.caste);
    if (updates.religion !== undefined) pushField('religion', updates.religion);
    if (updates.nationality !== undefined) pushField('nationality', updates.nationality);
    if (updates.student_aadhar !== undefined) pushField('student_aadhar', updates.student_aadhar);
    if (updates.aadhar_father !== undefined) pushField('aadhar_father', updates.aadhar_father);
    if (updates.aadhar_mother !== undefined) pushField('aadhar_mother', updates.aadhar_mother);
    if (updates.father_pan !== undefined) pushField('father_pan', updates.father_pan);
    if (updates.pan_mother !== undefined) pushField('pan_mother', updates.pan_mother);
    if (updates.photo_url !== undefined) {
      pushField('photo_url', updates.photo_url);
      if (updates.photo_url) {
        profileFields.push('photo_updated_at = CURRENT_TIMESTAMP');
      }
    }
    if (updates.can_reupload_photo !== undefined) {
      pushField('can_reupload_photo', Boolean(updates.can_reupload_photo));
    }
    if (updates.photo_self_edit_used !== undefined) {
      pushField('photo_self_edit_used', Boolean(updates.photo_self_edit_used));
    }
    if (updates.is_active !== undefined) {
      pushField('is_active', Boolean(updates.is_active));
    }
    if (updates.extra_data !== undefined && typeof updates.extra_data === 'object') {
      profileFields.push(`extra_data = COALESCE(extra_data, '{}'::jsonb) || $${pIdx++}::jsonb`);
      profileVals.push(JSON.stringify(updates.extra_data));
    }

    if (profileFields.length > 0) {
      profileVals.push(studentId);
      const updateSql = `UPDATE student_profiles SET ${profileFields.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = $${pIdx}`;
      try {
        await pool.query(updateSql, profileVals);
      } catch (err: any) {
        if (
          err.message &&
          (err.message.includes('photo_self_edit_used') ||
            err.message.includes('can_reupload_photo') ||
            err.message.includes('guardian_name') ||
            err.message.includes('photo_updated_at') ||
            err.message.includes('document_url') ||
            err.message.includes('photo_url'))
        ) {
          await this.ensureStudentPhotoColumns();
          await pool.query(updateSql, profileVals);
        } else {
          throw err;
        }
      }
    }

    // Class or section changed: the current-session record follows (dues re-synced)
    if (updates.current_class_id !== undefined || updates.current_section_id !== undefined) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        await moveCurrentEnrollment(c, schoolId, studentId);
        await c.query('COMMIT');
      } catch (err) {
        await c.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        c.release();
      }
    }

    const userFields: string[] = [];
    const userVals: any[] = [];
    let uIdx = 1;
    if (updates.phone !== undefined) {
      userFields.push(`phone = $${uIdx++}`);
      userVals.push(updates.phone ? updates.phone.trim() : null);
    }
    if (updates.email !== undefined) {
      userFields.push(`email = $${uIdx++}`);
      userVals.push(updates.email ? updates.email.trim().toLowerCase() : null);
    }
    if (updates.admission_number !== undefined && updates.admission_number !== null) {
      const schoolCodeRes = await pool.query('SELECT code FROM schools WHERE id = $1 LIMIT 1', [schoolId]);
      const nextIdentifier = buildSamagraIdentifier(
        updates.admission_number.trim(),
        schoolCodeRes.rows[0]?.code || 'school',
        'student'
      );
      userFields.push(`identifier = $${uIdx++}`);
      userVals.push(nextIdentifier);
    }
    if (updates.is_active !== undefined) {
      userFields.push(`is_active = $${uIdx++}`);
      userVals.push(Boolean(updates.is_active));
      if (!Boolean(updates.is_active)) {
        userFields.push('token_version = COALESCE(token_version, 1) + 1');
      }
    }
    if (userFields.length > 0) {
      userVals.push(userId);
      await pool.query(
        `UPDATE users SET ${userFields.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = $${uIdx}`,
        userVals
      );
      if (updates.is_active !== undefined) {
        invalidateUserStatusCache(userId);
      }
    }

    return await this.getStudentDetails(schoolId, studentId);
  }

  static async updateStudentStatus(
    schoolId: string,
    studentId: string,
    isActive: boolean
  ): Promise<{ id: string; user_id: string; is_active: boolean } | null> {
    const client = await pool.connect();
    let userId: string | null = null;
    try {
      await client.query('BEGIN');
      const checkRes = await client.query(
        `SELECT sp.id, sp.user_id
           FROM student_profiles sp
           JOIN users u ON u.id = sp.user_id
          WHERE sp.id = $1 AND u.school_id = $2
          LIMIT 1`,
        [studentId, schoolId]
      );
      if (checkRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return null;
      }
      userId = checkRes.rows[0].user_id;

      await client.query(
        `UPDATE student_profiles
            SET is_active = $1, updated_at = CURRENT_TIMESTAMP
          WHERE id = $2`,
        [isActive, studentId]
      );
      await client.query(
        `UPDATE users
            SET is_active = $1,
                token_version = CASE WHEN $1 IS FALSE THEN COALESCE(token_version, 1) + 1 ELSE token_version END,
                updated_at = CURRENT_TIMESTAMP
          WHERE id = $2 AND school_id = $3`,
        [isActive, userId, schoolId]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    if (userId) invalidateUserStatusCache(userId);
    return { id: studentId, user_id: userId!, is_active: isActive };
  }

  /**
   * 9c. Reset Student Password (Admin Reset Desk)
   */
  static async resetStudentPassword(schoolId: string, studentId: string, customPassword?: string): Promise<any> {
    const checkQuery = `
      SELECT sp.id, sp.user_id, u.identifier, sp.first_name, sp.last_name
      FROM student_profiles sp
      JOIN users u ON sp.user_id = u.id
      WHERE sp.id = $1 AND u.school_id = $2;
    `;
    const checkRes = await pool.query(checkQuery, [studentId, schoolId]);
    if (checkRes.rows.length === 0) {
      throw new Error('STUDENT_NOT_FOUND');
    }
    const student = checkRes.rows[0];
    const passwordToSet = (customPassword && customPassword.trim()) ? customPassword.trim() : 'Student@123';
    const hash = await bcrypt.hash(passwordToSet, BCRYPT_SALT_ROUNDS);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'UPDATE users SET password_hash = $1, token_version = COALESCE(token_version, 1) + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
        [hash, student.user_id]
      );
      await client.query('COMMIT');
      invalidateUserStatusCache(student.user_id);
      return {
        success: true,
        message: 'Student password reset successfully',
        studentId: student.id,
        identifier: student.identifier,
        // Returned ONCE from this reset action; never persisted in plaintext or returned by list APIs.
        newPassword: passwordToSet,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * 9d. Update Student Login ID / Identifier (scoped by school_id)
   */
  static async updateStudentUsername(schoolId: string, studentId: string, username: string): Promise<any> {
    const checkQuery = `
      SELECT sp.id, sp.user_id, u.identifier
      FROM student_profiles sp
      JOIN users u ON sp.user_id = u.id
      WHERE sp.id = $1 AND u.school_id = $2;
    `;
    const checkRes = await pool.query(checkQuery, [studentId, schoolId]);
    if (checkRes.rows.length === 0) {
      const err: any = new Error('Student not found');
      err.statusCode = 404;
      throw err;
    }
    const student = checkRes.rows[0];
    const dupRes = await pool.query(
      'SELECT id FROM users WHERE LOWER(TRIM(identifier)) = LOWER(TRIM($1)) AND id != $2 LIMIT 1',
      [username, student.user_id]
    );
    if (dupRes.rows.length > 0) {
      const err: any = new Error('This Login ID is already in use by another account');
      err.statusCode = 409;
      throw err;
    }
    await pool.query(
      'UPDATE users SET identifier = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND school_id = $3',
      [username, student.user_id, schoolId]
    );
    return { id: student.id, identifier: username, username };
  }

  /**
   * 10. Staff Management: Get All Staff
   */
  static async getAllStaff(schoolId: string, search?: string, isActive?: boolean): Promise<any[]> {
    const query = `
      SELECT 
        sp.id,
        sp.user_id,
        sp.employee_code,
        sp.first_name,
        sp.last_name,
        CONCAT(sp.first_name, ' ', sp.last_name) AS staff_name,
        sp.gender,
        sp.phone,
        sp.emergency_phone,
        sp.qualification,
        sp.blood_group,
        sp.department,
        sp.designation,
        sp.photo_url,
        sp.photo_url AS avatar_url,
        TO_CHAR(sp.joining_date, 'YYYY-MM-DD') AS joining_date,
        TO_CHAR(sp.date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
        sp.is_active,
        u.email,
        u.identifier,
        u.identifier AS username,
        COALESCE(r.name, 'TEACHER') AS role,
        w.name AS wing_name,
        sa.assignment_type
      FROM staff_profiles sp
      JOIN users u ON sp.user_id = u.id
      LEFT JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN roles r ON ur.role_id = r.id
      LEFT JOIN staff_assignments sa ON sp.id = sa.staff_id
      LEFT JOIN wings w ON sa.wing_id = w.id
      WHERE u.school_id = $1
        AND ($2::text IS NULL OR (
          CONCAT(sp.first_name, ' ', sp.last_name) ILIKE '%' || $2 || '%' OR
          sp.employee_code ILIKE '%' || $2 || '%' OR
          u.email ILIKE '%' || $2 || '%' OR
          u.identifier ILIKE '%' || $2 || '%'
        ))
        AND ($3::boolean IS NULL OR sp.is_active = $3)
      ORDER BY sp.first_name ASC, sp.last_name ASC;
    `;
    const { rows } = await pool.query(query, [
      schoolId,
      search ? search.trim() : null,
      isActive !== undefined ? isActive : null,
    ]);
    return rows;
  }

  /**
   * 10b. Student Management: Create Single Student (New Admission Form)
   */
  /**
   * `opts.keepBlank`: leave a blank gender or section empty instead of the
   * default 'MALE' / 'A' (used by the admission Excel import).
   */
  static async createStudent(schoolId: string, data: any, opts: { keepBlank?: boolean } = {}): Promise<any> {
    await this.ensureStudentPhotoColumns();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const admissionNumber = (
        data.admission_number ||
        data.admission_no ||
        data.adm_no ||
        data.adm_no_sch ||
        data.reg_no ||
        data.username ||
        data.identifier ||
        ''
      ).toString().trim();
      if (!admissionNumber) {
        const err: any = new Error('Admission number is required.');
        err.statusCode = 400;
        throw err;
      }

      const schoolCodeRes = await client.query('SELECT code FROM schools WHERE id = $1 LIMIT 1', [schoolId]);
      if (schoolCodeRes.rows.length === 0) {
        const err: any = new Error('School not found.');
        err.statusCode = 404;
        throw err;
      }
      const rawClientIdent = (data.identifier || data.username || '').toString().trim();
      const studentIdentifier = buildSamagraIdentifier(
        rawClientIdent.includes('@') ? rawClientIdent : admissionNumber,
        schoolCodeRes.rows[0].code || 'school',
        'student'
      );

      // Check collision in users (global identifier) and student_profiles (scoped per school)
      const userCheck = await client.query(
        'SELECT id FROM users WHERE LOWER(TRIM(identifier)) = LOWER(TRIM($1))',
        [studentIdentifier]
      );
      if (userCheck.rows.length > 0) {
        const err: any = new Error(`A student or user with Login ID '${studentIdentifier}' already exists.`);
        err.statusCode = 400;
        throw err;
      }

      const profCheck = await client.query(
        'SELECT id FROM student_profiles WHERE school_id = $1 AND LOWER(TRIM(admission_number)) = LOWER(TRIM($2))',
        [schoolId, admissionNumber]
      );
      if (profCheck.rows.length > 0) {
        const err: any = new Error(`A student profile with Admission Number '${admissionNumber}' already exists.`);
        err.statusCode = 400;
        throw err;
      }

      let firstName = (data.first_name || '').toString().trim();
      let lastName = (data.last_name || '').toString().trim();
      if (!firstName && data.stu_name) {
        const parts = data.stu_name.toString().trim().split(/\s+/);
        firstName = parts[0] || 'Student';
        lastName = parts.slice(1).join(' ');
      } else if (!firstName && data.name) {
        const parts = data.name.toString().trim().split(/\s+/);
        firstName = parts[0] || 'Student';
        lastName = parts.slice(1).join(' ');
      }
      if (!firstName) firstName = 'Student';

      const rollNumber = data.roll_no ? String(data.roll_no).trim() : (data.roll_number ? String(data.roll_number).trim() : null);
      const gender = data.gender ? String(data.gender).trim().toUpperCase() : (opts.keepBlank ? null : 'MALE');
      const dob = parseSafeDate(data.date_of_birth || data.dob);
      const admissionDate = parseSafeDate(data.admission_date || data.do_adm) || new Date().toISOString().split('T')[0];
      const phone = data.mobile ? String(data.mobile).trim() : (data.phone ? String(data.phone).trim() : null);
      const emergencyPhone = data.emergency_phone
        ? String(data.emergency_phone).trim()
        : data.fat_mobile
        ? String(data.fat_mobile).trim()
        : data.mobile2
        ? String(data.mobile2).trim()
        : data.mot_mobile
        ? String(data.mot_mobile).trim()
        : phone;
      const fatherName = data.father_name || data.fat_name || null;
      const motherName = data.mother_name || data.mot_name || null;
      const guardianName = data.guardian_name || data.guard_name || null;
      const bloodGroup = data.blood_group || null;
      const medicalNotes = data.medical_notes || null;
      const rawPhoto = data.photo_url || data.avatar_url || data.photo_stu || null;
      const photoUrl = rawPhoto && String(rawPhoto).trim() !== '' ? String(rawPhoto).trim() : null;
      const password = data.password || 'Student@123';
      const address = data.address || null;
      const caste = data.caste || data.category || null;
      const religion = data.religion || null;
      const nationality = data.nationality || data.father_nationality || 'Indian';
      const studentAadhar = data.student_aadhar || null;
      const aadharFather = data.aadhar_father || null;
      const aadharMother = data.aadhar_mother || null;
      const fatherPan = data.father_pan || null;
      const panMother = data.pan_mother || data.pan_mot || null;

      // Class & Section from the Class & Section master (id or exact name); nothing is created here
      const rawClass = (data.current_class_id || data.class_id || data.class || data.adm_class || data.class_name || '').toString().trim();
      const rawSection = (data.current_section_id || data.section_id || data.sec || data.section || data.section_name || '').toString().trim();
      const match = matchClassSection(await loadMaster(client, schoolId), rawClass, rawSection);
      if (!match.ok) {
        const err: any = new Error(match.error);
        err.statusCode = 400;
        throw err;
      }
      const resolvedClassId: string | null = match.cls.id;
      const resolvedClassName: string | null = match.cls.name;
      const resolvedSectionId: string | null = match.sec?.id ?? null;
      const resolvedSectionName: string | null = match.sec?.name ?? null;

      // Safe phone for users table to avoid unique constraint collision
      let safeUserPhone = phone;
      if (safeUserPhone) {
        const phoneCheck = await client.query('SELECT id FROM users WHERE phone = $1', [safeUserPhone]);
        if (phoneCheck.rows.length > 0) {
          safeUserPhone = null; // Stored in emergency_phone on student_profiles instead
        }
      }

      const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
      const studentEmail =
        data.email || data.stu_email
          ? String(data.email || data.stu_email).trim().toLowerCase()
          : null;

      const userRes = await client.query(
        `INSERT INTO users (school_id, identifier, email, phone, password_hash, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE) RETURNING id`,
        [schoolId, studentIdentifier, studentEmail, safeUserPhone, passwordHash]
      );
      const userId = userRes.rows[0].id;

      // Assign STUDENT role
      const studentRoleRes = await client.query("SELECT id FROM roles WHERE name = 'STUDENT' LIMIT 1");
      if (studentRoleRes.rows.length > 0) {
        await client.query(
          'INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [userId, studentRoleRes.rows[0].id]
        );
      }

      // Preserve ALL 94 legacy ERP fields into extra_data
      const extraData: Record<string, any> = data.extra_data && typeof data.extra_data === 'object' ? { ...data.extra_data } : {};
      for (const [k, v] of Object.entries(data)) {
        if (v !== undefined && v !== null && v !== '' && k !== 'password' && k !== 'extra_data') {
          extraData[k] = v;
        }
      }

      const insertCols = `
          school_id, user_id, admission_number, roll_number, first_name, last_name,
          current_class_id, current_section_id, gender, date_of_birth, admission_date,
          emergency_phone, father_name, mother_name, guardian_name, blood_group, medical_notes,
          photo_url, photo_updated_at, is_active,
          address, caste, religion, nationality, student_aadhar, aadhar_father, aadhar_mother,
          father_pan, pan_mother, extra_data`;
      const insertVals = [
        schoolId,
        userId,
        admissionNumber,
        rollNumber,
        firstName,
        lastName,
        resolvedClassId,
        resolvedSectionId,
        gender,
        dob,
        admissionDate,
        emergencyPhone,
        fatherName,
        motherName,
        guardianName,
        bloodGroup,
        medicalNotes,
        photoUrl,
        photoUrl ? new Date().toISOString() : null,
        address,
        caste,
        religion,
        nationality,
        studentAadhar,
        aadharFather,
        aadharMother,
        fatherPan,
        panMother,
        JSON.stringify(extraData),
      ];
      const insertSql = `INSERT INTO student_profiles (${insertCols}) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
        $12, $13, $14, $15, $16, $17, $18, $19, TRUE,
        $20, $21, $22, $23, $24, $25, $26,
        $27, $28, $29::jsonb
      ) RETURNING id`;
      let profileRes;
      try {
        profileRes = await client.query(insertSql, insertVals);
      } catch (err: any) {
        if (
          err.message &&
          (err.message.includes('guardian_name') ||
            err.message.includes('photo_url') ||
            err.message.includes('photo_updated_at'))
        ) {
          await client.query('ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS guardian_name VARCHAR(150) NULL;').catch(() => {});
          await client.query('ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS photo_url TEXT NULL;').catch(() => {});
          await client.query('ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS photo_updated_at TIMESTAMPTZ NULL;').catch(() => {});
          profileRes = await client.query(insertSql, insertVals);
        } else {
          throw err;
        }
      }
      const profileId = profileRes.rows[0].id;

      // Put the student in the chosen session (default: current) so session-wise lists find them
      const enrolled = await enrollStudents(client, {
        schoolId, studentIds: [profileId], sessionId: data.session_id || data.sessionId || null, newAdmission: !opts.keepBlank,
      });

      await client.query('COMMIT');

      return {
        id: profileId,
        session_id: enrolled.sessionId,
        user_id: userId,
        admission_number: admissionNumber,
        identifier: admissionNumber,
        first_name: firstName,
        last_name: lastName,
        full_name: `${firstName} ${lastName}`.trim(),
        roll_number: rollNumber,
        class_id: resolvedClassId,
        class_name: resolvedClassName,
        section_id: resolvedSectionId,
        section_name: resolvedSectionName,
        phone: phone,
        email: studentEmail,
        emergency_phone: emergencyPhone,
        father_name: fatherName,
        mother_name: motherName,
        guardian_name: guardianName,
        gender: gender,
        date_of_birth: dob,
        dob: dob,
        admission_date: admissionDate,
        blood_group: bloodGroup,
        medical_notes: medicalNotes,
        photo_url: photoUrl,
        avatar_url: photoUrl,
        address: address,
        caste: caste,
        religion: religion,
        nationality: nationality,
        student_aadhar: studentAadhar,
        aadhar_father: aadharFather,
        aadhar_mother: aadharMother,
        father_pan: fatherPan,
        pan_mother: panMother,
        // Returned ONCE on student creation/admission for onboarding slip; never stored in plaintext or returned by list APIs.
        password: password,
        extra_data: extraData,
      };


    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * 11. Staff Management: Create Staff
   */
  static async createStaff(schoolId: string, data: any): Promise<any> {
    const roleName = getAssignableStaffRole(data.role || 'TEACHER');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const empCode = (data.employee_code || '').toString().trim();
      if (!empCode) {
        const err: any = new Error('Employee Code is required.');
        err.statusCode = 400;
        throw err;
      }
      const identifierInput = (data.identifier || data.username || empCode).toString().trim();
      const cleanEmail = (data.email && data.email.trim()) ? data.email.trim().toLowerCase() : null;
      const cleanPhone = (data.phone && data.phone.trim()) ? data.phone.trim() : null;

      const staffSchoolRes = await client.query('SELECT code FROM schools WHERE id = $1 LIMIT 1', [schoolId]);
      if (staffSchoolRes.rows.length === 0) {
        const err: any = new Error('School not found.');
        err.statusCode = 404;
        throw err;
      }
      const staffIdentifier = buildSamagraIdentifier(
        identifierInput,
        staffSchoolRes.rows[0].code || 'school',
        'staff'
      );

      const userCheck = await client.query(
        `SELECT id, identifier, email, phone FROM users 
         WHERE LOWER(TRIM(identifier)) = LOWER(TRIM($1)) 
            OR ($2::text IS NOT NULL AND email IS NOT NULL AND LOWER(TRIM(email)) = LOWER(TRIM($2)))
            OR ($3::text IS NOT NULL AND phone IS NOT NULL AND TRIM(phone) = $3)`,
        [staffIdentifier, cleanEmail, cleanPhone]
      );
      if (userCheck.rows.length > 0) {
        const existing = userCheck.rows[0];
        if (existing.identifier && existing.identifier.toLowerCase() === staffIdentifier.toLowerCase()) {
          const err: any = new Error(`A user with Login ID "${staffIdentifier}" already exists.`);
          err.statusCode = 400;
          throw err;
        }
        if (cleanEmail && existing.email && existing.email.toLowerCase() === cleanEmail) {
          const err: any = new Error(`A user with email "${cleanEmail}" already exists.`);
          err.statusCode = 400;
          throw err;
        }
        if (cleanPhone && existing.phone && existing.phone.trim() === cleanPhone) {
          const err: any = new Error(`A user with phone number "${cleanPhone}" already exists.`);
          err.statusCode = 400;
          throw err;
        }
        const err: any = new Error('A user with this username, email, or phone already exists.');
        err.statusCode = 400;
        throw err;
      }

      const empCheck = await client.query(
        'SELECT id FROM staff_profiles WHERE school_id = $1 AND LOWER(TRIM(employee_code)) = LOWER(TRIM($2))',
        [schoolId, empCode]
      );
      if (empCheck.rows.length > 0) {
        const err: any = new Error(`A staff member with Employee Code "${empCode}" already exists in this school.`);
        err.statusCode = 400;
        throw err;
      }

      const password = (data.password && data.password.trim()) ? data.password.trim() : 'Staff@123';
      const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

      const userRes = await client.query(
        `INSERT INTO users (school_id, identifier, email, phone, password_hash, is_active)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [
          schoolId,
          staffIdentifier,
          cleanEmail,
          cleanPhone,
          passwordHash,
          true,
        ]
      );
      const userId = userRes.rows[0].id;

      const roleRes = await client.query('SELECT id FROM roles WHERE UPPER(name) = $1', [roleName]);
      if (roleRes.rows.length > 0) {
        await client.query(
          'INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [userId, roleRes.rows[0].id]
        );
      }

      const staffRes = await client.query(
        `INSERT INTO staff_profiles (
          school_id, user_id, employee_code, first_name, last_name, gender, date_of_birth,
          qualification, joining_date, emergency_phone, phone, blood_group,
          department, designation, is_active
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
        RETURNING *`,
        [
          schoolId,
          userId,
          empCode,
          data.first_name.trim(),
          data.last_name ? data.last_name.trim() : '',
          data.gender || 'MALE',
          parseSafeDate(data.date_of_birth),
          data.qualification || null,
          parseSafeDate(data.joining_date) || new Date().toISOString().split('T')[0],
          data.emergency_phone || null,
          cleanPhone,
          data.blood_group || null,
          data.department || null,
          data.designation || null,
          true,
        ]
      );

      if (data.wing_id) {
        await client.query(
          `INSERT INTO staff_assignments (staff_id, wing_id, assignment_type)
           VALUES ($1, $2, $3)`,
          [staffRes.rows[0].id, data.wing_id, data.assignment_type || roleName]
        );
      }

      // If assigned as Class Teacher of a Class & Section
      if (data.class_id && data.section_id) {
        if (data.is_class_teacher !== false) {
          await client.query(
            `DELETE FROM staff_assignments 
             WHERE class_id = $1 AND section_id = $2 AND assignment_type = 'CLASS_TEACHER'`,
            [data.class_id, data.section_id]
          );
          await client.query(
            `INSERT INTO staff_assignments (staff_id, class_id, section_id, assignment_type)
             VALUES ($1, $2, $3, 'CLASS_TEACHER')`,
            [staffRes.rows[0].id, data.class_id, data.section_id]
          );
        }

        // If assigned to a Subject for that Class & Section
        if (data.subject_id) {
          const ayRes = await client.query(
            'SELECT id FROM academic_years WHERE school_id = $1 ORDER BY is_current DESC, created_at DESC LIMIT 1',
            [schoolId]
          );
          if (ayRes.rows.length > 0) {
            await client.query(
              `INSERT INTO class_subjects (class_id, subject_id)
               VALUES ($1, $2)
               ON CONFLICT DO NOTHING;`,
              [data.class_id, data.subject_id]
            );
            await client.query(
              `DELETE FROM teacher_subject_allocations 
               WHERE class_id = $1 AND section_id = $2 AND subject_id = $3`,
              [data.class_id, data.section_id, data.subject_id]
            );
            await client.query(
              `INSERT INTO teacher_subject_allocations (staff_id, class_id, section_id, subject_id, academic_year_id)
               VALUES ($1, $2, $3, $4, $5)`,
              [staffRes.rows[0].id, data.class_id, data.section_id, data.subject_id, ayRes.rows[0].id]
            );
          }
        }
      }

      await client.query('COMMIT');
      const { login_password: _ignoredLoginPassword, ...safeStaffRow } = staffRes.rows[0];
      return {
        ...safeStaffRow,
        identifier: staffIdentifier,
        // Returned ONCE on staff creation for admin onboarding handoff; never persisted in plaintext.
        temporaryPassword: password,
        password,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * 12. Staff Management: Update Staff
   */
  static async updateStaff(schoolId: string, staffId: string, data: any): Promise<any> {
    const roleName = data.role ? getAssignableStaffRole(data.role) : undefined;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const checkRes = await client.query(
        `SELECT sp.id, sp.user_id, sp.employee_code, s.code AS school_code
         FROM staff_profiles sp
         JOIN users u ON sp.user_id = u.id
         JOIN schools s ON u.school_id = s.id
         WHERE sp.id = $1 AND u.school_id = $2`,
        [staffId, schoolId]
      );
      if (checkRes.rows.length === 0) {
        const err: any = new Error('Staff member not found.');
        err.statusCode = 404;
        throw err;
      }
      const userId = checkRes.rows[0].user_id;
      const schoolCode: string = checkRes.rows[0].school_code || 'school';

      let nextEmpCode: string | null = null;
      let nextStaffIdentifier: string | null = null;
      if (data.employee_code !== undefined && data.employee_code !== null) {
        const trimmedEmp = String(data.employee_code).trim();
        if (!trimmedEmp) {
          const err: any = new Error('Employee Code cannot be empty.');
          err.statusCode = 400;
          throw err;
        }
        if (trimmedEmp.toLowerCase() !== String(checkRes.rows[0].employee_code || '').toLowerCase()) {
          const dupEmp = await client.query(
            'SELECT id FROM staff_profiles WHERE school_id = $1 AND LOWER(TRIM(employee_code)) = LOWER(TRIM($2)) AND id != $3',
            [schoolId, trimmedEmp, staffId]
          );
          if (dupEmp.rows.length > 0) {
            const err: any = new Error(`Employee Code "${trimmedEmp}" is already assigned to another staff member in this school.`);
            err.statusCode = 400;
            throw err;
          }
          nextStaffIdentifier = buildSamagraIdentifier(trimmedEmp, schoolCode, 'staff');
          const dupIdent = await client.query(
            'SELECT id FROM users WHERE LOWER(TRIM(identifier)) = LOWER(TRIM($1)) AND id != $2',
            [nextStaffIdentifier, userId]
          );
          if (dupIdent.rows.length > 0) {
            const err: any = new Error(`Login ID "${nextStaffIdentifier}" is already in use.`);
            err.statusCode = 400;
            throw err;
          }
        }
        nextEmpCode = trimmedEmp;
      }

      await client.query(
        `UPDATE staff_profiles SET
          first_name = COALESCE($1, first_name),
          last_name = COALESCE($2, last_name),
          employee_code = COALESCE($3, employee_code),
          gender = COALESCE($4, gender),
          date_of_birth = COALESCE($5, date_of_birth),
          qualification = COALESCE($6, qualification),
          joining_date = COALESCE($7, joining_date),
          emergency_phone = COALESCE($8, emergency_phone),
          phone = COALESCE($9, phone),
          blood_group = COALESCE($10, blood_group),
          department = COALESCE($11, department),
          designation = COALESCE($12, designation),
          is_active = COALESCE($13, is_active),
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $14`,
        [
          data.first_name ? data.first_name.trim() : null,
          data.last_name !== undefined ? data.last_name.trim() : null,
          nextEmpCode,
          data.gender ?? null,
          data.date_of_birth ?? null,
          data.qualification ?? null,
          data.joining_date ?? null,
          data.emergency_phone ?? null,
          data.phone ?? null,
          data.blood_group ?? null,
          data.department ?? null,
          data.designation ?? null,
          data.is_active !== undefined ? data.is_active : null,
          staffId,
        ]
      );

      await client.query(
        `UPDATE users SET
          identifier = COALESCE($1, identifier),
          email = COALESCE($2, email),
          phone = COALESCE($3, phone),
          is_active = COALESCE($4, is_active),
          token_version = CASE WHEN $4 IS FALSE THEN COALESCE(token_version, 1) + 1 ELSE token_version END,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $5`,
        [
          nextStaffIdentifier,
          data.email ? data.email.trim().toLowerCase() : null,
          data.phone ?? null,
          data.is_active !== undefined ? data.is_active : null,
          userId,
        ]
      );

      if (data.password && data.password.trim()) {
        const hash = await bcrypt.hash(data.password.trim(), BCRYPT_SALT_ROUNDS);
        await client.query(
          'UPDATE users SET password_hash = $1, token_version = COALESCE(token_version, 1) + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
          [hash, userId]
        );
      }

      if (roleName) {
        const roleRes = await client.query('SELECT id FROM roles WHERE UPPER(name) = $1', [roleName]);
        if (roleRes.rows.length > 0) {
          await client.query('DELETE FROM user_roles WHERE user_id = $1', [userId]);
          await client.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [
            userId,
            roleRes.rows[0].id,
          ]);
        }
      }

      await client.query('COMMIT');
      invalidateUserStatusCache(userId);
      return { success: true, message: 'Staff profile updated successfully' };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * 12b. Reset Staff Password (Admin Reset Desk)
   */
  static async resetStaffPassword(schoolId: string, staffId: string, customPassword?: string): Promise<any> {
    const checkQuery = `
      SELECT sp.id, sp.user_id, u.identifier, sp.first_name, sp.last_name
      FROM staff_profiles sp
      JOIN users u ON sp.user_id = u.id
      WHERE sp.id = $1 AND u.school_id = $2;
    `;
    const checkRes = await pool.query(checkQuery, [staffId, schoolId]);
    if (checkRes.rows.length === 0) {
      throw new Error('STAFF_NOT_FOUND');
    }
    const staff = checkRes.rows[0];
    const passwordToSet = (customPassword && customPassword.trim()) ? customPassword.trim() : 'Staff@123';
    const hash = await bcrypt.hash(passwordToSet, BCRYPT_SALT_ROUNDS);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'UPDATE users SET password_hash = $1, token_version = COALESCE(token_version, 1) + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
        [hash, staff.user_id]
      );
      await client.query('COMMIT');
      invalidateUserStatusCache(staff.user_id);
      return {
        success: true,
        message: 'Staff password reset successfully',
        staffId: staff.id,
        identifier: staff.identifier,
        // Returned ONCE from this reset action; never persisted in plaintext or returned by list APIs.
        newPassword: passwordToSet,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * 13. Staff Management: Remove Staff (Deactivate)
   */
  static async deleteStaff(schoolId: string, staffId: string): Promise<any> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const check = await client.query(
        `SELECT sp.user_id FROM staff_profiles sp
         JOIN users u ON sp.user_id = u.id
         WHERE sp.id = $1 AND u.school_id = $2`,
        [staffId, schoolId]
      );
      if (check.rows.length === 0) {
        throw new Error('Staff member not found.');
      }
      const userId = check.rows[0].user_id;

      await client.query('UPDATE staff_profiles SET is_active = FALSE WHERE id = $1', [staffId]);
      await client.query(
        'UPDATE users SET is_active = FALSE, token_version = COALESCE(token_version, 1) + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1',
        [userId]
      );

      await client.query('COMMIT');
      invalidateUserStatusCache(userId);
      return { success: true };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * 14. View Homework: All assignments across school with teacher names and progress
   */
  static async getAdminHomework(
    schoolId: string,
    filters: { classId?: string; sectionId?: string; subjectId?: string; search?: string }
  ): Promise<any[]> {
    const query = `
      SELECT 
        ha.id,
        ha.title,
        ha.description,
        TO_CHAR(ha.assigned_date, 'YYYY-MM-DD') AS assigned_date,
        TO_CHAR(ha.due_date, 'YYYY-MM-DD') AS due_date,
        ha.s3_attachment_key,
        ha.attachment_name,
        ha.created_at,
        c.id AS class_id,
        c.name AS class_name,
        s.id AS section_id,
        s.name AS section_name,
        sub.id AS subject_id,
        sub.name AS subject_name,
        sub.code AS subject_code,
        sp.id AS teacher_id,
        CONCAT(sp.first_name, ' ', sp.last_name) AS teacher_name,
        sp.employee_code AS teacher_emp_code,
        (SELECT COUNT(*) FROM student_homework_completions shc WHERE shc.homework_id = ha.id AND shc.status = 'COMPLETED')::int AS completed_submissions_count,
        (SELECT COUNT(*) FROM student_profiles stp JOIN users u_stp ON u_stp.id = stp.user_id WHERE stp.current_class_id = ha.class_id AND stp.current_section_id = ha.section_id AND stp.is_active = TRUE AND u_stp.is_active = TRUE)::int AS total_students_count
      FROM homework_assignments ha
      JOIN classes c ON ha.class_id = c.id
      JOIN sections s ON ha.section_id = s.id
      JOIN subjects sub ON ha.subject_id = sub.id
      JOIN staff_profiles sp ON ha.assigned_by_staff_id = sp.id
      WHERE ha.school_id = $1
        AND ($2::uuid IS NULL OR ha.class_id = $2::uuid)
        AND ($3::uuid IS NULL OR ha.section_id = $3::uuid)
        AND ($4::uuid IS NULL OR ha.subject_id = $4::uuid)
        AND ($5::text IS NULL OR (
          ha.title ILIKE '%' || $5 || '%' OR
          ha.description ILIKE '%' || $5 || '%' OR
          CONCAT(sp.first_name, ' ', sp.last_name) ILIKE '%' || $5 || '%' OR
          sub.name ILIKE '%' || $5 || '%'
        ))
      ORDER BY ha.assigned_date DESC, ha.created_at DESC;
    `;
    const { rows } = await pool.query(query, [
      schoolId,
      filters.classId || null,
      filters.sectionId || null,
      filters.subjectId || null,
      filters.search ? filters.search.trim() : null,
    ]);
    return rows;
  }

  static async createAdminHomework(
    schoolId: string,
    data: {
      classId: string;
      sectionId: string;
      subjectId: string;
      staffId?: string;
      title: string;
      description: string;
      assignedDate?: string;
      dueDate: string;
      s3AttachmentKey?: string;
      attachmentName?: string;
    },
    defaultUserId?: string
  ): Promise<any> {
    let staffId = data.staffId;
    if (!staffId) {
      if (defaultUserId) {
        const staffRes = await pool.query(
          `SELECT id FROM staff_profiles WHERE user_id = $1 LIMIT 1;`,
          [defaultUserId]
        );
        if (staffRes.rows.length > 0) {
          staffId = staffRes.rows[0].id;
        }
      }
      if (!staffId) {
        const fallbackRes = await pool.query(
          `SELECT sp.id FROM staff_profiles sp 
           JOIN users u ON sp.user_id = u.id 
           WHERE u.school_id = $1 
           ORDER BY sp.created_at ASC 
           LIMIT 1;`,
          [schoolId]
        );
        if (fallbackRes.rows.length > 0) {
          staffId = fallbackRes.rows[0].id;
        } else {
          throw new Error('No staff profile found to assign homework');
        }
      }
    }

    const assignedDate = data.assignedDate || new Date().toISOString().split('T')[0];
    const dueDate = data.dueDate;

    if (dueDate < assignedDate) {
      const err: any = new Error('Submission due date cannot be earlier than assigned date');
      err.statusCode = 400;
      throw err;
    }

    const insertQuery = `
      INSERT INTO homework_assignments 
        (school_id, class_id, section_id, subject_id, assigned_by_staff_id, 
         title, description, assigned_date, due_date, s3_attachment_key, attachment_name)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9::date, $10, $11)
      RETURNING id;
    `;
    const res = await pool.query(insertQuery, [
      schoolId,
      data.classId,
      data.sectionId,
      data.subjectId,
      staffId,
      data.title.trim(),
      data.description.trim(),
      assignedDate,
      dueDate,
      data.s3AttachmentKey || null,
      data.attachmentName || null,
    ]);
    const hwId = res.rows[0].id;
    const fetchRes = await this.getAdminHomework(schoolId, {});
    return fetchRes.find((h: any) => h.id === hwId) || res.rows[0];
  }

  static async updateAdminHomework(
    schoolId: string,
    homeworkId: string,
    data: {
      classId?: string;
      sectionId?: string;
      subjectId?: string;
      staffId?: string;
      title?: string;
      description?: string;
      assignedDate?: string;
      dueDate?: string;
      s3AttachmentKey?: string;
      attachmentName?: string;
    }
  ): Promise<any> {
    const fields: string[] = [];
    const values: any[] = [];
    let idx = 1;

    if (data.classId !== undefined) {
      fields.push(`class_id = $${idx++}`);
      values.push(data.classId);
    }
    if (data.sectionId !== undefined) {
      fields.push(`section_id = $${idx++}`);
      values.push(data.sectionId);
    }
    if (data.subjectId !== undefined) {
      fields.push(`subject_id = $${idx++}`);
      values.push(data.subjectId);
    }
    if (data.staffId !== undefined) {
      fields.push(`assigned_by_staff_id = $${idx++}`);
      values.push(data.staffId);
    }
    if (data.title !== undefined) {
      fields.push(`title = $${idx++}`);
      values.push(data.title.trim());
    }
    if (data.description !== undefined) {
      fields.push(`description = $${idx++}`);
      values.push(data.description.trim());
    }
    if (data.assignedDate !== undefined) {
      fields.push(`assigned_date = $${idx++}::date`);
      values.push(data.assignedDate);
    }
    if (data.dueDate !== undefined) {
      fields.push(`due_date = $${idx++}::date`);
      values.push(data.dueDate);
    }
    if (data.s3AttachmentKey !== undefined) {
      fields.push(`s3_attachment_key = $${idx++}`);
      values.push(data.s3AttachmentKey);
    }
    if (data.attachmentName !== undefined) {
      fields.push(`attachment_name = $${idx++}`);
      values.push(data.attachmentName);
    }

    if (fields.length > 0) {
      fields.push(`updated_at = CURRENT_TIMESTAMP`);
      values.push(homeworkId, schoolId);
      const updateQuery = `
        UPDATE homework_assignments
        SET ${fields.join(', ')}
        WHERE id = $${idx++} AND school_id = $${idx++}
        RETURNING id;
      `;
      const updateRes = await pool.query(updateQuery, values);
      if (updateRes.rows.length === 0) {
        return null;
      }
    }

    const fetchRes = await this.getAdminHomework(schoolId, {});
    return fetchRes.find((h: any) => h.id === homeworkId) || null;
  }

  static async deleteAdminHomework(schoolId: string, homeworkId: string): Promise<boolean> {
    const res = await pool.query(
      `DELETE FROM homework_assignments WHERE id = $1 AND school_id = $2;`,
      [homeworkId, schoolId]
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * 15. View Feedback & Complaints
   */
  static async getAdminFeedback(schoolId: string): Promise<{ feedback: any[]; complaints: any[] }> {
    const feedbackQuery = `
      SELECT 
        f.id,
        f.category,
        f.rating,
        f.feedback_text,
        f.created_at,
        stp.id AS student_id,
        CONCAT(stp.first_name, ' ', stp.last_name) AS student_name,
        stp.admission_number,
        stp.roll_number,
        c.name AS class_name,
        s.name AS section_name
      FROM school_feedback f
      JOIN student_profiles stp ON f.student_id = stp.id
      LEFT JOIN classes c ON stp.current_class_id = c.id
      LEFT JOIN sections s ON stp.current_section_id = s.id
      WHERE f.school_id = $1
      ORDER BY f.created_at DESC;
    `;

    const complaintsQuery = `
      SELECT 
        cmp.id,
        cmp.title,
        cmp.category,
        cmp.description,
        cmp.status,
        cmp.resolution_notes,
        cmp.created_at,
        cmp.updated_at,
        stp.id AS student_id,
        CONCAT(stp.first_name, ' ', stp.last_name) AS student_name,
        stp.admission_number,
        stp.roll_number,
        c.name AS class_name,
        s.name AS section_name
      FROM student_complaints cmp
      JOIN student_profiles stp ON cmp.student_id = stp.id
      LEFT JOIN classes c ON stp.current_class_id = c.id
      LEFT JOIN sections s ON stp.current_section_id = s.id
      WHERE cmp.school_id = $1
      ORDER BY cmp.created_at DESC;
    `;

    const [fbRes, cmpRes] = await Promise.all([
      pool.query(feedbackQuery, [schoolId]),
      pool.query(complaintsQuery, [schoolId]),
    ]);

    return {
      feedback: fbRes.rows,
      complaints: cmpRes.rows,
    };
  }

  /**
   * 16. Update Student Complaint / Grievance Status
   */
  static async updateComplaintStatus(
    schoolId: string,
    complaintId: string,
    data: { status: string; resolution_notes?: string }
  ): Promise<any> {
    const query = `
      UPDATE student_complaints SET
        status = $1,
        resolution_notes = COALESCE($2, resolution_notes),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $3 AND school_id = $4
      RETURNING *;
    `;
    const { rows } = await pool.query(query, [
      data.status,
      data.resolution_notes !== undefined && data.resolution_notes.trim() !== ''
        ? data.resolution_notes.trim()
        : null,
      complaintId,
      schoolId,
    ]);
    return rows[0] || null;
  }

  /**
   * 17. Bulk Upload Students with Auto-Class/Section Resolution
   */
  private static parseIsShownValue(row: Record<string, any>): { ok: true; isActive: boolean } | { ok: false; error: string } {
    if (!row || typeof row !== 'object') return { ok: true, isActive: true };
    let rawVal: unknown = undefined;
    let foundShown = false;
    for (const [k, v] of Object.entries(row)) {
      const normKey = k.trim().toLowerCase().replace(/[\s._-]+/g, '_').replace(/^_+|_+$/g, '');
      if (normKey === 'is_shown' || normKey === 'isshown') {
        rawVal = v;
        foundShown = true;
        break;
      }
      if (!foundShown && (normKey === 'is_active' || normKey === 'isactive')) {
        rawVal = v;
      }
    }
    if (rawVal === undefined || rawVal === null) return { ok: true, isActive: true };
    if (typeof rawVal === 'boolean') return { ok: true, isActive: rawVal };
    if (typeof rawVal === 'number') {
      if (rawVal === 1) return { ok: true, isActive: true };
      if (rawVal === 0) return { ok: true, isActive: false };
      return { ok: false, error: 'is shown must be YES or NO' };
    }
    const str = String(rawVal).trim();
    if (str === '') return { ok: true, isActive: true };
    const upper = str.toUpperCase();
    if (['YES', 'Y', 'TRUE', '1', 'ACTIVE'].includes(upper)) return { ok: true, isActive: true };
    if (['NO', 'N', 'FALSE', '0', 'INACTIVE'].includes(upper)) return { ok: true, isActive: false };
    return { ok: false, error: 'is shown must be YES or NO' };
  }

  static async bulkUploadStudents(schoolId: string, students: any[], sessionId: string | null = null): Promise<any> {
    await this.ensureStudentPhotoColumns();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Fetch target school code so generated login identifiers are school-scoped
      const schoolRes = await client.query('SELECT code FROM schools WHERE id = $1 LIMIT 1', [schoolId]);
      if (schoolRes.rows.length === 0) {
        const err: any = new Error('School not found.');
        err.statusCode = 404;
        throw err;
      }
      const schoolCode: string = schoolRes.rows[0].code || 'school';

      // Fetch or create default wing
      let wingRes = await client.query(
        'SELECT id FROM wings WHERE school_id = $1 ORDER BY created_at ASC LIMIT 1',
        [schoolId]
      );
      let defaultWingId: string;
      if (wingRes.rows.length === 0) {
        const newWing = await client.query(
          'INSERT INTO wings (school_id, name) VALUES ($1, $2) RETURNING id',
          [schoolId, 'Main Wing']
        );
        defaultWingId = newWing.rows[0].id;
      } else {
        defaultWingId = wingRes.rows[0].id;
      }

      // Class & Section master: every row is checked first; one wrong class or section rejects the file
      const master = await loadMaster(client, schoolId);
      const rowClass = (row: any) => (row.class_name || row.class || row.adm_class || '').toString().trim();
      const rowSection = (row: any) => (row.section_name || row.section || row.sec || '').toString().trim();
      const problems = checkRows(master, students.map((row: any, i: number) => ({
        row: i + 1,
        name: String(row.stu_name || row.name || [row.first_name, row.last_name].filter(Boolean).join(' ') || '').trim() || undefined,
        cls: rowClass(row),
        sec: rowSection(row),
      })));
      const rowIsActiveFlags: boolean[] = [];
      students.forEach((row: any, i: number) => {
        const parsedShown = this.parseIsShownValue(row);
        if (!parsedShown.ok) {
          problems.push({
            row: i + 1,
            name: String(row.stu_name || row.name || [row.first_name, row.last_name].filter(Boolean).join(' ') || '').trim() || undefined,
            message: parsedShown.error,
          });
          rowIsActiveFlags.push(true);
        } else {
          rowIsActiveFlags.push(parsedShown.isActive);
        }
      });
      if (problems.length) throw fileRejected(problems);

      // Student role id
      const studentRoleRes = await client.query(
        "SELECT id FROM roles WHERE name = 'STUDENT' LIMIT 1"
      );
      const studentRoleId = studentRoleRes.rows[0]?.id;

      let createdCount = 0;
      let updatedCount = 0;
      let activeCount = 0;
      let inactiveCount = 0;
      const statusChangedUserIds: string[] = [];
      const passwordHashCache = new Map<string, string>();
      const classBreakdown: { [key: string]: number } = {};
      const admissionNumbers: string[] = [];

      let rowIdx = 0;
      for (const row of students) {
        const isShown = rowIsActiveFlags[rowIdx] ?? true;
        if (isShown) activeCount++;
        else inactiveCount++;
        rowIdx++;
        const placed = matchClassSection(master, rowClass(row), rowSection(row));
        if (!placed.ok) throw fileRejected([{ row: rowIdx, message: placed.error }]);
        const rawClassName = placed.cls.name;
        const rawSectionName = placed.sec?.name ?? '';
        
        // Name parsing: support stu_name (e.g. "Aarav Sharma")
        let firstName = (row.first_name || '').toString().trim();
        let lastName = (row.last_name || '').toString().trim();
        if (!firstName && row.stu_name) {
          const parts = row.stu_name.toString().trim().split(/\s+/);
          firstName = parts[0] || 'Student';
          lastName = parts.slice(1).join(' ');
        } else if (!firstName && row.name) {
          const parts = row.name.toString().trim().split(/\s+/);
          firstName = parts[0] || 'Student';
          lastName = parts.slice(1).join(' ');
        }
        if (!firstName) firstName = 'Student';

        // Clean and ensure collision-free admission number
        let rawAdm = (
          row.adm_no ||
          row.adm_no_sch ||
          row.reg_no ||
          row.admission_no ||
          row.admission_number ||
          row.id ||
          row['admission no'] ||
          row['adm no'] ||
          ''
        ).toString().trim();

        if (!rawAdm) {
          rawAdm = `ADM-${Date.now()}-${rowIdx}-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
        }
        const admissionNumber = rawAdm;
        admissionNumbers.push(admissionNumber);

        const rollNumber = row.roll_no ? String(row.roll_no).trim() : (row.roll_number ? String(row.roll_number).trim() : null);
        const gender = row.gender ? String(row.gender).trim().toUpperCase() : 'MALE';
        const dob = parseSafeDate(row.dob || row.date_of_birth);
        const admissionDate = parseSafeDate(row.do_adm || row.admission_date || row.adm_date);
        const phone = row.mobile ? String(row.mobile).trim() : (row.phone ? String(row.phone).trim() : null);
        const emergencyPhone = row.emergency_phone
          ? String(row.emergency_phone).trim()
          : row.fat_mobile
          ? String(row.fat_mobile).trim()
          : row.mot_mobile
          ? String(row.mot_mobile).trim()
          : row.mobile2
          ? String(row.mobile2).trim()
          : phone;
        const rawEmail = row.stu_email || row.email || null;
        const email = rawEmail && String(rawEmail).trim() !== '' ? String(rawEmail).trim().toLowerCase() : null;
        const fatherName = row.fat_name || row.father_name || row.father || null;
        const motherName = row.mot_name || row.mother_name || row.mother || null;
        const guardianName = row.guardian_name || row.guard_name || null;
        const bloodGroup = row.blood_group || row.bloodgroup || null;
        const medicalNotes = row.medical_notes || row.medicalNotes || null;
        const rawPhoto = row.photo_url || row.avatar_url || row.photo_stu || null;
        const photoUrl = rawPhoto && String(rawPhoto).trim() !== '' ? String(rawPhoto).trim() : null;
        const password = row.password || 'Student@123';

        // Additional legacy ERP profile fields
        const address = row.address || row.address_co || null;
        const caste = row.caste || row.category || null;
        const religion = row.religion || null;
        const nationality = row.nationality || row.father_nationality || 'Indian';
        const studentAadhar = row.student_aadhar || null;
        const aadharFather = row.aadhar_father || null;
        const aadharMother = row.aadhar_mother || null;
        const fatherPan = row.father_pan || null;
        const panMother = row.pan_mother || null;

        // Build comprehensive extra_data preserving ALL 94 columns
        const extraData: Record<string, any> = row.extra_data && typeof row.extra_data === 'object' ? { ...row.extra_data } : {};
        for (const [k, v] of Object.entries(row)) {
          if (v !== undefined && v !== null && v !== '' && k !== 'password' && k !== 'extra_data') {
            extraData[k] = v;
          }
        }

        // 1-2. Class and section from the master (checked above)
        const classId: string = placed.cls.id;
        const sectionId: string | null = placed.sec?.id ?? null;

        // 3. User Credentials & Profile: Strictly scoped to THIS school (prevents cross-tenant hijacking)
        const studentIdentifier = buildSamagraIdentifier(admissionNumber, schoolCode, 'student');

        const existingUserRes = await client.query(
          `SELECT u.id AS user_id, sp.id AS profile_id
           FROM users u
           LEFT JOIN student_profiles sp ON sp.user_id = u.id
           WHERE u.school_id = $1
             AND (
               LOWER(TRIM(u.identifier)) = LOWER(TRIM($2))
               OR LOWER(TRIM(u.identifier)) = LOWER(TRIM($3))
               OR LOWER(TRIM(sp.admission_number)) = LOWER(TRIM($3))
             )
           LIMIT 1`,
          [schoolId, studentIdentifier, admissionNumber]
        );

        let safeUserPhone = phone;
        if (safeUserPhone) {
          const phoneCheck = await client.query(
            'SELECT id FROM users WHERE phone = $1 AND NOT (school_id = $2 AND (LOWER(TRIM(identifier)) = LOWER(TRIM($3)) OR LOWER(TRIM(identifier)) = LOWER(TRIM($4))))',
            [safeUserPhone, schoolId, studentIdentifier, admissionNumber]
          );
          if (phoneCheck.rows.length > 0) {
            safeUserPhone = null; // Avoid users_phone_key collision; stored in emergency_phone
          }
        }

        let safeUserEmail = email;
        if (safeUserEmail) {
          const emailCheck = await client.query(
            'SELECT id FROM users WHERE LOWER(TRIM(email)) = LOWER(TRIM($1)) AND NOT (school_id = $2 AND (LOWER(TRIM(identifier)) = LOWER(TRIM($3)) OR LOWER(TRIM(identifier)) = LOWER(TRIM($4))))',
            [safeUserEmail, schoolId, studentIdentifier, admissionNumber]
          );
          if (emailCheck.rows.length > 0) {
            safeUserEmail = null; // Avoid unique email collision during bulk upload
          }
        }

        if (existingUserRes.rows.length > 0) {
          const userId = existingUserRes.rows[0].user_id;
          let profileId = existingUserRes.rows[0].profile_id;

          // Update contact fields and active status for this school's user only
          await client.query(
            `UPDATE users
             SET phone = COALESCE($1, phone),
                 email = COALESCE($2, email),
                 is_active = $5,
                 token_version = CASE WHEN $5 IS FALSE THEN COALESCE(token_version, 1) + 1 ELSE token_version END,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $3 AND school_id = $4`,
            [safeUserPhone, safeUserEmail, userId, schoolId, isShown]
          );
          statusChangedUserIds.push(userId);

          if (!profileId) {
            // Check if profile exists in THIS school by admission_number
            const profCheck = await client.query(
              'SELECT id FROM student_profiles WHERE school_id = $1 AND LOWER(TRIM(admission_number)) = LOWER(TRIM($2)) LIMIT 1',
              [schoolId, admissionNumber]
            );
            if (profCheck.rows.length > 0) {
              profileId = profCheck.rows[0].id;
            }
          }

          if (profileId) {
            await client.query(
              `UPDATE student_profiles SET
                first_name = $1,
                last_name = $2,
                admission_number = $3,
                roll_number = COALESCE($4, roll_number),
                current_class_id = $5,
                current_section_id = $6,
                gender = COALESCE($7, gender),
                date_of_birth = COALESCE($8, date_of_birth),
                emergency_phone = COALESCE($9, emergency_phone),
                father_name = COALESCE($10, father_name),
                mother_name = COALESCE($11, mother_name),
                guardian_name = COALESCE($25, guardian_name),
                blood_group = COALESCE($12, blood_group),
                medical_notes = COALESCE($26, medical_notes),
                photo_url = COALESCE($27, photo_url),
                admission_date = COALESCE($13, admission_date),
                address = COALESCE($15, address),
                caste = COALESCE($16, caste),
                religion = COALESCE($17, religion),
                nationality = COALESCE($18, nationality),
                student_aadhar = COALESCE($19, student_aadhar),
                aadhar_father = COALESCE($20, aadhar_father),
                aadhar_mother = COALESCE($21, aadhar_mother),
                father_pan = COALESCE($22, father_pan),
                pan_mother = COALESCE($23, pan_mother),
                extra_data = COALESCE(extra_data, '{}'::jsonb) || $24::jsonb,
                is_active = $28,
                updated_at = CURRENT_TIMESTAMP
              WHERE id = $14`,
              [
                firstName,
                lastName,
                admissionNumber,
                rollNumber,
                classId,
                sectionId,
                gender,
                dob,
                emergencyPhone,
                fatherName,
                motherName,
                bloodGroup,
                admissionDate,
                profileId,
                address,
                caste,
                religion,
                nationality,
                studentAadhar,
                aadharFather,
                aadharMother,
                fatherPan,
                panMother,
                JSON.stringify(extraData),
                guardianName,
                medicalNotes,
                photoUrl,
                isShown,
              ]
            );
          } else {
            await client.query(
              `INSERT INTO student_profiles (
                school_id, user_id, admission_number, roll_number, first_name, last_name,
                current_class_id, current_section_id, gender, date_of_birth, admission_date,
                emergency_phone, father_name, mother_name, guardian_name, blood_group, medical_notes, photo_url,
                is_active,
                address, caste, religion, nationality, student_aadhar, aadhar_father, aadhar_mother,
                father_pan, pan_mother, extra_data
              ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
                $12, $13, $14, $26, $15, $27, $28, $29,
                $16, $17, $18, $19, $20, $21, $22,
                $23, $24, $25::jsonb
              )`,
              [
                schoolId,
                userId,
                admissionNumber,
                rollNumber,
                firstName,
                lastName,
                classId,
                sectionId,
                gender,
                dob,
                admissionDate,
                emergencyPhone,
                fatherName,
                motherName,
                bloodGroup,
                address,
                caste,
                religion,
                nationality,
                studentAadhar,
                aadharFather,
                aadharMother,
                fatherPan,
                panMother,
                JSON.stringify(extraData),
                guardianName,
                medicalNotes,
                photoUrl,
                isShown,
              ]
            );
          }
          updatedCount++;
        } else {
          let passwordHash = passwordHashCache.get(password);
          if (!passwordHash) {
            passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
            passwordHashCache.set(password, passwordHash);
          }
          const userInsert = await client.query(
            `INSERT INTO users (school_id, identifier, email, phone, password_hash, is_active)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id`,
            [schoolId, studentIdentifier, safeUserEmail, safeUserPhone, passwordHash, isShown]
          );
          const newUserId = userInsert.rows[0].id;

          if (studentRoleId) {
            await client.query(
              'INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
              [newUserId, studentRoleId]
            );
          }

          // Check if profile exists in THIS school by user_id OR (school_id, admission_number)
          const profCheck = await client.query(
            'SELECT id FROM student_profiles WHERE user_id = $1 OR (school_id = $2 AND LOWER(TRIM(admission_number)) = LOWER(TRIM($3))) LIMIT 1',
            [newUserId, schoolId, admissionNumber]
          );

          if (profCheck.rows.length > 0) {
            await client.query(
              `UPDATE student_profiles SET
                first_name = $1,
                last_name = $2,
                admission_number = $3,
                roll_number = COALESCE($4, roll_number),
                current_class_id = $5,
                current_section_id = $6,
                gender = COALESCE($7, gender),
                date_of_birth = COALESCE($8, date_of_birth),
                emergency_phone = COALESCE($9, emergency_phone),
                father_name = COALESCE($10, father_name),
                mother_name = COALESCE($11, mother_name),
                guardian_name = COALESCE($25, guardian_name),
                blood_group = COALESCE($12, blood_group),
                medical_notes = COALESCE($26, medical_notes),
                photo_url = COALESCE($27, photo_url),
                admission_date = COALESCE($13, admission_date),
                address = COALESCE($15, address),
                caste = COALESCE($16, caste),
                religion = COALESCE($17, religion),
                nationality = COALESCE($18, nationality),
                student_aadhar = COALESCE($19, student_aadhar),
                aadhar_father = COALESCE($20, aadhar_father),
                aadhar_mother = COALESCE($21, aadhar_mother),
                father_pan = COALESCE($22, father_pan),
                pan_mother = COALESCE($23, pan_mother),
                extra_data = COALESCE(extra_data, '{}'::jsonb) || $24::jsonb,
                is_active = $28,
                updated_at = CURRENT_TIMESTAMP
              WHERE id = $14`,
              [
                firstName,
                lastName,
                admissionNumber,
                rollNumber,
                classId,
                sectionId,
                gender,
                dob,
                emergencyPhone,
                fatherName,
                motherName,
                bloodGroup,
                admissionDate,
                profCheck.rows[0].id,
                address,
                caste,
                religion,
                nationality,
                studentAadhar,
                aadharFather,
                aadharMother,
                fatherPan,
                panMother,
                JSON.stringify(extraData),
                guardianName,
                medicalNotes,
                photoUrl,
                isShown,
              ]
            );
            updatedCount++;
          } else {
            await client.query(
              `INSERT INTO student_profiles (
                school_id, user_id, admission_number, roll_number, first_name, last_name,
                current_class_id, current_section_id, gender, date_of_birth, admission_date,
                emergency_phone, father_name, mother_name, guardian_name, blood_group, medical_notes, photo_url,
                is_active,
                address, caste, religion, nationality, student_aadhar, aadhar_father, aadhar_mother,
                father_pan, pan_mother, extra_data
              ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
                $12, $13, $14, $26, $15, $27, $28, $29,
                $16, $17, $18, $19, $20, $21, $22,
                $23, $24, $25::jsonb
              )`,
              [
                schoolId,
                newUserId,
                admissionNumber,
                rollNumber,
                firstName,
                lastName,
                classId,
                sectionId,
                gender,
                dob,
                admissionDate,
                emergencyPhone,
                fatherName,
                motherName,
                bloodGroup,
                address,
                caste,
                religion,
                nationality,
                studentAadhar,
                aadharFather,
                aadharMother,
                fatherPan,
                panMother,
                JSON.stringify(extraData),
                guardianName,
                medicalNotes,
                photoUrl,
                isShown,
              ]
            );
            createdCount++;
          }
        }

        const breakdownKey = `${rawClassName} - ${rawSectionName}`;
        classBreakdown[breakdownKey] = (classBreakdown[breakdownKey] || 0) + 1;
      }

      // Put every uploaded student in the chosen session (default: current)
      const ids = (await client.query(
        `SELECT sp.id FROM student_profiles sp JOIN users u ON u.id = sp.user_id
          WHERE u.school_id = $1 AND LOWER(TRIM(sp.admission_number)) = ANY($2::text[])`,
        [schoolId, admissionNumbers.map((a) => a.toLowerCase().trim())]
      )).rows.map((r: any) => r.id);
      const enrolled = await enrollStudents(client, { schoolId, studentIds: ids, sessionId });

      await client.query('COMMIT');
      for (const uid of statusChangedUserIds) {
        invalidateUserStatusCache(uid);
      }
      return {
        success: true,
        total: students.length,
        created: createdCount,
        updated: updatedCount,
        active_count: activeCount,
        inactive_count: inactiveCount,
        session_id: enrolled.sessionId,
        breakdown: classBreakdown,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * 18. Bulk Upload Staff / Teachers
   */
  static async bulkUploadStaff(schoolId: string, staffList: any[]): Promise<any> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const schoolRes = await client.query('SELECT code FROM schools WHERE id = $1 LIMIT 1', [schoolId]);
      if (schoolRes.rows.length === 0) {
        const err: any = new Error('School not found.');
        err.statusCode = 404;
        throw err;
      }
      const schoolCode: string = schoolRes.rows[0].code || 'school';

      const teacherRoleRes = await client.query("SELECT id FROM roles WHERE name = 'TEACHER' LIMIT 1");
      const defaultRoleId = teacherRoleRes.rows[0]?.id;

      let createdCount = 0;
      let skippedCount = 0;

      for (const row of staffList) {
        const empCode = (row.employee_code || row.emp_code || `EMP${Date.now()}${Math.floor(Math.random() * 1000)}`).toString().trim();
        const firstName = (row.first_name || row.name || 'Staff').toString().trim();
        const lastName = (row.last_name || '').toString().trim();
        const email = row.email ? row.email.toString().trim().toLowerCase() : null;
        const phone = row.phone ? String(row.phone).trim() : null;
        const qualification = row.qualification || null;
        const department = row.department || 'Academics';
        const designation = row.designation || 'Teacher';
        const gender = row.gender ? String(row.gender).trim().toUpperCase() : 'MALE';
        const joiningDate = parseSafeDate(row.joining_date) || new Date().toISOString().split('T')[0];
        const rawPassword = row.password || 'Staff@123';
        const roleName = (row.role || 'TEACHER').toUpperCase();
        const staffIdentifier = buildSamagraIdentifier(empCode, schoolCode, 'staff');

        // Check if employee code, identifier, or email exists strictly inside THIS school
        const userCheck = await client.query(
          `SELECT u.id
           FROM users u
           LEFT JOIN staff_profiles sp ON sp.user_id = u.id
           WHERE u.school_id = $1
             AND (
               LOWER(TRIM(u.identifier)) = LOWER(TRIM($2))
               OR LOWER(TRIM(u.identifier)) = LOWER(TRIM($3))
               OR LOWER(TRIM(sp.employee_code)) = LOWER(TRIM($3))
               OR ($4::text IS NOT NULL AND u.email IS NOT NULL AND LOWER(TRIM(u.email)) = LOWER(TRIM($4)))
             )
           LIMIT 1`,
          [schoolId, staffIdentifier, empCode, email]
        );

        if (userCheck.rows.length > 0) {
          skippedCount++;
          continue;
        }

        let safeStaffPhone = phone;
        if (safeStaffPhone) {
          const phoneCheck = await client.query('SELECT id FROM users WHERE phone = $1', [safeStaffPhone]);
          if (phoneCheck.rows.length > 0) {
            safeStaffPhone = null; // Stored safely on staff_profiles.phone
          }
        }

        let safeStaffEmail = email;
        if (safeStaffEmail) {
          const emailCheck = await client.query('SELECT id FROM users WHERE LOWER(TRIM(email)) = LOWER(TRIM($1))', [safeStaffEmail]);
          if (emailCheck.rows.length > 0) {
            safeStaffEmail = null; // Avoid cross-school global email collision during bulk upload
          }
        }

        const passwordHash = await bcrypt.hash(rawPassword, BCRYPT_SALT_ROUNDS);
        const userRes = await client.query(
          `INSERT INTO users (school_id, identifier, email, phone, password_hash, is_active)
           VALUES ($1, $2, $3, $4, $5, TRUE) RETURNING id`,
          [schoolId, staffIdentifier, safeStaffEmail, safeStaffPhone, passwordHash]
        );
        const userId = userRes.rows[0].id;

        const roleRes = await client.query('SELECT id FROM roles WHERE name = $1', [roleName]);
        const roleId = roleRes.rows[0]?.id || defaultRoleId;
        if (roleId) {
          await client.query(
            'INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
            [userId, roleId]
          );
        }

        const staffRes = await client.query(
          `INSERT INTO staff_profiles (
            school_id, user_id, employee_code, first_name, last_name, gender,
            qualification, joining_date, phone, emergency_phone, department,
            designation, is_active
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, TRUE)
          RETURNING id`,
          [
            schoolId,
            userId,
            empCode,
            firstName,
            lastName,
            gender,
            qualification,
            joiningDate,
            phone,
            phone,
            department,
            designation,
          ]
        );
        const staffId = staffRes.rows[0].id;

        // Auto-assign Class Teacher and/or Subject Teacher if class_name & section_name are given in CSV row
        const rawClassName = (row.class_name || row.class || '').trim();
        const rawSectionName = (row.section_name || row.section || '').trim();
        const rawSubjectName = (row.subject_name || row.subject || '').trim();

        if (rawClassName && rawSectionName) {
          const clsRes = await client.query(
            'SELECT id FROM classes WHERE school_id = $1 AND LOWER(TRIM(name)) = LOWER($2) LIMIT 1',
            [schoolId, rawClassName]
          );
          if (clsRes.rows.length > 0) {
            const classId = clsRes.rows[0].id;
            const secRes = await client.query(
              'SELECT id FROM sections WHERE class_id = $1 AND LOWER(TRIM(name)) = LOWER($2) LIMIT 1',
              [classId, rawSectionName]
            );
            if (secRes.rows.length > 0) {
              const sectionId = secRes.rows[0].id;

              const isClassTeacher =
                row.is_class_teacher === true ||
                row.is_class_teacher === 'true' ||
                row.is_class_teacher === 'TRUE' ||
                row.is_class_teacher === '1' ||
                row.role === 'CLASS_TEACHER';

              if (isClassTeacher) {
                await client.query(
                  `DELETE FROM staff_assignments 
                   WHERE class_id = $1 AND section_id = $2 AND assignment_type = 'CLASS_TEACHER'`,
                  [classId, sectionId]
                );
                await client.query(
                  `INSERT INTO staff_assignments (staff_id, class_id, section_id, assignment_type)
                   VALUES ($1, $2, $3, 'CLASS_TEACHER')`,
                  [staffId, classId, sectionId]
                );
              }

              if (rawSubjectName) {
                const subRes = await client.query(
                  'SELECT id FROM subjects WHERE school_id = $1 AND LOWER(TRIM(name)) = LOWER($2) LIMIT 1',
                  [schoolId, rawSubjectName]
                );
                if (subRes.rows.length > 0) {
                  const subjectId = subRes.rows[0].id;
                  const ayRes = await client.query(
                    'SELECT id FROM academic_years WHERE school_id = $1 ORDER BY is_current DESC LIMIT 1',
                    [schoolId]
                  );
                  if (ayRes.rows.length > 0) {
                    await client.query(
                      `INSERT INTO class_subjects (class_id, subject_id)
                       VALUES ($1, $2)
                       ON CONFLICT DO NOTHING;`,
                      [classId, subjectId]
                    );
                    await client.query(
                      `DELETE FROM teacher_subject_allocations 
                       WHERE class_id = $1 AND section_id = $2 AND subject_id = $3`,
                      [classId, sectionId, subjectId]
                    );
                    await client.query(
                      `INSERT INTO teacher_subject_allocations (staff_id, class_id, section_id, subject_id, academic_year_id)
                       VALUES ($1, $2, $3, $4, $5)`,
                      [staffId, classId, sectionId, subjectId, ayRes.rows[0].id]
                    );
                  }
                }
              }
            }
          }
        }

        createdCount++;
      }

      await client.query('COMMIT');
      return {
        success: true,
        total: staffList.length,
        created: createdCount,
        skipped: skippedCount,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * 19. Academic Allocations: Get All Classes, Sections, Class Teachers & Subject Teachers
   */
  static async getAcademicAllocations(schoolId: string): Promise<any> {
    // 1. All classes & sections
    const classesQuery = `
      SELECT 
        c.id AS class_id,
        c.name AS class_name,
        s.id AS section_id,
        s.name AS section_name
      FROM classes c
      LEFT JOIN sections s ON s.class_id = c.id
      WHERE c.school_id = $1
      ORDER BY c.sort_order NULLS LAST, NULLIF(regexp_replace(c.name, '\\D', '', 'g'), '')::int NULLS FIRST, c.name ASC, s.name ASC NULLS LAST;
    `;
    const { rows: sectionsList } = await pool.query(classesQuery, [schoolId]);

    // 2. Class teachers from staff_assignments
    const classTeachersQuery = `
      SELECT 
        sa.class_id,
        sa.section_id,
        sp.id AS staff_id,
        CONCAT(sp.first_name, ' ', sp.last_name) AS staff_name,
        sp.employee_code
      FROM staff_assignments sa
      JOIN staff_profiles sp ON sa.staff_id = sp.id
      JOIN users u ON sp.user_id = u.id
      WHERE sa.assignment_type = 'CLASS_TEACHER' AND u.school_id = $1;
    `;
    const { rows: classTeachers } = await pool.query(classTeachersQuery, [schoolId]);
    const ctMap = new Map<string, any>();
    classTeachers.forEach((ct: any) => ctMap.set(`${ct.class_id}_${ct.section_id}`, ct));

    // 3. Subjects mapped per class
    const subjectsQuery = `
      SELECT 
        c.id AS class_id,
        sub.id AS subject_id,
        sub.name AS subject_name,
        sub.code AS subject_code
      FROM class_subjects cs
      JOIN classes c ON cs.class_id = c.id
      JOIN subjects sub ON cs.subject_id = sub.id
      WHERE c.school_id = $1
      ORDER BY sub.name ASC;
    `;
    const { rows: classSubjects } = await pool.query(subjectsQuery, [schoolId]);

    // If a class has no class_subjects mapped yet, provide all school subjects as available
    const allSubjectsQuery = `SELECT id AS subject_id, name AS subject_name, code AS subject_code FROM subjects WHERE school_id = $1 ORDER BY name ASC;`;
    const { rows: allSubjects } = await pool.query(allSubjectsQuery, [schoolId]);

    // 4. Subject teachers from teacher_subject_allocations
    const tsaQuery = `
      SELECT 
        tsa.class_id,
        tsa.section_id,
        tsa.subject_id,
        sp.id AS staff_id,
        CONCAT(sp.first_name, ' ', sp.last_name) AS staff_name,
        sp.employee_code
      FROM teacher_subject_allocations tsa
      JOIN staff_profiles sp ON tsa.staff_id = sp.id
      JOIN users u ON sp.user_id = u.id
      WHERE u.school_id = $1;
    `;
    const { rows: tsaRows } = await pool.query(tsaQuery, [schoolId]);
    const tsaMap = new Map<string, any>();
    tsaRows.forEach((tsa: any) => tsaMap.set(`${tsa.class_id}_${tsa.section_id}_${tsa.subject_id}`, tsa));

    // 5. All available teachers for dropdowns
    const teachersQuery = `
      SELECT 
        sp.id,
        CONCAT(sp.first_name, ' ', sp.last_name) AS name,
        sp.employee_code,
        sp.department,
        sp.designation
      FROM staff_profiles sp
      JOIN users u ON sp.user_id = u.id
      WHERE u.school_id = $1 AND sp.is_active = TRUE
      ORDER BY sp.first_name ASC;
    `;
    const { rows: teachers } = await pool.query(teachersQuery, [schoolId]);

    // Construct hierarchy
    const sectionsResult = sectionsList.map((sec: any) => {
      const ct = sec.section_id ? ctMap.get(`${sec.class_id}_${sec.section_id}`) || null : null;
      let relevantSubjects = classSubjects.filter((cs: any) => cs.class_id === sec.class_id);
      if (relevantSubjects.length === 0) {
        relevantSubjects = allSubjects;
      }

      const subjectsWithAlloc = relevantSubjects.map((sub: any) => {
        const assigned = sec.section_id ? tsaMap.get(`${sec.class_id}_${sec.section_id}_${sub.subject_id}`) || null : null;
        return {
          subject_id: sub.subject_id,
          subject_name: sub.subject_name,
          subject_code: sub.subject_code,
          assigned_teacher: assigned
            ? {
                staff_id: assigned.staff_id,
                staff_name: assigned.staff_name,
                employee_code: assigned.employee_code,
              }
            : null,
        };
      });

      return {
        class_id: sec.class_id,
        class_name: sec.class_name,
        section_id: sec.section_id,
        section_name: sec.section_name,
        class_teacher: ct
          ? {
              staff_id: ct.staff_id,
              staff_name: ct.staff_name,
              employee_code: ct.employee_code,
            }
          : null,
        subjects: subjectsWithAlloc,
      };
    });

    return {
      allocations: sectionsResult,
      teachers,
      total_sections: sectionsResult.length,
      total_teachers: teachers.length,
    };
  }

  /**
   * 20. Academic Allocations: Save Class Teacher & Subject Teacher Allocations
   */
  static async saveAcademicAllocations(
    schoolId: string,
    data: {
      class_id: string;
      section_id: string;
      class_teacher_id?: string | null;
      subject_allocations?: Array<{ subject_id: string; teacher_id: string | null }>;
    }
  ): Promise<any> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const { class_id, section_id, class_teacher_id, subject_allocations } = data;

      // Verify class belongs to the caller's school
      const classCheck = await client.query('SELECT id FROM classes WHERE id = $1 AND school_id = $2;', [class_id, schoolId]);
      if (classCheck.rows.length === 0) {
        throw new Error('Class not found in this school');
      }

      // 1. Update Class Teacher
      if (class_teacher_id !== undefined) {
        await client.query(
          `DELETE FROM staff_assignments 
           WHERE class_id = $1 AND section_id = $2 AND assignment_type = 'CLASS_TEACHER'`,
          [class_id, section_id]
        );

        if (class_teacher_id && class_teacher_id.trim()) {
          await client.query(
            `INSERT INTO staff_assignments (staff_id, class_id, section_id, assignment_type)
             VALUES ($1, $2, $3, 'CLASS_TEACHER')`,
            [class_teacher_id.trim(), class_id, section_id]
          );
        }
      }

      // 2. Update Subject Teachers
      if (subject_allocations && Array.isArray(subject_allocations)) {
        // Resolve academic year
        let ayRes = await client.query(
          'SELECT id FROM academic_years WHERE school_id = $1 ORDER BY is_current DESC, created_at DESC LIMIT 1',
          [schoolId]
        );
        let academicYearId: string;
        if (ayRes.rows.length === 0) {
          const newAy = await client.query(
            `INSERT INTO academic_years (school_id, label, start_date, end_date, is_current)
             VALUES ($1, '2026-2027', '2026-04-01', '2027-03-31', TRUE) RETURNING id`,
            [schoolId]
          );
          academicYearId = newAy.rows[0].id;
        } else {
          academicYearId = ayRes.rows[0].id;
        }

        const subjectIds = subject_allocations.map((a: any) => a.subject_id);
        if (subjectIds.length > 0) {
          // Batch delete existing allocation for these subjects in this class & section
          await client.query(
            `DELETE FROM teacher_subject_allocations 
             WHERE class_id = $1 AND section_id = $2 AND subject_id = ANY($3::uuid[]);`,
            [class_id, section_id, subjectIds]
          );

          // Ensure class_subjects has these subjects (Batch insert)
          await client.query(
            `INSERT INTO class_subjects (class_id, subject_id)
             SELECT $1, unnest($2::uuid[])
             ON CONFLICT DO NOTHING;`,
            [class_id, subjectIds]
          );

          // Batch insert teacher subject allocations for teachers assigned
          const toAssign = subject_allocations.filter((item: any) => item.teacher_id && item.teacher_id.trim());
          if (toAssign.length > 0) {
            const staffIds = toAssign.map((a: any) => a.teacher_id.trim());
            const subIds = toAssign.map((a: any) => a.subject_id);
            await client.query(
              `INSERT INTO teacher_subject_allocations (staff_id, class_id, section_id, subject_id, academic_year_id)
               SELECT s.staff_id, $1, $2, s.subject_id, $3
               FROM UNNEST($4::uuid[], $5::uuid[]) AS s(staff_id, subject_id);`,
              [class_id, section_id, academicYearId, staffIds, subIds]
            );
          }
        }
      }

      await client.query('COMMIT');
      return { success: true, message: 'Academic allocations updated successfully.' };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * 21. Student 360-Degree Inspector for Admin Dashboard
   */
  static async getStudentInspection(schoolId: string, studentId: string): Promise<any> {
    const studentQuery = `
      SELECT 
        sp.id,
        sp.admission_number,
        sp.roll_number,
        sp.first_name,
        sp.last_name,
        CONCAT(sp.first_name, ' ', sp.last_name) AS full_name,
        sp.gender,
        sp.date_of_birth,
        sp.father_name,
        sp.mother_name,
        sp.emergency_phone,
        sp.blood_group,
        sp.photo_url,
        sp.photo_url AS avatar_url,
        u.identifier AS username,
        u.phone,
        c.id AS class_id,
        c.name AS class_name,
        s.id AS section_id,
        s.name AS section_name
      FROM student_profiles sp
      JOIN users u ON sp.user_id = u.id
      LEFT JOIN classes c ON sp.current_class_id = c.id
      LEFT JOIN sections s ON sp.current_section_id = s.id
      WHERE sp.id = $1 AND u.school_id = $2;
    `;
    const { rows: stRows } = await pool.query(studentQuery, [studentId, schoolId]);
    if (stRows.length === 0) return null;
    const student = stRows[0];

    // Today's Attendance
    const attQuery = `
      SELECT status, remarks, created_at
      FROM student_attendance_records
      WHERE student_id = $1 AND attendance_date = CURRENT_DATE
      ORDER BY created_at DESC LIMIT 1;
    `;
    const { rows: attRows } = await pool.query(attQuery, [studentId]);
    const attendanceToday = attRows[0] || { status: 'NOT_RECORDED', remarks: null };

    // Fees status
    const feeQuery = `
      SELECT 
        COALESCE(SUM(amount), 0)::int AS total_fees,
        COALESCE(SUM(amount_paid), 0)::int AS paid_fees,
        COALESCE(SUM(amount - amount_paid), 0)::int AS due_fees
      FROM v_fee_due_lines
      WHERE student_id = $1;
    `;
    const { rows: feeRows } = await pool.query(feeQuery, [studentId]);

    const receiptsQuery = `
      SELECT receipt_number, amount_paid, payment_mode, payment_date
      FROM v_fee_receipt_list
      WHERE student_id = $1
      ORDER BY payment_date DESC LIMIT 5;
    `;
    const { rows: receiptRows } = await pool.query(receiptsQuery, [studentId]);

    // Class Teacher
    const ctQuery = `
      SELECT 
        sp.id AS staff_id,
        CONCAT(sp.first_name, ' ', sp.last_name) AS teacher_name,
        sp.employee_code,
        sp.phone
      FROM staff_assignments sa
      JOIN staff_profiles sp ON sa.staff_id = sp.id
      WHERE sa.class_id = $1 AND sa.section_id = $2 AND sa.assignment_type = 'CLASS_TEACHER'
      LIMIT 1;
    `;
    const { rows: ctRows } = await pool.query(ctQuery, [student.class_id, student.section_id]);

    // Subject Teachers
    const stQuery = `
      SELECT 
        sub.name AS subject_name,
        sub.code AS subject_code,
        CONCAT(sp.first_name, ' ', sp.last_name) AS teacher_name,
        sp.employee_code
      FROM teacher_subject_allocations tsa
      JOIN subjects sub ON tsa.subject_id = sub.id
      JOIN staff_profiles sp ON tsa.staff_id = sp.id
      WHERE tsa.class_id = $1 AND tsa.section_id = $2
      ORDER BY sub.name ASC;
    `;
    const { rows: subTeachers } = await pool.query(stQuery, [student.class_id, student.section_id]);

    // Today's Timetable
    const ttQuery = `
      SELECT 
        ts.period_id,
        p.start_time,
        p.end_time,
        sub.name AS subject_name,
        CONCAT(sp.first_name, ' ', sp.last_name) AS teacher_name
      FROM timetable_slots ts
      JOIN periods p ON ts.period_id = p.id
      JOIN subjects sub ON ts.subject_id = sub.id
      JOIN staff_profiles sp ON ts.teacher_id = sp.id
      WHERE ts.class_id = $1 AND ts.section_id = $2 AND ts.day_of_week = EXTRACT(ISODOW FROM CURRENT_DATE)
      ORDER BY p.start_time ASC;
    `;
    let scheduleRows: any[] = [];
    try {
      const { rows } = await pool.query(ttQuery, [student.class_id, student.section_id]);
      scheduleRows = rows;
    } catch {
      // Period table fallback
    }

    return {
      student,
      attendance: attendanceToday,
      fees: {
        total: feeRows[0]?.total_fees || 0,
        paid: feeRows[0]?.paid_fees || 0,
        due: feeRows[0]?.due_fees || 0,
        receipts: receiptRows,
      },
      class_teacher: ctRows[0] || null,
      subject_teachers: subTeachers,
      today_schedule: scheduleRows,
    };
  }

  /**
   * 22. Teacher 360-Degree Inspector for Admin Dashboard
   */
  static async getTeacherInspection(schoolId: string, teacherId: string): Promise<any> {
    const teacherQuery = `
      SELECT 
        sp.id,
        sp.employee_code,
        sp.first_name,
        sp.last_name,
        CONCAT(sp.first_name, ' ', sp.last_name) AS full_name,
        sp.gender,
        sp.qualification,
        sp.department,
        sp.designation,
        sp.joining_date,
        sp.phone,
        sp.photo_url,
        sp.photo_url AS avatar_url,
        u.identifier AS username,
        u.email
      FROM staff_profiles sp
      JOIN users u ON sp.user_id = u.id
      WHERE sp.id = $1 AND u.school_id = $2;
    `;
    const { rows: tRows } = await pool.query(teacherQuery, [teacherId, schoolId]);
    if (tRows.length === 0) return null;
    const teacher = tRows[0];

    // Class Teacher assignments
    const ctQuery = `
      SELECT c.name AS class_name, s.name AS section_name
      FROM staff_assignments sa
      JOIN classes c ON sa.class_id = c.id
      JOIN sections s ON sa.section_id = s.id
      WHERE sa.staff_id = $1 AND sa.assignment_type = 'CLASS_TEACHER';
    `;
    const { rows: ctAssignments } = await pool.query(ctQuery, [teacherId]);

    // Subjects taught
    const subQuery = `
      SELECT 
        c.name AS class_name,
        s.name AS section_name,
        sub.name AS subject_name,
        sub.code AS subject_code
      FROM teacher_subject_allocations tsa
      JOIN classes c ON tsa.class_id = c.id
      JOIN sections s ON tsa.section_id = s.id
      JOIN subjects sub ON tsa.subject_id = sub.id
      WHERE tsa.staff_id = $1
      ORDER BY c.sort_order NULLS LAST, NULLIF(regexp_replace(c.name, '\\D', '', 'g'), '')::int NULLS FIRST, c.name ASC, s.name ASC, sub.name ASC;
    `;
    const { rows: subjectsTaught } = await pool.query(subQuery, [teacherId]);

    // Today's classes
    const ttQuery = `
      SELECT 
        c.name AS class_name,
        s.name AS section_name,
        sub.name AS subject_name,
        p.start_time,
        p.end_time
      FROM timetable_slots ts
      JOIN classes c ON ts.class_id = c.id
      JOIN sections s ON ts.section_id = s.id
      JOIN subjects sub ON ts.subject_id = sub.id
      JOIN periods p ON ts.period_id = p.id
      WHERE ts.teacher_id = $1 AND ts.day_of_week = EXTRACT(ISODOW FROM CURRENT_DATE)
      ORDER BY p.start_time ASC;
    `;
    let todayClasses: any[] = [];
    try {
      const { rows } = await pool.query(ttQuery, [teacherId]);
      todayClasses = rows;
    } catch {
      // Graceful fallback
    }

    return {
      teacher,
      class_teacher_of: ctAssignments,
      subjects_taught: subjectsTaught,
      today_classes: todayClasses,
    };
  }

  /**
   * Photo Management: Update student photo_url
   */
  static async updateStudentPhoto(schoolId: string, studentId: string, photoUrl: string): Promise<any> {
    const oldQuery = `
      SELECT photo_url FROM student_profiles
      WHERE (id = $1 OR user_id = $1)
        AND user_id IN (SELECT id FROM users WHERE school_id = $2)
      LIMIT 1;
    `;
    const oldRes = await pool.query(oldQuery, [studentId, schoolId]);
    const oldPhotoUrl = oldRes.rows[0]?.photo_url;

    const query = `
      UPDATE student_profiles
      SET photo_url = $1, photo_updated_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE (id = $2 OR user_id = $2)
        AND user_id IN (SELECT id FROM users WHERE school_id = $3)
      RETURNING id, photo_url, photo_updated_at;
    `;
    const { rows } = await pool.query(query, [photoUrl, studentId, schoolId]);
    return {
      updated: rows[0] || null,
      oldPhotoUrl,
    };
  }

  /**
   * Photo Management: Delete student photo_url (set to NULL)
   */
  static async deleteStudentPhoto(schoolId: string, studentId: string): Promise<any> {
    const oldQuery = `
      SELECT photo_url FROM student_profiles
      WHERE (id = $1 OR user_id = $1)
        AND user_id IN (SELECT id FROM users WHERE school_id = $2)
      LIMIT 1;
    `;
    const oldRes = await pool.query(oldQuery, [studentId, schoolId]);
    const oldPhotoUrl = oldRes.rows[0]?.photo_url;

    const query = `
      UPDATE student_profiles
      SET photo_url = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE (id = $1 OR user_id = $1)
        AND user_id IN (SELECT id FROM users WHERE school_id = $2)
      RETURNING id, photo_url;
    `;
    const { rows } = await pool.query(query, [studentId, schoolId]);
    return {
      deleted: rows[0] || null,
      oldPhotoUrl,
    };
  }

  /**
   * Photo Management: Update staff photo_url
   */
  static async updateStaffPhoto(schoolId: string, staffId: string, photoUrl: string): Promise<any> {
    const oldQuery = `
      SELECT photo_url FROM staff_profiles
      WHERE (id = $1 OR user_id = $1)
        AND user_id IN (SELECT id FROM users WHERE school_id = $2)
      LIMIT 1;
    `;
    const oldRes = await pool.query(oldQuery, [staffId, schoolId]);
    const oldPhotoUrl = oldRes.rows[0]?.photo_url;

    const query = `
      UPDATE staff_profiles
      SET photo_url = $1, updated_at = CURRENT_TIMESTAMP
      WHERE (id = $2 OR user_id = $2)
        AND user_id IN (SELECT id FROM users WHERE school_id = $3)
      RETURNING id, photo_url;
    `;
    const { rows } = await pool.query(query, [photoUrl, staffId, schoolId]);
    return {
      updated: rows[0] || null,
      oldPhotoUrl,
    };
  }

  /**
   * Photo Management: Delete staff photo_url (set to NULL)
   */
  static async deleteStaffPhoto(schoolId: string, staffId: string): Promise<any> {
    const oldQuery = `
      SELECT photo_url FROM staff_profiles
      WHERE (id = $1 OR user_id = $1)
        AND user_id IN (SELECT id FROM users WHERE school_id = $2)
      LIMIT 1;
    `;
    const oldRes = await pool.query(oldQuery, [staffId, schoolId]);
    const oldPhotoUrl = oldRes.rows[0]?.photo_url;

    const query = `
      UPDATE staff_profiles
      SET photo_url = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE (id = $1 OR user_id = $1)
        AND user_id IN (SELECT id FROM users WHERE school_id = $2)
      RETURNING id, photo_url;
    `;
    const { rows } = await pool.query(query, [staffId, schoolId]);
    return {
      deleted: rows[0] || null,
      oldPhotoUrl,
    };
  }
}


