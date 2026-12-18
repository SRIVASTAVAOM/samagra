import request from 'supertest';
import app from '../src/app';
import { pool } from '../src/config/db.config';

describe('Student Bulk Import "is shown" Active/Inactive Integration Test', () => {
  let adminToken: string;
  const ts = Date.now();
  const activeAdmNo = `SHOWN-YES-${ts}`;
  const inactiveAdmNo = `SHOWN-NO-${ts}`;
  let activeStudentId: string;
  let inactiveStudentId: string;
  let classId: string;
  let sectionId: string;

  beforeAll(async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'management1', password: 'Password@123' });
    expect(loginRes.status).toBe(200);
    adminToken = loginRes.body.data.token;
  });

  it('rejects invalid "is shown" value with clear row validation error', async () => {
    const res = await request(app)
      .post('/api/v1/admin/students/bulk-upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        students: [
          {
            adm_no: `SHOWN-BAD-${ts}`,
            stu_name: 'Invalid Flag Student',
            class: 'Grade 10',
            sec: 'Section A',
            'is shown': 'MAYBE',
          },
        ],
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(JSON.stringify(res.body)).toContain('is shown must be YES or NO');
  });

  it('imports YES as active (login + teacher roster) and NO as inactive (stored in DB, login blocked, hidden from teacher roster, visible in Admin inactive list)', async () => {
    const uploadRes = await request(app)
      .post('/api/v1/admin/students/bulk-upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        students: [
          {
            adm_no: activeAdmNo,
            stu_name: 'Aarav Active',
            class: 'Grade 10',
            sec: 'Section A',
            password: 'Student@123',
            'is shown': 'YES',
          },
          {
            adm_no: inactiveAdmNo,
            stu_name: 'Isha Inactive',
            class: 'Grade 10',
            sec: 'Section A',
            password: 'Student@123',
            'is shown': 'NO',
          },
        ],
      });

    expect(uploadRes.status).toBe(200);
    expect(uploadRes.body.success).toBe(true);
    expect(uploadRes.body.data.total).toBe(2);
    expect(uploadRes.body.data.active_count).toBe(1);
    expect(uploadRes.body.data.inactive_count).toBe(1);

    // 1. Default Admin list returns Active student only
    const activeListRes = await request(app)
      .get(`/api/v1/admin/students?search=SHOWN-`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(activeListRes.status).toBe(200);
    const activeRow = activeListRes.body.data.find((s: any) => s.admission_number === activeAdmNo);
    const hiddenRow = activeListRes.body.data.find((s: any) => s.admission_number === inactiveAdmNo);
    expect(activeRow).toBeDefined();
    expect(hiddenRow).toBeUndefined();
    activeStudentId = activeRow.id;
    classId = activeRow.class_id;
    sectionId = activeRow.section_id;

    // 2. Admin inactive list (?is_active=false) returns Inactive student
    const inactiveListRes = await request(app)
      .get(`/api/v1/admin/students?is_active=false&search=${inactiveAdmNo}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(inactiveListRes.status).toBe(200);
    const inactiveRow = inactiveListRes.body.data.find((s: any) => s.admission_number === inactiveAdmNo);
    expect(inactiveRow).toBeDefined();
    expect(inactiveRow.is_active).toBe(false);
    inactiveStudentId = inactiveRow.id;

    // 3. Teacher class roster shows Active student and hides Inactive student
    const rosterRes = await request(app)
      .get(`/api/v1/academics/class-roster/${classId}/${sectionId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(rosterRes.status).toBe(200);
    const rosterIds = (rosterRes.body.data || []).map((s: any) => s.id);
    expect(rosterIds).toContain(activeStudentId);
    expect(rosterIds).not.toContain(inactiveStudentId);

    // 4. Active student can login; Inactive student login is blocked (401/403)
    const activeLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: activeRow.identifier, password: 'Student@123' });
    expect(activeLoginRes.status).toBe(200);
    const activeStudentToken = activeLoginRes.body.data.token;

    const inactiveLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: inactiveRow.identifier, password: 'Student@123' });
    expect([401, 403]).toContain(inactiveLoginRes.status);

    // 5. Updating active student to "is shown = NO" revokes existing session & blocks login
    const deactivateUploadRes = await request(app)
      .post('/api/v1/admin/students/bulk-upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        students: [
          {
            adm_no: activeAdmNo,
            stu_name: 'Aarav Active',
            class: 'Grade 10',
            sec: 'Section A',
            is_shown: 'NO',
          },
        ],
      });
    expect(deactivateUploadRes.status).toBe(200);

    const revokedMeRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${activeStudentToken}`);
    expect(revokedMeRes.status).toBe(401);

    // 6. Admin reactivates Inactive student -> reappears in teacher roster & can login
    const reactivateRes = await request(app)
      .patch(`/api/v1/admin/students/${inactiveStudentId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ is_active: true });
    expect(reactivateRes.status).toBe(200);

    const rosterAfterRes = await request(app)
      .get(`/api/v1/academics/class-roster/${classId}/${sectionId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(rosterAfterRes.status).toBe(200);
    const rosterAfterIds = (rosterAfterRes.body.data || []).map((s: any) => s.id);
    expect(rosterAfterIds).toContain(inactiveStudentId);
    expect(rosterAfterIds).not.toContain(activeStudentId);

    const reactivatedLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: inactiveRow.identifier, password: 'Student@123' });
    expect(reactivatedLoginRes.status).toBe(200);
  });

  it('supports ACTIVE/INACTIVE types in Student Reports exits report and PATCH /admin/students/:studentId/status toggle', async () => {
    const sessionIdRes = await pool.query(
      `SELECT ay.id FROM academic_years ay
         JOIN student_profiles sp ON sp.school_id = ay.school_id
        WHERE sp.id = $1 AND ay.is_current = TRUE
        LIMIT 1`,
      [activeStudentId]
    );
    const sessionId = sessionIdRes.rows[0].id;

    // 1. activeStudentId is currently INACTIVE, inactiveStudentId is currently ACTIVE
    const inactiveRep = await request(app)
      .get(`/api/v1/student-reports/exits?sessionId=${sessionId}&type=INACTIVE`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(inactiveRep.status).toBe(200);
    const inactiveIds = (inactiveRep.body.data.rows || []).map((r: any) => r.id);
    expect(inactiveIds).toContain(activeStudentId);
    expect(inactiveIds).not.toContain(inactiveStudentId);

    const activeRep = await request(app)
      .get(`/api/v1/student-reports/exits?sessionId=${sessionId}&type=ACTIVE`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(activeRep.status).toBe(200);
    const activeIds = (activeRep.body.data.rows || []).map((r: any) => r.id);
    expect(activeIds).toContain(inactiveStudentId);
    expect(activeIds).not.toContain(activeStudentId);

    // 2. Flip activeStudentId INACTIVE -> ACTIVE via PATCH /admin/students/:studentId/status
    const activateRes = await request(app)
      .patch(`/api/v1/admin/students/${activeStudentId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ is_active: true });
    expect(activateRes.status).toBe(200);
    expect(activateRes.body.data.is_active).toBe(true);

    const dbCheckActive = await pool.query(
      `SELECT sp.is_active AS sp_active, u.is_active AS u_active, u.identifier
         FROM student_profiles sp JOIN users u ON u.id = sp.user_id
        WHERE sp.id = $1`,
      [activeStudentId]
    );
    expect(dbCheckActive.rows[0].sp_active).toBe(true);
    expect(dbCheckActive.rows[0].u_active).toBe(true);

    const activeRepAfter = await request(app)
      .get(`/api/v1/student-reports/exits?sessionId=${sessionId}&type=ACTIVE`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(activeRepAfter.status).toBe(200);
    expect((activeRepAfter.body.data.rows || []).map((r: any) => r.id)).toContain(activeStudentId);

    const loginOk = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: dbCheckActive.rows[0].identifier, password: 'Student@123' });
    expect(loginOk.status).toBe(200);
    const studentJwt = loginOk.body.data.token;

    const rosterAfterActivate = await request(app)
      .get(`/api/v1/academics/class-roster/${classId}/${sectionId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect((rosterAfterActivate.body.data || []).map((s: any) => s.id)).toContain(activeStudentId);

    // 3. Flip activeStudentId ACTIVE -> INACTIVE via PATCH /admin/students/:studentId/status
    const prevVersionRes = await pool.query(
      `SELECT u.token_version FROM student_profiles sp JOIN users u ON u.id = sp.user_id WHERE sp.id = $1`,
      [activeStudentId]
    );
    const prevVersion = Number(prevVersionRes.rows[0].token_version ?? 1);

    const deactivateRes = await request(app)
      .patch(`/api/v1/admin/students/${activeStudentId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ is_active: false });
    expect(deactivateRes.status).toBe(200);
    expect(deactivateRes.body.data.is_active).toBe(false);

    const nextVersionRes = await pool.query(
      `SELECT u.token_version FROM student_profiles sp JOIN users u ON u.id = sp.user_id WHERE sp.id = $1`,
      [activeStudentId]
    );
    expect(Number(nextVersionRes.rows[0].token_version)).toBeGreaterThan(prevVersion);

    const meRevoked = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${studentJwt}`);
    expect(meRevoked.status).toBe(401);

    const rosterAfterDeactivate = await request(app)
      .get(`/api/v1/academics/class-roster/${classId}/${sectionId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect((rosterAfterDeactivate.body.data || []).map((s: any) => s.id)).not.toContain(activeStudentId);
  });

  afterAll(async () => {
    await pool.end();
  });
});
