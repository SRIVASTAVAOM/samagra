/**
 * Extra staff details (migration 056): checking, saving and hiding them.
 * Used by the staff form (create / update) and by the staff bulk upload.
 */
import { accessOf } from '../admin_users/access.guard';

type Queryable = { query: (text: string, values?: any[]) => Promise<any> };
type Cleaner = (text: string) => string | number;

/** A problem with one value; the message is shown to the user. */
export class DetailError extends Error {
  statusCode = 400;
}

const asText = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

/** Excel turns long numbers into 3.8185E+11 and drops digits: they cannot be recovered. */
export function rejectExcelNumber(label: string, text: string): void {
  if (/^\d+(\.\d+)?e\+?\d+$/i.test(text)) {
    throw new DetailError(`${label} "${text}" was changed by Excel and has lost digits. Format the column as Text and enter it again`);
  }
}

const maxText = (label: string, max: number): Cleaner => (v) => {
  if (v.length > max) throw new DetailError(`${label} can have at most ${max} characters`);
  return v;
};

const oneOf = (label: string, map: Record<string, string>): Cleaner => (v) => {
  const found = map[v.toUpperCase().replace(/[^A-Z]/g, '')];
  if (!found) throw new DetailError(`${label} "${v}" is not valid. Use one of: ${[...new Set(Object.values(map))].join(', ')}`);
  return found;
};

const digits = (label: string, pattern: RegExp, rule: string): Cleaner => (v) => {
  rejectExcelNumber(label, v);
  const d = v.replace(/[\s-]/g, '');
  if (!pattern.test(d)) throw new DetailError(`${label} must be ${rule}`);
  return d;
};

const CLEANERS = {
  father_husband_name: maxText('Father / husband name', 150),
  marital_status: oneOf('Marital status', {
    SINGLE: 'SINGLE', UNMARRIED: 'SINGLE', MARRIED: 'MARRIED', DIVORCED: 'DIVORCED', WIDOWED: 'WIDOWED', WIDOW: 'WIDOWED', WIDOWER: 'WIDOWED',
  }),
  category: oneOf('Category', { GEN: 'GEN', GENERAL: 'GEN', OBC: 'OBC', SC: 'SC', ST: 'ST', EWS: 'EWS', OTHER: 'OTHER' }),
  address: maxText('Address', 500),
  staff_type: oneOf('Staff type', { TEACHING: 'TEACHING', NONTEACHING: 'NON_TEACHING' }),
  experience_years: (v: string) => {
    if (!/^\d{1,2}(\.\d)?$/.test(v) || Number(v) > 60) throw new DetailError('Experience must be a number of years from 0 to 60');
    return Number(v);
  },
  aadhaar_no: digits('Aadhaar number', /^\d{12}$/, '12 digits'),
  pan_no: (v: string) => {
    const p = v.toUpperCase().replace(/\s/g, '');
    if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(p)) throw new DetailError('PAN must be 10 characters, like ABCDE1234F');
    return p;
  },
  uan_no: digits('UAN number', /^\d{12}$/, '12 digits'),
  esi_no: digits('ESI number', /^(\d{10}|\d{17})$/, '10 or 17 digits'),
} satisfies Record<string, Cleaner>;

export type StaffDetailKey = keyof typeof CLEANERS;
export type StaffDetails = Partial<Record<StaffDetailKey, string | number | null>>;
const KEYS = Object.keys(CLEANERS) as StaffDetailKey[];

/** Columns for a SELECT on staff_profiles. */
export const staffDetailsSql = (alias: string) =>
  KEYS.map((k) => (k === 'experience_years' ? `${alias}.${k}::float8 AS ${k}` : `${alias}.${k}`)).join(', ');

/** Checks the sent fields only. A blank value becomes null (clears the field). */
export function readStaffDetails(data: Record<string, unknown>, onError?: (message: string) => void): StaffDetails {
  const out: StaffDetails = {};
  for (const k of KEYS) {
    if (data[k] === undefined) continue;
    const text = asText(data[k]);
    try {
      out[k] = text ? CLEANERS[k](text) : null;
    } catch (e) {
      if (!onError || !(e instanceof DetailError)) throw e;
      onError(e.message);
    }
  }
  return out;
}

export async function saveStaffDetails(db: Queryable, staffId: string, details: StaffDetails): Promise<void> {
  const keys = KEYS.filter((k) => details[k] !== undefined);
  if (!keys.length) return;
  await db.query(
    `UPDATE staff_profiles SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`,
    [staffId, ...keys.map((k) => details[k])]
  );
}

const PRIVATE_KEYS: StaffDetailKey[] = ['aadhaar_no', 'pan_no', 'uan_no', 'esi_no', 'address'];

/** Other screens also read the staff list: a limited admin without the Staff menu does not get private details. */
export async function hidePrivateStaffDetails(userId: string, rows: any[]): Promise<any[]> {
  const access = await accessOf(userId);
  if (!access.limited || access.keys.has('/staff')) return rows;
  return rows.map((r) => {
    const copy = { ...r };
    for (const k of PRIVATE_KEYS) delete copy[k];
    return copy;
  });
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Day-month-year (15-08-1990, 15/8/1990, 15-Aug-90), year-month-day or an Excel day number, as YYYY-MM-DD. */
export function readStaffDate(label: string, value: unknown): string | null {
  const text = asText(value).replace(/^(\d{4}-\d{2}-\d{2})T.*$/, '$1');
  if (!text || text === '-') return null;
  let y = 0;
  let m = 0;
  let d = 0;
  let r: RegExpMatchArray | null;
  if (/^\d{5}$/.test(text)) {
    const x = new Date(Date.UTC(1899, 11, 30) + Number(text) * 86400000);
    [y, m, d] = [x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate()];
  } else if ((r = text.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})$/))) {
    [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
    if (m > 12 && d <= 12) [d, m] = [m, d];
  } else if ((r = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) {
    [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
  } else if ((r = text.match(/^(\d{1,2})[-/ ]([A-Za-z]{3})[A-Za-z]*[-/ ](\d{2}|\d{4})$/))) {
    d = Number(r[1]);
    m = MONTHS.indexOf(r[2].toLowerCase()) + 1;
    y = Number(r[3]);
    if (r[3].length === 2) y += y > new Date().getFullYear() % 100 ? 1900 : 2000;
  }
  const check = new Date(Date.UTC(y, m - 1, d));
  if (y < 1900 || y > 2100 || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    throw new DetailError(`${label} "${text}" is not a valid date. Write it as day-month-year, like 15-08-1990`);
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
