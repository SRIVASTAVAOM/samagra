import request from 'supertest';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { ensureTeacher1ClassTeacher } from './support/seedTeacher';

describe('Academics Master & Rosters API Tests', () => {
  let studentToken: string;
  let teacherToken: string;
  let adminToken: string;
  let classId: string;
  let sectionId: string;

  beforeAll(async () => {
    await ensureTeacher1ClassTeacher(); // teacher1's homeroom + allocation, whatever ran before
    // Login Student1
    const sRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'student1', password: 'Password@123' });
    studentToken = sRes.body.data.token;
    classId = sRes.body.data.user.classId;
    sectionId = sRes.body.data.user.sectionId;

    // Login Teacher1
    const tRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'teacher1', password: 'Password@123' });
    teacherToken = tRes.body.data.token;

    // Login Management (Admin)
    const mRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'management1', password: 'Password@123' });
    adminToken = mRes.body.data.token;
  });

  afterAll(async () => {
    await pool.end();
  });

  describe('GET /api/v1/academics/subjects', () => {
    it('should return list of subjects for authenticated users', async () => {
      const res = await request(app)
        .get('/api/v1/academics/subjects')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(4);
      expect(res.body.data.some((s: any) => s.code === 'MATH10')).toBe(true);
    });

    it('should reject unauthenticated request with 401', async () => {
      const res = await request(app).get('/api/v1/academics/subjects');
      expect(res.status).toBe(401);
    });
  });

  describe('GET /api/v1/academics/class-roster/:classId/:sectionId', () => {
    it('should allow student to fetch their own class roster with clean classmate fields and no sensitive PII', async () => {
      const res = await request(app)
        .get(`/api/v1/academics/class-roster/${classId}/${sectionId}`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(2); // student1 and student2
      expect(res.body.data.some((s: any) => s.admission_number === 'ADM2026001')).toBe(true);
      expect(res.body.data.some((s: any) => s.admission_number === 'ADM2026002')).toBe(true);

      const first = res.body.data[0];
      expect(first).toHaveProperty('first_name');
      expect(first).toHaveProperty('full_name');
      expect(first).toHaveProperty('roll_number');
      expect(first).toHaveProperty('roll_no');
      expect(first).toHaveProperty('date_of_birth');
      expect(first).toHaveProperty('birthday_formatted');
      expect(first.emergency_phone).toBeUndefined();
      expect(first.blood_group).toBeUndefined();
      expect(first.medical_notes).toBeUndefined();
      expect(first.gender).toBeUndefined();
    });

    it('should REJECT malformed classId or sectionId with 400 Bad Request', async () => {
      const res = await request(app)
        .get('/api/v1/academics/class-roster/not-a-uuid/also-invalid')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should REJECT student trying to view another class roster with 403 Forbidden', async () => {
      const randomClassId = '00000000-0000-0000-0000-000000000099';
      const randomSectionId = '00000000-0000-0000-0000-000000000098';

      const res = await request(app)
        .get(`/api/v1/academics/class-roster/${randomClassId}/${randomSectionId}`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toContain('outside your assigned scope');
    });

    it('should allow teacher to fetch roster for their allocated class', async () => {
      const res = await request(app)
        .get(`/api/v1/academics/class-roster/${classId}/${sectionId}`)
        .set('Authorization', `Bearer ${teacherToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('GET /api/v1/academics/my-roster & my-allocations', () => {
    it('should return deduplicated taught students with class/section/subject metadata for teacher', async () => {
      const res = await request(app)
        .get('/api/v1/academics/my-roster')
        .set('Authorization', `Bearer ${teacherToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(2);

      const ids = res.body.data.map((s: any) => s.id);
      expect(new Set(ids).size).toBe(ids.length);

      const first = res.body.data[0];
      expect(first).toHaveProperty('class_name');
      expect(first).toHaveProperty('section_name');
      expect(Array.isArray(first.subjects)).toBe(true);
      expect(Array.isArray(first.subject_ids)).toBe(true);
    });

    it('should return teacher homeroom and subject allocations with student counts', async () => {
      const res = await request(app)
        .get('/api/v1/academics/my-allocations')
        .set('Authorization', `Bearer ${teacherToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('homeroom');
      expect(res.body.data).toHaveProperty('allocations');
      expect(Array.isArray(res.body.data.allocations)).toBe(true);
      if (res.body.data.homeroom) {
        expect(typeof res.body.data.homeroom.student_count).toBe('number');
      }
      if (res.body.data.allocations.length > 0) {
        for (const allocation of res.body.data.allocations) {
          expect(allocation).toEqual(expect.objectContaining({
            class_id: expect.any(String),
            class_name: expect.any(String),
            section_id: expect.any(String),
            section_name: expect.any(String),
            subject_id: expect.any(String),
            subject_name: expect.any(String),
            is_class_teacher: expect.any(Boolean),
            student_count: expect.any(Number),
          }));
        }
      }
    });

    it('should reject student accessing my-roster with 403 Forbidden', async () => {
      const res = await request(app)
        .get('/api/v1/academics/my-roster')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(403);
    });
  });

  describe('GET /api/v1/academics/subject-teachers', () => {
    it('should return Class Teacher and allocated subject teachers with full metadata for student', async () => {
      const res = await request(app)
        .get('/api/v1/academics/subject-teachers')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.some((t: any) => t.is_class_teacher === true && t.subject_code === 'HOMEROOM')).toBe(true);
      expect(res.body.data.some((t: any) => t.subject_name === 'Mathematics')).toBe(true);
      expect(res.body.data.some((t: any) => t.subject_name === 'Science')).toBe(true);

      const math = res.body.data.find((t: any) => t.subject_name === 'Mathematics');
      expect(math).toBeDefined();
      expect(math).toHaveProperty('subject_id');
      expect(math).toHaveProperty('subject_type');
      expect(math).toHaveProperty('teacher_phone');
      expect(math).toHaveProperty('avatar_url');
      expect(math).toHaveProperty('employee_code');
    });
  });

  describe('Subject Master Management Endpoints', () => {
    let createdSubjectId: string;

    it('GET /api/v1/academics/subjects/master - should return subjects with mapped classes and teacher counts', async () => {
      const res = await request(app)
        .get('/api/v1/academics/subjects/master')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
      const first = res.body.data[0];
      expect(first).toHaveProperty('id');
      expect(first).toHaveProperty('name');
      expect(first).toHaveProperty('code');
      expect(first).toHaveProperty('type');
      expect(first).toHaveProperty('classes');
      expect(first).toHaveProperty('teachers_count');
    });

    it('POST /api/v1/academics/subjects - should allow admin to create a new subject', async () => {
      const uniqueCode = `TESTSUB_${Date.now().toString().slice(-4)}`;
      const res = await request(app)
        .post('/api/v1/academics/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Advanced Robotics',
          code: uniqueCode,
          type: 'PRACTICAL',
          class_ids: [classId],
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Advanced Robotics');
      expect(res.body.data.code).toBe(uniqueCode);
      expect(res.body.data.type).toBe('PRACTICAL');
      createdSubjectId = res.body.data.id;
    });

    it('POST /api/v1/academics/subjects - should reject duplicate subject code with 400', async () => {
      const res = await request(app)
        .post('/api/v1/academics/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Duplicate Math',
          code: 'MATH10',
          type: 'THEORY',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('PATCH /api/v1/academics/subjects/:id - should update subject details', async () => {
      expect(createdSubjectId).toBeDefined();
      const res = await request(app)
        .patch(`/api/v1/academics/subjects/${createdSubjectId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Advanced Robotics & AI',
          type: 'ELECTIVE',
          is_active: true,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Advanced Robotics & AI');
      expect(res.body.data.type).toBe('ELECTIVE');
    });

    it('DELETE /api/v1/academics/subjects/:id - should delete created subject', async () => {
      expect(createdSubjectId).toBeDefined();
      const res = await request(app)
        .delete(`/api/v1/academics/subjects/${createdSubjectId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toContain('deleted');
    });
  });
});
