import request from 'supertest';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { feePool } from '../src/modules/fees/fee.lib';
import { env } from '../src/config/env.config';

const RUN = crypto.randomBytes(3).toString('hex').toLowerCase();
const createdSchoolIds: string[] = [];
const createdUserIds: string[] = [];

let superAdminToken = '';
let schoolId = '';
let adminToken = '';
let teacherToken = '';
let studentToken = '';
let adminIdentifier = '';
const adminPassword = 'Password@123';

const makeJwt = (payload: {
  userId: string;
  schoolId: string | null;
  identifier: string;
  email: string;
  roles: Array<'SUPER_ADMIN' | 'ADMIN' | 'TEACHER' | 'STUDENT'>;
  profileId?: string | null;
  wingId?: string | null;
  classId?: string | null;
  sectionId?: string | null;
}) =>
  jwt.sign(
    {
      userId: payload.userId,
      schoolId: payload.schoolId,
      identifier: payload.identifier,
      email: payload.email,
      roles: payload.roles,
      profileId: payload.profileId ?? null,
      wingId: payload.wingId ?? null,
      classId: payload.classId ?? null,
      sectionId: payload.sectionId ?? null,
    },
    env.JWT_SECRET,
    { expiresIn: '1h' }
  );

beforeAll(async () => {
  // 1. Create Super Admin user
  const saId = `sa_guard_${RUN}`;
  const saRes = await pool.query(
    `INSERT INTO users (school_id, identifier, email, password_hash, is_active)
     VALUES (NULL, $1, $2, 'x', TRUE)
     RETURNING id`,
    [saId, `${saId}@samagra.test`]
  );
  const saUserId = saRes.rows[0].id;
  createdUserIds.push(saUserId);
  await pool.query(
    `INSERT INTO user_roles (user_id, role_id)
     VALUES ($1, (SELECT id FROM roles WHERE name = 'SUPER_ADMIN'))
     ON CONFLICT DO NOTHING`,
    [saUserId]
  );
  superAdminToken = makeJwt({
    userId: saUserId,
    schoolId: null,
    identifier: saId,
    email: `${saId}@samagra.test`,
    roles: ['SUPER_ADMIN'],
  });

  // 2. Onboard a school via Super Admin API (creates school + ADMIN user with full_access)
  const schoolCode = `GRD${RUN.toUpperCase()}`;
  const onboardRes = await request(app)
    .post('/api/v1/super-admin/schools')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({
      name: `Guard Test School ${RUN}`,
      code: schoolCode,
      adminName: 'Guard Admin',
      adminEmail: `admin_${RUN}@samagra.test`,
      adminPassword,
    });
  if (onboardRes.status !== 201) {
    throw new Error(`Failed to onboard test school: ${onboardRes.status} ${JSON.stringify(onboardRes.body)}`);
  }

  schoolId = onboardRes.body.data.school.id;
  createdSchoolIds.push(schoolId);
  adminIdentifier = onboardRes.body.data.adminCredentials.identifier;

  // Login as ADMIN to get an already-issued token
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier: adminIdentifier, password: adminPassword });
  expect(loginRes.status).toBe(200);
  adminToken = loginRes.body.data.token;

  // Grab class/section created by onboardSchool
  const csRes = await pool.query(
    `SELECT c.id AS class_id, c.wing_id, s.id AS section_id
     FROM classes c
     JOIN sections s ON s.class_id = c.id
     WHERE c.school_id = $1
     LIMIT 1`,
    [schoolId]
  );
  const { class_id: classId, wing_id: wingId, section_id: sectionId } = csRes.rows[0];

  const pwHash = await bcrypt.hash(adminPassword, 4);

  // 3. Create TEACHER user + staff_profile
  const tIdentifier = `tch_guard_${RUN}`;
  const tUserRes = await pool.query(
    `INSERT INTO users (school_id, identifier, email, password_hash, is_active)
     VALUES ($1, $2, $3, $4, TRUE)
     RETURNING id`,
    [schoolId, tIdentifier, `${tIdentifier}@samagra.test`, pwHash]
  );
  const tUserId = tUserRes.rows[0].id;
  createdUserIds.push(tUserId);
  await pool.query(
    `INSERT INTO user_roles (user_id, role_id)
     VALUES ($1, (SELECT id FROM roles WHERE name = 'TEACHER'))
     ON CONFLICT DO NOTHING`,
    [tUserId]
  );
  const spRes = await pool.query(
    `INSERT INTO staff_profiles (user_id, employee_code, first_name, last_name, is_active)
     VALUES ($1, $2, 'Test', 'Teacher', TRUE)
     RETURNING id`,
    [tUserId, `EMP${RUN}`]
  );
  const staffProfileId = spRes.rows[0].id;
  teacherToken = makeJwt({
    userId: tUserId,
    schoolId,
    identifier: tIdentifier,
    email: `${tIdentifier}@samagra.test`,
    roles: ['TEACHER'],
    profileId: staffProfileId,
    wingId,
    classId,
    sectionId,
  });

  // 4. Create STUDENT user + student_profile
  const sIdentifier = `stu_guard_${RUN}`;
  const sUserRes = await pool.query(
    `INSERT INTO users (school_id, identifier, email, password_hash, is_active)
     VALUES ($1, $2, $3, $4, TRUE)
     RETURNING id`,
    [schoolId, sIdentifier, `${sIdentifier}@samagra.test`, pwHash]
  );
  const sUserId = sUserRes.rows[0].id;
  createdUserIds.push(sUserId);
  await pool.query(
    `INSERT INTO user_roles (user_id, role_id)
     VALUES ($1, (SELECT id FROM roles WHERE name = 'STUDENT'))
     ON CONFLICT DO NOTHING`,
    [sUserId]
  );
  const stpRes = await pool.query(
    `INSERT INTO student_profiles (user_id, admission_number, first_name, last_name, current_class_id, current_section_id, is_active)
     VALUES ($1, $2, 'Test', 'Student', $3, $4, TRUE)
     RETURNING id`,
    [sUserId, `ADM${RUN}`, classId, sectionId]
  );
  const studentProfileId = stpRes.rows[0].id;
  studentToken = makeJwt({
    userId: sUserId,
    schoolId,
    identifier: sIdentifier,
    email: `${sIdentifier}@samagra.test`,
    roles: ['STUDENT'],
    profileId: studentProfileId,
    wingId,
    classId,
    sectionId,
  });
});

