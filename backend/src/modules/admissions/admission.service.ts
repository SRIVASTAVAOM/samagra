import ExcelJS from 'exceljs';
import { pool } from '../../config/db.config';
import { TokenPayload } from '../../types/auth.types';
import { loadMaster, matchClassSection, checkRows, fileRejected } from '../class_master/class.lookup';
import { AdminRepository } from '../admin/admin.repository';
import { ADMISSION_FIELDS, checkValue } from './admission.fields';

export const MAX_DOC_BYTES = 5 * 1024 * 1024;
export const MAX_DOCS = 10;
export const ALLOWED_DOC_TYPES: Record<string, true> = {
  'application/pdf': true,
  'application/msword': true,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': true,
  'image/jpeg': true,
  'image/png': true,
  'image/webp': true,
};
export const MAX_IMPORT_ROWS = 1000;

export type UploadedDoc = { docType: string; fileName: string; mimeType: string; buffer: Buffer };
type Clean = Record<string, string | null>;

const httpError = (status: number, message: string) => Object.assign(new Error(message), { statusCode: status });

/** Checks every field; returns cleaned values and per-field errors. */
function cleanRecord(raw: Record<string, unknown>) {
  const clean: Clean = {};
  const errors: Record<string, string> = {};
  for (const f of ADMISSION_FIELDS) {
    const r = checkValue(f, raw[f.key]);
    clean[f.key] = r.value;
    if (r.error) errors[f.key] = r.error;
  }
  return { clean, errors };
}

/** Maps the admission fields onto the keys understood by AdminRepository.createStudent. */
function toStudentPayload(c: Clean) {
  const name = (c.student_name ?? '').trim();
  const parts = name.split(/\s+/);
  const first = parts.shift() ?? '';
  const fullAddress = [c.address, c.city, c.state].filter(Boolean).join(', ') + (c.pin ? ` - ${c.pin}` : '');
  const extra: Record<string, string> = {};
  for (const [k, v] of Object.entries(c)) if (v !== null && v !== '') extra[k] = v;
  return {
    ...extra,
    // The address column gets the full address; the form's own line is kept separately.
    address_line: c.address,
    admission_source: 'admission_module',
    admission_number: c.admission_number,
    first_name: first,
    last_name: parts.join(' '),
    gender: c.gender ? c.gender.toUpperCase() : null,
    date_of_birth: c.date_of_birth,
    admission_date: c.admission_date,
    class_name: c.class_name,
    section_name: c.section_name,
    roll_no: c.roll_no,
    father_name: c.father_name,
    mother_name: c.mother_name,
    guardian_name: c.guardian_name,
    blood_group: c.blood_group,
    medical_notes: c.medical_notes,
    address: fullAddress || null,
    caste: c.category,
    religion: c.religion,
    nationality: c.nationality || 'Indian',
    student_aadhar: c.student_aadhar,
    aadhar_father: c.father_aadhar,
    aadhar_mother: c.mother_aadhar,
    mobile: c.father_mobile || c.mother_mobile || c.guardian_mobile,
    fat_mobile: c.father_mobile,
    mot_mobile: c.mother_mobile,
    email: c.student_email,
  };
}

export class AdmissionService {
  /** Admission numbers are scoped per school (composite unique on student_profiles(school_id, admission_number)). */
  static async isNumberTaken(no: string, schoolId: string): Promise<boolean> {
    const r = await pool.query(
      `SELECT 1 FROM student_profiles sp
        WHERE sp.school_id = $2 AND LOWER(TRIM(sp.admission_number)) = LOWER(TRIM($1))
       UNION ALL
       SELECT 1 FROM users u
        WHERE u.school_id = $2 AND LOWER(TRIM(u.identifier)) = LOWER(TRIM($1))
       LIMIT 1`,
      [no, schoolId]
    );
    return r.rows.length > 0;
  }

