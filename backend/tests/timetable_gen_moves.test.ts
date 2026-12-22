import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import * as engine from '../src/modules/timetable_gen/engine';

const load = () => {
  const src = fs.readFileSync(path.join(__dirname, '../../web-admin/src/lib/timetableMoves.ts'), 'utf8');
  const mod: { exports: any } = { exports: {} };
  new Function('module', 'exports', 'require', ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText)(mod, mod.exports, () => engine);
  return mod.exports;
};

test('moving by hand never makes a clash: free places, exchanges and "take that out"', () => {
  const { tryMove, applyMove, trySwap } = load();
  const s = engine.defaultSetup(), lessons: engine.Lesson[] = [];
  for (let c = 0; c < 6; c++) for (let q = 0; q < 6; q++) lessons.push({ id: `${c}.${q}`, sectionIds: q === 5 && c < 5 && c % 2 === 0 ? [`C${c}`, `C${c + 1}`] : [`C${c}`], parts: [{ subjectId: `S${q}`, teacherId: `T${(c + q) % 8}` }], perWeek: 5, doubles: q === 0 ? 1 : 0 });
  s.breaksAfter = [4];
  const names = Object.fromEntries([...Array(9).keys()].flatMap((i) => [[`C${i}`, `C${i}`], [`S${i}`, `S${i}`], [`T${i}`, `T${i}`]]));
  const byId = new Map(lessons.map((l) => [l.id, l]));
  let now = engine.generate(s, lessons, names, [], { placeMs: 1500, improveMs: 100 }).placements;
  const bad = () => engine.checkTimetable(s, lessons, now, names).filter((x) => ['CLASS_CLASH', 'TEACHER_CLASH', 'OUTSIDE', 'DOUBLE_BREAK', 'TOO_MANY'].includes(x.code));
  expect(bad()).toEqual([]);
  let seed = 5; const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const did = { moved: 0, swapped: 0, out: 0 };
  for (let i = 0; i < 600; i++) {
    const from = now[rnd(now.length)], card = { lessonId: from.lessonId, size: from.size, from }, day = 1 + rnd(6), period = 1 + rnd(8);
    const t = tryMove(s, byId, now, card, day, period, names);
    if (t.blocked) continue;
    const swap = t.clashes.length === 1 ? trySwap(s, byId, now, card, t.clashes[0], names) : null;
    if (swap) { expect(swap).toHaveLength(now.length); now = swap; did.swapped++; } else {
      if (t.clashes.length > 0 && rnd(4)) continue;
      const n = now.length; now = applyMove(now, card, day, period, t.clashes); expect(now).toHaveLength(n - t.clashes.length); did[t.clashes.length ? 'out' : 'moved']++;
    }
    expect(bad()).toEqual([]);
  }
  expect(Math.min(did.moved, did.swapped, did.out)).toBeGreaterThan(0);
});
