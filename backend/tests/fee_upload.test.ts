/**
 * Fees > Upload Fees: reading both Excel files and placing old payments on the right fees.
 * These tests build real .xlsx files and need no database.
 */
import ExcelJS from 'exceljs';
import { allocate, monthFinder, openSheet, OpenDue, parseAmount, parseDate, Head, Period, Student } from '../src/modules/fees/upload.lib';
import { readDetails } from '../src/modules/fees/fee_details_upload.routes';
import { OldReceipt, placeReceipt, readPayments, savingOrder } from '../src/modules/fees/payment_upload.routes';

const head = (id: number, code: string, name: string, head_type = 'RECURRING', is_system = false, is_active = true): Head => ({ id, code, name, head_type, is_system, is_active });
const heads = [head(1, 'TUITION', 'Tuition Fee'), head(2, 'OLD_DUE', 'Old Session Due', 'MISC'), head(3, 'PICNIC', 'Picnic Charge', 'MISC'),
  head(4, 'TRANSPORT', 'Transport Fee', 'TRANSPORT', true), head(5, 'LATE_FINE', 'Late Fee', 'FINE', true), head(6, 'GAMES', 'Games Fee', 'MISC', false, false)];
const periods: Period[] = ['APR', 'MAY', 'JUN'].map((code, i) => ({ id: 11 + i, code, name: `${['April', 'May', 'June'][i]} 2026`, sort_order: i + 1, due_date: `2026-0${4 + i}-10` }));
const kids: Record<string, Student> = {
  adm101: { name: 'Demo Student 1', className: '6 A', enrollmentId: 101 }, adm102: { name: 'Demo Student 2', className: '6 B', enrollmentId: 102 },
};
const findStudent = (a: string) => kids[a.toLowerCase()] ?? (a ? `No student with Admission No ${a}` : 'Admission No is blank');

async function sheet(name: string, rows: any[][]) {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet(name).addRows(rows);
  return openSheet(Buffer.from(await wb.xlsx.writeBuffer()), name);
}

describe('cells', () => {
  test('amounts', () => {
    expect(parseAmount(2000)).toBe(200000);
    expect(parseAmount('₹ 1,23,456.50')).toBe(12345650);
    expect(parseAmount('Rs. 500')).toBe(50000);
    expect(parseAmount(19.99)).toBe(1999);
    for (const bad of ['abc', '', -5, 1.234, 1e12]) expect(typeof parseAmount(bad)).toBe('string');
    expect(typeof parseAmount({ error: '#REF!' } as any)).toBe('string');
    expect(parseAmount({ formula: 'A1+B1', result: 750 } as any)).toBe(75000);
  });

  test('dates are read as DD-MM-YYYY', () => {
    expect(parseDate('05-04-2026')).toBe('2026-04-05');
    expect(parseDate('5/4/2026')).toBe('2026-04-05');
    expect(parseDate(new Date(Date.UTC(2026, 4, 10)))).toBe('2026-05-10');
    expect(parseDate(null)).toBeNull();
    for (const bad of ['31-02-2026', '05-04-26', 'soon']) expect(parseDate(bad)).toHaveProperty('error');
  });

  test('months by code or name', () => {
    const f = monthFinder(periods);
    expect(['APR', 'apr', 'April', 'April 2026'].map((s) => f(s)?.id)).toEqual([11, 11, 11, 11]);
    expect(f('April 2025')).toBeUndefined();
    expect(f('JAN')).toBeUndefined();
  });
});

describe('Fee Details', () => {
  const H = ['Admission No', 'Student Name', 'Class', 'Fee Head', 'Month', 'Amount', 'Due Date', 'Remarks'];
  const read = async (rows: any[][], header = H) => readDetails(await sheet('Fee Details', [header, ...rows]), { heads, periods, findStudent });

  test('reads good rows and leaves out students with nothing filled in', async () => {
    const r = await read([['ADM101', 'Demo Student 1', '6 A', 'OLD_DUE', 'APR', 3500, null, 'Session 2025-26'], ['ADM102', 'Demo Student 2', '6 B'], ['adm102', '', '', 'Picnic Charge', 'May', '800', '20-05-2026']]);
    expect(r.map((x) => [x.result.row, x.enrollmentId, x.headId, x.periodId, x.paise, x.dueDate, x.remarks])).toEqual([
      [2, 101, 2, 11, 350000, null, 'Session 2025-26'], [4, 102, 3, 12, 80000, '2026-05-20', 'Fee upload']]);
    expect(r.flatMap((x) => x.result.messages)).toEqual([]);
  });

  test('names every mistake of a row', async () => {
    const r = await read([['ADM999', '', '', 'MISSING', 'JAN', 0, '31-02-2026'], ['ADM101', '', '', 'TRANSPORT', 'APR', 10], ['ADM101', '', '', 'LATE_FINE', 'APR', 10], ['ADM101', '', '', 'GAMES', 'APR', 10], ['ADM101', '', '', 'PICNIC', '', '']]);
    expect(r[0].result.messages).toEqual(['No student with Admission No ADM999', 'Fee Head "MISSING" is not in the Fee Head master', 'Month "JAN" is not a billing month of this academic year', 'Amount must be more than zero', 'Due Date is not a valid date']);
    expect(r[1].result.messages[0]).toMatch(/Transport/); expect(r[2].result.messages[0]).toMatch(/Late fee/); expect(r[3].result.messages[0]).toMatch(/not active/);
    expect(r[4].result.messages).toEqual(['Month is blank', 'Amount is blank']);
  });

  test('the same student, head and month twice is an error', async () => {
    const r = await read([['ADM101', '', '', 'PICNIC', 'MAY', 800], ['ADM101', '', '', 'PICNIC', 'MAY', 800], ['ADM102', '', '', 'PICNIC', 'MAY', 800]]);
    expect(r.map((x) => x.result.messages)).toEqual([[], ['Same student, fee head and month as row 2'], []]);
  });

  test('a file that is not the sample is refused', async () => {
    await expect(read([['ADM101']], ['Admission No', 'Fee Head'])).rejects.toThrow('Missing columns: Month, Amount');
    await expect(read([['ADM101', 'Demo Student 1', '6 A']])).rejects.toThrow('No fees found');
    await expect(openSheet(Buffer.from('not excel'), 'Fee Details')).rejects.toThrow('could not be read');
  });
});

