/**
 * Exam Setup masters: grading scales, class groups and structure rules,
 * signatures, remarks bank, copy to next session, school isolation.
 */
import request from 'supertest';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { feePool } from '../src/modules/fees/fee.lib';
import { env } from '../src/config/env.config';

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const ids: Record<string, any> = {};
const q = (sql: string, p: unknown[] = []) => pool.query(sql, p).then((r) => r.rows);
const call = (t: string, m: 'get' | 'post' | 'put' | 'delete', url: string, body?: any) => {
  const r = request(app)[m](`/api/v1/exam-setup${url}`).set('Authorization', `Bearer ${t}`);
  return body !== undefined ? r.send(body) : r;
};
const ok = async (p: any, status = 200) => { const r = await p; if (r.status !== status) throw new Error(`${r.status}: ${JSON.stringify(r.body)}`); return r.body.data; };
const fails = async (p: any, status: number, msg?: RegExp) => {
  const r = await p; if (r.status !== status) throw new Error(`Expected ${status}, got ${r.status}: ${JSON.stringify(r.body)}`);
  if (msg) expect(r.body.error).toMatch(msg);
  return r.body;
};

async function school(tag: string) {
  const [s] = await q(`INSERT INTO schools (name, code) VALUES ($1,$2) RETURNING id`, [`Exam ${tag} ${RUN}`, `EX${tag}${RUN}`]);
  const [w] = await q(`INSERT INTO wings (school_id, name) VALUES ($1,'Main') RETURNING id`, [s.id]);
  const [y1] = await q(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1,'2026-2027','2026-04-01','2027-03-31',TRUE) RETURNING id`, [s.id]);
  const [y2] = await q(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1,'2027-2028','2027-04-01','2028-03-31',FALSE) RETURNING id`, [s.id]);
  const [a] = await q(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [s.id, `ex${tag}_${RUN}`.toLowerCase()]);
  await q(`INSERT INTO user_roles (user_id, role_id) VALUES ($1,(SELECT id FROM roles WHERE name = 'ADMIN'))`, [a.id]);
  const cls: Record<string, any> = {};
  for (const n of ['Class 6', 'Class 7', 'Class 8', 'Class 9']) {
    const [c] = await q(`INSERT INTO classes (school_id, wing_id, name) VALUES ($1,$2,$3) RETURNING id`, [s.id, w.id, n]);
    const [sec] = await q(`INSERT INTO sections (class_id, name) VALUES ($1,'A') RETURNING id`, [c.id]);
    cls[n] = { id: c.id, sec: sec.id };
  }
  for (const [n, code] of [['English', 'ENG'], ['Hindi', 'HIN'], ['Mathematics', 'MAT'], ['Science', 'SCI'], ['Social Science', 'SST'], ['Computer', 'COMP'], ['Sanskrit', 'SKT']]) {
    await q(`INSERT INTO subjects (school_id, name, code) VALUES ($1,$2,$3)`, [s.id, n, code]);
  }
  const [doc] = await q(`INSERT INTO document_assets (school_id, kind, file_name, mime_type, size_bytes, data) VALUES ($1,'SIGNATURE','p.png','image/png',1,'x') RETURNING id`, [s.id]);
  return { id: s.id, y1: y1.id, y2: y2.id, cls, sig: Number(doc.id),
    token: jwt.sign({ userId: a.id, schoolId: s.id, identifier: 'x', email: null, roles: ['ADMIN'], profileId: null, wingId: null, classId: null, sectionId: null }, env.JWT_SECRET, { expiresIn: '1h' }) };
}

beforeAll(async () => { ids.A = await school('A'); ids.B = await school('B'); });
afterAll(async () => { await feePool.end(); await pool.end(); });

describe('Grading scales', () => {
  it('creates the CBSE scales on first use', async () => {
    const c = await ok(call(ids.A.token, 'get', '/context'));
    expect(c.scales.map((s: any) => s.name).sort()).toEqual(['CBSE 5-point (Co-Scholastic)', 'CBSE 8-point (Scholastic)']);
    ids.sch = c.scales.find((s: any) => s.kind === 'SCHOLASTIC');
    expect(ids.sch.bands.map((b: any) => b.grade)).toEqual(['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D', 'E']);
  });

  it('rejects overlapping, gapped and duplicate bands', async () => {
    const T = ids.A.token;
    await fails(call(T, 'post', '/scales', { name: 'X', kind: 'SCHOLASTIC', bands: [{ grade: 'A', min: 50, max: 100 }, { grade: 'B', min: 0, max: 50 }] }), 400, /overlap/);
    await fails(call(T, 'post', '/scales', { name: 'X', kind: 'SCHOLASTIC', bands: [{ grade: 'A', min: 50, max: 100 }, { grade: 'B', min: 10, max: 49 }] }), 400, /0 to 100/);
    await fails(call(T, 'post', '/scales', { name: 'X', kind: 'CO_SCHOLASTIC', bands: [{ grade: 'A' }, { grade: 'a' }] }), 400, /twice/);
    const s = await ok(call(T, 'post', '/scales', { name: '3-point', kind: 'CO_SCHOLASTIC', bands: [{ grade: 'A', description: 'Good' }, { grade: 'B' }, { grade: 'C' }] }), 201);
    ids.co3 = s.id;
    await fails(call(T, 'post', '/scales', { name: '3-POINT', kind: 'CO_SCHOLASTIC', bands: [{ grade: 'A' }] }), 409);
  });
});

