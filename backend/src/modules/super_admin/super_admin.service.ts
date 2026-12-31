import bcrypt from 'bcrypt';
import { pool } from '../../config/db.config';
import { BCRYPT_SALT_ROUNDS } from '../../config/security.constants';
import { buildSamagraIdentifier } from '../../utils/identifier.util';
import {
  getDefaultEnabledModules,
  normalizeEnabledModules,
  validateEnabledModulesInput,
} from '../../config/modules.registry';
import {
  PlatformTicketFilters,
  SuperAdminRepository,
  UpdatePlatformTicketInput,
} from './super_admin.repository';

export interface OnboardSchoolInput {
  name: string;
  code: string;
  plan?: 'FREE' | 'PRO' | 'ENTERPRISE';
  maxStudents?: number;
  adminName: string;
  adminEmail: string;
  adminPhone?: string;
  adminPassword?: string;
  address?: string;
  logoUrl?: string;
  branding_config?: Record<string, any>;
  enabledModules?: Record<string, unknown>;
}

export class SuperAdminService {
  /**
   * Platform-wide aggregated metrics across all schools
   */
  static async getPlatformMetrics() {
    const client = await pool.connect();
    try {
      // 1. School stats
      const schoolStatsRes = await client.query(`
        SELECT 
          COUNT(*)::int AS total_schools,
          COUNT(*) FILTER (WHERE status = 'ACTIVE')::int AS active_schools,
          COUNT(*) FILTER (WHERE status = 'SUSPENDED')::int AS suspended_schools
        FROM schools;
      `);

      // 2. Student & Staff counts
      const userCountsRes = await client.query(`
        SELECT 
          (SELECT COUNT(*)::int FROM student_profiles WHERE is_active = true) AS total_students,
          (SELECT COUNT(*)::int FROM staff_profiles WHERE is_active = true) AS total_staff;
      `);

      // 3. Plan breakdown
      const planRes = await client.query(`
        SELECT COALESCE(plan, 'PRO') AS plan, COUNT(*)::int AS count
        FROM schools
        GROUP BY plan;
      `);

      // 4. Recent schools with student counts
      const recentSchoolsRes = await client.query(`
        SELECT 
          s.id,
          s.name,
          s.code,
          s.status,
          s.plan,
          s.admin_name,
          s.admin_email,
          s.created_at,
          COUNT(DISTINCT stp.id)::int AS student_count
        FROM schools s
        LEFT JOIN users u ON u.school_id = s.id
        LEFT JOIN student_profiles stp ON stp.user_id = u.id AND stp.is_active = true
        GROUP BY s.id
        ORDER BY s.created_at DESC
        LIMIT 5;
      `);

      return {
        schools: schoolStatsRes.rows[0],
        users: userCountsRes.rows[0],
        planBreakdown: planRes.rows,
        recentSchools: recentSchoolsRes.rows,
      };
    } finally {
      client.release();
    }
  }

  /**
   * Get all schools with search, filter, and tenant usage metrics
   */
  static async getSchools(filters: { search?: string; status?: string; plan?: string }) {
    const values: any[] = [];
    let whereClauses: string[] = [];

    if (filters.search) {
      values.push(`%${filters.search.trim()}%`);
      whereClauses.push(`(s.name ILIKE $${values.length} OR s.code ILIKE $${values.length} OR s.admin_email ILIKE $${values.length})`);
    }

    if (filters.status && filters.status !== 'ALL') {
      values.push(filters.status);
      whereClauses.push(`s.status = $${values.length}`);
    }

    if (filters.plan && filters.plan !== 'ALL') {
      values.push(filters.plan);
      whereClauses.push(`s.plan = $${values.length}`);
    }

    const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const query = `
      SELECT 
        s.id,
        s.name,
        s.code,
        s.status,
        s.plan,
        s.max_students,
        s.subscription_expires_at,
        s.admin_name,
        s.admin_email,
        s.admin_phone,
        s.contact_email,
        s.contact_phone,
        s.address,
        s.website_url,
        s.branding_config,
        s.menu_config,
        s.enabled_modules,
        s.created_at,
        COUNT(DISTINCT stp.id)::int AS student_count,
        COUNT(DISTINCT sp.id)::int AS staff_count
      FROM schools s
      LEFT JOIN users u ON u.school_id = s.id
      LEFT JOIN student_profiles stp ON stp.user_id = u.id AND stp.is_active = true
      LEFT JOIN staff_profiles sp ON sp.user_id = u.id AND sp.is_active = true
      ${whereStr}
      GROUP BY s.id
      ORDER BY s.created_at DESC;
    `;

    const { rows } = await pool.query(query, values);
    return rows.map((row) => ({
      ...row,
      enabledModules: normalizeEnabledModules(row.enabled_modules),
    }));
  }

