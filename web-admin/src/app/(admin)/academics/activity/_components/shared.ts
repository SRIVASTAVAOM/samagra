import { API_BASE_URL, ApiError, authFetch } from '@/lib/api';

export { btnPrimary, btnSecondary, card, errText, inputCls, Notice } from '../../timetable-generation/_components/shared';
export type { Msg } from '../../timetable-generation/_components/shared';

export type ClassItem = { id: string; name: string };
export type Context = { role: 'ADMIN' | 'TEACHER'; types: string[]; max_photos: number; classes: ClassItem[] };
export type Activity = {
  id: number; name: string; type: string; start_date: string; end_date: string; details: string | null; whole_school: boolean;
  student_view: boolean; teacher_view: boolean; teacher_upload: boolean;
  classes: ClassItem[]; photo_count: number; website_count: number; cover_url: string | null;
};
export type Photo = { id: number; url: string; caption: string | null; on_website: boolean; uploaded_by_name: string | null; created_at: string; can_delete: boolean };
export type Album = Activity & { can_upload: boolean; photos: Photo[] };

export const typeLabel = (t: string) => t.charAt(0) + t.slice(1).toLowerCase();
const TYPE_STYLE: Record<string, string> = {
  HOLIDAY: 'bg-rose-100 text-rose-800', ASSEMBLY: 'bg-sky-100 text-sky-800', SPORTS: 'bg-emerald-100 text-emerald-800',
  CELEBRATION: 'bg-amber-100 text-amber-900', COMPETITION: 'bg-violet-100 text-violet-800',
};
export const typeStyle = (t: string) => TYPE_STYLE[t] ?? 'bg-slate-100 text-slate-700';

const utc = (d: string) => new Date(`${d}T00:00:00Z`);
export const fmtDate = (d: string) => utc(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const fmtRange = (a: Pick<Activity, 'start_date' | 'end_date'>) => (a.start_date === a.end_date ? fmtDate(a.start_date) : `${fmtDate(a.start_date)} to ${fmtDate(a.end_date)}`);
export const fmtMonth = (month: string) => utc(`${month}-01`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const audience = (a: Pick<Activity, 'whole_school' | 'classes'>) => (a.whole_school ? 'Whole school' : a.classes.map((c) => c.name).join(', ') || 'No class');

export const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
export const addDays = (d: string, n: number) => new Date(utc(d).getTime() + n * 86_400_000).toISOString().slice(0, 10);
export const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
export const monthEnd = (month: string) => addDays(`${addMonths(month, 1)}-01`, -1);
/** Dates of the month, with empty places before the 1st so that the week starts on Monday. */
export function monthCells(month: string): Array<string | null> {
  const first = `${month}-01`, blanks = (utc(first).getUTCDay() + 6) % 7, count = Number(monthEnd(month).slice(8));
  return [...Array<null>(blanks).fill(null), ...Array.from({ length: count }, (_, i) => addDays(first, i))];
}

const MAX_SIDE = 1600;
/** Makes the photo small enough for the internet; a phone photo of 5 MB becomes about 300 KB. */
async function shrink(file: File): Promise<File> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a JPG, PNG or WebP photo');
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('This photo could not be opened'); }
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot prepare the photo');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82));
  if (!blob) throw new Error('This browser cannot prepare the photo');
  return new File([blob], 'photo.jpg', { type: 'image/jpeg' });
}

export async function uploadPhoto(activityId: number, file: File): Promise<Photo> {
  const form = new FormData();
  form.append('photo', await shrink(file));
  const res = await authFetch(`${API_BASE_URL}/activities/${activityId}/photos`, { method: 'POST', body: form });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(json.error || 'Could not upload the photo', res.status);
  return json.data as Photo;
}

// ---------------------------------------------------------------------------
// Calendar file (CSV, opens in Excel)
// ---------------------------------------------------------------------------
export const CSV_COLUMNS = ['name', 'type', 'start_date', 'end_date', 'classes', 'details'] as const;

/** Reads CSV text, including quoted cells that hold commas, quotes or new lines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const src = text.replace(/^\ufeff/, '');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** Excel saves dates as 26-01-2027 or 26/01/2027 (day first in India); the server needs 2027-01-26. */
export function toIsoDate(v: string): string {
  const t = v.trim(), m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : t;
}

export function readCalendarFile(text: string): Array<Record<string, string>> {
  const [head, ...body] = parseCsv(text);
  const cols = (head ?? []).map((c) => c.trim().toLowerCase().replace(/\s+/g, '_'));
  const missing = ['name', 'type', 'start_date'].filter((c) => !cols.includes(c));
  if (missing.length) throw new Error(`Columns missing in the file: ${missing.join(', ')}. Download the sample file and fill it.`);
  while (body.length && body[body.length - 1].every((c) => !c.trim())) body.pop();
  return body.map((r) => Object.fromEntries(CSV_COLUMNS.map((c) => {
    const v = (r[cols.indexOf(c)] ?? '').trim();
    return [c, c.endsWith('_date') ? toIsoDate(v) : v];
  })));
}

export function downloadSample(classes: ClassItem[]) {
  const y = todayStr().slice(0, 4), two = classes.slice(0, 2).map((c) => c.name).join(', ');
  const lines = [CSV_COLUMNS.join(','), `Republic Day,Celebration,${y}-01-26,,Whole school,Flag hoisting at 8 AM`, `Science Exhibition,Competition,${y}-02-05,${y}-02-06,"${two.replace(/"/g, '""')}",`, `Holi,Holiday,${y}-03-04,,Whole school,`];
  const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'activity-calendar-sample.csv';
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
