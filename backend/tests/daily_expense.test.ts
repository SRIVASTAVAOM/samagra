import { editBlock, editBody, expenseBody, hourNow, isBillUrl, popupDue, rangeQuery, summarize } from '../src/modules/expenses/expense.lib';
import { ruleFor } from '../src/modules/admin_users/access.guard';
import { MENU_KEYS } from '../src/modules/admin_users/menu.catalog';
import { isModuleEnabled, resolveModuleForApiPath } from '../src/config/modules.registry';

const entry = { head_id: 1, detail: 'Tea and sugar', amount: 320 };

describe('daily expense rules', () => {
  test('only an entry of today can be edited, and not a cancelled one', () => {
    expect(editBlock({ expense_date: '2026-12-25', is_cancelled: false }, '2026-12-25')).toBeNull();
    expect(editBlock({ expense_date: '2026-12-24', is_cancelled: false }, '2026-12-25')).toMatch(/today/);
    expect(editBlock({ expense_date: '2026-12-25', is_cancelled: true }, '2026-12-25')).toMatch(/cancelled/);
  });

  test('an edit needs a reason, even on the same day', () => {
    expect(editBody.safeParse(entry).success).toBe(false);
    expect(editBody.safeParse({ ...entry, reason: '   ' }).success).toBe(false);
    expect(editBody.safeParse({ ...entry, reason: 'Wrong amount' }).success).toBe(true);
  });

  test('popup: from 3 PM school time, with some expense, once a day', () => {
    expect(hourNow(new Date('2026-12-25T09:29:00Z'))).toBe(14); // 2:59 PM in India
    expect(hourNow(new Date('2026-12-25T09:30:00Z'))).toBe(15);
    expect(hourNow(new Date('2026-12-24T18:30:00Z'))).toBe(0);
    expect(popupDue(14, 500, false)).toBe(false);
    expect(popupDue(15, 500, false)).toBe(true);
    expect(popupDue(20, 0, false)).toBe(false);
    expect(popupDue(20, 500, true)).toBe(false);
  });

  test('amount and bill photo', () => {
    expect(expenseBody.safeParse(entry).success).toBe(true); // bill is optional
    for (const amount of [0, -5, 10.555, 'abc']) expect(expenseBody.safeParse({ ...entry, amount }).success).toBe(false);
    expect(expenseBody.parse({ ...entry, amount: '1234.35' }).amount).toBe(1234.35);
    expect(isBillUrl('https://res.cloudinary.com/x/image/upload/bill.jpg')).toBe(true);
    expect(isBillUrl('https://res.cloudinary.com.evil.test/bill.jpg')).toBe(false);
    expect(isBillUrl('javascript:alert(1)')).toBe(false);
  });

  test('ledger: highest head first, cancelled left out, no rounding drift', () => {
    const r = (expense_date: string, head_id: number, head: string, amount: number, is_cancelled = false) => ({ expense_date, head_id, head, amount, is_cancelled });
    const s = summarize([r('2026-12-24', 1, 'Tea', 0.1), r('2026-12-25', 1, 'Tea', 0.2), r('2026-12-25', 2, 'Diesel', 3600), r('2026-12-25', 2, 'Diesel', 999, true)]);
    expect(s.total).toBe(3600.3);
    expect(s.count).toBe(3);
    expect(s.heads.map((x) => [x.head, x.total])).toEqual([['Diesel', 3600], ['Tea', 0.3]]);
    expect(s.days).toEqual([{ date: '2026-12-25', total: 3600.2, count: 2 }, { date: '2026-12-24', total: 0.1, count: 1 }]);
    expect(summarize([])).toEqual({ total: 0, count: 0, heads: [], days: [] });
  });

  test('date range', () => {
    expect(rangeQuery.safeParse({ from: '2026-04-01', to: '2027-03-31' }).success).toBe(true);
    expect(rangeQuery.safeParse({ from: '2026-12-26', to: '2026-12-25' }).success).toBe(false);
    expect(rangeQuery.safeParse({ from: '2026-02-30', to: '2026-03-01' }).success).toBe(false);
    expect(rangeQuery.safeParse({ from: '2020-01-01', to: '2026-01-01' }).success).toBe(false);
  });

  test('off until Super Admin turns it on; limited admins need the menu', () => {
    for (const p of ['/api/v1/expenses/12', '/api/v1/management-expenses/today']) expect(resolveModuleForApiPath(p)).toBe('daily_expense');
    expect(isModuleEnabled(null, 'daily_expense')).toBe(false);
    expect(isModuleEnabled({ daily_expense: true } as never, 'daily_expense')).toBe(true);
    for (const m of ['GET', 'POST', 'PUT']) expect(ruleFor(m, '/api/v1/expenses')?.keys).toEqual(['/expenses']);
    expect(MENU_KEYS.has('/expenses')).toBe(true);
  });
});
