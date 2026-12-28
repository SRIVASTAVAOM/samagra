import { pool } from '../../config/db.config';
import { TokenPayload } from '../../types/auth.types';
import { CloudinaryService } from '../../services/cloudinary.service';
import { HomeworkRepository, HomeworkAssignment } from './homework.repository';

const homeworkIdempotencyCache = new Map<string, { result: HomeworkAssignment; expiresAt: number }>();

export class HomeworkService {
  /**
   * Verifies teacher is allocated to class, section, and subject within their school.
   */
  static async verifyTeacherAllocation(
    staffId: string,
    schoolId: string,
    classId: string,
    sectionId: string,
    subjectId: string
  ): Promise<void> {
    const { rows } = await pool.query(
      `SELECT 1 FROM teacher_subject_allocations tsa
       JOIN classes c ON tsa.class_id = c.id
       WHERE tsa.staff_id = $1 AND tsa.class_id = $2 AND tsa.section_id = $3 AND tsa.subject_id = $4 AND c.school_id = $5
       UNION
       SELECT 1 FROM staff_assignments sa
       JOIN classes c ON sa.class_id = c.id
       WHERE sa.staff_id = $1 AND sa.class_id = $2 AND sa.section_id = $3 AND c.school_id = $5
       UNION
       SELECT 1 FROM timetable_slots ts
       JOIN classes c ON ts.class_id = c.id
       WHERE ts.teacher_id = $1 AND ts.class_id = $2 AND ts.section_id = $3 AND ts.subject_id = $4 AND ts.subject_id IS NOT NULL AND ts.school_id = c.school_id AND c.school_id = $5;`,
      [staffId, classId, sectionId, subjectId, schoolId]
    );

    if (rows.length === 0) {
      throw {
        statusCode: 403,
        message: 'Teachers can only assign homework for their allocated classes, sections, and subjects.',
      };
    }
  }

  private static async assertTeacherHomeworkScope(
    user: TokenPayload,
    homework: HomeworkAssignment
  ): Promise<void> {
    const isAdmin = user.roles.includes('ADMIN') || user.roles.includes('SUPER_ADMIN');
    if (isAdmin) return;
    if (!user.roles.includes('TEACHER')) return;

    if (!user.profileId) {
      throw new Error('PROFILE_NOT_FOUND');
    }

    if (homework.assigned_by_staff_id === user.profileId) return;

    const { rows } = await pool.query(
      `SELECT 1 FROM staff_assignments sa
       JOIN classes c ON sa.class_id = c.id
       WHERE sa.staff_id = $1 AND sa.class_id = $2 AND sa.section_id = $3 AND c.school_id = $4
       UNION
       SELECT 1 FROM teacher_subject_allocations tsa
       JOIN classes c ON tsa.class_id = c.id
       WHERE tsa.staff_id = $1 AND tsa.class_id = $2 AND tsa.section_id = $3 AND c.school_id = $4
       UNION
       SELECT 1 FROM timetable_slots ts
       JOIN classes c ON ts.class_id = c.id
       WHERE ts.teacher_id = $1 AND ts.class_id = $2 AND ts.section_id = $3 AND ts.school_id = c.school_id AND c.school_id = $4;`,
      [user.profileId, homework.class_id, homework.section_id, user.schoolId]
    );

    if (rows.length === 0) {
      throw {
        statusCode: 403,
        code: 'FORBIDDEN_SCOPE',
        message: 'Forbidden: Teachers can only access homework for their own or allocated classes and sections.',
      };
    }
  }

