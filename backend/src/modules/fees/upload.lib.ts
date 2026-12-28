/**
 * Shared parts of the Excel uploads on Fees > Upload Fees:
 * receiving the file, reading cells, matching students and building the sample files.
 */
import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { many, one, Db, badRequest, CLASS_ORDER } from './fee.lib';

export const MAX_AMOUNT_PAISE = 10_000_000 * 100;
export const uuid = z.string().uuid();
export const uploadBody = z.object({ sessionId: uuid, preview: z.enum(['true', 'false']).default('true') });

// ---------------------------------------------------------------------------
// Receiving the file
// ---------------------------------------------------------------------------
const excelUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

export function receiveFile(req: Request, res: Response, next: NextFunction) {
  excelUpload.single('file')(req, res, (e: unknown) => {
    if (e instanceof multer.MulterError) {
      return next(badRequest('UPLOAD', e.code === 'LIMIT_FILE_SIZE' ? 'The Excel file must be 10 MB or smaller' : 'The file could not be uploaded'));
    }
    next(e as Error | undefined);
  });
}

export function uploadedFile(req: Request): { name: string; data: Buffer } {
  const file = (req as unknown as { file?: Express.Multer.File }).file;
  if (!file) throw badRequest('NO_FILE', 'Choose the filled Excel file to upload');
  if (!/\.xlsx$/i.test(file.originalname)) throw badRequest('BAD_FILE', 'Please upload an .xlsx file');
  return { name: file.originalname.slice(0, 120), data: file.buffer };
}

/** The named sheet of an uploaded workbook. */
export async function openSheet(data: Buffer, sheet: string): Promise<ExcelJS.Worksheet> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(data as unknown as ArrayBuffer); } catch {
    throw badRequest('BAD_FILE', 'This file could not be read. Please use the sample file.');
  }
  const ws = wb.getWorksheet(sheet);
  if (!ws) throw badRequest('NOT_TEMPLATE', `The file has no "${sheet}" sheet. Please use the sample file of this tab.`);
  return ws;
}

// ---------------------------------------------------------------------------
// Reading cells
// ---------------------------------------------------------------------------
export function plain(v: ExcelJS.CellValue): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    const o = v as unknown as Record<string, unknown>;
    if ('result' in o) return plain(o.result as ExcelJS.CellValue);                 // formula
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join('');
    if ('text' in o) return plain(o.text as ExcelJS.CellValue);                      // hyperlink
    if ('formula' in o || 'sharedFormula' in o) return '#FORMULA';                   // formula saved without its value
    return '#ERROR';                                                                 // #N/A, #REF! ...
  }
  return v;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

export function text(v: ExcelJS.CellValue): string {
  const x = plain(v);
  if (x === null || x === undefined) return '';
  return x instanceof Date ? iso(x) : String(x).trim();
}

/** Amount in paise, or an error message that follows the column name. */
export function parseAmount(v: ExcelJS.CellValue): number | string {
  const x = plain(v);
  let n: number;
  if (typeof x === 'number') n = x;
  else {
    const s = String(x ?? '').replace(/^\s*(₹|rs\.?)/i, '').replace(/[,\s]/g, '');
    if (!/^-?\d+(\.\d+)?$/.test(s)) return `"${text(v).slice(0, 20)}" is not a number`;
    n = Number(s);
  }
  if (!Number.isFinite(n)) return 'is not a number';
  if (n < 0) return 'cannot be negative';
  const p = Math.round(n * 100);
  if (Math.abs(p - n * 100) > 1e-4) return 'can have at most 2 decimal places';
  if (p > MAX_AMOUNT_PAISE) return 'is too large';
  return p;
}

