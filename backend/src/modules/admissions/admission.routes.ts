import { Router, Response, NextFunction, Request } from 'express';
import multer from 'multer';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { AuthenticatedRequest } from '../../types/auth.types';
import { getSafeDownloadHeaders, validateUploadedFile } from '../../utils/fileValidation';
import { ADMISSION_FIELDS } from './admission.fields';
import { AdmissionService, ALLOWED_DOC_TYPES, MAX_DOC_BYTES, MAX_DOCS, UploadedDoc } from './admission.service';

const router = Router();
router.use(authenticateToken, requireRole(['ADMIN']));

const docUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_DOC_BYTES, files: MAX_DOCS } });
const excelUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

/** Sends 4xx errors raised by the service as JSON; anything else goes to the error handler. */
function fail(res: Response, next: NextFunction, error: unknown) {
  const e = error as { statusCode?: number; message?: string; fields?: Record<string, string>; rows?: unknown[] };
  if (e?.statusCode && e.statusCode < 500) {
    res.status(e.statusCode).json({ success: false, error: e.message, fields: e.fields, rows: e.rows });
    return;
  }
  next(error);
}

/** Field list for the form (labels, groups, options, required flags). */
router.get('/fields', (_req, res) => {
  res.status(200).json({ success: true, data: ADMISSION_FIELDS });
});

router.get('/classes', async (req: AuthenticatedRequest, res, next) => {
  try { res.status(200).json({ success: true, data: await AdmissionService.classes(req.user!) }); } catch (e) { fail(res, next, e); }
});

router.get('/next-number', async (req: AuthenticatedRequest, res, next) => {
  try { res.status(200).json({ success: true, data: { admission_number: await AdmissionService.nextNumber(req.user!) } }); } catch (e) { fail(res, next, e); }
});

router.get('/check-number', async (req: AuthenticatedRequest, res, next) => {
  try {
    const no = typeof req.query.no === 'string' ? req.query.no.trim() : '';
    if (!no) { res.status(400).json({ success: false, error: 'Admission No is required' }); return; }
    res.status(200).json({ success: true, data: { available: !(await AdmissionService.isNumberTaken(no, req.user!.schoolId)) } });
  } catch (e) { fail(res, next, e); }
});

router.get('/recent', async (req: AuthenticatedRequest, res, next) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    res.status(200).json({ success: true, data: await AdmissionService.recent(req.user!, search) });
  } catch (e) { fail(res, next, e); }
});

/** Excel template download. */
router.get('/import-template', async (req: AuthenticatedRequest, res, next) => {
  try {
    const buf = await AdmissionService.template(req.user!);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="student-admission-template.xlsx"');
    res.send(buf);
  } catch (e) { fail(res, next, e); }
});

/** Excel import: multipart field "file". */
router.post('/import', (req: Request, res: Response, next: NextFunction) => {
  excelUpload.single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      res.status(400).json({ success: false, error: err.code === 'LIMIT_FILE_SIZE' ? 'Excel file must be 10 MB or smaller' : 'Upload failed' });
      return;
    }
    if (err) { next(err); return; }
    next();
  });
}, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const file = (req as Request & { file?: Express.Multer.File }).file;
    if (!file) { res.status(400).json({ success: false, error: 'Choose the Excel file to import' }); return; }
    if (!/\.xlsx$/i.test(file.originalname)) { res.status(400).json({ success: false, error: 'Please upload the .xlsx template file' }); return; }
    res.status(200).json({ success: true, data: await AdmissionService.importExcel(req.user!, file.buffer, req.body?.session_id) });
  } catch (e) { fail(res, next, e); }
});

/**
 * New admission — multipart:
 *   data       JSON with the admission fields (+ optional enquiry_id)
 *   documents  0..10 files, doc_types one label per file
 */
router.post('/', (req: Request, res: Response, next: NextFunction) => {
  docUpload.array('documents', MAX_DOCS)(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Each document must be 5 MB or smaller'
        : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? `You can upload up to ${MAX_DOCS} documents` : 'Document upload failed';
      res.status(400).json({ success: false, error: msg });
      return;
    }
    if (err) { next(err); return; }
    next();
  });
}, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    let data: Record<string, unknown>;
    try {
      data = typeof req.body?.data === 'string' ? JSON.parse(req.body.data) : {};
    } catch {
      res.status(400).json({ success: false, error: 'Invalid form data' });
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
    res.status(201).json({ success: true, data: await AdmissionService.admit(req.user!, data, docs) });
  } catch (e) { fail(res, next, e); }
});

router.get('/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!/^[0-9a-fA-F-]{36}$/.test(req.params.id)) { res.status(400).json({ success: false, error: 'Invalid student id' }); return; }
    const data = await AdmissionService.getOne(req.user!, req.params.id);
    if (!data) { res.status(404).json({ success: false, error: 'Student not found' }); return; }
    res.status(200).json({ success: true, data });
  } catch (e) { fail(res, next, e); }
});

router.get('/:id/documents/:docId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const docId = Number(req.params.docId);
    if (!/^[0-9a-fA-F-]{36}$/.test(req.params.id) || !Number.isInteger(docId)) { res.status(400).json({ success: false, error: 'Invalid document' }); return; }
    const doc = await AdmissionService.getDocument(req.user!, req.params.id, docId);
    if (!doc) { res.status(404).json({ success: false, error: 'Document not found' }); return; }
    const requestedInline = req.query.disposition === 'inline';
    const headers = getSafeDownloadHeaders(doc.file_name, doc.mime_type, doc.content, requestedInline);
    res.setHeader('Content-Type', headers.contentType);
    res.setHeader('Content-Disposition', headers.contentDisposition);
    res.setHeader('X-Content-Type-Options', headers.xContentTypeOptions);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(doc.content);
  } catch (e) { fail(res, next, e); }
});

export default router;
