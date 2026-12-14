/**
 * Class & Section master lookup used by admission, Excel import and bulk upload.
 *
 * Matches UUID and exact trimmed case-insensitive names first, then falls back
 * to unambiguous normalization of active classes and sections (section prefixes,
 * trailing section suffixes on class names, and common class naming variants).
 * Inactive classes and sections take no new students. Nothing is created here.
 */
import { Pool, PoolClient } from 'pg';

type Db = Pool | PoolClient;

export interface MasterSection { id: string; name: string; is_active: boolean }
export interface MasterClass { id: string; name: string; is_active: boolean; sections: MasterSection[] }

/** Lower case, trimmed, inner spaces collapsed. */
export const normName = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
/** Trimmed with single inner spaces (how names are stored). */
export const cleanName = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SECTION_PREFIX_RE = /^(?:section|sec)\.?\s*[-:_]?\s*/i;
const NUMERIC_CLASS_RE = /^(?:(?:class|cls|std|standard|grade|grd)\.?\s*[-_]?\s*)?0*(\d{1,2})(?:\s*(?:st|nd|rd|th))?$/i;

const normSectionKey = (v: string) => normName(cleanName(v).replace(SECTION_PREFIX_RE, ''));
const compactClassKey = (v: string) => cleanName(v).toLowerCase().replace(/[.\-_\s]+/g, '');
const numericClassKey = (v: string): string | null => {
  const m = cleanName(v).match(NUMERIC_CLASS_RE);
  return m ? `num:${Number(m[1])}` : null;
};

export async function loadMaster(db: Db, schoolId: string): Promise<MasterClass[]> {
  const { rows } = await db.query(
    `SELECT c.id, c.name, c.is_active,
            COALESCE((SELECT json_agg(json_build_object('id', s.id, 'name', s.name, 'is_active', s.is_active) ORDER BY s.name)
                        FROM sections s WHERE s.class_id = c.id), '[]') AS sections
       FROM classes c WHERE c.school_id = $1
      ORDER BY c.sort_order NULLS LAST, c.name`,
    [schoolId]
  );
  return rows as MasterClass[];
}

export type Match =
  | { ok: true; cls: MasterClass; sec: MasterSection | null }
  | { ok: false; error: string };

const activeNames = (list: { name: string; is_active: boolean }[]) => list.filter((x) => x.is_active).map((x) => x.name).join(', ') || 'none';

type SecMatch = { ok: true; sec: MasterSection | null } | { ok: false; error: string };

function resolveSection(cls: MasterClass, rawSection: unknown): SecMatch {
  const s = cleanName(rawSection);
  if (!s) return { ok: true, sec: null };

  // Priority 1: UUID or exact trimmed case-insensitive match
  const exact = UUID_RE.test(s)
    ? cls.sections.find((x) => x.id === s)
    : cls.sections.find((x) => normName(x.name) === normName(s));
  if (exact) {
    if (!exact.is_active) return { ok: false, error: `Section '${exact.name}' of ${cls.name} is inactive in the Class & Section master` };
    return { ok: true, sec: exact };
  }
  if (UUID_RE.test(s)) {
    return { ok: false, error: `Section '${s}' is not in ${cls.name} (sections: ${activeNames(cls.sections)})` };
  }

  // Priority 2: strip leading section prefixes on both input and master sections (active only)
  const key = normSectionKey(s);
  if (key) {
    const activeMatches = cls.sections.filter((x) => x.is_active && normSectionKey(x.name) === key);
    if (activeMatches.length === 1) return { ok: true, sec: activeMatches[0] };
    if (activeMatches.length > 1) {
      return { ok: false, error: `Section '${s}' in ${cls.name} is ambiguous (matches: ${activeMatches.map((x) => x.name).join(', ')})` };
    }
    const inactiveMatches = cls.sections.filter((x) => !x.is_active && normSectionKey(x.name) === key);
    if (inactiveMatches.length === 1) {
      return { ok: false, error: `Section '${inactiveMatches[0].name}' of ${cls.name} is inactive in the Class & Section master` };
    }
  }

  return { ok: false, error: `Section '${s}' is not in ${cls.name} (sections: ${activeNames(cls.sections)})` };
}

