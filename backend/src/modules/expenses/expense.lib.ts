/** Rules, input checks and shared queries of the Daily Expense module. */
import { z } from 'zod';
import { AppError, Db, isoDate, many, toPaise, toRupees } from '../fees/fee.lib';
import type { AuthenticatedRequest } from '../../types/auth.types';

/** The management popup starts at 3:00 PM, school time. */
export const POPUP_HOUR = 15;
const MAX_DAYS = 366;

export const COMMON_HEADS: Array<{ name: string; for_bus: boolean }> = [
  { name: 'Tea and refreshment', for_bus: false },
  { name: 'Grocery', for_bus: false },
  { name: 'Stationery', for_bus: false },
  { name: 'Cleaning', for_bus: false },
  { name: 'Electricity', for_bus: false },
  { name: 'Repair', for_bus: false },
  { name: 'Diesel', for_bus: true },
  { name: 'Bus maintenance', for_bus: true },
];

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
const id = z.coerce.number().int().positive();
export const idParam = id;
export const headBody = z.object({ name: z.string().trim().min(1, 'Write a name').max(60), for_bus: z.boolean().default(false), is_active: z.boolean().default(true) });
export const reason = z.string({ required_error: 'Write the reason' }).trim().min(3, 'Write the reason').max(300);

/** Only a file this server uploaded to Cloudinary can be linked as a bill. */
export const isBillUrl = (v: string) => {
  try { const u = new URL(v); return u.protocol === 'https:' && u.hostname === 'res.cloudinary.com'; } catch { return false; }
};
export const expenseBody = z.object({
  head_id: id,
  bus_id: id.nullish(),
  detail: z.string().trim().min(1, 'Write what it was for').max(300),
  paid_to: z.string().trim().max(120).nullish(),
  amount: z.coerce.number().positive('Must be more than 0').max(9_999_999).refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, 'Use at most 2 decimals'),
  bill_url: z.string().trim().max(500).refine(isBillUrl, 'Upload the bill photo again').nullish(),
});
export const editBody = expenseBody.extend({ reason });
export const cancelBody = z.object({ reason });

const date = z.string().regex(isoDate, 'Use YYYY-MM-DD').refine((v) => {
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
}, 'Use a valid date');
export const rangeQuery = z.object({ from: date, to: date, headId: id.optional() })
  .refine((q) => q.from <= q.to, { message: '"From" date must be on or before "To" date', path: ['from'] })
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 < MAX_DAYS, { message: 'Choose one year or less', path: ['to'] });

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------
/** Why an entry cannot be edited, or null when it can: only today's entry, and not a cancelled one. */
export function editBlock(e: { expense_date: string; is_cancelled: boolean }, today: string): string | null {
  if (e.is_cancelled) return 'This entry is cancelled';
  if (e.expense_date !== today) return "Only today's entries can be edited";
  return null;
}

/** Hour of the day (0 to 23) in the school's timezone. */
export function hourNow(now = new Date(), tz = process.env.APP_TZ || 'Asia/Kolkata'): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(now));
}
/** After 3 PM, once a day, and only when something was spent. */
export const popupDue = (hour: number, total: number, seen: boolean) => hour >= POPUP_HOUR && total > 0 && !seen;

export interface ExpenseRow {
  id: number; voucher_no: number; expense_date: string; head_id: number; head: string; bus_id: number | null; bus_no: string | null;
  detail: string; paid_to: string | null; amount: number; bill_url: string | null; is_cancelled: boolean;
  created_by_name: string | null; created_at: string; cancel_reason: string | null; edited: boolean;
}

/** Totals by head (highest first) and by day (newest first). Cancelled entries are left out. */
export function summarize(rows: Array<Pick<ExpenseRow, 'expense_date' | 'head_id' | 'head' | 'amount' | 'is_cancelled'>>) {
  const live = rows.filter((r) => !r.is_cancelled);
  const heads = new Map<number, { head_id: number; head: string; paise: number; count: number }>();
  const days = new Map<string, { date: string; paise: number; count: number }>();
  let total = 0;
  for (const r of live) {
    const p = toPaise(r.amount);
    total += p;
    const h = heads.get(r.head_id) ?? { head_id: r.head_id, head: r.head, paise: 0, count: 0 };
    h.paise += p; h.count += 1; heads.set(r.head_id, h);
    const d = days.get(r.expense_date) ?? { date: r.expense_date, paise: 0, count: 0 };
    d.paise += p; d.count += 1; days.set(r.expense_date, d);
  }
  return {
    total: toRupees(total),
    count: live.length,
    heads: [...heads.values()].sort((a, b) => b.paise - a.paise || a.head.localeCompare(b.head))
      .map((h) => ({ head_id: h.head_id, head: h.head, total: toRupees(h.paise), count: h.count, percent: total ? Math.round((1000 * h.paise) / total) / 10 : 0 })),
    days: [...days.values()].sort((a, b) => b.date.localeCompare(a.date)).map((d) => ({ date: d.date, total: toRupees(d.paise), count: d.count })),
  };
}

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------
export interface User { userId: string; schoolId: string; identifier: string }
export function userOf(req: AuthenticatedRequest): User {
  const u = req.user;
  if (!u) throw new AppError(401, 'UNAUTHORIZED', 'Please sign in');
  if (!u.schoolId) throw new AppError(403, 'FORBIDDEN', 'No school is linked to this account');
  return { userId: u.userId, schoolId: u.schoolId, identifier: u.identifier ?? '' };
}

const ROWS = `
  SELECT e.id, e.voucher_no, e.expense_date, e.head_id, h.name AS head, e.bus_id, b.bus_no, e.detail, e.paid_to,
         e.amount::float8 AS amount, e.bill_url, e.is_cancelled, e.created_by_name, e.created_at,
         (SELECT l.reason FROM expense_logs l WHERE l.expense_id = e.id AND l.action = 'CANCEL' ORDER BY l.id DESC LIMIT 1) AS cancel_reason,
         EXISTS (SELECT 1 FROM expense_logs l WHERE l.expense_id = e.id AND l.action = 'EDIT') AS edited
    FROM expenses e
    JOIN expense_heads h ON h.id = e.head_id
    LEFT JOIN buses b ON b.id = e.bus_id`;

/** Entries of a date range, newest first, cancelled ones included. */
export const rowsBetween = (db: Db, schoolId: string, from: string, to: string, headId?: number) =>
  many<ExpenseRow>(db, `${ROWS} WHERE e.school_id = $1 AND e.expense_date BETWEEN $2 AND $3 AND ($4::bigint IS NULL OR e.head_id = $4::bigint)
    ORDER BY e.expense_date DESC, e.voucher_no DESC`, [schoolId, from, to, headId ?? null]);
export const rowById = async (db: Db, schoolId: string, expenseId: number) =>
  (await many<ExpenseRow>(db, `${ROWS} WHERE e.school_id = $1 AND e.id = $2`, [schoolId, expenseId]))[0] ?? null;
