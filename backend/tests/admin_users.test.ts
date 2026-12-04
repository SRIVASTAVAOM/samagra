/**
 * Admin users with menu access: create with details + menus, server-side menu
 * guard, safety rules (self, last full admin, no over-granting), status,
 * password reset and change log.
 */
import request from 'supertest';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { feePool } from '../src/modules/fees/fee.lib';
import { env } from '../src/config/env.config';
import { clearAccessCache } from '../src/modules/admin_users/access.guard';

const RUN = crypto.randomBytes(3).toString('hex').toLowerCase();
const ids: Record<string, any> = {};
let schoolId = '';
const tok = (userId: string) => jwt.sign({ userId, schoolId, identifier: 'x', email: null, roles: ['ADMIN'], profileId: null, wingId: null, classId: null, sectionId: null }, env.JWT_SECRET, { expiresIn: '1h' });
const call = (t: string, method: 'get' | 'post' | 'put' | 'patch', url: string, body?: any) => {
  const r = request(app)[method](url).set('Authorization', `Bearer ${t}`);
  return body !== undefined ? r.send(body) : r;
};
const expectStatus = async (p: any, status: number) => {
  const r = await p;
  if (r.status !== status) throw new Error(`Expected ${status}, got ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body.data !== undefined ? r.body.data : r.body;
};
let ROOT = '';
const U = '/api/v1/admin-users';

beforeAll(async () => {
  schoolId = (await pool.query(`INSERT INTO schools (name, code) VALUES ($1,$2) RETURNING id`, [`AU ${RUN}`, `AU${RUN}`])).rows[0].id;
  await pool.query(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1,'2026-2027','2026-04-01','2027-03-31',TRUE)`, [schoolId]);
  ids.root = (await pool.query(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [schoolId, `root_${RUN}`])).rows[0].id;
  await pool.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1,(SELECT id FROM roles WHERE name = 'ADMIN'))`, [ids.root]);
  ROOT = tok(ids.root);
});
afterAll(async () => { await feePool.end(); await pool.end(); });

describe('Admin users and menu access', () => {
  it('lists the menu catalogue and my access (old admin = full access)', async () => {
    const menu = await expectStatus(call(ROOT, 'get', `${U}/menu`), 200);
    expect(menu.map((g: any) => g.title)).toContain('Fees');
    const mine = await expectStatus(call(ROOT, 'get', `${U}/me`), 200);
    expect(mine).toEqual({ fullAccess: true, menuAccess: [], canManageUsers: true });
  });

  it('creates an admin user with details and chosen menus; validates input and duplicates', async () => {
    const body = { fullName: 'Fee Clerk', designation: 'Accountant', mobile: `98${RUN.replace(/\D/g, '1').padEnd(8, '7').slice(0, 8)}`, email: `clerk_${RUN}@x.in`,
      username: `clerk_${RUN}`, password: 'Secret@123', fullAccess: false, menuAccess: ['/fees', '/fees/receipts', '/students/tc'] };
    ids.clerk = (await expectStatus(call(ROOT, 'post', U, body), 201)).id;
    await expectStatus(call(ROOT, 'post', U, body), 409);
    await expectStatus(call(ROOT, 'post', U, { ...body, username: `x_${RUN}`, email: '', mobile: '', menuAccess: [] }), 400);
    await expectStatus(call(ROOT, 'post', U, { ...body, username: `y_${RUN}`, email: '', mobile: '', menuAccess: ['/nope'] }), 400);
    await expectStatus(call(ROOT, 'post', U, { ...body, username: `z_${RUN}`, email: '', mobile: '', password: 'short' }), 400);
    const list = await expectStatus(call(ROOT, 'get', U), 200);
    const c = list.find((x: any) => x.id === ids.clerk);
    expect(c).toMatchObject({ full_name: 'Fee Clerk', designation: 'Accountant', full_access: false, is_active: true, legacy: false });
    expect([...c.menu_access].sort()).toEqual(['/fees', '/fees/receipts', '/students/tc']);
    expect(list.find((x: any) => x.id === ids.root)).toMatchObject({ full_access: true, legacy: true, is_self: true });
    const login = await request(app).post('/api/v1/auth/login').send({ identifier: `clerk_${RUN}`, password: 'Secret@123' });
    expect(login.status).toBe(200);
  });

  it('server blocks APIs outside the given menus and allows the given ones', async () => {
    const C = tok(ids.clerk);
    expect((await call(C, 'get', `${U}/me`)).body.data).toMatchObject({ fullAccess: false, canManageUsers: false });
    expect((await call(C, 'get', '/api/v1/fees/setup/context')).status).toBe(200);
    expect((await call(C, 'get', '/api/v1/fees/sessions')).status).toBe(200);
    const blocked = await call(C, 'get', '/api/v1/exam-setup/context');
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('NO_MENU_ACCESS');
    expect((await call(C, 'get', '/api/v1/student-reports')).status).toBe(403);
    expect((await call(C, 'post', '/api/v1/fees/sessions', { startDate: '2030-04-01', endDate: '2031-03-31' })).status).toBe(403);
    expect((await call(C, 'get', U)).status).toBe(403);
    expect((await call(C, 'get', '/api/v1/documents/tc/number-settings')).status).not.toBe(403);
  });

  it('Attendance Report menu alone opens only the attendance reports', async () => {
    const id = (await expectStatus(call(ROOT, 'post', U, { fullName: 'Att Clerk', username: `att_${RUN}`, password: 'Secret@123', fullAccess: false,
      menuAccess: ['/students/reports?r=attendance-register'] }), 201)).id;
    const A = tok(id);
    const cat = await expectStatus(call(A, 'get', '/api/v1/student-reports'), 200);
    expect([...new Set(cat.reports.map((r: any) => r.group))]).toEqual(['Attendance']);
    expect((await call(A, 'get', '/api/v1/student-reports/class-strength')).status).toBe(403);
    expect((await call(A, 'get', '/api/v1/student-reports/attendance-summary')).status).not.toBe(403);
    const full = await expectStatus(call(ROOT, 'get', '/api/v1/student-reports'), 200);
    expect(full.reports.length).toBeGreaterThan(cat.reports.length);
  });

  it('a user with Manage Users can give only the menus they have, never full access', async () => {
    const body = { fullName: 'Office Head', username: `head_${RUN}`, password: 'Secret@123', fullAccess: false, menuAccess: ['/settings/users', '/fees'] };
    ids.head = (await expectStatus(call(ROOT, 'post', U, body), 201)).id;
    const H = tok(ids.head);
    await expectStatus(call(H, 'post', U, { fullName: 'Aa', username: `a_${RUN}`, password: 'Secret@123', fullAccess: true, menuAccess: [] }), 403);
    await expectStatus(call(H, 'post', U, { fullName: 'Bb', username: `b_${RUN}`, password: 'Secret@123', fullAccess: false, menuAccess: ['/fees', '/staff'] }), 403);
    await expectStatus(call(H, 'post', U, { fullName: 'Cc', username: `c_${RUN}`, password: 'Secret@123', fullAccess: false, menuAccess: ['/fees'] }), 201);
    await expectStatus(call(H, 'patch', `${U}/${ids.root}/status`, { isActive: false }), 403);
    await expectStatus(call(H, 'post', `${U}/${ids.root}/reset-password`, { password: 'Another@123' }), 403);
  });

  it('nobody changes their own menus or status; the last full-access admin stays', async () => {
    await expectStatus(call(ROOT, 'put', `${U}/${ids.root}`, { fullName: 'Root', fullAccess: false, menuAccess: ['/fees'] }), 400);
    await expectStatus(call(ROOT, 'patch', `${U}/${ids.root}/status`, { isActive: false }), 400);
    // own details may change
    await expectStatus(call(ROOT, 'put', `${U}/${ids.root}`, { fullName: 'Root Admin', designation: 'Principal', fullAccess: true, menuAccess: [] }), 200);
    // a second full admin limits the first, then cannot be limited (last one)
    ids.second = (await expectStatus(call(ROOT, 'post', U, { fullName: 'Second', username: `second_${RUN}`, password: 'Secret@123', fullAccess: true, menuAccess: [] }), 201)).id;
    const S = tok(ids.second);
    await expectStatus(call(S, 'put', `${U}/${ids.root}`, { fullName: 'Root Admin', fullAccess: false, menuAccess: ['/fees', '/settings/users'] }), 200);
    clearAccessCache();
    const r = await call(ROOT, 'put', `${U}/${ids.second}`, { fullName: 'Second', fullAccess: false, menuAccess: ['/fees'] });
    expect(r.status).toBe(403); // limited users cannot change a full admin's access
    await expectStatus(call(S, 'put', `${U}/${ids.root}`, { fullName: 'Root Admin', fullAccess: true, menuAccess: [] }), 200);
    await expectStatus(call(ROOT, 'put', `${U}/${ids.second}`, { fullName: 'Second', fullAccess: false, menuAccess: ['/fees'] }), 200);
    await expectStatus(call(S, 'put', `${U}/${ids.root}`, { fullName: 'Root Admin', fullAccess: false, menuAccess: ['/fees'] }), 403);
  });

  it('deactivates (login refused), reactivates and resets the password', async () => {
    await expectStatus(call(ROOT, 'patch', `${U}/${ids.clerk}/status`, { isActive: false }), 200);
    const off = await request(app).post('/api/v1/auth/login').send({ identifier: `clerk_${RUN}`, password: 'Secret@123' });
    expect(off.status).not.toBe(200);
    await expectStatus(call(ROOT, 'patch', `${U}/${ids.clerk}/status`, { isActive: true }), 200);
    await expectStatus(call(ROOT, 'post', `${U}/${ids.clerk}/reset-password`, { password: 'NewPass@123' }), 200);
    const on = await request(app).post('/api/v1/auth/login').send({ identifier: `clerk_${RUN}`, password: 'NewPass@123' });
    expect(on.status).toBe(200);
  });

  it('logs every change with who and when', async () => {
    const logs = await expectStatus(call(ROOT, 'get', `${U}/logs`), 200);
    const actions = logs.map((l: any) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['CREATE', 'ACCESS', 'EDIT', 'ACTIVATE', 'DEACTIVATE', 'PASSWORD']));
    const pw = logs.find((l: any) => l.action === 'PASSWORD');
    expect(pw.message).toBe(`Reset the password of Fee Clerk (clerk_${RUN})`);
    expect(pw.changed_by_name).toBe('Root Admin');
    expect(logs.find((l: any) => l.action === 'CREATE' && l.message.includes('Fee Clerk')).message).toContain('with 3 menus');
  });
});
