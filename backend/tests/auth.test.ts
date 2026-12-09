import request from 'supertest';
import app from '../src/app';
import { pool } from '../src/config/db.config';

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
});
