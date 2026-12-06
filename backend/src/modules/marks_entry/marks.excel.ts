/**
 * Marks Excel: download a sheet for one class-section and test, fill it, upload it.
 *
 * Sheet "Marks": row 1 title, row 2 instructions, row 3 headers
 * (Adm No, Roll No, Student Name, one column per subject "Maths (max 20)"),
 * students from row 4. A hidden sheet "_meta" keeps the session, class,
 * section, test and the subject key of each column, so a file filled for
 * another class or test is refused.
 */
import ExcelJS from 'exceljs';
import { badRequest } from '../fees/fee.lib';

export interface Meta { sessionId: string; classId: string; sectionId: string; testKey: string }

const FIRST = 4; // first student row
const SUBJECT_COL = 4; // first subject column

export async function buildMarksExcel(o: {
  title: string; meta: Meta; maxMarks: number;
  subjects: { key: string; name: string }[];
  students: { id: string; adm_no: string; roll_no: string | null; name: string }[];
  value: (studentId: string, subjectKey: string) => number | string | null;
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Marks', { views: [{ state: 'frozen', xSplit: 3, ySplit: 3 }] });
  const lastCol = SUBJECT_COL + o.subjects.length - 1;
  ws.mergeCells(1, 1, 1, Math.max(lastCol, 3));
  ws.getCell(1, 1).value = o.title;
  ws.getCell(1, 1).font = { bold: true, size: 13 };
  ws.mergeCells(2, 1, 2, Math.max(lastCol, 3));
  ws.getCell(2, 1).value = `Enter marks from 0 to ${o.maxMarks} (whole or .5), or AB for absent. A blank cell keeps the saved marks. Do not change the admission numbers, column names or order.`;
  ws.getCell(2, 1).font = { italic: true, size: 9, color: { argb: 'FF64748B' } };
  ws.getRow(2).height = 28;
  ws.getCell(2, 1).alignment = { wrapText: true, vertical: 'top' };

  const header = ['Adm No', 'Roll No', 'Student Name', ...o.subjects.map((s) => `${s.name} (max ${o.maxMarks})`)];
  ws.getRow(3).values = header;
  ws.getRow(3).font = { bold: true };
  ws.getRow(3).eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF0FB' } }; c.border = { bottom: { style: 'thin' } }; });
  ws.getColumn(1).width = 14; ws.getColumn(2).width = 9; ws.getColumn(3).width = 30;
  o.subjects.forEach((_, i) => { ws.getColumn(SUBJECT_COL + i).width = 16; });

  o.students.forEach((s, i) => {
    const r = ws.getRow(FIRST + i);
    r.getCell(1).value = s.adm_no;
    r.getCell(2).value = s.roll_no ?? '';
    r.getCell(3).value = s.name;
    o.subjects.forEach((sub, j) => {
      const v = o.value(s.id, sub.key);
      const cell = r.getCell(SUBJECT_COL + j);
      cell.value = v === null ? null : v;
      cell.alignment = { horizontal: 'center' };
      cell.protection = { locked: false };
    });
    for (let c = 1; c <= 3; c++) r.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
  });
  if (o.students.length && o.subjects.length) {
    const range = `${ws.getCell(FIRST, SUBJECT_COL).address}:${ws.getCell(FIRST + o.students.length - 1, lastCol).address}`;
    const c = ws.getCell(FIRST, SUBJECT_COL).address; // top-left cell; Excel shifts it for the rest of the range
    (ws as unknown as { dataValidations: { add(ref: string, v: ExcelJS.DataValidation): void } }).dataValidations.add(range, {
      type: 'custom', allowBlank: true, showErrorMessage: true, errorStyle: 'stop',
      errorTitle: 'Marks', error: `Enter 0 to ${o.maxMarks} (whole or .5), or AB`,
      formulae: [`OR(UPPER(${c})="AB",AND(ISNUMBER(${c}),${c}>=0,${c}<=${o.maxMarks},MOD(${c}*2,1)=0))`],
    });
  }

  const meta = wb.addWorksheet('_meta', { state: 'veryHidden' });
  meta.getCell('A1').value = 'samagra-marks-v1';
  meta.getCell('A2').value = o.meta.sessionId;
  meta.getCell('A3').value = o.meta.classId;
  meta.getCell('A4').value = o.meta.sectionId;
  meta.getCell('A5').value = o.meta.testKey;
  o.subjects.forEach((s, i) => { meta.getCell(6 + i, 1).value = s.key; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const text = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if ('result' in v) return text((v as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
    if ('richText' in v) return (v as ExcelJS.CellRichTextValue).richText.map((x) => x.text).join('');
    if ('text' in v) return String((v as ExcelJS.CellHyperlinkValue).text);
    if (v instanceof Date) return v.toISOString();
  }
  return String(v).trim();
};

export async function readMarksExcel(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as unknown as ArrayBuffer); } catch { throw badRequest('BAD_FILE', 'This is not a valid Excel (.xlsx) file'); }
  const meta = wb.getWorksheet('_meta');
  const ws = wb.getWorksheet('Marks');
  if (!meta || !ws || text(meta.getCell('A1').value) !== 'samagra-marks-v1') {
    throw badRequest('BAD_FILE', 'This is not a marks sheet from Marks Entry. Download the sheet, fill it and upload that file');
  }
  const m: Meta = { sessionId: text(meta.getCell('A2').value), classId: text(meta.getCell('A3').value), sectionId: text(meta.getCell('A4').value), testKey: text(meta.getCell('A5').value) };
  const keys: string[] = [];
  for (let r = 6; text(meta.getCell(r, 1).value); r++) keys.push(text(meta.getCell(r, 1).value));
  if (text(ws.getCell(3, 1).value).toLowerCase() !== 'adm no') throw badRequest('BAD_FILE', 'The header row was changed. Download the sheet again');
  const rows: { row: number; admNo: string; values: Record<string, string | null> }[] = [];
  for (let r = FIRST; r <= ws.rowCount; r++) {
    const adm = text(ws.getCell(r, 1).value);
    const values: Record<string, string | null> = {};
    let any = false;
    keys.forEach((k, j) => { const v = text(ws.getCell(r, SUBJECT_COL + j).value); values[k] = v === '' ? null : v; if (v !== '') any = true; });
    if (!adm) { if (any) throw badRequest('INVALID_MARKS', `File not imported: row ${r} has marks but no admission number`); continue; }
    rows.push({ row: r, admNo: adm, values });
  }
  return { meta: m, rows };
}
