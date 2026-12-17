import crypto from 'node:crypto';
import { Writable } from 'node:stream';
import pino from 'pino';
import request from 'supertest';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { parseEnv, safeParseEnv } from '../src/config/env.config';
import { REDACT_PATHS } from '../src/utils/logger';
import { SESSION_COOKIE_NAME } from '../src/utils/authCookie';

describe('P2 Architecture Hardening: HttpOnly Cookies, CSRF, Token Revocation, Zod & Pino Redaction', () => {
  const RUN = crypto.randomBytes(3).toString('hex').toLowerCase();
  let schoolId = '';
  let adminUserId = '';
  let studentUserId = '';
  let studentProfileId = '';
  const studentIdentifier = `p2_stu_${RUN}`;
  const adminIdentifier = `p2_adm_${RUN}`;

  beforeAll(async () => {
    const sRes = await pool.query(
      `INSERT INTO schools (name, code, status) VALUES ($1, $2, 'ACTIVE') RETURNING id`,
      [`P2 Test School ${RUN}`, `P2S${RUN.toUpperCase()}`]
    );
    schoolId = sRes.rows[0].id;

    // Seed an active class & section? Not strictly required unless needed; let's create admin + student users directly with valid bcrypt hash
    const bcrypt = await import('bcrypt');
    const hash = await bcrypt.hash('Initial@123', 12);

    const admRes = await pool.query(
      `INSERT INTO users (school_id, identifier, email, password_hash, is_active, token_version)
       VALUES ($1, $2, $3, $4, TRUE, 1) RETURNING id`,
      [schoolId, adminIdentifier, `${adminIdentifier}@samagra.test`, hash]
    );
    adminUserId = admRes.rows[0].id;
    await pool.query(
      `INSERT INTO user_roles (user_id, role_id)
       VALUES ($1, (SELECT id FROM roles WHERE name = 'ADMIN')) ON CONFLICT DO NOTHING`,
      [adminUserId]
    );

    const stuRes = await pool.query(
      `INSERT INTO users (school_id, identifier, email, password_hash, is_active, token_version)
       VALUES ($1, $2, $3, $4, TRUE, 1) RETURNING id`,
      [schoolId, studentIdentifier, `${studentIdentifier}@samagra.test`, hash]
    );
    studentUserId = stuRes.rows[0].id;
    await pool.query(
      `INSERT INTO user_roles (user_id, role_id)
       VALUES ($1, (SELECT id FROM roles WHERE name = 'STUDENT')) ON CONFLICT DO NOTHING`,
      [studentUserId]
    );

    const spRes = await pool.query(
      `INSERT INTO student_profiles (user_id, school_id, admission_number, first_name, last_name, is_active)
       VALUES ($1, $2, $3, 'Riya', 'Verma', TRUE) RETURNING id`,
      [studentUserId, schoolId, `ADM${RUN.toUpperCase()}`]
    );
    studentProfileId = spRes.rows[0].id;
  });

  afterAll(async () => {
    if (schoolId) {
      await pool.query('DELETE FROM schools WHERE id = $1', [schoolId]);
    }
    await pool.end();
  });

  describe('Environment Cookie & TTL Defaults', () => {
    it('configures bounded JWT TTLs and cookie defaults cleanly', () => {
      const parsed = parseEnv({ NODE_ENV: 'test' });
      expect(parsed.JWT_EXPIRES_IN).toBe('7d');
      expect(parsed.JWT_WEB_EXPIRES_IN).toBe('7d');
      expect(parsed.JWT_MOBILE_EXPIRES_IN).toBe('30d');
      expect(parsed.COOKIE_SAME_SITE).toBe('lax');

      const prodNone = safeParseEnv({
        NODE_ENV: 'production',
        JWT_SECRET: 'x'.repeat(64),
        COOKIE_SAME_SITE: 'none',
        LOG_LEVEL: 'info',
      });
      expect(prodNone.success).toBe(true);
    });
  });

  describe('HttpOnly Cookie Auth, Logout Clearing, CSRF Check & Mobile Bearer Preservation', () => {
    it('sets HttpOnly SameSite cookie on web login (without returning token in JSON), authenticates /me, enforces CSRF on writes, and clears on /logout', async () => {
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({
          identifier: adminIdentifier,
          password: 'Initial@123',
          clientType: 'web',
        });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.data.token).toBeUndefined();
      expect(loginRes.body.data.user.identifier).toBe(adminIdentifier);

      const rawHeader = loginRes.headers['set-cookie'];
      const rawSetCookie = Array.isArray(rawHeader) ? rawHeader : rawHeader ? [rawHeader] : [];
      const sessionCookieHeader = rawSetCookie.find((c) =>
        c.startsWith(`${SESSION_COOKIE_NAME}=`)
      );
      expect(sessionCookieHeader).toBeDefined();
      expect(sessionCookieHeader).toMatch(/HttpOnly/i);
      expect(sessionCookieHeader).toMatch(/SameSite=Lax/i);

      const cookiePair = sessionCookieHeader!.split(';')[0];

      // 1. Cookie authenticates GET /auth/me
      const meRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Cookie', cookiePair);
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.identifier).toBe(adminIdentifier);

      // 2. Cookie-authenticated state-changing request WITHOUT X-Requested-With / trusted Origin is blocked (CSRF protection)
      const csrfBlocked = await request(app)
        .post('/api/v1/notices')
        .set('Cookie', cookiePair)
        .send({ title: 'Forged CSRF', content: 'Should fail' });
      expect(csrfBlocked.status).toBe(403);
      expect(csrfBlocked.body.code).toBe('CSRF_VALIDATION_FAILED');

      // 3. Untrusted Origin on cookie-authenticated write is rejected even with X-Requested-With
      const evilOriginBlocked = await request(app)
        .post('/api/v1/notices')
        .set('Cookie', cookiePair)
        .set('Origin', 'https://evil-site.example')
        .set('X-Requested-With', 'XMLHttpRequest')
        .send({ title: 'Evil Origin', content: 'Should fail' });
      expect(evilOriginBlocked.status).toBe(403);
      expect(evilOriginBlocked.body.code).toBe('CSRF_VALIDATION_FAILED');

      // 4. Valid X-Requested-With + Cookie succeeds
      const validWrite = await request(app)
        .post('/api/v1/notices')
        .set('Cookie', cookiePair)
        .set('X-Requested-With', 'XMLHttpRequest')
        .send({ title: `Cookie Notice ${RUN}`, content: 'Verified cookie write', target_role: 'ALL' });
      expect(validWrite.status).toBe(201);

      // 5. Logout clears the cookie
      const logoutRes = await request(app)
        .post('/api/v1/auth/logout')
        .set('Cookie', cookiePair)
        .set('X-Requested-With', 'XMLHttpRequest');
      expect(logoutRes.status).toBe(200);
      const rawLogoutHeader = logoutRes.headers['set-cookie'];
      const logoutCookies = Array.isArray(rawLogoutHeader)
        ? rawLogoutHeader
        : rawLogoutHeader
        ? [rawLogoutHeader]
        : [];
      const clearedCookie = logoutCookies.find((c) =>
        c.startsWith(`${SESSION_COOKIE_NAME}=`)
      );
      expect(clearedCookie).toBeDefined();
      expect(clearedCookie).toMatch(/Expires=Thu, 01 Jan 1970|samagra_session=;/i);
    });

    it('preserves mobile Authorization: Bearer JWT authentication', async () => {
      const mobileLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({
          identifier: studentIdentifier,
          password: 'Initial@123',
          clientType: 'mobile',
        });

      expect(mobileLogin.status).toBe(200);
      const bearerToken = mobileLogin.body.data.token;
      expect(typeof bearerToken).toBe('string');
      expect(bearerToken.length).toBeGreaterThan(20);

      const meRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${bearerToken}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.identifier).toBe(studentIdentifier);
    });
  });

  describe('Token Version Session Revocation on Password Change & Admin Reset', () => {
    it('immediately rejects old JWTs with 401 after user changes password or admin resets password', async () => {
      const login1 = await request(app)
        .post('/api/v1/auth/login')
        .send({ identifier: studentIdentifier, password: 'Initial@123' });
      expect(login1.status).toBe(200);
      const oldToken1 = login1.body.data.token;

      // Change password via self-service authenticated endpoint
      const changeRes = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${oldToken1}`)
        .send({ currentPassword: 'Initial@123', newPassword: 'Changed@456' });
      expect(changeRes.status).toBe(200);

      // Old JWT is rejected immediately with 401 SESSION_REVOKED
      const staleRes1 = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${oldToken1}`);
      expect(staleRes1.status).toBe(401);
      expect(staleRes1.body.code).toBe('SESSION_REVOKED');

      // New login succeeds with updated token_version
      const login2 = await request(app)
        .post('/api/v1/auth/login')
        .send({ identifier: studentIdentifier, password: 'Changed@456' });
      expect(login2.status).toBe(200);
      const oldToken2 = login2.body.data.token;

      // Admin logs in and resets the student password
      const admLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ identifier: adminIdentifier, password: 'Initial@123' });
      expect(admLogin.status).toBe(200);
      const admToken = admLogin.body.data.token;

      const adminResetRes = await request(app)
        .post(`/api/v1/admin/students/${studentProfileId}/reset-password`)
        .set('Authorization', `Bearer ${admToken}`)
        .send({ password: 'ResetPass@789' });
      expect(adminResetRes.status).toBe(200);

      // JWT from before admin reset is immediately rejected with 401
      const staleRes2 = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${oldToken2}`);
      expect(staleRes2.status).toBe(401);
      expect(staleRes2.body.code).toBe('SESSION_REVOKED');

      // New password works
      const login3 = await request(app)
        .post('/api/v1/auth/login')
        .send({ identifier: studentIdentifier, password: 'ResetPass@789' });
      expect(login3.status).toBe(200);
    });
  });

  describe('Zod Input Validation (400)', () => {
    it('rejects malformed payloads and invalid UUIDs across academics, notices, auth, and admin routes', async () => {
      const admLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ identifier: adminIdentifier, password: 'Initial@123' });
      const admToken = admLogin.body.data.token;

      // 1. Academics: invalid subject type and unknown extra property
      const badSubject = await request(app)
        .post('/api/v1/academics/subjects')
        .set('Authorization', `Bearer ${admToken}`)
        .send({ name: 'Physics', code: `PHY${RUN}`, type: 'INVALID_TYPE', hacker: true });
      expect(badSubject.status).toBe(400);

      // 2. Academics: non-UUID param
      const badSubId = await request(app)
        .patch('/api/v1/academics/subjects/not-a-uuid')
        .set('Authorization', `Bearer ${admToken}`)
        .send({ name: 'Physics' });
      expect(badSubId.status).toBe(400);

      // 3. Notices: missing title, invalid priority, non-UUID target_class_id
      const badNotice = await request(app)
        .post('/api/v1/notices')
        .set('Authorization', `Bearer ${admToken}`)
        .send({ title: '', content: 'Body', target_class_id: 'not-uuid', priority: 'SUPER_URGENT' });
      expect(badNotice.status).toBe(400);

      // 4. Admin: javascript: photo URL rejected
      const badPhoto = await request(app)
        .patch(`/api/v1/admin/students/${studentProfileId}/photo`)
        .set('Authorization', `Bearer ${admToken}`)
        .send({ photo_url: 'javascript:alert(1)' });
      expect(badPhoto.status).toBe(400);

      // 5. Admin: empty homework payload rejected
      const badHw = await request(app)
        .post('/api/v1/admin/homework')
        .set('Authorization', `Bearer ${admToken}`)
        .send({ title: 'Math HW' });
      expect(badHw.status).toBe(400);

      // 6. Admin: non-UUID username update param rejected
      const badUsernameParam = await request(app)
        .patch('/api/v1/admin/students/not-a-uuid/username')
        .set('Authorization', `Bearer ${admToken}`)
        .send({ username: 'valid_user' });
      expect(badUsernameParam.status).toBe(400);
    });
  });

  describe('Structured Logging, X-Request-Id & Sensitive Redaction', () => {
    it('attaches X-Request-Id header on responses and redacts sensitive keys in Pino logs', async () => {
      const res = await request(app)
        .get('/health')
        .set('X-Request-Id', `req-test-${RUN}`);
      expect(res.status).toBe(200);
      expect(res.headers['x-request-id']).toBe(`req-test-${RUN}`);

      const autoRes = await request(app).get('/health');
      expect(typeof autoRes.headers['x-request-id']).toBe('string');
      expect(autoRes.headers['x-request-id'].length).toBeGreaterThan(8);

      const chunks: string[] = [];
      const sink = new Writable({
        write(chunk, _encoding, callback) {
          chunks.push(chunk.toString());
          callback();
        },
      });

      const testLogger = pino(
        {
          level: 'info',
          redact: { paths: REDACT_PATHS, censor: '[Redacted]' },
        },
        sink
      );

      testLogger.info({
        req: {
          headers: {
            authorization: 'Bearer super-secret-jwt-value',
            cookie: 'samagra_session=super-secret-cookie-value',
          },
        },
        res: {
          headers: {
            'set-cookie': 'samagra_session=secret-set-cookie',
          },
        },
        body: {
          password: 'PlainPassword1',
          newPassword: 'PlainPassword2',
          currentPassword: 'PlainPassword3',
          temporaryPassword: 'TempPassword4',
          tempPassword: 'TempPassword5',
          token: 'RawJwtToken6',
        },
      }, 'audit check');

      const serialized = chunks.join('');
      expect(serialized).not.toContain('super-secret-jwt-value');
      expect(serialized).not.toContain('super-secret-cookie-value');
      expect(serialized).not.toContain('secret-set-cookie');
      expect(serialized).not.toContain('PlainPassword1');
      expect(serialized).not.toContain('PlainPassword2');
      expect(serialized).not.toContain('PlainPassword3');
      expect(serialized).not.toContain('TempPassword4');
      expect(serialized).not.toContain('TempPassword5');
      expect(serialized).not.toContain('RawJwtToken6');
      expect(serialized).toContain('[Redacted]');
    });

    it('has migration 053 token_version column and tenant/FK indexes in PostgreSQL', async () => {
      const colRes = await pool.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'token_version'`
      );
      expect(colRes.rows).toHaveLength(1);

      const expectedIndexes = [
        'idx_staff_assignments_class_sec',
        'idx_staff_leaves_school_status',
        'idx_student_attendance_school_date_cls_sec',
        'idx_homework_school_cls_sec_date',
        'idx_academic_materials_school_cls_subj',
        'idx_issued_documents_enrollment',
        'idx_exam_marks_school_sess_cls_key',
        'idx_exam_term_data_school_student_sess',
      ];
      const idxRes = await pool.query(
        `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
        [expectedIndexes]
      );
      expect(idxRes.rows.map((r: any) => r.indexname).sort()).toEqual([...expectedIndexes].sort());
    });
  });
});
