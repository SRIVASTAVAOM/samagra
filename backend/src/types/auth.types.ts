import { Request } from 'express';
import type { ModuleKey } from '../config/modules.registry';

export type UserRole = 'SUPER_ADMIN' | 'ADMIN' | 'TEACHER' | 'STUDENT' | 'MANAGEMENT';

export interface TokenPayload {
  userId: string;
  schoolId: string;
  identifier: string;
  email: string | null;
  roles: UserRole[];
  profileId: string | null;
  wingId: string | null;
  classId: string | null;
  sectionId: string | null;
  tokenVersion?: number;
}

export interface AuthenticatedRequest extends Request {
  user?: TokenPayload;
  schoolEnabledModules?: Record<ModuleKey, boolean>;
}

declare global {
  namespace Express {
    interface Request {
      schoolEnabledModules?: Record<ModuleKey, boolean>;
    }
  }
}
