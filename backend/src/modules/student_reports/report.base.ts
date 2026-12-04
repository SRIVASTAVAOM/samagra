/**
 * Shared pieces of the Student Report engine.
 *
 * Students of a session: those with a fee enrollment in it (class/section of
 * that session), plus, for the current session, students not yet enrolled who
 * have a current class and have not left. Every report starts from this set.
 */
export type ColType = 'text' | 'number' | 'date' | 'percent';
export interface Column { key: string; label: string; type?: ColType }
export interface ReportResult {
  title: string;
  subtitle: string[];
  columns: Column[];
  rows: Record<string, unknown>[];
  totals?: Record<string, unknown> | null;
  landscape?: boolean;
  note?: string;
}

export type FilterType = 'session' | 'class' | 'section' | 'select' | 'date' | 'month' | 'number' | 'columns' | 'session2';
export interface FilterDef {
  key: string; label: string; type: FilterType;
  options?: [string, string][]; default?: string; required?: boolean; hint?: string;
}

/** Status filter shared by most reports */
export const STATUS_FILTER: FilterDef = {
  key: 'status', label: 'Students', type: 'select', default: 'STUDYING',
  options: [['STUDYING', 'Studying only'], ['ALL', 'All (incl. TC / left)'], ['EXITED', 'TC / left / passed out only']],
};

/**
 * Base set as a CTE named `b`. Params: $1 school, $2 session.
 * Columns are plain text/date values ready for reports.
 */
export const BASE_CTE = `
b AS (
  SELECT sp.id AS student_id,
         sp.admission_number AS adm_no,
         TRIM(CONCAT(sp.first_name, ' ', sp.last_name)) AS name,
         COALESCE(e.class_id, sp.current_class_id) AS class_id,
         CASE WHEN e.id IS NOT NULL THEN e.section_id ELSE sp.current_section_id END AS section_id,
         e.id AS enrollment_id,
         CASE
           WHEN e.exit_status = 'TC' OR (e.id IS NULL AND EXISTS (SELECT 1 FROM issued_documents d WHERE d.student_id = sp.id AND d.doc_type = 'TC' AND d.status = 'ISSUED')) THEN 'TC'
           WHEN e.exit_status = 'LEFT' THEN 'Left'
           WHEN e.exit_status = 'PASSED_OUT' THEN 'Passed Out'
           ELSE 'Studying'
         END AS status,
         INITCAP(NULLIF(COALESCE(NULLIF(sp.extra_data->>'gender', ''), sp.gender), '')) AS gender,
         sp.date_of_birth AS dob,
         sp.admission_date AS admission_date,
         COALESCE(NULLIF(sp.roll_number, ''), sp.extra_data->>'roll_no') AS roll_no,
         COALESCE(NULLIF(sp.father_name, ''), sp.extra_data->>'father_name') AS father_name,
         COALESCE(NULLIF(sp.mother_name, ''), sp.extra_data->>'mother_name') AS mother_name,
         NULLIF(sp.extra_data->>'father_mobile', '') AS father_mobile,
         NULLIF(sp.extra_data->>'mother_mobile', '') AS mother_mobile,
         COALESCE(NULLIF(sp.extra_data->>'father_mobile', ''), NULLIF(sp.extra_data->>'mother_mobile', ''), NULLIF(sp.emergency_phone, ''), NULLIF(u.phone, '')) AS mobile,
         COALESCE(NULLIF(sp.extra_data->>'student_email', ''), NULLIF(sp.extra_data->>'father_email', ''), u.email) AS email,
         COALESCE(NULLIF(sp.extra_data->>'address_line', ''), NULLIF(sp.address, ''), sp.extra_data->>'address') AS address,
         NULLIF(sp.extra_data->>'city', '') AS city,
         NULLIF(sp.extra_data->>'state', '') AS state,
         NULLIF(sp.extra_data->>'pin', '') AS pin,
         COALESCE(NULLIF(sp.extra_data->>'category', ''), NULLIF(sp.caste, '')) AS category,
         COALESCE(NULLIF(sp.religion, ''), sp.extra_data->>'religion') AS religion,
         COALESCE(NULLIF(sp.nationality, ''), sp.extra_data->>'nationality') AS nationality,
         NULLIF(sp.extra_data->>'mother_tongue', '') AS mother_tongue,
         NULLIF(sp.extra_data->>'blood_group', '') AS blood_group,
         COALESCE(NULLIF(sp.student_aadhar, ''), sp.extra_data->>'student_aadhar') AS aadhaar,
         NULLIF(sp.extra_data->>'pen_no', '') AS pen_no,
         NULLIF(sp.extra_data->>'apaar_id', '') AS apaar_id,
         NULLIF(sp.extra_data->>'rte', '') AS rte,
         NULLIF(sp.extra_data->>'transport', '') AS transport,
         NULLIF(sp.extra_data->>'previous_school', '') AS previous_school,
         NULLIF(sp.photo_url, '') AS photo_url,
         fc.name AS fee_category
    FROM student_profiles sp
    JOIN users u ON u.id = sp.user_id AND u.school_id = $1
    LEFT JOIN fee_enrollments e ON e.student_id = sp.id AND e.session_id = $2
    LEFT JOIN fee_categories fc ON fc.id = e.fee_category_id
   WHERE e.id IS NOT NULL
      OR ((SELECT is_current FROM academic_years WHERE id = $2)
          AND sp.current_class_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM fee_enrollments x WHERE x.student_id = sp.id AND x.exit_status IS NOT NULL))
),
bc AS (
  SELECT b.*, c.name AS class_name, s.name AS section,
         c.sort_order AS class_sort, NULLIF(regexp_replace(c.name, '\\D', '', 'g'), '')::int AS class_num
    FROM b LEFT JOIN classes c ON c.id = b.class_id LEFT JOIN sections s ON s.id = b.section_id
)`;

