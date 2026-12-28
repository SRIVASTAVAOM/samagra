import { Request, Response } from 'express';
import { z } from 'zod';
import { HomeworkService } from './homework.service';
import { CloudinaryService } from '../../services/cloudinary.service';
import { validateUploadedFile } from '../../utils/fileValidation';
import { sendErrorResponse } from '../../utils/errorResponse';

const createHomeworkSchema = z.object({
  classId: z.string().uuid().optional(),
  class_id: z.string().uuid().optional(),
  sectionId: z.string().uuid().optional(),
  section_id: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  subject_id: z.string().uuid().optional(),
  title: z.string().min(1, 'Title is required'),
  description: z.string().min(1, 'Description/instructions are required'),
  assignedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  assigned_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid dueDate (YYYY-MM-DD) is required').optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid dueDate (YYYY-MM-DD) is required').optional(),
  s3AttachmentKey: z.string().nullable().optional(),
  s3_attachment_key: z.string().nullable().optional(),
  attachmentName: z.string().nullable().optional(),
  attachment_name: z.string().nullable().optional(),
}).transform((data) => ({
  classId: (data.classId || data.class_id)!,
  sectionId: (data.sectionId || data.section_id)!,
  subjectId: (data.subjectId || data.subject_id)!,
  title: data.title,
  description: data.description,
  assignedDate: data.assignedDate || data.assigned_date,
  dueDate: (data.dueDate || data.due_date)!,
  s3AttachmentKey: data.s3AttachmentKey !== undefined ? (data.s3AttachmentKey || undefined) : (data.s3_attachment_key || undefined),
  attachmentName: data.attachmentName !== undefined ? (data.attachmentName || undefined) : (data.attachment_name || undefined),
})).refine((d) => !!d.classId && !!d.sectionId && !!d.subjectId && !!d.dueDate, {
  message: 'classId, sectionId, subjectId, and dueDate are required',
});

const completionSchema = z.object({
  status: z.enum(['PENDING', 'COMPLETED']),
  submissionText: z.string().nullable().optional(),
  submission_text: z.string().nullable().optional(),
  submissionAttachmentKey: z.string().nullable().optional(),
  submission_attachment_key: z.string().nullable().optional(),
  submissionAttachmentName: z.string().nullable().optional(),
  submission_attachment_name: z.string().nullable().optional(),
}).transform((data) => ({
  status: data.status,
  submissionText: data.submissionText !== undefined ? data.submissionText : data.submission_text,
  submissionAttachmentKey:
    data.submissionAttachmentKey !== undefined
      ? data.submissionAttachmentKey
      : data.submission_attachment_key,
  submissionAttachmentName:
    data.submissionAttachmentName !== undefined
      ? data.submissionAttachmentName
      : data.submission_attachment_name,
}));

const submitHomeworkSchema = z.object({
  submissionText: z.string().nullable().optional(),
  submission_text: z.string().nullable().optional(),
  submissionAttachmentKey: z.string().nullable().optional(),
  submission_attachment_key: z.string().nullable().optional(),
  submissionAttachmentName: z.string().nullable().optional(),
  submission_attachment_name: z.string().nullable().optional(),
}).transform((data) => {
  const rawText = data.submissionText !== undefined ? data.submissionText : data.submission_text;
  const trimmedText = typeof rawText === 'string' ? rawText.trim() : null;
  const key =
    data.submissionAttachmentKey !== undefined
      ? data.submissionAttachmentKey
      : data.submission_attachment_key;
  const name =
    data.submissionAttachmentName !== undefined
      ? data.submissionAttachmentName
      : data.submission_attachment_name;
  return {
    submissionText: trimmedText && trimmedText.length > 0 ? trimmedText : null,
    submissionAttachmentKey: key && key.trim().length > 0 ? key.trim() : null,
    submissionAttachmentName: name && name.trim().length > 0 ? name.trim() : null,
  };
}).refine(
  (d) => !!d.submissionText || !!d.submissionAttachmentKey,
  { message: 'Please add a submission note or attach a file/photo before submitting.' }
);