describe('Payments Received', () => {
  const H = ['Admission No', 'Student Name', 'Class', 'Old Receipt No', 'Receipt Date', 'Month', 'TUITION', 'OLD_DUE', 'PICNIC', 'Late Fee', 'Total', 'Payment Mode', 'Reference / Cheque No', 'Bank', 'Cheque Date', 'Status', 'Cancel Date', 'Cancel Reason', 'Remarks'];
  const row = (o: Record<string, any>, header = H) => header.map((c) => ({ 'Admission No': 'ADM101', 'Old Receipt No': '245', 'Receipt Date': '10-05-2026', Month: 'APR', 'Payment Mode': 'CASH', ...o } as Record<string, any>)[c] ?? null);
  const read = async (rows: any[][], header = H) =>
    readPayments(await sheet('Payments', [header, ...rows]), { heads, periods, banks: [{ id: 7, name: 'Demo Bank' }], findStudent, today: '2026-12-28' });
  const errors = (r: OldReceipt[]) => r.flatMap((x) => x.lines.flatMap((l) => l.result.messages));

  test('rows with the same old receipt number become one receipt', async () => {
    const r = await read([row({ TUITION: 2000, OLD_DUE: 3500, Total: 5500 }), row({ Month: 'MAY', TUITION: 2000, Total: 2000, 'Old Receipt No': 245 }),
      ['ADM102', 'Demo Student 2', '6 B'], row({ 'Admission No': 'ADM102', 'Old Receipt No': '246', TUITION: 2500, Total: 2500, 'Payment Mode': 'upi', 'Reference / Cheque No': 'UPI1' })]);
    expect(errors(r)).toEqual([]);
    expect(r.map((x) => [x.no, x.enrollmentId, x.date, x.mode, x.status, x.lines.length])).toEqual([['245', 101, '2026-05-10', 'CASH', 'PAID', 2], ['246', 102, '2026-05-10', 'UPI', 'PAID', 1]]);
    expect(r[0].lines[0].amounts).toEqual([{ headId: 1, code: 'TUITION', paise: 200000 }, { headId: 2, code: 'OLD_DUE', paise: 350000 }]);
  });

  test('up to 300 filled rows; students with nothing filled in do not count', async () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => row({ 'Old Receipt No': `B${i}`, TUITION: 1, Total: 1 }));
    const empty = Array.from({ length: 400 }, () => ['ADM102', 'Demo Student 2', '6 B']);
    expect(await read([...empty, ...rows(300)])).toHaveLength(300);
    await expect(read(rows(301))).rejects.toThrow('Up to 300 filled rows per file');
  });

  test('a column that is not a fee head stops the whole file', async () => {
    await expect(read([], [...H, 'SWIMMING'])).rejects.toThrow('Not in the Fee Head master: SWIMMING');
    await expect(read([], [...H, 'Tuition Fee'])).rejects.toThrow('in the file twice');
  });

  test('the total must match, and an error in one row stops the whole receipt', async () => {
    const r = await read([row({ TUITION: 2000, 'Late Fee': 50, Total: 2000 }), row({ Month: 'MAY', TUITION: 2000, Total: 2000 })]);
    expect(errors(r)).toEqual(['Total is Rs 2,000 but the fee heads and Late Fee add up to Rs 2,050', 'Receipt 245 has an error in row 2']);
    expect(r[0].lines.every((l) => l.result.status === 'ERROR')).toBe(true);
  });

  test('rows of one receipt must agree, with one row per month', async () => {
    const r = await read([row({ TUITION: 100, Total: 100 }), row({ 'Admission No': 'ADM102', 'Receipt Date': '11-05-2026', Month: 'MAY', TUITION: 100, Total: 100 }), row({ TUITION: 100, Total: 100 })]);
    expect(errors(r)[1]).toBe('Different from row 2 of receipt 245: Admission No, Receipt Date');
    expect(errors(r)[2]).toMatch('already has APR in row 2');
  });

  test('payment details that are missing or wrong', async () => {
    const one = async (o: Record<string, any>) => errors(await read([row({ TUITION: 100, Total: 100, ...o })]));
    expect(await one({ 'Payment Mode': 'UPI' })).toEqual(['Reference / Cheque No is required for UPI']);
    expect(await one({ 'Payment Mode': 'CHEQUE', 'Reference / Cheque No': '004512' })).toEqual(['Bank is required for CHEQUE']);
    expect(await one({ 'Payment Mode': 'CHEQUE', 'Reference / Cheque No': '004512', Bank: 'demo bank' })).toEqual([]);
    expect(await one({ 'Payment Mode': 'CARDS' })).toEqual(['Payment Mode must be one of CASH, UPI, NEFT, CARD, CHEQUE, DD']);
    expect(await one({ 'Receipt Date': '01-01-2027' })).toEqual(['Receipt Date cannot be in the future']);
    expect(await one({ TUITION: null, 'Late Fee': 100 })).toEqual(['Write an amount in at least one fee head']);
    expect(await one({ Status: 'CANCELLED' })).toEqual(['Cancel Date is required for CANCELLED', 'Cancel Reason is required for CANCELLED']);
    expect(await one({ Status: 'BOUNCED', 'Cancel Date': '12-05-2026', 'Cancel Reason': 'x' })).toEqual(['Only a CHEQUE or DD receipt can be BOUNCED']);
    expect(await one({ Status: 'CANCELLED', 'Cancel Date': '09-05-2026', 'Cancel Reason': 'x' })).toEqual(['Cancel Date is before the Receipt Date']);
    expect(await one({ 'Cancel Reason': 'x' })).toHaveLength(1);
  });

  const dues = (): OpenDue[] => [
    { dueId: 3, headId: 1, sort: 3, month: 'JUN', left: 200000 }, { dueId: 1, headId: 1, sort: 1, month: 'APR', left: 200000 }, { dueId: 2, headId: 1, sort: 2, month: 'MAY', left: 200000 },
    { dueId: 9, headId: 2, sort: 1, month: 'APR', left: 350000 }];

  test('extra money goes to the next months of the same head only', () => {
    const d = dues();
    const r = allocate(d, 1, 2, 250000);
    expect(r.parts.map((p) => [p.due.dueId, p.amount])).toEqual([[2, 200000], [3, 50000]]);
    expect(r.over).toBe(0);
    expect(d.find((x) => x.dueId === 1)!.left).toBe(200000);
    expect(allocate(d, 1, 3, 200000).over).toBe(50000);
    expect(allocate(d, 3, 1, 100).over).toBe(100);
  });

  test('a two-month receipt pays each fee once, and says where extra money went', async () => {
    const [rc] = await read([row({ TUITION: 2500, OLD_DUE: 3500, Total: 6000 }), row({ Month: 'MAY', TUITION: 2000, Total: 2000 })]);
    expect(placeReceipt(rc, dues())).toEqual([{ dueId: 1, amount: 200000 }, { dueId: 2, amount: 200000 }, { dueId: 9, amount: 350000 }, { dueId: 3, amount: 50000 }]);
    expect(rc.lines.map((l) => l.result.warnings)).toEqual([['TUITION: Rs 500 goes to MAY'], ['TUITION: Rs 500 goes to JUN']]);
    expect(errors([rc])).toEqual([]);
  });

  test('money that no unpaid fee can take is an error', async () => {
    const [rc] = await read([row({ Month: 'JUN', TUITION: 2500, PICNIC: 800, Total: 3300 })]);
    placeReceipt(rc, dues());
    expect(errors([rc])).toEqual(['TUITION: Rs 500 is more than the unpaid fees from JUN onwards', 'PICNIC: no unpaid fee from JUN onwards. Check the fee structure or upload it in Fee Details first']);
  });

  test('cancelled receipts are saved first, then the oldest', async () => {
    const r = await read([row({ 'Old Receipt No': '3', 'Receipt Date': '12-05-2026', TUITION: 1, Total: 1 }), row({ 'Old Receipt No': '2', TUITION: 1, Total: 1 }),
      row({ 'Old Receipt No': '4', 'Receipt Date': '13-05-2026', TUITION: 1, Total: 1, Status: 'CANCELLED', 'Cancel Date': '14-05-2026', 'Cancel Reason': 'Wrong student' })]);
    expect(errors(r)).toEqual([]);
    expect(r.sort(savingOrder).map((x) => x.no)).toEqual(['4', '2', '3']);
  });
});