describe('Class groups', () => {
  it('creates a group from the CBSE template with the school subjects', async () => {
    const T = ids.A.token;
    const g = await ok(call(T, 'post', '/groups', { sessionId: ids.A.y1, name: 'VI - VIII', template: 'CBSE', classIds: [ids.A.cls['Class 6'].id, ids.A.cls['Class 7'].id] }), 201);
    ids.g = g;
    expect(g.structure.terms.map((t: any) => t.name)).toEqual(['Term I', 'Term II']);
    expect(g.structure.terms[0].columns.map((c: any) => `${c.label} (${c.outOf})`)).toEqual(['Periodic Test (10)', 'Note Book (5)', 'Subject Enrichment (5)', 'Half Yearly Exam (80)']);
    expect(g.structure.subjects.filter((s: any) => s.kind === 'SCHOLASTIC').map((s: any) => s.name)).toEqual(['English', 'Hindi', 'Mathematics', 'Science', 'Social Science', 'Computer']);
    expect(g.structure.subjects.filter((s: any) => s.kind === 'CO_SCHOLASTIC').length).toBe(4);
    expect(g.structure.reportTypes.map((r: any) => r.title)).toEqual(['Mid Term Progress Report', 'Annual Report']);
    expect(g.class_ids.length).toBe(2);
  });

  it('a class belongs to one group per session; names are unique', async () => {
    const T = ids.A.token;
    await fails(call(T, 'post', '/groups', { sessionId: ids.A.y1, name: 'Other', classIds: [ids.A.cls['Class 7'].id] }), 400, /Class 7 is already in VI - VIII/);
    await fails(call(T, 'post', '/groups', { sessionId: ids.A.y1, name: 'vi - viii' }), 409);
    const g2 = await ok(call(T, 'post', '/groups', { sessionId: ids.A.y1, name: 'IX', template: 'EMPTY', classIds: [ids.A.cls['Class 9'].id] }), 201);
    ids.g2 = g2;
  });

  it('validates the structure', async () => {
    const T = ids.A.token;
    const base = { name: ids.g.name, classIds: ids.g.class_ids, scholasticScaleId: Number(ids.sch.id), coScholasticScaleId: null };
    const s = JSON.parse(JSON.stringify(ids.g.structure));
    const t1 = s.terms[0], t2 = s.terms[1];
    const put = (structure: any, extra: any = {}) => call(T, 'put', `/groups/${ids.g.id}`, { ...base, ...extra, structure });

    // Best of with one test
    const a = JSON.parse(JSON.stringify(s)); a.terms[0].columns[0].method = 'BEST_OF';
    await fails(put(a), 400, /at least two tests/);
    // As it is with two tests
    const b = JSON.parse(JSON.stringify(s)); b.terms[0].columns[0].tests.push(t1.tests[1].key);
    await fails(put(b), 400, /exactly one test/);
    // Column using a test of another term
    const c = JSON.parse(JSON.stringify(s)); c.terms[0].columns[0].tests = [t2.tests[0].key];
    await fails(put(c), 400, /not in Term I/);
    // Weighted must total 100
    const d = JSON.parse(JSON.stringify(s)); d.final.method = 'WEIGHTED'; d.terms[0].weight = 40; d.terms[1].weight = 40;
    await fails(put(d), 400, /add up to 100/);
    // Auto attendance needs dates
    const e = JSON.parse(JSON.stringify(s)); e.terms[0].attendance = { mode: 'AUTO', from: null, to: null };
    await fails(put(e), 400, /attendance From and To/);
    // Duplicate subject
    const f = JSON.parse(JSON.stringify(s)); f.subjects.push({ ...f.subjects[0], key: 'dup_1' });
    await fails(put(f), 400, /twice/);
    // Wrong scale kind
    await fails(put(s, { scholasticScaleId: Number(ids.co3) }), 400, /scholastic scale/);
  });

  it('saves a valid structure: PT best of two converted to 10, weighted final, auto attendance', async () => {
    const T = ids.A.token;
    const s = JSON.parse(JSON.stringify(ids.g.structure));
    const t1 = s.terms[0];
    t1.tests[0] = { ...t1.tests[0], name: 'PT-I', maxMarks: 40 };
    t1.tests.splice(1, 0, { key: 'pt2_abc', name: 'PT-II', maxMarks: 40 });
    t1.columns[0] = { ...t1.columns[0], method: 'BEST_OF', tests: [t1.tests[0].key, 'pt2_abc'] };
    t1.attendance = { mode: 'AUTO', from: '2026-04-01', to: '2026-09-30' };
    s.final = { method: 'WEIGHTED', label: 'Overall' }; s.terms[0].weight = 40; s.terms[1].weight = 60;
    const comp = s.subjects.find((x: any) => x.name === 'Computer');
    comp.skipTests = [t1.tests.find((x: any) => x.name.startsWith('Notebook')).key];
    const g = await ok(call(T, 'put', `/groups/${ids.g.id}`, { name: 'VI - VIII', classIds: [...ids.g.class_ids, ids.A.cls['Class 8'].id], scholasticScaleId: Number(ids.sch.id), coScholasticScaleId: null, structure: s }));
    expect(g.structure.terms[0].columns[0].method).toBe('BEST_OF');
    expect(g.class_ids.length).toBe(3);
  });

  it('copies groups to the next session with new keys and cleared attendance dates', async () => {
    const T = ids.A.token;
    const r = await ok(call(T, 'post', '/groups/copy', { fromSessionId: ids.A.y1, toSessionId: ids.A.y2 }));
    expect(r).toEqual({ copied: 2, skipped: [] });
    const c = await ok(call(T, 'get', `/context?sessionId=${ids.A.y2}`));
    const g = c.groups.find((x: any) => x.name === 'VI - VIII');
    expect(g.class_ids.length).toBe(3);
    expect(g.structure.terms[0].attendance).toEqual({ mode: 'MANUAL', from: null, to: null });
    expect(g.structure.terms[0].tests[0].key).not.toBe(ids.g.structure.terms[0].tests[0].key);
    // Column still points at tests of its own term after re-keying
    const t1 = g.structure.terms[0];
    expect(t1.columns[0].tests.every((k: string) => t1.tests.some((x: any) => x.key === k))).toBe(true);
    expect((await ok(call(T, 'post', '/groups/copy', { fromSessionId: ids.A.y1, toSessionId: ids.A.y2 }))).skipped.length).toBe(2);
  });

  it('a scale in use cannot be deleted', async () => {
    await fails(call(ids.A.token, 'delete', `/scales/${ids.sch.id}`), 400, /used by class group/);
  });
});

