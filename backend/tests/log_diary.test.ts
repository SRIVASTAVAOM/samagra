import request from 'supertest';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { feePool } from '../src/modules/fees/fee.lib';
import { env } from '../src/config/env.config';

const RUN = crypto.randomBytes(3).toString('hex').toLowerCase();
const TODAY = new Date().toISOString().slice(0, 10);

const createdSchoolIds: string[] = [];
const createdUserIds: string[] = [];

let superAdminToken = '';
let schoolAId = '';
let schoolBId = '';

let adminAToken = '';
let adminAUserId = '';
let teacherAToken = '';
let teacherAUserId = '';
let teacherA2Token = '';
let teacherA2UserId = '';
let studentAToken = '';

let adminBToken = '';
let teacherBToken = '';

let classA1Id = '';
let sectionA1Id = '';
let classA2Id = '';
let sectionA2Id = '';
let subjectAId = '';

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
  // 1. Create Super Admin
  const saIdent = `sa_ld_${RUN}`;
  const saRes = await pool.query(
    `INSERT INTO users (school_id, identifier, email, password_hash, is_active)
     VALUES (NULL, $1, $2, 'x', TRUE)
     RETURNING id`,
    [saIdent, `${saIdent}@samagra.test`]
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
    identifier: saIdent,
    email: `${saIdent}@samagra.test`,
    roles: ['SUPER_ADMIN'],
  });

  // 2. Onboard School A & School B
  const onboardA = await request(app)
    .post('/api/v1/super-admin/schools')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({
      name: `LogDiary School A ${RUN}`,
      code: `LDA${RUN.toUpperCase()}`,
      adminName: 'Admin A',
      adminEmail: `ld_admin_a_${RUN}@samagra.test`,
      adminPassword: 'Password@123',
    });
  if (onboardA.status !== 201) {
    throw new Error(`Onboard A failed: ${onboardA.status} ${JSON.stringify(onboardA.body)}`);
  }
  schoolAId = onboardA.body.data.school.id;
  createdSchoolIds.push(schoolAId);

  const loginA = await request(app)
    .post('/api/v1/auth/login')
    .send({
      identifier: onboardA.body.data.adminCredentials.identifier,
      password: 'Password@123',
    });
  adminAToken = loginA.body.data.token;
  adminAUserId = loginA.body.data.user.id;

  const onboardB = await request(app)
    .post('/api/v1/super-admin/schools')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({
      name: `LogDiary School B ${RUN}`,
      code: `LDB${RUN.toUpperCase()}`,
      adminName: 'Admin B',
      adminEmail: `ld_admin_b_${RUN}@samagra.test`,
      adminPassword: 'Password@123',
    });
  if (onboardB.status !== 201) {
    throw new Error(`Onboard B failed: ${onboardB.status} ${JSON.stringify(onboardB.body)}`);
  }
  schoolBId = onboardB.body.data.school.id;
  createdSchoolIds.push(schoolBId);

  const loginB = await request(app)
    .post('/api/v1/auth/login')
    .send({
      identifier: onboardB.body.data.adminCredentials.identifier,
      password: 'Password@123',
    });
  adminBToken = loginB.body.data.token;

  // Fetch two classes + sections in School A
  const clsRes = await pool.query(
    `SELECT c.id AS class_id, c.wing_id, s.id AS section_id
     FROM classes c
     JOIN sections s ON s.class_id = c.id
     WHERE c.school_id = $1
     ORDER BY c.name
     LIMIT 2`,
    [schoolAId]
  );
  classA1Id = clsRes.rows[0].class_id;
  sectionA1Id = clsRes.rows[0].section_id;
  classA2Id = clsRes.rows[1].class_id;
  sectionA2Id = clsRes.rows[1].section_id;

  // Create a Subject in School A
  const subRes = await pool.query(
    `INSERT INTO subjects (school_id, name, code)
     VALUES ($1, 'Mathematics', $2)
     RETURNING id`,
    [schoolAId, `MATH_${RUN.toUpperCase()}`]
  );
  subjectAId = subRes.rows[0].id;

  const pwHash = await bcrypt.hash('Password@123', 4);

  // Create Teacher A1, Teacher A2, Student A (in Class 1), and Teacher B
  const createTeacher = async (sId: string, tag: string) => {
    const ident = `tch_ld_${tag}_${RUN}`;
    const uRes = await pool.query(
      `INSERT INTO users (school_id, identifier, email, password_hash, is_active)
       VALUES ($1, $2, $3, $4, TRUE)
       RETURNING id`,
      [sId, ident, `${ident}@samagra.test`, pwHash]
    );
    const uId = uRes.rows[0].id;
    createdUserIds.push(uId);
    await pool.query(
      `INSERT INTO user_roles (user_id, role_id)
       VALUES ($1, (SELECT id FROM roles WHERE name = 'TEACHER'))`,
      [uId]
    );
    const spRes = await pool.query(
      `INSERT INTO staff_profiles (school_id, user_id, employee_code, first_name, last_name, is_active)
       VALUES ($1, $2, $3, 'Teacher', $4, TRUE)
       RETURNING id`,
      [sId, uId, `EMP_${tag}_${RUN}`, tag.toUpperCase()]
    );
    return {
      userId: uId,
      token: makeJwt({
        userId: uId,
        schoolId: sId,
        identifier: ident,
        email: `${ident}@samagra.test`,
        roles: ['TEACHER'],
        profileId: spRes.rows[0].id,
      }),
    };
  };

  const t1 = await createTeacher(schoolAId, 'a1');
  teacherAUserId = t1.userId;
  teacherAToken = t1.token;

  const t2 = await createTeacher(schoolAId, 'a2');
  teacherA2UserId = t2.userId;
  teacherA2Token = t2.token;

  const tb = await createTeacher(schoolBId, 'b1');
  teacherBToken = tb.token;

  // Student A in Class A1 / Section A1
  const stuIdent = `stu_ld_${RUN}`;
  const stuUserRes = await pool.query(
    `INSERT INTO users (school_id, identifier, email, password_hash, is_active)
     VALUES ($1, $2, $3, $4, TRUE)
     RETURNING id`,
    [schoolAId, stuIdent, `${stuIdent}@samagra.test`, pwHash]
  );
  const stuUserId = stuUserRes.rows[0].id;
  createdUserIds.push(stuUserId);
  await pool.query(
    `INSERT INTO user_roles (user_id, role_id)
     VALUES ($1, (SELECT id FROM roles WHERE name = 'STUDENT'))`,
    [stuUserId]
  );
  const stpRes = await pool.query(
    `INSERT INTO student_profiles (school_id, user_id, admission_number, first_name, last_name, current_class_id, current_section_id, is_active)
     VALUES ($1, $2, $3, 'Stu', 'One', $4, $5, TRUE)
     RETURNING id`,
    [schoolAId, stuUserId, `ADM_LD_${RUN}`, classA1Id, sectionA1Id]
  );
  studentAToken = makeJwt({
    userId: stuUserId,
    schoolId: schoolAId,
    identifier: stuIdent,
    email: `${stuIdent}@samagra.test`,
    roles: ['STUDENT'],
    profileId: stpRes.rows[0].id,
    classId: classA1Id,
    sectionId: sectionA1Id,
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

describe('Log Diary backend API, RBAC, module toggle, and cross-tenant isolation', () => {
  let publicEntryId = '';
  let staffOnlyEntryId = '';
  let otherClassEntryId = '';

  test('1. Super Admin toggling log_diary OFF returns 403 MODULE_DISABLED; toggling ON restores 200', async () => {
    const offRes = await request(app)
      .patch(`/api/v1/super-admin/schools/${schoolAId}/config`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ enabledModules: { log_diary: false } });
    expect(offRes.status).toBe(200);

    for (const token of [adminAToken, teacherAToken, studentAToken]) {
      const blocked = await request(app)
        .get('/api/v1/log-diary')
        .set('Authorization', `Bearer ${token}`);
      expect(blocked.status).toBe(403);
      expect(blocked.body.code).toBe('MODULE_DISABLED');
      expect(blocked.body.module).toBe('log_diary');
    }

    const onRes = await request(app)
      .patch(`/api/v1/super-admin/schools/${schoolAId}/config`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ enabledModules: { log_diary: true } });
    expect(onRes.status).toBe(200);

    const allowed = await request(app)
      .get('/api/v1/log-diary')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body.success).toBe(true);
  });

  test('2. Validation rejects missing required fields with 400', async () => {
    const badRes = await request(app)
      .post('/api/v1/log-diary')
      .set('Authorization', `Bearer ${teacherAToken}`)
      .send({ class_id: classA1Id, topic_taught: '   ' });
    expect(badRes.status).toBe(400);
    expect(badRes.body.success).toBe(false);
  });

  test('3. Teacher creates ALL & STAFF_ONLY entries; Student sees only ALL entries for own class and gets 403 on STAFF_ONLY or mutations', async () => {
    const createAll = await request(app)
      .post('/api/v1/log-diary')
      .set('Authorization', `Bearer ${teacherAToken}`)
      .send({
        log_date: TODAY,
        class_id: classA1Id,
        section_id: sectionA1Id,
        subject_id: subjectAId,
        period_number: 2,
        topic_taught: 'Quadratic Equations',
        classwork: 'Solved exercises 1 to 5',
        homework: 'Complete Q6 to Q10',
        remarks: 'Good participation',
        visibility: 'ALL',
      });
    expect(createAll.status).toBe(201);
    publicEntryId = createAll.body.data.id;
    expect(createAll.body.data.teacher_id).toBe(teacherAUserId);
    expect(createAll.body.data.visibility).toBe('ALL');

    const createStaffOnly = await request(app)
      .post('/api/v1/log-diary')
      .set('Authorization', `Bearer ${teacherAToken}`)
      .send({
        log_date: TODAY,
        class_id: classA1Id,
        section_id: sectionA1Id,
        subject_id: subjectAId,
        period_number: 3,
        topic_taught: 'Internal Moderation Notes',
        remarks: 'Watch pacing for slower learners',
        visibility: 'STAFF_ONLY',
      });
    expect(createStaffOnly.status).toBe(201);
    staffOnlyEntryId = createStaffOnly.body.data.id;

    // Also create an ALL entry in Class 2 so we verify Student A doesn't see Class 2 entries
    const createOtherClass = await request(app)
      .post('/api/v1/log-diary')
      .set('Authorization', `Bearer ${teacherAToken}`)
      .send({
        log_date: TODAY,
        class_id: classA2Id,
        section_id: sectionA2Id,
        topic_taught: 'Class 2 Geometry',
        visibility: 'ALL',
      });
    expect(createOtherClass.status).toBe(201);
    otherClassEntryId = createOtherClass.body.data.id;

    // Student lists entries -> sees ONLY publicEntryId (Class 1 + ALL)
    const stuList = await request(app)
      .get(`/api/v1/log-diary?class_id=${classA2Id}`) // attempt to override class_id
      .set('Authorization', `Bearer ${studentAToken}`);
    expect(stuList.status).toBe(200);
    const stuIds = stuList.body.data.entries.map((e: any) => e.id);
    expect(stuIds).toContain(publicEntryId);
    expect(stuIds).not.toContain(staffOnlyEntryId);
    expect(stuIds).not.toContain(otherClassEntryId);

    // Student querying STAFF_ONLY explicitly -> 403
    const stuStaffOnly = await request(app)
      .get('/api/v1/log-diary?visibility=STAFF_ONLY')
      .set('Authorization', `Bearer ${studentAToken}`);
    expect(stuStaffOnly.status).toBe(403);

    // Student attempting /summary, POST, PUT, DELETE -> 403
    expect(
      (await request(app).get('/api/v1/log-diary/summary').set('Authorization', `Bearer ${studentAToken}`)).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/log-diary')
          .set('Authorization', `Bearer ${studentAToken}`)
          .send({ class_id: classA1Id, topic_taught: 'Hack' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .put(`/api/v1/log-diary/${publicEntryId}`)
          .set('Authorization', `Bearer ${studentAToken}`)
          .send({ topic_taught: 'Hack' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(`/api/v1/log-diary/${publicEntryId}`)
          .set('Authorization', `Bearer ${studentAToken}`)
      ).status
    ).toBe(403);

    // Teacher A2 cannot edit or delete Teacher A1's entry -> 403
    expect(
      (
        await request(app)
          .put(`/api/v1/log-diary/${publicEntryId}`)
          .set('Authorization', `Bearer ${teacherA2Token}`)
          .send({ topic_taught: 'Hijacked' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(`/api/v1/log-diary/${publicEntryId}`)
          .set('Authorization', `Bearer ${teacherA2Token}`)
      ).status
    ).toBe(403);
    expect(teacherA2UserId).toBeTruthy();
  });

  test('4. School Admin edits Teacher entry (recording updated_by and edit_note) and checks daily summary', async () => {
    const editRes = await request(app)
      .put(`/api/v1/log-diary/${publicEntryId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        topic_taught: 'Quadratic Equations (Revised)',
        edit_note: 'Added extra practice homework',
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.topic_taught).toBe('Quadratic Equations (Revised)');
    expect(editRes.body.data.updated_by).toBe(adminAUserId);
    expect(editRes.body.data.edit_note).toBe('Added extra practice homework');

    const summaryRes = await request(app)
      .get(`/api/v1/log-diary/summary?log_date=${TODAY}`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.total_entries).toBeGreaterThanOrEqual(3);
    expect(summaryRes.body.data.edited_entries).toBeGreaterThanOrEqual(1);
    // School A has 12 classes; 2 have entries -> pending_classes_count should be 10
    expect(summaryRes.body.data.pending_classes_count).toBe(10);
  });

  test('5. Cross-tenant isolation: School B admin/teacher cannot read, edit, or delete School A entries', async () => {
    const listB = await request(app)
      .get('/api/v1/log-diary')
      .set('Authorization', `Bearer ${adminBToken}`);
    expect(listB.status).toBe(200);
    expect(listB.body.data.entries).toHaveLength(0);

    const editB = await request(app)
      .put(`/api/v1/log-diary/${publicEntryId}`)
      .set('Authorization', `Bearer ${adminBToken}`)
      .send({ topic_taught: 'Cross Tenant Attack' });
    expect([403, 404]).toContain(editB.status);

    const delB = await request(app)
      .delete(`/api/v1/log-diary/${publicEntryId}`)
      .set('Authorization', `Bearer ${teacherBToken}`);
    expect([403, 404]).toContain(delB.status);

    // School A Admin can delete an entry cleanly
    const delA = await request(app)
      .delete(`/api/v1/log-diary/${otherClassEntryId}`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(delA.status).toBe(200);
    expect(delA.body.data.deleted).toBe(true);
  });
});
