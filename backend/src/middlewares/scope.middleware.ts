import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../types/auth.types';
import { pool } from '../config/db.config';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readRequestParam(req: AuthenticatedRequest, key: string): string | undefined {
  const value = req.params?.[key] ?? req.body?.[key] ?? req.query?.[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/**
 * Enforces school_id and wingId authorization for scoped wing routes.
 * ADMIN and SUPER_ADMIN are permitted across wings within their own schoolId,
 * while non-admin users must match both school_id and their assigned wingId.
 */
export function enforceWingScope(paramName = 'wingId') {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }

    const requestedWingId = readRequestParam(req, paramName);
    const requestedSchoolId = readRequestParam(req, 'schoolId');

    if (req.user.schoolId && requestedSchoolId && requestedSchoolId !== req.user.schoolId) {
      res.status(403).json({
        success: false,
        error: 'Forbidden: Access denied to resources belonging to another school',
      });
      return;
    }

    const isAdmin = req.user.roles.includes('ADMIN');
    const isSuperAdmin = req.user.roles.includes('SUPER_ADMIN');

    if (!isSuperAdmin && !req.user.schoolId) {
      res.status(403).json({ success: false, error: 'Forbidden: School scope missing' });
      return;
    }

    if (requestedWingId && req.user.schoolId) {
      if (!UUID_RE.test(requestedWingId)) {
        res.status(403).json({ success: false, error: 'Forbidden: Invalid wing scope' });
        return;
      }
      try {
        const wingRes = await pool.query('SELECT school_id FROM wings WHERE id = $1 LIMIT 1', [requestedWingId]);
        if (wingRes.rows.length === 0 || wingRes.rows[0].school_id !== req.user.schoolId) {
          res.status(403).json({
            success: false,
            error: 'Forbidden: Wing does not belong to your school',
          });
          return;
        }
      } catch (error) {
        res.status(503).json({ success: false, error: 'Service unavailable: Wing scope check failed' });
        return;
      }
    }

    if (isAdmin || isSuperAdmin) {
      return next();
    }

    if (!req.user.wingId || (requestedWingId && requestedWingId !== req.user.wingId)) {
      res.status(403).json({
        success: false,
        error: 'Forbidden: Access denied outside your assigned wing',
      });
      return;
    }

    next();
  };
}

/**
 * Enforces that Student can only access their own student records.
 */
export function enforceStudentScope(paramName = 'studentId') {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }

    const requestedStudentId = readRequestParam(req, paramName);

    if (req.user.roles.includes('STUDENT')) {
      if (!req.user.profileId || req.user.profileId !== requestedStudentId) {
        res.status(403).json({
          success: false,
          error: 'Forbidden: Access denied. Students can only access their own records',
        });
        return;
      }
    }

    next();
  };
}

/**
 * Enforces that non-SUPER_ADMIN users cannot query or mutate data of another school.
 */
export function enforceTenantScope(paramName = 'schoolId') {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ success: false, error: 'Unauthorized: Authentication required' });
      return;
    }

    if (req.user.roles.includes('SUPER_ADMIN')) {
      return next();
    }

    const requestedSchoolId = readRequestParam(req, paramName);
    if (requestedSchoolId && requestedSchoolId !== req.user.schoolId) {
      res.status(403).json({
        success: false,
        error: 'Forbidden: Access denied to resources belonging to another school',
      });
      return;
    }

    next();
  };
}
