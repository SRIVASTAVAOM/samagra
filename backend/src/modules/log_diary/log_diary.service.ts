import { TokenPayload } from '../../types/auth.types';
import {
  LogDiaryRepository,
  LogDiaryVisibility,
} from './log_diary.repository';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function httpError(statusCode: number, message: string) {
  const err: any = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function isAdminUser(user: TokenPayload): boolean {
  return user.roles.includes('ADMIN') || user.roles.includes('SUPER_ADMIN');
}

function isTeacherUser(user: TokenPayload): boolean {
  return !isAdminUser(user) && user.roles.includes('TEACHER');
}

function isStudentOrParentUser(user: TokenPayload): boolean {
  const roles = user.roles as string[];
  return !isAdminUser(user) && !isTeacherUser(user) && (roles.includes('STUDENT') || roles.includes('PARENT'));
}

function assertUuid(val: unknown, label: string): string {
  if (typeof val !== 'string' || !UUID_REGEX.test(val.trim())) {
    throw httpError(400, `Valid ${label} is required`);
  }
  return val.trim();
}

function parseOptionalUuid(val: unknown, label: string): string | null | undefined {
  if (val === undefined) return undefined;
  if (val === null || val === '') return null;
  if (typeof val !== 'string' || !UUID_REGEX.test(val.trim())) {
    throw httpError(400, `Invalid ${label}`);
  }
  return val.trim();
}

function parseOptionalDate(val: unknown, label: string): string | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val !== 'string' || !DATE_REGEX.test(val.trim())) {
    throw httpError(400, `${label} must be in YYYY-MM-DD format`);
  }
  return val.trim();
}

function parseOptionalText(val: unknown): string | null | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null;
  const trimmed = String(val).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseVisibility(val: unknown, defaultVal?: LogDiaryVisibility): LogDiaryVisibility | undefined {
  if (val === undefined || val === null || val === '') return defaultVal;
  const v = String(val).trim().toUpperCase();
  if (v !== 'ALL' && v !== 'STAFF_ONLY') {
    throw httpError(400, 'visibility must be ALL or STAFF_ONLY');
  }
  return v as LogDiaryVisibility;
}

function parsePeriodNumber(val: unknown): number | null | undefined {
  if (val === undefined) return undefined;
  if (val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isInteger(n) || n < 1 || n > 20) {
    throw httpError(400, 'period_number must be an integer between 1 and 20');
  }
  return n;
}

export class LogDiaryService {
  static async listEntries(user: TokenPayload, query: Record<string, unknown>) {
    if (!user.schoolId) {
      throw httpError(400, 'Valid schoolId is required');
    }

    const page = query.page ? Math.max(1, Number(query.page) || 1) : 1;
    const limit = query.limit ? Math.min(100, Math.max(1, Number(query.limit) || 25)) : 25;
    const allSessions = query.all_sessions === 'true' || query.all_sessions === true;
    const sessionId = parseOptionalUuid(query.session_id, 'session_id');
    const logDate = parseOptionalDate(query.log_date, 'log_date');
    const fromDate = parseOptionalDate(query.from_date, 'from_date');
    const toDate = parseOptionalDate(query.to_date, 'to_date');
    const subjectId = parseOptionalUuid(query.subject_id, 'subject_id') ?? undefined;
    const teacherId = parseOptionalUuid(query.teacher_id, 'teacher_id') ?? undefined;

    if (isStudentOrParentUser(user)) {
      if (query.visibility && String(query.visibility).trim().toUpperCase() === 'STAFF_ONLY') {
        throw httpError(403, 'Forbidden: Students cannot view staff-only log diary entries');
      }

      let classId = user.classId || null;
      let sectionId = user.sectionId || null;
      if (!classId) {
        const profileScope = await LogDiaryRepository.getStudentClassSection(user.userId, user.schoolId);
        classId = profileScope.classId;
        sectionId = profileScope.sectionId;
      }
      if (!classId) {
        return { entries: [], total: 0, page, limit };
      }

      return LogDiaryRepository.listEntries({
        schoolId: user.schoolId,
        sessionId,
        allSessions,
        logDate,
        fromDate,
        toDate,
        classId,
        sectionId,
        includeNullSection: true,
        subjectId,
        visibility: 'ALL',
        page,
        limit,
      });
    }

    const classId = parseOptionalUuid(query.class_id, 'class_id') ?? undefined;
    const sectionId = parseOptionalUuid(query.section_id, 'section_id') ?? undefined;
    const visibility = parseVisibility(query.visibility);

    return LogDiaryRepository.listEntries({
      schoolId: user.schoolId,
      sessionId,
      allSessions,
      logDate,
      fromDate,
      toDate,
      classId,
      sectionId,
      subjectId,
      teacherId,
      visibility,
      page,
      limit,
    });
  }

