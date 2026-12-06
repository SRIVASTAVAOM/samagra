/**
 * Fee module API client and formatting helpers.
 * All endpoints live under /api/v1/fees on the backend.
 */
import { API_BASE_URL, ApiError, clearSession } from './api';

function token(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('school_erp_token');
}

export async function feeApi<T = any>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown, opts: { auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const t = token();
  if (opts.auth !== false && t) headers.Authorization = `Bearer ${t}`;
  const res = await fetch(`${API_BASE_URL}/fees${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && opts.auth !== false && typeof window !== 'undefined') {
      clearSession();
      if (!window.location.pathname.includes('/login')) window.location.href = `${window.location.origin}/login`;
    }
    throw new ApiError(json.error || `Request failed (${res.status})`, res.status, json.details);
  }
  return (json.data !== undefined ? json.data : json) as T;
}

/** Downloads a report as CSV using the signed-in session. */
export async function downloadCsv(path: string, filename: string) {
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`${API_BASE_URL}/fees${path}${sep}format=csv`, { headers: { Authorization: `Bearer ${token() ?? ''}` } });
  if (!res.ok) throw new ApiError(`Download failed (${res.status})`, res.status);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `${filename}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------
const inrFmt0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const inrFmt2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ₹1,23,456 (or with paise when present / requested) */
export function inr(v: number | string | null | undefined, decimals?: 0 | 2): string {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return '₹0';
  const d = decimals ?? (Math.round(n * 100) % 100 === 0 ? 0 : 2);
  return `${n < 0 ? '−' : ''}₹${(d === 0 ? inrFmt0 : inrFmt2).format(Math.abs(n))}`;
}

export const paise = (v: number | string | null | undefined) => Math.round(Number(v || 0) * 100);
export const fromPaise = (p: number) => Math.round(p) / 100;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-04-10' -> '10 Apr 2026' */
export function fmtDate(d: string | null | undefined): string {
  if (!d) return '';
  const s = String(d).slice(0, 10);
  const [y, m, day] = s.split('-').map(Number);
  if (!y || !m || !day) return s;
  return `${String(day).padStart(2, '0')} ${MONTHS[m - 1]} ${y}`;
}

export function todayISO(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function monthStartISO(): string {
  return `${todayISO().slice(0, 8)}01`;
}

/** 'STAFF WARD' -> 'Staff Ward' */
export function title(s: string | null | undefined): string {
  if (!s) return '';
  return String(s).toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
}

export const PAYMENT_MODES: [string, string][] = [
  ['CASH', 'Cash'], ['UPI', 'UPI'], ['CHEQUE', 'Cheque'], ['DD', 'Demand draft'], ['CARD', 'Card'], ['NEFT', 'Bank transfer'],
];
export const modeLabel = (m: string) => (PAYMENT_MODES.find(([k]) => k === m)?.[1] ?? (m === 'ONLINE' ? 'Online' : title(m)));

// ---------------------------------------------------------------------------
// Amount in words (Indian numbering) for receipts
// ---------------------------------------------------------------------------
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function twoDigits(n: number) { return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`; }
function threeDigits(n: number) { const h = Math.floor(n / 100), r = n % 100; return [h ? `${ONES[h]} Hundred` : '', r ? twoDigits(r) : ''].filter(Boolean).join(' '); }
/** Indian numbering: 1,23,45,678 -> One Crore Twenty Three Lakh ... */
export function rupeesInWords(amount: number): string {
  const rupees = Math.floor(amount), paise = Math.round((amount - rupees) * 100);
  if (rupees === 0 && paise === 0) return 'Zero Rupees Only';
  const parts: string[] = [];
  const crore = Math.floor(rupees / 10_000_000), lakh = Math.floor((rupees / 100_000) % 100), thousand = Math.floor((rupees / 1000) % 100), rest = rupees % 1000;
  if (crore) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rest) parts.push(threeDigits(rest));
  let s = parts.length ? `${parts.join(' ')} Rupees` : '';
  if (paise) s += `${s ? ' and ' : ''}${twoDigits(paise)} Paise`;
  return `${s} Only`;
}