const updateHomeworkSchema = z.object({
  title: z.string().min(1, 'Title cannot be empty').optional(),
  description: z.string().min(1, 'Description cannot be empty').optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid dueDate (YYYY-MM-DD) is required').optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid dueDate (YYYY-MM-DD) is required').optional(),
  s3AttachmentKey: z.string().nullable().optional(),
  s3_attachment_key: z.string().nullable().optional(),
  attachmentName: z.string().nullable().optional(),
  attachment_name: z.string().nullable().optional(),
}).transform((data) => ({
  title: data.title,
  description: data.description,
  dueDate: data.dueDate || data.due_date,
  s3AttachmentKey: data.s3AttachmentKey !== undefined ? data.s3AttachmentKey : data.s3_attachment_key,
  attachmentName: data.attachmentName !== undefined ? data.attachmentName : data.attachment_name,
}));

const attachmentDownloadQuerySchema = z.object({
  kind: z.enum(['assignment', 'submission']).optional(),
  studentId: z.string().uuid('Invalid studentId format').optional(),
});

function handleHomeworkError(res: Response, error: any, fallbackMessage: string, context: string): void {
  if (error?.message === 'PROFILE_NOT_FOUND') {
    res.status(404).json({
      success: false,
      code: 'PROFILE_NOT_FOUND',
      error: 'Profile not found for authenticated user.',
    });
    return;
  }
  sendErrorResponse(res, error, fallbackMessage, { context });
}

