/**
 * Session Master: add, active/inactive, switch current session, change log.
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
let T = '';
const api = (method: 'get' | 'post' | 'patch', url: string, body?: any) => {
  const r = request(app)[method](`/api/v1/fees${url}`).set('Authorization', `Bearer ${T}`);
  return body !== undefined ? r.send(body) : r;
};
const ok = async (p: any, status = 200) => {
  const r = await p;
  if (r.status !== status) throw new Error(`Expected ${status}, got ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body.data !== undefined ? r.body.data : r.body;
};
const fails = async (p: any, status: number) => {
  const r = await p;
  if (r.status !== status) throw new Error(`Expected ${status}, got ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body;
};

beforeAll(async () => {
  const s = (await pool.query(`INSERT INTO schools (name, code) VALUES ($1,$2) RETURNING id`, [`Sess ${RUN}`, `S${RUN}`])).rows[0];
  ids.cur = (await pool.query(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1,'2026-2027','2026-04-01','2027-03-31',TRUE) RETURNING id`, [s.id])).rows[0].id;
  const admin = (await pool.query(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [s.id, `admin_s${RUN}`.toLowerCase()])).rows[0];
  await pool.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1,(SELECT id FROM roles WHERE name = $2))', [admin.id, 'ADMIN']);
  T = jwt.sign({ userId: admin.id, schoolId: s.id, identifier: 'admin', email: null, roles: ['ADMIN'], profileId: null, wingId: null, classId: null, sectionId: null },
    env.JWT_SECRET, { expiresIn: '1h' });
});
afterAll(async () => { await feePool.end(); await pool.end(); });

describe('Session Master', () => {
  it('adds a session with an automatic name; rejects overlaps, duplicates and bad dates', async () => {
    const y = await ok(api('post', '/sessions', { startDate: '2027-04-01', endDate: '2028-03-31' }), 201);
    expect(y.label).toBe('2027-2028');
    ids.next = y.id;
    await fails(api('post', '/sessions', { startDate: '2027-01-01', endDate: '2027-12-31', label: 'X' }), 400);
    await fails(api('post', '/sessions', { startDate: '2029-04-01', endDate: '2030-03-31', label: '2027-2028' }), 400);
    await fails(api('post', '/sessions', { startDate: '2029-04-01', endDate: '2029-03-31' }), 400);
    const list = await ok(api('get', '/sessions'));
    expect(list.map((x: any) => [x.label, x.is_current, x.is_active])).toEqual([['2027-2028', false, true], ['2026-2027', true, true]]);
  });

  it('active/inactive: the current session cannot be made inactive; inactive is hidden from fee screens', async () => {
    await fails(api('patch', `/sessions/${ids.cur}`, { isActive: false }), 400);
    await ok(api('patch', `/sessions/${ids.next}`, { isActive: false }));
    const ctx = await ok(api('get', '/setup/context'));
    expect(ctx.years.map((y: any) => y.label)).toEqual(['2026-2027']);
    await fails(api('post', `/sessions/${ids.next}/make-current`), 400);
    await ok(api('patch', `/sessions/${ids.next}`, { isActive: true }));
  });

  it('switches the current session; only one is current', async () => {
    await ok(api('post', `/sessions/${ids.next}/make-current`));
    const list = await ok(api('get', '/sessions'));
    expect(list.filter((x: any) => x.is_current).map((x: any) => x.label)).toEqual(['2027-2028']);
  });

  it('logs every change with who and when, newest first', async () => {
    const logs = await ok(api('get', '/sessions/logs'));
    expect(logs.map((l: any) => l.action)).toEqual(['SWITCH', 'ACTIVATE', 'DEACTIVATE', 'ADD']);
    expect(logs[0].message).toBe('Switched current session from 2026-2027 to 2027-2028');
    expect(logs[3].message).toBe('Added session 2027-2028 (01 Apr 2027 to 31 Mar 2028)');
    expect(logs[0].changed_by_name).toBe(`admin_s${RUN}`.toLowerCase());
    expect(logs[0].changed_at).toBeTruthy();
  });
});