  static async createHomework(
    user: TokenPayload,
    data: {
      classId: string;
      sectionId: string;
      subjectId: string;
      title: string;
      description: string;
      assignedDate?: string;
      dueDate: string;
      s3AttachmentKey?: string;
      attachmentName?: string;
      idempotencyKey?: string;
    }
  ): Promise<HomeworkAssignment> {
    if (!user.roles.includes('TEACHER')) {
      throw { statusCode: 403, message: 'Only teachers can create homework assignments.' };
    }
    if (!user.profileId) {
      throw new Error('PROFILE_NOT_FOUND');
    }
    const staffId = user.profileId;

    // 1. In-memory idempotency check for fast network double-taps
    const now = Date.now();
    if (data.idempotencyKey) {
      const cached = homeworkIdempotencyCache.get(data.idempotencyKey);
      if (cached && cached.expiresAt > now) {
        return cached.result;
      }
    }

    // Validate due date
    const assigned = data.assignedDate ? new Date(data.assignedDate) : new Date();
    const due = new Date(data.dueDate);
    if (due.setHours(0, 0, 0, 0) < assigned.setHours(0, 0, 0, 0)) {
      throw { statusCode: 400, message: 'Homework due date cannot be earlier than assigned date.' };
    }

    await this.verifyTeacherAllocation(staffId, user.schoolId, data.classId, data.sectionId, data.subjectId);

    // 2. Database level idempotency check: check if identical homework was submitted within last 60 seconds
    const existingRecent = await pool.query(
      `SELECT * FROM homework_assignments
       WHERE school_id = $1 
         AND class_id = $2 
         AND section_id = $3 
         AND subject_id = $4 
         AND assigned_by_staff_id = $5 
         AND title = $6 
         AND due_date = $7::date 
         AND created_at >= NOW() - INTERVAL '60 seconds'
       ORDER BY created_at DESC 
       LIMIT 1;`,
      [
        user.schoolId,
        data.classId,
        data.sectionId,
        data.subjectId,
        staffId,
        data.title,
        data.dueDate,
      ]
    );

    if (existingRecent.rows.length > 0) {
      const existing = existingRecent.rows[0];
      if (data.idempotencyKey) {
        homeworkIdempotencyCache.set(data.idempotencyKey, {
          result: existing,
          expiresAt: now + 5 * 60 * 1000,
        });
      }
      return existing;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const homework = await HomeworkRepository.createHomework(
        {
          schoolId: user.schoolId,
          classId: data.classId,
          sectionId: data.sectionId,
          subjectId: data.subjectId,
          assignedByStaffId: staffId,
          title: data.title,
          description: data.description,
          assignedDate: data.assignedDate,
          dueDate: data.dueDate,
          s3AttachmentKey: data.s3AttachmentKey,
          attachmentName: data.attachmentName,
        },
        client
      );

      // Automatically emit an in-app notice and alert for all students in target class & section atomically
      const subjectResult = await client.query(
        `SELECT name FROM subjects WHERE id = $1;`,
        [data.subjectId]
      );
      const subjectName = subjectResult.rows[0]?.name || 'Subject';

      await client.query(
        `INSERT INTO notices (
          school_id, title, content, target_role,
          target_class_id, target_section_id, priority, channel, published_at
        ) VALUES ($1, $2, $3, 'STUDENT', $4, $5, 'URGENT', 'IN_APP', CURRENT_TIMESTAMP);`,
        [
          user.schoolId,
          `New Homework: ${subjectName} - ${data.title}`,
          `Due Date: ${data.dueDate}. ${data.description.substring(0, 140)}`,
          data.classId,
          data.sectionId,
        ]
      );

      await client.query('COMMIT');

      if (data.idempotencyKey) {
        homeworkIdempotencyCache.set(data.idempotencyKey, {
          result: homework,
          expiresAt: Date.now() + 5 * 60 * 1000,
        });
      }

      return homework;
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    } finally {
      client.release();
    }
  }

  static async getStudentMyClassHomework(user: TokenPayload): Promise<HomeworkAssignment[]> {
    if (!user.roles.includes('STUDENT')) {
      throw { statusCode: 403, message: 'Only students can access my-class homework.' };
    }
    if (!user.profileId) {
      throw new Error('PROFILE_NOT_FOUND');
    }

    const { rows } = await pool.query(
      `SELECT sp.current_class_id, sp.current_section_id, u.school_id
       FROM student_profiles sp
       JOIN users u ON sp.user_id = u.id
       WHERE sp.id = $1 AND u.school_id = $2;`,
      [user.profileId, user.schoolId]
    );

    if (rows.length === 0 || !rows[0].current_class_id || !rows[0].current_section_id) {
      throw { statusCode: 404, message: 'Student class/section assignment not found.' };
    }

    return await HomeworkRepository.getClassSectionHomework(
      rows[0].school_id,
      rows[0].current_class_id,
      rows[0].current_section_id,
      user.profileId
    );
  }

  static async getTeacherMyAssignedHomework(user: TokenPayload): Promise<HomeworkAssignment[]> {
    if (!user.roles.includes('TEACHER')) {
      throw { statusCode: 403, message: 'Only teachers can access my-assigned homework.' };
    }
    if (!user.profileId) {
      throw new Error('PROFILE_NOT_FOUND');
    }

    return await HomeworkRepository.getTeacherAssignedHomework(user.profileId, user.schoolId);
  }

