/**
 * Timetable Generation: the generator, the pre-check and the independent checker.
 *
 * This file is kept twice, letter for letter the same:
 *   backend/src/modules/timetable_gen/engine.ts   (the server checks every timetable with it)
 *   web-admin/src/lib/timetableEngine.ts          (the browser generates with it, so the server stays free)
 * tests/timetable_gen_engine.test.ts fails when the two differ. It must not import anything.
 *
 * Days are 1 = Monday .. 6 = Saturday. Periods start at 1.
 */

/** MUST: never broken. TRY: kept when possible. OFF: not used. */
export type Level = 'MUST' | 'TRY' | 'OFF';

export interface TeacherRule { maxDay?: number | null; maxRun?: number | null; off?: string[] /* "day-period" */ }
export interface Setup {
  days: number[];
  periods: Array<{ start: string; end: string }>;
  /** Recess comes after these periods; a double period never crosses it and it ends a run of periods. */
  breaksAfter: number[];
  /** Periods on a day when it is shorter than the others (e.g. Saturday). */
  dayPeriods: Record<string, number>;
  /** Periods per day of a section when fewer than the school's. */
  sectionPeriods: Record<string, number>;
  classTeachers: Record<string, string>;
  rooms: Array<{ id: string; name: string; count: number }>;
  rules: {
    teacherMaxDay: { level: Level; value: number };
    teacherMaxRun: { level: Level; value: number };
    teacherOff: { level: Level };
    classTeacherFirst: { level: Level };
    subjectDay: { level: Level };
    subjectPeriods: { level: Level };
    doubles: { level: Level };
    rooms: { level: Level };
    teacherGaps: { level: Level };
  };
  teachers: Record<string, TeacherRule>;
  /** Periods in which a subject may be taught; missing or empty = any period. */
  subjects: Record<string, { periods?: number[] }>;
}
/** Several parts = subjects that run together in the same period (e.g. Physics / Accounts). */
export interface LessonPart { subjectId: string; teacherId: string; roomId?: string | null }
export interface Lesson {
  id: string;
  sectionIds: string[];
  parts: LessonPart[];
  perWeek: number;
  /** How many double periods are inside perWeek. */
  doubles: number;
  maxPerDay?: number | null;
}
export interface Placement { lessonId: string; day: number; period: number; size: 1 | 2; locked?: boolean }
export interface Issue {
  code: string;
  hard: boolean;
  message: string;
  day?: number;
  period?: number;
  sectionId?: string;
  teacherId?: string;
  lessonId?: string;
}
export type Names = Record<string, string>;
export interface Unplaced { lessonId: string; periods: number; reason: string }
export interface GenerateResult { placements: Placement[]; unplaced: Unplaced[]; total: number; placed: number }

export const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function defaultSetup(): Setup {
  const periods: Setup['periods'] = [];
  for (let i = 0, m = 8 * 60; i < 8; i++, m += 45) {
    const f = (x: number) => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
    periods.push({ start: f(m), end: f(m + 45) });
  }
  return {
    days: [1, 2, 3, 4, 5, 6], periods, breaksAfter: [], dayPeriods: {}, sectionPeriods: {}, classTeachers: {}, rooms: [],
    rules: {
      teacherMaxDay: { level: 'TRY', value: 6 },
      teacherMaxRun: { level: 'TRY', value: 4 },
      teacherOff: { level: 'MUST' },
      classTeacherFirst: { level: 'TRY' },
      subjectDay: { level: 'MUST' },
      subjectPeriods: { level: 'TRY' },
      doubles: { level: 'MUST' },
      rooms: { level: 'MUST' },
      teacherGaps: { level: 'TRY' },
    },
    teachers: {}, subjects: {},
  };
}

const uniq = <T,>(a: T[]): T[] => [...new Set(a)];
export const lessonTeachers = (l: Lesson) => uniq(l.parts.map((p) => p.teacherId));

