import { Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../../types/auth.types';
import { NoticeService } from './notice.service';
import { sendErrorResponse } from '../../utils/errorResponse';

const noticeUuidSchema = z.string().uuid('Invalid notice ID');

const dismissNoticeBatchSchema = z
  .object({
    noticeIds: z.array(z.string().uuid()).max(500).optional(),
  })
  .strict();

const createNoticeSchema = z
  .object({
    title: z.string().trim().min(1, 'Title is required').max(255),
    content: z.string().trim().min(1, 'Content is required').max(10000),
    target_role: z.enum(['ALL', 'STUDENT', 'TEACHER', 'STAFF', 'ADMIN']).optional(),
    target_class_id: z.string().uuid().nullable().optional(),
    target_section_id: z.string().uuid().nullable().optional(),
    target_student_id: z.string().uuid().nullable().optional(),
    priority: z.enum(['INFO', 'NORMAL', 'URGENT']).optional(),
    channel: z.enum(['IN_APP', 'PUSH', 'SMS', 'EMAIL']).optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
    idempotency_key: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

const createTeacherNoticeSchema = z
  .object({
    title: z.string().trim().min(1, 'Title is required').max(255),
    content: z.string().trim().min(1, 'Content is required').max(10000),
    target_class_id: z.string().uuid('Valid target class ID is required'),
    target_section_id: z.string().uuid().nullable().optional(),
    priority: z.enum(['INFO', 'NORMAL', 'URGENT']).optional(),
  })
  .strict();

export class NoticeController {
  static async getStudentNotices(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const notices = await NoticeService.getStudentNotices(req.user!);
      res.status(200).json({ success: true, data: notices });
    } catch (error) {
      next(error);
    }
  }

  static async getTeacherNotices(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const notices = await NoticeService.getTeacherNotices(req.user!);
      res.status(200).json({ success: true, data: notices });
    } catch (error) {
      next(error);
    }
  }

  static async dismissStudentNotice(req: AuthenticatedRequest, res: Response, _next: NextFunction): Promise<void> {
    try {
      const id = noticeUuidSchema.parse(req.params.id);
      const dismissed = await NoticeService.dismissStudentNotice(req.user!, id);
      if (!dismissed) {
        res.status(404).json({ success: false, error: 'Notice not found' });
        return;
      }
      res.status(200).json({ success: true, message: 'Notice dismissed from view' });
    } catch (error) {
      sendErrorResponse(res, error, 'Failed to dismiss notice', { context: 'NoticeController.dismissStudentNotice' });
    }
  }

  static async dismissAllStudentNotices(req: AuthenticatedRequest, res: Response, _next: NextFunction): Promise<void> {
    try {
      const { noticeIds } = dismissNoticeBatchSchema.parse(req.body ?? {});
      const count = await NoticeService.dismissAllStudentNotices(req.user!, noticeIds);
      res.status(200).json({ success: true, message: 'Notices cleared from view', data: { dismissedCount: count } });
    } catch (error) {
      sendErrorResponse(res, error, 'Failed to clear notices', { context: 'NoticeController.dismissAllStudentNotices' });
    }
  }

  static async restoreStudentNotices(req: AuthenticatedRequest, res: Response, _next: NextFunction): Promise<void> {
    try {
      const { noticeIds } = dismissNoticeBatchSchema.parse(req.body ?? {});
      const count = await NoticeService.restoreStudentNotices(req.user!, noticeIds);
      res.status(200).json({ success: true, message: 'Cleared notices restored', data: { restoredCount: count } });
    } catch (error) {
      sendErrorResponse(res, error, 'Failed to restore notices', { context: 'NoticeController.restoreStudentNotices' });
    }
  }

  static async getAdminNotices(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const notices = await NoticeService.getAdminNotices(req.user!);
      res.status(200).json({ success: true, data: notices });
    } catch (error) {
      next(error);
    }
  }

  static async createNotice(req: AuthenticatedRequest, res: Response, _next: NextFunction): Promise<void> {
    try {
      const validated = createNoticeSchema.parse(req.body ?? {});
      const idempotencyKey = (req.headers['idempotency-key'] ||
        req.headers['x-idempotency-key'] ||
        validated.idempotencyKey ||
        validated.idempotency_key) as string | undefined;

      const notice = await NoticeService.createNotice(req.user!, {
        ...validated,
        idempotencyKey,
      });
      res.status(201).json({ success: true, message: 'Notice published successfully', data: notice });
    } catch (error) {
      sendErrorResponse(res, error, 'Failed to publish notice', { context: 'NoticeController.createNotice' });
    }
  }

  static async deleteNotice(req: AuthenticatedRequest, res: Response, _next: NextFunction): Promise<void> {
    try {
      const id = noticeUuidSchema.parse(req.params.id);
      const deleted = await NoticeService.deleteNotice(req.user!, id);
      if (!deleted) {
        res.status(404).json({ success: false, error: 'Notice not found' });
        return;
      }
      res.status(200).json({ success: true, message: 'Notice deleted successfully' });
    } catch (error) {
      sendErrorResponse(res, error, 'Failed to delete notice', { context: 'NoticeController.deleteNotice' });
    }
  }

  static async createTeacherNotice(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const validated = createTeacherNoticeSchema.parse(req.body ?? {});
      const notice = await NoticeService.createTeacherNotice(req.user!, validated);
      res.status(201).json({ success: true, message: 'Class notice published successfully', data: notice });
    } catch (error: any) {
      if (error.message === 'CLASS_ID_REQUIRED') {
        res.status(400).json({ success: false, error: 'Target class is required' });
        return;
      }
      if (error.message === 'FORBIDDEN_CLASS_SCOPE') {
        res.status(403).json({ success: false, error: 'Forbidden: You can only post notices to your assigned classes' });
        return;
      }
      if (error instanceof z.ZodError) {
        sendErrorResponse(res, error, 'Invalid notice payload', { context: 'NoticeController.createTeacherNotice' });
        return;
      }
      next(error);
    }
  }
}
