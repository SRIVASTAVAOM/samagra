/**
 * Document Template Engine API client (/api/v1/documents).
 * A Super Admin works on a chosen school: pass schoolId and it is sent as ?schoolId=.
 */
import { API_BASE_URL, ApiError, clearSession } from './api';

function token(): string | null {
  if (typeof window === 'undefined') return null;
  try { return localStorage.getItem('school_erp_token'); } catch { return null; }
}

function url(path: string, schoolId?: string | null) {
  if (!schoolId) return `${API_BASE_URL}/documents${path}`;
  return `${API_BASE_URL}/documents${path}${path.includes('?') ? '&' : '?'}schoolId=${encodeURIComponent(schoolId)}`;
}

async function failure(res: Response): Promise<never> {
  const json = await res.json().catch(() => ({}));
  if (res.status === 401 && typeof window !== 'undefined') {
    clearSession();
    if (!window.location.pathname.includes('/login')) window.location.href = `${window.location.origin}/login`;
  }
  throw new ApiError(json.error || `Request failed (${res.status})`, res.status, json.details);
}

export async function docApi<T = unknown>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown, schoolId?: string | null): Promise<T> {
  const res = await fetch(url(path, schoolId), {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token() ?? ''}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) return failure(res);
  const json = await res.json().catch(() => ({}));
  return (json.data !== undefined ? json.data : json) as T;
}

/** Fetches a PDF or file as a Blob (POST with a JSON body, or GET). */
export async function docBlob(method: 'GET' | 'POST', path: string, body?: unknown, schoolId?: string | null): Promise<Blob> {
  const res = await fetch(url(path, schoolId), {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${token() ?? ''}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) return failure(res);
  return res.blob();
}

export async function docUpload<T = unknown>(path: string, form: FormData, schoolId?: string | null): Promise<T> {
  const res = await fetch(url(path, schoolId), { method: 'POST', headers: { Authorization: `Bearer ${token() ?? ''}` }, body: form });
  if (!res.ok) return failure(res);
  const json = await res.json().catch(() => ({}));
  return (json.data !== undefined ? json.data : json) as T;
}

// ---------------------------------------------------------------------------
// Layout types (mirror of the backend schema; mm on A4 portrait 210 x 297)
// ---------------------------------------------------------------------------
export type FontFamily = 'TIMES' | 'HELVETICA' | 'COURIER';
export type Align = 'LEFT' | 'CENTER' | 'RIGHT';
export interface Item {
  id: string; type: 'TEXT' | 'IMAGE' | 'LINE'; x: number; y: number; w: number; h: number;
  text?: string; assetId?: number | null; fontSize?: number; bold?: boolean; italic?: boolean; underline?: boolean; align?: Align; color?: string;
}
export interface FlowField { key: string; label: string; visible: boolean }
export interface Layout {
  page: { margins: { top: number; right: number; bottom: number; left: number } };
  background: { assetId: number | null };
  font: { family: FontFamily; size: number; color: string };
  flow: { top: number; labelWidth: number; lineGap: number; fontSize: number; numbered: boolean; labelBold: boolean; valueBold: boolean; underlineValues: boolean; fields: FlowField[] };
  items: Item[];
  customFields: { key: string; label: string }[];
}
export interface DocField { key: string; label: string; group: string; source: 'auto' | 'manual'; sample: string }
export interface Asset { id: number; kind: string; file_name: string; mime_type: string; size_bytes: number; created_at: string }
