/**
 * Typed API client for Book & Stationery and School Uniform Store.
 * All endpoints live under /api/v1/store.
 * Uses authFetch (cookie/Bearer auth), Idempotency-Key helper, and
 * authenticated Blob fetch/download for PDF receipts & Excel/PDF reports.
 */
import { API_BASE_URL, ApiError, authFetch, clearSession } from '@/lib/api';

export type StoreDomain = 'BOOK' | 'UNIFORM';
export type StorePaymentMode = 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER';
export type BookCategory = 'TEXTBOOK' | 'WORKBOOK' | 'NOTEBOOK' | 'STATIONERY' | 'OTHER';
export type UniformSeason = 'SUMMER' | 'WINTER' | 'ALL_SEASON';
export type UniformGender = 'BOYS' | 'GIRLS' | 'UNISEX';

export const STORE_PAYMENT_MODES: [StorePaymentMode, string][] = [
  ['CASH', 'Cash'],
  ['UPI', 'UPI'],
  ['CARD', 'Card'],
  ['BANK_TRANSFER', 'Bank Transfer'],
  ['CHEQUE', 'Cheque'],
  ['OTHER', 'Other'],
];

export const BOOK_CATEGORIES: [BookCategory, string][] = [
  ['TEXTBOOK', 'Textbook'],
  ['WORKBOOK', 'Workbook'],
  ['NOTEBOOK', 'Notebook'],
  ['STATIONERY', 'Stationery'],
  ['OTHER', 'Other'],
];

export const UNIFORM_SEASONS: [UniformSeason, string][] = [
  ['SUMMER', 'Summer'],
  ['WINTER', 'Winter'],
  ['ALL_SEASON', 'All Season'],
];

export const UNIFORM_GENDERS: [UniformGender, string][] = [
  ['UNISEX', 'Unisex'],
  ['BOYS', 'Boys'],
  ['GIRLS', 'Girls'],
];

export const storeModeLabel = (m: string) =>
  STORE_PAYMENT_MODES.find(([k]) => k === m)?.[1] ?? m;

