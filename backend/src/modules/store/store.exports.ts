/**
 * PDF & Excel Export Helpers for Book & Stationery and School Uniform Store.
 * Uses existing repo dependencies: `pdf-lib` and `exceljs` (zero new packages).
 */
import ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

function fmtMoney(v: unknown): string {
  const n = Number(v ?? 0);
  return `Rs. ${n.toFixed(2)}`;
}

function safe(v: unknown): string {
  return String(v ?? '').replace(/[^\x20-\x7E]/g, ' ');
}

export async function renderSaleReceiptPdf(sale: any, isReprint = false): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  let page = doc.addPage([595.28, 841.89]); // A4 portrait
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const margin = 40;
  const pageWidth = page.getWidth();
  let y = page.getHeight() - margin;

  const drawText = (text: string, x: number, size = 10, isBold = false, color = rgb(0.12, 0.12, 0.12)) => {
    page.drawText(safe(text), { x, y, size, font: isBold ? bold : font, color });
  };

  // Header
  drawText(sale.school_name || 'School', margin, 16, true, rgb(0.15, 0.2, 0.45));
  if (isReprint) {
    drawText('REPRINT', pageWidth - margin - 60, 11, true, rgb(0.7, 0.15, 0.15));
  }
  y -= 16;
  if (sale.school_address) {
    drawText(String(sale.school_address).slice(0, 90), margin, 9, false, rgb(0.4, 0.4, 0.4));
    y -= 13;
  }
  if (sale.school_phone || sale.school_email) {
    drawText([sale.school_phone, sale.school_email].filter(Boolean).join('  |  '), margin, 9, false, rgb(0.4, 0.4, 0.4));
    y -= 14;
  }

  // Title banner
  page.drawLine({ start: { x: margin, y }, end: { x: pageWidth - margin, y }, thickness: 1.5, color: rgb(0.29, 0.28, 0.67) });
  y -= 18;
  const title = sale.domain === 'BOOK' ? 'BOOK & STATIONERY RECEIPT' : 'SCHOOL UNIFORM RECEIPT';
  drawText(title, margin, 12, true);
  if (sale.status === 'CANCELLED') {
    drawText('STATUS: CANCELLED', pageWidth - margin - 130, 11, true, rgb(0.75, 0.1, 0.1));
  }
  y -= 20;

  // Meta grid
  drawText(`Receipt No: ${sale.receipt_code}`, margin, 10, true);
  drawText(`Date: ${String(sale.sale_date).slice(0, 10)}`, 340, 10);
  y -= 15;
  drawText(`Student: ${sale.student_name}`, margin, 10, true);
  drawText(`Adm No: ${sale.admission_number || '-'}`, 340, 10);
  y -= 15;
  drawText(`Class/Sec: ${sale.class_name || '-'}${sale.section_name ? ' - ' + sale.section_name : ''}`, margin, 10);
  drawText(`Session: ${sale.session_label || '-'}`, 340, 10);
  y -= 22;

  // Table header
  const colX = {
    idx: margin,
    name: margin + 24,
    cat: 260,
    size: 335,
    qty: 395,
    rate: 430,
    total: 495,
  };

  page.drawRectangle({ x: margin, y: y - 4, width: pageWidth - margin * 2, height: 18, color: rgb(0.94, 0.94, 0.98) });
  drawText('#', colX.idx + 2, 9, true);
  drawText('Item Name', colX.name, 9, true);
  drawText('Category', colX.cat, 9, true);
  drawText(sale.domain === 'UNIFORM' ? 'Size' : 'Type', colX.size, 9, true);
  drawText('Qty', colX.qty, 9, true);
  drawText('Rate', colX.rate, 9, true);
  drawText('Total', colX.total, 9, true);
  y -= 20;

  const items: any[] = sale.items || [];
  items.forEach((it, idx) => {
    if (y < 140) {
      page = doc.addPage([595.28, 841.89]);
      y = page.getHeight() - margin;
    }
    const nameStr = String(it.item_name_snapshot || '').slice(0, 34);
    drawText(String(idx + 1), colX.idx + 2, 9);
    drawText(nameStr, colX.name, 9);
    drawText(String(it.category_snapshot || ''), colX.cat, 8);
    drawText(sale.domain === 'UNIFORM' ? String(it.size_label_snapshot || '-') : it.is_optional_snapshot ? 'Optional' : 'Mandatory', colX.size, 8);
    drawText(String(it.qty), colX.qty, 9);
    drawText(Number(it.unit_price_snapshot).toFixed(2), colX.rate, 9);
    drawText(Number(it.line_total).toFixed(2), colX.total, 9);
    y -= 15;
  });

  y -= 6;
  page.drawLine({ start: { x: margin, y }, end: { x: pageWidth - margin, y }, thickness: 0.75, color: rgb(0.8, 0.8, 0.85) });
  y -= 16;

  // Totals
  const sumX = 360;
  const valX = 480;
  if (sale.domain === 'BOOK') {
    drawText('Mandatory Subtotal:', sumX, 9);
    drawText(fmtMoney(sale.subtotal_mandatory), valX, 9);
    y -= 14;
    drawText('Optional Subtotal:', sumX, 9);
    drawText(fmtMoney(sale.subtotal_optional), valX, 9);
    y -= 14;
  }
  drawText('Gross Total:', sumX, 9, true);
  drawText(fmtMoney(sale.gross_total), valX, 9, true);
  y -= 14;
  if (Number(sale.discount_amount) > 0) {
    drawText(`Discount${sale.discount_reason ? ' (' + String(sale.discount_reason).slice(0, 18) + ')' : ''}:`, sumX, 9);
    drawText(`- ${fmtMoney(sale.discount_amount)}`, valX, 9);
    y -= 14;
  }
  drawText('Net Payable:', sumX, 10, true);
  drawText(fmtMoney(sale.net_payable), valX, 10, true);
  y -= 15;
  drawText('Paid Total:', sumX, 10, true, rgb(0.05, 0.45, 0.25));
  drawText(fmtMoney(sale.paid_total), valX, 10, true, rgb(0.05, 0.45, 0.25));
  y -= 15;
  drawText('Balance Due:', sumX, 10, true, Number(sale.balance_due) > 0 ? rgb(0.7, 0.15, 0.15) : rgb(0.2, 0.2, 0.2));
  drawText(fmtMoney(sale.balance_due), valX, 10, true, Number(sale.balance_due) > 0 ? rgb(0.7, 0.15, 0.15) : rgb(0.2, 0.2, 0.2));
  y -= 24;

  // Payments list
  const payments: any[] = sale.payments || [];
  if (payments.length > 0) {
    drawText('Payment History:', margin, 10, true);
    y -= 15;
    for (const pm of payments) {
      if (y < 60) {
        page = doc.addPage([595.28, 841.89]);
        y = page.getHeight() - margin;
      }
      const line = `${pm.payment_receipt_code}  |  ${String(pm.payment_date).slice(0, 10)}  |  ${pm.payment_mode}  |  ${fmtMoney(pm.amount)}${pm.reference_no ? '  |  Ref: ' + pm.reference_no : ''}  [${pm.status}]`;
      drawText(line, margin, 8.5, false, pm.status === 'CANCELLED' ? rgb(0.6, 0.2, 0.2) : rgb(0.2, 0.2, 0.2));
      y -= 13;
    }
  }

  y = Math.min(y - 20, 60);
  if (y < 40) y = 40;
  drawText(`Issued by: ${sale.sold_by_name || 'Admin'}  |  This is a computer-generated receipt.`, margin, 8, false, rgb(0.45, 0.45, 0.45));

  return doc.save();
}