  /**
   * Get single school details
   */
  static async getSchoolById(schoolId: string) {
    const schoolRes = await pool.query(`SELECT * FROM schools WHERE id = $1`, [schoolId]);
    if (schoolRes.rows.length === 0) {
      throw new Error('SCHOOL_NOT_FOUND');
    }

    const school = schoolRes.rows[0];

    // Counts
    const countsRes = await pool.query(`
      SELECT 
        COUNT(DISTINCT stp.id)::int AS student_count,
        COUNT(DISTINCT sp.id)::int AS staff_count
      FROM users u
      LEFT JOIN student_profiles stp ON stp.user_id = u.id AND stp.is_active = true
      LEFT JOIN staff_profiles sp ON sp.user_id = u.id AND sp.is_active = true
      WHERE u.school_id = $1;
    `, [schoolId]);

    // Wings and classes
    const classesRes = await pool.query(`
      SELECT c.id, c.name, w.name AS wing_name, COUNT(stp.id)::int AS student_count
      FROM classes c
      JOIN wings w ON c.wing_id = w.id
      LEFT JOIN student_profiles stp ON stp.current_class_id = c.id AND stp.is_active = true
      WHERE c.school_id = $1
      GROUP BY c.id, c.name, w.name
      ORDER BY c.sort_order NULLS LAST, NULLIF(regexp_replace(c.name, '\\D', '', 'g'), '')::int NULLS FIRST, c.name;
    `, [schoolId]);

    return {
      ...school,
      enabledModules: normalizeEnabledModules(school.enabled_modules),
      ...countsRes.rows[0],
      classes: classesRes.rows,
    };
  }

