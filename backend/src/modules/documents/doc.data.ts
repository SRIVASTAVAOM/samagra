/**
 * Data mapping: fills document fields for a student from the ERP database
 * (student profile and admission fields, class history, attendance, fees).
 * Values the ERP does not hold stay empty for manual entry.
 */
import { Db, one, many, toPaise } from '../fees/fee.lib';

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
  'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const ORD = ['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth',
  'Thirteenth', 'Fourteenth', 'Fifteenth', 'Sixteenth', 'Seventeenth', 'Eighteenth', 'Nineteenth', 'Twentieth', 'Twenty First',
  'Twenty Second', 'Twenty Third', 'Twenty Fourth', 'Twenty Fifth', 'Twenty Sixth', 'Twenty Seventh', 'Twenty Eighth', 'Twenty Ninth',
  'Thirtieth', 'Thirty First'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function below100(n: number) { return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`; }
function yearWords(y: number) {
  if (y >= 2000) return `Two Thousand${y % 1000 ? ' ' + (y % 1000 >= 100 ? `${ONES[Math.floor((y % 1000) / 100)]} Hundred ${below100(y % 100)}`.trim() : below100(y % 100)) : ''}`;
  return `${below100(Math.floor(y / 100))} ${below100(y % 100)}`.trim();
}
/** '2015-01-05' -> 'Fifth January Two Thousand Fifteen' */
export function dateInWords(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  if (!m) return '';
  return `${ORD[Number(m[3])]} ${MONTHS[Number(m[2]) - 1]} ${yearWords(Number(m[1]))}`;
}
/** '2015-01-05' -> '05-01-2015' */
export function dmy(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}
/** Accepts DD-MM-YYYY or YYYY-MM-DD; returns YYYY-MM-DD or null */
export function toIso(v: string | null | undefined): string | null {
  const s = String(v ?? '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return s;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}
const title = (s: unknown) => String(s ?? '').toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (_, a, b) => a + b.toUpperCase());

export interface Prefill {
  values: Record<string, string>;
  student: { id: string; name: string; admission_number: string; is_active: boolean };
  enrollment: { id: number; session_id: string; session_name: string; class_name: string; section: string | null; exit_status: string | null } | null;
  periods: { id: number; code: string; name: string }[];
  balances: { session_name: string; balance: number }[];
}

export async function prefillStudent(db: Db, schoolId: string, studentId: string): Promise<Prefill | null> {
  const st = await one(db, `
    SELECT sp.id, sp.admission_number, TRIM(CONCAT(sp.first_name, ' ', sp.last_name)) AS name, sp.father_name, sp.mother_name,
           sp.date_of_birth::text AS dob, sp.gender, sp.nationality, sp.religion, sp.caste, sp.address, sp.student_aadhar,
           sp.admission_date::text AS admission_date, sp.roll_number, sp.is_active, COALESCE(sp.extra_data, '{}'::jsonb) AS x,
           c.name AS class_name, s.name AS section, sp.current_class_id
      FROM student_profiles sp JOIN users u ON u.id = sp.user_id
      LEFT JOIN classes c ON c.id = sp.current_class_id LEFT JOIN sections s ON s.id = sp.current_section_id
     WHERE sp.id = $1 AND u.school_id = $2`, [studentId, schoolId]);
  if (!st) return null;
  const x = st.x as Record<string, any>;
  const school = await one(db, `SELECT name, address, contact_phone, contact_email, COALESCE(branding_config, '{}'::jsonb) AS b FROM schools WHERE id = $1`, [schoolId]);

  // Enrollment for the document: the current session's, else the latest
  const en = await one(db, `
    SELECT e.id, e.session_id, y.label AS session_name, y.start_date::text AS start_date, y.end_date::text AS end_date,
           c.name AS class_name, c.id AS class_id, se.name AS section, e.exit_status
      FROM fee_enrollments e JOIN academic_years y ON y.id = e.session_id JOIN classes c ON c.id = e.class_id
      LEFT JOIN sections se ON se.id = e.section_id
     WHERE e.student_id = $1 ORDER BY y.is_current DESC, y.start_date DESC LIMIT 1`, [studentId]);
  const first = await one(db, `
    SELECT c.name FROM fee_enrollments e JOIN academic_years y ON y.id = e.session_id JOIN classes c ON c.id = e.class_id
     WHERE e.student_id = $1 ORDER BY y.start_date LIMIT 1`, [studentId]);

  const classId = en?.class_id ?? st.current_class_id;
  let promotion = '';
  if (classId) {
    const order = await many(db, `
      SELECT c.id, c.name FROM classes c WHERE c.school_id = $1
       ORDER BY c.sort_order NULLS LAST, NULLIF(regexp_replace(c.name, '\\D', '', 'g'), '')::int NULLS FIRST, c.name`, [schoolId]);
    const i = order.findIndex((c) => c.id === classId);
    promotion = i >= 0 && order[i + 1] ? `Yes, to ${order[i + 1].name}` : '';
  }

  // Attendance in the enrollment's session (or all records)
  const att = await one(db, `
    SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'PRESENT')::int AS present
      FROM student_attendance_records WHERE student_id = $1 AND ($2::date IS NULL OR attendance_date BETWEEN $2 AND $3)`,
  [studentId, en?.start_date ?? null, en?.end_date ?? null]);

  // Fees paid up to: last month, in order, whose dues are all paid
  let paidUpto = '';
  let periods: { id: number; code: string; name: string }[] = [];
  if (en) {
    periods = await many(db, 'SELECT id, code, name FROM fee_periods WHERE session_id = $1 ORDER BY sort_order', [en.session_id]);
    const per = await many(db, `
      SELECT period_id, SUM(balance) AS balance FROM v_due_status
       WHERE enrollment_id = $1 AND period_id IS NOT NULL GROUP BY period_id`, [en.id]);
    const bal = new Map(per.map((p) => [Number(p.period_id), toPaise(p.balance)]));
    for (const p of periods) {
      if (!bal.has(p.id)) continue;
      if ((bal.get(p.id) ?? 0) > 0) break;
      paidUpto = p.name;
    }
  }
  const balances = (await many(db, `
    SELECT y.label AS session_name, SUM(b.balance) AS balance
      FROM v_student_balance b JOIN academic_years y ON y.id = b.session_id
     WHERE b.student_id = $1 GROUP BY y.label, y.start_date HAVING SUM(b.balance) > 0 ORDER BY y.start_date`, [studentId]))
    .map((r) => ({ session_name: r.session_name, balance: Number(r.balance) }));

  const dob = st.dob ?? toIso(x.date_of_birth);
  const values: Record<string, string> = {
    school_name: school?.name ?? '',
    school_address: school?.address ?? '',
    school_phone: school?.contact_phone ?? school?.b?.phone ?? '',
    school_email: school?.contact_email ?? school?.b?.email ?? '',
    admission_number: st.admission_number ?? '',
    student_name: x.student_name || st.name || '',
    father_name: x.father_name || st.father_name || '',
    mother_name: x.mother_name || st.mother_name || '',
    date_of_birth: dmy(dob),
    dob_in_words: dateInWords(dob),
    gender: title(x.gender || st.gender),
    nationality: x.nationality || st.nationality || '',
    category: x.category || st.caste || '',
    religion: x.religion || st.religion || '',
    student_aadhar: x.student_aadhar || st.student_aadhar || '',
    pen_no: x.pen_no || '',
    apaar_id: x.apaar_id || '',
    address: [x.address_line || x.address || st.address, x.city, x.state, x.pin].filter(Boolean).join(', '),
    admission_date: dmy(st.admission_date ?? toIso(x.admission_date)),
    class_at_admission: first?.name ?? st.class_name ?? '',
    current_class: en?.class_name ?? st.class_name ?? '',
    section: en?.section ?? st.section ?? '',
    roll_no: x.roll_no || st.roll_number || '',
    promotion_qualified: promotion,
    working_days: att?.total ? String(att.total) : '',
    days_present: att?.total ? String(att.present) : '',
    fees_paid_upto: paidUpto,
  };
  if (!values.nationality) values.nationality = 'Indian';
  return {
    values,
    student: { id: st.id, name: values.student_name, admission_number: st.admission_number, is_active: st.is_active },
    enrollment: en ? { id: Number(en.id), session_id: en.session_id, session_name: en.session_name, class_name: en.class_name, section: en.section, exit_status: en.exit_status } : null,
    periods, balances,
  };
}
