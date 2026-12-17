import crypto from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import app, { isAllowedCorsOrigin } from '../src/app';
import { pool } from '../src/config/db.config';
import { env } from '../src/config/env.config';
import { feePool } from '../src/modules/fees/fee.lib';
import { AdminRepository } from '../src/modules/admin/admin.repository';
import { invalidateUserStatusCache } from '../src/middlewares/auth.middleware';
import { createRateLimiter } from '../src/middlewares/rateLimit.middleware';
import { enforceStudentScope, enforceWingScope } from '../src/middlewares/scope.middleware';
import { ExamsRepository } from '../src/modules/exams/exams.repository';
import { ExamsService } from '../src/modules/exams/exams.service';

describe('P0 Security Hotfix Regression Tests', () => {
  const RUN = crypto.randomBytes(3).toString('hex').toLowerCase();
  const createdSchoolIds: string[] = [];
  const createdUserIds: string[] = [];

  let superAdminToken = '';
  let schoolAId = '';
  let schoolBId = '';
  let adminAToken = '';
  let adminBToken = '';
  let wingAId = '';
  let wingBId = '';
  let classBId = '';
  let sectionBId = '';

  beforeAll(async () => {
    const saIdRes = await pool.query(
      `INSERT INTO users (school_id, identifier, email, password_hash, is_active)
       VALUES (NULL, $1, $2, 'x', TRUE)
       RETURNING id`,
      [`sa_sec_${RUN}`, `sa_sec_${RUN}@samagra.test`]
    );
    const saUserId = saIdRes.rows[0].id;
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
        identifier: `sa_sec_${RUN}`,
        email: `sa_sec_${RUN}@samagra.test`,
        roles: ['SUPER_ADMIN'],
        profileId: null,
        wingId: null,
        classId: null,
        sectionId: null,
      },
      env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    const onboardA = await request(app)
      .post('/api/v1/super-admin/schools')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: `SecAudit School A ${RUN}`,
        code: `SECA${RUN.toUpperCase()}`,
        adminName: 'Admin A',
        adminEmail: `seca_admin_${RUN}@samagra.test`,
        adminPassword: 'Password@123',
      });
    expect(onboardA.status).toBe(201);
    schoolAId = onboardA.body.data.school.id;
    createdSchoolIds.push(schoolAId);

    const onboardB = await request(app)
      .post('/api/v1/super-admin/schools')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: `SecAudit School B ${RUN}`,
        code: `SECB${RUN.toUpperCase()}`,
        adminName: 'Admin B',
        adminEmail: `secb_admin_${RUN}@samagra.test`,
        adminPassword: 'Password@123',
      });
    expect(onboardB.status).toBe(201);
    schoolBId = onboardB.body.data.school.id;
    createdSchoolIds.push(schoolBId);

    const loginA = await request(app).post('/api/v1/auth/login').send({
      identifier: onboardA.body.data.adminCredentials.identifier,
      password: 'Password@123',
    });
    expect(loginA.status).toBe(200);
    adminAToken = loginA.body.data.token;

    const loginB = await request(app).post('/api/v1/auth/login').send({
      identifier: onboardB.body.data.adminCredentials.identifier,
      password: 'Password@123',
    });
    expect(loginB.status).toBe(200);
    adminBToken = loginB.body.data.token;

    // Fetch wing, class, section, academic year in School A & B
    const wingARes = await pool.query('SELECT id FROM wings WHERE school_id = $1 LIMIT 1', [schoolAId]);
    wingAId = wingARes.rows[0].id;
    const wingBRes = await pool.query('SELECT id FROM wings WHERE school_id = $1 LIMIT 1', [schoolBId]);
    wingBId = wingBRes.rows[0].id;

    const classBRes = await pool.query(
      `SELECT c.id AS class_id, s.id AS section_id
       FROM classes c JOIN sections s ON s.class_id = c.id
       WHERE c.school_id = $1 LIMIT 1`,
      [schoolBId]
    );
    classBId = classBRes.rows[0].class_id;
    sectionBId = classBRes.rows[0].section_id;

    // Seed student, student leave, and homework in School B
    const studentBUserRes = await pool.query(
      `INSERT INTO users (school_id, identifier, password_hash, is_active)
       VALUES ($1, $2, 'x', TRUE) RETURNING id`,
      [schoolBId, `stu_sec_${RUN}`]
    );
    await pool.query(
      `INSERT INTO user_roles (user_id, role_id) VALUES ($1, (SELECT id FROM roles WHERE name = 'STUDENT'))`,
      [studentBUserRes.rows[0].id]
    );
    const stuBRes = await pool.query(
      `INSERT INTO student_profiles (user_id, admission_number, first_name, last_name, current_class_id, current_section_id)
       VALUES ($1, $2, 'StuB', 'Test', $3, $4) RETURNING id`,
      [studentBUserRes.rows[0].id, `ADMSEC_${RUN}`, classBId, sectionBId]
    );
    const studentBId = stuBRes.rows[0].id;

    await pool.query(
      `INSERT INTO student_leaves (school_id, student_id, class_id, section_id, start_date, end_date, reason, status)
       VALUES ($1, $2, $3, $4, '2026-12-01', '2026-12-02', 'School B medical leave', 'PENDING')`,
      [schoolBId, studentBId, classBId, sectionBId]
    );

    const subBRes = await pool.query(
      `INSERT INTO subjects (school_id, name, code) VALUES ($1, 'Physics', $2) RETURNING id`,
      [schoolBId, `PHY_${RUN.toUpperCase()}`]
    );
    const subjectBId = subBRes.rows[0].id;
    const staffBRes = await pool.query('SELECT id FROM staff_profiles WHERE user_id = $1 LIMIT 1', [
      loginB.body.data.user.id,
    ]);
    await pool.query(
      `INSERT INTO homework_assignments (school_id, class_id, section_id, subject_id, assigned_by_staff_id, title, description, due_date)
       VALUES ($1, $2, $3, $4, $5, 'School B Secret Homework', 'Confidential assignment', '2026-12-30')`,
      [schoolBId, classBId, sectionBId, subjectBId, staffBRes.rows[0].id]
    );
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

  describe('Cross-tenant IDOR prevention', () => {
    it('denies cross-tenant datesheet summary access and unallocated teacher access in ExamsService/Repository', async () => {
      const dsBId = '11111111-1111-4111-8111-111111111111';
      const exBId = '22222222-2222-4222-8222-222222222222';
      const querySpy = jest.spyOn(pool, 'query').mockImplementation((async (sql: string, params?: any[]) => {
        if (sql.includes('FROM exam_datesheets ds') && sql.includes('e.school_id = $2')) {
          const requestedSchoolId = params?.[1];
          if (requestedSchoolId !== schoolBId) {
            return { rows: [] } as any;
          }
          return {
            rows: [
              {
                id: dsBId,
                exam_id: exBId,
                school_id: schoolBId,
                class_id: classBId,
                section_id: sectionBId,
                subject_id: '33333333-3333-4333-8333-333333333333',
              },
            ],
          } as any;
        }
        if (sql.includes('teacher_subject_allocations')) {
          return { rows: [] } as any;
        }
        if (sql.includes('GROUP BY ds.id, sub.name, ds.max_marks')) {
          expect(sql).toContain('e.school_id = $3');
          expect(sql).toContain('ds.exam_id = $2');
          return {
            rows: [{ datesheet_id: dsBId, subject_name: 'Physics', max_marks: 100, total_students: 1 }],
          } as any;
        }
        return { rows: [] } as any;
      }) as any);

      const schoolAAdmin: any = { userId: 'u-a', schoolId: schoolAId, roles: ['ADMIN'] };
      const schoolBTeacher: any = { userId: 'u-tb', schoolId: schoolBId, roles: ['TEACHER'], profileId: 't-b' };
      const schoolBAdmin: any = { userId: 'u-b', schoolId: schoolBId, roles: ['ADMIN'] };

      await expect(ExamsService.getDatesheetSummary(schoolAAdmin, exBId, dsBId)).rejects.toMatchObject({
        statusCode: 404,
      });
      await expect(ExamsService.getDatesheetSummary(schoolBTeacher, exBId, dsBId)).rejects.toMatchObject({
        statusCode: 403,
      });
      const okSummary = await ExamsService.getDatesheetSummary(schoolBAdmin, exBId, dsBId);
      expect(okSummary.datesheet_id).toBe(dsBId);
      expect(querySpy).toHaveBeenCalled();
    });

    it('denies cross-tenant report card generation and approval and passes school_id to repository SQL', async () => {
      const exAId = '44444444-4444-4444-8444-444444444444';
      const querySpy = jest.spyOn(pool, 'query').mockImplementation((async (sql: string, params?: any[]) => {
        if (sql.includes('FROM exams e') && sql.includes('e.school_id = $2')) {
          return { rows: [{ id: exAId, school_id: schoolAId }] } as any;
        }
        if (sql.includes('FROM classes c') && sql.includes('JOIN sections s')) {
          expect(params?.[2]).toBe(schoolAId);
          return { rows: [] } as any; // classB/sectionB does NOT belong to schoolA
        }
        return { rows: [] } as any;
      }) as any);

      const schoolAAdmin: any = { userId: 'u-a', schoolId: schoolAId, roles: ['ADMIN'], profileId: 'p-a' };
      await expect(
        ExamsService.generateReportCards(schoolAAdmin, exAId, classBId, sectionBId, 'Probe')
      ).rejects.toMatchObject({ statusCode: 404 });
      await expect(
        ExamsService.approveReportCards(schoolAAdmin, exAId, classBId, sectionBId)
      ).rejects.toMatchObject({ statusCode: 404 });

      await ExamsRepository.approveClassReportCards(schoolAId, exAId, classBId, sectionBId, 'p-a');
      expect(querySpy).toHaveBeenCalledWith(
        expect.stringContaining('AND e.school_id = $5'),
        ['p-a', exAId, classBId, sectionBId, schoolAId]
      );

      const clientQuery = jest.fn(async (sql: string) => {
        if (sql === 'BEGIN' || sql === 'ROLLBACK') return { rows: [] } as any;
        if (sql.includes('FROM classes c') && sql.includes('c.school_id = $3')) {
          return { rows: [] } as any;
        }
        return { rows: [] } as any;
      });
      const release = jest.fn();
      jest.spyOn(pool, 'connect').mockImplementation((async () => ({ query: clientQuery, release })) as any);
      await expect(
        ExamsRepository.generateReportCards(schoolAId, exAId, classBId, sectionBId, 'p-a')
      ).rejects.toMatchObject({ statusCode: 404 });
      expect(clientQuery).toHaveBeenCalledWith(
        expect.stringContaining('c.school_id = $3'),
        [classBId, sectionBId, schoolAId]
      );
      expect(release).toHaveBeenCalled();
    });

    it('returns empty results when School A Admin queries School B class/section student leaves', async () => {
      const pendingRes = await request(app)
        .get(`/api/v1/leaves/student/pending-approvals?classId=${classBId}&sectionId=${sectionBId}`)
        .set('Authorization', `Bearer ${adminAToken}`);
      expect(pendingRes.status).toBe(200);
      expect(pendingRes.body.data).toEqual([]);

      const reqRes = await request(app)
        .get(`/api/v1/leaves/student/class-requests?classId=${classBId}&sectionId=${sectionBId}`)
        .set('Authorization', `Bearer ${adminAToken}`);
      expect(reqRes.status).toBe(200);
      expect(reqRes.body.data).toEqual([]);
    });

    it('returns empty results when School A Admin queries School B class/section homework', async () => {
      const hwRes = await request(app)
        .get(`/api/v1/homework/class/${classBId}/${sectionBId}`)
        .set('Authorization', `Bearer ${adminAToken}`);
      expect(hwRes.status).toBe(200);
      expect(hwRes.body.data).toEqual([]);
    });
  });

  describe('Auth fail-closed behavior', () => {
    it('blocks forgot-password/verify with 403 PASSWORD_RESET_DISABLED', async () => {
      const res = await request(app)
        .post('/api/v1/auth/forgot-password/verify')
        .send({ identifier: 'management1', email: 'management1@apex.edu' });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('PASSWORD_RESET_DISABLED');
    });

    it('does NOT fall back to JWT decoded.roles when user has zero DB roles', async () => {
      const rolelessRes = await pool.query(
        `INSERT INTO users (school_id, identifier, password_hash, is_active)
         VALUES ($1, $2, 'x', TRUE) RETURNING id`,
        [schoolAId, `noroles_${RUN}`]
      );
      const rolelessId = rolelessRes.rows[0].id;
      createdUserIds.push(rolelessId);
      invalidateUserStatusCache(rolelessId);

      const forgedClaimsToken = jwt.sign(
        {
          userId: rolelessId,
          schoolId: schoolAId,
          identifier: `noroles_${RUN}`,
          email: null,
          roles: ['ADMIN'],
          profileId: null,
          wingId: null,
          classId: null,
          sectionId: null,
        },
        env.JWT_SECRET,
        { expiresIn: '1h', algorithm: 'HS256' }
      );

      const res = await request(app)
        .get('/api/v1/admin/dashboard/summary')
        .set('Authorization', `Bearer ${forgedClaimsToken}`);
      expect(res.status).toBe(403);
    });
  });

  describe('CORS, Scope Middleware, and Rate Limiting', () => {
    it('rejects arbitrary *.vercel.app origins and localhost in production while keeping dlsc.dlintschool.info and CORS_ORIGINS', () => {
      expect(isAllowedCorsOrigin('https://evil-app.vercel.app', 'production')).toBe(false);
      expect(isAllowedCorsOrigin('http://localhost:3000', 'production')).toBe(false);
      expect(isAllowedCorsOrigin('http://127.0.0.1:3000', 'production')).toBe(false);
      expect(isAllowedCorsOrigin('https://dlsc.dlintschool.info', 'production')).toBe(true);
      expect(isAllowedCorsOrigin('https://srps.samagraerp.in', 'production')).toBe(true);
      expect(
        isAllowedCorsOrigin(
          'https://samagra-web.vercel.app',
          'production',
          new Set(['https://samagra-web.vercel.app'])
        )
      ).toBe(true);
    });

    it('rejects random Vercel origin over HTTP via Express CORS middleware', async () => {
      const res = await request(app).get('/health').set('Origin', 'https://evil-app.vercel.app');
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('enforces wing/school isolation in enforceWingScope and handles undefined req.body in enforceStudentScope', async () => {
      const testApp = express();
      testApp.get(
        '/wing/:wingId',
        (req: any, _res, next) => {
          req.user = {
            userId: 'u1',
            schoolId: schoolAId,
            roles: [String(req.headers['x-role'] || 'TEACHER')],
            wingId: wingAId,
          };
          next();
        },
        enforceWingScope('wingId'),
        (_req, res) => res.status(200).json({ ok: true })
      );
      testApp.get(
        '/stu/:studentId',
        (req: any, _res, next) => {
          req.body = undefined;
          req.user = { userId: 'u2', schoolId: schoolAId, roles: ['STUDENT'], profileId: 'stu-1' };
          next();
        },
        enforceStudentScope('studentId'),
        (_req, res) => res.status(200).json({ ok: true })
      );

      // Teacher in wingA blocked from wingB (another school) and even another wing in same school
      const crossWing = await request(testApp).get(`/wing/${wingBId}`).set('x-role', 'TEACHER');
      expect(crossWing.status).toBe(403);

      // Admin in schoolA blocked from schoolB's wingB
      const adminCrossWing = await request(testApp).get(`/wing/${wingBId}`).set('x-role', 'ADMIN');
      expect(adminCrossWing.status).toBe(403);

      // Admin allowed on own school's wingA
      const adminOwnWing = await request(testApp).get(`/wing/${wingAId}`).set('x-role', 'ADMIN');
      expect(adminOwnWing.status).toBe(200);

      // enforceStudentScope handles undefined req.body safely
      const stuOwn = await request(testApp).get('/stu/stu-1');
      expect(stuOwn.status).toBe(200);
      const stuOther = await request(testApp).get('/stu/stu-2');
      expect(stuOther.status).toBe(403);
    });

    it('enforces HTTP 429 rate limiting via createRateLimiter', async () => {
      const limiterApp = express();
      limiterApp.post(
        '/limited',
        createRateLimiter({ windowMs: 60_000, max: 3, message: 'Rate limited' }),
        (_req, res) => res.status(200).json({ ok: true })
      );

      for (let i = 0; i < 3; i++) {
        const okRes = await request(limiterApp).post('/limited');
        expect(okRes.status).toBe(200);
      }
      const blockedRes = await request(limiterApp).post('/limited');
      expect(blockedRes.status).toBe(429);
      expect(blockedRes.body.code).toBe('RATE_LIMIT_EXCEEDED');
    });
  });
});
