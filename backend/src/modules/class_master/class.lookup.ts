/**
 * Class & Section master lookup used by admission, Excel import and bulk upload.
 *
 * Names must match the master exactly; only letter case and extra spaces are
 * ignored ("class  1" = "Class 1", but "1" or "Section A" for "A" do not match).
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

/** Class by name (or id), section by name (or id). Section may be blank. */
export function matchClassSection(master: MasterClass[], rawClass: unknown, rawSection: unknown): Match {
  const c = cleanName(rawClass);
  if (!c) return { ok: false, error: 'Class is blank' };
  const cls = UUID_RE.test(c) ? master.find((x) => x.id === c) : master.find((x) => normName(x.name) === normName(c));
  if (!cls) return { ok: false, error: `Class '${c}' is not in the Class & Section master (classes: ${activeNames(master)})` };
  if (!cls.is_active) return { ok: false, error: `Class '${cls.name}' is inactive in the Class & Section master` };
  const s = cleanName(rawSection);
  if (!s) return { ok: true, cls, sec: null };
  const sec = UUID_RE.test(s) ? cls.sections.find((x) => x.id === s) : cls.sections.find((x) => normName(x.name) === normName(s));
  if (!sec) return { ok: false, error: `Section '${s}' is not in ${cls.name} (sections: ${activeNames(cls.sections)})` };
  if (!sec.is_active) return { ok: false, error: `Section '${sec.name}' of ${cls.name} is inactive in the Class & Section master` };
  return { ok: true, cls, sec };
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

/** Error for a rejected file, readable on screen: first 10 problems listed. */
export function fileRejected(problems: { row: number; name?: string; message: string }[]) {
  const lines = problems.slice(0, 10).map((p) => `Row ${p.row}${p.name ? ` (${p.name})` : ''}: ${p.message}`);
  const more = problems.length > 10 ? ` …and ${problems.length - 10} more` : '';
  return Object.assign(
    new Error(`File not imported: ${problems.length} row${problems.length === 1 ? ' has' : 's have'} a class or section that is not in the Class & Section master. Fix them and upload the file again. ${lines.join('; ')}${more}`),
    { statusCode: 400, rows: problems }
  );
}
