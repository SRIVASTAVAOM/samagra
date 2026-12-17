import crypto from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { env } from '../src/config/env.config';
import { feeErrorHandler } from '../src/modules/fees/fee.lib';
import { sendErrorResponse } from '../src/utils/errorResponse';
import { validateUploadedFile } from '../src/utils/fileValidation';

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
]);

const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const VALID_DOCX_ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
const SPOOFED_HTML = Buffer.from('<html><script>alert(1)</script></html>');

describe('Batch 2 P1 Security: Plaintext Passwords, Uploads, Errors & Exam Tenant Scoping', () => {
  const RUN = crypto.randomBytes(3).toString('hex').toLowerCase();
  const createdSchoolIds: string[] = [];
  const createdUserIds: string[] = [];

  let superAdminToken = '';
  let schoolAId = '';
  let schoolBId = '';
  let schoolACode = '';
  let adminAToken = '';
  let adminBToken = '';
  let staffAId = '';
  let staffAUserId = '';
  let staffAIdentifier = '';
  let classAId = '';
  let sectionAId = '';
  let classBId = '';
  let sessionAId = '';
  let sessionBId = '';
  let groupBId = 0;
  let groupBStructure: any = null;

  beforeAll(async () => {
    const saRes = await pool.query(
      `INSERT INTO users (school_id, identifier, email, password_hash, is_active)
       VALUES (NULL, $1, $2, 'x', TRUE) RETURNING id`,
      [`sa_b2_${RUN}`, `sa_b2_${RUN}@samagra.test`]
    );
    const saId = saRes.rows[0].id;
    createdUserIds.push(saId);

    await pool.query(
      `INSERT INTO user_roles (user_id, role_id)
       VALUES ($1, (SELECT id FROM roles WHERE name = 'SUPER_ADMIN'))
       ON CONFLICT DO NOTHING`,
      [saId]
    );

    superAdminToken = jwt.sign(
      {
        userId: saId,
        schoolId: null,
        identifier: `sa_b2_${RUN}`,
        email: `sa_b2_${RUN}@samagra.test`,
        roles: ['SUPER_ADMIN'],
        profileId: null,
        wingId: null,
        classId: null,
        sectionId: null,
      },
      env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    schoolACode = `B2A${RUN.toUpperCase()}`;
    const onboardA = await request(app)
      .post('/api/v1/super-admin/schools')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: `Batch2 School A ${RUN}`,
        code: schoolACode,
        adminName: 'Admin A',
        adminEmail: `b2a_${RUN}@samagra.test`,
        adminPassword: 'Password@123',
      });
    expect(onboardA.status).toBe(201);
    schoolAId = onboardA.body.data.school.id;
    createdSchoolIds.push(schoolAId);

    const onboardB = await request(app)
      .post('/api/v1/super-admin/schools')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: `Batch2 School B ${RUN}`,
        code: `B2B${RUN.toUpperCase()}`,
        adminName: 'Admin B',
        adminEmail: `b2b_${RUN}@samagra.test`,
        adminPassword: 'Password@123',
      });
    expect(onboardB.status).toBe(201);
    schoolBId = onboardB.body.data.school.id;
    createdSchoolIds.push(schoolBId);

    const loginA = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: onboardA.body.data.adminCredentials.identifier, password: 'Password@123' });
    expect(loginA.status).toBe(200);
    adminAToken = loginA.body.data.token;

    const loginB = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: onboardB.body.data.adminCredentials.identifier, password: 'Password@123' });
    expect(loginB.status).toBe(200);
    adminBToken = loginB.body.data.token;

    const clsARes = await pool.query(`SELECT id FROM classes WHERE school_id = $1 LIMIT 1`, [schoolAId]);
    classAId = clsARes.rows[0].id;
    const secARes = await pool.query(`SELECT id FROM sections WHERE class_id = $1 LIMIT 1`, [classAId]);
    sectionAId = secARes.rows[0].id;

    const clsBRes = await pool.query(`SELECT id FROM classes WHERE school_id = $1 LIMIT 1`, [schoolBId]);
    classBId = clsBRes.rows[0].id;

    const ayARes = await pool.query(`SELECT id FROM academic_years WHERE school_id = $1 LIMIT 1`, [schoolAId]);
    sessionAId = ayARes.rows[0].id;
    const ayBRes = await pool.query(`SELECT id FROM academic_years WHERE school_id = $1 LIMIT 1`, [schoolBId]);
    sessionBId = ayBRes.rows[0].id;

    // Create a staff member in School A via Admin API
    staffAIdentifier = `b2_staff_${RUN}`;
    const staffCreate = await request(app)
      .post('/api/v1/admin/staff')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        first_name: 'Security',
        last_name: 'Staff',
        employee_code: `EMPB2_${RUN}`,
        identifier: staffAIdentifier,
        role: 'TEACHER',
        password: 'InitialStaff@123',
      });
    expect(staffCreate.status).toBe(201);
    staffAId = staffCreate.body.data.id;
    staffAUserId = staffCreate.body.data.user_id;
    staffAIdentifier = staffCreate.body.data.identifier;

    // Create a School B exam group for cross-tenant spot check
    const groupBRes = await request(app)
      .post('/api/v1/exam-setup/groups')
      .set('Authorization', `Bearer ${adminBToken}`)
      .send({
        sessionId: sessionBId,
        name: `Group B ${RUN}`,
        template: 'CBSE',
        classIds: [classBId],
      });
    expect(groupBRes.status).toBe(201);
    groupBId = Number(groupBRes.body.data.id);
    groupBStructure = groupBRes.body.data.structure;
  });

  afterAll(async () => {
    for (const sid of createdSchoolIds) {
      await pool.query('DELETE FROM schools WHERE id = $1', [sid]).catch(() => {});
    }
    for (const uid of createdUserIds) {
      await pool.query('DELETE FROM users WHERE id = $1', [uid]).catch(() => {});
    }
  });

  describe('Fix 1: Plaintext login_password elimination & bcrypt cost 12', () => {
    it('stores bcrypt cost 12 hashes on onboard/create/change/reset and never exposes stored passwords on GET lists', async () => {
      const hashRes = await pool.query(
        'SELECT u.password_hash, sp.login_password FROM users u JOIN staff_profiles sp ON sp.user_id = u.id WHERE u.id = $1',
        [staffAUserId]
      );
      expect(hashRes.rows[0].password_hash).toMatch(/^\$2[aby]\$12\$/);

      // Clear any pre-migration default if local test DB hasn't run 052 yet, then reset password
      await pool.query('UPDATE staff_profiles SET login_password = NULL WHERE id = $1', [staffAId]);

      const resetRes = await request(app)
        .post(`/api/v1/admin/staff/${staffAId}/reset-password`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({ password: 'ResetStaff@2026' });
      expect(resetRes.status).toBe(200);
      expect(resetRes.body.data.newPassword).toBe('ResetStaff@2026');

      const afterReset = await pool.query(
        'SELECT u.password_hash, sp.login_password FROM users u JOIN staff_profiles sp ON sp.user_id = u.id WHERE u.id = $1',
        [staffAUserId]
      );
      expect(afterReset.rows[0].password_hash).toMatch(/^\$2[aby]\$12\$/);
      expect(afterReset.rows[0].login_password).toBeNull();

      // GET list omits plaintext passwords
      const staffList = await request(app)
        .get('/api/v1/admin/staff')
        .set('Authorization', `Bearer ${adminAToken}`);
      expect(staffList.status).toBe(200);
      const found = staffList.body.data.find((s: any) => s.id === staffAId);
      expect(found).toBeDefined();
      expect(found.password).toBeUndefined();
      expect(found.login_password).toBeUndefined();

      // Login as staff and change own password -> also uses cost 12 and keeps login_password null
      const staffLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ identifier: staffAIdentifier, password: 'ResetStaff@2026' });
      expect(staffLogin.status).toBe(200);

      const changeRes = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${staffLogin.body.data.token}`)
        .send({ currentPassword: 'ResetStaff@2026', newPassword: 'ChangedStaff@2026' });
      expect(changeRes.status).toBe(200);

      const afterChange = await pool.query(
        'SELECT u.password_hash, sp.login_password FROM users u JOIN staff_profiles sp ON sp.user_id = u.id WHERE u.id = $1',
        [staffAUserId]
      );
      expect(afterChange.rows[0].password_hash).toMatch(/^\$2[aby]\$12\$/);
      expect(afterChange.rows[0].login_password).toBeNull();

      // Create student returns one-time password, while GET list/detail omit plaintext password fields
      const stuCreate = await request(app)
        .post('/api/v1/admin/students')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({
          admission_number: `B2STU_${RUN}`,
          first_name: 'Batch2',
          last_name: 'Student',
          class_id: classAId,
          section_id: sectionAId,
          password: 'StuInitial@2026',
        });
      expect(stuCreate.status).toBe(201);
      expect(stuCreate.body.data.password).toBe('StuInitial@2026');
      const stuId = stuCreate.body.data.id;

      const stuList = await request(app)
        .get(`/api/v1/admin/students?search=B2STU_${RUN}`)
        .set('Authorization', `Bearer ${adminAToken}`);
      expect(stuList.status).toBe(200);
      expect(stuList.body.data[0].password).toBeUndefined();
      expect(stuList.body.data[0].login_password).toBeUndefined();

      const stuDetail = await request(app)
        .get(`/api/v1/admin/students/${stuId}`)
        .set('Authorization', `Bearer ${adminAToken}`);
      expect(stuDetail.status).toBe(200);
      expect(stuDetail.body.data.password).toBeUndefined();
      expect(stuDetail.body.data.login_password).toBeUndefined();
    });

    it('rejects stale plaintext login_password fallback when password_hash does not match', async () => {
      // Simulate a stale plaintext column value out of sync with users.password_hash
      await pool.query('UPDATE staff_profiles SET login_password = $1 WHERE id = $2', [
        'StalePlaintext@999',
        staffAId,
      ]);
      try {
        const loginAttempt = await request(app)
          .post('/api/v1/auth/login')
          .send({
            identifier: staffAIdentifier,
            password: 'StalePlaintext@999',
          });
        expect(loginAttempt.status).toBe(401);
        expect(loginAttempt.body.success).toBe(false);
      } finally {
        await pool.query('UPDATE staff_profiles SET login_password = NULL WHERE id = $1', [staffAId]);
      }
    });
  });

  describe('Fix 2: Upload magic-byte validation, path.basename & download security headers', () => {
    it('rejects spoofed HTML/text payloads masquerading as PNG, PDF, or missing extensions', async () => {
      // Shared helper rejects path traversal, empty ext, and spoofed bytes
      expect(
        validateUploadedFile({
          buffer: VALID_PNG,
          fileName: 'avatar',
          allowedMimes: ['image/jpeg', 'image/png', 'image/webp'],
          declaredMime: 'image/png',
        }).valid
      ).toBe(false);
      expect(
        validateUploadedFile({
          buffer: SPOOFED_HTML,
          fileName: 'evil.png',
          allowedMimes: ['image/jpeg', 'image/png', 'image/webp'],
          declaredMime: 'image/png',
        }).valid
      ).toBe(false);

      // 1. Profile photo endpoint: reject spoofed .png even with image/png header
      const profileSpoof = await request(app)
        .post('/api/v1/profiles/staff/photo')
        .set('Authorization', `Bearer ${adminAToken}`)
        .attach('photo', SPOOFED_HTML, { filename: 'evil.png', contentType: 'image/png' });
      expect(profileSpoof.status).toBe(400);

      // 2. Profile photo endpoint: reject extensionless file even with valid PNG bytes
      const profileNoExt = await request(app)
        .post('/api/v1/profiles/staff/photo')
        .set('Authorization', `Bearer ${adminAToken}`)
        .attach('photo', VALID_PNG, { filename: 'avatar', contentType: 'image/png' });
      expect(profileNoExt.status).toBe(400);

      // 3. Admin photo upload: reject spoofed .png
      const adminPhotoSpoof = await request(app)
        .post('/api/v1/admin/upload/photo')
        .set('Authorization', `Bearer ${adminAToken}`)
        .attach('photo', SPOOFED_HTML, { filename: 'evil.png', contentType: 'image/png' });
      expect(adminPhotoSpoof.status).toBe(400);

      // 4. Leave attachment upload: reject spoofed .pdf sent over application/octet-stream
      const leaveSpoof = await request(app)
        .post('/api/v1/leaves/attachment-upload?fileName=medical.pdf')
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('Content-Type', 'application/octet-stream')
        .send(SPOOFED_HTML);
      expect(leaveSpoof.status).toBe(400);

      // 5. Materials upload: reject spoofed .pdf with path traversal filename
      const materialSpoof = await request(app)
        .post('/api/v1/materials/upload?fileName=../../evil.pdf')
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('Content-Type', 'application/octet-stream')
        .send(SPOOFED_HTML);
      expect(materialSpoof.status).toBe(400);

      // 6. Admission document upload: reject spoofed .pdf
      const admissionSpoof = await request(app)
        .post('/api/v1/admissions')
        .set('Authorization', `Bearer ${adminAToken}`)
        .field('data', JSON.stringify({ student_name: 'Spoof Student', class_id: classAId, section_id: sectionAId }))
        .attach('documents', SPOOFED_HTML, { filename: 'birth.pdf', contentType: 'application/pdf' });
      expect(admissionSpoof.status).toBe(400);

      // 7. HRM applicant upload: reject spoofed .png
      const hrmSpoof = await request(app)
        .post('/api/v1/hrm/applicants')
        .set('Authorization', `Bearer ${adminAToken}`)
        .field('data', JSON.stringify({
          full_name: 'Test Applicant',
          mobile: '9876543210',
          post_applied: 'Teacher',
        }))
        .attach('documents', SPOOFED_HTML, { filename: 'resume.png', contentType: 'image/png' });
      expect(hrmSpoof.status).toBe(400);
    });

    it('sets X-Content-Type-Options: nosniff and safe Content-Disposition on HRM downloads', async () => {
      const createRes = await request(app)
        .post('/api/v1/hrm/applicants')
        .set('Authorization', `Bearer ${adminAToken}`)
        .field('data', JSON.stringify({
          full_name: 'Safe Doc Applicant',
          mobile: '9876543211',
          post_applied: 'PRT',
        }))
        .attach('documents', VALID_PDF, { filename: 'resume.pdf', contentType: 'application/pdf' })
        .attach('documents', VALID_DOCX_ZIP, {
          filename: 'cv.docx',
          contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        });
      expect(createRes.status).toBe(201);
      const applicantId = createRes.body.data.id;
      const pdfDoc = createRes.body.data.documents.find((d: any) => d.file_name === 'resume.pdf');
      const docxDoc = createRes.body.data.documents.find((d: any) => d.file_name === 'cv.docx');
      expect(pdfDoc).toBeDefined();
      expect(docxDoc).toBeDefined();

      // Default download -> attachment + nosniff
      const defaultPdfDl = await request(app)
        .get(`/api/v1/hrm/applicants/${applicantId}/documents/${pdfDoc.id}`)
        .set('Authorization', `Bearer ${adminAToken}`);
      expect(defaultPdfDl.status).toBe(200);
      expect(defaultPdfDl.headers['x-content-type-options']).toBe('nosniff');
      expect(defaultPdfDl.headers['content-disposition']).toMatch(/^attachment;/);

      // Explicit inline on verified PDF -> inline + nosniff
      const inlinePdfDl = await request(app)
        .get(`/api/v1/hrm/applicants/${applicantId}/documents/${pdfDoc.id}?disposition=inline`)
        .set('Authorization', `Bearer ${adminAToken}`);
      expect(inlinePdfDl.status).toBe(200);
      expect(inlinePdfDl.headers['x-content-type-options']).toBe('nosniff');
      expect(inlinePdfDl.headers['content-disposition']).toMatch(/^inline;/);

      // Even with ?disposition=inline, DOCX is forced to attachment + nosniff
      const inlineDocxDl = await request(app)
        .get(`/api/v1/hrm/applicants/${applicantId}/documents/${docxDoc.id}?disposition=inline`)
        .set('Authorization', `Bearer ${adminAToken}`);
      expect(inlineDocxDl.status).toBe(200);
      expect(inlineDocxDl.headers['x-content-type-options']).toBe('nosniff');
      expect(inlineDocxDl.headers['content-disposition']).toMatch(/^attachment;/);
    });
  });

  describe('Fix 3: Safe error responses in NODE_ENV=production', () => {
    it('strips err.message, detail, constraint, and stack on 500 & PG errors in production', async () => {
      const errorApp = express();
      errorApp.get('/boom-500', (_req, res) => {
        const dbErr: any = new Error('relation "secret_internal_table" does not exist');
        dbErr.detail = 'Sensitive SQL row detail';
        dbErr.constraint = 'secret_unique_constraint';
        sendErrorResponse(res, dbErr, 'An unexpected error occurred', { context: 'Test500' });
      });
      errorApp.get('/boom-pg', (_req, _res, next) => {
        const pgErr: any = new Error('duplicate key value violates unique constraint');
        pgErr.code = '23505';
        pgErr.detail = 'Key (email)=(victim@school.edu) already exists.';
        pgErr.constraint = 'users_email_key';
        next(pgErr);
      });
      errorApp.use(feeErrorHandler);

      const prevEnv = process.env.NODE_ENV;
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      process.env.NODE_ENV = 'production';
      try {
        const res500 = await request(errorApp).get('/boom-500');
        expect(res500.status).toBe(500);
        expect(res500.body.success).toBe(false);
        expect(res500.body.error).toBe('An unexpected error occurred');
        expect(JSON.stringify(res500.body)).not.toContain('secret_internal_table');
        expect(JSON.stringify(res500.body)).not.toContain('Sensitive SQL row detail');
        expect(JSON.stringify(res500.body)).not.toContain('secret_unique_constraint');
        expect(res500.body.details).toBeUndefined();

        const resPg = await request(errorApp).get('/boom-pg');
        expect(resPg.status).toBe(409);
        expect(resPg.body.code).toBe('DUPLICATE');
        expect(resPg.body.details).toBeUndefined();
        expect(JSON.stringify(resPg.body)).not.toContain('victim@school.edu');
      } finally {
        process.env.NODE_ENV = prevEnv;
        errSpy.mockRestore();
      }
    });
  });

  describe('Fix 4: Active Exam Setup & Marks Entry cross-tenant isolation', () => {
    it('blocks cross-tenant mutations/reads on exam-setup and marks endpoints', async () => {
      const crossUpdateGroup = await request(app)
        .put(`/api/v1/exam-setup/groups/${groupBId}`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({
          name: 'Hijacked Group',
          classIds: [classAId],
          scholasticScaleId: null,
          coScholasticScaleId: null,
          structure: groupBStructure,
        });
      expect(crossUpdateGroup.status).toBe(404);

      const crossDeleteGroup = await request(app)
        .delete(`/api/v1/exam-setup/groups/${groupBId}`)
        .set('Authorization', `Bearer ${adminAToken}`);
      expect(crossDeleteGroup.status).toBe(404);

      const crossLock = await request(app)
        .post('/api/v1/marks/lock')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({ sessionId: sessionBId, classId: classBId, testKey: 'pt1', locked: true });
      expect([400, 404]).toContain(crossLock.status);

      const crossSheet = await request(app)
        .get(`/api/v1/marks/sheet?sessionId=${sessionBId}&classId=${classBId}&sectionId=${sectionAId}&testKey=pt1`)
        .set('Authorization', `Bearer ${adminAToken}`);
      expect([400, 403, 404]).toContain(crossSheet.status);
    });
  });
});
