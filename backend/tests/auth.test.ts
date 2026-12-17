import request from 'supertest';
import bcrypt from 'bcrypt';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { SuperAdminService } from '../src/modules/super_admin/super_admin.service';

describe('Authentication API Tests', () => {
  afterAll(async () => {
    await pool.end();
  });

  describe('Password Security in Database', () => {
    it('should never store passwords in plain text', async () => {
      const { rows } = await pool.query(
        "SELECT password_hash FROM users WHERE identifier = 'student1' LIMIT 1"
      );
      expect(rows.length).toBe(1);
      const hash = rows[0].password_hash;
      expect(hash).not.toBe('Password@123');
      expect(hash).toMatch(/^\$2[aby]\$\d{2}\$/); // Bcrypt hash signature
    });
  });

  describe('POST /api/v1/auth/login', () => {
    it('should login successfully with valid credentials and return signed JWT', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          identifier: 'student1',
          password: 'Password@123',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.token).toBeDefined();
      expect(res.body.data.user.identifier).toBe('student1');
      expect(res.body.data.user.roles).toContain('STUDENT');
      expect(res.body.data.user.firstName).toBe('Aarav');
    });

    it('should login successfully using email as identifier', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          identifier: 'management1@apex.edu',
          password: 'Password@123',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.roles).toContain('ADMIN');
    });

    it('should reject with 401 for incorrect password', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          identifier: 'student1',
          password: 'WrongPassword!',
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toContain('Invalid credentials');
    });

    it('should reject with 401 for non-existent identifier', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          identifier: 'ghost_user',
          password: 'Password@123',
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should reject with 400 when required fields are missing', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          identifier: '',
          password: '',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe('Validation Error');
    });
  });

  describe('GET /api/v1/auth/me', () => {
    it('should return authenticated user profile when token is valid', async () => {
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ identifier: 'teacher1', password: 'Password@123' });

      const token = loginRes.body.data.token;

      const meRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${token}`);

      expect(meRes.status).toBe(200);
      expect(meRes.body.success).toBe(true);
      expect(meRes.body.data.identifier).toBe('teacher1');
      expect(meRes.body.data.roles).toContain('TEACHER');
    });

    it('should reject with 401 when token is missing', async () => {
      const res = await request(app).get('/api/v1/auth/me');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should reject with 401 when token is invalid or tampered', async () => {
      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer invalid_tampered_token');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it.each(['SUSPENDED', 'INACTIVE'])(
      'rejects an existing user token when the school is %s',
      async (status) => {
        const loginRes = await request(app)
          .post('/api/v1/auth/login')
          .send({ identifier: 'teacher1', password: 'Password@123' });
        expect(loginRes.status).toBe(200);

        const token = loginRes.body.data.token;
        const schoolId = loginRes.body.data.user.schoolId;
        const originalStatus = await pool.query(
          'SELECT status FROM schools WHERE id = $1',
          [schoolId]
        );
        expect(originalStatus.rows).toHaveLength(1);

        try {
          const beforeSuspension = await request(app)
            .get('/api/v1/auth/me')
            .set('Authorization', `Bearer ${token}`);
          expect(beforeSuspension.status).toBe(200);

          await pool.query('UPDATE schools SET status = $1 WHERE id = $2', [status, schoolId]);

          const afterSuspension = await request(app)
            .get('/api/v1/auth/me')
            .set('Authorization', `Bearer ${token}`);
          expect(afterSuspension.status).toBe(403);
          expect(afterSuspension.body.error).toMatch(/school is suspended or inactive/i);
        } finally {
          await pool.query(
            'UPDATE schools SET status = $1 WHERE id = $2',
            [originalStatus.rows[0].status, schoolId]
          );
        }
      }
    );
  });

  describe('Unified Cross-Role Authentication (Employee Code, Admission No, Casing, Leading @)', () => {
    it('should login a newly created teacher using their Employee Code, lowercase, and @ identifier', async () => {
      // 1. Login as admin to create staff
      const adminLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ identifier: 'admin', password: 'Password@123' });
      expect(adminLogin.status).toBe(200);
      const adminToken = adminLogin.body.data.token;

      const randomSuffix = Math.floor(1000 + Math.random() * 9000);
      const empCode = `EMP-TCH-${randomSuffix}`;
      const username = `teacher_pooja_${randomSuffix}`;

      const newTeacher = await request(app)
        .post('/api/v1/admin/staff')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          first_name: 'Pooja',
          last_name: 'Verma',
          employee_code: empCode,
          identifier: username,
          password: 'Teacher@123',
          role: 'TEACHER',
        });
      expect(newTeacher.status).toBe(201);

      // 2. Login using exact Employee Code
      const empLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ identifier: empCode, password: 'Teacher@123' });
      expect(empLogin.status).toBe(200);
      expect(empLogin.body.data.user.roles).toContain('TEACHER');
      expect(empLogin.body.data.user.profileId).toBeDefined();

      // 3. Login using lowercase Employee Code
      const lowerEmpLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ identifier: empCode.toLowerCase(), password: 'Teacher@123' });
      expect(lowerEmpLogin.status).toBe(200);

      // 4. Login using the username the system gave, with a leading '@' (as copied from the web table)
      const made = await pool.query(
        `SELECT u.identifier FROM users u JOIN staff_profiles sp ON sp.user_id = u.id WHERE sp.employee_code = $1`, [empCode]);
      expect(made.rows[0].identifier).toBeTruthy();
      const atLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ identifier: `@${made.rows[0].identifier}`, password: 'Teacher@123' });
      expect(atLogin.status).toBe(200);
    });
  });

  describe('Module 1 QA: Subdomain Isolation, CORS, and School Code Validation', () => {
    describe('CORS Origin & Preflight Policy', () => {
      it.each([
        'https://srps.samagraerp.in',
        'https://admin.samagraerp.in',
        'https://samagraerp.in',
        'https://dlsc.dlintschool.info',
        'http://localhost:3000',
      ])('allows trusted origin %s with credentials', async (origin) => {
        const res = await request(app).get('/health').set('Origin', origin);
        expect(res.status).toBe(200);
        expect(res.headers['access-control-allow-origin']).toBe(origin);
        expect(res.headers['access-control-allow-credentials']).toBe('true');
      });

      it.each([
        'https://evil-samagraerp.in',
        'https://evil-app.vercel.app',
      ])('blocks untrusted origin %s', async (origin) => {
        const res = await request(app)
          .get('/health')
          .set('Origin', origin);
        expect(res.headers['access-control-allow-origin']).toBeUndefined();
      });

      it('returns expected CORS methods and headers on preflight OPTIONS', async () => {
        const res = await request(app)
          .options('/api/v1/auth/login')
          .set('Origin', 'https://srps.samagraerp.in')
          .set('Access-Control-Request-Method', 'POST')
          .set('Access-Control-Request-Headers', 'Content-Type,Authorization');
        expect(res.status).toBe(204);
        expect(res.headers['access-control-allow-origin']).toBe('https://srps.samagraerp.in');
        expect(res.headers['access-control-allow-methods']).toContain('POST');
        expect(res.headers['access-control-allow-headers']).toContain('Authorization');
      });
    });

    describe('School-Scoped Login Isolation', () => {
      it('rejects non-existent school_code with 401', async () => {
        const res = await request(app)
          .post('/api/v1/auth/login')
          .send({
            identifier: 'student1',
            password: 'Password@123',
            school_code: 'NOEXIST999',
          });
        expect(res.status).toBe(401);
      });

      it.each(['SUSPENDED', 'INACTIVE'])(
        'rejects login when target school is %s',
        async (status) => {
          const code = `QaSt${Math.floor(1000 + Math.random() * 9000)}`;
          const onboarded = await SuperAdminService.onboardSchool({
            name: 'QA Status School',
            code,
            adminName: 'QA Admin',
            adminEmail: `qa_status_${code.toLowerCase()}@example.com`,
            adminPassword: 'Password@123',
          });
          const schoolId = onboarded.school.id;

          try {
            await pool.query('UPDATE schools SET status = $1 WHERE id = $2', [status, schoolId]);
            const res = await request(app)
              .post('/api/v1/auth/login')
              .send({
                identifier: onboarded.adminCredentials.identifier,
                password: 'Password@123',
                school_code: code,
              });
            expect(res.status).toBe(403);
            expect(res.body.error).toMatch(/suspended/i);
          } finally {
            await pool.query('DELETE FROM schools WHERE id = $1', [schoolId]);
          }
        }
      );

      it('rejects valid School A credentials when logging into School B school_code', async () => {
        const suffix = Math.floor(1000 + Math.random() * 9000);
        const schoolA = await SuperAdminService.onboardSchool({
          name: 'QA School A',
          code: `SchA${suffix}`,
          adminName: 'Admin A',
          adminEmail: `qa_a_${suffix}@example.com`,
          adminPassword: 'Password@123',
        });
        const schoolB = await SuperAdminService.onboardSchool({
          name: 'QA School B',
          code: `SchB${suffix}`,
          adminName: 'Admin B',
          adminEmail: `qa_b_${suffix}@example.com`,
          adminPassword: 'Password@123',
        });

        try {
          const crossRes = await request(app)
            .post('/api/v1/auth/login')
            .send({
              identifier: schoolA.adminCredentials.identifier,
              password: 'Password@123',
              school_code: schoolB.school.code,
            });
          expect(crossRes.status).toBe(401);
        } finally {
          await pool.query('DELETE FROM schools WHERE id = ANY($1::uuid[])', [
            [schoolA.school.id, schoolB.school.id],
          ]);
        }
      });

      it('rejects SUPER_ADMIN attempting to log into a school-scoped portal', async () => {
        const suffix = Math.floor(1000 + Math.random() * 9000);
        const school = await SuperAdminService.onboardSchool({
          name: 'QA SuperGuard School',
          code: `SupG${suffix}`,
          adminName: 'Admin Guard',
          adminEmail: `qa_supg_${suffix}@example.com`,
          adminPassword: 'Password@123',
        });
        const superIdent = `qa_super_${suffix}`;
        const passwordHash = await bcrypt.hash('SuperPass@123', 10);
        const userRes = await pool.query(
          `INSERT INTO users (school_id, identifier, email, password_hash, is_active)
           VALUES ($1, $2, $3, $4, TRUE) RETURNING id`,
          [school.school.id, superIdent, `${superIdent}@example.com`, passwordHash]
        );
        const superUserId = userRes.rows[0].id;
        await pool.query(
          `INSERT INTO user_roles (user_id, role_id)
           SELECT $1, id FROM roles WHERE name = 'SUPER_ADMIN' LIMIT 1`,
          [superUserId]
        );

        try {
          const res = await request(app)
            .post('/api/v1/auth/login')
            .send({
              identifier: superIdent,
              password: 'SuperPass@123',
              school_code: school.school.code,
            });
          expect(res.status).toBe(401);
        } finally {
          await pool.query('DELETE FROM users WHERE id = $1', [superUserId]);
          await pool.query('DELETE FROM schools WHERE id = $1', [school.school.id]);
        }
      });
    });

    describe('SuperAdmin School Code Rules (4+ Alphanumeric, Mixed-Case, Duplicate Guard)', () => {
      it('accepts mixed-case 4+ char alphanumeric codes and rejects <4 chars, symbols, spaces, and case-insensitive duplicates', async () => {
        const suffix = Math.floor(10 + Math.random() * 89);
        const mixedCode = `srps${suffix}`; // 6 chars lowercase
        const upperDupCode = `SRPS${suffix}`; // case-insensitive duplicate
        const altMixedCode = `Apex${suffix}`; // mixed-case 6 chars

        const createdIds: string[] = [];
        try {
          const created = await SuperAdminService.onboardSchool({
            name: 'QA Mixed Case School',
            code: mixedCode,
            adminName: 'QA Mixed Admin',
            adminEmail: `qa_mixed_${suffix}@example.com`,
          });
          createdIds.push(created.school.id);
          expect(created.school.code).toBe(mixedCode);

          await expect(
            SuperAdminService.onboardSchool({
              name: 'QA Dup School',
              code: upperDupCode,
              adminName: 'QA Dup Admin',
              adminEmail: `qa_dup_${suffix}@example.com`,
            })
          ).rejects.toThrow('SCHOOL_CODE_EXISTS');

          for (const badCode of ['srp', 'sr-ps', 'sr ps']) {
            await expect(
              SuperAdminService.onboardSchool({
                name: 'QA Bad Code School',
                code: badCode,
                adminName: 'QA Bad Admin',
                adminEmail: `qa_bad_${suffix}_${badCode.replace(/\W/g, '')}@example.com`,
              })
            ).rejects.toThrow(/at least 4 alphanumeric/i);
          }

          const updated = await SuperAdminService.updateSchoolConfig(created.school.id, {
            code: altMixedCode,
          });
          expect(updated.code).toBe(altMixedCode);

          for (const badCode of ['srp', 'sr-ps', 'sr ps']) {
            await expect(
              SuperAdminService.updateSchoolConfig(created.school.id, { code: badCode })
            ).rejects.toThrow(/at least 4 alphanumeric/i);
          }
        } finally {
          if (createdIds.length > 0) {
            await pool.query('DELETE FROM schools WHERE id = ANY($1::uuid[])', [createdIds]);
          }
        }
      });
    });
  });
});
