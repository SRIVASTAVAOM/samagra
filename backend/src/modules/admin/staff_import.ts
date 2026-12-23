/**
 * Staff bulk upload (CSV). A row with a wrong value is left out and reported with the reason;
 * the other rows are saved. Staff who already exist are never changed.
 */
import bcrypt from 'bcrypt';
import { pool } from '../../config/db.config';
import { BCRYPT_SALT_ROUNDS } from '../../config/security.constants';
import { buildSamagraIdentifier } from '../../utils/identifier.util';
import { buildMultiRowValues, chunkArray } from '../../utils/batchSql';
import { getActiveBulkImportTracer } from '../../utils/bulkImportTracer';
import { logActivity } from '../payroll/payroll.lib';
import { DetailError, readStaffDate, readStaffDetails, rejectExcelNumber, saveStaffDetails, StaffDetails } from './staff_details';

export interface ImportActor { userId: string; identifier: string }
export interface RowNote { row: number; employee_code: string; name: string; message: string }

const DEFAULT_PASSWORD = 'Staff@123';
/** Logins a school may never create from a staff file. */
const BLOCKED_ROLES = new Set(['SUPER_ADMIN', 'MANAGEMENT', 'STUDENT']);

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const isYes = (v: unknown) => ['true', '1', 'yes', 'y', 'haan'].includes(text(v).toLowerCase());

interface CleanRow {
  code: string; firstName: string; lastName: string; gender: string; role: string;
  email: string | null; phone: string | null; emergencyPhone: string | null;
  birthDate: string | null; joiningDate: string | null; bloodGroup: string | null;
  qualification: string | null; department: string | null; designation: string | null;
  bankAccount: string | null; ifsc: string | null; password: string;
  className: string; sectionName: string; subjectName: string; isClassTeacher: boolean;
  details: StaffDetails;
}

/** Checks one CSV row. `errors` stop the row; `warnings` are only shown. */
export function readStaffRow(row: Record<string, any>): { value: CleanRow; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const attempt = <T>(fn: () => T, fallback: T): T => {
    try { return fn(); } catch (e) {
      if (!(e instanceof DetailError)) throw e;
      errors.push(e.message);
      return fallback;
    }
  };
  const short = (label: string, value: unknown, max: number): string | null => {
    const v = text(value);
    if (v.length > max) errors.push(`${label} can have at most ${max} characters`);
    return v || null;
  };
  const phone = (label: string, value: unknown): string | null => {
    const v = text(value);
    attempt(() => rejectExcelNumber(label, v), undefined);
    return short(label, v, 32);
  };

  const code = text(row.employee_code || row.emp_code);
  if (!code) errors.push('Employee code is missing');
  const firstName = short('First name', row.first_name || row.name, 100) ?? '';
  if (!firstName) errors.push('First name is missing');
  short('Employee code', code, 50);

  const genderText = text(row.gender).toUpperCase();
  const gender = ({ '': 'MALE', M: 'MALE', F: 'FEMALE', MALE: 'MALE', FEMALE: 'FEMALE', OTHER: 'OTHER' } as Record<string, string>)[genderText];
  if (!gender) errors.push(`Gender "${text(row.gender)}" is not valid. Use MALE, FEMALE or OTHER`);

  const roleText = text(row.role).toUpperCase().replace(/[\s-]+/g, '_');
  let role = 'TEACHER';
  if (BLOCKED_ROLES.has(roleText)) errors.push(`Role "${roleText}" cannot be created from a staff upload. Use TEACHER or ADMIN`);
  else if (roleText === 'ADMIN') role = 'ADMIN';
  else if (roleText && roleText !== 'TEACHER' && roleText !== 'CLASS_TEACHER') {
    warnings.push(`Role "${text(row.role)}" does not exist, so the login was made as TEACHER`);
  }

  const email = short('Email', row.email, 255)?.toLowerCase() ?? null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push(`Email "${email}" is not valid`);

  const accountText = text(row.bank_account_no).replace(/\s+/g, '');
  attempt(() => rejectExcelNumber('Bank account no.', accountText), undefined);
  if (accountText && !/e/i.test(accountText) && !/^\d{6,20}$/.test(accountText)) errors.push('Bank account no. must be 6 to 20 digits');
  const ifsc = text(row.bank_ifsc).toUpperCase();
  if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) errors.push('IFSC code must be 11 characters, like SBIN0001234');

  const details = readStaffDetails(row, (m) => errors.push(m));
  const nonTeaching = details.staff_type === 'NON_TEACHING';
  const password = text(row.password) || DEFAULT_PASSWORD;
  if (password.length < 6 || password.length > 72) errors.push('Password must be 6 to 72 characters');
  const mobile = phone('Phone', row.phone);

  return {
    errors,
    warnings,
    value: {
      code, firstName, role, email, password, details,
      lastName: short('Last name', row.last_name, 100) ?? '',
      gender: gender ?? 'MALE',
      phone: mobile,
      emergencyPhone: phone('Emergency phone', row.emergency_phone) ?? mobile,
      birthDate: attempt(() => readStaffDate('Date of birth', row.date_of_birth), null),
      joiningDate: attempt(() => readStaffDate('Joining date', row.joining_date), null),
      bloodGroup: short('Blood group', row.blood_group, 10),
      qualification: short('Qualification', row.qualification, 255),
      department: short('Department', row.department, 100) ?? (nonTeaching ? null : 'Academics'),
      designation: short('Designation', row.designation, 100) ?? (nonTeaching ? null : 'Teacher'),
      bankAccount: accountText || null,
      ifsc: ifsc || null,
      className: text(row.class_name || row.class),
      sectionName: text(row.section_name || row.section),
      subjectName: text(row.subject_name || row.subject),
      isClassTeacher: isYes(row.is_class_teacher) || roleText === 'CLASS_TEACHER',
    },
  };
}

