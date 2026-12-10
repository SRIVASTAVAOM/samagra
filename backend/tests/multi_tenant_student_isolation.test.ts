import request from 'supertest';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { feePool } from '../src/modules/fees/fee.lib';
import { env } from '../src/config/env.config';
import { AdmissionService } from '../src/modules/admissions/admission.service';
import { AdminRepository } from '../src/modules/admin/admin.repository';
import { TokenPayload } from '../src/types/auth.types';

const RUN = crypto.randomBytes(3).toString('hex').toLowerCase();
const YEAR = new Date().getFullYear();
const EXPECTED_FIRST_ADM = `ADM${YEAR}0001`;
const BULK_ADM = `ADM${YEAR}0002`;

const createdSchoolIds: string[] = [];
const createdUserIds: string[] = [];

let superAdminToken = '';
let schoolAId = '';
let schoolBId = '';
let schoolACode = '';
let schoolBCode = '';
let schoolAAdminUser: TokenPayload;
let schoolBAdminUser: TokenPayload;

beforeAll(async () => {
  const saIdentifier = `sa_iso_${RUN}`;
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

  schoolACode = `SA${RUN.toUpperCase()}`;
  schoolBCode = `SB${RUN.toUpperCase()}`;

  const onboardA = await request(app)
    .post('/api/v1/super-admin/schools')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({
      name: `Isolation School A ${RUN}`,
      code: schoolACode,
      adminName: 'Admin A',
      adminEmail: `admin_a_${RUN}@samagra.test`,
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
      name: `Isolation School B ${RUN}`,
      code: schoolBCode,
      adminName: 'Admin B',
      adminEmail: `admin_b_${RUN}@samagra.test`,
      adminPassword: 'Password@123',
    });
  if (onboardB.status !== 201) {
    throw new Error(`Onboard School B failed: ${onboardB.status} ${JSON.stringify(onboardB.body)}`);
  }
  schoolBId = onboardB.body.data.school.id;
  createdSchoolIds.push(schoolBId);

  schoolAAdminUser = {
    userId: saUserId,
    schoolId: schoolAId,
    identifier: onboardA.body.data.adminCredentials.identifier,
    email: onboardA.body.data.adminCredentials.email,
    roles: ['ADMIN'],
    profileId: null,
    wingId: null,
    classId: null,
    sectionId: null,
  };

  schoolBAdminUser = {
    userId: saUserId,
    schoolId: schoolBId,
    identifier: onboardB.body.data.adminCredentials.identifier,
    email: onboardB.body.data.adminCredentials.email,
    roles: ['ADMIN'],
    profileId: null,
    wingId: null,
    classId: null,
    sectionId: null,
  };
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

describe('Multi-tenant student admission & login isolation', () => {
  test('1. Independent per-school sequence issues ADM<year>0001 for both School A and School B', async () => {
    const nextA = await AdmissionService.nextNumber(schoolAAdminUser);
    expect(nextA).toBe(EXPECTED_FIRST_ADM);

    const studentA = await AdminRepository.createStudent(schoolAId, {
      admission_number: nextA,
      first_name: 'Aarav',
      last_name: 'SchoolA',
      class_name: 'Class 1',
      section_name: 'A',
      mobile: '9800001111',
      password: 'PasswordA@123',
    });
    expect(studentA.admission_number).toBe(EXPECTED_FIRST_ADM);
    const userA = await pool.query('SELECT identifier, school_id FROM users WHERE id = $1', [studentA.user_id]);
    expect(userA.rows[0].school_id).toBe(schoolAId);
    expect(userA.rows[0].identifier).toBe(`${EXPECTED_FIRST_ADM.toLowerCase()}.${schoolACode.toLowerCase()}@samagra.in`);

    const nextB = await AdmissionService.nextNumber(schoolBAdminUser);
    expect(nextB).toBe(EXPECTED_FIRST_ADM);

    const studentB = await AdminRepository.createStudent(schoolBId, {
      admission_number: nextB,
      first_name: 'Riya',
      last_name: 'SchoolB',
      class_name: 'Class 1',
      section_name: 'A',
      mobile: '9800002222',
      password: 'PasswordB@123',
    });
    expect(studentB.admission_number).toBe(EXPECTED_FIRST_ADM);
    const userB = await pool.query('SELECT identifier, school_id FROM users WHERE id = $1', [studentB.user_id]);
    expect(userB.rows[0].school_id).toBe(schoolBId);
    expect(userB.rows[0].identifier).toBe(`${EXPECTED_FIRST_ADM.toLowerCase()}.${schoolBCode.toLowerCase()}@samagra.in`);
  });

  test('2. Same-school duplicate admission_number inside School A is rejected', async () => {
    const takenInA = await AdmissionService.isNumberTaken(EXPECTED_FIRST_ADM, schoolAId);
    expect(takenInA).toBe(true);

    await expect(
      AdminRepository.createStudent(schoolAId, {
        admission_number: EXPECTED_FIRST_ADM,
        first_name: 'Duplicate',
        last_name: 'Student',
        class_name: 'Class 1',
        section_name: 'A',
      })
    ).rejects.toThrow(/already exists/i);
  });

  test('3. bulkUploadStudents in School B with same admission number never modifies or steals School A user', async () => {
    // Capture School A student user before School B bulk upload
    const beforeA = await pool.query(
      `SELECT u.id, u.school_id, u.identifier, sp.id AS profile_id, sp.first_name
       FROM users u
       JOIN student_profiles sp ON sp.user_id = u.id
       WHERE u.school_id = $1 AND sp.admission_number = $2`,
      [schoolAId, EXPECTED_FIRST_ADM]
    );
    expect(beforeA.rows).toHaveLength(1);
    const schoolAUserId = beforeA.rows[0].id;

    // Upload BULK_ADM to School A first, then same BULK_ADM + EXPECTED_FIRST_ADM to School B
    await AdminRepository.bulkUploadStudents(schoolAId, [
      {
        adm_no: BULK_ADM,
        stu_name: 'Bulk Student A',
        class_name: 'Class 1',
        section_name: 'A',
      },
    ]);

    const bulkResB = await AdminRepository.bulkUploadStudents(schoolBId, [
      {
        adm_no: EXPECTED_FIRST_ADM,
        stu_name: 'Updated Riya B',
        class_name: 'Class 1',
        section_name: 'A',
      },
      {
        adm_no: BULK_ADM,
        stu_name: 'Bulk Student B',
        class_name: 'Class 1',
        section_name: 'A',
      },
    ]);
    expect(bulkResB.created + bulkResB.updated).toBe(2);

    // School A's student user & profile must remain completely intact and attached to School A
    const afterA = await pool.query(
      `SELECT u.id, u.school_id, u.identifier, sp.first_name
       FROM users u
       JOIN student_profiles sp ON sp.user_id = u.id
       WHERE u.id = $1`,
      [schoolAUserId]
    );
    expect(afterA.rows).toHaveLength(1);
    expect(afterA.rows[0].school_id).toBe(schoolAId);
    expect(afterA.rows[0].first_name).toBe('Aarav');

    // School B's bulk-created student must have school-scoped identifier
    const bulkBCheck = await pool.query(
      `SELECT u.school_id, u.identifier, sp.school_id AS profile_school_id
       FROM users u
       JOIN student_profiles sp ON sp.user_id = u.id
       WHERE u.school_id = $1 AND sp.admission_number = $2`,
      [schoolBId, BULK_ADM]
    );
    expect(bulkBCheck.rows).toHaveLength(1);
    expect(bulkBCheck.rows[0].profile_school_id).toBe(schoolBId);
    expect(bulkBCheck.rows[0].identifier).toBe(`${BULK_ADM.toLowerCase()}.${schoolBCode.toLowerCase()}@samagra.in`);
  });

  test('4. Tenant-isolated login succeeds with school-scoped ID and returns 400 AMBIGUOUS_IDENTIFIER for raw colliding admission number', async () => {
    const identA = `${EXPECTED_FIRST_ADM.toLowerCase()}.${schoolACode.toLowerCase()}@samagra.in`;
    const identB = `${EXPECTED_FIRST_ADM.toLowerCase()}.${schoolBCode.toLowerCase()}@samagra.in`;

    const loginA = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: identA, password: 'PasswordA@123' });
    expect(loginA.status).toBe(200);
    expect(loginA.body.data.user.schoolId).toBe(schoolAId);
    expect(loginA.body.data.user.identifier).toBe(identA);

    const loginB = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: identB, password: 'PasswordB@123' });
    expect(loginB.status).toBe(200);
    expect(loginB.body.data.user.schoolId).toBe(schoolBId);
    expect(loginB.body.data.user.identifier).toBe(identB);

    const ambiguousRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: EXPECTED_FIRST_ADM, password: 'PasswordA@123' });
    expect(ambiguousRes.status).toBe(400);
    expect(ambiguousRes.body.success).toBe(false);
    expect(ambiguousRes.body.code).toBe('AMBIGUOUS_IDENTIFIER');
    expect(ambiguousRes.body.error).toMatch(/Multiple accounts match/i);
  });
});