/** Last period of a section on a day. */
export function lastPeriod(s: Setup, sectionId: string, day: number): number {
  return Math.min(s.periods.length, s.dayPeriods[String(day)] ?? 99, s.sectionPeriods[sectionId] ?? 99);
}
export function weeklySlots(s: Setup, sectionId: string): number {
  return s.days.reduce((n, d) => n + lastPeriod(s, sectionId, d), 0);
}
/** Most periods of a lesson on one day: its own limit, else spread evenly (at least one double when it has doubles). */
export function dayLimit(s: Setup, l: Lesson): number {
  if (l.maxPerDay) return l.maxPerDay;
  return Math.max(Math.ceil(l.perWeek / Math.max(1, s.days.length)), l.doubles > 0 ? 2 : 1);
}
const maxDayOf = (s: Setup, t: string) => s.teachers[t]?.maxDay || s.rules.teacherMaxDay.value;
const maxRunOf = (s: Setup, t: string) => s.teachers[t]?.maxRun || s.rules.teacherMaxRun.value;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ===========================================================================
// Pre-check: mistakes that can be seen before generating
// ===========================================================================
export function precheck(s: Setup, lessons: Lesson[], names: Names): Issue[] {
  const out: Issue[] = [];
  const nm = (id: string) => names[id] ?? 'Unknown';
  const add = (code: string, hard: boolean, message: string, x: Partial<Issue> = {}) => out.push({ code, hard, message, ...x });
  if (!lessons.length) add('NO_LESSONS', true, 'No workload is entered yet');

  const sec = new Map<string, number>(), tea = new Map<string, number>(), room = new Map<string, number>();
  for (const l of lessons) {
    const label = `${l.sectionIds.map(nm).join(', ')} ${uniq(l.parts.map((p) => nm(p.subjectId))).join(' / ')}`;
    if (!l.sectionIds.length) add('NO_SECTION', true, 'A workload row has no class', { lessonId: l.id });
    if (!l.parts.length || l.parts.some((p) => !p.teacherId || !p.subjectId)) add('NO_TEACHER', true, `${label}: choose a subject and a teacher`, { lessonId: l.id });
    if (l.perWeek < 1) add('NO_PERIODS', true, `${label}: periods per week is 0`, { lessonId: l.id });
    if (l.doubles * 2 > l.perWeek) add('DOUBLES', true, `${label}: ${plural(l.doubles, 'double period')} do not fit in ${plural(l.perWeek, 'period')} a week`, { lessonId: l.id });
    const lim = dayLimit(s, l);
    if (s.rules.subjectDay.level !== 'OFF' && lim * s.days.length < l.perWeek)
      add('SUBJECT_DAY', s.rules.subjectDay.level === 'MUST', `${label}: ${plural(l.perWeek, 'period')} a week do not fit with at most ${lim} a day`, { lessonId: l.id });
    for (const x of l.sectionIds) sec.set(x, (sec.get(x) ?? 0) + l.perWeek);
    for (const t of lessonTeachers(l)) if (t) tea.set(t, (tea.get(t) ?? 0) + l.perWeek);
    for (const p of l.parts) if (p.roomId) room.set(p.roomId, (room.get(p.roomId) ?? 0) + l.perWeek);
  }
  for (const [x, n] of sec) {
    const have = weeklySlots(s, x);
    if (n > have) add('CLASS_FULL', true, `${nm(x)} has ${n} periods, but only ${have} fit in the week`, { sectionId: x });
    else if (n < have) add('CLASS_FREE', false, `${nm(x)} has ${n} of ${have} periods; ${have - n} will stay free`, { sectionId: x });
  }
  const dayLen = (d: number) => Math.min(s.periods.length, s.dayPeriods[String(d)] ?? 99);
  for (const [t, n] of tea) {
    const off = s.rules.teacherOff.level === 'MUST' ? new Set(s.teachers[t]?.off ?? []) : new Set<string>();
    let open = 0, capped = 0;
    for (const d of s.days) {
      let k = 0;
      for (let p = 1; p <= dayLen(d); p++) if (!off.has(`${d}-${p}`)) k++;
      open += k;
      capped += Math.min(k, maxDayOf(s, t));
    }
    if (n > open) add('TEACHER_FULL', true, `${nm(t)} has ${n} periods, but is available for ${open}`, { teacherId: t });
    else if (n > capped && s.rules.teacherMaxDay.level !== 'OFF')
      add('TEACHER_DAY', s.rules.teacherMaxDay.level === 'MUST', `${nm(t)} has ${n} periods; with at most ${maxDayOf(s, t)} a day only ${capped} fit`, { teacherId: t });
  }
  for (const [r, n] of room) {
    const x = s.rooms.find((q) => q.id === r);
    const have = (x?.count ?? 0) * s.days.reduce((a, d) => a + dayLen(d), 0);
    if (n > have && s.rules.rooms.level !== 'OFF') add('ROOM_FULL', s.rules.rooms.level === 'MUST', `${x?.name ?? 'A room'} is needed for ${n} periods, but has ${have}`);
  }
  if (s.rules.classTeacherFirst.level !== 'OFF') for (const x of sec.keys()) {
    const t = s.classTeachers[x];
    if (!t) { add('NO_CLASS_TEACHER', false, `${nm(x)} has no class teacher`, { sectionId: x }); continue; }
    const n = lessons.filter((l) => l.sectionIds.includes(x) && lessonTeachers(l).includes(t)).reduce((a, l) => a + l.perWeek, 0);
    if (n < s.days.length) add('CLASS_TEACHER_FEW', false, `${nm(t)} is class teacher of ${nm(x)} but teaches it only ${plural(n, 'period')} a week, so cannot take period 1 every day`, { sectionId: x, teacherId: t });
  }
  return out.sort((a, b) => Number(b.hard) - Number(a.hard));
}

