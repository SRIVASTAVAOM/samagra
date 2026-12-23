import fs from 'fs';
import path from 'path';
import {
  checkTimetable, defaultSetup, generate, Lesson, Placement, precheck, Setup, TimetableGenerator, lessonTeachers,
} from '../src/modules/timetable_gen/engine';

/** Workload of a real school (35 sections, 51 teachers), ids only. */
const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'support/timetable_school.json'), 'utf8')) as {
  short: string[]; classTeachers: Record<string, string>; lessons: Array<[number[], Array<[string, string]>, number]>;
};
const school = (): { setup: Setup; lessons: Lesson[] } => {
  const setup = defaultSetup();
  raw.short.forEach((c) => { setup.sectionPeriods[`C${c}`] = 7; });
  setup.classTeachers = raw.classTeachers;
  const lessons = raw.lessons.map(([sec, parts, n], i) => ({
    id: `L${i}`, sectionIds: sec.map((x) => `C${x}`), parts: parts.map(([subjectId, teacherId]) => ({ subjectId, teacherId })), perWeek: n, doubles: 0,
  }));
  return { setup, lessons };
};
const hard = (s: Setup, l: Lesson[], p: Placement[]) => checkTimetable(s, l, p, {}).filter((x) => x.hard);
const lesson = (id: string, sec: string | string[], sub: string, tea: string, perWeek: number, extra: Partial<Lesson> = {}): Lesson =>
  ({ id, sectionIds: ([] as string[]).concat(sec), parts: [{ subjectId: sub, teacherId: tea }], perWeek, doubles: 0, ...extra });

/** Clash count written again in the plainest way, so the checker itself is checked. */
function plainClashes(lessons: Lesson[], p: Placement[]) {
  const seen = new Set<string>();
  let n = 0;
  for (const x of p) for (let q = x.period; q < x.period + x.size; q++) {
    const l = lessons.find((y) => y.id === x.lessonId)!;
    for (const who of [...l.sectionIds, ...lessonTeachers(l)]) {
      const k = `${who}@${x.day}-${q}`;
      if (seen.has(k)) n++;
      seen.add(k);
    }
  }
  return n;
}

