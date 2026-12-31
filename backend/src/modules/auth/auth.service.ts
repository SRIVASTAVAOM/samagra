import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.config';
import { BCRYPT_SALT_ROUNDS } from '../../config/security.constants';
import { normalizeEnabledModules } from '../../config/modules.registry';
import { AuthRepository } from './auth.repository';
import { TokenPayload, UserRole } from '../../types/auth.types';

export interface LoginResult {
  token: string;
  user: {
    id: string;
    schoolId: string | null;
    identifier: string;
    displayName: string | null;
    email: string | null;
    phone: string | null;
    firstName: string | null;
    lastName: string | null;
    roles: UserRole[];
    profileId: string | null;
    wingId: string | null;
    classId: string | null;
    sectionId: string | null;
    school?: any;
    photoUrl?: string | null;
  };
}

export class AuthService {
  static async getSchoolBranding(code: string): Promise<{
    name: string;
    code: string;
    logoUrl: string | null;
  } | null> {
    return AuthRepository.findSchoolBrandingByCode(code);
  }

  static async login(
    identifier: string,
    rawPassword: string,
    scope?: { schoolCode?: string; schoolId?: string; clientType?: 'web' | 'mobile' }
  ): Promise<LoginResult> {
    const schoolCode = scope?.schoolCode?.trim() || undefined;
    const schoolId = scope?.schoolId?.trim() || undefined;

    let targetSchool: { id: string; code: string; status: string | null } | null = null;
    if (schoolCode || schoolId) {
      targetSchool = await AuthRepository.findSchoolScope({ schoolCode, schoolId });
      if (!targetSchool) {
        throw new Error('INVALID_CREDENTIALS');
      }
    }

    const user = await AuthRepository.findByIdentifier(identifier.trim(), targetSchool?.id);

    if (!user) {
      throw new Error('INVALID_CREDENTIALS');
    }

    if (targetSchool && (user.roles.includes('SUPER_ADMIN') || !user.school_id || user.school_id !== targetSchool.id)) {
      throw new Error('INVALID_CREDENTIALS');
    }

    if (!user.is_active) {
      throw new Error('ACCOUNT_INACTIVE');
    }

    if (
      (targetSchool?.status && targetSchool.status !== 'ACTIVE') ||
      (user.school_status && user.school_status !== 'ACTIVE' && !user.roles.includes('SUPER_ADMIN'))
    ) {
      throw new Error('SCHOOL_SUSPENDED');
    }

    if (!user.password_hash || typeof user.password_hash !== 'string' || !user.password_hash.trim()) {
      throw new Error('INVALID_CREDENTIALS');
    }

    let isMatch = await bcrypt.compare(rawPassword, user.password_hash);
    if (!isMatch && rawPassword.trim() !== rawPassword) {
      isMatch = await bcrypt.compare(rawPassword.trim(), user.password_hash);
    }

    if (!isMatch) {
      throw new Error('INVALID_CREDENTIALS');
    }

    const payload: TokenPayload = {
      userId: user.id,
      schoolId: user.school_id || '',
      identifier: user.identifier,
      email: user.email,
      roles: user.roles,
      profileId: user.profile_id,
      wingId: user.wing_id,
      classId: user.class_id,
      sectionId: user.section_id,
      tokenVersion: user.token_version ?? 1,
    };

    const expiresIn =
      scope?.clientType === 'web'
        ? env.JWT_WEB_EXPIRES_IN
        : scope?.clientType === 'mobile'
        ? env.JWT_MOBILE_EXPIRES_IN
        : env.JWT_EXPIRES_IN;

    const token = jwt.sign(payload, env.JWT_SECRET, {
      expiresIn: expiresIn as any,
    });

    const schoolFeatures = user.menu_config?.features || {
      fees: true,
      transport: true,
      extra_fees: true,
      annual_matrix: true,
      cheque_management: true,
      sibling_discount: true,
      defaulters: true,
    };

    const schoolBranding = {
      ...user.branding_config,
      name: user.school_name || 'SAMAGRA Partner School',
      code: user.school_code || 'SCHOOL',
      platformBrand: 'SAMAGRA',
      affiliation: user.branding_config?.affiliation || 'Affiliated to CBSE, New Delhi',
      logoUrl: user.branding_config?.logoUrl || '/logo-icon.png',
      tagline: user.branding_config?.tagline || 'The Complete School Platform',
      address: user.school_address || user.branding_config?.address || '',
      phone: user.school_phone || user.branding_config?.phone || '',
      email: user.school_email || user.branding_config?.email || '',
      websiteUrl: user.school_website_url || '',
    };

    return {
      token,
      user: {
        id: user.id,
        schoolId: user.school_id,
        identifier: user.identifier,
        displayName: user.display_name || null,
        email: user.email,
        phone: user.phone,
        firstName: user.first_name,
        lastName: user.last_name,
        roles: user.roles,
        profileId: user.profile_id,
        wingId: user.wing_id,
        classId: user.class_id,
        sectionId: user.section_id,
        school: {
          id: user.school_id,
          name: user.school_name || 'SAMAGRA Partner School',
          code: user.school_code || 'SCHOOL',
          website_url: user.school_website_url || null,
          websiteUrl: user.school_website_url || null,
          branding: schoolBranding,
          features: schoolFeatures,
          enabledModules: normalizeEnabledModules(user.enabled_modules),
        },
        photoUrl: user.photo_url || null,
      },
    };
  }

