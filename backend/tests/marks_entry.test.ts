/**
 * Marks Entry end to end: who may enter what (admin, class teacher, subject teacher),
 * values (whole / .5 / AB, up to max), all-or-nothing saves, lock, Exam Setup freeze,
 * term data, Excel download / upload, status and change log.
 */
import request from 'supertest';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { feePool } from '../src/modules/fees/fee.lib';
import { env } from '../src/config/env.config';

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const ids: Record<string, any> = {};
const T: Record<string, string> = {};
const q1 = async (sql: string, params: any[] = []) => (await pool.query(sql, params)).rows[0];
const call = (who: string, method: 'get' | 'post' | 'put', url: string, body?: any) => {
  const r = request(app)[method](url).set('Authorization', `Bearer ${T[who]}`);
  return body !== undefined ? r.send(body) : r;
};
const st = async (p: any, status: number) => {
  const r = await p;
  if (r.status !== status) throw new Error(`Expected ${status}, got ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body.data !== undefined ? r.body.data : r.body;
};
const tok = (userId: string, roles: string[]) => jwt.sign({ userId, schoolId: ids.school, identifier: 'x', email: null, roles, profileId: null, wingId: null, classId: null, sectionId: null }, env.JWT_SECRET, { expiresIn: '1h' });

async function user(name: string, role: string) {
  const u = await q1(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [ids.school, `${name}_${RUN}`.toLowerCase()]);
  await pool.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name = $2`, [u.id, role]);
  return u.id as string;
}
async function staff(name: string) {
  const uid = await user(name, 'TEACHER');
  const s = await q1(`INSERT INTO staff_profiles (user_id, employee_code, first_name, last_name) VALUES ($1,$2,$3,'Teacher') RETURNING id`, [uid, `E${name}${RUN}`, name]);
  return { uid, staffId: s.id as string };
}

const S = { t1: 'term_one', pt: 'test_pt', hy: 'test_hy', maths: 'sub_maths', eng: 'sub_eng', art: 'sub_art', dis: 'sub_dis' };
const structure = (over: { ptMax?: number; dropHy?: boolean; extraTest?: boolean; mathsSkipPt?: boolean } = {}) => ({
  terms: [{
    key: S.t1, name: 'Term I', weight: 100, attendance: { mode: 'MANUAL', from: null, to: null },
    tests: [
      { key: S.pt, name: 'PT-I', maxMarks: over.ptMax ?? 20 },
      ...(over.dropHy ? [] : [{ key: S.hy, name: 'Half Yearly', maxMarks: 80 }]),
      ...(over.extraTest ? [{ key: 'test_nb', name: 'Notebook', maxMarks: 5 }] : []),
    ],
    columns: [{ key: 'col_pt', label: 'PT', outOf: 20, method: 'AS_IS', tests: [S.pt] }],
  }],
  subjects: [
    { key: S.maths, subjectId: ids.maths, name: 'Maths', kind: 'SCHOLASTIC', skipTests: over.mathsSkipPt ? [S.pt] : [] },
    { key: S.eng, subjectId: ids.eng, name: 'English', kind: 'SCHOLASTIC', skipTests: [] },
    { key: S.art, subjectId: null, name: 'Art Craft', kind: 'SCHOLASTIC', skipTests: [S.hy].filter(() => !over.dropHy) },
    { key: S.dis, subjectId: null, name: 'Discipline', kind: 'CO_SCHOLASTIC', skipTests: [] },
  ],
  reportTypes: [{ key: 'rep_mid', title: 'Mid Term', terms: [S.t1], showFinal: false }],
  final: { method: 'AVERAGE', label: 'Overall' },
});