export class HomeworkController {
  static async updateHomework(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const parsed = updateHomeworkSchema.parse(req.body);
      const homework = await HomeworkService.updateHomework((req as any).user, id, parsed);
      res.status(200).json({ success: true, data: homework });
    } catch (error: any) {
      handleHomeworkError(res, error, 'Failed to update homework assignment', 'HomeworkController.updateHomework');
    }
  }
  static async createHomework(req: Request, res: Response): Promise<void> {
    try {
      const parsed = createHomeworkSchema.parse(req.body);
      const idempotencyKey = (req.headers['idempotency-key'] ||
        req.headers['x-idempotency-key'] ||
        req.body.idempotencyKey ||
        req.body.idempotency_key) as string | undefined;

      const homework = await HomeworkService.createHomework((req as any).user, {
        ...parsed,
        idempotencyKey,
      });
      res.status(201).json({ success: true, data: homework });
    } catch (error: any) {
      handleHomeworkError(res, error, 'Failed to create homework assignment', 'HomeworkController.createHomework');
    }
  }

  static async getStudentMyClassHomework(req: Request, res: Response): Promise<void> {
    try {
      const list = await HomeworkService.getStudentMyClassHomework((req as any).user);
      res.status(200).json({ success: true, data: list });
    } catch (error: any) {
      handleHomeworkError(res, error, 'Failed to fetch student homework', 'HomeworkController.getStudentMyClassHomework');
    }
  }

  static async getTeacherMyAssignedHomework(req: Request, res: Response): Promise<void> {
    try {
      const list = await HomeworkService.getTeacherMyAssignedHomework((req as any).user);
      res.status(200).json({ success: true, data: list });
    } catch (error: any) {
      handleHomeworkError(res, error, 'Failed to fetch teacher assigned homework', 'HomeworkController.getTeacherMyAssignedHomework');
    }
  }

  static async getClassSectionHomework(req: Request, res: Response): Promise<void> {
    try {
      const { classId, sectionId } = req.params;
      const list = await HomeworkService.getClassSectionHomework((req as any).user, classId, sectionId);
      res.status(200).json({ success: true, data: list });
    } catch (error: any) {
      handleHomeworkError(res, error, 'Failed to fetch class homework', 'HomeworkController.getClassSectionHomework');
    }
  }

  static async getHomeworkDetail(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const homework = await HomeworkService.getHomeworkDetail((req as any).user, id);
      res.status(200).json({ success: true, data: homework });
    } catch (error: any) {
      handleHomeworkError(res, error, 'Failed to fetch homework detail', 'HomeworkController.getHomeworkDetail');
    }
  }

  static async setCompletionStatus(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const parsed = completionSchema.parse(req.body);
      const hasSubmission =
        parsed.submissionText !== undefined ||
        parsed.submissionAttachmentKey !== undefined ||
        parsed.submissionAttachmentName !== undefined;
      const result = await HomeworkService.setCompletionStatus(
        (req as any).user,
        id,
        parsed.status,
        hasSubmission
          ? {
              submissionText: parsed.submissionText ?? null,
              submissionAttachmentKey: parsed.submissionAttachmentKey ?? null,
              submissionAttachmentName: parsed.submissionAttachmentName ?? null,
            }
          : undefined
      );
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      handleHomeworkError(res, error, 'Failed to update homework completion status', 'HomeworkController.setCompletionStatus');
    }
  }

  static async submitHomework(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const parsed = submitHomeworkSchema.parse(req.body);
      const result = await HomeworkService.setCompletionStatus(
        (req as any).user,
        id,
        'COMPLETED',
        parsed
      );
      res.status(200).json({
        success: true,
        message: 'Homework submitted successfully',
        data: result,
      });
    } catch (error: any) {
      handleHomeworkError(res, error, 'Failed to submit homework', 'HomeworkController.submitHomework');
    }
  }

  static async getAttachmentDownloadUrl(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const parsedQuery = attachmentDownloadQuerySchema.parse({
        kind: req.query.kind === 'submission' ? 'submission' : 'assignment',
        studentId: typeof req.query.studentId === 'string' ? req.query.studentId : undefined,
      });
      const result = await HomeworkService.getAttachmentDownloadUrl(
        (req as any).user,
        id,
        parsedQuery.kind || 'assignment',
        parsedQuery.studentId
      );
      res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      handleHomeworkError(res, error, 'Failed to generate attachment download URL', 'HomeworkController.getAttachmentDownloadUrl');
    }
  }

  /**
   * Upload homework attachment directly to Cloudinary with strict 5 MB limit.
   */
  static async uploadHomeworkAttachment(req: Request, res: Response): Promise<void> {
    const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB (5,242,880 bytes)
    const ALLOWED_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

    const getRawBuffer = (): Promise<Buffer> => {
      if (Buffer.isBuffer(req.body)) {
        return Promise.resolve(req.body);
      }
      return new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        let total = 0;
        let limitExceeded = false;

        req.on('data', (chunk: Buffer) => {
          if (limitExceeded) return;
          total += chunk.length;
          if (total > MAX_FILE_SIZE) {
            limitExceeded = true;
            return;
          }
          chunks.push(chunk);
        });

        req.on('end', () => {
          if (limitExceeded) {
            const err: any = new Error('File size exceeds maximum allowed limit of 5 MB');
            err.statusCode = 400;
            return reject(err);
          }
          resolve(Buffer.concat(chunks));
        });

        req.on('error', (err) => reject(err));
      });
    };

    try {
      const buffer = await getRawBuffer();

      if (!buffer || buffer.length === 0) {
        res.status(400).json({ success: false, error: 'No file data received or uploaded file is empty' });
        return;
      }

      if (buffer.length > MAX_FILE_SIZE) {
        res.status(400).json({ success: false, error: 'File size exceeds maximum allowed limit of 5 MB' });
        return;
      }

      // Determine file name and extension
      const rawName =
        (req.query.fileName as string) ||
        (req.query.filename as string) ||
        (req.headers['x-file-name'] as string) ||
        `attachment_${Date.now()}.pdf`;

      const validation = validateUploadedFile({
        buffer,
        fileName: rawName,
        allowedMimes: ALLOWED_MIMES,
        declaredMime: req.headers['content-type'],
      });
      if (!validation.valid) {
        res.status(400).json({
          success: false,
          error: `Invalid file format: ${validation.error}`,
        });
        return;
      }

      const safeBaseName = validation.safeFileName;
      const ext = validation.ext;
      const contentType = validation.verifiedMime;

      const uniqueKey = `homework_${Date.now()}_${safeBaseName}`;
      const uploadResult = await CloudinaryService.uploadBuffer(buffer, uniqueKey, contentType);

      res.status(200).json({
        success: true,
        message: 'Homework attachment uploaded successfully',
        data: {
          fileKey: uploadResult.url || uploadResult.publicId,
          attachmentUrl: uploadResult.url,
          attachmentName: safeBaseName,
          sizeBytes: buffer.length,
          format: ext.replace('.', ''),
        },
      });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to upload homework attachment', { context: 'HomeworkController.uploadHomeworkAttachment' });
    }
  }

  static async getHomeworkSubmissions(req: Request, res: Response): Promise<void> {
    try {
      const data = await HomeworkService.getHomeworkSubmissions((req as any).user!, req.params.id as string);
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      handleHomeworkError(res, error, 'Failed to fetch homework submissions', 'HomeworkController.getHomeworkSubmissions');
    }
  }
}
