import { Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../../types/auth.types';
import { SupportService } from './support.service';

const createPlatformTicketSchema = z.object({
  module_name: z.string().trim().min(1).max(120),
  page_route: z.string().trim().max(500).nullable().optional(),
  source_platform: z.string().trim().min(1).max(40).default('WEB_ADMIN'),
  subject: z.string().trim().min(1).max(255),
  description: z.string().trim().min(1).max(20_000),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
  screenshot_data: z.string().max(5_000_000).nullable().optional(),
  technical_meta: z.record(z.unknown()).default({}),
}).strict();

const platformTicketFeedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  feedback_comment: z.string().trim().max(500).nullable().optional(),
}).strict();

export class SupportController {
  static async getStudentComplaints(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const complaints = await SupportService.getStudentComplaints(req.user!);
      res.status(200).json({ success: true, data: complaints });
    } catch (error: any) {
      if (error.message === 'PROFILE_NOT_FOUND') {
        res.status(404).json({ success: false, error: 'Student profile not found' });
        return;
      }
      next(error);
    }
  }

  static async submitComplaint(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { title, category, description } = req.body;
      const complaint = await SupportService.submitComplaint(req.user!, { title, category, description });
      res.status(201).json({ success: true, message: 'Complaint submitted successfully.', data: complaint });
    } catch (error: any) {
      if (error.message === 'PROFILE_NOT_FOUND') {
        res.status(404).json({ success: false, error: 'Student profile not found' });
        return;
      }
      if (['INVALID_CATEGORY', 'TITLE_REQUIRED', 'TITLE_TOO_LONG', 'DESCRIPTION_REQUIRED'].includes(error.message)) {
        res.status(400).json({ success: false, error: error.message });
        return;
      }
      next(error);
    }
  }

  static async getStudentFeedback(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const feedback = await SupportService.getStudentFeedback(req.user!);
      res.status(200).json({ success: true, data: feedback });
    } catch (error: any) {
      if (error.message === 'PROFILE_NOT_FOUND') {
        res.status(404).json({ success: false, error: 'Student profile not found' });
        return;
      }
      next(error);
    }
  }

  static async submitFeedback(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { category, rating, feedback_text } = req.body;
      const feedback = await SupportService.submitFeedback(req.user!, { category, rating, feedback_text });
      res.status(201).json({ success: true, message: 'Feedback submitted successfully.', data: feedback });
    } catch (error: any) {
      if (error.message === 'PROFILE_NOT_FOUND') {
        res.status(404).json({ success: false, error: 'Student profile not found' });
        return;
      }
      if (['INVALID_CATEGORY', 'INVALID_RATING', 'FEEDBACK_TEXT_REQUIRED'].includes(error.message)) {
        res.status(400).json({ success: false, error: error.message });
        return;
      }
      next(error);
    }
  }

  static async createPlatformTicket(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    const validation = createPlatformTicketSchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({
        success: false,
        error: 'Validation Error',
        details: validation.error.errors.map((issue) => issue.message),
      });
      return;
    }

    try {
      const result = await SupportService.createPlatformTicket(req.user!, validation.data);
      res.status(201).json({
        success: true,
        message: 'Platform support ticket created.',
        data: result.ticket,
        duplicateWarning: result.duplicateWarning,
      });
    } catch (error: any) {
      if (error.message === 'SCHOOL_ADMIN_CONTEXT_NOT_FOUND') {
        res.status(403).json({ success: false, error: 'Authenticated school admin context is invalid.' });
        return;
      }
      next(error);
    }
  }

  static async getMySchoolPlatformTickets(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const tickets = await SupportService.getMySchoolPlatformTickets(req.user!);
      res.status(200).json({ success: true, data: tickets });
    } catch (error: any) {
      if (error.message === 'SCHOOL_ADMIN_CONTEXT_NOT_FOUND') {
        res.status(403).json({ success: false, error: 'Authenticated school admin context is invalid.' });
        return;
      }
      next(error);
    }
  }

  static async submitPlatformTicketFeedback(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    const idValidation = z.string().uuid().safeParse(req.params.id);
    if (!idValidation.success) {
      res.status(400).json({ success: false, error: 'Invalid ticket ID.' });
      return;
    }

    const validation = platformTicketFeedbackSchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({
        success: false,
        error: 'Validation Error',
        details: validation.error.errors.map((issue) => issue.message),
      });
      return;
    }

    try {
      const ticket = await SupportService.submitPlatformTicketFeedback(
        req.user!,
        idValidation.data,
        validation.data
      );
      if (!ticket) {
        res.status(404).json({
          success: false,
          error: 'Resolved support ticket not found in this school or feedback was already submitted.',
        });
        return;
      }
      res.status(200).json({
        success: true,
        message: 'Support ticket feedback submitted.',
        data: ticket,
      });
    } catch (error: any) {
      if (error.message === 'SCHOOL_ADMIN_CONTEXT_NOT_FOUND') {
        res.status(403).json({ success: false, error: 'Authenticated school admin context is invalid.' });
        return;
      }
      next(error);
    }
  }
}
