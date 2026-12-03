/**
 * Document types, their fields and the layout schema of the Document Template Engine.
 *
 * A document type (TC now; Bonafide, Character certificate ... later) declares the
 * fields it can print. A template is a JSON layout: page margins, a letterhead
 * background, a "flow" list of numbered label/value rows that lay themselves out,
 * and freely placed items (text with {{field}} placeholders, images, lines).
 * All positions and sizes are in millimetres on an A4 portrait page.
 */
import { z } from 'zod';

export type FieldSource = 'auto' | 'manual';
export interface DocField { key: string; label: string; group: string; source: FieldSource; sample: string; hint?: string }

export const TC_FIELDS: DocField[] = [
  // Document
  { key: 'tc_no', label: 'TC No.', group: 'Document', source: 'auto', sample: 'TC/2026-27/0001' },
  { key: 'issue_date', label: 'Date of Issue', group: 'Document', source: 'auto', sample: '03-12-2026' },
  // School
  { key: 'school_name', label: 'School Name', group: 'School', source: 'auto', sample: 'Samagra Public School' },
  { key: 'school_address', label: 'School Address', group: 'School', source: 'auto', sample: 'Raj Vihar Colony, Ramghat Road, Aligarh' },
  { key: 'school_phone', label: 'School Phone', group: 'School', source: 'auto', sample: '7455985768' },
  { key: 'school_email', label: 'School Email', group: 'School', source: 'auto', sample: 'info@school.edu' },
  // Student
  { key: 'admission_number', label: 'Admission No.', group: 'Student', source: 'auto', sample: 'ADM2026001' },
  { key: 'student_name', label: 'Name of Pupil', group: 'Student', source: 'auto', sample: 'Aarav Sharma' },
  { key: 'father_name', label: "Father's / Guardian's Name", group: 'Student', source: 'auto', sample: 'Rakesh Sharma' },
  { key: 'mother_name', label: "Mother's Name", group: 'Student', source: 'auto', sample: 'Sunita Sharma' },
  { key: 'date_of_birth', label: 'Date of Birth (in figures)', group: 'Student', source: 'auto', sample: '05-01-2015' },
  { key: 'dob_in_words', label: 'Date of Birth (in words)', group: 'Student', source: 'auto', sample: 'Fifth January Two Thousand Fifteen' },
  { key: 'gender', label: 'Gender', group: 'Student', source: 'auto', sample: 'Male' },
  { key: 'nationality', label: 'Nationality', group: 'Student', source: 'auto', sample: 'Indian' },
  { key: 'category', label: 'Category (SC/ST/OBC/General)', group: 'Student', source: 'auto', sample: 'General' },
  { key: 'religion', label: 'Religion', group: 'Student', source: 'auto', sample: 'Hindu' },
  { key: 'student_aadhar', label: 'Aadhaar No.', group: 'Student', source: 'auto', sample: '123456789012' },
  { key: 'pen_no', label: 'PEN No.', group: 'Student', source: 'auto', sample: '12345678901' },
  { key: 'apaar_id', label: 'APAAR ID', group: 'Student', source: 'auto', sample: '123456789012' },
  { key: 'address', label: 'Address', group: 'Student', source: 'auto', sample: 'Aligarh, Uttar Pradesh' },
  // Academic
  { key: 'admission_date', label: 'Date of Admission', group: 'Academic', source: 'auto', sample: '01-04-2020' },
  { key: 'class_at_admission', label: 'Class at Admission', group: 'Academic', source: 'auto', sample: 'Class 1' },
  { key: 'current_class', label: 'Class in which the pupil last studied', group: 'Academic', source: 'auto', sample: 'Class 6' },
  { key: 'section', label: 'Section', group: 'Academic', source: 'auto', sample: 'A' },
  { key: 'roll_no', label: 'Roll No.', group: 'Academic', source: 'auto', sample: '12' },
  { key: 'last_exam_result', label: 'School/Board Annual Examination last taken with result', group: 'Academic', source: 'manual', sample: 'Annual Exam 2025-26, Passed' },
  { key: 'failed_same_class', label: 'Whether failed, if so once/twice in the same class', group: 'Academic', source: 'manual', sample: 'No' },
  { key: 'subjects', label: 'Subjects studied', group: 'Academic', source: 'manual', sample: 'English, Hindi, Mathematics, Science, Social Science' },
  { key: 'promotion_qualified', label: 'Whether qualified for promotion to the higher class', group: 'Academic', source: 'auto', sample: 'Yes, to Class 7' },
  { key: 'working_days', label: 'Total no. of working days', group: 'Academic', source: 'auto', sample: '220' },
  { key: 'days_present', label: 'Total no. of working days present', group: 'Academic', source: 'auto', sample: '205' },
  // Fees and conduct
  { key: 'fees_paid_upto', label: 'Month up to which school dues paid', group: 'Fees & conduct', source: 'auto', sample: 'March 2027' },
  { key: 'fee_concession', label: 'Any fee concession availed, if so the nature', group: 'Fees & conduct', source: 'manual', sample: 'No' },
  { key: 'ncc_scout', label: 'Whether NCC Cadet / Boy Scout / Girl Guide', group: 'Fees & conduct', source: 'manual', sample: 'No' },
  { key: 'games', label: 'Games played or extra-curricular activities', group: 'Fees & conduct', source: 'manual', sample: 'Cricket' },
  { key: 'conduct', label: 'General conduct', group: 'Fees & conduct', source: 'manual', sample: 'Good' },
  // Leaving
  { key: 'application_date', label: 'Date of application for certificate', group: 'Leaving', source: 'manual', sample: '01-12-2026' },
  { key: 'leaving_date', label: 'Date on which pupil left the school', group: 'Leaving', source: 'manual', sample: '30-11-2026' },
  { key: 'reason_for_leaving', label: 'Reason for leaving the school', group: 'Leaving', source: 'manual', sample: 'Parents transferred' },
  { key: 'remarks', label: 'Any other remarks', group: 'Leaving', source: 'manual', sample: '-' },
];

