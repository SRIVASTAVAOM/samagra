/**
 * Role-based access with the four roles of the platform (SUPER_ADMIN, ADMIN, TEACHER, STUDENT)
 * and the student's own-record scope. Uses the demo logins made by the seed.
 */
import request from 'supertest';
import app from '../src/app';
import { pool } from '../src/config/db.config';

const login = async (identifier: string) => {
  const r = await request(app).post('/api/v1/auth/login').send({ identifier, password: 'Password@123' });
  if (r.status !== 200) throw new Error(`Login of ${identifier} failed: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.data as { token: string; user: { profileId: string } };
};

describe('Role-Based Authorization & Scope Tests', () => {
  const tok: Record<string, string> = {};
  let studentProfileId = '';

  beforeAll(async () => {
    const s = await login('student1');
    tok.student = s.token;
    studentProfileId = s.user.profileId;
    tok.teacher = (await login('teacher1')).token;
    tok.admin = (await login('management1')).token;
    tok.superAdmin = (await login('superadmin')).token;
  });

  const zone = (z: string, who: string) => request(app).get(`/api/v1/test-rbac/${z}`).set('Authorization', `Bearer ${tok[who]}`);

  describe('Role-Based Restrictions (Cross-Role Protection)', () => {
    it.each([
      ['student-zone', 'student'], ['teacher-zone', 'teacher'], ['admin-zone', 'admin'], ['super-admin-zone', 'superAdmin'],
    ])('%s opens for its own role (%s)', async (z, who) => {
      const res = await zone(z, who);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it.each([
      ['admin-zone', 'student'], ['admin-zone', 'teacher'], ['teacher-zone', 'student'], ['student-zone', 'teacher'],
      ['super-admin-zone', 'admin'], ['super-admin-zone', 'teacher'],
    ])('%s is refused to %s with 403 Forbidden', async (z, who) => {
      const res = await zone(z, who);
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toContain('Forbidden');
    });

    it('rejects a request without a token with 401', async () => {
      const res = await request(app).get('/api/v1/test-rbac/admin-zone');
      expect(res.status).toBe(401);
    });
  });

  describe('Resource-Level Scope Enforcement', () => {
    it('Student CAN access their own student profile ID', async () => {
      const res = await request(app)
        .get(`/api/v1/test-rbac/student-profile/${studentProfileId}`)
        .set('Authorization', `Bearer ${tok.student}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('Student CANNOT access another student profile ID (returns 403 Forbidden)', async () => {
      const res = await request(app)
        .get('/api/v1/test-rbac/student-profile/00000000-0000-0000-0000-000000000088')
        .set('Authorization', `Bearer ${tok.student}`);
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toContain('Students can only access their own records');
    });
  });
});

describe('Fresh data on every open', () => {
  it('API answers are never cached by the browser', async () => {
    const res = await request(app).get('/api/v1/auth/me');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers.etag).toBeUndefined();
  });
});

describe('School branding for teachers', () => {
  it('a teacher can read the school branding but not change it', async () => {
    const t = await request(app).post('/api/v1/auth/login').send({ identifier: 'teacher1', password: 'Password@123' });
    const token = t.body.data.token;
    const get = await request(app).get('/api/v1/admin/tenant-config').set('Authorization', `Bearer ${token}`);
    expect(get.status).toBe(200);
    expect(get.body.data.name).toBeDefined();
    const patch = await request(app).patch('/api/v1/admin/tenant-config').set('Authorization', `Bearer ${token}`).send({ name: 'Hacked' });
    expect(patch.status).toBe(403);
    const s = await request(app).post('/api/v1/auth/login').send({ identifier: 'student1', password: 'Password@123' });
    const sg = await request(app).get('/api/v1/admin/tenant-config').set('Authorization', `Bearer ${s.body.data.token}`);
    expect(sg.status).toBe(403);
  });
});

afterAll(async () => {
  await pool.end();
});
