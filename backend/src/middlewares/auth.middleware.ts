import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.config';
import { pool } from '../config/db.config';
import { normalizeEnabledModules } from '../config/modules.registry';
import { AuthenticatedRequest, TokenPayload, UserRole } from '../types/auth.types';

const CUSTOM_DOMAIN_SCHOOL_CODES: Record<string, string> = {
  'dlsc.dlintschool.info': 'DLSC',
};

function extractHostname(rawUrl?: string): string | null {
  if (!rawUrl || rawUrl === 'null') return null;
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Resolves a pinned school code when the request originates from a dedicated school custom domain. */
export function resolveRequestSchoolCode(req: Request): string | null {
  const originHost = extractHostname(typeof req.headers.origin === 'string' ? req.headers.origin : undefined);
  const refererHost = extractHostname(typeof req.headers.referer === 'string' ? req.headers.referer : undefined);
  const host = originHost || refererHost;
  if (!host) return null;
  return CUSTOM_DOMAIN_SCHOOL_CODES[host] || null;
}

interface CachedUserStatus {
  isActive: boolean;
  schoolId: string;
  roles: UserRole[];
  cachedAt: number;
}

const userStatusCache = new Map<string, CachedUserStatus>();
const CACHE_TTL_MS = 30 * 1000; // 30 seconds in-memory TTL

export function invalidateUserStatusCache(userId?: string): void {
  if (userId) {
    userStatusCache.delete(userId);
  } else {
    userStatusCache.clear();
  }
}

export async function authenticateToken(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      success: false,
      error: 'Unauthorized: Missing or malformed authentication token',
    });
    return;
  }

  const token = authHeader.split(' ')[1];

  let decoded: TokenPayload;
  try {
    decoded = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as TokenPayload;
  } catch (error) {
    res.status(401).json({
      success: false,
      error: 'Unauthorized: Invalid or expired authentication token',
    });
    return;
  }

  const now = Date.now();
  let cached = userStatusCache.get(decoded.userId);

  if (!cached || now - cached.cachedAt > CACHE_TTL_MS) {
    try {
      const result = await pool.query(
        `SELECT u.id, u.is_active, u.school_id, 
                COALESCE(array_agg(r.name) FILTER (WHERE r.name IS NOT NULL), '{}') AS roles
         FROM users u
         LEFT JOIN user_roles ur ON u.id = ur.user_id
         LEFT JOIN roles r ON ur.role_id = r.id
         WHERE u.id = $1
         GROUP BY u.id, u.is_active, u.school_id;`,
        [decoded.userId]
      );

      if (result.rows.length === 0) {
        userStatusCache.delete(decoded.userId);
        res.status(401).json({
          success: false,
          error: 'Unauthorized: Account no longer exists or has been deleted',
        });
        return;
      }

      const row = result.rows[0];
      cached = {
        isActive: Boolean(row.is_active),
        schoolId: row.school_id || '',
        roles: (row.roles || []).filter((r: string | null) => r !== null) as UserRole[],
        cachedAt: now,
      };
      userStatusCache.set(decoded.userId, cached);
    } catch (dbErr) {
      console.warn('[authenticateToken] DB live check failed:', dbErr);
      res.status(503).json({
        success: false,
        error: 'Service unavailable: Account access could not be verified.',
      });
      return;
    }
  }

  // 1. Enforce active user status and authoritative DB role assignment (never fall back to JWT roles)
  if (!cached.isActive) {
    res.status(401).json({
      success: false,
      error: 'Unauthorized: User account is inactive or disabled. Please contact your administrator.',
    });
    return;
  }

  if (!cached.roles || cached.roles.length === 0) {
    res.status(403).json({
      success: false,
      error: 'Forbidden: User account has no active assigned roles.',
    });
    return;
  }

  const enforcedSchoolCode = resolveRequestSchoolCode(req);

  // 2. Enforce school/tenant validity and current school status (unless SUPER_ADMIN)
  if (cached.roles.includes('SUPER_ADMIN')) {
    if (enforcedSchoolCode) {
      res.status(403).json({
        success: false,
        error: 'Forbidden: Platform Super-Administrators cannot access this school domain.',
      });
      return;
    }
  } else {
    if (!cached.schoolId) {
      res.status(403).json({
        success: false,
        error: 'Forbidden: User is not assigned to an active school.',
      });
      return;
    }

    if (cached.schoolId && decoded.schoolId && cached.schoolId !== decoded.schoolId) {
      res.status(403).json({
        success: false,
        error: 'Forbidden: User school assignment has changed or does not match token',
      });
      return;
    }

    try {
      const schoolResult = await pool.query(
        'SELECT code, status, enabled_modules FROM schools WHERE id = $1',
        [cached.schoolId]
      );
      if (schoolResult.rows.length === 0 || schoolResult.rows[0].status !== 'ACTIVE') {
        res.status(403).json({
          success: false,
          error: 'Forbidden: School is suspended or inactive.',
        });
        return;
      }
      if (
        enforcedSchoolCode &&
        String(schoolResult.rows[0].code || '').toUpperCase() !== enforcedSchoolCode.toUpperCase()
      ) {
        res.status(403).json({
          success: false,
          error: 'Forbidden: Access denied for this school domain.',
        });
        return;
      }
      req.schoolEnabledModules = normalizeEnabledModules(schoolResult.rows[0].enabled_modules);
    } catch (dbErr) {
      console.error('[authenticateToken] School status check failed:', dbErr);
      res.status(503).json({
        success: false,
        error: 'Service unavailable: School access could not be verified.',
      });
      return;
    }
  }

  // 3. Attach fresh verified context
  req.user = {
    ...decoded,
    schoolId: cached.schoolId || decoded.schoolId,
    roles: cached.roles,
  };

  next();
}
