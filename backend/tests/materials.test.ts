import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { MaterialsService } from '../src/modules/materials/materials.service';
import { CloudinaryService, MaterialUploadCapability } from '../src/services/cloudinary.service';
import { TokenPayload } from '../src/types/auth.types';
import { ensureTeacher1Maths } from './support/seedTeacher';
import { mockCloudinary } from './support/mockCloudinary';

describe('Academic Materials & S3 Pre-signed URL API Tests', () => {
  // jest resets mocks before every test (resetMocks), so the storage stand-in is set each time
  beforeEach(() => mockCloudinary());

  let teacherToken: string;
  let studentToken: string;
  let adminToken: string;
  let classId: string;
  let mathSubjectId: string;
  let materialId: string;
  let uploadUrl: string;

  beforeAll(async () => {
    // Login Teacher1
    const tLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'teacher1', password: 'Password@123' });
    teacherToken = tLogin.body.data.token;

    // Login Student1
    const sLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'student1', password: 'Password@123' });
    studentToken = sLogin.body.data.token;

    // Login Admin (Management)
    const mLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'management1', password: 'Password@123' });
    adminToken = mLogin.body.data.token;

    // Fetch Class & Subject
    // The class, section and Maths subject that teacher1 teaches (restored if another test changed allocations)
    const alloc = await ensureTeacher1Maths();
    classId = alloc.classId;
    mathSubjectId = alloc.subjectId;
  });

  afterAll(async () => {
    if (materialId) {
      await pool.query(`DELETE FROM academic_materials WHERE id = $1;`, [materialId]);
    }
    await pool.end();
  });

  describe('POST /api/v1/materials/presigned-upload-url (Upload Initiation)', () => {
    it('should generate pre-signed upload URL for authorized teacher with valid PDF metadata', async () => {
      const res = await request(app)
        .post('/api/v1/materials/presigned-upload-url')
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({
          classId,
          subjectId: mathSubjectId,
          title: 'Trigonometry Concept Map',
          description: 'High-yield memory map for trigonometric identities.',
          fileName: 'trig_concept_map.pdf',
          fileSizeBytes: 1048576, // 1 MB
          contentType: 'application/pdf',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('uploadUrl');
      expect(res.body.data).toHaveProperty('fileKey');
      expect(res.body.data).toHaveProperty('materialId');
      expect(res.body.data.expiresInSeconds).toBe(300);
      expect(new URL(res.body.data.uploadUrl).searchParams.has('capability')).toBe(true);
      expect(new URL(res.body.data.uploadUrl).searchParams.has('key')).toBe(false);
      expect(res.body.data.fileKey).toContain(`schools/`);
      materialId = res.body.data.materialId;
      uploadUrl = res.body.data.uploadUrl;
    });

    it('should REJECT file upload when contentType is not in allowed list', async () => {
      const res = await request(app)
        .post('/api/v1/materials/presigned-upload-url')
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({
          classId,
          subjectId: mathSubjectId,
          title: 'Malicious Executable Attempt',
          fileName: 'script.sh',
          fileSizeBytes: 500,
          contentType: 'application/x-sh',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/is not permitted/i);
    });

    it('should REJECT file upload when file size exceeds 10MB limit', async () => {
      const res = await request(app)
        .post('/api/v1/materials/presigned-upload-url')
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({
          classId,
          subjectId: mathSubjectId,
          title: 'Oversized Video File',
          fileName: 'large_lecture.mp4',
          fileSizeBytes: 25 * 1024 * 1024, // 25 MB > 10 MB
          contentType: 'application/pdf',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/exceeds the allowed maximum limit/i);
    });

    it('should REJECT student attempting to request upload URL with 403 Forbidden', async () => {
      const res = await request(app)
        .post('/api/v1/materials/presigned-upload-url')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          classId,
          subjectId: mathSubjectId,
          title: 'Student Attempted Material',
          fileName: 'notes.pdf',
          fileSizeBytes: 1000,
          contentType: 'application/pdf',
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });
  });

  describe('Material storage upload capability', () => {
    const pdfBody = () => {
      const buffer = Buffer.alloc(1048576);
      Buffer.from('%PDF-1.4').copy(buffer);
      return buffer;
    };

    const uploadPath = () => {
      const url = new URL(uploadUrl);
      return `${url.pathname}${url.search}`;
    };

    const capabilityClaims = (): MaterialUploadCapability => {
      const token = new URL(uploadUrl).searchParams.get('capability');
      if (!token) throw new Error('Expected upload capability in issued URL');
      const decoded = jwt.decode(token);
      if (!decoded || typeof decoded === 'string') throw new Error('Invalid issued upload capability');
      return {
        purpose: 'material-upload',
        userId: String(decoded.userId),
        schoolId: String(decoded.schoolId),
        materialId: String(decoded.materialId),
        fileKey: String(decoded.fileKey),
        contentType: String(decoded.contentType),
        maxSizeBytes: Number(decoded.maxSizeBytes),
        allowedMethods: decoded.allowedMethods as Array<'PUT' | 'POST'>,
      };
    };

    it('rejects unauthenticated storage upload requests', async () => {
      const res = await request(app)
        .put(uploadPath());

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('rejects authenticated users without the teacher upload role', async () => {
      const res = await request(app)
        .put(uploadPath())
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('rejects invalid and expired upload capabilities', async () => {
      const invalidUrl = new URL(uploadUrl);
      invalidUrl.searchParams.set('capability', 'invalid.token.value');
      const invalidRes = await request(app)
        .put(`${invalidUrl.pathname}${invalidUrl.search}`)
        .set('Authorization', `Bearer ${teacherToken}`)
        .set('Content-Type', 'application/pdf')
        .send(pdfBody());
      expect(invalidRes.status).toBe(401);

      const expiredCapability = CloudinaryService.signMaterialUploadCapability(capabilityClaims(), -1);
      const expiredUrl = new URL(uploadUrl);
      expiredUrl.searchParams.set('capability', expiredCapability);
      const expiredRes = await request(app)
        .put(`${expiredUrl.pathname}${expiredUrl.search}`)
        .set('Authorization', `Bearer ${teacherToken}`)
        .set('Content-Type', 'application/pdf')
        .send(pdfBody());
      expect(expiredRes.status).toBe(401);
      expect(expiredRes.body.error).toMatch(/invalid or expired/i);
    });

    it('rejects a capability bound to another school', async () => {
      const claims = capabilityClaims();
      const crossTenantCapability = CloudinaryService.signMaterialUploadCapability({
        ...claims,
        schoolId: '00000000-0000-4000-8000-000000000001',
      });
      const crossTenantUrl = new URL(uploadUrl);
      crossTenantUrl.searchParams.set('capability', crossTenantCapability);
      const res = await request(app)
        .put(`${crossTenantUrl.pathname}${crossTenantUrl.search}`)
        .set('Authorization', `Bearer ${teacherToken}`)
        .set('Content-Type', 'application/pdf')
        .send(pdfBody());

      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/authenticated user and school/i);
    });

    it('rejects content-type, file-signature, and size mismatches', async () => {
      const wrongContentType = await request(app)
        .put(uploadPath())
        .set('Authorization', `Bearer ${teacherToken}`)
        .set('Content-Type', 'image/png')
        .send(pdfBody());
      expect(wrongContentType.status).toBe(400);

      const wrongSignature = await request(app)
        .put(uploadPath())
        .set('Authorization', `Bearer ${teacherToken}`)
        .set('Content-Type', 'application/pdf')
        .send(Buffer.alloc(1048576));
      expect(wrongSignature.status).toBe(400);

      const oversizedBody = Buffer.alloc(1048577);
      Buffer.from('%PDF-1.4').copy(oversizedBody);
      const oversized = await request(app)
        .put(uploadPath())
        .set('Authorization', `Bearer ${teacherToken}`)
        .set('Content-Type', 'application/pdf')
        .send(oversizedBody);
      expect(oversized.status).toBe(413);
    });

    it('allows the authorized teacher to upload the bound file once', async () => {
      const res = await request(app)
        .put(uploadPath())
        .set('Authorization', `Bearer ${teacherToken}`)
        .set('Content-Type', 'application/pdf')
        .send(pdfBody());

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const stored = await pool.query(
        'SELECT s3_file_key, file_size_bytes FROM academic_materials WHERE id = $1 AND school_id = $2',
        [materialId, capabilityClaims().schoolId]
      );
      expect(stored.rows[0].s3_file_key).toContain('cloudinary.test');
      expect(Number(stored.rows[0].file_size_bytes)).toBe(1048576);

      const replay = await request(app)
        .put(uploadPath())
        .set('Authorization', `Bearer ${teacherToken}`)
        .set('Content-Type', 'application/pdf')
        .send(pdfBody());
      expect(replay.status).toBe(403);
    });
  });

  describe('POST /api/v1/materials/:id/verify-upload', () => {
    it('should verify uploaded material and mark it as active', async () => {
      const res = await request(app)
        .post(`/api/v1/materials/${materialId}/verify-upload`)
        .set('Authorization', `Bearer ${teacherToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.is_verified).toBe(true);
    });
  });

  describe('GET /api/v1/materials/class/:classId/:subjectId', () => {
    it('should allow student in that class to list verified materials', async () => {
      const res = await request(app)
        .get(`/api/v1/materials/class/${classId}/${mathSubjectId}`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThan(0);
    });

    it('should reject invalid UUID classId/subjectId cleanly with 400', async () => {
      const res = await request(app)
        .get('/api/v1/materials/class/not-a-uuid/also-not-uuid')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  describe('GET /api/v1/materials/:id/download-url', () => {
    it('should generate pre-signed download URL for enrolled student', async () => {
      const res = await request(app)
        .get(`/api/v1/materials/${materialId}/download-url`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('downloadUrl');
      expect(res.body.data).toHaveProperty('fileName');
      expect(res.body.data).toHaveProperty('contentType');
    });

    it('should reject invalid material UUID with 400', async () => {
      const res = await request(app)
        .get('/api/v1/materials/invalid-uuid/download-url')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  describe('Simulation Mock S3 Endpoints', () => {
    it('should handle simulated direct PUT upload gracefully', async () => {
      const res = await request(app)
        .put('/api/v1/materials/mock-s3-upload?key=test_key')
        .send(Buffer.from('PDF byte stream content'));

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('should handle simulated GET download gracefully', async () => {
      const res = await request(app)
        .get('/api/v1/materials/mock-s3-download?key=test_key');

      expect(res.status).toBe(200);
      expect(res.header['content-type']).toContain('application/pdf');
    });
  });

  describe('Admin Study Material Upload & Live Student/Teacher Connection', () => {
    let adminUploadedMaterialId: string;

    it('POST /api/v1/admin/materials - should allow Admin to upload study material', async () => {
      const res = await request(app)
        .post('/api/v1/admin/materials')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          class_id: classId,
          subject_id: mathSubjectId,
          title: 'Admin Master Study Guide: Coordinate Geometry',
          description: 'Official school revision notes and practice problems',
          material_type: 'Study Material',
          file_name: 'coord_geometry_guide.pdf',
          file_size_bytes: 2048500,
          content_type: 'application/pdf',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('id');
      expect(res.body.data.is_verified).toBe(true);
      expect(res.body.data.title).toBe('Admin Master Study Guide: Coordinate Geometry');
      adminUploadedMaterialId = res.body.data.id;
    });

    it('GET /api/v1/materials/class/:classId/:subjectId - STUDENT can immediately see and access Admin uploaded material', async () => {
      expect(adminUploadedMaterialId).toBeDefined();
      const res = await request(app)
        .get(`/api/v1/materials/class/${classId}/${mathSubjectId}`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      const found = res.body.data.find((m: any) => m.id === adminUploadedMaterialId);
      expect(found).toBeDefined();
      expect(found.title).toBe('Admin Master Study Guide: Coordinate Geometry');
    });

    it('GET /api/v1/materials/class/:classId/:subjectId - TEACHER can immediately see Admin uploaded material', async () => {
      expect(adminUploadedMaterialId).toBeDefined();
      const res = await request(app)
        .get(`/api/v1/materials/class/${classId}/${mathSubjectId}`)
        .set('Authorization', `Bearer ${teacherToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const found = res.body.data.find((m: any) => m.id === adminUploadedMaterialId);
      expect(found).toBeDefined();
      expect(found.title).toBe('Admin Master Study Guide: Coordinate Geometry');
    });

    it('PATCH /api/v1/admin/materials/:id - allows Admin to update study material details', async () => {
      expect(adminUploadedMaterialId).toBeDefined();
      const res = await request(app)
        .patch(`/api/v1/admin/materials/${adminUploadedMaterialId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          title: 'Admin Master Study Guide: Coordinate Geometry (Revised)',
          material_type: 'Practice Sheet',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.title).toBe('Admin Master Study Guide: Coordinate Geometry (Revised)');
    });

    it('rejects empty material PATCH requests', async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/materials/${adminUploadedMaterialId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/at least one valid material field/i);
    });

    it('does not return another school material when generating a download URL', async () => {
      const otherSchoolUser: TokenPayload = {
        userId: '00000000-0000-4000-8000-000000000001',
        schoolId: '00000000-0000-4000-8000-000000000002',
        identifier: 'other-school-user',
        email: null,
        roles: ['ADMIN'],
        profileId: null,
        wingId: null,
        classId: null,
        sectionId: null,
      };

      await expect(
        MaterialsService.getDownloadUrl(otherSchoolUser, adminUploadedMaterialId)
      ).rejects.toMatchObject({ statusCode: 404 });
      await expect(
        MaterialsService.updateAdminMaterial(otherSchoolUser, adminUploadedMaterialId, {
          title: 'Cross-school update attempt',
        })
      ).rejects.toMatchObject({ statusCode: 404 });
    });

    it('DELETE /api/v1/admin/materials/:id - allows Admin to delete study material', async () => {
      expect(adminUploadedMaterialId).toBeDefined();
      const res = await request(app)
        .delete(`/api/v1/admin/materials/${adminUploadedMaterialId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });
  describe('File storage not configured', () => {
    it('refuses an upload with a clear message instead of pretending to store the file', async () => {
      jest.restoreAllMocks(); // real Cloudinary service, no credentials in tests
      jest.spyOn(CloudinaryService, 'generatePresignedUploadUrl').mockRejectedValue(
        new Error('Cloudinary storage credentials are not configured on this server.')
      );
      const res = await request(app)
        .post('/api/v1/materials/presigned-upload-url')
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({ classId, subjectId: mathSubjectId, title: 'No storage', fileName: 'a.pdf', fileSizeBytes: 1000, contentType: 'application/pdf' });
      expect(res.status).toBeGreaterThanOrEqual(500);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toContain('Cloudinary storage credentials are not configured');
    });
  });
});