// ===========================================================================
// Checker: works only from the finished timetable; shares nothing with the generator's search
// ===========================================================================
export function checkTimetable(s: Setup, lessons: Lesson[], placements: Placement[], names: Names): Issue[] {
  const out: Issue[] = [];
  const nm = (id: string) => names[id] ?? 'Unknown';
  const at = (d: number, p: number) => `${DAY_NAMES[d] ?? d} period ${p}`;
  const add = (code: string, hard: boolean, message: string, x: Partial<Issue> = {}) => out.push({ code, hard, message, ...x });
  const byId = new Map(lessons.map((l) => [l.id, l]));
  const R = s.rules;
  const secAt = new Map<string, Set<string>>(), teaAt = new Map<string, Set<string>>(), roomAt = new Map<string, number>();
  const teaDay = new Map<string, number[]>(), lesDay = new Map<string, number>(), count = new Map<string, number>(), dbl = new Map<string, number>();

  for (const pl of placements) {
    const l = byId.get(pl.lessonId);
    if (!l) { add('UNKNOWN_LESSON', true, 'The timetable has a period that is not in the workload', { day: pl.day, period: pl.period }); continue; }
    count.set(l.id, (count.get(l.id) ?? 0) + pl.size);
    if (pl.size === 2) {
      dbl.set(l.id, (dbl.get(l.id) ?? 0) + 1);
      if (s.breaksAfter.includes(pl.period)) add('DOUBLE_BREAK', true, `Double period of ${l.sectionIds.map(nm).join(', ')} is cut by the recess on ${at(pl.day, pl.period)}`, { day: pl.day, period: pl.period, lessonId: l.id });
    }
    lesDay.set(`${l.id}|${pl.day}`, (lesDay.get(`${l.id}|${pl.day}`) ?? 0) + pl.size);
    for (let p = pl.period; p < pl.period + pl.size; p++) {
      const x = { day: pl.day, period: p, lessonId: l.id };
      const k = `${pl.day}-${p}`;
      for (const c of l.sectionIds) {
        if (!s.days.includes(pl.day) || p < 1 || p > lastPeriod(s, c, pl.day)) add('OUTSIDE', true, `${nm(c)} has no ${at(pl.day, p)}`, { ...x, sectionId: c });
        const key = `${c}|${k}`;
        if (!secAt.has(key)) secAt.set(key, new Set());
        const set = secAt.get(key)!;
        if (set.size) add('CLASS_CLASH', true, `${nm(c)} has two lessons on ${at(pl.day, p)}`, { ...x, sectionId: c });
        set.add(l.id);
      }
      for (const t of lessonTeachers(l)) {
        const key = `${t}|${k}`;
        if (!teaAt.has(key)) teaAt.set(key, new Set());
        const set = teaAt.get(key)!;
        if (set.size) add('TEACHER_CLASH', true, `${nm(t)} is in two places on ${at(pl.day, p)}`, { ...x, teacherId: t });
        set.add(l.id);
        const dk = `${t}|${pl.day}`;
        if (!teaDay.has(dk)) teaDay.set(dk, []);
        teaDay.get(dk)!.push(p);
        if (R.teacherOff.level !== 'OFF' && s.teachers[t]?.off?.includes(k)) add('TEACHER_OFF', R.teacherOff.level === 'MUST', `${nm(t)} is not available on ${at(pl.day, p)}`, { ...x, teacherId: t });
      }
      if (R.rooms.level !== 'OFF') for (const q of l.parts) if (q.roomId) roomAt.set(`${q.roomId}|${k}`, (roomAt.get(`${q.roomId}|${k}`) ?? 0) + 1);
      if (R.subjectPeriods.level !== 'OFF') for (const q of uniq(l.parts.map((z) => z.subjectId))) {
        const ok = s.subjects[q]?.periods;
        if (ok?.length && !ok.includes(p)) add('SUBJECT_PERIOD', R.subjectPeriods.level === 'MUST', `${nm(q)} of ${l.sectionIds.map(nm).join(', ')} is in period ${p} on ${DAY_NAMES[pl.day]}`, x);
      }
    }
  }
  for (const [k, n] of roomAt) {
    const [r, dp] = k.split('|');
    const room = s.rooms.find((q) => q.id === r);
    const [d, p] = dp.split('-').map(Number);
    if (n > (room?.count ?? 0)) add('ROOM_CLASH', R.rooms.level === 'MUST', `${room?.name ?? 'A room'} is needed ${n} times on ${at(d, p)}, but there is ${room?.count ?? 0}`, { day: d, period: p });
  }
  for (const [k, list] of teaDay) {
    const [t, ds] = k.split('|');
    const d = Number(ds);
    const ps = uniq(list).sort((a, b) => a - b);
    if (R.teacherMaxDay.level !== 'OFF' && ps.length > maxDayOf(s, t)) add('TEACHER_DAY', R.teacherMaxDay.level === 'MUST', `${nm(t)} has ${ps.length} periods on ${DAY_NAMES[d]} (limit ${maxDayOf(s, t)})`, { teacherId: t, day: d });
    if (R.teacherMaxRun.level !== 'OFF') {
      let run = 0, best = 0, prev = -9;
      for (const p of ps) { run = p === prev + 1 && !s.breaksAfter.includes(prev) ? run + 1 : 1; best = Math.max(best, run); prev = p; }
      if (best > maxRunOf(s, t)) add('TEACHER_RUN', R.teacherMaxRun.level === 'MUST', `${nm(t)} has ${best} periods in a row on ${DAY_NAMES[d]} (limit ${maxRunOf(s, t)})`, { teacherId: t, day: d });
    }
  }
  for (const l of lessons) {
    const n = count.get(l.id) ?? 0;
    const label = `${l.sectionIds.map(nm).join(', ')} ${uniq(l.parts.map((p) => nm(p.subjectId))).join(' / ')}`;
    if (n > l.perWeek) add('TOO_MANY', true, `${label} is placed ${n} times, but should be ${l.perWeek}`, { lessonId: l.id });
    if (n < l.perWeek) add('MISSING', false, `${label}: ${plural(l.perWeek - n, 'period')} not placed`, { lessonId: l.id });
    else if (R.doubles.level !== 'OFF' && (dbl.get(l.id) ?? 0) < l.doubles) add('DOUBLE_SPLIT', R.doubles.level === 'MUST', `${label}: ${plural(l.doubles - (dbl.get(l.id) ?? 0), 'double period')} not kept together`, { lessonId: l.id });
    if (R.subjectDay.level !== 'OFF') for (const d of s.days) {
      const k = lesDay.get(`${l.id}|${d}`) ?? 0;
      if (k > dayLimit(s, l)) add('SUBJECT_DAY', R.subjectDay.level === 'MUST', `${label} is ${k} times on ${DAY_NAMES[d]} (limit ${dayLimit(s, l)})`, { lessonId: l.id, day: d });
    }
  }
  if (R.classTeacherFirst.level !== 'OFF') {
    for (const x of uniq(lessons.flatMap((l) => l.sectionIds))) {
      const t = s.classTeachers[x];
      if (!t) continue;
      const mine = lessons.filter((l) => l.sectionIds.includes(x) && lessonTeachers(l).includes(t));
      const got = s.days.filter((d) => [...(secAt.get(`${x}|${d}-1`) ?? [])].some((id) => mine.some((l) => l.id === id))).length;
      const possible = Math.min(s.days.length, mine.reduce((a, l) => a + Math.min(s.days.length, l.perWeek - l.doubles), 0));
      if (got < possible) add('CLASS_TEACHER_FIRST', R.classTeacherFirst.level === 'MUST', `${nm(t)} takes period 1 of ${nm(x)} on ${got} of ${s.days.length} days`, { sectionId: x, teacherId: t });
    }
  }
  return out.sort((a, b) => Number(b.hard) - Number(a.hard));
}