afterAll(async () => {
  if (createdSchoolIds.length > 0) {
    await pool.query('DELETE FROM schools WHERE id = ANY($1::uuid[])', [createdSchoolIds]);
  }
  if (createdUserIds.length > 0) {
    await pool.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [createdUserIds]);
  }
  await feePool.end();
  await pool.end();
});

describe('schoolModuleGuard & Auth/Profile enabledModules sync', () => {
  test('POST /auth/login and GET /auth/me return user.school.enabledModules accurately', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: adminIdentifier, password: adminPassword });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.user.school.enabledModules).toBeDefined();
    expect(loginRes.body.data.user.school.enabledModules.notices).toBe(true);
    expect(loginRes.body.data.user.school.enabledModules.dashboard).toBe(true);

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.school.enabledModules).toEqual(loginRes.body.data.user.school.enabledModules);
  });

  test('Disabling modules immediately returns 403 MODULE_DISABLED for existing ADMIN/TEACHER/STUDENT tokens, and re-enabling restores 200', async () => {
    // Verify enabled initially (200)
    expect((await request(app).get('/api/v1/notices').set('Authorization', `Bearer ${adminToken}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/notices/teacher').set('Authorization', `Bearer ${teacherToken}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/notices/student').set('Authorization', `Bearer ${studentToken}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/attendance/staff/my-history').set('Authorization', `Bearer ${teacherToken}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/attendance/student/my-history').set('Authorization', `Bearer ${studentToken}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/fees/setup/context').set('Authorization', `Bearer ${adminToken}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/admin/feedback').set('Authorization', `Bearer ${adminToken}`)).status).toBe(200);

    // Super Admin disables notices, attendance, fees, feedback, and documents
    const disableRes = await request(app)
      .patch(`/api/v1/super-admin/schools/${schoolId}/config`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        enabledModules: {
          notices: false,
          attendance: false,
          fees: false,
          feedback: false,
          documents: false,
        },
      });
    expect(disableRes.status).toBe(200);

    // Same already-issued tokens immediately get 403 MODULE_DISABLED
    const checks: Array<{ token: string; path: string; expectedModule: string }> = [
      { token: adminToken, path: '/api/v1/notices', expectedModule: 'notices' },
      { token: teacherToken, path: '/api/v1/notices/teacher', expectedModule: 'notices' },
      { token: studentToken, path: '/api/v1/notices/student', expectedModule: 'notices' },
      { token: adminToken, path: '/api/v1/attendance/staff/management-overview', expectedModule: 'attendance' },
      { token: teacherToken, path: '/api/v1/attendance/staff/my-history', expectedModule: 'attendance' },
      { token: studentToken, path: '/api/v1/attendance/student/my-history', expectedModule: 'attendance' },
      { token: adminToken, path: '/api/v1/fees/setup/context', expectedModule: 'fees' },
      { token: adminToken, path: '/api/v1/admin/feedback', expectedModule: 'feedback' },
      { token: adminToken, path: '/api/v1/documents/types', expectedModule: 'documents' },
    ];

    for (const c of checks) {
      const res = await request(app).get(c.path).set('Authorization', `Bearer ${c.token}`);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('MODULE_DISABLED');
      expect(res.body.module).toBe(c.expectedModule);
    }

    // Core routes remain 200 even when fees and documents are disabled
    const corePaths = [
      '/api/v1/admin/dashboard/summary',
      '/api/v1/admin/tenant-config',
      '/api/v1/fees/sessions',
      '/api/v1/fees/promotion/classes',
      '/api/v1/documents/tc/number-settings',
    ];
    for (const path of corePaths) {
      const res = await request(app).get(path).set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
    }

    // /auth/me reflects live disabled state without re-login
    const meDisabledRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(meDisabledRes.status).toBe(200);
    expect(meDisabledRes.body.data.school.enabledModules.notices).toBe(false);
    expect(meDisabledRes.body.data.school.enabledModules.fees).toBe(false);
    expect(meDisabledRes.body.data.school.enabledModules.dashboard).toBe(true);

    // Re-enable notices, attendance, fees, feedback, and documents
    const enableRes = await request(app)
      .patch(`/api/v1/super-admin/schools/${schoolId}/config`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        enabledModules: {
          notices: true,
          attendance: true,
          fees: true,
          feedback: true,
          documents: true,
        },
      });
    expect(enableRes.status).toBe(200);

    // Exact same tokens immediately get 200 again
    expect((await request(app).get('/api/v1/notices').set('Authorization', `Bearer ${adminToken}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/notices/teacher').set('Authorization', `Bearer ${teacherToken}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/notices/student').set('Authorization', `Bearer ${studentToken}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/attendance/staff/my-history').set('Authorization', `Bearer ${teacherToken}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/fees/setup/context').set('Authorization', `Bearer ${adminToken}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/admin/feedback').set('Authorization', `Bearer ${adminToken}`)).status).toBe(200);
  });

  test('Student and staff profile endpoints include normalized enabledModules', async () => {
    const stuProfile = await request(app)
      .get('/api/v1/profiles/student')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(stuProfile.status).toBe(200);
    expect(stuProfile.body.data.enabledModules).toBeDefined();
    expect(stuProfile.body.data.enabledModules.dashboard).toBe(true);

    const staffProfile = await request(app)
      .get('/api/v1/profiles/staff')
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(staffProfile.status).toBe(200);
    expect(staffProfile.body.data.enabledModules).toBeDefined();
    expect(staffProfile.body.data.enabledModules.dashboard).toBe(true);
  });
});
