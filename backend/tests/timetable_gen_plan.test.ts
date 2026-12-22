import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import { ruleFor } from '../src/modules/admin_users/access.guard';
import { defaultSetup, Lesson } from '../src/modules/timetable_gen/engine';
import { lessonsSchema, placementsSchema, rankCover, setupSchema, slotRows } from '../src/modules/timetable_gen/plan.schema';

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const T1 = '33333333-3333-4333-8333-333333333333', T2 = '44444444-4444-4444-8444-444444444444';
const S1 = '55555555-5555-4555-8555-555555555555', S2 = '66666666-6666-4666-8666-666666666666';

describe('timetable generation: saving and publishing', () => {
  test('the default rules can be saved; wrong times and periods cannot', () => {
    expect(setupSchema.safeParse(defaultSetup()).success).toBe(true);
    const s = defaultSetup();
    s.periods[2] = { start: '08:00', end: '08:30' };
    expect(setupSchema.safeParse(s).success).toBe(false);
    expect(placementsSchema.safeParse([{ lessonId: 'x', day: 7, period: 1, size: 1 }]).success).toBe(false);
    expect(placementsSchema.safeParse([{ lessonId: 'x', day: 1, period: 9, size: 1 }]).success).toBe(false);
    expect(lessonsSchema.safeParse([{ id: 'x', sectionIds: ['not-an-id'], parts: [], perWeek: 1, doubles: 0 }]).success).toBe(false);
  });

  test('parallel subjects give one Class Timetable row per teacher; doubles give two periods; other classes are left out', () => {
    const s = defaultSetup();
    s.rooms = [{ id: 'r', name: 'Physics Lab', count: 1 }];
    const l: Lesson[] = [
      { id: 'a', sectionIds: [A], parts: [{ subjectId: S1, teacherId: T1, roomId: 'r' }, { subjectId: S2, teacherId: T2 }], perWeek: 2, doubles: 1 },
      { id: 'b', sectionIds: [B], parts: [{ subjectId: S1, teacherId: T1 }], perWeek: 1, doubles: 0 },
    ];
    const rows = slotRows(s, l, [{ lessonId: 'a', day: 2, period: 3, size: 2 }, { lessonId: 'b', day: 1, period: 1, size: 1 }], [A], new Map([[A, 'class-a'], [B, 'class-b']]));
    expect(rows).toHaveLength(4);
    expect(rows[0]).toEqual({ classId: 'class-a', sectionId: A, day: 2, period: 3, start: '09:30:00', end: '10:15:00', subjectId: S1, teacherId: T1, room: 'Physics Lab' });
    expect(rows.map((r) => r.period).sort()).toEqual([3, 3, 4, 4]);
  });

  test('cover: a teacher who knows the class comes first, then the one with fewer periods', () => {
    const t = (id: string, load: number, sameClass = false, sameSubject = false) => ({ id, name: id, load, sameClass, sameSubject });
    expect(rankCover([t('busy', 6), t('free', 1), t('knows', 3, true, true)]).map((x) => x.id)).toEqual(['knows', 'free', 'busy']);
  });

  test('limited admins need the Timetable Generation menu for every call', () => {
    for (const m of ['GET', 'POST', 'PUT', 'DELETE']) expect(ruleFor(m, '/api/v1/timetable-generation/plans/1')?.keys).toEqual(['/academics/timetable-generation']);
    expect(ruleFor('POST', '/api/v1/admin/timetable/grid')?.keys).toEqual(['/timetable']);
  });

  test('aSc XML: half-class lessons at the same time become one lesson with two teachers', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../web-admin/src/lib/ascImport.ts'), 'utf8');
    const mod: { exports: any } = { exports: {} };
    new Function('module', 'exports', ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText)(mod, mod.exports);
    const card = (l: string, p: number, d: string) => `<card lessonid="${l}" period="${p}" days="${d}"/>`;
    const d = mod.exports.parseAscXml(`<timetable><subject id="S1" name="Phy &amp; Lab"/><subject id="S2" name="Acc"/><teacher id="T1" name="A"/><teacher id="T2" firstname="B" lastname="C"/>
      <class id="C1" name="XI-A" teacherid="T1"/><group id="G0" classid="C1" entireclass="1"/><group id="G1" classid="C1" entireclass="0"/><group id="G2" classid="C1" entireclass="0"/>
      <lesson id="L1" classids="C1" subjectid="S1" periodspercard="1" periodsperweek="2.0" teacherids="T1" groupids="G1"/>
      <lesson id="L2" classids="C1" subjectid="S2" periodspercard="1" periodsperweek="2.0" teacherids="T2" groupids="G2"/>
      <lesson id="L3" classids="C1" subjectid="S1" periodspercard="2" periodsperweek="2.0" teacherids="T1" groupids="G0"/>
      ${card('L1', 1, '100000')}${card('L1', 2, '010000')}${card('L2', 1, '100000')}${card('L2', 2, '010000')}</timetable>`);
    expect(d.subjects).toEqual(['Phy & Lab', 'Acc']);
    expect(d.teachers).toEqual(['A', 'B C']);
    expect(d.classTeachers).toEqual({ 0: 0 });
    expect(d.lessons).toHaveLength(2);
    expect(d.lessons[0].parts).toHaveLength(2);
    expect(d.lessons[1]).toMatchObject({ perWeek: 2, doubles: 1 });
    expect(() => mod.exports.parseAscRoz(new Uint8Array(500))).toThrow(/XML/);
    expect(mod.exports.sameKey('Ms. Neetu  Tyagi')).toBe(mod.exports.sameKey('neetu tyagi'));
  });
});