// ===========================================================================
// Generator: puts every card in the best period and moves the cards in its way;
// when all are placed it swaps cards to improve the "TRY" rules.
// Call step() again and again (each call returns after about `ms`), then result().
// ===========================================================================
interface Card { l: number; size: 1 | 2; res: number[]; tea: number[]; rooms: number[]; dom: boolean[]; soft: number[]; locked: boolean; pin: number }
const INF = 1e9;

export class TimetableGenerator {
  phase: 'PLACE' | 'IMPROVE' | 'DONE' = 'PLACE';
  private P: number; private D: number; private N: number;
  private cards: Card[] = [];
  private slot: number[] = [];
  private w: number[] = [];
  private tabu: number[][] = [];
  private occ: Int32Array; private nRes: number;
  private secIdx = new Map<string, number>(); private teaIdx = new Map<string, number>();
  private teaIds: string[] = [];
  private teaDay: Int16Array; private lesDay: Int16Array; private roomUse: Int16Array;
  private lim: number[]; private capDay: number[] = []; private capRun: number[] = [];
  private roomCap: number[]; private brk: boolean[];
  private firstBy: Array<{ sec: number; tea: number }> = [];
  private todo: number[] = []; private dead: number[] = [];
  private best: number[] | null = null; private bestLeft = Infinity;
  private steps = 0; private used = 0; private split = false; private temp = 2;
  private seed: number;

  constructor(private s: Setup, private lessons: Lesson[], private names: Names, locked: Placement[] = [],
    private opt: { placeMs?: number; improveMs?: number; seed?: number } = {}) {
    this.seed = (opt.seed ?? 7) >>> 0;
    this.P = s.periods.length; this.D = s.days.length; this.N = this.P * this.D;
    for (const l of lessons) {
      for (const x of l.sectionIds) if (!this.secIdx.has(x)) this.secIdx.set(x, this.secIdx.size);
      for (const t of lessonTeachers(l)) if (!this.teaIdx.has(t)) { this.teaIdx.set(t, this.teaIdx.size); this.teaIds.push(t); }
    }
    this.nRes = this.secIdx.size + this.teaIdx.size;
    this.occ = new Int32Array(this.nRes * this.N).fill(-1);
    this.teaDay = new Int16Array(this.teaIdx.size * this.D);
    this.lesDay = new Int16Array(lessons.length * this.D);
    this.roomUse = new Int16Array(Math.max(1, s.rooms.length) * this.N);
    this.lim = lessons.map((l) => dayLimit(s, l));
    this.roomCap = s.rooms.map((r) => r.count);
    this.capDay = this.teaIds.map((t) => maxDayOf(s, t));
    this.capRun = this.teaIds.map((t) => maxRunOf(s, t));
    this.brk = s.periods.map((_, i) => s.breaksAfter.includes(i + 1));
    if (s.rules.classTeacherFirst.level !== 'OFF') for (const [x, i] of this.secIdx) {
      const t = this.teaIdx.get(s.classTeachers[x] ?? '');
      if (t !== undefined) this.firstBy.push({ sec: i, tea: t });
    }

    lessons.forEach((l, li) => {
      const mine = locked.filter((p) => p.lessonId === l.id && p.locked);
      let twos = l.doubles, left = l.perWeek;
      for (const p of mine) {
        const d = s.days.indexOf(p.day);
        const at = d * this.P + p.period - 1;
        if (d < 0 || p.period < 1 || p.period + p.size - 1 > this.P || p.size > left) continue;
        const i = this.addCard(li, p.size, true);
        if (this.cards[i].res.some((r) => this.occ[r * this.N + at] >= 0 || (p.size === 2 && this.occ[r * this.N + at + 1] >= 0))) { this.dropLastCard(); continue; }
        this.put(i, at);
        left -= p.size;
        if (p.size === 2) twos = Math.max(0, twos - 1);
      }
      twos = Math.min(twos, Math.floor(left / 2));
      if (s.rules.doubles.level === 'OFF') twos = 0;
      for (let k = 0; k < twos; k++) this.addCard(li, 2, false);
      for (let k = 0; k < left - twos * 2; k++) this.addCard(li, 1, false);
    });
    this.pinClassTeachers();
    this.todo = this.cards.map((_, i) => i).filter((i) => this.slot[i] < 0);
    const load = this.teaIds.map((_, t) => this.cards.reduce((n, c) => n + (c.tea.includes(t) ? c.size : 0), 0));
    const hardness = (i: number) => {
      const c = this.cards[i];
      return c.size * 40 + c.res.length * 8 + Math.max(0, ...c.tea.map((t) => load[t])) - c.dom.filter(Boolean).length;
    };
    this.todo.sort((a, b) => hardness(b) - hardness(a));
    this.fresh = this.todo.length;
    this.snapshot();
  }
  private fresh = 0;

