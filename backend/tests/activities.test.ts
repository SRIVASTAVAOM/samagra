// These tests never reach a database: every query goes to the "db" function below.
type Call = { sql: string; params: unknown[] };
let mockCalls: Call[] = [];
let mockDb: (sql: string, params: unknown[]) => unknown[] = () => [];
const mockRole = { roles: ['ADMIN'], userId: 'u1' };
const mockDeleted: string[] = [];
jest.mock('../src/modules/fees/fee.lib', () => {
  const query = async (sql: string, params: unknown[] = []) => { mockCalls.push({ sql, params }); const rows = mockDb(sql, params); return { rows, rowCount: rows.length }; };
  return { ...jest.requireActual('../src/modules/fees/fee.lib'), feePool: { query }, withTx: (fn: (c: unknown) => unknown) => fn({ query }) };
});
jest.mock('../src/middlewares/auth.middleware', () => ({
  authenticateToken: (req: { user?: unknown }, _res: unknown, next: () => void) => { req.user = { ...mockRole, schoolId: 's1', identifier: 'login' }; next(); },
}));
jest.mock('../src/services/cloudinary.service', () => ({ CloudinaryService: {
  uploadPhoto: async () => ({ secureUrl: 'https://res.cloudinary.com/x/1.jpg', publicId: 'p1' }),
  deletePhoto: async (id: string) => { mockDeleted.push(id); return true; },
} }));
import express from 'express';
import request from 'supertest';
import { activityBody, canDeletePhoto, canUpload, rangeQuery, readBulk, User, userOf, visibleSql } from '../src/modules/activities/activity.lib';
import publicActivityRoutes from '../src/modules/activities/public_activity.routes';
import activityRoutes from '../src/modules/activities/activity.routes';
import { ruleFor } from '../src/modules/admin_users/access.guard';
import { MENU_KEYS } from '../src/modules/admin_users/menu.catalog';
import { isModuleEnabled, resolveModuleForApiPath } from '../src/config/modules.registry';

const C6 = '11111111-1111-4111-8111-111111111111', C7 = '22222222-2222-4222-8222-222222222222';
const base = { name: 'Republic Day', type: 'CELEBRATION', start_date: '2027-01-26', end_date: '2027-01-26', whole_school: true };
const user = (role: User['role'], userId = 'u1'): User => ({ role, userId, schoolId: 's1', identifier: 'x' });