type ClassFind = { ok: true; cls: MasterClass } | { ok: false; ambiguous?: boolean };

function findUniqueActiveClass(activeClasses: MasterClass[], rawToken: string): ClassFind {
  const cleaned = cleanName(rawToken);
  if (!cleaned) return { ok: false };

  const norm = normName(cleaned);
  const exact = activeClasses.filter((x) => normName(x.name) === norm);
  if (exact.length === 1) return { ok: true, cls: exact[0] };
  if (exact.length > 1) return { ok: false, ambiguous: true };

  // Collapse dots/hyphens/underscores/spaces (e.g. "L.K.G" -> "lkg", "Class-1" -> "class1")
  const ck = compactClassKey(cleaned);
  if (ck) {
    const compactMatches = activeClasses.filter((x) => compactClassKey(x.name) === ck);
    if (compactMatches.length === 1) return { ok: true, cls: compactMatches[0] };
    if (compactMatches.length > 1) return { ok: false, ambiguous: true };
  }

  // Numeric class naming variants (e.g. "Class-1", "Std 1", "Grade 1", "1", "01", "1st" -> "Class 1")
  const nk = numericClassKey(cleaned);
  if (nk) {
    const numMatches = activeClasses.filter((x) => numericClassKey(x.name) === nk);
    if (numMatches.length === 1) return { ok: true, cls: numMatches[0] };
    if (numMatches.length > 1) return { ok: false, ambiguous: true };
  }

  return { ok: false };
}

function splitTrailingSection(cleanedClass: string): Array<{ prefix: string; suffix: string }> {
  const candidates: Array<{ prefix: string; suffix: string }> = [];
  const seen = new Set<string>();
  const add = (prefix: string, suffix: string) => {
    const p = cleanName(prefix);
    const s = cleanName(suffix);
    if (!p || !s) return;
    const k = `${p}\0${s}`;
    if (!seen.has(k)) {
      seen.add(k);
      candidates.push({ prefix: p, suffix: s });
    }
  };

  // Delimiter + optional section prefix + token (e.g. "NC-PG-A", "NC-PG - Section A", "NC-PG-Sec-A")
  const mDelimSec = cleanedClass.match(/^(.+?)\s*[-:_/]\s*((?:(?:section|sec)\.?\s*[-:_]?\s*)?[^-:_/\s]+)$/i);
  if (mDelimSec) add(mDelimSec[1], mDelimSec[2]);

  // Whitespace + section prefix + token (e.g. "NC-PG Section A", "Class 1 Sec-A")
  const mSpaceSec = cleanedClass.match(/^(.+?)\s+((?:section|sec)\.?\s*[-:_]?\s*\S+)$/i);
  if (mSpaceSec) add(mSpaceSec[1], mSpaceSec[2]);

  // Whitespace + single token (e.g. "NC-PG A", "Class 1 A")
  const mSpace = cleanedClass.match(/^(.+?)\s+(\S+)$/);
  if (mSpace) add(mSpace[1], mSpace[2]);

  return candidates;
}