  static async getDailySummary(user: TokenPayload, query: Record<string, unknown>) {
    if (!user.schoolId) {
      throw httpError(400, 'Valid schoolId is required');
    }
    if (isStudentOrParentUser(user)) {
      throw httpError(403, 'Forbidden: Students cannot access log diary summary');
    }

    const logDate = parseOptionalDate(query.log_date, 'log_date') || todayISO();
    const sessionId = parseOptionalUuid(query.session_id, 'session_id');
    return LogDiaryRepository.getDailySummary(user.schoolId, logDate, sessionId);
  }

  static async createEntry(user: TokenPayload, body: Record<string, unknown>) {
    if (!user.schoolId) {
      throw httpError(400, 'Valid schoolId is required');
    }
    if (isStudentOrParentUser(user)) {
      throw httpError(403, 'Forbidden: Students cannot create log diary entries');
    }
    if (!isAdminUser(user) && !isTeacherUser(user)) {
      throw httpError(403, 'Forbidden: Insufficient permissions to create log diary entries');
    }

    const classId = assertUuid(body.class_id, 'class_id');
    const topicRaw = typeof body.topic_taught === 'string' ? body.topic_taught.trim() : '';
    if (!topicRaw) {
      throw httpError(400, 'topic_taught is required');
    }
    if (topicRaw.length > 255) {
      throw httpError(400, 'topic_taught must be 255 characters or fewer');
    }

    const sectionId = parseOptionalUuid(body.section_id, 'section_id');
    const subjectId = parseOptionalUuid(body.subject_id, 'subject_id');
    const sessionId = parseOptionalUuid(body.session_id, 'session_id');
    const logDate = parseOptionalDate(body.log_date, 'log_date') || todayISO();
    const periodNumber = parsePeriodNumber(body.period_number);
    const visibility = parseVisibility(body.visibility, 'ALL')!;

    let teacherId: string | null = user.userId;
    if (isAdminUser(user) && body.teacher_id !== undefined) {
      teacherId = parseOptionalUuid(body.teacher_id, 'teacher_id') ?? null;
    }

    if (!(await LogDiaryRepository.classBelongsToSchool(classId, user.schoolId))) {
      throw httpError(400, 'Class not found for this school');
    }
    if (sectionId && !(await LogDiaryRepository.sectionBelongsToClass(sectionId, classId))) {
      throw httpError(400, 'Section does not belong to the selected class');
    }
    if (subjectId && !(await LogDiaryRepository.subjectBelongsToSchool(subjectId, user.schoolId))) {
      throw httpError(400, 'Subject not found for this school');
    }
    if (teacherId && !(await LogDiaryRepository.userBelongsToSchool(teacherId, user.schoolId))) {
      throw httpError(400, 'Teacher not found for this school');
    }

    return LogDiaryRepository.createEntry({
      schoolId: user.schoolId,
      sessionId,
      logDate,
      classId,
      sectionId,
      subjectId,
      teacherId,
      periodNumber,
      topicTaught: topicRaw,
      classwork: parseOptionalText(body.classwork),
      homework: parseOptionalText(body.homework),
      remarks: parseOptionalText(body.remarks),
      attachmentUrl: parseOptionalText(body.attachment_url),
      visibility,
      createdBy: user.userId,
    });
  }

