/**
 * Excel and PDF output for any Student Report result.
 * PDF: A4 (landscape for wide reports), school name, report title, filters,
 * a table that repeats its header on every page, totals and page numbers.
 */
import ExcelJS from 'exceljs';
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib';
import { ReportResult, Column } from './report.base';

const dmy = (v: unknown) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? '')); return m ? `${m[3]}-${m[2]}-${m[1]}` : String(v ?? ''); };

export function cell(col: Column, v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  if (col.type === 'date') return dmy(v);
  if (col.type === 'percent') return `${Number(v).toFixed(1)}%`;
  return String(v);
}

export async function toExcel(r: ReportResult, schoolName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Samagra ERP';
  const ws = wb.addWorksheet(r.title.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '), { views: [{ state: 'frozen', ySplit: 4 }] });
  const n = Math.max(1, r.columns.length);
  ws.mergeCells(1, 1, 1, n); ws.getCell(1, 1).value = schoolName; ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.mergeCells(2, 1, 2, n); ws.getCell(2, 1).value = r.title; ws.getCell(2, 1).font = { bold: true, size: 12 };
  ws.mergeCells(3, 1, 3, n); ws.getCell(3, 1).value = [...r.subtitle, ...(r.note ? [r.note] : [])].join('  |  '); ws.getCell(3, 1).font = { italic: true, size: 9, color: { argb: 'FF555555' } };
  const head = ws.getRow(4);
  r.columns.forEach((c, i) => {
    const h = head.getCell(i + 1);
    h.value = c.label; h.font = { bold: true }; h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8E8F7' } };
    h.border = { bottom: { style: 'thin' } }; h.alignment = { vertical: 'middle', wrapText: true, horizontal: c.type && c.type !== 'text' && c.type !== 'date' ? 'right' : 'left' };
  });
  const put = (row: Record<string, unknown>, bold = false) => {
    const xr = ws.addRow(r.columns.map((c) => {
      const v = row[c.key];
      if (v === null || v === undefined || v === '') return null;
      if (c.type === 'number') return Number(v);
      if (c.type === 'percent') return Number(v) / 100;
      if (c.type === 'date') return dmy(v);
      return String(v);
    }));
    r.columns.forEach((c, i) => { if (c.type === 'percent') xr.getCell(i + 1).numFmt = '0.0%'; });
    if (bold) xr.font = { bold: true };
  };
  for (const row of r.rows) put(row);
  if (r.totals) put(r.totals, true);
  r.columns.forEach((c, i) => {
    const longest = Math.max(c.label.length, ...r.rows.slice(0, 300).map((row) => cell(c, row[c.key]).length));
    ws.getColumn(i + 1).width = Math.min(45, Math.max(5, longest + 2));
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function safe(font: PDFFont, t: string) {
  let o = '';
  for (const ch of t.replace(/[\r\n\t]/g, ' ')) { try { font.encodeText(ch); o += ch; } catch { o += '?'; } }
  return o;
}
function fit(font: PDFFont, size: number, t: string, w: number) {
  let s = safe(font, t);
  if (font.widthOfTextAtSize(s, size) <= w) return s;
  while (s.length > 1 && font.widthOfTextAtSize(s + '..', size) > w) s = s.slice(0, -1);
  return s + '..';
}

export async function toPdf(r: ReportResult, schoolName: string, generatedOn: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(r.title); doc.setProducer('Samagra ERP');
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const wide = r.landscape || r.columns.length > 7;
  const [W, H] = wide ? [841.89, 595.28] : [595.28, 841.89];
  const M = 28;
  const usable = W - 2 * M;
  const many = r.columns.length > 20;
  const size = many ? 6.3 : r.columns.length > 10 ? 7.2 : 8.5;
  const pad = many ? 1.6 : 3;
  const rowH = size + pad * 2 + 2;

  // Column widths from content, scaled to the page
  const natural = r.columns.map((c) => {
    const sample = r.rows.slice(0, 200).map((row) => reg.widthOfTextAtSize(safe(reg, cell(c, row[c.key])), size));
    const w = Math.max(bold.widthOfTextAtSize(safe(bold, c.label), size), ...sample, 10) + pad * 2;
    return Math.min(w, many ? 70 : 180);
  });
  const total = natural.reduce((a, b) => a + b, 0);
  const widths = natural.map((w) => (w * usable) / total);

  const pages: PDFPage[] = [];
  let page!: PDFPage; let y = 0;
  const text = (p: PDFPage, t: string, x: number, yy: number, f: PDFFont, s: number, color = rgb(0.1, 0.1, 0.15)) => p.drawText(t, { x, y: yy, size: s, font: f, color });

  const header = () => {
    page = doc.addPage([W, H]); pages.push(page);
    y = H - M;
    text(page, fit(bold, 13, schoolName, usable), M, y - 12, bold, 13); y -= 18;
    text(page, fit(bold, 11, r.title, usable), M, y - 11, bold, 11, rgb(0.29, 0.29, 0.67)); y -= 15;
    const sub = [...r.subtitle, `Generated ${generatedOn}`].join('   |   ');
    text(page, fit(reg, 8, sub, usable), M, y - 8, reg, 8, rgb(0.35, 0.35, 0.4)); y -= 12;
    if (r.note && pages.length === 1) { text(page, fit(reg, 7.5, r.note, usable), M, y - 8, reg, 7.5, rgb(0.35, 0.35, 0.4)); y -= 11; }
    y -= 4;
    // table header
    const hh = rowH + 2;
    page.drawRectangle({ x: M, y: y - hh, width: usable, height: hh, color: rgb(0.91, 0.91, 0.97) });
    let x = M;
    r.columns.forEach((c, i) => {
      const t = fit(bold, size, c.label, widths[i] - pad * 2);
      const tw = bold.widthOfTextAtSize(t, size);
      const right = c.type === 'number' || c.type === 'percent';
      text(page, t, right ? x + widths[i] - pad - tw : x + pad, y - hh + pad + 2, bold, size);
      x += widths[i];
    });
    y -= hh;
  };

  const drawRow = (row: Record<string, unknown>, isTotal = false, zebra = false) => {
    if (y - rowH < M + 14) header();
    if (zebra) page.drawRectangle({ x: M, y: y - rowH, width: usable, height: rowH, color: rgb(0.975, 0.975, 0.99) });
    if (isTotal) page.drawLine({ start: { x: M, y }, end: { x: M + usable, y }, thickness: 0.8, color: rgb(0.4, 0.4, 0.5) });
    let x = M;
    const f = isTotal ? bold : reg;
    r.columns.forEach((c, i) => {
      const t = fit(f, size, cell(c, row[c.key]), widths[i] - pad * 2);
      const tw = f.widthOfTextAtSize(t, size);
      const right = c.type === 'number' || c.type === 'percent';
      const center = /^d\d{1,2}$/.test(c.key);
      const tx = right ? x + widths[i] - pad - tw : center ? x + (widths[i] - tw) / 2 : x + pad;
      const color = t === 'A' && center ? rgb(0.75, 0.1, 0.1) : rgb(0.1, 0.1, 0.15);
      if (t) text(page, t, tx, y - rowH + pad + 2, f, size, color);
      x += widths[i];
    });
    y -= rowH;
    page.drawLine({ start: { x: M, y }, end: { x: M + usable, y }, thickness: 0.25, color: rgb(0.85, 0.85, 0.9) });
  };

  header();
  if (!r.rows.length) text(page, 'No records for the selected filters.', M, y - 16, reg, 9, rgb(0.4, 0.4, 0.45));
  r.rows.forEach((row, i) => drawRow(row, false, i % 2 === 1));
  if (r.totals) drawRow(r.totals, true);

  pages.forEach((p, i) => {
    const t = `Page ${i + 1} of ${pages.length}`;
    p.drawText(t, { x: W - M - reg.widthOfTextAtSize(t, 7.5), y: M - 14, size: 7.5, font: reg, color: rgb(0.45, 0.45, 0.5) });
    p.drawText('Samagra ERP', { x: M, y: M - 14, size: 7.5, font: reg, color: rgb(0.6, 0.6, 0.65) });
  });
  return Buffer.from(await doc.save());
}