/** Class by name (or id), section by name (or id). Section may be blank. */
export function matchClassSection(master: MasterClass[], rawClass: unknown, rawSection: unknown): Match {
  const c = cleanName(rawClass);
  if (!c) return { ok: false, error: 'Class is blank' };

  // Priority 1: UUID or exact trimmed case-insensitive match
  const exactCls = UUID_RE.test(c) ? master.find((x) => x.id === c) : master.find((x) => normName(x.name) === normName(c));
  if (exactCls) {
    if (!exactCls.is_active) return { ok: false, error: `Class '${exactCls.name}' is inactive in the Class & Section master` };
    const secRes = resolveSection(exactCls, rawSection);
    return secRes.ok ? { ok: true, cls: exactCls, sec: secRes.sec } : secRes;
  }
  if (UUID_RE.test(c)) {
    return { ok: false, error: `Class '${c}' is not in the Class & Section master (classes: ${activeNames(master)})` };
  }

  const activeClasses = master.filter((x) => x.is_active);

  // Priority 2 (whole-class naming variants): check unambiguous active class match before splitting
  const variantMatch = findUniqueActiveClass(activeClasses, c);
  if (variantMatch.ok) {
    const secRes = resolveSection(variantMatch.cls, rawSection);
    return secRes.ok ? { ok: true, cls: variantMatch.cls, sec: secRes.sec } : secRes;
  }

  // Priority 2 / trailing section suffix: e.g. "NC-PG-A" or "NC-PG A"
  const explicitRawSec = cleanName(rawSection);
  const splitMatches: Array<{ cls: MasterClass; sec: MasterSection }> = [];
  const seenSplit = new Set<string>();
  let splitConflict: string | null = null;

  for (const { prefix, suffix } of splitTrailingSection(c)) {
    const clsRes = findUniqueActiveClass(activeClasses, prefix);
    if (!clsRes.ok) continue;

    const suffixSec = resolveSection(clsRes.cls, suffix);
    if (!suffixSec.ok || !suffixSec.sec) continue;

    if (!explicitRawSec) {
      const key = `${clsRes.cls.id}:${suffixSec.sec.id}`;
      if (!seenSplit.has(key)) {
        seenSplit.add(key);
        splitMatches.push({ cls: clsRes.cls, sec: suffixSec.sec });
      }
      continue;
    }

    const explicitSec = resolveSection(clsRes.cls, explicitRawSec);
    if (!explicitSec.ok) {
      splitConflict = splitConflict ?? explicitSec.error;
      continue;
    }
    if (explicitSec.sec && explicitSec.sec.id === suffixSec.sec.id) {
      const key = `${clsRes.cls.id}:${explicitSec.sec.id}`;
      if (!seenSplit.has(key)) {
        seenSplit.add(key);
        splitMatches.push({ cls: clsRes.cls, sec: explicitSec.sec });
      }
    } else {
      splitConflict = splitConflict ?? `Class '${c}' indicates section '${suffixSec.sec.name}', which does not match section '${explicitSec.sec?.name ?? explicitRawSec}'`;
    }
  }

  if (splitMatches.length === 1) {
    return { ok: true, cls: splitMatches[0].cls, sec: splitMatches[0].sec };
  }
  if (splitMatches.length > 1 || variantMatch.ambiguous) {
    return { ok: false, error: `Class '${c}' is ambiguous in the Class & Section master (classes: ${activeNames(master)})` };
  }
  if (splitConflict) {
    return { ok: false, error: splitConflict };
  }

  return { ok: false, error: `Class '${c}' is not in the Class & Section master (classes: ${activeNames(master)})` };
}

/**
 * Checks every row first: one wrong class or section rejects the whole file.
 * Returns the list of problems (empty when all rows are fine).
 */
export function checkRows(master: MasterClass[], rows: { row: number; name?: string; cls: unknown; sec: unknown }[]) {
  const problems: { row: number; name?: string; message: string }[] = [];
  for (const r of rows) {
    const m = matchClassSection(master, r.cls, r.sec);
    if (!m.ok) problems.push({ row: r.row, name: r.name, message: m.error });
  }
  return problems;
}

/** Error for a rejected file, readable on screen: identical problems grouped, first 10 distinct groups listed. */
export function fileRejected(problems: { row: number; name?: string; message: string }[]) {
  const groups = new Map<string, { row: number; name?: string; message: string }[]>();
  for (const p of problems) {
    const existing = groups.get(p.message);
    if (existing) existing.push(p);
    else groups.set(p.message, [p]);
  }
  const entries = [...groups.entries()];
  const lines = entries.slice(0, 10).map(([message, group]) => {
    const first = group[0];
    if (group.length === 1) {
      return `Row ${first.row}${first.name ? ` (${first.name})` : ''}: ${message}`;
    }
    return `${message} (${group.length} rows, e.g. Row ${first.row}${first.name ? ` ${first.name}` : ''})`;
  });
  const more = entries.length > 10 ? ` …and ${entries.length - 10} more` : '';
  return Object.assign(
    new Error(`File not imported: ${problems.length} row${problems.length === 1 ? ' has' : 's have'} a class or section that is not in the Class & Section master. Fix them and upload the file again. ${lines.join('; ')}${more}`),
    { statusCode: 400, rows: problems }
  );
}