  static async updateEntry(user: TokenPayload, rawId: string, body: Record<string, unknown>) {
    if (!user.schoolId) {
      throw httpError(400, 'Valid schoolId is required');
    }
    if (isStudentOrParentUser(user)) {
      throw httpError(403, 'Forbidden: Students cannot modify log diary entries');
    }
    if (!isAdminUser(user) && !isTeacherUser(user)) {
      throw httpError(403, 'Forbidden: Insufficient permissions to update log diary entries');
    }

    const id = assertUuid(rawId, 'entry id');
    const existing = await LogDiaryRepository.findById(id, user.schoolId);
    if (!existing) {
      throw httpError(404, 'Log diary entry not found');
    }

    if (isTeacherUser(user)) {
      const isOwner = existing.teacher_id === user.userId || existing.created_by === user.userId;
      if (!isOwner) {
        throw httpError(403, 'Forbidden: You can only edit your own log diary entries');
      }
    }

    let topicTaught: string | undefined;
    if (body.topic_taught !== undefined) {
      const trimmed = typeof body.topic_taught === 'string' ? body.topic_taught.trim() : '';
      if (!trimmed) {
        throw httpError(400, 'topic_taught cannot be empty');
      }
      if (trimmed.length > 255) {
        throw httpError(400, 'topic_taught must be 255 characters or fewer');
      }
      topicTaught = trimmed;
    }

    const nextClassId = body.class_id !== undefined ? assertUuid(body.class_id, 'class_id') : undefined;
    const effectiveClassId = nextClassId ?? existing.class_id;
    const nextSectionId = parseOptionalUuid(body.section_id, 'section_id');
    const nextSubjectId = parseOptionalUuid(body.subject_id, 'subject_id');
    const nextTeacherId = isAdminUser(user) ? parseOptionalUuid(body.teacher_id, 'teacher_id') : undefined;

    if (nextClassId && !(await LogDiaryRepository.classBelongsToSchool(nextClassId, user.schoolId))) {
      throw httpError(400, 'Class not found for this school');
    }
    if (nextSectionId && !(await LogDiaryRepository.sectionBelongsToClass(nextSectionId, effectiveClassId))) {
      throw httpError(400, 'Section does not belong to the selected class');
    }
    if (nextSubjectId && !(await LogDiaryRepository.subjectBelongsToSchool(nextSubjectId, user.schoolId))) {
      throw httpError(400, 'Subject not found for this school');
    }
    if (nextTeacherId && !(await LogDiaryRepository.userBelongsToSchool(nextTeacherId, user.schoolId))) {
      throw httpError(400, 'Teacher not found for this school');
    }

    return LogDiaryRepository.updateEntry(id, user.schoolId, {
      logDate: parseOptionalDate(body.log_date, 'log_date'),
      classId: nextClassId,
      sectionId: nextSectionId,
      subjectId: nextSubjectId,
      teacherId: nextTeacherId,
      periodNumber: parsePeriodNumber(body.period_number),
      topicTaught,
      classwork: parseOptionalText(body.classwork),
      homework: parseOptionalText(body.homework),
      remarks: parseOptionalText(body.remarks),
      attachmentUrl: parseOptionalText(body.attachment_url),
      visibility: parseVisibility(body.visibility),
      editNote: parseOptionalText(body.edit_note),
      updatedBy: user.userId,
    });
  }

  static async deleteEntry(user: TokenPayload, rawId: string) {
    if (!user.schoolId) {
      throw httpError(400, 'Valid schoolId is required');
    }
    if (isStudentOrParentUser(user)) {
      throw httpError(403, 'Forbidden: Students cannot delete log diary entries');
    }
    if (!isAdminUser(user) && !isTeacherUser(user)) {
      throw httpError(403, 'Forbidden: Insufficient permissions to delete log diary entries');
    }

    const id = assertUuid(rawId, 'entry id');
    const existing = await LogDiaryRepository.findById(id, user.schoolId);
    if (!existing) {
      throw httpError(404, 'Log diary entry not found');
    }

    if (isTeacherUser(user)) {
      const isOwner = existing.teacher_id === user.userId || existing.created_by === user.userId;
      if (!isOwner) {
        throw httpError(403, 'Forbidden: You can only delete your own log diary entries');
      }
    }

    await LogDiaryRepository.deleteEntry(id, user.schoolId);
    return { deleted: true, id };
  }
}