export function newIdempotencyKey(prefix = 'store'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function errMsg(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export interface StorePaymentInput {
  paymentDate?: string;
  paymentMode: StorePaymentMode;
  amount: number;
  referenceNo?: string | null;
  bankName?: string | null;
  remarks?: string | null;
}

export interface StoreReportSummary {
  total_bills: number;
  mandatory_total: string | number;
  optional_total: string | number;
  gross_total: string | number;
  discount_total: string | number;
  net_payable: string | number;
  paid_total: string | number;
  balance_due: string | number;
}

export interface StoreReportDomainRow {
  domain: StoreDomain;
  total_bills: number;
  gross_total: string | number;
  discount_total: string | number;
  net_payable: string | number;
  paid_total: string | number;
  balance_due: string | number;
}

export interface StoreReportPaymentModeRow {
  payment_mode: StorePaymentMode;
  txn_count: number;
  total_amount: string | number;
}

export interface StoreReportClassRow {
  class_name: string;
  total_bills: number;
  net_payable: string | number;
  paid_total: string | number;
  balance_due: string | number;
}

export interface StoreReportTopItemRow {
  domain: StoreDomain;
  item_name: string;
  category: string;
  size_label: string;
  qty_sold: number;
  total_amount: string | number;
}

export interface StoreReportTransactionRow {
  receipt_code: string;
  domain: StoreDomain;
  sale_date: string;
  admission_number: string | null;
  student_name: string;
  class_name: string;
  section_name: string;
  gross_total: string | number;
  discount_amount: string | number;
  net_payable: string | number;
  paid_total: string | number;
  balance_due: string | number;
  payment_modes: string;
  status: 'ACTIVE' | 'CANCELLED';
}

export interface StoreReportData {
  domains: StoreDomain[];
  summary: Partial<StoreReportSummary>;
  byDomain: StoreReportDomainRow[];
  byPaymentMode: StoreReportPaymentModeRow[];
  byClass: StoreReportClassRow[];
  topItems: StoreReportTopItemRow[];
  transactions: StoreReportTransactionRow[];
}

export async function storeApi<T = unknown>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  opts: { idempotencyKey?: string } = {}
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;

  const res = await authFetch(`${API_BASE_URL}/store${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && typeof window !== 'undefined') {
      clearSession();
      if (!window.location.pathname.includes('/login')) {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.href = `${window.location.origin}/login`;
      }
    }
    throw new ApiError(json.error || `Request failed (${res.status})`, res.status, json.details);
  }
  return (json.data !== undefined ? json.data : json) as T;
}

/** Fetches a protected binary endpoint (PDF/XLSX) as an authenticated Blob. */
export async function fetchStoreBlob(path: string): Promise<Blob> {
  const res = await authFetch(`${API_BASE_URL}/store${path}`);
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new ApiError(errJson.error || `Download failed (${res.status})`, res.status);
  }
  return res.blob();
}

/** Triggers a browser download for a protected report/receipt file. */
export async function downloadStoreFile(path: string, filename: string): Promise<void> {
  const blob = await fetchStoreBlob(path);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildQuery(params: Record<string, string | number | boolean | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      q.set(k, String(v));
    }
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

export interface BookItemRecord {
  id: number;
  book_set_id: number;
  category: BookCategory;
  item_name: string;
  publisher_or_brand: string | null;
  isbn_or_sku: string | null;
  unit_price: string | number;
  default_qty: number;
  is_optional: boolean;
  is_active: boolean;
  track_stock: boolean;
  stock_qty: number | null;
  low_stock_threshold: number | null;
  sort_order: number;
}

export interface BookSetRecord {
  id: number;
  school_id: string;
  session_id: string;
  class_id: string;
  class_name: string;
  session_label: string;
  name: string;
  description: string | null;
  is_active: boolean;
  items: BookItemRecord[];
  totals: {
    mandatoryTotal: number;
    optionalTotal: number;
    grandTotal: number;
    itemCount: number;
    mandatoryCount: number;
    optionalCount: number;
  };
}

export interface UniformVariantRecord {
  id: number;
  uniform_item_id: number;
  size_label: string;
  is_free_size: boolean;
  sku: string | null;
  unit_price: string | number;
  is_active: boolean;
  track_stock: boolean;
  stock_qty: number | null;
  low_stock_threshold: number | null;
  sort_order: number;
}

export interface UniformItemRecord {
  id: number;
  school_id: string;
  session_id: string;
  class_id: string | null;
  class_name: string | null;
  session_label: string;
  season: UniformSeason;
  item_name: string;
  gender: UniformGender;
  description: string | null;
  is_active: boolean;
  sort_order: number;
  variants: UniformVariantRecord[];
}

export interface StoreSaleSummary {
  id: number;
  receipt_code: string;
  sale_date: string;
  domain: StoreDomain;
  session_id: string;
  session_label: string;
  student_id: string;
  admission_number: string;
  student_name: string;
  class_name: string | null;
  section_name: string | null;
  subtotal_mandatory: string | number;
  subtotal_optional: string | number;
  gross_total: string | number;
  discount_amount: string | number;
  net_payable: string | number;
  paid_total: string | number;
  balance_due: string | number;
  status: 'ACTIVE' | 'CANCELLED';
  item_count: number;
  payment_modes: string | null;
}

export interface StoreSaleDetail extends StoreSaleSummary {
  school_name: string;
  school_address: string | null;
  school_phone: string | null;
  school_email: string | null;
  father_name: string | null;
  discount_reason: string | null;
  remarks: string | null;
  sold_by_name: string | null;
  cancel_reason: string | null;
  cancelled_at: string | null;
  items: Array<{
    id: number;
    item_name_snapshot: string;
    category_snapshot: string;
    size_label_snapshot: string | null;
    is_optional_snapshot: boolean;
    unit_price_snapshot: string | number;
    qty: number;
    line_total: string | number;
  }>;
  payments: Array<{
    id: number;
    payment_receipt_code: string;
    payment_date: string;
    payment_mode: StorePaymentMode;
    amount: string | number;
    reference_no: string | null;
    bank_name: string | null;
    status: 'ACTIVE' | 'CANCELLED';
    remarks: string | null;
    collected_by_name: string | null;
  }>;
}
