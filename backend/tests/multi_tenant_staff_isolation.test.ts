import request from 'supertest';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { feePool } from '../src/modules/fees/fee.lib';
import { env } from '../src/config/env.config';
import { AdminRepository } from '../src/modules/admin/admin.repository';

const RUN = crypto.randomBytes(3).toString('hex').toLowerCase();
const EMP_CODE = `EMP001_${RUN.toUpperCase()}`;
const BULK_EMP_CODE = `EMP002_${RUN.toUpperCase()}`;

const createdSchoolIds: string[] = [];
const createdUserIds: string[] = [];

let superAdminToken = '';
let schoolAId = '';
let schoolBId = '';
let schoolACode = '';
let schoolBCode = '';

beforeAll(async () => {
  const saIdentifier = `sa_staff_iso_${RUN}`;
  const saRes = await pool.query(
    `INSERT INTO users (school_id, identifier, email, password_hash, is_active)
     VALUES (NULL, $1, $2, 'x', TRUE)
     RETURNING id`,
    [saIdentifier, `${saIdentifier}@samagra.test`]
  );
  const saUserId = saRes.rows[0].id;
  createdUserIds.push(saUserId);

  await pool.query(
    `INSERT INTO user_roles (user_id, role_id)
     VALUES ($1, (SELECT id FROM roles WHERE name = 'SUPER_ADMIN'))
     ON CONFLICT DO NOTHING`,
    [saUserId]
  );

  superAdminToken = jwt.sign(
    {
      userId: saUserId,
      schoolId: null,
      identifier: saIdentifier,
      email: `${saIdentifier}@samagra.test`,
      roles: ['SUPER_ADMIN'],
      profileId: null,
      wingId: null,
      classId: null,
      sectionId: null,
    },
    env.JWT_SECRET,
    { expiresIn: '1h' }
  );

  schoolACode = `STA${RUN.toUpperCase()}`;
  schoolBCode = `STB${RUN.toUpperCase()}`;

  const onboardA = await request(app)
    .post('/api/v1/super-admin/schools')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({
      name: `Staff Isolation School A ${RUN}`,
      code: schoolACode,
      adminName: 'Admin A',
      adminEmail: `staff_admin_a_${RUN}@samagra.test`,
      adminPassword: 'Password@123',
    });
  if (onboardA.status !== 201) {
    throw new Error(`Onboard School A failed: ${onboardA.status} ${JSON.stringify(onboardA.body)}`);
  }
  schoolAId = onboardA.body.data.school.id;
  createdSchoolIds.push(schoolAId);

  const onboardB = await request(app)
    .post('/api/v1/super-admin/schools')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({
      name: `Staff Isolation School B ${RUN}`,
      code: schoolBCode,
      adminName: 'Admin B',
      adminEmail: `staff_admin_b_${RUN}@samagra.test`,
      adminPassword: 'Password@123',
    });
  if (onboardB.status !== 201) {
    throw new Error(`Onboard School B failed: ${onboardB.status} ${JSON.stringify(onboardB.body)}`);
  }
  schoolBId = onboardB.body.data.school.id;
  createdSchoolIds.push(schoolBId);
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

describe('Multi-tenant staff employee_code & login isolation', () => {
  test('1. School A and School B can independently create teachers with identical employee_code', async () => {
    const staffA = await AdminRepository.createStaff(schoolAId, {
      employee_code: EMP_CODE,
      first_name: 'Neha',
      last_name: 'SchoolA',
      role: 'TEACHER',
      password: 'TeacherA@123',
    });
    expect(staffA.employee_code).toBe(EMP_CODE);
    expect(staffA.school_id).toBe(schoolAId);
    expect(staffA.identifier).toBe(
      `${EMP_CODE.toLowerCase().replace(/[^a-z0-9]/g, '')}.${schoolACode.toLowerCase()}@samagra.in`
    );

    const staffB = await AdminRepository.createStaff(schoolBId, {
      employee_code: EMP_CODE,
      first_name: 'Rahul',
      last_name: 'SchoolB',
      role: 'TEACHER',
      password: 'TeacherB@123',
    });
    expect(staffB.employee_code).toBe(EMP_CODE);
    expect(staffB.school_id).toBe(schoolBId);
    expect(staffB.identifier).toBe(
      `${EMP_CODE.toLowerCase().replace(/[^a-z0-9]/g, '')}.${schoolBCode.toLowerCase()}@samagra.in`
    );
  });

  test('2. Duplicate employee_code inside School A is rejected', async () => {
    await expect(
      AdminRepository.createStaff(schoolAId, {
        employee_code: EMP_CODE,
        first_name: 'Duplicate',
        last_name: 'Teacher',
        role: 'TEACHER',
      })
    ).rejects.toThrow(/already exists/i);
  });

  test('3. bulkUploadStaff in School B with colliding employee_code never modifies or transfers School A staff', async () => {
    const beforeA = await pool.query(
      `SELECT u.id, u.school_id, u.identifier, sp.first_name
       FROM users u
       JOIN staff_profiles sp ON sp.user_id = u.id
       WHERE u.school_id = $1 AND sp.employee_code = $2`,
      [schoolAId, EMP_CODE]
    );
    expect(beforeA.rows).toHaveLength(1);
    const schoolAUserId = beforeA.rows[0].id;

    // Upload BULK_EMP_CODE to School A first, then upload EMP_CODE + BULK_EMP_CODE to School B
    const bulkA = await AdminRepository.bulkUploadStaff(schoolAId, [
      {
        employee_code: BULK_EMP_CODE,
        first_name: 'BulkTeacherA',
        role: 'TEACHER',
      },
    ]);
    expect(bulkA.created).toBe(1);

    const bulkB = await AdminRepository.bulkUploadStaff(schoolBId, [
      {
        employee_code: EMP_CODE, // already exists in School B -> skipped cleanly
        first_name: 'ShouldSkipB',
        role: 'TEACHER',
      },
      {
        employee_code: BULK_EMP_CODE, // exists in School A, new in School B -> created in School B
        first_name: 'BulkTeacherB',
        role: 'TEACHER',
      },
    ]);
    expect(bulkB.skipped).toBe(1);
    expect(bulkB.created).toBe(1);

    // School A staff remains completely untouched and attached to School A
    const afterA = await pool.query(
      `SELECT u.id, u.school_id, sp.first_name
       FROM users u
       JOIN staff_profiles sp ON sp.user_id = u.id
       WHERE u.id = $1`,
      [schoolAUserId]
    );
    expect(afterA.rows).toHaveLength(1);
    expect(afterA.rows[0].school_id).toBe(schoolAId);
    expect(afterA.rows[0].first_name).toBe('Neha');

    // School B bulk staff has school-scoped identifier and School B school_id
    const bulkBCheck = await pool.query(
      `SELECT u.school_id, u.identifier, sp.school_id AS profile_school_id
       FROM users u
       JOIN staff_profiles sp ON sp.user_id = u.id
       WHERE u.school_id = $1 AND sp.employee_code = $2`,
      [schoolBId, BULK_EMP_CODE]
    );
    expect(bulkBCheck.rows).toHaveLength(1);
    expect(bulkBCheck.rows[0].profile_school_id).toBe(schoolBId);
    expect(bulkBCheck.rows[0].identifier).toBe(
      `${BULK_EMP_CODE.toLowerCase().replace(/[^a-z0-9]/g, '')}.${schoolBCode.toLowerCase()}@samagra.in`
    );
  });

  test('4. Tenant-isolated login succeeds with school-scoped ID and returns 400 AMBIGUOUS_IDENTIFIER for raw colliding employee_code', async () => {
    const slug = EMP_CODE.toLowerCase().replace(/[^a-z0-9]/g, '');
    const identA = `${slug}.${schoolACode.toLowerCase()}@samagra.in`;
    const identB = `${slug}.${schoolBCode.toLowerCase()}@samagra.in`;

    const loginA = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: identA, password: 'TeacherA@123' });
    expect(loginA.status).toBe(200);
    expect(loginA.body.data.user.schoolId).toBe(schoolAId);
    expect(loginA.body.data.user.identifier).toBe(identA);

    const loginB = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: identB, password: 'TeacherB@123' });
    expect(loginB.status).toBe(200);
    expect(loginB.body.data.user.schoolId).toBe(schoolBId);
    expect(loginB.body.data.user.identifier).toBe(identB);

    const ambiguousRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: EMP_CODE, password: 'TeacherA@123' });
    expect(ambiguousRes.status).toBe(400);
    expect(ambiguousRes.body.success).toBe(false);
    expect(ambiguousRes.body.code).toBe('AMBIGUOUS_IDENTIFIER');
    expect(ambiguousRes.body.error).toMatch(/Multiple accounts match/i);
  });
});