export const DOC_TYPES: Record<string, { name: string; fields: DocField[]; prefix: string }> = {
  TC: { name: 'Transfer Certificate', fields: TC_FIELDS, prefix: 'TC' },
};

// ---------------------------------------------------------------------------
// Layout schema (validated on save; mm on A4 portrait 210 x 297)
// ---------------------------------------------------------------------------
const mm = (max: number) => z.number().min(0).max(max);
const font = z.enum(['TIMES', 'HELVETICA', 'COURIER']);
const align = z.enum(['LEFT', 'CENTER', 'RIGHT']);

export const itemSchema = z.object({
  id: z.string().min(1).max(40),
  type: z.enum(['TEXT', 'IMAGE', 'LINE']),
  x: mm(210), y: mm(297), w: mm(210), h: mm(297),
  text: z.string().max(2000).optional(),
  assetId: z.number().int().positive().nullable().optional(),
  fontSize: z.number().min(5).max(72).optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  align: align.optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

export const layoutSchema = z.object({
  page: z.object({ margins: z.object({ top: mm(150), right: mm(100), bottom: mm(150), left: mm(100) }) }),
  background: z.object({ assetId: z.number().int().positive().nullable() }),
  font: z.object({ family: font, size: z.number().min(6).max(20), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) }),
  flow: z.object({
    top: mm(280), labelWidth: mm(180), lineGap: z.number().min(0).max(30),
    fontSize: z.number().min(6).max(20), numbered: z.boolean(), labelBold: z.boolean(), valueBold: z.boolean(), underlineValues: z.boolean(),
    fields: z.array(z.object({ key: z.string().min(1).max(60), label: z.string().max(200), visible: z.boolean() })).max(80),
  }),
  items: z.array(itemSchema).max(60),
  customFields: z.array(z.object({ key: z.string().regex(/^custom_[a-z0-9_]{1,40}$/), label: z.string().trim().min(1).max(200) })).max(30),
});
export type Layout = z.infer<typeof layoutSchema>;
export type Item = z.infer<typeof itemSchema>;

/** Starting design for a school without a TC template. Everything can be changed in the editor. */
export function defaultTcLayout(): Layout {
  const flowKeys = [
    'student_name', 'father_name', 'mother_name', 'nationality', 'category', 'date_of_birth', 'dob_in_words',
    'admission_date', 'class_at_admission', 'current_class', 'last_exam_result', 'failed_same_class', 'subjects',
    'promotion_qualified', 'fees_paid_upto', 'fee_concession', 'working_days', 'days_present', 'ncc_scout', 'games',
    'conduct', 'application_date', 'leaving_date', 'reason_for_leaving', 'remarks',
  ];
  const label = (k: string) => TC_FIELDS.find((f) => f.key === k)!.label;
  return {
    page: { margins: { top: 12, right: 15, bottom: 12, left: 15 } },
    background: { assetId: null },
    font: { family: 'TIMES', size: 11, color: '#000000' },
    flow: {
      top: 72, labelWidth: 95, lineGap: 2.2, fontSize: 10.5, numbered: true, labelBold: false, valueBold: true, underlineValues: false,
      fields: flowKeys.map((k) => ({ key: k, label: label(k), visible: true })),
    },
    items: [
      { id: 'school', type: 'TEXT', x: 15, y: 14, w: 180, h: 9, text: '{{school_name}}', fontSize: 18, bold: true, align: 'CENTER' },
      { id: 'addr', type: 'TEXT', x: 15, y: 24, w: 180, h: 6, text: '{{school_address}}', fontSize: 10, align: 'CENTER' },
      { id: 'contact', type: 'TEXT', x: 15, y: 30, w: 180, h: 6, text: 'Phone: {{school_phone}}', fontSize: 9.5, align: 'CENTER' },
      { id: 'rule', type: 'LINE', x: 15, y: 38, w: 180, h: 0 },
      { id: 'title', type: 'TEXT', x: 15, y: 43, w: 180, h: 8, text: 'TRANSFER CERTIFICATE', fontSize: 15, bold: true, align: 'CENTER', underline: true },
      { id: 'no', type: 'TEXT', x: 15, y: 56, w: 90, h: 6, text: 'TC No.: {{tc_no}}', fontSize: 10.5, bold: true },
      { id: 'adm', type: 'TEXT', x: 105, y: 56, w: 90, h: 6, text: 'Admission No.: {{admission_number}}', fontSize: 10.5, bold: true, align: 'RIGHT' },
      { id: 'pen', type: 'TEXT', x: 15, y: 62, w: 180, h: 6, text: 'PEN: {{pen_no}}    APAAR ID: {{apaar_id}}', fontSize: 9.5 },
      { id: 'sig1', type: 'TEXT', x: 15, y: 272, w: 55, h: 6, text: 'Signature of Class Teacher', fontSize: 10, align: 'CENTER' },
      { id: 'sig2', type: 'TEXT', x: 77, y: 272, w: 56, h: 6, text: 'Checked by', fontSize: 10, align: 'CENTER' },
      { id: 'sig3', type: 'TEXT', x: 140, y: 272, w: 55, h: 6, text: 'Principal (Seal)', fontSize: 10, align: 'CENTER' },
      { id: 'date', type: 'TEXT', x: 15, y: 280, w: 180, h: 6, text: 'Date of issue: {{issue_date}}', fontSize: 9.5 },
    ],
    customFields: [],
  };
}

export function sampleValues(type: string, layout?: Layout): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of DOC_TYPES[type].fields) out[f.key] = f.sample;
  for (const c of layout?.customFields ?? []) out[c.key] = `(${c.label})`;
  return out;
}

/** Field keys a layout prints: flow rows plus {{placeholders}} in text items. */
export function usedKeys(layout: Layout): Set<string> {
  const keys = new Set(layout.flow.fields.filter((f) => f.visible).map((f) => f.key));
  for (const it of layout.items) for (const m of (it.text ?? '').matchAll(/\{\{\s*([a-z0-9_]+)\s*\}\}/g)) keys.add(m[1]);
  return keys;
}
