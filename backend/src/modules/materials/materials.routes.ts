import express, { RequestHandler, Router } from 'express';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { env } from '../../config/env.config';
import { MaterialsController } from './materials.controller';

const router = Router();

const uploadParser = express.raw({
  limit: '10mb',
  type: ['image/*', 'application/pdf', 'application/octet-stream'],
});

const configuredUploadLimit = Number.parseInt(env.MAX_UPLOAD_SIZE_BYTES, 10);
const storageUploadParser = express.raw({
  limit: Number.isSafeInteger(configuredUploadLimit) && configuredUploadLimit > 0
    ? Math.min(configuredUploadLimit, 10 * 1024 * 1024)
    : 10 * 1024 * 1024,
  type: () => true,
});
const parseStorageUpload: RequestHandler = (req, res, next) => {
  storageUploadParser(req, res, (error?: any) => {
    if (error?.type === 'entity.too.large') {
      res.status(413).json({ success: false, error: 'File size exceeds the maximum allowed upload size.' });
      return;
    }
    next(error);
  });
};

// Upload capabilities are bound to authenticated teachers and are valid only for PUT or POST.
router.put(
  '/storage-upload',
  authenticateToken,
  requireRole(['TEACHER']),
  parseStorageUpload,
  MaterialsController.storageUploadHandler
);
router.post(
  '/storage-upload',
  authenticateToken,
  requireRole(['TEACHER']),
  parseStorageUpload,
  MaterialsController.storageUploadHandler
);

// Simulated test storage endpoints (never mounted in production)
if (env.NODE_ENV !== 'production') {
  router.put('/mock-s3-upload', uploadParser, (_req, res) => {
    res.status(200).json({ success: true, message: 'Mock storage upload received' });
  });
  router.get('/mock-s3-download', (_req, res) => {
    res.setHeader('Content-Type', 'application/pdf');
    res.status(200).send(Buffer.from('%PDF-1.4 Mock PDF Content'));
  });
}

// Authenticated API Endpoints
router.use(authenticateToken);

// Direct binary upload for Teachers and Admins (up to 10MB)
router.post('/upload', requireRole(['TEACHER', 'ADMIN', 'SUPER_ADMIN']), uploadParser, MaterialsController.uploadMaterialFile);

// Teacher / Admin requests pre-signed upload URL for academic material
router.post('/presigned-upload-url', requireRole(['TEACHER', 'ADMIN', 'SUPER_ADMIN']), MaterialsController.initiatePresignedUpload);

// Teacher / Admin verifies completed upload
router.post('/:id/verify-upload', requireRole(['TEACHER', 'ADMIN', 'SUPER_ADMIN']), MaterialsController.verifyUpload);

// List materials for class & subject (scoped for Students, Teachers, Coordinators)
router.get('/class/:classId/:subjectId', MaterialsController.getMaterials);

// Download URL for authorized users
router.get('/:id/download-url', MaterialsController.getDownloadUrl);

// Admin Study Materials Management (Upload, view, edit, delete across school)
router.get('/admin/list', requireRole(['ADMIN', 'SUPER_ADMIN']), MaterialsController.getAdminMaterials);
router.post('/admin', requireRole(['ADMIN', 'SUPER_ADMIN']), MaterialsController.createAdminMaterial);
router.patch('/admin/:id', requireRole(['ADMIN', 'SUPER_ADMIN']), MaterialsController.updateAdminMaterial);
router.delete('/admin/:id', requireRole(['ADMIN', 'SUPER_ADMIN']), MaterialsController.deleteAdminMaterial);

export default router;