  private rnd() { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0; return this.seed / 4294967296; }

  private addCard(li: number, size: 1 | 2, isLocked: boolean): number {
    const l = this.lessons[li], s = this.s, R = s.rules;
    const secs = l.sectionIds.map((x) => this.secIdx.get(x)!);
    const teaIds = lessonTeachers(l), tea = teaIds.map((t) => this.teaIdx.get(t)!);
    const dom: boolean[] = new Array(this.N).fill(false), soft: number[] = new Array(this.N).fill(0);
    for (let d = 0; d < this.D; d++) {
      const day = s.days[d];
      const last = Math.min(...l.sectionIds.map((x) => lastPeriod(s, x, day)));
      for (let p = 0; p + size <= last; p++) {
        if (size === 2 && this.brk[p]) continue;
        let ok = true, cost = 0;
        for (let q = p; q < p + size; q++) {
          for (const t of teaIds) if (R.teacherOff.level !== 'OFF' && s.teachers[t]?.off?.includes(`${day}-${q + 1}`)) { if (R.teacherOff.level === 'MUST') ok = false; else cost += 4; }
          if (R.subjectPeriods.level !== 'OFF') for (const z of uniq(l.parts.map((y) => y.subjectId))) {
            const a = s.subjects[z]?.periods;
            if (a?.length && !a.includes(q + 1)) { if (R.subjectPeriods.level === 'MUST') ok = false; else cost += 3; }
          }
        }
        dom[d * this.P + p] = ok; soft[d * this.P + p] = cost;
      }
    }
    const rooms = R.rooms.level === 'OFF' ? [] : l.parts.map((p) => s.rooms.findIndex((r) => r.id === p.roomId)).filter((r) => r >= 0);
    this.cards.push({ l: li, size, res: [...secs, ...tea.map((t) => this.secIdx.size + t)], tea, rooms, dom, soft, locked: isLocked, pin: 0 });
    this.slot.push(-1); this.w.push(1); this.tabu.push(new Array(this.N).fill(0));
    return this.cards.length - 1;
  }
  private dropLastCard() { this.cards.pop(); this.slot.pop(); this.w.pop(); this.tabu.pop(); }

  private put(i: number, at: number) {
    const c = this.cards[i], d = Math.floor(at / this.P);
    this.slot[i] = at;
    for (let q = at; q < at + c.size; q++) {
      for (const r of c.res) this.occ[r * this.N + q] = i;
      for (const r of c.rooms) this.roomUse[r * this.N + q]++;
    }
    for (const t of c.tea) this.teaDay[t * this.D + d] += c.size;
    this.lesDay[c.l * this.D + d] += c.size;
  }
  private take(i: number) {
    const c = this.cards[i], at = this.slot[i], d = Math.floor(at / this.P);
    for (let q = at; q < at + c.size; q++) {
      for (const r of c.res) if (this.occ[r * this.N + q] === i) this.occ[r * this.N + q] = -1;
      for (const r of c.rooms) this.roomUse[r * this.N + q]--;
    }
    for (const t of c.tea) this.teaDay[t * this.D + d] -= c.size;
    this.lesDay[c.l * this.D + d] -= c.size;
    this.slot[i] = -1;
  }

  /** Class teacher gets period 1: puts one of their lessons with the class there on each day where one is left. */
  private pinClassTeachers() {
    const must = this.s.rules.classTeacherFirst.level === 'MUST';
    for (const { sec, tea } of this.firstBy) for (let d = 0; d < this.D; d++) {
      const at = d * this.P;
      if (this.occ[sec * this.N + at] >= 0) continue;
      const pick = this.cards.map((_, i) => i).filter((i) => {
        const c = this.cards[i];
        return this.slot[i] < 0 && c.res.includes(sec) && c.tea.includes(tea) && c.dom[at]
          && this.lesDay[c.l * this.D + d] + c.size <= this.lim[c.l] && this.evaluate(i, at) < 1;
      }).sort((a, b) => this.cards[a].size - this.cards[b].size || this.cards[a].soft[at] - this.cards[b].soft[at] || this.leftOf(b) - this.leftOf(a))[0];
      if (pick === undefined) continue;
      this.put(pick, at);
      this.cards[pick].pin = must ? INF : 4;
    }
  }
  private leftOf(i: number) { const l = this.cards[i].l; return this.cards.reduce((n, c, j) => n + (c.l === l && this.slot[j] < 0 ? 1 : 0), 0); }

  /** Length of the teacher's run of periods that contains [at, at+size) if a card were there. */
  private runWith(t: number, at: number, size: number): number {
    const row = (this.secIdx.size + t) * this.N, d0 = Math.floor(at / this.P) * this.P;
    let n = size;
    for (let q = at - 1; q >= d0 && this.occ[row + q] >= 0 && !this.brk[q - d0]; q--) n++;
    for (let q = at + size; q < d0 + this.P && this.occ[row + q] >= 0 && !this.brk[q - 1 - d0]; q++) n++;
    return n;
  }

