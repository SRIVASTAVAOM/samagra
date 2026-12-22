/**
 * Staff bulk upload (CSV). A row with a wrong value is left out and reported with the reason;
 * the other rows are saved. Staff who already exist are never changed.
 */
import bcrypt from 'bcrypt';
import { pool } from '../../config/db.config';
import { BCRYPT_SALT_ROUNDS } from '../../config/security.constants';
import { buildSamagraIdentifier } from '../../utils/identifier.util';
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

export async function importStaff(schoolId: string, staffList: any[], actor?: ImportActor) {
  const client = await pool.connect();
  const skippedRows: RowNote[] = [];
  const warnings: RowNote[] = [];
  let created = 0;
  try {
    await client.query('BEGIN');
    const first = async (sql: string, params: any[]) => (await client.query(sql, params)).rows[0];

    const school = await first('SELECT code FROM schools WHERE id = $1 LIMIT 1', [schoolId]);
    if (!school) {
      const err: any = new Error('School not found.');
      err.statusCode = 404;
      throw err;
    }
    const roleIds = new Map<string, string>(
      (await client.query(`SELECT name, id FROM roles WHERE name IN ('ADMIN', 'TEACHER')`)).rows.map((r: any) => [r.name, r.id])
    );

    for (const [index, raw] of staffList.entries()) {
      const { value: s, errors, warnings: rowWarnings } = readStaffRow(raw ?? {});
      const note = (message: string): RowNote => ({
        // Line number in the CSV file when sent, else the position in the list
        row: Number(raw?.csv_row) || index + 1,
        employee_code: s.code,
        name: `${s.firstName} ${s.lastName}`.trim(),
        message,
      });
      if (errors.length) { skippedRows.push(note(errors.join('. '))); continue; }

      const identifier = buildSamagraIdentifier(s.code, school.code || 'school', 'staff');
      // Same employee code, login or email inside THIS school
      const same = await first(
        `SELECT LOWER(TRIM(u.email)) = $4 AND LOWER(TRIM(sp.employee_code)) IS DISTINCT FROM LOWER($3) AS by_email
           FROM users u LEFT JOIN staff_profiles sp ON sp.user_id = u.id
          WHERE u.school_id = $1
            AND (LOWER(TRIM(u.identifier)) IN (LOWER($2), LOWER($3))
                 OR LOWER(TRIM(sp.employee_code)) = LOWER($3)
                 OR ($4::text IS NOT NULL AND LOWER(TRIM(u.email)) = $4))
          LIMIT 1`,
        [schoolId, identifier, s.code, s.email]
      );
      if (same) {
        skippedRows.push(note(same.by_email ? `Email ${s.email} is already used in this school` : `Employee code ${s.code} already exists in this school`));
        continue;
      }

      // Login phone and email are unique across the platform; the phone still stays on the staff profile
      let loginPhone = s.phone;
      if (loginPhone && await first('SELECT id FROM users WHERE phone = $1 LIMIT 1', [loginPhone])) loginPhone = null;
      let loginEmail = s.email;
      if (loginEmail && await first('SELECT id FROM users WHERE LOWER(TRIM(email)) = $1 LIMIT 1', [loginEmail])) {
        loginEmail = null;
        rowWarnings.push(`Email ${s.email} is used by another account, so it was not saved`);
      }

      await client.query('SAVEPOINT staff_row');
      try {
        const hash = await bcrypt.hash(s.password, BCRYPT_SALT_ROUNDS);
        const user = await first(
          `INSERT INTO users (school_id, identifier, email, phone, password_hash, is_active)
           VALUES ($1, $2, $3, $4, $5, TRUE) RETURNING id`,
          [schoolId, identifier, loginEmail, loginPhone, hash]
        );
        const roleId = roleIds.get(s.role);
        if (roleId) await client.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [user.id, roleId]);

        const staff = await first(
          `INSERT INTO staff_profiles (
             school_id, user_id, employee_code, first_name, last_name, gender, date_of_birth, blood_group,
             qualification, joining_date, phone, emergency_phone, department, designation,
             bank_account_no, bank_ifsc, is_active
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, TRUE)
           RETURNING id`,
          [
            schoolId, user.id, s.code, s.firstName, s.lastName, s.gender, s.birthDate, s.bloodGroup,
            s.qualification, s.joiningDate ?? new Date().toISOString().split('T')[0], s.phone, s.emergencyPhone, s.department, s.designation,
            s.bankAccount, s.ifsc,
          ]
        );
        await saveStaffDetails(client, staff.id, s.details);

        // Bank details show in the Payroll activity log, like changes made on the Payroll screen
        if (actor) {
          for (const [field, newValue] of [['bank_account_no', s.bankAccount], ['bank_ifsc', s.ifsc]] as const) {
            if (!newValue) continue;
            await logActivity(client, { schoolId, userId: actor.userId, identifier: actor.identifier }, {
              action: 'BANK_UPDATE', entity: 'staff', staffId: staff.id, field, oldValue: null, newValue, details: { source: 'STAFF_UPLOAD' },
            });
          }
        }

        const classProblem = await assignClass(client, schoolId, staff.id, s);
        if (classProblem) rowWarnings.push(classProblem);
        await client.query('RELEASE SAVEPOINT staff_row');
        created++;
        for (const w of rowWarnings) warnings.push(note(w));
      } catch (e: any) {
        // A value the database refused concerns this row only; anything else stops the upload
        if (!/^(22|23)/.test(String(e?.code ?? ''))) throw e;
        await client.query('ROLLBACK TO SAVEPOINT staff_row');
        skippedRows.push(note(e.code === '23505' ? 'This login, phone or email is already in use' : 'A value in this row could not be saved'));
      }
    }

    await client.query('COMMIT');
    return { success: true, total: staffList.length, created, skipped: skippedRows.length, skippedRows, warnings };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/** Sets class teacher and subject teacher. Returns what could not be assigned, or null. */
async function assignClass(client: { query: (q: string, p: any[]) => Promise<any> }, schoolId: string, staffId: string, s: CleanRow): Promise<string | null> {
  if (!s.className && !s.sectionName) {
    return s.subjectName || s.isClassTeacher ? 'Class and section are blank, so no class or subject was assigned' : null;
  }
  if (!s.className || !s.sectionName) return 'Both class and section are needed, so no class was assigned';
  const first = async (sql: string, params: any[]) => (await client.query(sql, params)).rows[0];

  const cls = await first('SELECT id FROM classes WHERE school_id = $1 AND LOWER(TRIM(name)) = LOWER($2) LIMIT 1', [schoolId, s.className]);
  if (!cls) return `Class "${s.className}" was not found, so no class was assigned`;
  const sec = await first('SELECT id FROM sections WHERE class_id = $1 AND LOWER(TRIM(name)) = LOWER($2) LIMIT 1', [cls.id, s.sectionName]);
  if (!sec) return `Section "${s.sectionName}" was not found in class "${s.className}", so no class was assigned`;

  if (s.isClassTeacher) {
    await client.query(`DELETE FROM staff_assignments WHERE class_id = $1 AND section_id = $2 AND assignment_type = 'CLASS_TEACHER'`, [cls.id, sec.id]);
    await client.query(
      `INSERT INTO staff_assignments (staff_id, class_id, section_id, assignment_type) VALUES ($1, $2, $3, 'CLASS_TEACHER')`,
      [staffId, cls.id, sec.id]
    );
  }
  if (!s.subjectName) return null;

  const subject = await first('SELECT id FROM subjects WHERE school_id = $1 AND LOWER(TRIM(name)) = LOWER($2) LIMIT 1', [schoolId, s.subjectName]);
  if (!subject) return `Subject "${s.subjectName}" was not found, so no subject was assigned`;
  const year = await first('SELECT id FROM academic_years WHERE school_id = $1 ORDER BY is_current DESC LIMIT 1', [schoolId]);
  if (!year) return 'The school has no session yet, so no subject was assigned';

  await client.query('INSERT INTO class_subjects (class_id, subject_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [cls.id, subject.id]);
  await client.query('DELETE FROM teacher_subject_allocations WHERE class_id = $1 AND section_id = $2 AND subject_id = $3', [cls.id, sec.id, subject.id]);
  await client.query(
    `INSERT INTO teacher_subject_allocations (staff_id, class_id, section_id, subject_id, academic_year_id) VALUES ($1, $2, $3, $4, $5)`,
    [staffId, cls.id, sec.id, subject.id, year.id]
  );
  return null;
}