interface PreparedStaffRow {
  rowNo: number;
  s: CleanRow;
  identifier: string;
  loginEmail: string | null;
  loginPhone: string | null;
  rowWarnings: string[];
}

interface StaffRefMaps {
  roleIds: Map<string, string>;
  classByName: Map<string, string>;
  sectionByClassAndName: Map<string, string>;
  subjectByName: Map<string, string>;
  currentYearId: string | null;
}

function resolveAssignmentWarning(refs: StaffRefMaps, s: CleanRow): {
  classId?: string;
  sectionId?: string;
  subjectId?: string;
  warning: string | null;
} {
  if (!s.className && !s.sectionName) {
    return {
      warning: s.subjectName || s.isClassTeacher ? 'Class and section are blank, so no class or subject was assigned' : null,
    };
  }
  if (!s.className || !s.sectionName) {
    return { warning: 'Both class and section are needed, so no class was assigned' };
  }
  const classId = refs.classByName.get(s.className.toLowerCase());
  if (!classId) return { warning: `Class "${s.className}" was not found, so no class was assigned` };
  const sectionId = refs.sectionByClassAndName.get(`${classId}|${s.sectionName.toLowerCase()}`);
  if (!sectionId) return { warning: `Section "${s.sectionName}" was not found in class "${s.className}", so no class was assigned` };
  if (!s.subjectName) return { classId, sectionId, warning: null };
  const subjectId = refs.subjectByName.get(s.subjectName.toLowerCase());
  if (!subjectId) return { classId, sectionId, warning: `Subject "${s.subjectName}" was not found, so no subject was assigned` };
  if (!refs.currentYearId) return { classId, sectionId, warning: 'The school has no session yet, so no subject was assigned' };
  return { classId, sectionId, subjectId, warning: null };
}