  /** Cost of putting card i at a slot: the cards in the way and the limits it would break. */
  private evaluate(i: number, at: number): number {
    const c = this.cards[i], R = this.s.rules, d = Math.floor(at / this.P), sn = this.secIdx.size;
    let cost = c.soft[at] * 0.1;
    const seen: number[] = [];
    for (let q = at; q < at + c.size; q++) for (const r of c.res) {
      const o = this.occ[r * this.N + q];
      if (o < 0 || seen.includes(o)) continue;
      seen.push(o);
      if (this.cards[o].locked) return INF;
      cost += this.w[o] + this.cards[o].pin;
      if (cost >= INF) return INF;
    }
    const gone = (test: (x: Card) => boolean) => seen.reduce((n, o) => n + (test(this.cards[o]) ? this.cards[o].size : 0), 0);
    if (R.subjectDay.level !== 'OFF') {
      const over = this.lesDay[c.l * this.D + d] - gone((x) => x.l === c.l) + c.size - this.lim[c.l];
      if (over > 0) cost += R.subjectDay.level === 'MUST' ? 1.2 : 0.5;
    }
    for (const t of c.tea) {
      if (R.teacherMaxDay.level !== 'OFF') {
        const over = this.teaDay[t * this.D + d] - gone((x) => x.tea.includes(t) && x !== c) + c.size - this.capDay[t];
        if (over > 0) cost += R.teacherMaxDay.level === 'MUST' ? 1.2 : 0.4;
      }
      if (R.teacherMaxRun.level !== 'OFF' && this.runWith(t, at, c.size) > this.capRun[t]) cost += R.teacherMaxRun.level === 'MUST' ? 1.2 : 0.3;
    }
    for (const r of new Set(c.rooms)) for (let q = at; q < at + c.size; q++) {
      const need = c.rooms.filter((x) => x === r).length;
      const freed = seen.reduce((n, o) => n + this.cards[o].rooms.filter((x) => x === r).length, 0);
      if (this.roomUse[r * this.N + q] - freed + need > this.roomCap[r]) cost += need > this.roomCap[r] && R.rooms.level === 'MUST' ? INF : R.rooms.level === 'MUST' ? 1.2 : 0.3;
    }
    if (sn && at % this.P === 0) for (const f of this.firstBy) if (c.res.includes(f.sec) && !c.tea.includes(f.tea)) cost += 0.3;
    return cost;
  }

  private evict(j: number) {
    const at = this.slot[j];
    this.take(j);
    this.todo.push(j);
    this.w[j] += 0.03;
    this.cards[j].pin = 0;
    this.tabu[j][at] = this.steps + 15 + Math.floor(this.rnd() * 20);
  }
  private canEvict = (j: number) => !this.cards[j].locked && this.cards[j].pin < INF;
  private pickOne(list: number[]): number | undefined {
    const free = list.filter(this.canEvict);
    const low = free.filter((j) => !this.cards[j].pin);
    const from = low.length ? low : free;
    return from[Math.floor(this.rnd() * from.length)];
  }

  /** Puts card i at a slot and takes out whatever it clashes with. Returns false (nothing changed for i) when a MUST limit cannot be met. */
  private force(i: number, at: number): boolean {
    const c = this.cards[i], R = this.s.rules, d = Math.floor(at / this.P), d0 = d * this.P;
    for (let q = at; q < at + c.size; q++) for (const r of c.res) { const o = this.occ[r * this.N + q]; if (o >= 0) this.evict(o); }
    this.put(i, at);
    const onDay = (test: (x: Card) => boolean) => this.cards.map((_, j) => j).filter((j) => j !== i && this.slot[j] >= d0 && this.slot[j] < d0 + this.P && test(this.cards[j]));
    const fix = (bad: () => boolean, list: () => number[]) => {
      while (bad()) { const j = this.pickOne(list()); if (j === undefined) return false; this.evict(j); }
      return true;
    };
    let ok = true;
    if (R.subjectDay.level === 'MUST') ok = fix(() => this.lesDay[c.l * this.D + d] > this.lim[c.l], () => onDay((x) => x.l === c.l)) && ok;
    for (const t of c.tea) {
      const row = (this.secIdx.size + t) * this.N;
      if (R.teacherMaxDay.level === 'MUST') ok = fix(() => this.teaDay[t * this.D + d] > this.capDay[t], () => onDay((x) => x.tea.includes(t))) && ok;
      if (R.teacherMaxRun.level === 'MUST') ok = fix(() => this.runWith(t, at, c.size) > this.capRun[t], () => {
        const list: number[] = [];
        for (let q = at - 1; q >= d0 && this.occ[row + q] >= 0 && !this.brk[q - d0]; q--) list.push(this.occ[row + q]);
        for (let q = at + c.size; q < d0 + this.P && this.occ[row + q] >= 0 && !this.brk[q - 1 - d0]; q++) list.push(this.occ[row + q]);
        return uniq(list);
      }) && ok;
    }
    if (R.rooms.level === 'MUST') for (const r of new Set(c.rooms)) for (let q = at; q < at + c.size; q++)
      ok = fix(() => this.roomUse[r * this.N + q] > this.roomCap[r], () => onDay((x) => x.rooms.includes(r)).filter((j) => this.slot[j] <= q && this.slot[j] + this.cards[j].size > q)) && ok;
    if (!ok) { this.take(i); this.tabu[i][at] = this.steps + 60; }
    return ok;
  }