  /**
   * Next free admission number, following this school's latest numbering
   * (e.g. ADM2026014 -> ADM2026015). Starts at ADM<year>0001 for a new school.
   */
  static async nextNumber(user: TokenPayload, skip: Set<string> = new Set()): Promise<string> {
    const { rows } = await pool.query(
      `SELECT sp.admission_number FROM student_profiles sp
        WHERE sp.school_id = $1 AND sp.admission_number ~ '[0-9]+$'
        ORDER BY sp.created_at DESC NULLS LAST, sp.admission_number DESC LIMIT 1`,
      [user.schoolId]
    );
    let prefix: string;
    let num: number;
    let width: number;
    const last = rows[0]?.admission_number as string | undefined;
    const m = last?.match(/^(.*?)(\d+)$/);
    if (m) { prefix = m[1]; num = Number(m[2]) + 1; width = m[2].length; }
    else { prefix = `ADM${new Date().getFullYear()}`; num = 1; width = 4; }
    for (let i = 0; i < 5000; i++, num++) {
      const candidate = `${prefix}${String(num).padStart(width, '0')}`;
      if (!skip.has(candidate.toLowerCase()) && !(await this.isNumberTaken(candidate, user.schoolId))) return candidate;
    }
    throw httpError(500, 'Could not find a free admission number');
  }

  /** Session chosen on the form or upload: must belong to the school and be active. Blank = current session. */
  static async checkSession(user: TokenPayload, raw: unknown): Promise<string | null> {
    const id = typeof raw === 'string' ? raw.trim() : '';
    if (!id) return null;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw httpError(400, 'Invalid session');
    const { rows } = await pool.query('SELECT label, is_active FROM academic_years WHERE id = $1 AND school_id = $2', [id, user.schoolId]);
    if (!rows.length) throw httpError(400, 'Session not found');
    if (!rows[0].is_active) throw httpError(400, `Session ${rows[0].label} is inactive. Make it active in Session Master first`);
    return id;
  }

  static async classes(user: TokenPayload) {
    const { rows } = await pool.query(
      `SELECT c.name AS class_name,
              COALESCE(json_agg(s.name ORDER BY s.name) FILTER (WHERE s.id IS NOT NULL), '[]') AS sections
         FROM classes c LEFT JOIN sections s ON s.class_id = c.id AND s.is_active
        WHERE c.school_id = $1 AND c.is_active GROUP BY c.id, c.name ORDER BY c.sort_order NULLS LAST, NULLIF(regexp_replace(c.name, '\\D', '', 'g'), '')::int NULLS FIRST, c.name`,
      [user.schoolId]
    );
    return rows as Array<{ class_name: string; sections: string[] }>;
  }

