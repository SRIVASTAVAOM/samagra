/** Moving one period by hand: what stands in the way, and the timetable after the move. */
import { DAY_NAMES, lastPeriod, Lesson, lessonTeachers, Names, Placement, Setup } from './timetableEngine';

export interface Card { lessonId: string; size: 1 | 2; from: Placement | null }
export interface MoveCheck {
  /** Cannot be done at all */
  blocked: string | null;
  /** Placed periods that would clash */
  clashes: Placement[];
  why: string[];
}
const hits = (a: Placement, b: Placement) => a.day === b.day && a.period < b.period + b.size && b.period < a.period + a.size;

export function tryMove(s: Setup, byId: Map<string, Lesson>, placements: Placement[], c: Card, day: number, period: number, names: Names): MoveCheck {
  const l = byId.get(c.lessonId), out: MoveCheck = { blocked: null, clashes: [], why: [] };
  if (!l) return { ...out, blocked: 'This row is not in the workload' };
  const end = period + c.size - 1;
  if (!s.days.includes(day) || l.sectionIds.some((x) => end > lastPeriod(s, x, day))) return { ...out, blocked: 'The class has no period here' };
  if (c.size === 2 && s.breaksAfter.includes(period)) return { ...out, blocked: 'A double period cannot cross the recess' };
  const teachers = lessonTeachers(l), me: Placement = { lessonId: c.lessonId, day, period, size: c.size };
  if (s.rules.teacherOff.level === 'MUST') for (let p = period; p <= end; p++) for (const t of teachers) if (s.teachers[t]?.off?.includes(`${day}-${p}`)) return { ...out, blocked: `${names[t]} is not available on ${DAY_NAMES[day]} period ${p}` };
  for (const x of placements) {
    if (x === c.from || !hits(x, me)) continue;
    const o = byId.get(x.lessonId);
    if (!o) continue;
    const cls = o.sectionIds.find((q) => l.sectionIds.includes(q)), tea = lessonTeachers(o).find((t) => teachers.includes(t));
    if (!cls && !tea) continue;
    if (x.locked) return { ...out, blocked: `${names[o.sectionIds[0]]} ${names[o.parts[0].subjectId]} is locked here` };
    out.clashes.push(x);
    out.why.push(tea && !cls ? `${names[tea]} teaches ${o.sectionIds.map((q) => names[q]).join(', ')} at this time` : `${names[cls!]} has ${names[o.parts[0].subjectId]} here`);
  }
  return out;
}

const put = (c: Card, day: number, period: number): Placement => ({ lessonId: c.lessonId, day, period, size: c.size, ...(c.from?.locked ? { locked: true } : {}) });
/** Moves the card; whatever clashes with it is taken out of the timetable. */
export const applyMove = (placements: Placement[], c: Card, day: number, period: number, out: Placement[]): Placement[] =>
  [...placements.filter((p) => p !== c.from && !out.includes(p)), put(c, day, period)];

/** Exchanges two periods of the same length; null when either would clash in its new place. */
export function trySwap(s: Setup, byId: Map<string, Lesson>, placements: Placement[], c: Card, other: Placement, names: Names): Placement[] | null {
  if (!c.from || other.size !== c.size || other.locked) return null;
  const rest = placements.filter((p) => p !== c.from && p !== other), a = put(c, other.day, other.period), b: Placement = { ...other, day: c.from.day, period: c.from.period };
  const one = tryMove(s, byId, [...rest, b], { ...c, from: null }, a.day, a.period, names);
  const two = tryMove(s, byId, [...rest, a], { lessonId: other.lessonId, size: other.size, from: null }, b.day, b.period, names);
  return one.blocked || two.blocked || one.clashes.length || two.clashes.length ? null : [...rest, a, b];
}
