import { Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../../types/auth.types';
import { SuperAdminService } from './super_admin.service';
import { getDefaultEnabledModules, MODULES_REGISTRY } from '../../config/modules.registry';

const MAX_IMAGE_REFERENCE_LENGTH = 1_000_000;
const imageReferenceSchema = z.string()
  .max(MAX_IMAGE_REFERENCE_LENGTH)
  .refine((value) => {
    if (value === '') return true;
    if (!/\.\./.test(value) && /^\/[a-zA-Z0-9/._-]+$/.test(value)) {
      return true;
    }
    if (/^https?:\/\//i.test(value)) {
      try {
        const url = new URL(value);
        return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname);
      } catch {
        return false;
      }
    }
    return /^data:image\/(?:png|jpe?g|webp);base64,[a-z0-9+/]+={0,2}$/i.test(value);
  }, 'Image must be an HTTP(S) URL, a root-relative asset path, or a PNG, JPEG, or WebP data URL');

const brandingConfigSchema = z.record(z.unknown()).superRefine((branding, context) => {
  for (const key of ['logoUrl', 'campusImageUrl', 'heroImageUrl']) {
    if (branding[key] === undefined) continue;
    const result = imageReferenceSchema.safeParse(branding[key]);
    if (!result.success) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: [key],
        message: result.error.errors[0]?.message || 'Invalid image reference',
      });
    }
  }
});

const SCHOOL_CODE_REGEX = /^[a-zA-Z0-9]{4,32}$/;
const schoolCodeSchema = z
  .string()
  .trim()
  .regex(SCHOOL_CODE_REGEX, 'School code must be at least 4 alphanumeric characters.');

const onboardSchoolSchema = z.object({
  name: z.string().min(2, 'School name must be at least 2 characters'),
  code: schoolCodeSchema,
  plan: z.enum(['FREE', 'PRO', 'ENTERPRISE']).optional(),
  maxStudents: z.number().int().positive().optional(),
  adminName: z.string().min(2, 'Admin full name is required'),
  adminEmail: z.string().email('Valid admin email is required'),
  adminPhone: z.string().optional(),
  adminPassword: z.string().min(6, 'Password must be at least 6 characters').optional(),
  address: z.string().optional(),
  logoUrl: imageReferenceSchema.optional(),
  branding_config: brandingConfigSchema.optional(),
  enabledModules: z.record(z.unknown()).optional(),
});

const websiteUrlSchema = z
  .union([z.string(), z.null()])
  .transform((value) => {
    if (value === null) return null;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  })
  .refine((value) => {
    if (value === null) return true;
    try {
      const url = new URL(value);
      return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname);
    } catch {
      return false;
    }
  }, 'Website URL must be a valid http:// or https:// URL');

const updateSchoolConfigSchema = z.object({
  name: z.string().optional(),
  code: schoolCodeSchema.optional(),
  contactEmail: z.string().optional(),
  contactPhone: z.string().optional(),
  address: z.string().optional(),
  websiteUrl: websiteUrlSchema.optional(),
  website_url: websiteUrlSchema.optional(),
  branding: brandingConfigSchema.optional(),
  features: z.record(z.unknown()).optional(),
  menuConfig: z.record(z.unknown()).optional(),
  enabledModules: z.record(z.unknown()).optional(),
});

const updateStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
});

const updatePlanSchema = z.object({
  plan: z.string(),
  maxStudents: z.number().int().positive().optional(),
  subscriptionExpiresAt: z.string().optional(),
});

const platformTicketFiltersSchema = z.object({
  schoolId: z.string().uuid().optional(),
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  module: z.string().trim().min(1).max(120).optional(),
  search: z.string().trim().min(1).max(255).optional(),
}).strict();

const updatePlatformTicketSchema = z.object({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']).optional(),
  super_admin_reply: z.string().trim().max(20_000).nullable().optional(),
}).strict().refine(
  (update) => update.status !== undefined || update.super_admin_reply !== undefined,
  'Provide a status and/or super_admin_reply'
);

