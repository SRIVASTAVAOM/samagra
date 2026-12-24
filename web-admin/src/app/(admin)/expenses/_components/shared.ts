import { API_BASE_URL, ApiError, authFetch } from '@/lib/api';

export { btnPrimary, btnSecondary, card, errText, fmtDateTime, inputCls, Notice, td, th } from '../../academics/timetable-generation/_components/shared';
export type { Msg } from '../../academics/timetable-generation/_components/shared';

export type Head = { id: number; name: string; for_bus: boolean; is_active: boolean };
export type Context = { today: string; school: { name: string; address: string | null; phone: string | null } | null; heads: Head[]; buses: Array<{ id: number; bus_no: string }> };
export type Expense = {
  id: number; voucher_no: number; expense_date: string; head_id: number; head: string; bus_id: number | null; bus_no: string | null;
  detail: string; paid_to: string | null; amount: number; bill_url: string | null; is_cancelled: boolean;
  created_by_name: string | null; created_at: string; cancel_reason: string | null; edited: boolean;
};
export type Ledger = {
  from: string; to: string; today: string; total: number; count: number; rows: Expense[];
  heads: Array<{ head_id: number; head: string; total: number; count: number; percent: number }>;
  days: Array<{ date: string; total: number; count: number }>;
};

export const inr = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
export const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' });
export const voucherNo = (n: number) => String(n).padStart(4, '0');
export const linkBtn = 'text-sm font-semibold text-[#0060e0] hover:underline cursor-pointer';

export async function uploadBill(file: File): Promise<string> {
  const form = new FormData();
  form.append('photo', file);
  const res = await authFetch(`${API_BASE_URL}/expenses/bill`, { method: 'POST', body: form });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(json.error || 'Could not upload the photo', res.status);
  return json.data.url as string;
}

/** Text that starts with = + - @ is kept as text when the file is opened in Excel. */
const cell = (v: string | number) => {
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return `"${s.replace(/"/g, '""')}"`;
};
export function saveCsv(name: string, lines: Array<Array<string | number>>) {
  const url = URL.createObjectURL(new Blob(['\ufeff' + lines.map((l) => l.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a');
  a.href = url; a.download = `${name}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
