import request from 'supertest';
import app from '../src/app';
import { pool } from '../src/config/db.config';

describe('Password Management, Security & Reset Desk Tests', () => {
  let adminToken: string;
  let studentUserId: string;
  let studentProfileId: string;
  let testAdmissionNo: string;
  let testDob = '2010-05-15';
  let testPhone = '9876543210';

  beforeAll(async () => {
    // 1. Login as Admin
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'management1', password: 'Password@123' });
    expect(loginRes.status).toBe(200);
    adminToken = loginRes.body.data.token;
    const schoolId = loginRes.body.data.user.schoolId;

    // 2. Fetch or create a test student (its class must be in the Class & Section master)
    const add = await request(app).post('/api/v1/class-master').set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Grade 9', sections: ['Section Alpha'] });
    if (add.status === 409) {
      const m = await request(app).get('/api/v1/class-master').set('Authorization', `Bearer ${adminToken}`);
      const g9 = m.body.data.classes.find((c: { name: string }) => c.name === 'Grade 9');
      if (!g9.sections.some((x: { name: string }) => x.name === 'Section Alpha')) {
        await request(app).post(`/api/v1/class-master/${g9.id}/sections`).set('Authorization', `Bearer ${adminToken}`).send({ name: 'Section Alpha' });
      }
    }
    testAdmissionNo = `ADM_TEST_${Date.now()}`;
    const bulkRes = await request(app)
      .post('/api/v1/admin/students/bulk-upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        students: [
          {
            admission_no: testAdmissionNo,
            first_name: 'SecurityTest',
            last_name: 'Student',
            dob: testDob,
            emergency_phone: testPhone,
            phone: testPhone,
            class_name: 'Grade 9',
            section_name: 'Section Alpha',
            password: 'Student@123',
          },
        ],
      });
    expect(bulkRes.status).toBe(200);

    // Fetch the created student
    const stdRes = await request(app)
      .get(`/api/v1/admin/students?search=${testAdmissionNo}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(stdRes.status).toBe(200);
    expect(stdRes.body.data.length).toBeGreaterThan(0);
    const stu = stdRes.body.data[0];
    studentProfileId = stu.id;
    studentUserId = stu.user_id;
  });

  describe('Locked-Down Forgot Password Flow (Prevents Enumeration & Account Takeover)', () => {
    it('GET /api/v1/auth/forgot-password/requirements - returns generic disabled response without leaking userType or maskedPhone', async () => {
      const existingRes = await request(app)
        .get(`/api/v1/auth/forgot-password/requirements?identifier=${testAdmissionNo}`);
      const missingRes = await request(app)
        .get('/api/v1/auth/forgot-password/requirements?identifier=nonexistent_user_99999');

      expect(existingRes.status).toBe(200);
      expect(missingRes.status).toBe(200);
      expect(existingRes.body).toEqual(missingRes.body);
      expect(existingRes.body.data.enabled).toBe(false);
      expect(existingRes.body.data.code).toBe('PASSWORD_RESET_DISABLED');
      expect(existingRes.body.data.userType).toBeUndefined();
      expect(existingRes.body.data.maskedPhone).toBeUndefined();
    });

    it('POST /api/v1/auth/forgot-password/verify - returns 403 PASSWORD_RESET_DISABLED even with valid details', async () => {
      const res = await request(app)
        .post('/api/v1/auth/forgot-password/verify')
        .send({
          identifier: testAdmissionNo,
          phone: testPhone,
          dob: testDob,
        });
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('PASSWORD_RESET_DISABLED');
    });

    it('POST /api/v1/auth/forgot-password/reset - returns 403 PASSWORD_RESET_DISABLED', async () => {
      const resetRes = await request(app)
        .post('/api/v1/auth/forgot-password/reset')
        .send({
          resetToken: 'dummy_token',
          newPassword: 'NewSecurePassword@999',
        });
      expect(resetRes.status).toBe(403);
      expect(resetRes.body.success).toBe(false);
      expect(resetRes.body.code).toBe('PASSWORD_RESET_DISABLED');
    });
  });

  describe('Inside-App: Change Password (Authenticated User)', () => {
    it('POST /api/v1/auth/change-password - changes password when current password is provided', async () => {
      // Login with initial password set during bulk upload
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({
          identifier: testAdmissionNo,
          password: 'Student@123',
        });
      expect(loginRes.status).toBe(200);
      const studentToken = loginRes.body.data.token;

      // Try wrong current password
      const wrongCurrentRes = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          currentPassword: 'WrongPassword',
          newPassword: 'AnotherPassword@123',
        });
      expect(wrongCurrentRes.status).toBe(400);

      // Correct current password
      const changeRes = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          currentPassword: 'Student@123',
          newPassword: 'AnotherPassword@123',
        });
      expect(changeRes.status).toBe(200);
      expect(changeRes.body.success).toBe(true);

      // Verify login with latest password
      const latestLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({
          identifier: testAdmissionNo,
          password: 'AnotherPassword@123',
        });
      expect(latestLogin.status).toBe(200);
    });
  });

  describe('Method 3: Admin Reset Desk (1-Click Reset to Default)', () => {
    it('POST /api/v1/admin/students/:id/reset-password - resets student password to Student@123', async () => {
      const resetRes = await request(app)
        .post(`/api/v1/admin/students/${studentProfileId}/reset-password`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});
      expect(resetRes.status).toBe(200);
      expect(resetRes.body.success).toBe(true);
      expect(resetRes.body.data.newPassword).toBe('Student@123');

      // Verify login with Student@123
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({
          identifier: testAdmissionNo,
          password: 'Student@123',
        });
      expect(loginRes.status).toBe(200);
    });

    it('GET /api/v1/admin/students - omits plaintext password fields from student list', async () => {
      const res = await request(app)
        .get(`/api/v1/admin/students?search=${testAdmissionNo}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data[0].password).toBeUndefined();
      expect(res.body.data[0].login_password).toBeUndefined();
    });
  });
});