  static async getClassSectionHomework(
    user: TokenPayload,
    classId: string,
    sectionId: string
  ): Promise<HomeworkAssignment[]> {
    if (!user.schoolId) {
      throw { statusCode: 403, message: 'Forbidden: School scope missing.' };
    }

    // If student, check class, section, and school match
    if (user.roles.includes('STUDENT')) {
      if (!user.profileId) {
        throw new Error('PROFILE_NOT_FOUND');
      }
      const { rows } = await pool.query(
        `SELECT sp.current_class_id, sp.current_section_id
         FROM student_profiles sp
         JOIN users u ON sp.user_id = u.id
         WHERE sp.id = $1 AND u.school_id = $2;`,
        [user.profileId, user.schoolId]
      );
      if (rows.length === 0 || rows[0].current_class_id !== classId || rows[0].current_section_id !== sectionId) {
        throw { statusCode: 403, message: 'Students can only view homework for their own class and section.' };
      }
      return await HomeworkRepository.getClassSectionHomework(
        user.schoolId,
        classId,
        sectionId,
        user.profileId
      );
    }

    // If teacher, check assignment within school
    if (user.roles.includes('TEACHER') && !user.roles.includes('ADMIN') && !user.roles.includes('SUPER_ADMIN')) {
      if (!user.profileId) {
        throw new Error('PROFILE_NOT_FOUND');
      }
      const { rows } = await pool.query(
        `SELECT 1 FROM staff_assignments sa
         JOIN classes c ON sa.class_id = c.id
         WHERE sa.staff_id = $1 AND sa.class_id = $2 AND sa.section_id = $3 AND c.school_id = $4
         UNION
         SELECT 1 FROM teacher_subject_allocations tsa
         JOIN classes c ON tsa.class_id = c.id
         WHERE tsa.staff_id = $1 AND tsa.class_id = $2 AND tsa.section_id = $3 AND c.school_id = $4
         UNION
         SELECT 1 FROM timetable_slots ts
         JOIN classes c ON ts.class_id = c.id
         WHERE ts.teacher_id = $1 AND ts.class_id = $2 AND ts.section_id = $3 AND ts.school_id = c.school_id AND c.school_id = $4;`,
        [user.profileId, classId, sectionId, user.schoolId]
      );
      if (rows.length === 0) {
        throw { statusCode: 403, message: 'Teachers can only view homework for their allocated classes and sections.' };
      }
    }

    return await HomeworkRepository.getClassSectionHomework(user.schoolId, classId, sectionId);
  }

  static async getHomeworkDetail(
    user: TokenPayload,
    id: string,
    targetStudentId?: string
  ): Promise<HomeworkAssignment> {
    const isStudent = user.roles.includes('STUDENT');
    const isPrivileged = user.roles.some((r) => ['TEACHER', 'ADMIN', 'SUPER_ADMIN'].includes(r));

    if (isStudent && !user.profileId) {
      throw new Error('PROFILE_NOT_FOUND');
    }

    // Security: STUDENT role always uses its own profileId, ignoring any targetStudentId query param
    const studentId = isStudent && !isPrivileged
      ? user.profileId!
      : (isPrivileged ? targetStudentId : user.profileId || undefined);

    const homework = await HomeworkRepository.getHomeworkById(id, studentId);
    if (!homework) {
      throw { statusCode: 404, message: 'Homework assignment not found.' };
    }

    // Tenant check
    if (!user.roles.includes('SUPER_ADMIN') && homework.school_id !== user.schoolId) {
      throw { statusCode: 403, message: 'Forbidden: Access denied to homework from another school.' };
    }

    // Scope check
    if (isStudent && !isPrivileged) {
      const { rows } = await pool.query(
        `SELECT current_class_id, current_section_id FROM student_profiles WHERE id = $1;`,
        [user.profileId]
      );
      if (rows.length === 0 || rows[0].current_class_id !== homework.class_id || rows[0].current_section_id !== homework.section_id) {
        throw { statusCode: 403, message: 'Unauthorized to view this homework assignment.' };
      }
    } else {
      await this.assertTeacherHomeworkScope(user, homework);
    }

    return homework;
  }

  static async setCompletionStatus(
    user: TokenPayload,
    homeworkId: string,
    status: 'COMPLETED' | 'PENDING',
    submission?: {
      submissionText?: string | null;
      submissionAttachmentKey?: string | null;
      submissionAttachmentName?: string | null;
    }
  ): Promise<{
    status: string;
    completed_at: string;
    submission_text: string | null;
    submission_attachment_key: string | null;
    submission_attachment_name: string | null;
    submitted_at: string | null;
  }> {
    if (!user.roles.includes('STUDENT')) {
      throw { statusCode: 403, message: 'Only students can track or submit homework.' };
    }
    if (!user.profileId) {
      throw new Error('PROFILE_NOT_FOUND');
    }

    const homework = await HomeworkRepository.getHomeworkById(homeworkId);
    if (!homework) {
      throw { statusCode: 404, message: 'Homework assignment not found.' };
    }

    // Tenant check
    if (!user.roles.includes('SUPER_ADMIN') && homework.school_id !== user.schoolId) {
      throw { statusCode: 403, message: 'Forbidden: Access denied to homework from another school.' };
    }

    // Verify student belongs to that class/section
    const { rows } = await pool.query(
      `SELECT current_class_id, current_section_id FROM student_profiles WHERE id = $1;`,
      [user.profileId]
    );
    if (rows.length === 0 || rows[0].current_class_id !== homework.class_id || rows[0].current_section_id !== homework.section_id) {
      throw { statusCode: 403, message: 'Student is not enrolled in this homework class and section.' };
    }

    return await HomeworkRepository.setCompletionStatus(homeworkId, user.profileId, status, submission);
  }

