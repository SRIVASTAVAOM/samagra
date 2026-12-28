import request from 'supertest';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { CloudinaryService } from '../src/services/cloudinary.service';
import { env } from '../src/config/env.config';
import { wingRecommender } from './support/seedTeacher';

describe('Leave Management API Tests', () => {
  let studentToken: string;
  let teacherToken: string;
  let coordinatorToken: string;
  let managementToken: string;
  let createdStaffLeaveId: string;

  beforeAll(async () => {
    // Login Student 1
    const sRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'student1', password: 'Password@123' });
    studentToken = sRes.body.data.token;

    // Login Teacher 1
    const tRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'teacher1', password: 'Password@123' });
    teacherToken = tRes.body.data.token;

    // A second teacher of teacher1's wing recommends staff leave (only the admin sanctions)
    coordinatorToken = await wingRecommender(env.JWT_SECRET);

    // Login Management 1
    const mRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'management1', password: 'Password@123' });
    managementToken = mRes.body.data.token;
  });

  afterAll(async () => {
    await pool.end();
  });

  describe('Staff Leave Submission & Tracking', () => {
    it('should allow teacher to self-apply for staff leave with valid dates', async () => {
      const res = await request(app)
        .post('/api/v1/leaves/staff')
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({
          leaveType: 'SICK',
          startDate: '2026-11-01',
          endDate: '2026-11-03',
          reason: 'Severe viral fever and recovery rest',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('PENDING');
      expect(res.body.data.leave_type).toBe('SICK');
      createdStaffLeaveId = res.body.data.id;
    });

    it('should allow teacher to self-apply staff leave using snake_case payload from mobile client', async () => {
      const res = await request(app)
        .post('/api/v1/leaves/staff')
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({
          start_date: '2026-11-20',
          end_date: '2026-11-21',
          leave_type: 'CASUAL',
          reason: 'Personal urgent work at hometown',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('PENDING');
      expect(res.body.data.leave_type).toBe('CASUAL');
    });

    it('should REJECT non-teacher (Admin) calling teacher self-apply route with 403', async () => {
      const res = await request(app)
        .post('/api/v1/leaves/staff')
        .set('Authorization', `Bearer ${managementToken}`)
        .send({
          leaveType: 'CASUAL',
          startDate: '2026-11-20',
          endDate: '2026-11-21',
          reason: 'Admin cannot apply as teacher',
        });

      expect(res.status).toBe(403);
    });

    it('should reject staff leave when end date is earlier than start date', async () => {
      const res = await request(app)
        .post('/api/v1/leaves/staff')
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({
          leaveType: 'CASUAL',
          startDate: '2026-11-05',
          endDate: '2026-11-01',
          reason: 'Invalid date range test',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toContain('earlier than start date');
    });

    it('should allow teacher to fetch their own leaves list (deduplicated)', async () => {
      const res = await request(app)
        .get('/api/v1/leaves/staff/my-leaves')
        .set('Authorization', `Bearer ${teacherToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      const matching = res.body.data.filter((l: any) => l.id === createdStaffLeaveId);
      expect(matching.length).toBe(1);
    });
  });

  describe('Staff Leave Recommendation (by another teacher of the same wing)', () => {
    it('should allow a teacher of the same wing to recommend a pending teacher leave', async () => {
      const res = await request(app)
        .patch(`/api/v1/leaves/staff/${createdStaffLeaveId}/recommend`)
        .set('Authorization', `Bearer ${coordinatorToken}`)
        .send({
          recommendation: 'Syllabus covered. Recommend approval.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('RECOMMENDED');
      expect(res.body.data.coordinator_recommendation).toBe('Syllabus covered. Recommend approval.');
      expect(res.body.data.recommended_by_name).toBeTruthy();
    });

    it('should REJECT teacher trying to recommend a leave with 403 Forbidden', async () => {
      const res = await request(app)
        .patch(`/api/v1/leaves/staff/${createdStaffLeaveId}/recommend`)
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({
          recommendation: 'Unauthorized self-recommendation',
        });

      expect(res.status).toBe(403);
    });
  });

  describe('Staff Leave Management Decision (Approve / Reject)', () => {
    it('should allow Management to view the pending approval queue', async () => {
      const res = await request(app)
        .get('/api/v1/leaves/staff/management-queue')
        .set('Authorization', `Bearer ${managementToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('should allow Management to view and filter the staff leave queue by status and search term', async () => {
      const res = await request(app)
        .get('/api/v1/leaves/staff/management-queue?status=PENDING&search=Sunita')
        .set('Authorization', `Bearer ${managementToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.every((l: any) => l.status === 'PENDING')).toBe(true);
    });

    it('should REJECT a teacher trying to execute final sanction with 403 Forbidden', async () => {
      const res = await request(app)
        .patch(`/api/v1/leaves/staff/${createdStaffLeaveId}/decide`)
        .set('Authorization', `Bearer ${coordinatorToken}`)
        .send({
          decision: 'APPROVED',
          comment: 'Teacher unauthorized to approve',
        });

      expect(res.status).toBe(403);
    });

    it('should allow Management to approve the recommended teacher leave', async () => {
      const res = await request(app)
        .patch(`/api/v1/leaves/staff/${createdStaffLeaveId}/decide`)
        .set('Authorization', `Bearer ${managementToken}`)
        .send({
          decision: 'APPROVED',
          comment: 'Sanctioned with full pay.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('APPROVED');
      expect(res.body.data.management_comment).toBe('Sanctioned with full pay.');
      expect(res.body.data.sanctioned_at).toBeTruthy();
    });

    it('should prevent altering decision for an already sanctioned leave (Invalid state transition)', async () => {
      const res = await request(app)
        .patch(`/api/v1/leaves/staff/${createdStaffLeaveId}/decide`)
        .set('Authorization', `Bearer ${managementToken}`)
        .send({
          decision: 'REJECTED',
          comment: 'Attempting override after approval',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toContain('already sanctioned');
    });
  });

  describe('Student Leave Endpoints', () => {
    let studentLeaveId: string;

    it('should allow student to submit a leave application', async () => {
      const res = await request(app)
        .post('/api/v1/leaves/student')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          startDate: '2026-11-10',
          endDate: '2026-11-12',
          reason: 'Family out of station travel',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('PENDING');
      studentLeaveId = res.body.data.id;
    });

    it('should allow a teacher of the same wing to recommend a pending teacher leave using note field from mobile client', async () => {
      // First create another leave to recommend with note
      const createRes = await request(app)
        .post('/api/v1/leaves/staff')
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({
          leaveType: 'CASUAL',
          startDate: '2026-11-25',
          endDate: '2026-11-26',
          reason: 'Personal work',
        });

      expect(createRes.status).toBe(201);

      const noteRes = await request(app)
        .patch(`/api/v1/leaves/staff/${createRes.body.data.id}/recommend`)
        .set('Authorization', `Bearer ${coordinatorToken}`)
        .send({
          note: 'Substitute assigned. Recommended.',
        });

      expect(noteRes.status).toBe(200);
      expect(noteRes.body.data.status).toBe('RECOMMENDED');
      expect(noteRes.body.data.coordinator_recommendation).toBe('Substitute assigned. Recommended.');
    });

    it('should allow student to submit a leave application using snake_case payload from mobile client', async () => {
      const res = await request(app)
        .post('/api/v1/leaves/student')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          start_date: '2026-11-15',
          end_date: '2026-11-16',
          reason: 'Family urgent wedding ceremony',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('PENDING');
    });

    it('should allow student to view their own submitted leave applications', async () => {
      const res = await request(app)
        .get('/api/v1/leaves/student/my-leaves')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.some((l: any) => l.id === studentLeaveId)).toBe(true);
    });

    it('should verify that legacy unconfirmed approval route returns 404', async () => {
      const res = await request(app)
        .patch(`/api/v1/leaves/student/${studentLeaveId}/approve`)
        .set('Authorization', `Bearer ${teacherToken}`);

      expect(res.status).toBe(404);
    });

    it('should allow authorized reviewer to update student leave status to APPROVED with remarks', async () => {
      const res = await request(app)
        .patch(`/api/v1/leaves/student/${studentLeaveId}/status`)
        .set('Authorization', `Bearer ${managementToken}`)
        .send({
          status: 'APPROVED',
          remarks: 'Approved. Take care of studies.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('APPROVED');
      expect(res.body.data.remarks).toBe('Approved. Take care of studies.');
    });

    it('should lock already decided student leave from further edits (Invalid state transition)', async () => {
      const res = await request(app)
        .patch(`/api/v1/leaves/student/${studentLeaveId}/status`)
        .set('Authorization', `Bearer ${managementToken}`)
        .send({
          status: 'REJECTED',
          remarks: 'Trying to reject after approval',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toContain('already finalized');
    });

    it('should allow student or staff to upload leave attachment document', async () => {
      const uploadSpy = jest.spyOn(CloudinaryService, 'uploadBuffer').mockResolvedValueOnce({
        url: 'https://res.cloudinary.com/test-school/raw/upload/v12345/leaves/mock.pdf',
        publicId: 'leaves/mock',
      });

      const samplePdf = Buffer.from('%PDF-1.4\n%test leave document\n%%EOF');
      const res = await request(app)
        .post('/api/v1/leaves/attachment-upload?fileName=medical_slip.pdf')
        .set('Authorization', `Bearer ${studentToken}`)
        .set('Content-Type', 'application/pdf')
        .send(samplePdf);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.attachmentUrl).toBe('https://res.cloudinary.com/test-school/raw/upload/v12345/leaves/mock.pdf');
      expect(res.body.data.attachmentName).toBe('medical_slip.pdf');
      uploadSpy.mockRestore();
    });

    it('should allow teacher/admin to filter class leaves by status and search term', async () => {
      const res = await request(app)
        .get('/api/v1/leaves/student/class-requests?status=APPROVED&search=Aarav')
        .set('Authorization', `Bearer ${managementToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.every((l: any) => l.status === 'APPROVED')).toBe(true);
    });

    it('should allow assigned Class Teacher to approve student leave with remarks: null', async () => {
      const createRes = await request(app)
        .post('/api/v1/leaves/student')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          startDate: '2026-11-18',
          endDate: '2026-11-18',
          reason: 'Doctor appointment null remarks test',
        });

      expect(createRes.status).toBe(201);
      const leaveId = createRes.body.data.id;

      const res = await request(app)
        .patch(`/api/v1/leaves/student/${leaveId}/status`)
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({
          status: 'APPROVED',
          remarks: null,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('APPROVED');
      expect(res.body.data.remarks).toBeNull();
    });

    it('should allow a teacher assigned to multiple homerooms to approve a leave from their second section', async () => {
      const teacherRow = await pool.query(
        `SELECT sp.id AS staff_id, u.school_id, sa.class_id, sa.section_id
         FROM users u
         JOIN staff_profiles sp ON sp.user_id = u.id
         JOIN staff_assignments sa ON sa.staff_id = sp.id AND sa.assignment_type = 'CLASS_TEACHER'
         WHERE u.identifier = 'teacher1'
         LIMIT 1`
      );
      expect(teacherRow.rows.length).toBe(1);
      const { staff_id: staffId, school_id: schoolId, class_id: primaryClassId, section_id: primarySectionId } =
        teacherRow.rows[0];

      const studentRow = await pool.query(
        `SELECT sp.id AS student_id
         FROM users u
         JOIN student_profiles sp ON sp.user_id = u.id
         WHERE u.identifier = 'student1'
         LIMIT 1`
      );
      const studentId = studentRow.rows[0].student_id;

      const secRes = await pool.query(
        `INSERT INTO sections (class_id, name) VALUES ($1, $2) RETURNING id`,
        [primaryClassId, `TMP-MULTI-${Date.now()}`]
      );
      const secondSectionId = secRes.rows[0].id;

      const assignRes = await pool.query(
        `INSERT INTO staff_assignments (staff_id, class_id, section_id, assignment_type)
         VALUES ($1, $2, $3, 'CLASS_TEACHER')
         RETURNING id`,
        [staffId, primaryClassId, secondSectionId]
      );
      const secondAssignId = assignRes.rows[0].id;

      const leaveRes = await pool.query(
        `INSERT INTO student_leaves (school_id, student_id, class_id, section_id, start_date, end_date, reason, status)
         VALUES ($1, $2, $3, $4, '2026-11-22', '2026-11-22', 'Multi-homeroom second section leave test', 'PENDING')
         RETURNING id`,
        [schoolId, studentId, primaryClassId, secondSectionId]
      );
      const secondLeaveId = leaveRes.rows[0].id;

      try {
        expect(secondSectionId).not.toBe(primarySectionId);
        const res = await request(app)
          .patch(`/api/v1/leaves/student/${secondLeaveId}/status`)
          .set('Authorization', `Bearer ${teacherToken}`)
          .send({
            status: 'APPROVED',
            remarks: null,
          });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.status).toBe('APPROVED');
      } finally {
        await pool.query(`DELETE FROM student_leaves WHERE id = $1`, [secondLeaveId]);
        await pool.query(`DELETE FROM staff_assignments WHERE id = $1`, [secondAssignId]);
        await pool.query(`DELETE FROM sections WHERE id = $1`, [secondSectionId]);
      }
    });

    it('should reject teacher trying to approve a leave outside their assigned class/section with 403', async () => {
      const teacherRow = await pool.query(
        `SELECT u.school_id, sa.class_id
         FROM users u
         JOIN staff_profiles sp ON sp.user_id = u.id
         JOIN staff_assignments sa ON sa.staff_id = sp.id AND sa.assignment_type = 'CLASS_TEACHER'
         WHERE u.identifier = 'teacher1'
         LIMIT 1`
      );
      const { school_id: schoolId, class_id: primaryClassId } = teacherRow.rows[0];

      const studentRow = await pool.query(
        `SELECT sp.id AS student_id
         FROM users u
         JOIN student_profiles sp ON sp.user_id = u.id
         WHERE u.identifier = 'student1'
         LIMIT 1`
      );
      const studentId = studentRow.rows[0].student_id;

      const secRes = await pool.query(
        `INSERT INTO sections (class_id, name) VALUES ($1, $2) RETURNING id`,
        [primaryClassId, `TMP-OUT-${Date.now()}`]
      );
      const otherSectionId = secRes.rows[0].id;

      const leaveRes = await pool.query(
        `INSERT INTO student_leaves (school_id, student_id, class_id, section_id, start_date, end_date, reason, status)
         VALUES ($1, $2, $3, $4, '2026-11-23', '2026-11-23', 'Outside homeroom scope leave test', 'PENDING')
         RETURNING id`,
        [schoolId, studentId, primaryClassId, otherSectionId]
      );
      const otherLeaveId = leaveRes.rows[0].id;

      try {
        const res = await request(app)
          .patch(`/api/v1/leaves/student/${otherLeaveId}/status`)
          .set('Authorization', `Bearer ${teacherToken}`)
          .send({
            status: 'APPROVED',
            remarks: null,
          });

        expect(res.status).toBe(403);
        expect(res.body.success).toBe(false);
        expect(res.body.error).toContain('assigned class and section');
      } finally {
        await pool.query(`DELETE FROM student_leaves WHERE id = $1`, [otherLeaveId]);
        await pool.query(`DELETE FROM sections WHERE id = $1`, [otherSectionId]);
      }
    });
  });
});