describe('Signatures and remarks', () => {
  it('principal once, coordinators per class, class teacher per section', async () => {
    const T = ids.A.token;
    const p = await ok(call(T, 'post', '/signatures', { role: 'PRINCIPAL', name: 'Principal', assetId: ids.A.sig }), 201);
    await fails(call(T, 'post', '/signatures', { role: 'PRINCIPAL', name: 'Second', assetId: null }), 409);
    const c1 = await ok(call(T, 'post', '/signatures', { role: 'COORDINATOR', name: 'Middle Coordinator', assetId: null }), 201);
    const ct = await ok(call(T, 'post', '/signatures', { role: 'CLASS_TEACHER', name: 'Mrs. Sharma', assetId: ids.A.sig }), 201);
    await ok(call(T, 'put', '/signature-map', { role: 'COORDINATOR', classId: ids.A.cls['Class 6'].id, sectionId: null, signatureId: c1.id }));
    await fails(call(T, 'put', '/signature-map', { role: 'COORDINATOR', classId: ids.A.cls['Class 6'].id, sectionId: null, signatureId: ct.id }), 400, /coordinator signature/);
    await fails(call(T, 'put', '/signature-map', { role: 'CLASS_TEACHER', classId: ids.A.cls['Class 6'].id, sectionId: null, signatureId: ct.id }), 400, /section/);
    await ok(call(T, 'put', '/signature-map', { role: 'CLASS_TEACHER', classId: ids.A.cls['Class 6'].id, sectionId: ids.A.cls['Class 6'].sec, signatureId: ct.id }));
    const c = await ok(call(T, 'get', '/context'));
    expect(c.signatureMap.length).toBe(2);
    expect(Number(c.signatures.find((x: any) => x.id === p.id).asset_id)).toBe(ids.A.sig);
    // Another school's image cannot be used
    await fails(call(ids.B.token, 'post', '/signatures', { role: 'PRINCIPAL', name: 'P', assetId: ids.A.sig }), 400, /not found/);
  });

  it('remarks bank without duplicates', async () => {
    const T = ids.A.token;
    await ok(call(T, 'post', '/remarks', { text: 'Excellent performance. Keep it up.' }), 201);
    await fails(call(T, 'post', '/remarks', { text: 'excellent performance. keep it up.' }), 409);
    expect((await ok(call(T, 'get', '/context'))).remarks.length).toBe(1);
  });

  it('another school sees none of this', async () => {
    const c = await ok(call(ids.B.token, 'get', '/context'));
    expect([c.groups.length, c.signatures.length, c.remarks.length]).toEqual([0, 0, 0]);
    await fails(call(ids.B.token, 'put', `/groups/${ids.g.id}`, { name: 'x', classIds: [], scholasticScaleId: null, coScholasticScaleId: null, structure: ids.g.structure }), 404);
  });
});
