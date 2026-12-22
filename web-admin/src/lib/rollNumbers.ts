/** Giving roll numbers to one section. Nothing here saves anything; the page shows the result first. */
export interface RollRow { id: string; name: string; adm: string; roll: string | null }
export type RollOrder = 'ADM' | 'NAME';

const cmp = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
export const inOrder = <T extends RollRow>(rows: T[], by: RollOrder): T[] =>
  [...rows].sort((a, b) => (by === 'NAME' ? cmp(a.name, b.name) || cmp(a.adm, b.adm) : cmp(a.adm, b.adm) || cmp(a.name, b.name)));
export const rollKey = (r: string) => { const t = r.trim(); return /^\d+$/.test(t) ? String(Number(t)) : t.toLowerCase(); };
/** Rows by roll number; students without one come last. */
export const byRoll = <T extends RollRow>(rows: T[]): T[] =>
  [...rows].sort((a, b) => (a.roll && b.roll ? cmp(a.roll, b.roll) : Number(!a.roll) - Number(!b.roll)) || cmp(a.name, b.name));

/** 1, 2, 3 ... for everybody. */
export const giveAll = <T extends RollRow>(rows: T[], by: RollOrder): T[] => inOrder(rows, by).map((r, i) => ({ ...r, roll: String(i + 1) }));

/** Numbers only for students who have none. `gaps`: use free numbers in between first, else continue after the last one. */
export function giveMissing<T extends RollRow>(rows: T[], by: RollOrder, gaps: boolean): T[] {
  const used = new Set(rows.filter((r) => r.roll).map((r) => rollKey(r.roll!)));
  let n = gaps ? 0 : Math.max(0, ...[...used].filter((k) => /^\d+$/.test(k)).map(Number));
  const next = new Map(inOrder(rows.filter((r) => !r.roll), by).map((r) => { do n++; while (used.has(String(n))); return [r.id, String(n)]; }));
  return byRoll(rows.map((r) => (next.has(r.id) ? { ...r, roll: next.get(r.id)! } : r)));
}

/** Moves a student one place up (-1) or down (1): the two students exchange their numbers. */
export function moveRow<T extends RollRow>(rows: T[], i: number, step: -1 | 1): T[] {
  const j = i + step;
  if (!rows[i] || !rows[j]) return rows;
  const out = [...rows];
  out[i] = { ...rows[j], roll: rows[i].roll };
  out[j] = { ...rows[i], roll: rows[j].roll };
  return out;
}

/** Ids of students whose number is also given to someone else. */
export function repeated(rows: RollRow[]): Set<string> {
  const at = new Map<string, string[]>();
  for (const r of rows) if (r.roll?.trim()) { const k = rollKey(r.roll); at.set(k, [...(at.get(k) ?? []), r.id]); }
  return new Set([...at.values()].filter((x) => x.length > 1).flat());
}
