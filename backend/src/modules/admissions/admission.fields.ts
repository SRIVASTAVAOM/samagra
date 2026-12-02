/**
 * Every admission field in one place. The admission form, the Excel template
 * and the Excel import all use this list, so a field added here appears in all
 * three. `label` is the exact Excel column header.
 */
export type FieldKind = 'text' | 'date' | 'enum' | 'mobile' | 'email' | 'digits' | 'number';

export type AdmissionField = {
  key: string;
  label: string;
  group: 'Admission' | 'Student' | 'Father' | 'Mother' | 'Guardian' | 'Address';
  kind: FieldKind;
  max?: number;
  digits?: number;
  options?: string[];
  /** Required in the admission form. */
  required?: boolean;
  /** Required in the Excel import (row is skipped when blank). */
  excelRequired?: boolean;
  hint?: string;
};

export const ADMISSION_FIELDS: AdmissionField[] = [
  // Admission
  { key: 'admission_number', label: 'Admission No', group: 'Admission', kind: 'text', max: 50, required: true, hint: 'Leave blank in Excel to get the next number automatically' },
  { key: 'admission_date', label: 'Admission Date', group: 'Admission', kind: 'date', hint: 'DD-MM-YYYY. Blank = today' },
  { key: 'class_name', label: 'Class', group: 'Admission', kind: 'text', max: 50, required: true, excelRequired: true },
  { key: 'section_name', label: 'Section', group: 'Admission', kind: 'text', max: 20, required: true },
  { key: 'roll_no', label: 'Roll No', group: 'Admission', kind: 'text', max: 20 },
  { key: 'rte', label: 'RTE Admission', group: 'Admission', kind: 'enum', options: ['Yes', 'No'] },
  { key: 'transport', label: 'Transport Required', group: 'Admission', kind: 'enum', options: ['Yes', 'No'] },

  // Student
  { key: 'student_name', label: 'Student Name', group: 'Student', kind: 'text', max: 120, required: true, excelRequired: true },
  { key: 'gender', label: 'Gender', group: 'Student', kind: 'enum', options: ['Male', 'Female', 'Other'], required: true },
  { key: 'date_of_birth', label: 'Date of Birth', group: 'Student', kind: 'date', required: true, hint: 'DD-MM-YYYY' },
  { key: 'blood_group', label: 'Blood Group', group: 'Student', kind: 'enum', options: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] },
  { key: 'category', label: 'Category', group: 'Student', kind: 'enum', options: ['General', 'OBC', 'SC', 'ST', 'EWS'] },
  { key: 'religion', label: 'Religion', group: 'Student', kind: 'text', max: 40 },
  { key: 'nationality', label: 'Nationality', group: 'Student', kind: 'text', max: 40 },
  { key: 'mother_tongue', label: 'Mother Tongue', group: 'Student', kind: 'text', max: 40 },
  { key: 'student_aadhar', label: 'Student Aadhaar No', group: 'Student', kind: 'digits', digits: 12 },
  { key: 'pen_no', label: 'PEN No', group: 'Student', kind: 'digits', digits: 11, hint: '11-digit Permanent Education Number' },
  { key: 'apaar_id', label: 'APAAR ID', group: 'Student', kind: 'digits', digits: 12, hint: '12-digit APAAR ID' },
  { key: 'student_email', label: 'Student Email', group: 'Student', kind: 'email' },
  { key: 'previous_school', label: 'Previous School', group: 'Student', kind: 'text', max: 150 },
  { key: 'previous_class', label: 'Previous Class', group: 'Student', kind: 'text', max: 50 },
  { key: 'tc_number', label: 'TC No', group: 'Student', kind: 'text', max: 40 },
  { key: 'medical_notes', label: 'Medical Notes', group: 'Student', kind: 'text', max: 300 },

  // Father
  { key: 'father_name', label: 'Father Name', group: 'Father', kind: 'text', max: 120, required: true },
  { key: 'father_mobile', label: 'Father Mobile', group: 'Father', kind: 'mobile', hint: 'At least one of Father / Mother mobile is required in the form' },
  { key: 'father_occupation', label: 'Father Occupation', group: 'Father', kind: 'text', max: 80 },
  { key: 'father_qualification', label: 'Father Qualification', group: 'Father', kind: 'text', max: 80 },
  { key: 'father_email', label: 'Father Email', group: 'Father', kind: 'email' },
  { key: 'father_aadhar', label: 'Father Aadhaar No', group: 'Father', kind: 'digits', digits: 12 },
  { key: 'father_income', label: 'Father Annual Income', group: 'Father', kind: 'number' },

  // Mother
  { key: 'mother_name', label: 'Mother Name', group: 'Mother', kind: 'text', max: 120, required: true },
  { key: 'mother_mobile', label: 'Mother Mobile', group: 'Mother', kind: 'mobile' },
  { key: 'mother_occupation', label: 'Mother Occupation', group: 'Mother', kind: 'text', max: 80 },
  { key: 'mother_qualification', label: 'Mother Qualification', group: 'Mother', kind: 'text', max: 80 },
  { key: 'mother_email', label: 'Mother Email', group: 'Mother', kind: 'email' },
  { key: 'mother_aadhar', label: 'Mother Aadhaar No', group: 'Mother', kind: 'digits', digits: 12 },

  // Guardian
  { key: 'guardian_name', label: 'Guardian Name', group: 'Guardian', kind: 'text', max: 120 },
  { key: 'guardian_relation', label: 'Guardian Relation', group: 'Guardian', kind: 'text', max: 40 },
  { key: 'guardian_mobile', label: 'Guardian Mobile', group: 'Guardian', kind: 'mobile' },
  { key: 'guardian_address', label: 'Guardian Address', group: 'Guardian', kind: 'text', max: 300 },

  // Address
  { key: 'address', label: 'Address', group: 'Address', kind: 'text', max: 300 },
  { key: 'city', label: 'City', group: 'Address', kind: 'text', max: 80 },
  { key: 'state', label: 'State', group: 'Address', kind: 'text', max: 80 },
  { key: 'pin', label: 'PIN Code', group: 'Address', kind: 'digits', digits: 6 },
];

