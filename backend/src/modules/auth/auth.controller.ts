import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthService } from './auth.service';
import { AuthenticatedRequest } from '../../types/auth.types';
import { resolveRequestSchoolCode } from '../../middlewares/auth.middleware';

const loginSchema = z
  .object({
    identifier: z.string().optional(),
    username: z.string().optional(),
    password: z.string().min(1, 'Password is required'),
    school_code: z.string().trim().min(1).max(64).optional(),
    schoolCode: z.string().trim().min(1).max(64).optional(),
    school_id: z.string().trim().min(1).max(64).optional(),
    schoolId: z.string().trim().min(1).max(64).optional(),
  })
  .refine((data) => Boolean(data.identifier || data.username), {
    message: 'Identifier (Email, Phone or ID) is required',
    path: ['identifier'],
  });

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(6, 'New password must be at least 6 characters'),
});

export class AuthController {
  static async schoolBranding(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const validation = z.object({ code: z.string().trim().min(1).max(64) }).safeParse(req.query);
      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'A valid school code is required.',
        });
        return;
      }

      const branding = await AuthService.getSchoolBranding(validation.data.code);
      res.status(200).json({ success: true, data: branding });
    } catch (error) {
      next(error);
    }
  }

  static async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const validation = loginSchema.safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: 'Validation Error',
          details: validation.error.errors.map((e) => e.message),
        });
        return;
      }

      const identifier = (validation.data.identifier || validation.data.username)!;
      const { password } = validation.data;
      const enforcedSchoolCode = resolveRequestSchoolCode(req);
      const requestedSchoolCode = validation.data.school_code || validation.data.schoolCode;
      const schoolId = validation.data.school_id || validation.data.schoolId;

      if (
        enforcedSchoolCode &&
        requestedSchoolCode &&
        requestedSchoolCode.toUpperCase() !== enforcedSchoolCode.toUpperCase()
      ) {
        res.status(401).json({
          success: false,
          error: 'Invalid credentials. Please verify your identifier and password.',
        });
        return;
      }

      const result = await AuthService.login(identifier, password, {
        schoolCode: enforcedSchoolCode || requestedSchoolCode,
        schoolId,
      });

      res.status(200).json({
        success: true,
        message: 'Login successful',
        data: result,
      });
    } catch (error: any) {
      if (error.message === 'INVALID_CREDENTIALS') {
        res.status(401).json({
          success: false,
          error: 'Invalid credentials. Please verify your identifier and password.',
        });
        return;
      }

      if (error.message === 'ACCOUNT_INACTIVE') {
        res.status(403).json({
          success: false,
          error: 'Your account is currently inactive. Please contact administration.',
        });
        return;
      }

      if (error.message === 'SCHOOL_SUSPENDED') {
        res.status(403).json({
          success: false,
          error: 'Your school access is currently suspended. Please contact platform administration.',
        });
        return;
      }

      if (error?.statusCode === 400 || error?.code === 'AMBIGUOUS_IDENTIFIER') {
        res.status(400).json({
          success: false,
          code: error.code || 'AMBIGUOUS_IDENTIFIER',
          error: error.message,
        });
        return;
      }

      next(error);
    }
  }

  static async me(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        res.status(401).json({ success: false, error: 'Unauthorized' });
        return;
      }

      const profile = await AuthService.getCurrentUser(req.user.userId);
      res.status(200).json({
        success: true,
        data: profile,
      });
    } catch (error) {
      next(error);
    }
  }

  static async forgotRequirements(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const identifier = String(req.query.identifier || req.body?.identifier || '').trim();
      if (!identifier) {
        res.status(400).json({ success: false, error: 'Identifier is required' });
        return;
      }
      // Always return the same generic response regardless of whether the account exists
      // to prevent user enumeration and phone-digit leakage.
      // TODO(security): Wire verified out-of-band OTP (SMS/email) delivery before re-enabling self-service reset.
      const data = await AuthService.getForgotRequirements(identifier);
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  }

  static async verifyForgotChallenge(_req: Request, res: Response): Promise<void> {
    // TODO(security): Wire verified out-of-band OTP (SMS/email) challenge verification before re-enabling.
    res.status(403).json({
      success: false,
      code: 'PASSWORD_RESET_DISABLED',
      error:
        'Self-service password reset is currently disabled. Please contact your school administrator or support desk to reset your password.',
    });
  }

  static async resetPasswordWithToken(_req: Request, res: Response): Promise<void> {
    // TODO(security): Re-enable only with an OTP-verified password reset flow.
    res.status(403).json({
      success: false,
      code: 'PASSWORD_RESET_DISABLED',
      error:
        'Self-service password reset is currently disabled. Please contact your school administrator or support desk to reset your password.',
    });
  }

  static async changePassword(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) {
        res.status(401).json({ success: false, error: 'Unauthorized' });
        return;
      }

      const validation = changePasswordSchema.safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({
          success: false,
          error: validation.error.errors[0]?.message || 'Invalid password change request',
        });
        return;
      }

      const { currentPassword, newPassword } = validation.data;
      const result = await AuthService.changePassword(req.user.userId, currentPassword, newPassword);
      res.status(200).json({
        success: true,
        message: result.message,
      });
    } catch (error: any) {
      if (error.message === 'INVALID_CURRENT_PASSWORD') {
        res.status(400).json({ success: false, error: 'Current password does not match' });
        return;
      }
      if (error.message === 'PASSWORD_TOO_SHORT') {
        res.status(400).json({ success: false, error: 'Password must be at least 6 characters long' });
        return;
      }
      next(error);
    }
  }
}

