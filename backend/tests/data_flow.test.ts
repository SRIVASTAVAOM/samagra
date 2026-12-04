/**
 * Data reaches the other side: what the admin publishes is seen by students and teachers
 * the next time they open the screen, and only by those it is meant for.
 */
import request from 'supertest';
import app from '../src/app';
import { pool } from '../src/config/db.config';

const login = async (identifier: string) => {
  const r = await request(app).post('/api/v1/auth/login').send({ identifier, password: 'Password@123' });
  if (r.status !== 200) throw new Error(`Login of ${identifier} failed: ${r.status}`);
  return r.body.data as { token: string; user: { classId?: string } };
};

describe('Notices flow from admin to students and teachers', () => {
  const tok: Record<string, string> = {};
  let student1ClassId = '';
  const stamp = Date.now();

  beforeAll(async () => {
    const s = await login('student1');
    tok.student = s.token;
    student1ClassId = s.user.classId as string;
    tok.teacher = (await login('teacher1')).token;
    tok.admin = (await login('management1')).token;
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM notices WHERE title LIKE 'Flow test %'`);
    await pool.end();
  });

  const post = (body: object) => request(app).post('/api/v1/notices').set('Authorization', `Bearer ${tok.admin}`).send(body);
  const titles = async (who: 'student' | 'teacher') => {
    const r = await request(app).get(`/api/v1/notices/${who}`).set('Authorization', `Bearer ${tok[who]}`);
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    return (r.body.data as { title: string }[]).map((n) => n.title);
  };

  it('a notice for everyone is seen by the student and the teacher', async () => {
    const res = await post({ title: `Flow test all ${stamp}`, content: 'School closed tomorrow', target_role: 'ALL' });
    expect([200, 201]).toContain(res.status);
    expect(await titles('student')).toContain(`Flow test all ${stamp}`);
    expect(await titles('teacher')).toContain(`Flow test all ${stamp}`);
  });

  it('a notice for students of the student\'s own class reaches that student', async () => {
    const res = await post({ title: `Flow test class ${stamp}`, content: 'Bring your lab coat', target_role: 'STUDENT', target_class_id: student1ClassId });
    expect([200, 201]).toContain(res.status);
    expect(await titles('student')).toContain(`Flow test class ${stamp}`);
  });

  it('a notice for another class does not reach the student', async () => {
    const other = await pool.query(
      `SELECT c.id FROM classes c WHERE c.school_id = (SELECT school_id FROM classes WHERE id = $1) AND c.id <> $1 LIMIT 1`,
      [student1ClassId]);
    if (!other.rows.length) return; // the school has a single class
    const res = await post({ title: `Flow test other ${stamp}`, content: 'Not for you', target_role: 'STUDENT', target_class_id: other.rows[0].id });
    expect([200, 201]).toContain(res.status);
    expect(await titles('student')).not.toContain(`Flow test other ${stamp}`);
  });
});