/** YYYY-MM-DD, null when blank, or { error } that follows the column name. */
export function parseDate(v: ExcelJS.CellValue): string | null | { error: string } {
  const x = plain(v);
  if (x === null || x === undefined || String(x).trim() === '') return null;
  let y: number, m: number, d: number;
  const fromDate = (t: Date) => { y = t.getUTCFullYear(); m = t.getUTCMonth() + 1; d = t.getUTCDate(); };
  if (x instanceof Date) fromDate(x);
  else if (typeof x === 'number' && x > 20000 && x < 80000) fromDate(new Date(Math.round((x - 25569) * 86_400_000))); // Excel serial date
  else {
    const s = String(x).trim();
    let r = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (r) { d = +r[1]; m = +r[2]; y = +r[3]; }
    else if ((r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) { y = +r[1]; m = +r[2]; d = +r[3]; }
    else return { error: `"${s.slice(0, 20)}" is not a date (use DD-MM-YYYY)` };
  }
  const t = new Date(Date.UTC(y!, m! - 1, d!));
  if (t.getUTCFullYear() !== y! || t.getUTCMonth() !== m! - 1 || t.getUTCDate() !== d! || y! < 2000 || y! > 2100) return { error: 'is not a valid date' };
  return iso(t);
}

export const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export const rupees = (p: number) => `Rs ${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

// ---------------------------------------------------------------------------
// Masters and students
// ---------------------------------------------------------------------------
export interface Head { id: number; code: string; name: string; head_type: string; is_system: boolean; is_active: boolean }
export interface Period { id: number; code: string; name: string; sort_order: number; due_date: string }

/** Heads that can be charged from an upload: active, and not transport, late fee or cheque return. */
export const chargeable = (h: Head) => h.is_active && !h.is_system && !['TRANSPORT', 'FINE'].includes(h.head_type);
/** Heads that can be received in an upload: the same, plus transport. Late fee has its own column. */
export const receivable = (h: Head) => chargeable(h) || h.head_type === 'TRANSPORT';

export async function loadMasters(db: Db, schoolId: string, sessionId: string) {
  const heads = await many<Head>(db, `
    SELECT id, code, name, head_type, is_system, is_active FROM fee_heads WHERE school_id = $1 ORDER BY priority, id`, [schoolId]);
  const periods = await many<Period>(db, `
    SELECT id, code, name, sort_order, due_date FROM fee_periods WHERE session_id = $1 ORDER BY sort_order`, [sessionId]);
  if (!periods.length) throw badRequest('NO_MONTHS', 'This academic year has no billing months. Create them in Fee Structure first.');
  if (!heads.some(chargeable)) throw badRequest('NO_HEADS', 'There is no fee head yet. Add fee heads in Fee Structure first.');
  return { heads, periods };
}

export function headFinder(heads: Head[]) {
  const by = new Map<string, Head>();
  for (const x of heads) by.set(norm(x.code), x);
  for (const x of heads) if (!by.has(norm(x.name))) by.set(norm(x.name), x);
  return (s: string) => by.get(norm(s));
}

export function monthFinder(periods: Period[]) {
  const by = new Map<string, Period>();
  for (const p of periods) by.set(norm(p.code), p);
  for (const p of periods) if (!by.has(norm(p.name))) by.set(norm(p.name), p);
  // 'April' for the month code 'APR'
  return (s: string) => by.get(norm(s)) ?? (/^[a-z]{4,9}$/i.test(s.trim()) ? periods.find((p) => p.code.length === 3 && norm(p.code) === norm(s).slice(0, 3)) : undefined);
}

export interface Student { name: string; className: string; enrollmentId: number }

/** Looks up admission numbers in one academic year; returns the student or the reason it cannot be used. */
export async function studentFinder(db: Db, schoolId: string, sessionId: string) {
  const rows = await many(db, `
    SELECT st.adm_no, st.name, st.is_active, e.id AS enrollment_id, e.exit_status, c.name AS class_name, s.name AS section
      FROM v_fee_students st
      LEFT JOIN fee_enrollments e ON e.student_id = st.id AND e.session_id = $2
      LEFT JOIN classes c ON c.id = e.class_id
      LEFT JOIN sections s ON s.id = e.section_id
     WHERE st.school_id = $1`, [schoolId, sessionId]);
  const by = new Map<string, any[]>();
  for (const r of rows) {
    const k = String(r.adm_no ?? '').trim().toLowerCase();
    if (k) by.set(k, [...(by.get(k) ?? []), r]);
  }
  return (admNo: string): Student | string => {
    if (!admNo) return 'Admission No is blank';
    const found = by.get(admNo.toLowerCase()) ?? [];
    if (!found.length) return `No student with Admission No ${admNo}`;
    if (found.length > 1) return `More than one student has Admission No ${admNo}. Correct it in the Student List first`;
    const s = found[0];
    if (!s.enrollment_id) return `${s.name} has no fee record in this academic year`;
    if (s.exit_status || !s.is_active) return `${s.name} is inactive or has left the school`;
    return { name: s.name, className: [s.class_name, s.section].filter(Boolean).join(' '), enrollmentId: Number(s.enrollment_id) };
  };
}

// ---------------------------------------------------------------------------
// Sample files
// ---------------------------------------------------------------------------
export interface Column { title: string; width: number; required?: boolean; kind?: 'text' | 'amount' | 'date'; list?: string[]; note?: string }

/** Workbook with this year's students filled in, dropdowns, and an Instructions sheet. */
export async function sampleFile(db: Db, schoolId: string, sessionId: string, o: {
  sheet: string; columns: Column[]; maxRows: number; info: (yearLabel: string) => string[]; tables?: { titles: string[]; rows: string[][] }[];
  /** Turns the total red when it is not the sum of the columns from..to (column titles) */
  total?: { title: string; from: string; to: string };
}): Promise<{ data: Buffer; year: string }> {
  const year = String((await one(db, 'SELECT label FROM academic_years WHERE id = $1', [sessionId]))?.label ?? '');
  const students = await many(db, `
    SELECT st.adm_no, st.name, c.name AS class_name, s.name AS section
      FROM fee_enrollments e
      JOIN v_fee_students st ON st.id = e.student_id
      JOIN classes c ON c.id = e.class_id
      LEFT JOIN sections s ON s.id = e.section_id
     WHERE e.school_id = $1 AND e.session_id = $2 AND e.exit_status IS NULL AND st.is_active
     ORDER BY ${CLASS_ORDER}, s.name NULLS FIRST, st.name`, [schoolId, sessionId]);

  // Every student is listed, so the dropdowns must reach past the last one
  const lastRow = students.length + o.maxRows + 1;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Samagra ERP';
  const ws = wb.addWorksheet(o.sheet, { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
  const lists = wb.addWorksheet('Lists', { state: 'veryHidden' });
  // Range validations are supported by ExcelJS but missing from its type definitions
  const dv = (ws as unknown as { dataValidations: { add(ref: string, v: ExcelJS.DataValidation): void } }).dataValidations;
  let listNo = 0;
  o.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = c.width;
    col.numFmt = c.kind === 'amount' ? '0.00' : c.kind === 'date' ? 'dd-mm-yyyy' : '@';
    const range = `${col.letter}2:${col.letter}${lastRow}`;
    if (c.list?.length) {
      const l = lists.getColumn(++listNo).letter;
      c.list.forEach((v, n) => { lists.getCell(`${l}${n + 1}`).value = v; });
      dv.add(range, { type: 'list', allowBlank: true, formulae: [`Lists!$${l}$1:$${l}$${c.list.length}`], showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Not in the list', error: 'Choose a value from the list' });
    } else if (c.kind === 'amount') {
      dv.add(range, { type: 'decimal', operator: 'between', allowBlank: true, formulae: [0, MAX_AMOUNT_PAISE / 100], showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Amount', error: 'Enter an amount of 0 or more' });
    }
    const cell = ws.getRow(1).getCell(i + 1);
    cell.value = c.title;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.required ? 'FFC2410C' : 'FF0F1D3A' } };
    cell.alignment = { vertical: 'middle', wrapText: true };
    if (c.note) cell.note = c.note;
  });
  ws.getRow(1).height = 32;
  if (o.total) {
    const [t, a, b] = [o.total.title, o.total.from, o.total.to].map((x) => ws.getColumn(o.columns.findIndex((c) => c.title === x) + 1).letter);
    ws.addConditionalFormatting({ ref: `${t}2:${t}${lastRow}`, rules: [{
      type: 'expression', priority: 1, formulae: [`ROUND(SUM($${a}2:$${b}2)-$${t}2,2)<>0`],
      style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFCA5A5' } }, font: { bold: true, color: { argb: 'FF991B1B' } } },
    }] });
  }
  // The first three columns of both files are Admission No, Student Name and Class
  students.forEach((s, i) => {
    const r = ws.getRow(i + 2);
    r.getCell(1).value = String(s.adm_no ?? '');
    r.getCell(2).value = s.name;
    r.getCell(3).value = [s.class_name, s.section].filter(Boolean).join(' ');
  });

  const info = wb.addWorksheet('Instructions');
  info.columns = [{ width: 24 }, { width: 34 }, { width: 60 }];
  o.info(year).forEach((t, i) => { const r = info.addRow([t]); if (!i) r.font = { bold: true }; });
  for (const t of o.tables ?? []) {
    info.addRow([]);
    info.addRow(t.titles).font = { bold: true };
    t.rows.forEach((r) => info.addRow(r));
  }
  return { data: Buffer.from(await wb.xlsx.writeBuffer()), year };
}

export function sendExcel(res: Response, data: Buffer, name: string) {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/[^0-9A-Za-z_.-]/g, '')}"`);
  res.send(data);
}

// ---------------------------------------------------------------------------
// Payments: which dues an amount pays
// ---------------------------------------------------------------------------
export interface OpenDue { dueId: number; headId: number; sort: number | null; month: string | null; left: number /* paise */ }

/**
 * Puts an amount on one fee head, starting at the month written in the file.
 * What is more than that month's balance goes to the next months of the same head.
 * Reduces `left` of the dues used. Returns the parts, and `over` = the part no due could take.
 */
export function allocate(dues: OpenDue[], headId: number, fromSort: number, amount: number) {
  const parts: { due: OpenDue; amount: number }[] = [];
  let rest = amount;
  const pool = dues.filter((d) => d.headId === headId && d.sort !== null && d.sort >= fromSort).sort((a, b) => a.sort! - b.sort! || a.dueId - b.dueId);
  for (const due of pool) {
    if (rest <= 0) break;
    const take = Math.min(rest, due.left);
    if (take <= 0) continue;
    due.left -= take; rest -= take;
    parts.push({ due, amount: take });
  }
  return { parts, over: rest };
}