  static async getCurrentUser(userId: string) {
    const user = await AuthRepository.findById(userId);
    if (!user) {
      throw new Error('USER_NOT_FOUND');
    }

    const schoolFeatures = user.menu_config?.features || {
      fees: true,
      transport: true,
      extra_fees: true,
      annual_matrix: true,
      cheque_management: true,
      sibling_discount: true,
      defaulters: true,
    };

    const schoolBranding = {
      ...user.branding_config,
      name: user.school_name || 'SAMAGRA Partner School',
      code: user.school_code || 'SCHOOL',
      platformBrand: 'SAMAGRA',
      affiliation: user.branding_config?.affiliation || 'Affiliated to CBSE, New Delhi',
      logoUrl: user.branding_config?.logoUrl || '/logo-icon.png',
      tagline: user.branding_config?.tagline || 'The Complete School Platform',
      address: user.school_address || user.branding_config?.address || '',
      phone: user.school_phone || user.branding_config?.phone || '',
      email: user.school_email || user.branding_config?.email || '',
      websiteUrl: user.school_website_url || '',
    };

    return {
      id: user.id,
      schoolId: user.school_id,
      identifier: user.identifier,
      displayName: user.display_name || null,
      email: user.email,
      phone: user.phone,
      firstName: user.first_name,
      lastName: user.last_name,
      roles: user.roles,
      profileId: user.profile_id,
      wingId: user.wing_id,
      classId: user.class_id,
      sectionId: user.section_id,
      school: {
        id: user.school_id,
        name: user.school_name || 'SAMAGRA Partner School',
        code: user.school_code || 'SCHOOL',
        website_url: user.school_website_url || null,
        websiteUrl: user.school_website_url || null,
        branding: schoolBranding,
        features: schoolFeatures,
        enabledModules: normalizeEnabledModules(user.enabled_modules),
      },
      photoUrl: user.photo_url || null,
    };
  }

  static async getForgotRequirements(_identifier: string) {
    // Non-enumerating fixed response: never disclose USER_NOT_FOUND, userType, or maskedPhone.
    // TODO(security): Wire verified out-of-band OTP (SMS/email) delivery before re-enabling self-service reset.
    return {
      enabled: false,
      code: 'PASSWORD_RESET_DISABLED',
      message:
        'Self-service password reset is currently disabled. Please contact your school administrator or support desk for assistance.',
    };
  }

  static async verifyForgotChallenge(
    _identifier: string,
    _challenge: { phone?: string; dob?: string; email?: string }
  ): Promise<never> {
    // TODO(security): Wire verified out-of-band OTP (SMS/email) verification before re-enabling self-service reset.
    const err: any = new Error(
      'Self-service password reset is currently disabled. Please contact your school administrator or support desk.'
    );
    err.statusCode = 403;
    err.code = 'PASSWORD_RESET_DISABLED';
    throw err;
  }

  static async resetPasswordWithToken(_resetToken: string, _newPassword: string): Promise<never> {
    // TODO(security): Re-enable only with an OTP-verified password reset token flow.
    const err: any = new Error(
      'Self-service password reset is currently disabled. Please contact your school administrator or support desk.'
    );
    err.statusCode = 403;
    err.code = 'PASSWORD_RESET_DISABLED';
    throw err;
  }

  static async changePassword(userId: string, currentPassword: string, newPassword: string) {
    if (!newPassword || newPassword.trim().length < 6) {
      throw new Error('PASSWORD_TOO_SHORT');
    }

    const currentHash = await AuthRepository.getUserPasswordHash(userId);
    if (!currentHash) {
      throw new Error('USER_NOT_FOUND');
    }

    const isMatch = await bcrypt.compare(currentPassword, currentHash);
    if (!isMatch) {
      throw new Error('INVALID_CURRENT_PASSWORD');
    }

    const hash = await bcrypt.hash(newPassword.trim(), BCRYPT_SALT_ROUNDS);
    await AuthRepository.updateUserPassword(userId, hash);

    return {
      success: true,
      message: 'Password changed successfully',
    };
  }
}