describe('activity rules', () => {
  test('dates and classes', () => {
    expect(activityBody.safeParse(base).success).toBe(true);
    expect(activityBody.safeParse({ ...base, end_date: '2027-01-25' }).success).toBe(false);
    expect(activityBody.safeParse({ ...base, start_date: '2027-02-30', end_date: '2027-03-01' }).success).toBe(false);
    expect(activityBody.safeParse({ ...base, whole_school: false }).success).toBe(false);
    expect(activityBody.parse({ ...base, whole_school: false, class_ids: [C6, C6, C7] }).class_ids).toEqual([C6, C7]);
    expect(activityBody.parse({ ...base, class_ids: [C6] }).class_ids).toEqual([]);
    expect(rangeQuery.safeParse({ from: '2027-02-01', to: '2027-01-01' }).success).toBe(false);
  });

  test('upload: admin always; teacher only when the activity is visible to teachers and allows it; student never', () => {
    expect(activityBody.parse({ ...base, teacher_view: false, teacher_upload: true }).teacher_upload).toBe(false);
    const on = { teacher_view: true, teacher_upload: true }, off = { teacher_view: true, teacher_upload: false };
    expect([canUpload(user('ADMIN'), off), canUpload(user('TEACHER'), on), canUpload(user('TEACHER'), off), canUpload(user('STUDENT'), on)]).toEqual([true, true, false, false]);
  });

  test('delete: admin any photo, teacher only their own, student never', () => {
    expect(canDeletePhoto(user('ADMIN'), 'u2')).toBe(true);
    expect(canDeletePhoto(user('TEACHER'), 'u1')).toBe(true);
    expect(canDeletePhoto(user('TEACHER'), 'u2')).toBe(false);
    expect(canDeletePhoto(user('TEACHER'), null)).toBe(false);
    expect(canDeletePhoto(user('STUDENT'), 'u1')).toBe(false);
  });

  test('a student sees only their class or the whole school', () => {
    expect(visibleSql('STUDENT')).toMatch(/student_view AND \(a\.whole_school OR EXISTS/);
    expect(visibleSql('STUDENT')).toContain('sp.user_id = $2');
    expect(visibleSql('TEACHER')).toBe('a.teacher_view');
    const role = (roles: string[]) => userOf({ user: { userId: 'u', schoolId: 's', roles } } as never).role;
    expect([role(['TEACHER', 'ADMIN']), role(['TEACHER']), role(['STUDENT'])]).toEqual(['ADMIN', 'TEACHER', 'STUDENT']);
  });

  test('calendar file', () => {
    const classes = [{ id: C6, name: 'Class 6' }, { id: C7, name: 'Class 7' }];
    const good = readBulk([
      { name: 'Holi', type: 'Holiday', start_date: '2027-03-04', end_date: '', classes: 'Whole school' },
      { name: 'Quiz', type: 'competition', start_date: '2027-03-10', end_date: '2027-03-11', classes: 'class 6,  Class  7' },
    ], classes, []);
    expect(good.errors).toEqual([]);
    expect(good.items[0]).toMatchObject({ type: 'HOLIDAY', end_date: '2027-03-04', whole_school: true, class_ids: [] });
    expect(good.items[1]).toMatchObject({ whole_school: false, class_ids: [C6, C7] });
    const bad = readBulk([
      { name: 'Holi', type: 'Holiday', start_date: '2027-03-04' },
      { name: 'Quiz', type: 'Party', start_date: '2027-03-10' },
      { name: 'Quiz', type: 'Other', start_date: '10-03-2027' },
      { name: 'Quiz', type: 'Other', start_date: '2027-03-10', classes: 'Class 99' },
      { name: 'Quiz', type: 'Other', start_date: '2027-03-10', end_date: 'x' },
    ], classes, [{ name: 'holi', start_date: '2027-03-04' }]);
    expect(bad.items).toEqual([]);
    expect(bad.errors.map((e) => e.row)).toEqual([2, 3, 4, 5, 6]);
  });

  test('off until Super Admin turns it on; limited admins need the menu', () => {
    expect(resolveModuleForApiPath('/api/v1/activities/12/photos')).toBe('activities');
    expect(isModuleEnabled(null, 'activities')).toBe(false);
    for (const m of ['GET', 'POST', 'DELETE']) expect(ruleFor(m, '/api/v1/activities/1')?.keys).toEqual(['/academics/activity']);
    expect(MENU_KEYS.has('/academics/activity')).toBe(true);
  });
});

const app = express().use(express.json()).use('/activities', activityRoutes).use('/public', publicActivityRoutes);
beforeEach(() => { mockCalls = []; mockDb = () => []; mockDeleted.length = 0; });
const as = (role: string, userId = 'u1') => { mockRole.roles = [role]; mockRole.userId = userId; };

describe('photo and calendar API', () => {
  const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)]);
  const send = () => request(app).post('/activities/5/photos').attach('photo', JPG, { filename: 'photo.jpg', contentType: 'image/jpeg' });
  const activity = (p: object) => ({ id: 5, teacher_view: true, teacher_upload: true, photo_count: 0, ...p });
  const dbWith = (a: object, second = a) => {
    let reads = 0;
    mockDb = (sql) => sql.includes('INSERT INTO activity_photos') ? [{ id: 9, url: 'u', on_website: false, uploaded_by: 'u1' }]
      : sql.includes('AS cover_url') ? [(reads += 1) === 1 ? a : second] : [{ name: 'Asha' }];
  };

  test('a teacher uploads when allowed; the photo is not on the website', async () => {
    as('TEACHER'); dbWith(activity({}));
    const r = await send();
    expect(r.status).toBe(201);
    expect(r.body.data).toEqual({ id: 9, url: 'u', on_website: false, can_delete: true });
  });

  test('no upload for a student, without permission, or over 30 photos', async () => {
    as('STUDENT'); dbWith(activity({})); expect((await send()).status).toBe(403);
    as('TEACHER'); dbWith(activity({ teacher_upload: false })); expect((await send()).status).toBe(403);
    dbWith(activity({ photo_count: 30 })); expect((await send()).status).toBe(409);
    expect(mockDeleted).toEqual([]);
    dbWith(activity({ photo_count: 29 }), activity({ photo_count: 30 })); // someone else added the 30th meanwhile
    expect((await send()).status).toBe(409);
    expect(mockDeleted).toEqual(['p1']);
  });

  test('a file that is not a photo is refused', async () => {
    as('ADMIN'); dbWith(activity({}));
    expect((await request(app).post('/activities/5/photos').attach('photo', Buffer.from('<script>'), { filename: 'a.jpg', contentType: 'image/jpeg' })).status).toBe(400);
  });

  test('a teacher deletes only their own photo', async () => {
    mockDb = () => [{ public_id: 'p7', uploaded_by: 'u1' }];
    as('TEACHER', 'u2'); expect((await request(app).delete('/activities/photos/7')).status).toBe(403);
    expect(mockDeleted).toEqual([]);
    as('TEACHER', 'u1'); expect((await request(app).delete('/activities/photos/7')).status).toBe(200);
    expect(mockDeleted).toEqual(['p7']);
  });

  test('calendar changes and the website tick are only for the admin', async () => {
    for (const role of ['TEACHER', 'STUDENT']) {
      as(role);
      expect((await request(app).post('/activities').send(base)).status).toBe(403);
      expect((await request(app).put('/activities/5').send(base)).status).toBe(403);
      expect((await request(app).delete('/activities/5')).status).toBe(403);
      expect((await request(app).post('/activities/bulk').send({ rows: [{}] })).status).toBe(403);
      expect((await request(app).patch('/activities/photos/7').send({ on_website: true })).status).toBe(403);
    }
    expect(mockCalls).toEqual([]);
  });

  test('a class of another school cannot be used, and every read is limited to the school', async () => {
    as('ADMIN'); mockDb = (sql) => sql.includes('RETURNING id') ? [{ id: 5 }] : [];
    expect((await request(app).post('/activities').send({ ...base, whole_school: false, class_ids: [C6] })).status).toBe(404);
    as('STUDENT', 'stu'); await request(app).get('/activities?from=2027-01-01&to=2027-01-31');
    expect(mockCalls[mockCalls.length - 1].params).toEqual(['s1', 'stu', '2027-01-01', '2027-01-31']);
  });
});

describe('public website API', () => {
  const school = (enabled_modules: unknown) => { mockDb = (sql) => sql.includes('FROM schools') ? [{ id: 's1', enabled_modules }] : [{ id: 1, name: 'Republic Day', photos: [] }]; };

  test('gives only ticked photos, and any website may read it', async () => {
    school({ activities: true });
    const r = await request(app).get('/public/sdcs').set('Origin', 'https://school.example');
    expect(r.status).toBe(200);
    expect(r.headers['access-control-allow-origin']).toBe('*');
    expect(mockCalls[0].params).toEqual(['SDCS']);
    expect(mockCalls[1].sql).toContain('AND p.on_website');
    expect(mockCalls[1].params).toEqual(['s1']);
  });

  test('nothing for an unknown school, a bad code, or when the module is off', async () => {
    expect((await request(app).get('/public/NOPE')).status).toBe(404);
    school(null);
    expect((await request(app).get('/public/SDCS')).status).toBe(404);
    expect((await request(app).get('/public/a%27b')).status).toBe(404);
    expect(mockCalls).toHaveLength(2);
  });
});
