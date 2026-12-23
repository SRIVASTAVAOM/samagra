/** Staff bulk upload: the sample CSV and the CSV reader. */

export const STAFF_CSV_COLUMNS = [
  'employee_code', 'first_name', 'last_name', 'father_husband_name', 'gender', 'date_of_birth',
  'blood_group', 'marital_status', 'category', 'phone', 'emergency_phone', 'email', 'address',
  'role', 'staff_type', 'designation', 'department', 'qualification', 'experience_years', 'joining_date',
  'aadhaar_no', 'pan_no', 'bank_account_no', 'bank_ifsc', 'uan_no', 'esi_no',
  'class_name', 'section_name', 'subject_name', 'is_class_teacher',
] as const;

/** Example rows start with this code, and are left out when the file is uploaded. */
const SAMPLE_PREFIX = 'SAMPLE-';

const SAMPLE_ROWS: string[][] = [
  [
    `${SAMPLE_PREFIX}1`, 'Priya', 'Verma', 'Mahesh Verma', 'FEMALE', '15-08-1990',
    'B+', 'MARRIED', 'GEN', '9876500001', '9876500002', 'priya@example.com', '12, Gandhi Nagar, Aligarh',
    'TEACHER', 'TEACHING', 'TGT', 'Science', 'M.Sc, B.Ed', '6', '01-04-2022',
    '999900001111', 'ABCDE1234F', '12345678901', 'SBIN0001234', '100000000001', '1000000001',
    'Grade 10', 'Section A', 'Science', 'true',
  ],
  [
    `${SAMPLE_PREFIX}2`, 'Ramesh', 'Kumar', 'Suresh Kumar', 'MALE', '20-01-1985',
    'O+', 'MARRIED', 'OBC', '9876500003', '', '', 'Station Road, Aligarh',
    'TEACHER', 'NON_TEACHING', 'Clerk', 'Office', 'B.Com', '10', '15-07-2019',
    '', '', '', '', '', '',
    '', '', '', '',
  ],
];

const quote = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function downloadStaffSampleCsv() {
  const csv = [[...STAFF_CSV_COLUMNS], ...SAMPLE_ROWS].map((r) => r.map(quote).join(',')).join('\r\n');
  // The leading mark makes Excel read Hindi text correctly
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'staff_sample_template.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/** Splits CSV text into rows; commas, quotes and line breaks inside "..." stay in the value. */
function readCsv(text: string): { line: number; cells: string[] }[] {
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let startLine = 1;
  const endRow = () => {
    cells.push(cell.trim());
    if (cells.some(Boolean)) rows.push({ line: startLine, cells });
    cells = [];
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n') line++;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === ',') { cells.push(cell.trim()); cell = ''; }
    else if (c === '\n') { endRow(); startLine = line; }
    else if (c !== '\r') cell += c;
  }
  if (quoted) throw new Error(`A quote mark (") opened in line ${startLine} is never closed.`);
  endRow();
  return rows;
}

const ALIASES: Record<string, string> = {
  emp_code: 'employee_code', name: 'first_name', class: 'class_name', section: 'section_name', subject: 'subject_name',
  dob: 'date_of_birth', mobile: 'phone', father_name: 'father_husband_name', husband_name: 'father_husband_name',
  aadhar_no: 'aadhaar_no', aadhaar: 'aadhaar_no', aadhar: 'aadhaar_no', pan: 'pan_no', experience: 'experience_years',
  account_no: 'bank_account_no', ifsc: 'bank_ifsc', ifsc_code: 'bank_ifsc', uan: 'uan_no', esi: 'esi_no',
};

/** One staff row; `csv_row` is its line in the file, used in the upload result. */
export type StaffCsvRow = Partial<Record<(typeof STAFF_CSV_COLUMNS)[number], string>> & { csv_row: number };

export function parseStaffCsv(text: string): { rows: StaffCsvRow[]; samplesLeftOut: number; unknownColumns: string[] } {
  const [head, ...body] = readCsv(text.replace(/^\uFEFF/, ''));
  if (!head || !body.length) throw new Error('CSV must contain a header row and at least 1 data row.');

  const known = new Set<string>(STAFF_CSV_COLUMNS);
  const headers = head.cells.map((h) => {
    const key = h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    return known.has(key) ? key : ALIASES[key] ?? key;
  });
  if (!headers.includes('employee_code') || !headers.includes('first_name')) {
    throw new Error('The columns "employee_code" and "first_name" are required. Download the sample CSV and fill it in.');
  }

  const all = body.map(({ line, cells }) => {
    if (cells.slice(headers.length).some(Boolean)) {
      throw new Error(`Line ${line} has more values than there are columns. Put values that contain a comma inside "quotes".`);
    }
    const row: Record<string, string | number> = { csv_row: line };
    headers.forEach((h, i) => { if (known.has(h) && !row[h]) row[h] = cells[i] ?? ''; });
    return row as StaffCsvRow;
  });
  const rows = all.filter((r) => !r.employee_code?.toUpperCase().startsWith(SAMPLE_PREFIX));
  if (!rows.length) throw new Error('Only the example rows were found. Add your staff below them and choose the file again.');
  return {
    rows,
    samplesLeftOut: all.length - rows.length,
    unknownColumns: head.cells.filter((h, i) => h && !known.has(headers[i])),
  };
}