  /**
   * 1-Click Onboard School Transaction:
   * Creates School -> Academic Year -> Wings -> Classes -> Sections -> School Admin User
   */
  static async onboardSchool(data: OnboardSchoolInput) {
    let initialEnabledModules = getDefaultEnabledModules();
    if (data.enabledModules !== undefined) {
      const modValidation = validateEnabledModulesInput(data.enabledModules);
      if (!modValidation.valid) {
        const err: any = new Error(modValidation.errors[0] || 'Invalid enabledModules payload');
        err.statusCode = 400;
        err.details = modValidation.errors;
        throw err;
      }
      initialEnabledModules = modValidation.normalized;
    }

    const cleanCode = data.code.trim();
    if (!/^[a-zA-Z0-9]{4,32}$/.test(cleanCode)) {
      const err: any = new Error('School code must be at least 4 alphanumeric characters.');
      err.statusCode = 400;
      throw err;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Check if code exists (case-insensitive so 'srps' and 'SRPS' cannot both be registered)
      const existingCode = await client.query(
        'SELECT id FROM schools WHERE UPPER(code) = UPPER($1)',
        [cleanCode]
      );
      if (existingCode.rows.length > 0) {
        throw new Error('SCHOOL_CODE_EXISTS');
      }

      // Check if admin email or identifier exists
      const adminIdentifier = buildSamagraIdentifier('admin', cleanCode, 'admin');
      const existingUser = await client.query(
        'SELECT id FROM users WHERE identifier = $1 OR email = $2',
        [adminIdentifier, data.adminEmail.trim()]
      );
      if (existingUser.rows.length > 0) {
        throw new Error('ADMIN_EMAIL_OR_IDENTIFIER_EXISTS');
      }

      // 1. Insert School (sync contact_email/contact_phone and branding_config with onboarding data)
      const cleanEmail = data.adminEmail.trim();
      const cleanPhone = data.adminPhone ? data.adminPhone.trim() : null;
      const cleanAddress = data.address ? data.address.trim() : null;
      const brandingConfig = data.branding_config || {};
      const cleanLogoUrl = data.logoUrl?.trim() || String(brandingConfig.logoUrl || '').trim();
      const cleanCampusImageUrl = String(brandingConfig.campusImageUrl || '').trim();
      const initialBranding = {
        ...brandingConfig,
        name: data.name.trim(),
        code: cleanCode,
        platformBrand: String(brandingConfig.platformBrand || 'SAMAGRA').trim(),
        affiliation: String(brandingConfig.affiliation || 'Affiliated to CBSE, New Delhi').trim(),
        logoUrl: cleanLogoUrl,
        campusImageUrl: cleanCampusImageUrl,
        heroImageUrl: String(brandingConfig.heroImageUrl || cleanCampusImageUrl).trim(),
        tagline: String(brandingConfig.tagline || 'The Complete School Platform').trim(),
        address: cleanAddress || String(brandingConfig.address || '').trim(),
        phone: cleanPhone || String(brandingConfig.phone || '').trim(),
        email: cleanEmail || String(brandingConfig.email || '').trim(),
        officeHours: String(brandingConfig.officeHours || '').trim(),
      };

      const schoolRes = await client.query(`
        INSERT INTO schools (
          name, code, status, plan, max_students, 
          subscription_expires_at, admin_name, admin_email, admin_phone,
          contact_email, contact_phone, address, branding_config, enabled_modules
        ) VALUES (
          $1, $2, 'ACTIVE', $3, $4,
          CURRENT_TIMESTAMP + INTERVAL '1 year', $5, $6, $7,
          $8, $9, $10, $11::jsonb, $12::jsonb
        ) RETURNING *;
      `, [
        data.name.trim(),
        cleanCode,
        data.plan || 'PRO',
        data.maxStudents || 1000,
        data.adminName.trim(),
        cleanEmail,
        cleanPhone,
        cleanEmail,
        cleanPhone,
        cleanAddress,
        JSON.stringify(initialBranding),
        JSON.stringify(initialEnabledModules),
      ]);
      const school = schoolRes.rows[0];

      // 2. Insert Default Academic Year (2026-2027)
      await client.query(`
        INSERT INTO academic_years (school_id, label, start_date, end_date, is_current)
        VALUES ($1, '2026-2027', '2026-04-01', '2027-03-31', TRUE)
        RETURNING id;
      `, [school.id]);

      // 3. Insert Wings
      const primaryWingRes = await client.query(`
        INSERT INTO wings (school_id, name) VALUES ($1, 'Primary Wing') RETURNING id;
      `, [school.id]);
      const middleWingRes = await client.query(`
        INSERT INTO wings (school_id, name) VALUES ($1, 'Middle Wing') RETURNING id;
      `, [school.id]);
      const secondaryWingRes = await client.query(`
        INSERT INTO wings (school_id, name) VALUES ($1, 'Secondary Wing') RETURNING id;
      `, [school.id]);
      const seniorWingRes = await client.query(`
        INSERT INTO wings (school_id, name) VALUES ($1, 'Senior Secondary Wing') RETURNING id;
      `, [school.id]);

      const primaryWingId = primaryWingRes.rows[0].id;
      const middleWingId = middleWingRes.rows[0].id;
      const secondaryWingId = secondaryWingRes.rows[0].id;
      const seniorWingId = seniorWingRes.rows[0].id;

      // 4. Default Classes (1 to 12) with Section 'A'
      const classMap: { name: string; wingId: string }[] = [
        { name: 'Class 1', wingId: primaryWingId },
        { name: 'Class 2', wingId: primaryWingId },
        { name: 'Class 3', wingId: primaryWingId },
        { name: 'Class 4', wingId: primaryWingId },
        { name: 'Class 5', wingId: primaryWingId },
        { name: 'Class 6', wingId: middleWingId },
        { name: 'Class 7', wingId: middleWingId },
        { name: 'Class 8', wingId: middleWingId },
        { name: 'Class 9', wingId: secondaryWingId },
        { name: 'Class 10', wingId: secondaryWingId },
        { name: 'Class 11', wingId: seniorWingId },
        { name: 'Class 12', wingId: seniorWingId },
      ];

      for (const item of classMap) {
        const classRes = await client.query(`
          INSERT INTO classes (school_id, wing_id, name)
          VALUES ($1, $2, $3)
          RETURNING id;
        `, [school.id, item.wingId, item.name]);

        const classId = classRes.rows[0].id;
        await client.query(`
          INSERT INTO sections (class_id, name)
          VALUES ($1, 'A');
        `, [classId]);
      }

      // 5. Create Default School Admin User
      const rawPassword = data.adminPassword || 'Password@123';
      const passwordHash = await bcrypt.hash(rawPassword, BCRYPT_SALT_ROUNDS);

      const userRes = await client.query(`
        INSERT INTO users (school_id, identifier, email, phone, password_hash, is_active)
        VALUES ($1, $2, $3, $4, $5, TRUE)
        RETURNING id;
      `, [
        school.id,
        adminIdentifier,
        data.adminEmail.trim(),
        data.adminPhone ? data.adminPhone.trim() : null,
        passwordHash,
      ]);
      const userId = userRes.rows[0].id;

      // 6. Assign ADMIN role
      const roleRes = await client.query(`SELECT id FROM roles WHERE name = 'ADMIN' LIMIT 1`);
      if (roleRes.rows.length > 0) {
        await client.query(`
          INSERT INTO user_roles (user_id, role_id)
          VALUES ($1, $2)
          ON CONFLICT DO NOTHING;
        `, [userId, roleRes.rows[0].id]);
      }

      // 7. Create Staff Profile for School Admin
      const empCode = `EMP_${cleanCode}_001`;
      await client.query(`
        INSERT INTO staff_profiles (
          user_id, employee_code, first_name, last_name, qualification, is_active
        ) VALUES (
          $1, $2, $3, '(Admin)', 'Administration Head', TRUE
        );
      `, [userId, empCode, data.adminName.trim()]);

      await client.query('COMMIT');

      return {
        school: {
          ...school,
          enabledModules: normalizeEnabledModules(school.enabled_modules),
        },
        adminCredentials: {
          identifier: adminIdentifier,
          email: data.adminEmail.trim(),
          temporaryPassword: rawPassword,
          role: 'ADMIN',
        },
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Update school status (ACTIVE / SUSPENDED)
   */
  static async updateStatus(schoolId: string, status: 'ACTIVE' | 'SUSPENDED') {
    const { rows } = await pool.query(`
      UPDATE schools 
      SET status = $1, updated_at = CURRENT_TIMESTAMP
      WHERE id = $2
      RETURNING id, name, code, status, plan, updated_at;
    `, [status, schoolId]);

    if (rows.length === 0) {
      throw new Error('SCHOOL_NOT_FOUND');
    }
    return rows[0];
  }

  static async updateSchoolConfig(
    id: string,
    data: {
      name?: string;
      code?: string;
      contactEmail?: string;
      contactPhone?: string;
      address?: string;
      websiteUrl?: string | null;
      website_url?: string | null;
      branding?: any;
      features?: any;
      menuConfig?: any;
      enabledModules?: Record<string, unknown>;
    }
  ) {
    const cleanOrNull = (val: unknown): string | null => {
      if (typeof val !== 'string') return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    };

    const nextName = cleanOrNull(data.name ?? data.branding?.name);
    const nextCode = data.code !== undefined ? data.code.trim() : undefined;
    const nextEmail = cleanOrNull(data.contactEmail ?? data.branding?.email);
    const nextPhone = cleanOrNull(data.contactPhone ?? data.branding?.phone);
    const nextAddress = cleanOrNull(data.address ?? data.branding?.address);
    const hasWebsiteUrlUpdate = data.websiteUrl !== undefined || data.website_url !== undefined;
    const rawWebsiteUrl = data.websiteUrl !== undefined ? data.websiteUrl : data.website_url;
    let nextWebsiteUrl: string | null | undefined = undefined;
    if (hasWebsiteUrlUpdate) {
      if (rawWebsiteUrl === null) {
        nextWebsiteUrl = null;
      } else if (typeof rawWebsiteUrl === 'string') {
        const trimmed = rawWebsiteUrl.trim();
        if (!trimmed) {
          nextWebsiteUrl = null;
        } else {
          try {
            const parsed = new URL(trimmed);
            if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
              throw new Error('INVALID_PROTOCOL');
            }
            nextWebsiteUrl = trimmed;
          } catch {
            const err: any = new Error('Website URL must be a valid http:// or https:// URL');
            err.statusCode = 400;
            throw err;
          }
        }
      }
    }

    if (nextCode !== undefined && !/^[a-zA-Z0-9]{4,32}$/.test(nextCode)) {
      const err: any = new Error('School code must be at least 4 alphanumeric characters.');
      err.statusCode = 400;
      throw err;
    }

    if (nextEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      const err: any = new Error('Invalid contact email format');
      err.statusCode = 400;
      throw err;
    }

    if (data.enabledModules !== undefined) {
      const modValidation = validateEnabledModulesInput(data.enabledModules);
      if (!modValidation.valid) {
        const err: any = new Error(modValidation.errors[0] || 'Invalid enabledModules payload');
        err.statusCode = 400;
        err.details = modValidation.errors;
        throw err;
      }
    }

    const current = await pool.query(
      'SELECT name, code, contact_email, contact_phone, address, website_url, menu_config, branding_config, enabled_modules FROM schools WHERE id = $1',
      [id]
    );
    if (current.rows.length === 0) {
      throw new Error('SCHOOL_NOT_FOUND');
    }
    const existing = current.rows[0];

    if (nextCode !== undefined && nextCode.toUpperCase() !== String(existing.code || '').toUpperCase()) {
      const dupCode = await pool.query(
        'SELECT id FROM schools WHERE UPPER(code) = UPPER($1) AND id <> $2',
        [nextCode, id]
      );
      if (dupCode.rows.length > 0) {
        throw new Error('SCHOOL_CODE_EXISTS');
      }
    }

    const resolvedCode = nextCode ?? existing.code;
    const currentBranding = existing.branding_config || {};
    const currentMenu = existing.menu_config || {};
    const brandingUpdates = { ...(data.branding || {}) };
    for (const key of ['logoUrl', 'campusImageUrl', 'heroImageUrl']) {
      const value = brandingUpdates[key];
      if (typeof value === 'string') {
        brandingUpdates[key] = value.trim();
      } else {
        delete brandingUpdates[key];
      }
    }
    if (typeof brandingUpdates.campusImageUrl === 'string' && typeof brandingUpdates.heroImageUrl !== 'string') {
      brandingUpdates.heroImageUrl = brandingUpdates.campusImageUrl;
    }

    const resolvedName = nextName ?? existing.name;
    const resolvedEmail = nextEmail ?? existing.contact_email;
    const resolvedPhone = nextPhone ?? existing.contact_phone;
    const resolvedAddress = nextAddress ?? existing.address;
    const resolvedWebsiteUrl = hasWebsiteUrlUpdate ? (nextWebsiteUrl ?? null) : (existing.website_url ?? null);

    const mergedBranding = {
      ...currentBranding,
      ...brandingUpdates,
      ...(resolvedName ? { name: resolvedName } : {}),
      ...(nextCode !== undefined ? { code: resolvedCode } : {}),
      ...(resolvedAddress ? { address: resolvedAddress } : {}),
      ...(resolvedPhone ? { phone: resolvedPhone } : {}),
      ...(resolvedEmail ? { email: resolvedEmail } : {}),
    };

    const mergedMenu = {
      ...currentMenu,
      ...(data.menuConfig || {}),
      features: {
        ...(currentMenu.features || {}),
        ...(data.features || {}),
      },
    };

    const nextEnabledModules =
      data.enabledModules !== undefined
        ? normalizeEnabledModules({
            ...normalizeEnabledModules(existing.enabled_modules),
            ...data.enabledModules,
          })
        : existing.enabled_modules;

    const query = `
      UPDATE schools
      SET name = $1,
          code = $2,
          contact_email = $3,
          contact_phone = $4,
          address = $5,
          website_url = $6,
          branding_config = $7,
          menu_config = $8,
          enabled_modules = $9,
          updated_at = NOW()
      WHERE id = $10
      RETURNING id, name, code, contact_email, contact_phone, address, website_url, branding_config, menu_config, enabled_modules;
    `;
    const { rows } = await pool.query(query, [
      resolvedName,
      resolvedCode,
      resolvedEmail,
      resolvedPhone,
      resolvedAddress,
      resolvedWebsiteUrl,
      JSON.stringify(mergedBranding),
      JSON.stringify(mergedMenu),
      nextEnabledModules === null ? null : JSON.stringify(nextEnabledModules),
      id,
    ]);
    return {
      ...rows[0],
      enabledModules: normalizeEnabledModules(rows[0].enabled_modules),
    };
  }

  /**
   * Update school subscription plan and quota
   */
  static async updatePlan(schoolId: string, data: { plan: string; maxStudents?: number; subscriptionExpiresAt?: string }) {
    const { rows } = await pool.query(`
      UPDATE schools 
      SET 
        plan = COALESCE($1, plan),
        max_students = COALESCE($2, max_students),
        subscription_expires_at = COALESCE($3::timestamptz, subscription_expires_at),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $4
      RETURNING id, name, code, status, plan, max_students, subscription_expires_at, updated_at;
    `, [data.plan, data.maxStudents, data.subscriptionExpiresAt, schoolId]);

    if (rows.length === 0) {
      throw new Error('SCHOOL_NOT_FOUND');
    }
    return rows[0];
  }

  static async getPlatformTickets(filters: PlatformTicketFilters) {
    return SuperAdminRepository.getPlatformTickets(filters);
  }

  static async updatePlatformTicket(
    ticketId: string,
    resolvedByUserId: string,
    updates: UpdatePlatformTicketInput
  ) {
    return SuperAdminRepository.updatePlatformTicket(ticketId, resolvedByUserId, updates);
  }

  /**
   * Restores demo school accounts without changing platform Super Admin accounts.
   */
  static async restoreDefaultCredentials() {
    const rawPassword = 'Password@123';
    const passwordHash = await bcrypt.hash(rawPassword, BCRYPT_SALT_ROUNDS);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // 1. Reactivate demo school users only; preserve intentional Super Admin deactivations.
      await client.query(
        `UPDATE users u SET is_active = TRUE
         WHERE LOWER(u.identifier) <> 'superadmin'
           AND NOT EXISTS (
             SELECT 1
             FROM user_roles ur
             JOIN roles r ON r.id = ur.role_id
             WHERE ur.user_id = u.id AND r.name = 'SUPER_ADMIN'
           );`
      );
      await client.query('UPDATE staff_profiles SET is_active = TRUE;');
      await client.query('UPDATE student_profiles SET is_active = TRUE;');
      await client.query(
        `UPDATE users SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP
         WHERE LOWER(identifier) = 'superadmin';`
      );
      await client.query(
        `DELETE FROM user_roles
         WHERE user_id IN (SELECT id FROM users WHERE LOWER(identifier) = 'superadmin');`
      );

      // 2. Reset password hashes for default users
      await client.query(
        `UPDATE users SET password_hash = $1, is_active = TRUE
         WHERE identifier IN ('admin', 'management1', 'teacher1', 'student1', 'student2');`,
        [passwordHash]
      );

      // 3. Ensure default school exists
      let defaultSchoolId: string;
      const schoolRes = await client.query('SELECT id FROM schools ORDER BY created_at ASC LIMIT 1');
      if (schoolRes.rows.length === 0) {
        const newSchool = await client.query(
          `INSERT INTO schools (name, code, contact_email, contact_phone, address, status, plan)
           VALUES ('Apex International School', 'APEX01', 'info@apexschool.edu', '+91 9876543210', '123 Education Lane, Knowledge Park', 'ACTIVE', 'PRO')
           RETURNING id;`
        );
        defaultSchoolId = newSchool.rows[0].id;
      } else {
        defaultSchoolId = schoolRes.rows[0].id;
      }

      // Ensure ADMIN role
      const adminRoleRes = await client.query(`SELECT id FROM roles WHERE name = 'ADMIN' LIMIT 1`);
      const adminRoleId = adminRoleRes.rows[0]?.id;

      // Ensure TEACHER role
      const teacherRoleRes = await client.query(`SELECT id FROM roles WHERE name = 'TEACHER' LIMIT 1`);
      const teacherRoleId = teacherRoleRes.rows[0]?.id;

      // Ensure STUDENT role
      const studentRoleRes = await client.query(`SELECT id FROM roles WHERE name = 'STUDENT' LIMIT 1`);
      const studentRoleId = studentRoleRes.rows[0]?.id;

      // Ensure admin exists
      const adminCheck = await client.query(`SELECT id FROM users WHERE identifier = 'admin'`);
      let adminUserId: string;
      if (adminCheck.rows.length === 0) {
        const ins = await client.query(
          `INSERT INTO users (school_id, identifier, email, phone, password_hash, is_active)
           VALUES ($1, 'admin', 'admin@apex.edu', '+91 9876543200', $2, TRUE) RETURNING id`,
          [defaultSchoolId, passwordHash]
        );
        adminUserId = ins.rows[0].id;
      } else {
        adminUserId = adminCheck.rows[0].id;
      }
      if (adminRoleId) {
        await client.query(
          `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [adminUserId, adminRoleId]
        );
      }
      await client.query(
        `INSERT INTO staff_profiles (user_id, employee_code, first_name, last_name, qualification, is_active)
         VALUES ($1, 'EMP_ADMIN_001', 'School', 'Administrator', 'M.Ed, Administration', TRUE)
         ON CONFLICT (user_id) DO UPDATE SET is_active = TRUE`,
        [adminUserId]
      );

      // Ensure management1 exists
      const mgmtCheck = await client.query(`SELECT id FROM users WHERE identifier = 'management1'`);
      let mgmtUserId: string;
      if (mgmtCheck.rows.length === 0) {
        const ins = await client.query(
          `INSERT INTO users (school_id, identifier, email, phone, password_hash, is_active)
           VALUES ($1, 'management1', 'management1@apex.edu', '+91 9876543201', $2, TRUE) RETURNING id`,
          [defaultSchoolId, passwordHash]
        );
        mgmtUserId = ins.rows[0].id;
      } else {
        mgmtUserId = mgmtCheck.rows[0].id;
      }
      if (adminRoleId) {
        await client.query(
          `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [mgmtUserId, adminRoleId]
        );
      }
      await client.query(
        `INSERT INTO staff_profiles (user_id, employee_code, first_name, last_name, qualification, is_active)
         VALUES ($1, 'EMP-MANAGEMENT1', 'Management', 'Admin', 'M.B.A.', TRUE)
         ON CONFLICT (user_id) DO UPDATE SET is_active = TRUE`,
        [mgmtUserId]
      );

      // Ensure teacher1 exists
      const teacherCheck = await client.query(`SELECT id FROM users WHERE identifier = 'teacher1'`);
      let teacherUserId: string;
      if (teacherCheck.rows.length === 0) {
        const ins = await client.query(
          `INSERT INTO users (school_id, identifier, email, phone, password_hash, is_active)
           VALUES ($1, 'teacher1', 'teacher1@apex.edu', '+91 9000000002', $2, TRUE) RETURNING id`,
          [defaultSchoolId, passwordHash]
        );
        teacherUserId = ins.rows[0].id;
      } else {
        teacherUserId = teacherCheck.rows[0].id;
      }
      if (teacherRoleId) {
        await client.query(
          `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [teacherUserId, teacherRoleId]
        );
      }
      await client.query(
        `INSERT INTO staff_profiles (user_id, employee_code, first_name, last_name, gender, qualification, joining_date, emergency_phone, phone, blood_group, is_active)
         VALUES ($1, 'EMP-TEACHER1', 'Sunita', 'Sharma', 'Female', 'M.Sc., B.Ed.', '2024-06-01', '+91 9000000002', '+91 9000000002', 'B+', TRUE)
         ON CONFLICT (user_id) DO UPDATE SET is_active = TRUE`,
        [teacherUserId]
      );

      // Ensure student1 exists
      const studentCheck = await client.query(`SELECT id FROM users WHERE identifier = 'student1'`);
      let studentUserId: string;
      if (studentCheck.rows.length === 0) {
        const ins = await client.query(
          `INSERT INTO users (school_id, identifier, email, phone, password_hash, is_active)
           VALUES ($1, 'student1', 'student1@apex.edu', '+91 9000000001', $2, TRUE) RETURNING id`,
          [defaultSchoolId, passwordHash]
        );
        studentUserId = ins.rows[0].id;
      } else {
        studentUserId = studentCheck.rows[0].id;
      }
      if (studentRoleId) {
        await client.query(
          `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [studentUserId, studentRoleId]
        );
      }

      await client.query('COMMIT');

      return {
        success: true,
        message: 'Default demo accounts restored. Platform Super Admin accounts were not modified.',
        accounts: [
          { role: 'ADMIN', identifier: 'admin', password: 'Password@123', email: 'admin@apex.edu' },
          { role: 'ADMIN', identifier: 'management1', password: 'Password@123', email: 'management1@apex.edu' },
          { role: 'TEACHER', identifier: 'teacher1', password: 'Password@123', email: 'teacher1@apex.edu' },
          { role: 'STUDENT', identifier: 'student1', password: 'Password@123', email: 'student1@apex.edu' },
          { role: 'STUDENT', identifier: 'student2', password: 'Password@123', email: 'student2@apex.edu' },
        ],
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