export async function renderReportExcel(report: any, title: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Samagra ERP';
  wb.created = new Date();

  const summarySheet = wb.addWorksheet('Summary');
  summarySheet.addRow([title]);
  summarySheet.getRow(1).font = { bold: true, size: 14 };
  summarySheet.addRow([]);
  summarySheet.addRow(['Metric', 'Value']);
  summarySheet.getRow(3).font = { bold: true };
  const s = report.summary || {};
  summarySheet.addRow(['Total Bills', Number(s.total_bills ?? 0)]);
  summarySheet.addRow(['Mandatory Subtotal', Number(s.mandatory_total ?? 0)]);
  summarySheet.addRow(['Optional Subtotal', Number(s.optional_total ?? 0)]);
  summarySheet.addRow(['Gross Total', Number(s.gross_total ?? 0)]);
  summarySheet.addRow(['Discount Total', Number(s.discount_total ?? 0)]);
  summarySheet.addRow(['Net Payable', Number(s.net_payable ?? 0)]);
  summarySheet.addRow(['Paid Total', Number(s.paid_total ?? 0)]);
  summarySheet.addRow(['Balance Due', Number(s.balance_due ?? 0)]);
  summarySheet.columns = [{ width: 26 }, { width: 20 }];

  const txSheet = wb.addWorksheet('Transactions');
  txSheet.addRow([
    'Receipt Code', 'Domain', 'Sale Date', 'Adm No', 'Student Name', 'Class', 'Section',
    'Gross', 'Discount', 'Net Payable', 'Paid', 'Balance Due', 'Payment Modes', 'Status',
  ]);
  txSheet.getRow(1).font = { bold: true };
  for (const r of report.transactions || []) {
    txSheet.addRow([
      r.receipt_code,
      r.domain,
      String(r.sale_date).slice(0, 10),
      r.admission_number || '',
      r.student_name || '',
      r.class_name || '',
      r.section_name || '',
      Number(r.gross_total ?? 0),
      Number(r.discount_amount ?? 0),
      Number(r.net_payable ?? 0),
      Number(r.paid_total ?? 0),
      Number(r.balance_due ?? 0),
      r.payment_modes || '',
      r.status,
    ]);
  }
  txSheet.columns.forEach((col) => { col.width = 16; });

  const itemsSheet = wb.addWorksheet('Item Summary');
  itemsSheet.addRow(['Domain', 'Item Name', 'Category', 'Size', 'Qty Sold', 'Total Amount']);
  itemsSheet.getRow(1).font = { bold: true };
  for (const it of report.topItems || []) {
    itemsSheet.addRow([it.domain, it.item_name, it.category, it.size_label, Number(it.qty_sold ?? 0), Number(it.total_amount ?? 0)]);
  }
  itemsSheet.columns.forEach((col) => { col.width = 18; });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export async function renderReportPdf(report: any, title: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  let page = doc.addPage([841.89, 595.28]); // A4 landscape
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const margin = 32;
  let y = page.getHeight() - margin;
  const draw = (txt: string, x: number, size = 8.5, isBold = false) => {
    page.drawText(safe(txt), { x, y, size, font: isBold ? bold : font, color: rgb(0.12, 0.12, 0.12) });
  };

  draw(title, margin, 14, true);
  y -= 18;
  const s = report.summary || {};
  draw(
    `Bills: ${s.total_bills ?? 0}  |  Gross: ${fmtMoney(s.gross_total)}  |  Discount: ${fmtMoney(s.discount_total)}  |  Net: ${fmtMoney(s.net_payable)}  |  Paid: ${fmtMoney(s.paid_total)}  |  Balance: ${fmtMoney(s.balance_due)}`,
    margin,
    9.5,
    true
  );
  y -= 22;

  const headers = [
    ['Receipt', margin],
    ['Type', 145],
    ['Date', 195],
    ['Student', 255],
    ['Class', 385],
    ['Net', 465],
    ['Paid', 530],
    ['Balance', 595],
    ['Mode', 665],
    ['Status', 745],
  ] as const;

  for (const [label, x] of headers) draw(label, x, 8.5, true);
  y -= 14;

  for (const r of (report.transactions || []).slice(0, 500)) {
    if (y < 40) {
      page = doc.addPage([841.89, 595.28]);
      y = page.getHeight() - margin;
      for (const [label, x] of headers) draw(label, x, 8.5, true);
      y -= 14;
    }
    draw(String(r.receipt_code || ''), margin, 8);
    draw(String(r.domain || ''), 145, 8);
    draw(String(r.sale_date || '').slice(0, 10), 195, 8);
    draw(String(r.student_name || '').slice(0, 22), 255, 8);
    draw(`${r.class_name || '-'}${r.section_name && r.section_name !== '-' ? '-' + r.section_name : ''}`, 385, 8);
    draw(Number(r.net_payable ?? 0).toFixed(2), 465, 8);
    draw(Number(r.paid_total ?? 0).toFixed(2), 530, 8);
    draw(Number(r.balance_due ?? 0).toFixed(2), 595, 8);
    draw(String(r.payment_modes || '-').slice(0, 14), 665, 8);
    draw(String(r.status || ''), 745, 8);
    y -= 12;
  }

  return doc.save();
}