  /** Admission from the form. Validates the required fields, then creates the student. */
  static async admit(user: TokenPayload, raw: Record<string, unknown>, docs: UploadedDoc[]) {
    const sessionId = await this.checkSession(user, raw.session_id);
    const { clean, errors } = cleanRecord(raw);
    for (const f of ADMISSION_FIELDS) {
      if (f.required && !clean[f.key] && !errors[f.key]) errors[f.key] = `${f.label} is required`;
    }
    if (!clean.father_mobile && !clean.mother_mobile && !errors.father_mobile && !errors.mother_mobile) {
      errors.father_mobile = 'Enter Father or Mother mobile number';
    }
    if (clean.date_of_birth && clean.date_of_birth > new Date().toISOString().slice(0, 10)) {
      errors.date_of_birth = 'Date of Birth cannot be in the future';
    }
    if (Object.keys(errors).length) {
      const first = Object.values(errors)[0];
      throw Object.assign(httpError(400, first), { fields: errors });
    }
    const placed = matchClassSection(await loadMaster(pool, user.schoolId), clean.class_name, clean.section_name);
    if (!placed.ok) {
      const key = /^Section/.test(placed.error) ? 'section_name' : 'class_name';
      throw Object.assign(httpError(400, placed.error), { fields: { [key]: placed.error } });
    }
    clean.class_name = placed.cls.name;
    clean.section_name = placed.sec?.name ?? null;
    if (await this.isNumberTaken(clean.admission_number!, user.schoolId)) {
      throw Object.assign(httpError(409, `Admission No ${clean.admission_number} already exists`), { fields: { admission_number: 'This admission number already exists' } });
    }

    const enquiryId = raw.enquiry_id ? Number(raw.enquiry_id) : null;
    if (enquiryId) {
      const e = await pool.query(
        `SELECT admitted_student_id FROM admission_enquiries WHERE id = $1 AND school_id = $2`,
        [enquiryId, user.schoolId]
      );
      if (!e.rows.length) throw httpError(404, 'Enquiry not found');
      if (e.rows[0].admitted_student_id) throw httpError(409, 'This enquiry has already been admitted');
    }

    const created = await AdminRepository.createStudent(user.schoolId, { ...toStudentPayload(clean), session_id: sessionId });

    for (const d of docs) {
      await pool.query(
        `INSERT INTO student_documents (school_id, student_id, doc_type, file_name, mime_type, size_bytes, content)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [user.schoolId, created.id, d.docType, d.fileName, d.mimeType, d.buffer.length, d.buffer]
      );
    }
    if (enquiryId) {
      await pool.query(
        `UPDATE admission_enquiries SET status = 'ADMITTED', admitted_student_id = $3, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1 AND school_id = $2`,
        [enquiryId, user.schoolId, created.id]
      );
    }
    return this.getOne(user, created.id);
  }

  /** Student with every admission field (from extra_data) and the document list. */
  static async getOne(user: TokenPayload, studentId: string) {
    const { rows } = await pool.query(
      `SELECT sp.id, sp.admission_number, CONCAT(sp.first_name, ' ', sp.last_name) AS full_name,
              TO_CHAR(sp.admission_date, 'YYYY-MM-DD') AS admission_date, sp.created_at,
              c.name AS class_name, s.name AS section_name, COALESCE(sp.extra_data, '{}'::jsonb) AS extra_data,
              COALESCE((SELECT json_agg(json_build_object('id', d.id, 'doc_type', d.doc_type, 'file_name', d.file_name,
                         'mime_type', d.mime_type, 'size_bytes', d.size_bytes) ORDER BY d.id)
                        FROM student_documents d WHERE d.student_id = sp.id), '[]'::json) AS documents
         FROM student_profiles sp
         JOIN users u ON u.id = sp.user_id
         LEFT JOIN classes c ON c.id = sp.current_class_id
         LEFT JOIN sections s ON s.id = sp.current_section_id
        WHERE sp.id = $1 AND u.school_id = $2`,
      [studentId, user.schoolId]
    );
    if (!rows.length) return null;
    const r = rows[0];
    const extra = r.extra_data as Record<string, unknown>;
    const fields: Record<string, string> = {};
    for (const f of ADMISSION_FIELDS) {
      // Students admitted here keep the address line separately (the address column holds the full address).
      const v = f.key === 'address' && extra.admission_source ? extra.address_line : extra[f.key];
      if (v === undefined || v === null || v === '') continue;
      // Stored values can differ in case (gender is saved as MALE); show the form's option.
      fields[f.key] = f.kind === 'enum' ? f.options!.find((o) => o.toLowerCase() === String(v).toLowerCase()) ?? String(v) : String(v);
    }
    fields.admission_number = r.admission_number;
    if (r.class_name) fields.class_name = r.class_name;
    if (r.section_name) fields.section_name = r.section_name;
    if (r.admission_date) fields.admission_date = r.admission_date;
    if (!fields.student_name) fields.student_name = String(r.full_name).trim();
    return { id: r.id, admission_number: r.admission_number, created_at: r.created_at, fields, documents: r.documents };
  }

  static async recent(user: TokenPayload, search?: string) {
    const params: unknown[] = [user.schoolId];
    let filter = '';
    if (search?.trim()) {
      params.push(`%${search.trim()}%`);
      filter = `AND (CONCAT(sp.first_name, ' ', sp.last_name) ILIKE $2 OR sp.admission_number ILIKE $2 OR sp.father_name ILIKE $2)`;
    }
    const { rows } = await pool.query(
      `SELECT sp.id, sp.admission_number, TRIM(CONCAT(sp.first_name, ' ', sp.last_name)) AS full_name,
              c.name AS class_name, s.name AS section_name, sp.father_name,
              COALESCE(sp.extra_data->>'father_mobile', sp.extra_data->>'mother_mobile', sp.emergency_phone) AS mobile,
              TO_CHAR(sp.admission_date, 'YYYY-MM-DD') AS admission_date,
              (SELECT COUNT(*)::int FROM student_documents d WHERE d.student_id = sp.id) AS document_count
         FROM student_profiles sp
         JOIN users u ON u.id = sp.user_id
         LEFT JOIN classes c ON c.id = sp.current_class_id
         LEFT JOIN sections s ON s.id = sp.current_section_id
        WHERE u.school_id = $1 ${filter}
        ORDER BY sp.created_at DESC NULLS LAST LIMIT 50`,
      params
    );
    return rows;
  }

  static async getDocument(user: TokenPayload, studentId: string, docId: number) {
    const { rows } = await pool.query(
      `SELECT file_name, mime_type, content FROM student_documents WHERE id = $1 AND student_id = $2 AND school_id = $3`,
      [docId, studentId, user.schoolId]
    );
    return rows[0] ?? null;
  }

  // ── Excel ────────────────────────────────────────────────────────────────

  /** The import template: one column per admission field, dropdowns for fixed lists, and an instructions sheet. */
  static async template(user: TokenPayload): Promise<Buffer> {
    const classes = await this.classes(user);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Samagra ERP';
    const ws = wb.addWorksheet('Students', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = ADMISSION_FIELDS.map((f) => ({ header: f.label, key: f.key, width: Math.max(14, f.label.length + 4) }));
    const head = ws.getRow(1);
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.alignment = { vertical: 'middle' };
    head.height = 22;
    ADMISSION_FIELDS.forEach((f, i) => {
      const cell = head.getCell(i + 1);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: f.excelRequired ? 'FFC2410C' : 'FF0F1D3A' } };
      if (f.hint) cell.note = f.hint;
    });

    // Lists for dropdowns live on a hidden sheet.
    const lists = wb.addWorksheet('Lists', { state: 'veryHidden' });
    let col = 1;
    const listRange = (values: string[]) => {
      values.forEach((v, r) => { lists.getCell(r + 1, col).value = v; });
      const letter = lists.getColumn(col).letter;
      col++;
      return `Lists!$${letter}$1:$${letter}$${Math.max(1, values.length)}`;
    };
    const ranges: Record<string, string> = {};
    for (const f of ADMISSION_FIELDS) if (f.kind === 'enum') ranges[f.key] = listRange(f.options!);
    if (classes.length) ranges.class_name = listRange(classes.map((c) => c.class_name));

    const lastRow = MAX_IMPORT_ROWS + 1;
    ADMISSION_FIELDS.forEach((f, i) => {
      const letter = ws.getColumn(i + 1).letter;
      const ref = `${letter}2:${letter}${lastRow}`;
      if (ranges[f.key]) {
        // Range validations are supported by ExcelJS but missing from its type definitions.
        (ws as unknown as { dataValidations: { add(ref: string, v: ExcelJS.DataValidation): void } }).dataValidations.add(ref, {
          type: 'list', allowBlank: true, formulae: [ranges[f.key]],
          showErrorMessage: f.kind === 'enum', errorStyle: 'stop',
          errorTitle: f.label, error: `Choose a value from the list`,
        });
      }
      if (f.kind === 'date') ws.getColumn(i + 1).numFmt = 'dd-mm-yyyy';
      if (f.kind === 'mobile' || f.kind === 'digits') ws.getColumn(i + 1).numFmt = '@';
    });

    const info = wb.addWorksheet('Instructions');
    info.columns = [{ header: 'Column', width: 26 }, { header: 'Required', width: 12 }, { header: 'Format / allowed values', width: 70 }];
    info.getRow(1).font = { bold: true };
    for (const f of ADMISSION_FIELDS) {
      const fmt = f.kind === 'enum' ? f.options!.join(', ')
        : f.kind === 'date' ? 'Date, DD-MM-YYYY'
          : f.kind === 'mobile' ? '10-digit mobile number'
            : f.kind === 'digits' ? `${f.digits} digits`
              : f.kind === 'email' ? 'Email address'
                : f.kind === 'number' ? 'Number'
                  : `Text, up to ${f.max} characters`;
      info.addRow([f.label, f.excelRequired ? 'Yes' : 'No', [fmt, f.hint].filter(Boolean).join('. ')]);
    }
    info.addRow([]);
    info.addRow(['Rules']);
    info.addRow(['', '', 'Do not rename, remove or reorder the columns of the Students sheet. Fill from row 2.']);
    info.addRow(['', '', 'Only Student Name and Class are required (orange headers). A row without them is skipped.']);
    info.addRow(['', '', 'A wrong value (e.g. text in a mobile column) is left blank and reported; the student is still imported.']);
    info.addRow(['', '', 'Admission No blank or already used: the next free number is given automatically and reported.']);
    info.addRow(['', '', `Up to ${MAX_IMPORT_ROWS} students per file.`]);
    if (classes.length) info.addRow(['', '', `Classes of this school: ${classes.map((c) => c.class_name).join(', ')}`]);

    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  /**
   * Imports students from a filled template. Rows without Student Name or Class are skipped;
   * any other wrong value is left blank and reported, and the student is still created.
   */
  static async importExcel(user: TokenPayload, file: Buffer, rawSession?: unknown) {
    const sessionId = await this.checkSession(user, rawSession);
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(file as unknown as ArrayBuffer);
    } catch {
      throw httpError(400, 'This file could not be read. Please upload the .xlsx template.');
    }
    const ws = wb.getWorksheet('Students') ?? wb.worksheets[0];
    if (!ws) throw httpError(400, 'The file has no sheet');

    // Columns are matched by header text, so the template is required.
    const colOf: Record<string, number> = {};
    ws.getRow(1).eachCell((cell, colNo) => {
      const label = String(cell.value ?? '').trim().toLowerCase();
      const f = ADMISSION_FIELDS.find((x) => x.label.toLowerCase() === label);
      if (f) colOf[f.key] = colNo;
    });
    const missing = ADMISSION_FIELDS.filter((f) => !colOf[f.key]).map((f) => f.label);
    if (missing.length) {
      throw httpError(400, `This is not the admission template. Missing columns: ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? '…' : ''}. Please download the template again.`);
    }

    const master = await loadMaster(pool, user.schoolId);

    const rows: Array<{ rowNo: number; raw: Record<string, unknown> }> = [];
    ws.eachRow({ includeEmpty: false }, (row, rowNo) => {
      if (rowNo === 1) return;
      const raw: Record<string, unknown> = {};
      let any = false;
      for (const f of ADMISSION_FIELDS) {
        const v = row.getCell(colOf[f.key]).value;
        raw[f.key] = v;
        if (v !== null && v !== undefined && String(typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v).trim() !== '') any = true;
      }
      if (any) rows.push({ rowNo, raw });
    });
    if (!rows.length) throw httpError(400, 'The Students sheet has no rows to import');
    if (rows.length > MAX_IMPORT_ROWS) throw httpError(400, `Too many rows (${rows.length}). Up to ${MAX_IMPORT_ROWS} students per file.`);

    // One wrong class or section rejects the whole file (checked before anything is saved)
    const toCheck: { row: number; name: string; cls: unknown; sec: unknown }[] = [];
    for (const { rowNo, raw } of rows) {
      const { clean } = cleanRecord(raw);
      if (clean.student_name) toCheck.push({ row: rowNo, name: clean.student_name, cls: clean.class_name, sec: clean.section_name });
    }
    const problems = checkRows(master, toCheck);
    if (problems.length) throw fileRejected(problems);

    const created: Array<{ row: number; admission_number: string; name: string; class_name: string }> = [];
    const skipped: Array<{ row: number; name: string; reason: string }> = [];
    const warnings: Array<{ row: number; name: string; message: string }> = [];
    const usedNumbers = new Set<string>();

    for (const { rowNo, raw } of rows) {
      const { clean, errors } = cleanRecord(raw);
      const name = clean.student_name ?? '';
      if (!clean.student_name) { skipped.push({ row: rowNo, name, reason: errors.student_name ?? 'Student Name is blank' }); continue; }
      if (!clean.class_name) { skipped.push({ row: rowNo, name, reason: errors.class_name ?? 'Class is blank' }); continue; }
      const placed = matchClassSection(master, clean.class_name, clean.section_name);
      if (!placed.ok) throw fileRejected([{ row: rowNo, name, message: placed.error }]);
      clean.class_name = placed.cls.name;
      clean.section_name = placed.sec?.name ?? null;
      for (const [key, msg] of Object.entries(errors)) {
        warnings.push({ row: rowNo, name, message: `${msg} — left blank (value: ${String(raw[key] ?? '').slice(0, 40)})` });
      }
      if (clean.date_of_birth && clean.date_of_birth > new Date().toISOString().slice(0, 10)) {
        warnings.push({ row: rowNo, name, message: 'Date of Birth is in the future — left blank' });
        clean.date_of_birth = null;
      }

      const wanted = clean.admission_number;
      if (!wanted || usedNumbers.has(wanted.toLowerCase()) || (await this.isNumberTaken(wanted, user.schoolId))) {
        clean.admission_number = await this.nextNumber(user, usedNumbers);
        warnings.push({
          row: rowNo, name,
          message: wanted ? `Admission No ${wanted} already exists — given ${clean.admission_number}` : `Admission No was blank — given ${clean.admission_number}`,
        });
      }
      usedNumbers.add(clean.admission_number!.toLowerCase());

      try {
        const s = await AdminRepository.createStudent(user.schoolId, { ...toStudentPayload(clean), session_id: sessionId }, { keepBlank: true });
        created.push({ row: rowNo, admission_number: s.admission_number, name, class_name: [s.class_name, s.section_name].filter(Boolean).join(' - ') });
      } catch (err) {
        skipped.push({ row: rowNo, name, reason: err instanceof Error ? err.message : 'Could not be saved' });
      }
    }
    return { total: rows.length, created, skipped, warnings };
  }
}