  static async getAttachmentDownloadUrl(
    user: TokenPayload,
    homeworkId: string,
    kind: 'assignment' | 'submission' = 'assignment',
    studentIdParam?: string
  ): Promise<{ downloadUrl: string; attachmentName: string; isMock: boolean }> {
    const isPrivileged = user.roles.some((r) => ['TEACHER', 'ADMIN', 'SUPER_ADMIN'].includes(r));
    // Security: STUDENT role ignores any studentId query param and always uses user.profileId
    const effectiveStudentId =
      kind === 'submission' && isPrivileged ? studentIdParam : undefined;

    const homework = await this.getHomeworkDetail(user, homeworkId, effectiveStudentId);
    const key =
      kind === 'submission' ? homework.submission_attachment_key : homework.s3_attachment_key;
    const name =
      kind === 'submission'
        ? homework.submission_attachment_name || 'submission_attachment'
        : homework.attachment_name || 'homework_attachment';

    if (!key) {
      throw { statusCode: 404, message: 'No attachment found for this homework assignment.' };
    }

    const { downloadUrl, isMock } = await CloudinaryService.generatePresignedDownloadUrl(key, 900);
    return {
      downloadUrl,
      attachmentName: name,
      isMock,
    };
  }

  static async updateHomework(
    user: TokenPayload,
    id: string,
    data: {
      title?: string;
      description?: string;
      dueDate?: string;
      s3AttachmentKey?: string | null;
      attachmentName?: string | null;
    }
  ): Promise<HomeworkAssignment> {
    if (!user.roles.includes('TEACHER')) {
      throw { statusCode: 403, message: 'Only teachers can update homework assignments.' };
    }
    if (!user.profileId) {
      throw new Error('PROFILE_NOT_FOUND');
    }

    const homework = await HomeworkRepository.getHomeworkById(id);
    if (!homework) {
      throw { statusCode: 404, message: 'Homework assignment not found.' };
    }

    // Tenant check
    if (!user.roles.includes('SUPER_ADMIN') && homework.school_id !== user.schoolId) {
      throw { statusCode: 403, message: 'Forbidden: Access denied to homework from another school.' };
    }

    if (homework.school_id !== user.schoolId || homework.assigned_by_staff_id !== user.profileId) {
      throw { statusCode: 403, message: 'You can only update homework assignments created by you.' };
    }

    if (data.dueDate) {
      const assigned = new Date(homework.assigned_date);
      const due = new Date(data.dueDate);
      if (due.setHours(0, 0, 0, 0) < assigned.setHours(0, 0, 0, 0)) {
        throw { statusCode: 400, message: 'Homework due date cannot be earlier than assigned date.' };
      }
    }

    const updated = await HomeworkRepository.updateHomework(id, user.schoolId, user.profileId, data);
    if (!updated) {
      throw { statusCode: 500, message: 'Failed to update homework assignment.' };
    }
    return updated;
  }

  /**
   * Returns student-wise completion status and submission details for a homework assignment.
   */
  static async getHomeworkSubmissions(user: TokenPayload, homeworkId: string) {
    const homework = await HomeworkRepository.getHomeworkById(homeworkId);
    if (!homework) {
      throw { statusCode: 404, message: 'Homework assignment not found.' };
    }
    if (!user.roles.includes('SUPER_ADMIN') && homework.school_id !== user.schoolId) {
      throw { statusCode: 403, message: 'Forbidden: Access denied to homework from another school.' };
    }
    await this.assertTeacherHomeworkScope(user, homework);
    const result = await HomeworkRepository.getHomeworkSubmissions(
      homeworkId,
      homework.school_id,
      homework.class_id,
      homework.section_id || null
    );
    return {
      homework: {
        id: homework.id,
        title: homework.title,
        class_name: homework.class_name,
        section_name: homework.section_name,
        subject_name: homework.subject_name,
        due_date: homework.due_date,
      },
      ...result,
    };
  }
}