export const ORDER_CLASS = 'class_sort NULLS LAST, class_num NULLS FIRST, class_name, section NULLS FIRST';

/** Columns the Student Master List can show */
export const STUDENT_COLUMNS: (Column & { sql: string; group: string })[] = [
  { key: 'adm_no', label: 'Adm. No.', sql: 'adm_no', group: 'Basic' },
  { key: 'name', label: 'Student Name', sql: 'name', group: 'Basic' },
  { key: 'class_name', label: 'Class', sql: 'class_name', group: 'Basic' },
  { key: 'section', label: 'Section', sql: 'section', group: 'Basic' },
  { key: 'roll_no', label: 'Roll No.', sql: 'roll_no', group: 'Basic' },
  { key: 'gender', label: 'Gender', sql: 'gender', group: 'Basic' },
  { key: 'dob', label: 'Date of Birth', sql: 'dob', group: 'Basic', type: 'date' },
  { key: 'age', label: 'Age', sql: "EXTRACT(YEAR FROM age(CURRENT_DATE, dob))::int", group: 'Basic', type: 'number' },
  { key: 'admission_date', label: 'Admission Date', sql: 'admission_date', group: 'Basic', type: 'date' },
  { key: 'status', label: 'Status', sql: 'status', group: 'Basic' },
  { key: 'father_name', label: 'Father Name', sql: 'father_name', group: 'Parents' },
  { key: 'mother_name', label: 'Mother Name', sql: 'mother_name', group: 'Parents' },
  { key: 'father_mobile', label: 'Father Mobile', sql: 'father_mobile', group: 'Parents' },
  { key: 'mother_mobile', label: 'Mother Mobile', sql: 'mother_mobile', group: 'Parents' },
  { key: 'mobile', label: 'Mobile', sql: 'mobile', group: 'Parents' },
  { key: 'email', label: 'Email', sql: 'email', group: 'Parents' },
  { key: 'address', label: 'Address', sql: 'address', group: 'Address' },
  { key: 'city', label: 'City', sql: 'city', group: 'Address' },
  { key: 'state', label: 'State', sql: 'state', group: 'Address' },
  { key: 'pin', label: 'PIN', sql: 'pin', group: 'Address' },
  { key: 'category', label: 'Category', sql: 'category', group: 'Other' },
  { key: 'religion', label: 'Religion', sql: 'religion', group: 'Other' },
  { key: 'nationality', label: 'Nationality', sql: 'nationality', group: 'Other' },
  { key: 'mother_tongue', label: 'Mother Tongue', sql: 'mother_tongue', group: 'Other' },
  { key: 'blood_group', label: 'Blood Group', sql: 'blood_group', group: 'Other' },
  { key: 'aadhaar', label: 'Aadhaar No.', sql: 'aadhaar', group: 'IDs' },
  { key: 'pen_no', label: 'PEN No.', sql: 'pen_no', group: 'IDs' },
  { key: 'apaar_id', label: 'APAAR ID', sql: 'apaar_id', group: 'IDs' },
  { key: 'rte', label: 'RTE', sql: 'rte', group: 'Other' },
  { key: 'transport', label: 'Transport', sql: 'transport', group: 'Other' },
  { key: 'previous_school', label: 'Previous School', sql: 'previous_school', group: 'Other' },
  { key: 'fee_category', label: 'Fee Category', sql: 'fee_category', group: 'Other' },
];

/** Attributes a strength report can group by */
export const GROUP_BY: Record<string, { label: string; sql: string }> = {
  category: { label: 'Category', sql: "COALESCE(NULLIF(category, ''), 'Not given')" },
  religion: { label: 'Religion', sql: "COALESCE(NULLIF(religion, ''), 'Not given')" },
  mother_tongue: { label: 'Mother Tongue', sql: "COALESCE(NULLIF(mother_tongue, ''), 'Not given')" },
  nationality: { label: 'Nationality', sql: "COALESCE(NULLIF(nationality, ''), 'Not given')" },
  blood_group: { label: 'Blood Group', sql: "COALESCE(NULLIF(blood_group, ''), 'Not given')" },
  rte: { label: 'RTE', sql: "COALESCE(NULLIF(rte, ''), 'Not given')" },
  transport: { label: 'Transport', sql: "COALESCE(NULLIF(transport, ''), 'Not given')" },
  fee_category: { label: 'Fee Category', sql: "COALESCE(fee_category, 'Not in fees')" },
};

/** Fields the Missing Data report can check */
export const CHECKABLE: Record<string, string> = {
  dob: 'Date of Birth', gender: 'Gender', father_name: 'Father Name', mother_name: 'Mother Name', mobile: 'Mobile',
  address: 'Address', category: 'Category', aadhaar: 'Aadhaar No.', pen_no: 'PEN No.', apaar_id: 'APAAR ID',
  roll_no: 'Roll No.', section: 'Section', photo_url: 'Photo', blood_group: 'Blood Group',
};

export const DOC_TYPES = ['Student Photo', 'Birth Certificate', 'Transfer Certificate (TC)', 'Aadhaar Card', 'Previous Report Card', 'Caste Certificate', 'Parent ID Proof'];

export function statusWhere(status: string | undefined): string {
  if (status === 'ALL') return 'TRUE';
  if (status === 'EXITED') return "status <> 'Studying'";
  return "status = 'Studying'";
}