  private left() { return this.todo.reduce((n, i) => n + this.cards[i].size, 0) + this.dead.reduce((n, i) => n + this.cards[i].size, 0); }
  private snapshot() { const n = this.left(); if (n < this.bestLeft) { this.bestLeft = n; this.best = [...this.slot]; } }

  private placeOne() {
    this.steps++;
    const i = this.todo.splice(this.steps <= this.fresh ? 0 : Math.floor(this.rnd() * this.todo.length), 1)[0];
    const c = this.cards[i];
    let bs = -1, bc = Infinity, low = Infinity, tie = 0;
    for (let at = 0; at < this.N; at++) {
      if (!c.dom[at]) continue;
      const e = this.evaluate(i, at);
      if (e >= INF) continue;
      low = Math.min(low, e);
      const cost = e + (this.tabu[i][at] > this.steps ? 6 : 0);
      if (cost < bc - 1e-6) { bc = cost; bs = at; tie = 1; } else if (cost < bc + 1e-6 && this.rnd() < 1 / ++tie) bs = at;
    }
    if (bs < 0) { this.dead.push(i); return; }
    if (!this.force(i, bs)) this.todo.push(i);
    this.snapshot();
  }

  /** Double periods that did not fit are cut in two singles when the rule is only "TRY". */
  private splitDoubles() {
    this.split = true;
    if (this.s.rules.doubles.level !== 'TRY') return;
    const cut = [...this.todo, ...this.dead].filter((i) => this.cards[i].size === 2);
    if (!cut.length) return;
    this.todo = this.todo.filter((i) => !cut.includes(i)); this.dead = this.dead.filter((i) => !cut.includes(i));
    for (const i of cut) {
      const li = this.cards[i].l;
      this.gone.add(i);
      this.todo.push(this.addCard(li, 1, false), this.addCard(li, 1, false));
    }
    this.bestLeft = Infinity; this.snapshot();
  }
  private gone = new Set<number>();

  // ---- improve ----
  private localCost(tea: Set<number>, les: Set<number>, secs: Set<number>, cards: number[], days: Set<number>): number {
    const R = this.s.rules, sn = this.secIdx.size;
    let cost = 0;
    for (const t of tea) for (const d of days) {
      const row = (sn + t) * this.N + d * this.P;
      let first = -1, last = -1, n = 0, run = 0, best = 0;
      for (let p = 0; p < this.P; p++) {
        if (this.occ[row + p] >= 0) { if (first < 0) first = p; last = p; n++; run++; best = Math.max(best, run); } else run = 0;
        if (this.brk[p]) run = 0;
      }
      if (R.teacherMaxDay.level !== 'OFF') cost += Math.max(0, n - this.capDay[t]) * (R.teacherMaxDay.level === 'MUST' ? INF : 4);
      if (R.teacherMaxRun.level !== 'OFF') cost += Math.max(0, best - this.capRun[t]) * (R.teacherMaxRun.level === 'MUST' ? INF : 3);
      if (R.teacherGaps.level !== 'OFF' && n) cost += last - first + 1 - n;
    }
    if (R.subjectDay.level !== 'OFF') for (const l of les) for (const d of days) cost += Math.max(0, this.lesDay[l * this.D + d] - this.lim[l]) * (R.subjectDay.level === 'MUST' ? INF : 3);
    for (const f of this.firstBy) if (secs.has(f.sec)) for (const d of days) {
      const o = this.occ[f.sec * this.N + d * this.P];
      if (o < 0 || !this.cards[o].tea.includes(f.tea)) cost += R.classTeacherFirst.level === 'MUST' ? 1e6 : 5;
    }
    for (const i of cards) {
      const c = this.cards[i], at = this.slot[i];
      cost += c.soft[at];
      for (const r of c.rooms) for (let q = at; q < at + c.size; q++) cost += Math.max(0, this.roomUse[r * this.N + q] - this.roomCap[r]) * (R.rooms.level === 'MUST' ? INF : 2);
    }
    return cost;
  }

  /** Exchanges the lessons of two periods along the chain of cards that depend on each other, so no clash can appear. */
  private improveOne() {
    this.temp = Math.max(0.05, this.temp * 0.99997);
    const i = Math.floor(this.rnd() * this.cards.length), a = this.slot[i];
    if (a < 0 || this.cards[i].locked) return;
    const b = Math.floor(this.rnd() * this.N);
    if (b === a || !this.cards[i].dom[b]) return;
    const chain = new Set<number>([i]), queue = [i];
    while (queue.length) {
      const j = queue.pop()!, c = this.cards[j];
      const to = this.slot[j] === a ? b : a;
      if (c.locked || !c.dom[to] || chain.size > 14) return;
      if (c.size === 2 && (chain.size > 1 || queue.length)) return;
      for (let q = to; q < to + c.size; q++) for (const r of c.res) {
        const o = this.occ[r * this.N + q];
        if (o < 0 || chain.has(o)) continue;
        if (c.size === 2 || this.cards[o].size === 2) return;
        chain.add(o); queue.push(o);
      }
    }
    const list = [...chain];
    const tea = new Set(list.flatMap((j) => this.cards[j].tea)), les = new Set(list.map((j) => this.cards[j].l));
    const secs = new Set(list.flatMap((j) => this.cards[j].res.filter((r) => r < this.secIdx.size)));
    const days = new Set([Math.floor(a / this.P), Math.floor(b / this.P)]);
    const from = list.map((j) => this.slot[j]);
    const before = this.localCost(tea, les, secs, list, days);
    list.forEach((j) => this.take(j));
    list.forEach((j, k) => this.put(j, from[k] === a ? b : a));
    const diff = this.localCost(tea, les, secs, list, days) - before;
    if (diff > 0 && this.rnd() >= Math.exp(-diff / this.temp)) {
      list.forEach((j) => this.take(j));
      list.forEach((j, k) => this.put(j, from[k]));
    }
  }