describe('timetable engine', () => {
  test('the server and the browser use the same engine file', () => {
    const read = (f: string) => fs.readFileSync(path.join(__dirname, f), 'utf8').replace(/\r\n/g, '\n');
    expect(read('../../web-admin/src/lib/timetableEngine.ts')).toBe(read('../src/modules/timetable_gen/engine.ts'));
  });

  test.each([1, 2, 3])('places a full real school without a clash (seed %i)', (seed) => {
    const { setup, lessons } = school();
    const r = generate(setup, lessons, {}, [], { placeMs: 20_000, improveMs: 1_000, seed });
    expect(r.unplaced).toEqual([]);
    expect(r.placed).toBe(r.total);
    expect(hard(setup, lessons, r.placements)).toEqual([]);
    expect(plainClashes(lessons, r.placements)).toBe(0);
  }, 40_000);

  test('keeps every hard limit of a real school: class teacher, day limit, not available, double periods, labs', () => {
    const { setup, lessons } = school();
    setup.rules.teacherMaxDay = { level: 'MUST', value: 8 };
    setup.rules.teacherMaxRun = { level: 'MUST', value: 7 };
    setup.teachers.T1 = { off: ['1-8', '2-8', '3-8'] };
    setup.rooms = [{ id: 'lab', name: 'Lab', count: 1 }];
    let labs = 0;
    for (const l of lessons) if (l.parts.length === 1 && l.sectionIds.length === 1 && l.perWeek >= 4 && labs < 6) { l.doubles = 1; l.maxPerDay = 2; l.parts[0].roomId = 'lab'; labs++; }
    const r = generate(setup, lessons, {}, [], { placeMs: 20_000, improveMs: 1_000 });
    expect(r.unplaced).toEqual([]);
    expect(hard(setup, lessons, r.placements)).toEqual([]);
    expect(plainClashes(lessons, r.placements)).toBe(0);
  }, 40_000);

  test('locked periods stay where they are', () => {
    const { setup, lessons } = school();
    const first = generate(setup, lessons, {}, [], { improveMs: 200 });
    const locked = first.placements.filter((_, i) => i % 9 === 0).map((p) => ({ ...p, locked: true }));
    const again = generate(setup, lessons, {}, locked, { improveMs: 500, seed: 99 });
    const has = new Set(again.placements.map((p) => `${p.lessonId}|${p.day}|${p.period}|${p.size}|${!!p.locked}`));
    for (const p of locked) expect(has.has(`${p.lessonId}|${p.day}|${p.period}|${p.size}|true`)).toBe(true);
    expect(again.unplaced).toEqual([]);
    expect(hard(setup, lessons, again.placements)).toEqual([]);
  }, 60_000);

  test('an impossible workload ends, says why, and still has no clash', () => {
    const s = defaultSetup();
    const lessons = [lesson('a', 'c1', 'm', 't', 30), lesson('b', 'c2', 'm', 't', 30)];
    s.rules.subjectDay.level = 'OFF';
    expect(precheck(s, lessons, { t: 'Neetu' }).some((x) => x.hard && x.code === 'TEACHER_FULL' && x.message.includes('Neetu'))).toBe(true);
    const r = generate(s, lessons, { t: 'Neetu' }, [], { placeMs: 600, improveMs: 100 });
    expect(r.placed).toBe(48);
    expect(r.unplaced[0].reason).toContain('Neetu is busy');
    expect(hard(s, lessons, r.placements)).toEqual([]);
  });

  test('doubles stay together, avoid the recess, and are cut only under TRY', () => {
    const s = defaultSetup();
    s.breaksAfter = [2, 4, 6];
    const l = [lesson('a', 'c1', 'phy', 't', 6, { doubles: 3 })];
    const r = generate(s, l, {}, [], { improveMs: 100 });
    expect(r.placements.filter((p) => p.size === 2)).toHaveLength(3);
    expect(hard(s, l, r.placements)).toEqual([]);
    s.breaksAfter = [1, 2, 3, 4, 5, 6, 7];
    expect(generate(s, l, {}, [], { placeMs: 200, improveMs: 50 }).placed).toBe(0);
    s.rules.doubles.level = 'TRY';
    expect(generate(s, l, {}, [], { placeMs: 400, improveMs: 50 }).placed).toBe(6);
  });

  test('parallel subjects take all their teachers at once, combined sections are together', () => {
    const s = defaultSetup();
    const l: Lesson[] = [
      { id: 'pa', sectionIds: ['c1', 'c2'], parts: [{ subjectId: 'phy', teacherId: 't1' }, { subjectId: 'acc', teacherId: 't2' }], perWeek: 6, doubles: 0 },
      lesson('x', 'c3', 'phy', 't1', 24, { maxPerDay: 4 }), lesson('y', 'c4', 'acc', 't2', 24, { maxPerDay: 4 }),
    ];
    const r = generate(s, l, {}, [], { improveMs: 200 });
    expect(r.unplaced).toEqual([]);
    expect(plainClashes(l, r.placements)).toBe(0);
  });

  test('shorter Saturday and subject periods are respected', () => {
    const s = defaultSetup();
    s.dayPeriods = { 6: 4 };
    s.rules.subjectPeriods.level = 'MUST';
    s.subjects.games = { periods: [7, 8] };
    const l = [lesson('g', 'c1', 'games', 't', 5), lesson('m', 'c1', 'math', 'u', 12)];
    const r = generate(s, l, {}, [], { improveMs: 200 });
    expect(r.unplaced).toEqual([]);
    expect(r.placements.filter((p) => p.lessonId === 'g').every((p) => p.period >= 7 && p.day !== 6)).toBe(true);
    expect(r.placements.every((p) => p.day !== 6 || p.period <= 4)).toBe(true);
  });

  test('class teacher takes period 1 every day when it is a MUST', () => {
    const s = defaultSetup();
    s.rules.classTeacherFirst.level = 'MUST';
    s.classTeachers = { c1: 'ct1', c2: 'ct2' };
    const l = [lesson('a', 'c1', 'e', 'ct1', 6), lesson('b', 'c2', 'e', 'ct1', 6), lesson('c', 'c2', 'h', 'ct2', 6), lesson('d', 'c1', 'h', 'ct2', 6), lesson('e', 'c1', 'm', 'z', 30, { maxPerDay: 6 })];
    const r = generate(s, l, {}, [], { improveMs: 300 });
    expect(r.unplaced).toEqual([]);
    for (let d = 1; d <= 6; d++) {
      expect(r.placements.find((p) => p.lessonId === 'a' && p.day === d)?.period).toBe(1);
      expect(r.placements.find((p) => p.lessonId === 'c' && p.day === d)?.period).toBe(1);
    }
  });

  test('the checker finds each kind of mistake', () => {
    const s = defaultSetup();
    s.rooms = [{ id: 'lab', name: 'Lab', count: 1 }];
    s.teachers.t1 = { off: ['1-3'] };
    const l = [lesson('a', 'c1', 'm', 't1', 2), lesson('b', 'c2', 'm', 't1', 2), lesson('c', 'c1', 'e', 't2', 2)];
    l[0].parts[0].roomId = 'lab'; l[2].parts[0].roomId = 'lab';
    const codes = (p: Placement[]) => new Set(hard(s, l, p).map((x) => x.code));
    const at = (lessonId: string, day: number, period: number, size: 1 | 2 = 1): Placement => ({ lessonId, day, period, size });
    expect(codes([at('a', 1, 1), at('b', 1, 1)])).toContain('TEACHER_CLASH');
    expect(codes([at('a', 1, 1), at('c', 1, 1)])).toContain('CLASS_CLASH');
    expect(codes([at('a', 1, 1), at('c', 1, 1)])).toContain('ROOM_CLASH');
    expect(codes([at('a', 1, 3)])).toContain('TEACHER_OFF');
    expect(codes([at('a', 1, 1), at('a', 1, 2)])).toContain('SUBJECT_DAY');
    expect(codes([at('a', 1, 9)])).toContain('OUTSIDE');
    expect(codes([at('a', 1, 1), at('a', 2, 1), at('a', 3, 1)])).toContain('TOO_MANY');
    expect(codes([at('zzz', 1, 1)])).toContain('UNKNOWN_LESSON');
    expect(codes([at('a', 1, 1), at('a', 2, 1)]).size).toBe(0);
  });

  test('random small schools never get a hard mistake', () => {
    let seed = 5;
    const rnd = (n: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
    for (let run = 0; run < 40; run++) {
      const s = defaultSetup();
      s.breaksAfter = [4];
      const lv = (['MUST', 'TRY', 'OFF'] as const);
      for (const k of Object.keys(s.rules) as Array<keyof Setup['rules']>) s.rules[k].level = lv[rnd(3)];
      s.rules.teacherMaxDay.value = 4 + rnd(4); s.rules.teacherMaxRun.value = 2 + rnd(4);
      s.rooms = [{ id: 'r', name: 'Lab', count: 1 + rnd(2) }];
      const l: Lesson[] = [];
      for (let c = 0; c < 6; c++) {
        s.classTeachers[`c${c}`] = `t${c}`;
        for (let k = 0; k < 7; k++) l.push(lesson(`${c}-${k}`, `c${c}`, `s${k}`, `t${(c + k) % 9}`, 3 + rnd(4), { doubles: rnd(2) }));
        if (rnd(2)) l[l.length - 1].parts[0].roomId = 'r';
      }
      for (let t = 0; t < 9; t++) s.teachers[`t${t}`] = { off: [`${1 + rnd(6)}-${1 + rnd(8)}`, `${1 + rnd(6)}-${1 + rnd(8)}`] };
      const r = generate(s, l, {}, [], { placeMs: 250, improveMs: 100, seed: run });
      expect(hard(s, l, r.placements).filter((x) => x.code !== 'CLASS_TEACHER_FIRST' && x.code !== 'DOUBLE_SPLIT')).toEqual([]);
      expect(plainClashes(l, r.placements)).toBe(0);
      expect(r.placed + r.unplaced.reduce((n, u) => n + u.periods, 0)).toBe(r.total);
    }
  }, 60_000);

  test('works in small steps so the page does not freeze', () => {
    const { setup, lessons } = school();
    const g = new TimetableGenerator(setup, lessons, {}, [], { improveMs: 100 });
    let worst = 0;
    for (;;) { const t = Date.now(); const done = g.step(30); worst = Math.max(worst, Date.now() - t); if (done) break; }
    expect(worst).toBeLessThan(600);
    expect(g.progress().placed).toBe(g.progress().total);
  }, 40_000);
});
