import { Router, Response, NextFunction, Request } from 'express';
import multer from 'multer';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { AuthenticatedRequest } from '../../types/auth.types';
import { getSafeDownloadHeaders, validateUploadedFile } from '../../utils/fileValidation';
import {
  HrmService, createApplicantSchema, updateStatusSchema, ALLOWED_DOC_TYPES, MAX_DOC_BYTES, MAX_DOCS, UploadedDoc,
} from './hrm.service';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DOC_BYTES, files: MAX_DOCS },
});

router.use(authenticateToken, requireRole(['ADMIN']));

/** GET /hrm/applicants?from=&to=&status=&post=&search= — applicants with document list (no file content). */
router.get('/applicants', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const q = (k: string) => (typeof req.query[k] === 'string' ? (req.query[k] as string) : undefined);
    const data = await HrmService.list(req.user!, {
      from: q('from'), to: q('to'), status: q('status'), post: q('post'), search: q('search'),
    });
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /hrm/applicants — multipart form:
 *   data       JSON string with the applicant fields
 *   documents  0..8 files (PDF, Word, JPG, PNG, WEBP; 5 MB each)
 *   doc_types  one type label per file, in the same order (e.g. "Resume")
 */
router.post('/applicants', (req: Request, res: Response, next: NextFunction) => {
  upload.array('documents', MAX_DOCS)(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Each document must be 5 MB or smaller'
        : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? `You can upload up to ${MAX_DOCS} documents`
          : 'Document upload failed';
      res.status(400).json({ success: false, error: msg });
      return;
    }
    if (err) { next(err); return; }
    next();
  });
}, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    let body: unknown = {};
    try {
      body = typeof req.body?.data === 'string' ? JSON.parse(req.body.data) : {};
    } catch {
      res.status(400).json({ success: false, error: 'Invalid form data' });
      return;
    }
    const parsed = createApplicantSchema.safeParse(body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid applicant', details: parsed.error.issues });
      return;
    }

    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    const rawTypes = req.body?.doc_types;
    const types: string[] = Array.isArray(rawTypes) ? rawTypes : rawTypes ? [rawTypes] : [];
    const docs: UploadedDoc[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const validation = validateUploadedFile({
        buffer: f.buffer,
        fileName: f.originalname,
        allowedMimes: Object.keys(ALLOWED_DOC_TYPES),
        declaredMime: f.mimetype,
      });
      if (!validation.valid) {
        res.status(400).json({ success: false, error: `${f.originalname}: ${validation.error}` });
        return;
      }
      docs.push({
        docType: String(types[i] ?? 'Other').slice(0, 40) || 'Other',
        fileName: validation.safeFileName.slice(0, 200),
        mimeType: validation.verifiedMime,
        buffer: f.buffer,
      });
    }

    const data = await HrmService.create(req.user!, parsed.data, docs);
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

/** PATCH /hrm/applicants/:id/status — move an applicant through the hiring stages. */
router.patch('/applicants/:id/status', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ success: false, error: 'Invalid applicant id' }); return; }
    const parsed = updateStatusSchema.safeParse(req.body ?? {});
    if (!parsed.success) { res.status(400).json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid status' }); return; }
    const data = await HrmService.updateStatus(req.user!, id, parsed.data);
    if (!data) { res.status(404).json({ success: false, error: 'Applicant not found' }); return; }
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

/** GET /hrm/applicants/:id/documents/:docId — download one document. */
router.get('/applicants/:id/documents/:docId', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const id = Number(req.params.id);
    const docId = Number(req.params.docId);
    if (!Number.isInteger(id) || !Number.isInteger(docId)) { res.status(400).json({ success: false, error: 'Invalid document' }); return; }
    const doc = await HrmService.getDocument(req.user!, id, docId);
    if (!doc) { res.status(404).json({ success: false, error: 'Document not found' }); return; }
    const requestedInline = req.query.disposition === 'inline';
    const headers = getSafeDownloadHeaders(doc.file_name, doc.mime_type, doc.content, requestedInline);
    res.setHeader('Content-Type', headers.contentType);
    res.setHeader('Content-Disposition', headers.contentDisposition);
    res.setHeader('X-Content-Type-Options', headers.xContentTypeOptions);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(doc.content);
  } catch (error) {
    next(error);
  }
});

export default router;
