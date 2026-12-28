import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { env } from '../src/config/env.config';
import { ensureTeacher1Maths } from './support/seedTeacher';
import { mockCloudinary } from './support/mockCloudinary';

describe('Homework Management API Tests', () => {
  // jest resets mocks before every test (resetMocks), so the storage stand-in is set each time
  beforeEach(() => mockCloudinary());

  let teacherToken: string;
  let studentToken: string;
  let student2Token: string;
  let coordinatorToken: string;
  let classId: string;
  let sectionId: string;
  let mathSubjectId: string;
  let createdHomeworkId: string;

  beforeAll(async () => {
    // 1. Login Teacher1
    const tLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'teacher1', password: 'Password@123' });
    teacherToken = tLogin.body.data.token;

    // 2. Login Student1
    const sLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'student1', password: 'Password@123' });
    studentToken = sLogin.body.data.token;

    // 3. Login Coordinator1
    const cLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'management1', password: 'Password@123' });
    coordinatorToken = cLogin.body.data.token;

    // 4. Fetch Class, Section, and Math Subject IDs
    // The class, section and Maths subject that teacher1 teaches (restored if another test changed allocations)
    const alloc = await ensureTeacher1Maths();
    classId = alloc.classId;
    sectionId = alloc.sectionId;
    mathSubjectId = alloc.subjectId;
  });

  afterAll(async () => {
    // Clean up test homework
    if (createdHomeworkId) {
      await pool.query(`DELETE FROM homework_assignments WHERE id = $1;`, [createdHomeworkId]);
    }
    await pool.end();
  });

  describe('POST /api/v1/homework (Create Homework)', () => {
    it('should allow allocated teacher to create homework assignment', async () => {
      const res = await request(app)
        .post('/api/v1/homework')
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({
          classId,
          sectionId,
          subjectId: mathSubjectId,
          title: 'Polynomial Division Worksheet',
          description: 'Complete questions 1 to 5 from page 48.',
          assignedDate: '2026-10-25',
          dueDate: '2026-10-30',
          attachmentName: 'polynomial_worksheet.pdf',
          s3AttachmentKey: 'schools/APEX01/homework/poly_ws.pdf',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.title).toBe('Polynomial Division Worksheet');
      expect(res.body.data.s3_attachment_key).toBe('schools/APEX01/homework/poly_ws.pdf');
      createdHomeworkId = res.body.data.id;
    });

    it('should reject homework when dueDate is earlier than assigned date', async () => {
      const res = await request(app)
        .post('/api/v1/homework')
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({
          classId,
          sectionId,
          subjectId: mathSubjectId,
          title: 'Invalid Date Homework',
          description: 'This has an impossible due date.',
          assignedDate: '2026-10-25',
          dueDate: '2026-10-20',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/due date cannot be earlier/i);
    });

    it('should REJECT student trying to create homework with 403 Forbidden', async () => {
      const res = await request(app)
        .post('/api/v1/homework')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          classId,
          sectionId,
          subjectId: mathSubjectId,
          title: 'Student Attempted Homework',
          description: 'Should not succeed.',
          dueDate: '2026-10-30',
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });
  });

  describe('GET /api/v1/homework/student/my-class', () => {
    it('should allow student to fetch homework for their enrolled class & section', async () => {
      const res = await request(app)
        .get('/api/v1/homework/student/my-class')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThan(0);
      const item = res.body.data[0];
      expect(item).toHaveProperty('title');
      expect(item).toHaveProperty('student_status');
    });

    it('should reject non-student calling student/my-class with 403', async () => {
      const res = await request(app)
        .get('/api/v1/homework/student/my-class')
        .set('Authorization', `Bearer ${teacherToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });
  });

  describe('POST /api/v1/homework/:id/completion (Student Completion Toggle)', () => {
    it('should allow student to mark their homework as COMPLETED', async () => {
      const res = await request(app)
        .post(`/api/v1/homework/${createdHomeworkId}/completion`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ status: 'COMPLETED' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('COMPLETED');
    });

    it('should allow student to toggle homework back to PENDING', async () => {
      const res = await request(app)
        .post(`/api/v1/homework/${createdHomeworkId}/completion`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ status: 'PENDING' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('PENDING');
    });

    it('should REJECT teacher trying to update student completion with 403 Forbidden', async () => {
      const res = await request(app)
        .post(`/api/v1/homework/${createdHomeworkId}/completion`)
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({ status: 'COMPLETED' });

      expect(res.status).toBe(403);
    });

    it('should allow student to submit homework notes and attachment via POST /:id/submit', async () => {
      const res = await request(app)
        .post(`/api/v1/homework/${createdHomeworkId}/submit`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          submissionText: 'Solved all 5 polynomial problems cleanly.',
          submissionAttachmentKey: 'https://res.cloudinary.com/demo/image/upload/v1/hw_solution.jpg',
          submissionAttachmentName: 'hw_solution.jpg',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('COMPLETED');
      expect(res.body.data.submission_text).toBe('Solved all 5 polynomial problems cleanly.');
      expect(res.body.data.submission_attachment_name).toBe('hw_solution.jpg');

      const listRes = await request(app)
        .get('/api/v1/homework/student/my-class')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(listRes.status).toBe(200);
      const item = listRes.body.data.find((h: any) => h.id === createdHomeworkId);
      expect(item).toBeDefined();
      expect(item.student_status).toBe('COMPLETED');
      expect(item.submission_text).toBe('Solved all 5 polynomial problems cleanly.');
      expect(item.submission_attachment_name).toBe('hw_solution.jpg');
    });

    it('should reject empty student submission without note or attachment', async () => {
      const res = await request(app)
        .post(`/api/v1/homework/${createdHomeworkId}/submit`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  describe('GET /api/v1/homework/teacher/my-assigned', () => {
    it('should allow teacher to view list of their assigned homework with completion counts', async () => {
      const res = await request(app)
        .get('/api/v1/homework/teacher/my-assigned')
        .set('Authorization', `Bearer ${teacherToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.data[0]).toHaveProperty('completed_count');
    });
  });

  describe('GET /api/v1/homework/:id/attachment-download', () => {
    it('should return short-lived download URL for homework with attachment', async () => {
      const res = await request(app)
        .get(`/api/v1/homework/${createdHomeworkId}/attachment-download`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('downloadUrl');
      expect(res.body.data).toHaveProperty('attachmentName');
    });

    it('should return download URL for student submission attachment when kind=submission', async () => {
      const res = await request(app)
        .get(`/api/v1/homework/${createdHomeworkId}/attachment-download?kind=submission`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.downloadUrl).toContain('hw_solution.jpg');
      expect(res.body.data.attachmentName).toBe('hw_solution.jpg');
    });
  });

  describe('POST /api/v1/homework/attachment-upload', () => {
    it('should reject file upload when unauthenticated', async () => {
      const res = await request(app)
        .post('/api/v1/homework/attachment-upload')
        .send(Buffer.from('%PDF-1.4 test content'));

      expect(res.status).toBe(401);
    });

    it('should allow student file upload for homework submissions', async () => {
      const res = await request(app)
        .post('/api/v1/homework/attachment-upload?fileName=student_work.pdf')
        .set('Authorization', `Bearer ${studentToken}`)
        .set('Content-Type', 'application/pdf')
        .send(Buffer.from('%PDF-1.4 test content'));

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.attachmentName).toBe('student_work.pdf');
    });

    it('should reject empty file data with 400', async () => {
      const res = await request(app)
        .post('/api/v1/homework/attachment-upload?fileName=empty.pdf')
        .set('Authorization', `Bearer ${teacherToken}`)
        .set('Content-Type', 'application/pdf')
        .send(Buffer.alloc(0));

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should reject invalid file format with 400', async () => {
      const res = await request(app)
        .post('/api/v1/homework/attachment-upload?fileName=malicious.exe')
        .set('Authorization', `Bearer ${teacherToken}`)
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.from('Not allowed content'));

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('Invalid file format');
    });

    it('should reject files exceeding strict 5 MB limit with 400', async () => {
      const oversizedBuffer = Buffer.alloc(5 * 1024 * 1024 + 1024, 0x41); // > 5 MB
      const res = await request(app)
        .post('/api/v1/homework/attachment-upload?fileName=large.pdf')
        .set('Authorization', `Bearer ${teacherToken}`)
        .set('Content-Type', 'application/pdf')
        .send(oversizedBuffer);

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('5 MB');
    });

    it('should accept and upload a valid image under 5 MB', async () => {
      const validPngBase64 =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const validPngBuffer = Buffer.from(validPngBase64, 'base64');

      const res = await request(app)
        .post('/api/v1/homework/attachment-upload?fileName=assignment_diagram.png')
        .set('Authorization', `Bearer ${teacherToken}`)
        .set('Content-Type', 'image/png')
        .send(validPngBuffer);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('attachmentUrl');
      expect(res.body.data.attachmentName).toBe('assignment_diagram.png');
    }, 15000);
  });

  describe('Scope, PROFILE_NOT_FOUND & Submission Download Regression Tests', () => {
    it('should allow teacher to download a student submission attachment via ?kind=submission&studentId=...', async () => {
      const sRow = await pool.query(
        `SELECT sp.id AS student_id
         FROM users u
         JOIN student_profiles sp ON sp.user_id = u.id
         WHERE u.identifier = 'student1'
         LIMIT 1`
      );
      const student1ProfileId = sRow.rows[0].student_id as string;

      const res = await request(app)
        .get(
          `/api/v1/homework/${createdHomeworkId}/attachment-download?kind=submission&studentId=${student1ProfileId}`
        )
        .set('Authorization', `Bearer ${teacherToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.downloadUrl).toContain('hw_solution.jpg');
      expect(res.body.data.attachmentName).toBe('hw_solution.jpg');
    });

    it('should ignore studentId query param for STUDENT role and always return their own submission', async () => {
      const fakeOtherStudentId = '00000000-0000-4000-8000-000000000099';
      const res = await request(app)
        .get(
          `/api/v1/homework/${createdHomeworkId}/attachment-download?kind=submission&studentId=${fakeOtherStudentId}`
        )
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.downloadUrl).toContain('hw_solution.jpg');
      expect(res.body.data.attachmentName).toBe('hw_solution.jpg');
    });

    it('should return 403 FORBIDDEN_SCOPE when an unallocated teacher accesses another teacher homework detail or submissions', async () => {
      const tRow = await pool.query(
        `SELECT u.id AS user_id, u.school_id
         FROM users u
         WHERE u.identifier = 'teacher1'
         LIMIT 1`
      );
      const schoolId = tRow.rows[0].school_id as string;

      const tmpUser = await pool.query(
        `INSERT INTO users (school_id, identifier, password_hash, is_active)
         VALUES ($1, $2, 'unused', TRUE)
         RETURNING id`,
        [schoolId, `tmp_hw_teacher_${Date.now()}`]
      );
      const tmpUserId = tmpUser.rows[0].id as string;

      const roleRow = await pool.query(`SELECT id FROM roles WHERE name = 'TEACHER' LIMIT 1`);
      await pool.query(
        `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`,
        [tmpUserId, roleRow.rows[0].id]
      );

      const tmpStaff = await pool.query(
        `INSERT INTO staff_profiles (user_id, employee_code, first_name, last_name)
         VALUES ($1, $2, 'Temp', 'Teacher')
         RETURNING id`,
        [tmpUserId, `TMP-HW-${Date.now()}`]
      );
      const tmpStaffId = tmpStaff.rows[0].id as string;

      const otherTeacherToken = jwt.sign(
        {
          userId: tmpUserId,
          schoolId,
          identifier: 'tmp_hw_teacher',
          email: null,
          roles: ['TEACHER'],
          profileId: tmpStaffId,
          wingId: null,
          classId: null,
          sectionId: null,
          tokenVersion: 1,
        },
        env.JWT_SECRET,
        { algorithm: 'HS256', expiresIn: '1h' }
      );

      try {
        const detailRes = await request(app)
          .get(`/api/v1/homework/${createdHomeworkId}`)
          .set('Authorization', `Bearer ${otherTeacherToken}`);
        expect(detailRes.status).toBe(403);
        expect(detailRes.body.success).toBe(false);

        const subsRes = await request(app)
          .get(`/api/v1/homework/${createdHomeworkId}/submissions`)
          .set('Authorization', `Bearer ${otherTeacherToken}`);
        expect(subsRes.status).toBe(403);
        expect(subsRes.body.success).toBe(false);
      } finally {
        await pool.query(`DELETE FROM staff_profiles WHERE id = $1`, [tmpStaffId]);
        await pool.query(`DELETE FROM user_roles WHERE user_id = $1`, [tmpUserId]);
        await pool.query(`DELETE FROM users WHERE id = $1`, [tmpUserId]);
      }
    });

    it('should return 404 PROFILE_NOT_FOUND when a teacher token has null profileId', async () => {
      const tRow = await pool.query(
        `SELECT id, school_id, COALESCE(token_version, 1) AS token_version
         FROM users
         WHERE identifier = 'teacher1'
         LIMIT 1`
      );
      const { id: userId, school_id: schoolId, token_version: tokenVersion } = tRow.rows[0];

      const nullProfileToken = jwt.sign(
        {
          userId,
          schoolId,
          identifier: 'teacher1',
          email: null,
          roles: ['TEACHER'],
          profileId: null,
          wingId: null,
          classId: null,
          sectionId: null,
          tokenVersion: Number(tokenVersion),
        },
        env.JWT_SECRET,
        { algorithm: 'HS256', expiresIn: '1h' }
      );

      const res = await request(app)
        .get('/api/v1/homework/teacher/my-assigned')
        .set('Authorization', `Bearer ${nullProfileToken}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('PROFILE_NOT_FOUND');
    });
  });
});