export class SuperAdminController {
  static async getModulesRegistry(_req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const modules = MODULES_REGISTRY.map(({ key, label, description, category, isCore }) => ({
        key,
        label,
        description,
        category,
        isCore,
      }));
      res.status(200).json({
        success: true,
        data: {
          modules,
          defaults: getDefaultEnabledModules(),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  static async getMetrics(_req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const metrics = await SuperAdminService.getPlatformMetrics();
      res.status(200).json({
        success: true,
        data: metrics,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getSchools(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { search, status, plan } = req.query;
      const schools = await SuperAdminService.getSchools({
        search: search as string | undefined,
        status: status as string | undefined,
        plan: plan as string | undefined,
      });

      res.status(200).json({
        success: true,
        data: schools,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getSchoolById(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const school = await SuperAdminService.getSchoolById(id);
      res.status(200).json({
        success: true,
        data: school,
      });
    } catch (error: any) {
      if (error.message === 'SCHOOL_NOT_FOUND') {
        res.status(404).json({ success: false, error: 'School not found' });
        return;
      }
      next(error);
    }
  }

  static async onboardSchool(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const validation = onboardSchoolSchema.safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'Validation Error',
          details: validation.error.errors.map((e) => e.message),
        });
        return;
      }

      const result = await SuperAdminService.onboardSchool(validation.data);
      res.status(201).json({
        success: true,
        message: 'School onboarded successfully with default academic structure and admin account',
        data: result,
      });
    } catch (error: any) {
      if (error.message === 'SCHOOL_CODE_EXISTS') {
        res.status(409).json({
          success: false,
          error: 'A school with this unique code already exists. Please choose a different code.',
        });
        return;
      }

      if (error.message === 'ADMIN_EMAIL_OR_IDENTIFIER_EXISTS') {
        res.status(409).json({
          success: false,
          error: 'An administrator with this email or username already exists.',
        });
        return;
      }

      if (error.statusCode === 400) {
        res.status(400).json({
          success: false,
          error: error.message,
          ...(error.details ? { details: error.details } : {}),
        });
        return;
      }

      next(error);
    }
  }

  static async updateStatus(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const validation = updateStatusSchema.safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'Validation Error',
          details: validation.error.errors.map((e) => e.message),
        });
        return;
      }

      const updated = await SuperAdminService.updateStatus(id, validation.data.status);
      res.status(200).json({
        success: true,
        message: `School status updated to ${validation.data.status}`,
        data: updated,
      });
    } catch (error: any) {
      if (error.message === 'SCHOOL_NOT_FOUND') {
        res.status(404).json({ success: false, error: 'School not found' });
        return;
      }
      next(error);
    }
  }

  static async updatePlan(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const validation = updatePlanSchema.safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'Validation Error',
          details: validation.error.errors.map((e) => e.message),
        });
        return;
      }

      const updated = await SuperAdminService.updatePlan(id, validation.data);
      res.status(200).json({
        success: true,
        message: 'School subscription updated successfully',
        data: updated,
      });
    } catch (error: any) {
      if (error.message === 'SCHOOL_NOT_FOUND') {
        res.status(404).json({ success: false, error: 'School not found' });
        return;
      }
      next(error);
    }
  }

  static async restoreCredentials(_req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await SuperAdminService.restoreDefaultCredentials();
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async getPlatformTickets(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    const validation = platformTicketFiltersSchema.safeParse(req.query);
    if (!validation.success) {
      res.status(400).json({
        success: false,
        error: 'Validation Error',
        details: validation.error.errors.map((issue) => issue.message),
      });
      return;
    }

    try {
      const result = await SuperAdminService.getPlatformTickets(validation.data);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async updatePlatformTicket(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    const idValidation = z.string().uuid().safeParse(req.params.id);
    if (!idValidation.success) {
      res.status(400).json({ success: false, error: 'Invalid ticket ID.' });
      return;
    }

    const validation = updatePlatformTicketSchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({
        success: false,
        error: 'Validation Error',
        details: validation.error.errors.map((issue) => issue.message),
      });
      return;
    }

    try {
      const ticket = await SuperAdminService.updatePlatformTicket(
        idValidation.data,
        req.user!.userId,
        validation.data
      );
      if (!ticket) {
        res.status(404).json({ success: false, error: 'Platform support ticket not found.' });
        return;
      }
      res.status(200).json({ success: true, data: ticket });
    } catch (error) {
      if (error instanceof Error && error.message === 'PLATFORM_TICKET_TERMINAL') {
        res.status(409).json({
          success: false,
          error: 'Ticket is resolved or closed and cannot be changed.',
        });
        return;
      }
      next(error);
    }
  }

  static async updateSchoolConfig(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const validation = updateSchoolConfigSchema.safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'Validation Error',
          details: validation.error.errors.map((issue) => issue.message),
        });
        return;
      }

      const updated = await SuperAdminService.updateSchoolConfig(id, validation.data);
      res.status(200).json({
        success: true,
        message: 'School configuration updated successfully',
        data: updated,
      });
    } catch (error: any) {
      if (error.message === 'SCHOOL_NOT_FOUND') {
        res.status(404).json({ success: false, error: 'School not found' });
        return;
      }
      if (error.message === 'SCHOOL_CODE_EXISTS') {
        res.status(409).json({
          success: false,
          error: 'A school with this unique code already exists. Please choose a different code.',
        });
        return;
      }
      if (error.statusCode === 400) {
        res.status(400).json({
          success: false,
          error: error.message,
          ...(error.details ? { details: error.details } : {}),
        });
        return;
      }
      next(error);
    }
  }
}

