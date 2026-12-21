/**
 * Staff > Payroll: shared helpers (month dates, attendance, salary calculation, activity log).
 *
 * Payable days = days in month - absent days (not covered by approved leave) - 0.5 x half days.
 * Days not marked in Staff Attendance are not deducted.
 * A prorated head pays round(amount x payable days / days in month); a fixed head pays its full amount.
 */
import { AuthenticatedRequest } from '../../types/auth.types';
import { AppError, badRequest, Db, many } from '../fees/fee.lib';

export interface PayUser { userId: string; schoolId: string; identifier: string }

export function payUser(req: AuthenticatedRequest): PayUser {
  const u = req.user;
  if (!u) throw new AppError(401, 'UNAUTHORIZED', 'Please sign in');
  if (!u.schoolId) throw new AppError(403, 'FORBIDDEN', 'No school is linked to this account');
  return { userId: u.userId, schoolId: u.schoolId, identifier: u.identifier };
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** 'YYYY-MM' -> 'YYYY-MM-01' */
export function monthStart(month: unknown): string {
  if (typeof month !== 'string' || !MONTH_RE.test(month)) throw badRequest('BAD_MONTH', 'Month must be in YYYY-MM format');
  return `${month}-01`;
}

/** Number of days in a 'YYYY-MM-01' month. */
export function daysInMonth(start: string): number {
  const [y, m] = start.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export interface LogEntry {
  action: string;
  entity: string;
  entityId?: number | null;
  staffId?: string | null;
  month?: string | null; // 'YYYY-MM-01'
  field?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  details?: unknown;
}

const asText = (v: unknown): string | null =>
  v === undefined || v === null || v === '' ? null : typeof v === 'object' ? JSON.stringify(v) : String(v);

/** Writes one activity log row with the login id and name of the user, and the time. */
export async function logActivity(db: Db, u: PayUser, e: LogEntry): Promise<void> {
  await db.query(
    `INSERT INTO payroll_activity_logs
       (school_id, user_id, user_identifier, user_name, action, entity, entity_id, staff_id, month, field, old_value, new_value, details)
     SELECT $1, $2, COALESCE(us.identifier, $3), COALESCE(p.full_name, us.identifier, $3),
            $4, $5, $6, $7, $8::date, $9, $10, $11, $12::jsonb
       FROM (SELECT 1) x
       LEFT JOIN users us ON us.id = $2
       LEFT JOIN admin_user_profiles p ON p.user_id = $2`,
    [
      u.schoolId, u.userId, u.identifier, e.action, e.entity, e.entityId ?? null, e.staffId ?? null, e.month ?? null,
      e.field ?? null, asText(e.oldValue), asText(e.newValue), e.details === undefined ? null : JSON.stringify(e.details),
    ]
  );
}

export interface StaffAttendance { present: number; absent: number; leave: number; half: number }

/** Attendance counts of every staff member of the school for one month ('YYYY-MM-01'). */
export async function fetchAttendance(db: Db, schoolId: string, start: string): Promise<Map<string, StaffAttendance>> {
  const rows = await many<{ staff_id: string } & StaffAttendance>(db, `
    WITH b AS (SELECT $2::date AS s, ($2::date + INTERVAL '1 month' - INTERVAL '1 day')::date AS e),
    leave_dates AS (
      SELECT DISTINCT l.staff_id, d::date AS dt
        FROM staff_leaves l CROSS JOIN b
        CROSS JOIN LATERAL generate_series(GREATEST(l.start_date, b.s), LEAST(l.end_date, b.e), INTERVAL '1 day') d
       WHERE l.school_id = $1 AND l.status = 'APPROVED' AND l.start_date <= b.e AND l.end_date >= b.s
    ),
    att AS (
      SELECT a.staff_id, a.attendance_date AS dt, a.status
        FROM staff_attendance_records a CROSS JOIN b
       WHERE a.school_id = $1 AND a.attendance_date BETWEEN b.s AND b.e
    ),
    hd AS (
      SELECT DISTINCT h.staff_id, (h.leave_at AT TIME ZONE 'Asia/Kolkata')::date AS dt
        FROM half_days h CROSS JOIN b
       WHERE h.school_id = $1 AND h.person_type = 'STAFF' AND h.staff_id IS NOT NULL
         AND (h.leave_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN b.s AND b.e
    )
    SELECT s.id AS staff_id,
      (SELECT count(*) FROM att WHERE att.staff_id = s.id AND att.status = 'PRESENT')::int AS present,
      (SELECT count(*) FROM att WHERE att.staff_id = s.id AND att.status = 'ABSENT'
          AND NOT EXISTS (SELECT 1 FROM leave_dates ld WHERE ld.staff_id = s.id AND ld.dt = att.dt))::int AS absent,
      (SELECT count(*) FROM leave_dates ld WHERE ld.staff_id = s.id)::int AS leave,
      (SELECT count(*) FROM hd WHERE hd.staff_id = s.id
          AND NOT EXISTS (SELECT 1 FROM leave_dates ld WHERE ld.staff_id = s.id AND ld.dt = hd.dt)
          AND NOT EXISTS (SELECT 1 FROM att WHERE att.staff_id = s.id AND att.dt = hd.dt AND att.status = 'ABSENT'))::int AS half
      FROM staff_profiles s JOIN users u ON u.id = s.user_id
     WHERE u.school_id = $1`, [schoolId, start]);
  return new Map(rows.map((r) => [r.staff_id, { present: r.present, absent: r.absent, leave: r.leave, half: r.half }]));
}

/** Payable days from attendance (never below 0). */
export function autoPayableDays(days: number, a: StaffAttendance): number {
  return Math.max(0, days - a.absent - 0.5 * a.half);
}

/** Re-works the head amounts that were not edited by hand, then the line totals. */
export async function recalcLine(db: Db, lineId: number): Promise<void> {
  await db.query(
    `UPDATE payroll_line_items i
        SET amount = CASE WHEN i.prorate THEN ROUND(i.full_amount * l.payable_days / l.days_in_month) ELSE i.full_amount END
       FROM payroll_lines l
      WHERE l.id = i.line_id AND i.line_id = $1 AND NOT i.is_manual`, [lineId]);
  await db.query(
    `UPDATE payroll_lines l
        SET gross = COALESCE(t.g, 0), deductions = COALESCE(t.d, 0), net = COALESCE(t.g, 0) - COALESCE(t.d, 0), updated_at = now()
       FROM (SELECT SUM(amount) FILTER (WHERE head_type = 'EARNING') AS g,
                    SUM(amount) FILTER (WHERE head_type = 'DEDUCTION') AS d
               FROM payroll_line_items WHERE line_id = $1) t
      WHERE l.id = $1`, [lineId]);
}

/** Active staff of the school, by name. */
export const ACTIVE_STAFF_SQL = `
  SELECT s.id, TRIM(CONCAT(s.first_name, ' ', s.last_name)) AS name, s.employee_code, s.designation,
         s.bank_account_no, s.bank_ifsc
    FROM staff_profiles s JOIN users u ON u.id = s.user_id
   WHERE u.school_id = $1 AND COALESCE(s.is_active, TRUE) AND COALESCE(u.is_active, TRUE)
   ORDER BY name`;

export interface StructureItem { head_id: number; head_name: string; head_type: 'EARNING' | 'DEDUCTION'; prorate: boolean; amount: number }

/** Head-wise amounts of the salary structure in force for each staff member in a month ('YYYY-MM-01'). */
export async function structuresInForce(db: Db, schoolId: string, start: string): Promise<Map<string, StructureItem[]>> {
  const rows = await many<{ staff_id: string } & StructureItem>(db, `
    WITH cur AS (
      SELECT DISTINCT ON (st.staff_id) st.staff_id, st.id
        FROM staff_salary_structures st
       WHERE st.school_id = $1 AND st.effective_from <= $2::date
       ORDER BY st.staff_id, st.effective_from DESC
    )
    SELECT cur.staff_id, h.id AS head_id, h.name AS head_name, h.head_type, h.prorate, it.amount::float AS amount
      FROM cur
      JOIN staff_salary_structure_items it ON it.structure_id = cur.id
      JOIN salary_heads h ON h.id = it.head_id
     ORDER BY h.sort_order, h.id`, [schoolId, start]);
  const map = new Map<string, StructureItem[]>();
  for (const r of rows) {
    const { staff_id, ...item } = r;
    if (!map.has(staff_id)) map.set(staff_id, []);
    map.get(staff_id)!.push(item);
  }
  return map;
}