export const FIELD_BY_KEY = Object.fromEntries(ADMISSION_FIELDS.map((f) => [f.key, f]));

const pad = (n: number) => String(n).padStart(2, '0');

/** Accepts a JS Date, Excel serial number, DD-MM-YYYY, DD/MM/YYYY or YYYY-MM-DD. Returns YYYY-MM-DD or null. */
export function toIsoDate(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  }
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = String(v).trim();
  let y: number, m: number, d: number;
  let match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) { y = +match[1]; m = +match[2]; d = +match[3]; }
  else {
    match = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (!match) return null;
    d = +match[1]; m = +match[2]; y = +match[3];
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/**
 * Checks one value. Returns the cleaned value (null when blank) or an error message.
 */
export function checkValue(field: AdmissionField, raw: unknown): { value: string | null; error?: string } {
  if (raw === null || raw === undefined) return { value: null };
  if (typeof raw === 'object' && !(raw instanceof Date)) {
    // ExcelJS rich text / hyperlink / formula result cells
    const o = raw as { text?: unknown; result?: unknown; richText?: Array<{ text: string }> };
    raw = o.richText ? o.richText.map((r) => r.text).join('') : o.result ?? o.text ?? '';
  }
  if (field.kind === 'date') {
    if (raw === '' || (typeof raw === 'string' && !raw.trim())) return { value: null };
    const iso = toIsoDate(raw);
    if (!iso) return { value: null, error: `${field.label} must be a valid date (DD-MM-YYYY)` };
    return { value: iso };
  }
  const s = String(raw).trim();
  if (!s) return { value: null };
  switch (field.kind) {
    case 'mobile': {
      const digits = s.replace(/[\s-]/g, '').replace(/^\+?91(?=\d{10}$)/, '');
      return /^[6-9]\d{9}$/.test(digits) ? { value: digits } : { value: null, error: `${field.label} must be a 10-digit mobile number` };
    }
    case 'digits': {
      const digits = s.replace(/\s/g, '');
      return new RegExp(`^\\d{${field.digits}}$`).test(digits)
        ? { value: digits }
        : { value: null, error: `${field.label} must be exactly ${field.digits} digits` };
    }
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? { value: s.toLowerCase() } : { value: null, error: `${field.label} is not a valid email` };
    case 'number': {
      const n = Number(s.replace(/,/g, ''));
      return Number.isFinite(n) && n >= 0 && n <= 1e10 ? { value: String(n) } : { value: null, error: `${field.label} must be a number` };
    }
    case 'enum': {
      const hit = field.options!.find((o) => o.toLowerCase() === s.toLowerCase());
      return hit ? { value: hit } : { value: null, error: `${field.label} must be one of: ${field.options!.join(', ')}` };
    }
    default:
      return s.length <= (field.max ?? 200) ? { value: s } : { value: null, error: `${field.label} is too long (max ${field.max})` };
  }
}