  private loadBest() {
    if (!this.best) return;
    for (let i = 0; i < this.cards.length; i++) if (this.slot[i] >= 0) this.take(i);
    this.best.forEach((at, i) => { if (at >= 0) this.put(i, at); });
    this.todo = this.cards.map((_, i) => i).filter((i) => this.slot[i] < 0 && !this.gone.has(i));
    this.dead = [];
  }

  /** Works for about `ms` milliseconds. Returns true when finished. */
  step(ms = 30): boolean {
    const t0 = Date.now(), placeMs = this.opt.placeMs ?? 25_000, improveMs = this.opt.improveMs ?? 5_000;
    while (!this.isDone() && Date.now() - t0 < ms) {
      for (let k = 0; k < 20 && !this.isDone(); k++) {
        if (this.phase === 'PLACE') {
          if (!this.todo.length) { if (!this.split && this.dead.length) this.splitDoubles(); if (!this.todo.length) this.toImprove(); } else this.placeOne();
        } else this.improveOne();
      }
      const spent = this.used + Date.now() - t0;
      if (this.phase === 'PLACE' && !this.split && spent > placeMs * 0.5) this.splitDoubles();
      if (this.phase === 'PLACE' && spent > placeMs) { this.toImprove(); continue; }
      if (this.phase === 'IMPROVE' && spent > improveMs) this.phase = 'DONE';
    }
    this.used += Date.now() - t0;
    return this.isDone();
  }
  private isDone() { return this.phase === 'DONE'; }
  private toImprove() { this.loadBest(); this.phase = 'IMPROVE'; this.used = 0; this.opt = { ...this.opt, improveMs: this.opt.improveMs ?? 5_000 }; }

  progress() {
    const total = this.lessons.reduce((n, l) => n + l.perWeek, 0);
    return { phase: this.phase, total, placed: Math.max(0, total - (this.bestLeft === Infinity ? this.left() : this.bestLeft)) };
  }

  result(): GenerateResult {
    if (this.phase === 'PLACE') this.loadBest();
    const placements: Placement[] = [];
    this.cards.forEach((c, i) => {
      if (this.slot[i] < 0) return;
      placements.push({ lessonId: this.lessons[c.l].id, day: this.s.days[Math.floor(this.slot[i] / this.P)], period: (this.slot[i] % this.P) + 1, size: c.size, ...(c.locked ? { locked: true } : {}) });
    });
    const miss = new Map<number, number>();
    this.lessons.forEach((l, li) => {
      const n = this.cards.reduce((a, c, i) => a + (c.l === li && this.slot[i] >= 0 ? c.size : 0), 0);
      if (n < l.perWeek) miss.set(li, l.perWeek - n);
    });
    const total = this.lessons.reduce((n, l) => n + l.perWeek, 0);
    const lost = [...miss.values()].reduce((a, b) => a + b, 0);
    return { placements, total, placed: total - lost, unplaced: [...miss].map(([li, periods]) => ({ lessonId: this.lessons[li].id, periods, reason: this.why(li) })) };
  }

  /** Says in words why a lesson could not be placed. */
  private why(li: number): string {
    const l = this.lessons[li], i = this.cards.findIndex((c, k) => c.l === li && this.slot[k] < 0 && !this.gone.has(k));
    if (i < 0) return 'No free period';
    const c = this.cards[i], sn = this.secIdx.size, open = c.dom.map((x, at) => (x ? at : -1)).filter((at) => at >= 0);
    if (!open.length) return 'No period is allowed by the rules (teacher not available, or subject periods)';
    const busy = (r: number) => open.filter((at) => this.occ[r * this.N + at] >= 0 || (c.size === 2 && this.occ[r * this.N + at + 1] >= 0)).length;
    const parts: string[] = [];
    for (const r of c.res) {
      const id = r < sn ? [...this.secIdx].find(([, k]) => k === r)![0] : this.teaIds[r - sn];
      parts.push(`${this.names[id] ?? 'Unknown'} is busy in ${busy(r)} of ${open.length} allowed periods`);
    }
    const free = open.filter((at) => c.res.every((r) => this.occ[r * this.N + at] < 0 && (c.size === 1 || this.occ[r * this.N + at + 1] < 0))).length;
    if (free) parts.push(`${plural(free, 'period')} free for all, but a limit (periods a day, in a row, or room) stops it`);
    return parts.join('; ') + (l.sectionIds.length > 1 ? '; all classes must be free together' : '');
  }
}

/** Generates in one go (tests and small jobs). */
export function generate(s: Setup, lessons: Lesson[], names: Names, locked: Placement[] = [], opt: { placeMs?: number; improveMs?: number; seed?: number } = {}): GenerateResult {
  const g = new TimetableGenerator(s, lessons, names, locked, opt);
  while (!g.step(50)) { /* keep going */ }
  return g.result();
}