export async function importStaff(schoolId: string, staffList: any[], actor?: ImportActor) {
  const tracer = getActiveBulkImportTracer();
  const client = tracer ? await tracer.acquireClient(pool) : await pool.connect();
  const skippedRows: RowNote[] = [];
  const warnings: RowNote[] = [];
  let created = 0;

  const makeNote = (rowNo: number, s: CleanRow, message: string): RowNote => ({
    row: rowNo,
    employee_code: s.code,
    name: `${s.firstName} ${s.lastName}`.trim(),
    message,
  });

  try {
    await client.query('BEGIN');
    const first = async (sql: string, params: any[]) => (await client.query(sql, params)).rows[0];

    const school = await first('SELECT code FROM schools WHERE id = $1 LIMIT 1', [schoolId]);
    if (!school) {
      const err: any = new Error('School not found.');
      err.statusCode = 404;
      throw err;
    }
    const schoolCode: string = school.code || 'school';

    // 1. Parse & validate all rows in memory
    const parsedRows: Array<{ rowNo: number; s: CleanRow; identifier: string; rowWarnings: string[] }> = [];
    for (const [index, raw] of staffList.entries()) {
      const { value: s, errors, warnings: rowWarnings } = readStaffRow(raw ?? {});
      const rowNo = Number(raw?.csv_row) || index + 1;
      if (errors.length) {
        skippedRows.push(makeNote(rowNo, s, errors.join('. ')));
        continue;
      }
      parsedRows.push({
        rowNo,
        s,
        identifier: buildSamagraIdentifier(s.code, schoolCode, 'staff'),
        rowWarnings,
      });
    }

    if (parsedRows.length === 0) {
      await client.query('COMMIT');
      tracer?.setOutcomeCounts({ created: 0, skipped: skippedRows.length });
      return { success: true, total: staffList.length, created: 0, skipped: skippedRows.length, skippedRows, warnings };
    }

    // 2. Pre-fetch all reference & collision data in batch (ZERO SELECTs inside row loops)
    const rolesRes = await client.query(`SELECT name, id FROM roles WHERE name IN ('ADMIN', 'TEACHER')`);
    const classesRes = await client.query('SELECT id, LOWER(TRIM(name)) AS key FROM classes WHERE school_id = $1', [schoolId]);
    const sectionsRes = await client.query(
      'SELECT sec.id, sec.class_id, LOWER(TRIM(sec.name)) AS key FROM sections sec JOIN classes c ON c.id = sec.class_id WHERE c.school_id = $1',
      [schoolId]
    );
    const subjectsRes = await client.query('SELECT id, LOWER(TRIM(name)) AS key FROM subjects WHERE school_id = $1', [schoolId]);
    const yearRes = await client.query('SELECT id FROM academic_years WHERE school_id = $1 ORDER BY is_current DESC LIMIT 1', [schoolId]);

    const refs: StaffRefMaps = {
      roleIds: new Map(rolesRes.rows.map((r: any) => [r.name, r.id])),
      classByName: new Map(classesRes.rows.map((r: any) => [r.key, r.id])),
      sectionByClassAndName: new Map(sectionsRes.rows.map((r: any) => [`${r.class_id}|${r.key}`, r.id])),
      subjectByName: new Map(subjectsRes.rows.map((r: any) => [r.key, r.id])),
      currentYearId: yearRes.rows[0]?.id ?? null,
    };

    const allIdentifiers = [...new Set(parsedRows.flatMap((r) => [r.identifier.toLowerCase(), r.s.code.toLowerCase()]))];
    const allCodes = [...new Set(parsedRows.map((r) => r.s.code.toLowerCase()))];
    const allEmails = [...new Set(parsedRows.map((r) => r.s.email).filter((e): e is string => !!e))];
    const allPhones = [...new Set(parsedRows.map((r) => r.s.phone).filter((p): p is string => !!p))];

    const existingSchoolRes = await client.query(
      `SELECT LOWER(TRIM(u.identifier)) AS identifier,
              LOWER(TRIM(sp.employee_code)) AS employee_code,
              LOWER(TRIM(u.email)) AS email
         FROM users u
         LEFT JOIN staff_profiles sp ON sp.user_id = u.id
        WHERE u.school_id = $1
          AND (
            LOWER(TRIM(u.identifier)) = ANY($2::text[])
            OR LOWER(TRIM(sp.employee_code)) = ANY($3::text[])
            OR ($4::text[] IS NOT NULL AND u.email IS NOT NULL AND LOWER(TRIM(u.email)) = ANY($4::text[]))
          )`,
      [schoolId, allIdentifiers, allCodes, allEmails.length ? allEmails : null]
    );
    const existingPhoneRes = allPhones.length
      ? await client.query('SELECT phone FROM users WHERE phone = ANY($1::text[])', [allPhones])
      : { rows: [] as any[] };
    const existingEmailRes = allEmails.length
      ? await client.query('SELECT LOWER(TRIM(email)) AS email FROM users WHERE LOWER(TRIM(email)) = ANY($1::text[])', [allEmails])
      : { rows: [] as any[] };

    const existingIdentifiers = new Set<string>();
    const existingCodes = new Set<string>();
    const existingSchoolEmails = new Set<string>();
    for (const r of existingSchoolRes.rows) {
      if (r.identifier) existingIdentifiers.add(r.identifier);
      if (r.employee_code) existingCodes.add(r.employee_code);
      if (r.email) existingSchoolEmails.add(r.email);
    }
    const takenPhones = new Set<string>(existingPhoneRes.rows.map((r: any) => String(r.phone)));
    const takenEmails = new Set<string>(existingEmailRes.rows.map((r: any) => String(r.email)));

    // 3. Deduplicate & resolve loginPhone / loginEmail in memory
    const toInsert: PreparedStaffRow[] = [];
    const seenBatchIdentifiers = new Set<string>();
    const seenBatchCodes = new Set<string>();
    const seenBatchEmails = new Set<string>();
    const seenBatchPhones = new Set<string>();

    for (const item of parsedRows) {
      const { rowNo, s, identifier, rowWarnings } = item;
      const idKey = identifier.toLowerCase();
      const codeKey = s.code.toLowerCase();
      const emailKey = s.email;

      const codeDup =
        existingIdentifiers.has(idKey) ||
        existingIdentifiers.has(codeKey) ||
        existingCodes.has(codeKey) ||
        seenBatchIdentifiers.has(idKey) ||
        seenBatchCodes.has(codeKey);
      const emailDup = !!emailKey && (existingSchoolEmails.has(emailKey) || seenBatchEmails.has(emailKey));

      if (codeDup) {
        skippedRows.push(makeNote(rowNo, s, `Employee code ${s.code} already exists in this school`));
        continue;
      }
      if (emailDup) {
        skippedRows.push(makeNote(rowNo, s, `Email ${s.email} is already used in this school`));
        continue;
      }

      let loginPhone = s.phone;
      if (loginPhone) {
        if (takenPhones.has(loginPhone) || seenBatchPhones.has(loginPhone)) {
          loginPhone = null;
        } else {
          seenBatchPhones.add(loginPhone);
        }
      }

      let loginEmail = s.email;
      if (loginEmail) {
        if (takenEmails.has(loginEmail) || seenBatchEmails.has(loginEmail)) {
          loginEmail = null;
          rowWarnings.push(`Email ${s.email} is used by another account, so it was not saved`);
        } else {
          seenBatchEmails.add(loginEmail);
        }
      }

      seenBatchIdentifiers.add(idKey);
      seenBatchCodes.add(codeKey);
      toInsert.push({ rowNo, s, identifier, loginEmail, loginPhone, rowWarnings });
    }

    // 4. Pre-compute unique BCrypt password hashes once per distinct password
    const passwordHashCache = new Map<string, string>();
    for (const row of toInsert) {
      const pw = row.s.password;
      if (!passwordHashCache.has(pw)) {
        const hash = tracer
          ? await tracer.measureBcrypt(() => bcrypt.hash(pw, BCRYPT_SALT_ROUNDS), 'staff_password')
          : await bcrypt.hash(pw, BCRYPT_SALT_ROUNDS);
        passwordHashCache.set(pw, hash);
      } else {
        tracer?.recordBcryptCacheHit();
      }
    }

    const defaultJoiningDate = new Date().toISOString().split('T')[0];

    const insertSingleWithSavepoint = async (row: PreparedStaffRow) => {
      tracer?.startRow(row.rowNo);
      await client.query('SAVEPOINT staff_row');
      try {
        const hash = passwordHashCache.get(row.s.password)!;
        const user = await first(
          `INSERT INTO users (school_id, identifier, email, phone, password_hash, is_active)
           VALUES ($1, $2, $3, $4, $5, TRUE) RETURNING id`,
          [schoolId, row.identifier, row.loginEmail, row.loginPhone, hash]
        );
        const roleId = refs.roleIds.get(row.s.role);
        if (roleId) {
          await client.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [user.id, roleId]);
        }
        const staff = await first(
          `INSERT INTO staff_profiles (
             school_id, user_id, employee_code, first_name, last_name, gender, date_of_birth, blood_group,
             qualification, joining_date, phone, emergency_phone, department, designation,
             bank_account_no, bank_ifsc, is_active
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, TRUE)
           RETURNING id`,
          [
            schoolId, user.id, row.s.code, row.s.firstName, row.s.lastName, row.s.gender, row.s.birthDate, row.s.bloodGroup,
            row.s.qualification, row.s.joiningDate ?? defaultJoiningDate, row.s.phone, row.s.emergencyPhone,
            row.s.department, row.s.designation, row.s.bankAccount, row.s.ifsc,
          ]
        );
        await saveStaffDetails(client, staff.id, row.s.details);
        if (actor) {
          for (const [field, newValue] of [['bank_account_no', row.s.bankAccount], ['bank_ifsc', row.s.ifsc]] as const) {
            if (!newValue) continue;
            await logActivity(client, { schoolId, userId: actor.userId, identifier: actor.identifier }, {
              action: 'BANK_UPDATE', entity: 'staff', staffId: staff.id, field, oldValue: null, newValue, details: { source: 'STAFF_UPLOAD' },
            });
          }
        }
        const resolved = resolveAssignmentWarning(refs, row.s);
        if (resolved.classId && resolved.sectionId && row.s.isClassTeacher) {
          await client.query(
            `DELETE FROM staff_assignments WHERE class_id = $1 AND section_id = $2 AND assignment_type = 'CLASS_TEACHER'`,
            [resolved.classId, resolved.sectionId]
          );
          await client.query(
            `INSERT INTO staff_assignments (staff_id, class_id, section_id, assignment_type) VALUES ($1, $2, $3, 'CLASS_TEACHER')`,
            [staff.id, resolved.classId, resolved.sectionId]
          );
        }
        if (resolved.classId && resolved.sectionId && resolved.subjectId && refs.currentYearId) {
          await client.query('INSERT INTO class_subjects (class_id, subject_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [resolved.classId, resolved.subjectId]);
          await client.query(
            'DELETE FROM teacher_subject_allocations WHERE class_id = $1 AND section_id = $2 AND subject_id = $3',
            [resolved.classId, resolved.sectionId, resolved.subjectId]
          );
          await client.query(
            `INSERT INTO teacher_subject_allocations (staff_id, class_id, section_id, subject_id, academic_year_id) VALUES ($1, $2, $3, $4, $5)`,
            [staff.id, resolved.classId, resolved.sectionId, resolved.subjectId, refs.currentYearId]
          );
        }
        if (resolved.warning) row.rowWarnings.push(resolved.warning);
        await client.query('RELEASE SAVEPOINT staff_row');
        created++;
        for (const w of row.rowWarnings) warnings.push(makeNote(row.rowNo, row.s, w));
        tracer?.endRow(row.rowNo);
      } catch (e: any) {
        if (!/^(22|23)/.test(String(e?.code ?? ''))) {
          tracer?.recordError(e, { row_index: row.rowNo, phase: 'staff_row' });
          throw e;
        }
        await client.query('ROLLBACK TO SAVEPOINT staff_row');
        tracer?.recordError(e, { row_index: row.rowNo, phase: 'staff_row_skipped' });
        skippedRows.push(makeNote(row.rowNo, row.s, e.code === '23505' ? 'This login, phone or email is already in use' : 'A value in this row could not be saved'));
        tracer?.endRow(row.rowNo);
      }
    };

    // 5. Fast-path chunked multi-row writes with dynamic RETURNING ID mapping
    for (const chunk of chunkArray(toInsert, 250)) {
      await client.query('SAVEPOINT staff_chunk');
      const chunkCreatedBefore = created;
      const chunkWarningsBefore = warnings.length;
      try {
        // 5a. Batch INSERT users
        const userParams: unknown[] = [];
        for (const row of chunk) {
          userParams.push(schoolId, row.identifier, row.loginEmail, row.loginPhone, passwordHashCache.get(row.s.password)!);
        }
        const usersRes = await client.query(
          `INSERT INTO users (school_id, identifier, email, phone, password_hash, is_active)
           SELECT v.school_id, v.identifier, v.email, v.phone, v.password_hash, TRUE
             FROM (VALUES ${buildMultiRowValues(chunk.length, 5, ['::uuid', '', '', '', ''])})
               AS v(school_id, identifier, email, phone, password_hash)
           RETURNING id, identifier`,
          userParams
        );
        const userIdByIdentifier = new Map<string, string>(
          usersRes.rows.map((r: any) => [String(r.identifier).toLowerCase(), r.id])
        );

        // 5b. Batch INSERT user_roles
        const rolePairs: Array<[string, string]> = [];
        for (const row of chunk) {
          const userId = userIdByIdentifier.get(row.identifier.toLowerCase());
          const roleId = refs.roleIds.get(row.s.role);
          if (userId && roleId) rolePairs.push([userId, roleId]);
        }
        if (rolePairs.length > 0) {
          const roleParams: unknown[] = [];
          for (const [uid, rid] of rolePairs) roleParams.push(uid, rid);
          await client.query(
            `INSERT INTO user_roles (user_id, role_id)
             VALUES ${buildMultiRowValues(rolePairs.length, 2, ['::uuid', '::uuid'])}
             ON CONFLICT DO NOTHING`,
            roleParams
          );
        }

        // 5c. Batch INSERT staff_profiles
        const profileParams: unknown[] = [];
        for (const row of chunk) {
          const userId = userIdByIdentifier.get(row.identifier.toLowerCase())!;
          profileParams.push(
            schoolId, userId, row.s.code, row.s.firstName, row.s.lastName, row.s.gender,
            row.s.birthDate, row.s.bloodGroup, row.s.qualification,
            row.s.joiningDate ?? defaultJoiningDate, row.s.phone, row.s.emergencyPhone,
            row.s.department, row.s.designation, row.s.bankAccount, row.s.ifsc
          );
        }
        const staffRes = await client.query(
          `INSERT INTO staff_profiles (
             school_id, user_id, employee_code, first_name, last_name, gender, date_of_birth, blood_group,
             qualification, joining_date, phone, emergency_phone, department, designation,
             bank_account_no, bank_ifsc, is_active
           )
           SELECT v.school_id, v.user_id, v.employee_code, v.first_name, v.last_name, v.gender,
                  v.date_of_birth, v.blood_group, v.qualification, v.joining_date, v.phone,
                  v.emergency_phone, v.department, v.designation, v.bank_account_no, v.bank_ifsc, TRUE
             FROM (VALUES ${buildMultiRowValues(chunk.length, 16, [
               '::uuid', '::uuid', '', '', '', '', '::date', '', '', '::date', '', '', '', '', '', '',
             ])}) AS v(
               school_id, user_id, employee_code, first_name, last_name, gender, date_of_birth, blood_group,
               qualification, joining_date, phone, emergency_phone, department, designation,
               bank_account_no, bank_ifsc
             )
           RETURNING id, employee_code`,
          profileParams
        );
        const staffIdByCode = new Map<string, string>(
          staffRes.rows.map((r: any) => [String(r.employee_code).toLowerCase(), r.id])
        );

        // 5d. Child tables: staff_details, activity log, and batched class/subject assignments
        const classTeacherBySection = new Map<string, { staffId: string; classId: string; sectionId: string }>();
        const subjectAllocByKey = new Map<string, { staffId: string; classId: string; sectionId: string; subjectId: string }>();
        const classSubjectPairs = new Map<string, [string, string]>();

        for (const row of chunk) {
          tracer?.startRow(row.rowNo);
          const staffId = staffIdByCode.get(row.s.code.toLowerCase())!;
          await saveStaffDetails(client, staffId, row.s.details);
          if (actor) {
            for (const [field, newValue] of [['bank_account_no', row.s.bankAccount], ['bank_ifsc', row.s.ifsc]] as const) {
              if (!newValue) continue;
              await logActivity(client, { schoolId, userId: actor.userId, identifier: actor.identifier }, {
                action: 'BANK_UPDATE', entity: 'staff', staffId, field, oldValue: null, newValue, details: { source: 'STAFF_UPLOAD' },
              });
            }
          }
          const resolved = resolveAssignmentWarning(refs, row.s);
          if (resolved.classId && resolved.sectionId && row.s.isClassTeacher) {
            classTeacherBySection.set(`${resolved.classId}|${resolved.sectionId}`, {
              staffId, classId: resolved.classId, sectionId: resolved.sectionId,
            });
          }
          if (resolved.classId && resolved.sectionId && resolved.subjectId && refs.currentYearId) {
            classSubjectPairs.set(`${resolved.classId}|${resolved.subjectId}`, [resolved.classId, resolved.subjectId]);
            subjectAllocByKey.set(`${resolved.classId}|${resolved.sectionId}|${resolved.subjectId}`, {
              staffId, classId: resolved.classId, sectionId: resolved.sectionId, subjectId: resolved.subjectId,
            });
          }
          if (resolved.warning) row.rowWarnings.push(resolved.warning);
          created++;
          for (const w of row.rowWarnings) warnings.push(makeNote(row.rowNo, row.s, w));
          tracer?.endRow(row.rowNo);
        }

        if (classTeacherBySection.size > 0) {
          const items = [...classTeacherBySection.values()];
          await client.query(
            `DELETE FROM staff_assignments sa
              USING UNNEST($1::uuid[], $2::uuid[]) AS t(class_id, section_id)
              WHERE sa.class_id = t.class_id AND sa.section_id = t.section_id AND sa.assignment_type = 'CLASS_TEACHER'`,
            [items.map((x) => x.classId), items.map((x) => x.sectionId)]
          );
          const params: unknown[] = [];
          for (const x of items) params.push(x.staffId, x.classId, x.sectionId);
          await client.query(
            `INSERT INTO staff_assignments (staff_id, class_id, section_id, assignment_type)
             SELECT v.staff_id, v.class_id, v.section_id, 'CLASS_TEACHER'
               FROM (VALUES ${buildMultiRowValues(items.length, 3, ['::uuid', '::uuid', '::uuid'])})
                 AS v(staff_id, class_id, section_id)`,
            params
          );
        }

        if (classSubjectPairs.size > 0) {
          const pairs = [...classSubjectPairs.values()];
          const params: unknown[] = [];
          for (const [cid, sid] of pairs) params.push(cid, sid);
          await client.query(
            `INSERT INTO class_subjects (class_id, subject_id)
             VALUES ${buildMultiRowValues(pairs.length, 2, ['::uuid', '::uuid'])}
             ON CONFLICT DO NOTHING`,
            params
          );
        }

        if (subjectAllocByKey.size > 0 && refs.currentYearId) {
          const items = [...subjectAllocByKey.values()];
          await client.query(
            `DELETE FROM teacher_subject_allocations tsa
              USING UNNEST($1::uuid[], $2::uuid[], $3::uuid[]) AS t(class_id, section_id, subject_id)
              WHERE tsa.class_id = t.class_id AND tsa.section_id = t.section_id AND tsa.subject_id = t.subject_id`,
            [items.map((x) => x.classId), items.map((x) => x.sectionId), items.map((x) => x.subjectId)]
          );
          const params: unknown[] = [];
          for (const x of items) params.push(x.staffId, x.classId, x.sectionId, x.subjectId, refs.currentYearId);
          await client.query(
            `INSERT INTO teacher_subject_allocations (staff_id, class_id, section_id, subject_id, academic_year_id)
             VALUES ${buildMultiRowValues(items.length, 5, ['::uuid', '::uuid', '::uuid', '::uuid', '::uuid'])}`,
            params
          );
        }

        await client.query('RELEASE SAVEPOINT staff_chunk');
      } catch (e: any) {
        if (!/^(22|23)/.test(String(e?.code ?? ''))) {
          tracer?.recordError(e, { row_index: chunk[0]?.rowNo ?? null, phase: 'staff_chunk' });
          throw e;
        }
        await client.query('ROLLBACK TO SAVEPOINT staff_chunk');
        created = chunkCreatedBefore;
        warnings.length = chunkWarningsBefore;
        for (const row of chunk) {
          await insertSingleWithSavepoint(row);
        }
      }
    }

    await client.query('COMMIT');
    tracer?.setOutcomeCounts({ created, skipped: skippedRows.length });
    return { success: true, total: staffList.length, created, skipped: skippedRows.length, skippedRows, warnings };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