beforeAll(async () => {
  ids.school = (await q1(`INSERT INTO schools (name, code) VALUES ($1,$2) RETURNING id`, [`ME ${RUN}`, `ME${RUN}`])).id;
  ids.session = (await q1(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1,'2026-2027','2026-04-01','2027-03-31',TRUE) RETURNING id`, [ids.school])).id;
  const wing = await q1(`INSERT INTO wings (school_id, name) VALUES ($1,'W') RETURNING id`, [ids.school]);
  ids.c5 = (await q1(`INSERT INTO classes (school_id, wing_id, name) VALUES ($1,$2,'Class 5') RETURNING id`, [ids.school, wing.id])).id;
  ids.c5a = (await q1(`INSERT INTO sections (class_id, name) VALUES ($1,'A') RETURNING id`, [ids.c5])).id;
  ids.c5b = (await q1(`INSERT INTO sections (class_id, name) VALUES ($1,'B') RETURNING id`, [ids.c5])).id;
  ids.maths = (await q1(`INSERT INTO subjects (school_id, name, code) VALUES ($1,'Maths',$2) RETURNING id`, [ids.school, `M${RUN}`])).id;
  ids.eng = (await q1(`INSERT INTO subjects (school_id, name, code) VALUES ($1,'English',$2) RETURNING id`, [ids.school, `E${RUN}`])).id;
  T.admin = tok(await user('admin', 'ADMIN'), ['ADMIN']);
  const ct = await staff('ct'); T.ct = tok(ct.uid, ['TEACHER']);
  await pool.query(`INSERT INTO staff_assignments (staff_id, class_id, section_id, assignment_type) VALUES ($1,$2,$3,'CLASS_TEACHER')`, [ct.staffId, ids.c5, ids.c5a]);
  const mt = await staff('mt'); T.mt = tok(mt.uid, ['TEACHER']);
  await pool.query(`INSERT INTO teacher_subject_allocations (staff_id, class_id, section_id, subject_id, academic_year_id) VALUES ($1,$2,$3,$4,$5)`, [mt.staffId, ids.c5, ids.c5a, ids.maths, ids.session]);
  const other = await staff('other'); T.other = tok(other.uid, ['TEACHER']);
  ids.c1 = (await q1(`INSERT INTO classes (school_id, wing_id, name) VALUES ($1,$2,'Class 1') RETURNING id`, [ids.school, wing.id])).id;
  ids.c1a = (await q1(`INSERT INTO sections (class_id, name) VALUES ($1,'A') RETURNING id`, [ids.c1])).id;
  const noSetup = await staff('no_setup'); T.noSetup = tok(noSetup.uid, ['TEACHER']);
  await pool.query(
    `INSERT INTO teacher_subject_allocations (staff_id, class_id, section_id, subject_id, academic_year_id) VALUES ($1,$2,$3,$4,$5)`,
    [noSetup.staffId, ids.c1, ids.c1a, ids.maths, ids.session],
  );

  // students: 3 in 5-A (one left with TC), 1 in 5-B
  const admit = async (adm: string, name: string, sec: string) => (await st(call('admin', 'post', '/api/v1/admin/students', {
    admission_number: `${adm}${RUN}`, first_name: name, last_name: 'K', class_id: ids.c5, section_id: sec, roll_number: adm.slice(-1),
  }), 201)).id;
  ids.s1 = await admit('A1', 'Aman', ids.c5a);
  ids.s2 = await admit('A2', 'Bela', ids.c5a);
  ids.s3 = await admit('A3', 'Chirag', ids.c5a);
  ids.s4 = await admit('B1', 'Dev', ids.c5b);
  await pool.query(`UPDATE fee_enrollments SET exit_status = 'TC' WHERE student_id = $1`, [ids.s3]);

  const g = await st(call('admin', 'post', '/api/v1/exam-setup/groups', { sessionId: ids.session, name: 'Primary', template: 'EMPTY', classIds: [ids.c5] }), 201);
  ids.group = g.id; ids.sch = g.scholastic_scale_id; ids.co = g.co_scholastic_scale_id;
  await st(call('admin', 'put', `/api/v1/exam-setup/groups/${ids.group}`, { name: 'Primary', classIds: [ids.c5], scholasticScaleId: ids.sch, coScholasticScaleId: ids.co, structure: structure() }), 200);
});
afterAll(async () => { await feePool.end(); await pool.end(); });

const M = '/api/v1/marks';
const sheetUrl = (sec: string, test = S.pt, subjectId?: string) =>
  `${M}/sheet?sessionId=${ids.session}&classId=${ids.c5}&sectionId=${sec}&testKey=${test}${subjectId ? `&subjectId=${subjectId}` : ''}`;
const save = (who: string, entries: any[], sec = ids.c5a, test = S.pt, subjectId?: string) =>
  call(who, 'put', `${M}/sheet`, { sessionId: ids.session, classId: ids.c5, sectionId: sec, testKey: test, ...(subjectId ? { subjectId } : {}), entries });
const setup = (s: any, classIds = [ids.c5]) => call('admin', 'put', `/api/v1/exam-setup/groups/${ids.group}`, { name: 'Primary', classIds, scholasticScaleId: ids.sch, coScholasticScaleId: ids.co, structure: s });

describe('Marks Entry', () => {
  it('context: admin sees every section; teachers only theirs; others nothing', async () => {
    const a = await st(call('admin', 'get', `${M}/context`), 200);
    expect(a.sessionId).toBe(ids.session);
    expect(a.classes[0].sections.map((s: any) => s.name)).toEqual(['A', 'B']);
    expect(a.classes[0].terms[0].tests.map((t: any) => [t.name, t.maxMarks])).toEqual([['PT-I', 20], ['Half Yearly', 80]]);
    const ct = await st(call('ct', 'get', `${M}/context`), 200);
    expect(ct.classes[0].sections).toEqual([expect.objectContaining({ id: ids.c5a, name: 'A', role: 'CLASS_TEACHER' })]);
    const mt = await st(call('mt', 'get', `${M}/context`), 200);
    expect(mt.classes[0].sections[0].role).toBe('SUBJECT_TEACHER');
    expect(mt.classes[0].sections[0].subjectIdsByTest[S.pt]).toEqual([ids.maths]);
    expect((await st(call('other', 'get', `${M}/context`), 200)).classes).toEqual([]);
    await st(call('other', 'get', sheetUrl(ids.c5a)), 403);
  });

  it('context includes allocated sections without Exam Setup and marks them unconfigured', async () => {
    const context = await st(call('noSetup', 'get', `${M}/context`), 200);
    expect(context.classes).toEqual([expect.objectContaining({
      id: ids.c1,
      configured: false,
      groupId: null,
      terms: [],
      sections: [{ id: ids.c1a, name: 'A', role: 'SUBJECT_TEACHER', subjectIdsByTest: {} }],
    })]);
    const blocked = await st(call('noSetup', 'get', `${M}/sheet?sessionId=${ids.session}&classId=${ids.c1}&sectionId=${ids.c1a}&testKey=${S.pt}`), 400);
    expect(blocked.code).toBe('NO_EXAM_SETUP');
  });

  it('sheet: active students only; subject teacher sees only their subject; skipped tests hidden', async () => {
    const a = await st(call('admin', 'get', sheetUrl(ids.c5a)), 200);
    expect(a.configured).toBe(true);
    expect(a.canEdit).toBe(true);
    expect(a.reason).toBeNull();
    expect(a.students.map((s: any) => s.name)).toEqual(['Aman K', 'Bela K']); // Chirag has a TC
    expect(a.subjects.map((s: any) => s.name)).toEqual(['Maths', 'English', 'Art Craft']); // Discipline is co-scholastic
    expect((await st(call('admin', 'get', sheetUrl(ids.c5a, S.hy)), 200)).subjects.map((s: any) => s.name)).toEqual(['Maths', 'English']);
    const m = await st(call('mt', 'get', sheetUrl(ids.c5a)), 200);
    expect(m.subjects).toEqual([{ key: S.maths, name: 'Maths', editable: true }]);
    expect((await st(call('mt', 'get', sheetUrl(ids.c5a, S.pt, ids.maths)), 200)).subjects).toEqual(m.subjects);
    const wrongSubject = await st(call('mt', 'get', sheetUrl(ids.c5a, S.pt, ids.eng)), 200);
    expect(wrongSubject.subjects).toEqual([]);
    expect(wrongSubject.canEdit).toBe(false);
    expect(wrongSubject.status).toContainEqual(expect.objectContaining({ code: 'NO_SUBJECT_ALLOCATION' }));
    const rejected = await st(save('mt', [{ studentId: ids.s1, subjectKey: S.maths, value: 10 }], ids.c5a, S.pt, ids.eng), 400);
    expect(rejected.code).toBe('NO_SUBJECT_ALLOCATION');
  });

  it('subject teachers can match a custom exam subject to their allocation by normalized name', async () => {
    const config = structure();
    config.subjects = config.subjects.map((subject) => subject.key === S.maths
      ? { ...subject, subjectId: null, name: '  mAtHs  ' }
      : subject);
    await st(setup(config), 200);
    try {
      const sheet = await st(call('mt', 'get', sheetUrl(ids.c5a)), 200);
      expect(sheet.subjects).toContainEqual({ key: S.maths, name: 'mAtHs', editable: true });
      const selectedSheet = await st(call('mt', 'get', sheetUrl(ids.c5a, S.pt, ids.maths)), 200);
      expect(selectedSheet.subjects).toEqual([{ key: S.maths, name: 'mAtHs', editable: true }]);
      await st(save('mt', [{ studentId: ids.s1, subjectKey: S.maths, value: 10 }], ids.c5a, S.pt, ids.maths), 200);
    } finally {
      await pool.query(
        'DELETE FROM exam_marks WHERE session_id = $1 AND student_id = $2 AND test_key = $3',
        [ids.session, ids.s1, S.pt]
      );
      await st(setup(structure()), 200);
    }
  });

  it('sheet reports when the selected session has no active student enrollments', async () => {
    const enrollments = await pool.query(
      `SELECT id FROM fee_enrollments WHERE session_id = $1 AND class_id = $2 AND section_id = $3 AND exit_status IS NULL`,
      [ids.session, ids.c5, ids.c5a]
    );
    const enrollmentIds = enrollments.rows.map((row: any) => row.id);
    await pool.query(`UPDATE fee_enrollments SET exit_status = 'LEFT' WHERE id = ANY($1::bigint[])`, [enrollmentIds]);
    try {
      const sheet = await st(call('admin', 'get', sheetUrl(ids.c5a)), 200);
      expect(sheet.students).toEqual([]);
      expect(sheet.canEdit).toBe(false);
      expect(sheet.reason).toContain('No active student enrollments');
      expect(sheet.status).toContainEqual(expect.objectContaining({ code: 'NO_ACTIVE_STUDENTS' }));
      const blocked = await st(save('admin', []), 400);
      expect(blocked.code).toBe('NO_ACTIVE_STUDENTS');
    } finally {
      await pool.query(`UPDATE fee_enrollments SET exit_status = NULL WHERE id = ANY($1::bigint[])`, [enrollmentIds]);
    }
  });

  it('values: whole, .5, max, AB; anything else rejects the whole save', async () => {
    const bad = await st(save('admin', [
      { studentId: ids.s1, subjectKey: S.maths, value: 17 },
      { studentId: ids.s2, subjectKey: S.maths, value: 21 },
      { studentId: ids.s1, subjectKey: S.eng, value: '17.25' },
      { studentId: ids.s2, subjectKey: S.eng, value: 'x' },
      { studentId: ids.s1, subjectKey: S.art, value: '-1' },
      { studentId: ids.s3, subjectKey: S.maths, value: 5 },
    ]), 400);
    expect(bad.error).toContain('Nothing was saved: 5 cells have a problem');
    expect(bad.error).toContain('21 is more than the maximum 20');
    expect(bad.error).toContain('whole or .5 only');
    expect((await q1(`SELECT count(*)::int AS n FROM exam_marks WHERE session_id = $1`, [ids.session])).n).toBe(0);
    const r = await st(save('admin', [
      { studentId: ids.s1, subjectKey: S.maths, value: 15 }, { studentId: ids.s2, subjectKey: S.maths, value: '17.5' },
      { studentId: ids.s1, subjectKey: S.eng, value: 'ab' }, { studentId: ids.s2, subjectKey: S.eng, value: 20 },
      { studentId: ids.s1, subjectKey: S.art, value: 0 },
    ]), 200);
    expect(r.changed).toBe(5);
    expect(r).toMatchObject({ configured: true, locked: false, canEdit: true, reason: null });
    const s = await st(call('admin', 'get', sheetUrl(ids.c5a)), 200);
    expect(s.marks[ids.s1]).toEqual({ [S.maths]: 15, [S.eng]: 'AB', [S.art]: 0 });
    expect(s.marks[ids.s2]).toEqual({ [S.maths]: 17.5, [S.eng]: 20 });
    // unchanged values are not counted; blank clears
    expect((await st(save('admin', [{ studentId: ids.s1, subjectKey: S.maths, value: 15 }, { studentId: ids.s1, subjectKey: S.art, value: null }]), 200)).changed).toBe(1);
  });

  it('permissions: subject teacher only their subject and section; class teacher all subjects of own section', async () => {
    await st(save('mt', [{ studentId: ids.s1, subjectKey: S.maths, value: 16 }]), 200);
    expect((await st(save('mt', [{ studentId: ids.s1, subjectKey: S.eng, value: 10 }]), 400)).error).toContain('not in this test');
    await st(call('mt', 'get', sheetUrl(ids.c5b)), 403);
    await st(save('ct', [{ studentId: ids.s1, subjectKey: S.art, value: 12 }]), 200); // custom subject: class teacher may
    await st(save('ct', [{ studentId: ids.s4, subjectKey: S.maths, value: 12 }], ids.c5b), 403);
  });

  it('lock: only the admin locks; nobody saves while locked; unlock opens it again', async () => {
    await st(call('mt', 'post', `${M}/lock`, { sessionId: ids.session, classId: ids.c5, testKey: S.pt, locked: true }), 403);
    await st(call('admin', 'post', `${M}/lock`, { sessionId: ids.session, classId: ids.c5, testKey: S.pt, locked: true }), 200);
    expect((await st(save('mt', [{ studentId: ids.s1, subjectKey: S.maths, value: 18 }]), 423)).error).toContain('PT-I is locked');
    await st(save('admin', [{ studentId: ids.s1, subjectKey: S.maths, value: 18 }]), 423);
    const lockedSheet = await st(call('mt', 'get', sheetUrl(ids.c5a)), 200);
    expect(lockedSheet.locked).toBeTruthy();
    expect(lockedSheet.canEdit).toBe(false);
    expect(lockedSheet.reason).toContain('is locked');
    expect(lockedSheet.status).toContainEqual(expect.objectContaining({ code: 'LOCKED' }));
    await st(save('mt', [{ studentId: ids.s1, subjectKey: S.maths, value: 18 }], ids.c5a, S.hy), 200); // other test open
    await st(call('admin', 'post', `${M}/lock`, { sessionId: ids.session, classId: ids.c5, testKey: S.pt, locked: false }), 200);
    await st(save('mt', [{ studentId: ids.s1, subjectKey: S.maths, value: 18 }]), 200);
  });

  it('Exam Setup is frozen where marks exist; renaming and adding still work', async () => {
    expect((await st(setup(structure({ ptMax: 25 })), 400)).error).toContain('Max marks of PT-I cannot change from 20');
    expect((await st(setup(structure({ dropHy: true })), 400)).error).toContain('Half Yearly cannot be removed');
    expect((await st(setup(structure({ mathsSkipPt: true })), 400)).error).toContain('Maths cannot skip PT-I');
    expect((await st(setup(structure(), []), 400)).error).toContain('Class 5 cannot be taken out of this group');
    await st(setup(structure({ extraTest: true })), 200);
    const del = await request(app).delete(`/api/v1/exam-setup/groups/${ids.group}`).set('Authorization', `Bearer ${T.admin}`);
    expect(del.status).toBe(400);
    expect(del.body.error).toContain('cannot be deleted');
  });

  it('term data: class teacher and admin enter attendance, remark and co-scholastic grade; checks apply', async () => {
    const url = `${M}/term?sessionId=${ids.session}&classId=${ids.c5}&sectionId=${ids.c5a}&termKey=${S.t1}`;
    const t = await st(call('ct', 'get', url), 200);
    expect(t.canEdit).toBe(true);
    expect(t.coSubjects.map((s: any) => s.name)).toEqual(['Discipline']);
    expect(t.grades.map((g: any) => g.grade)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect((await st(call('mt', 'get', url), 200)).canEdit).toBe(false);
    const body = (entries: any[]) => ({ sessionId: ids.session, classId: ids.c5, sectionId: ids.c5a, termKey: S.t1, entries });
    await st(call('mt', 'put', `${M}/term`, body([{ studentId: ids.s1, daysPresent: 90, workingDays: 100, remark: '', grades: {} }])), 403);
    expect((await st(call('ct', 'put', `${M}/term`, body([{ studentId: ids.s1, daysPresent: 101, workingDays: 100, remark: '', grades: { [S.dis]: 'Z' } }])), 400)).error)
      .toContain('days present is more than working days');
    await st(call('ct', 'put', `${M}/term`, body([{ studentId: ids.s1, daysPresent: 95.5, workingDays: 100, remark: 'Good work', grades: { [S.dis]: 'A' } }])), 200);
    const after = await st(call('admin', 'get', url), 200);
    expect(after.data[ids.s1]).toEqual({ daysPresent: 95.5, workingDays: 100, remark: 'Good work', grades: { [S.dis]: 'A' } });
    // co-scholastic subject with grades cannot be removed from Exam Setup
    const s = structure({ extraTest: true });
    s.subjects = s.subjects.filter((x) => x.key !== S.dis);
    expect((await st(setup(s), 400)).error).toContain('Discipline cannot be removed: grades are entered');
  });

  it('Excel: download, fill, upload; wrong value or wrong file rejects everything', async () => {
    const q = `sessionId=${ids.session}&classId=${ids.c5}&sectionId=${ids.c5a}&testKey=${S.hy}`;
    const bin = (r: any, cb: any) => { const d: Buffer[] = []; r.on('data', (x: Buffer) => d.push(x)); r.on('end', () => cb(null, Buffer.concat(d))); };
    const dl = await request(app).get(`${M}/excel?${q}`).set('Authorization', `Bearer ${T.mt}`).buffer(true).parse(bin);
    expect(dl.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(dl.body);
    const ws = wb.getWorksheet('Marks')!;
    expect(ws.getRow(3).values).toEqual([undefined, 'Adm No', 'Roll No', 'Student Name', 'Maths (max 80)']); // subject teacher: own subject only
    expect(ws.getCell(4, 4).value).toBe(18); // saved earlier
    ws.getCell(4, 4).value = 70; ws.getCell(5, 4).value = 'AB';
    const up = (buf: Buffer, who = 'mt', qs = q) => {
      const r = request(app).post(`${M}/excel`).set('Authorization', `Bearer ${T[who]}`);
      for (const [k, v] of new URLSearchParams(qs)) r.field(k, v);
      return r.attach('file', buf, 'marks.xlsx');
    };
    const good = Buffer.from(await wb.xlsx.writeBuffer());
    ws.getCell(5, 4).value = 81;
    const bad = Buffer.from(await wb.xlsx.writeBuffer());
    const r1 = await up(bad);
    expect(r1.status).toBe(400);
    expect(r1.body.error).toContain('Row 5');
    expect(r1.body.error).toContain('more than the maximum 80');
    const wrongFile = await up(good, 'admin', `sessionId=${ids.session}&classId=${ids.c5}&sectionId=${ids.c5a}&testKey=${S.pt}`);
    expect(wrongFile.status).toBe(400);
    expect(wrongFile.body.error).toContain('another class, section or test');
    const r2 = await up(good);
    expect(r2.status).toBe(200);
    expect(r2.body.data.changed).toBe(2);
    const s = await st(call('admin', 'get', sheetUrl(ids.c5a, S.hy)), 200);
    expect([s.marks[ids.s1][S.maths], s.marks[ids.s2][S.maths]]).toEqual([70, 'AB']);
  });

  it('status and change log', async () => {
    const s = await st(call('admin', 'get', `${M}/status?sessionId=${ids.session}`), 200);
    const a = s.find((x: any) => x.sectionId === ids.c5a);
    expect(a.students).toBe(2);
    const pt = a.tests.find((t: any) => t.key === S.pt);
    expect([pt.expected, pt.locked]).toEqual([6, false]); // 2 students x 3 subjects
    expect(pt.filled).toBe(5);
    const mt = await st(call('mt', 'get', `${M}/status?sessionId=${ids.session}`), 200);
    expect(mt.map((x: any) => x.sectionName)).toEqual(['A']);
    const logs = await st(call('admin', 'get', `${M}/logs?sessionId=${ids.session}&classId=${ids.c5}`), 200);
    const msgs = logs.map((l: any) => l.message);
    expect(msgs).toContain(`Aman K (A1${RUN}) · Maths · PT-I: 15 → 16`);
    expect(logs.map((l: any) => l.action)).toEqual(expect.arrayContaining(['MARKS', 'LOCK', 'UNLOCK', 'TERM', 'IMPORT']));
  });
});
