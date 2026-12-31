import { Request, Response } from 'express';
import { z } from 'zod';
import { AdminService } from './admin.service';
import { hidePrivateStaffDetails } from './staff_details';
import { importStaff } from './staff_import';
import { pool } from '../../config/db.config';
import { CloudinaryService } from '../../services/cloudinary.service';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { validateUploadedFile } from '../../utils/fileValidation';
import { sendErrorResponse } from '../../utils/errorResponse';

// Multer configuration for photo upload
const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PHOTO_SIZE = 5 * 1024 * 1024; // 5MB

const photoStorage = multer.memoryStorage();
const photoUploadMiddleware = multer({
  storage: photoStorage,
  limits: { fileSize: MAX_PHOTO_SIZE },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_PHOTO_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type. Allowed: ${ALLOWED_PHOTO_TYPES.join(', ')}`));
    }
  },
}).single('photo');

export { photoUploadMiddleware };

const saveGridSlotItemSchema = z.object({
  day_of_week: z.coerce.number().int().min(1).max(6).optional(),
  dayOfWeek: z.coerce.number().int().min(1).max(6).optional(),
  period_number: z.coerce.number().int().min(1).max(8).optional(),
  periodNumber: z.coerce.number().int().min(1).max(8).optional(),
  start_time: z.string().min(1).optional(),
  startTime: z.string().min(1).optional(),
  end_time: z.string().min(1).optional(),
  endTime: z.string().min(1).optional(),
  subject_id: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  teacher_id: z.string().uuid().optional(),
  teacherId: z.string().uuid().optional(),
  room_number: z.string().nullable().optional(),
  roomNumber: z.string().nullable().optional(),
}).transform((data) => ({
  day_of_week: (data.day_of_week || data.dayOfWeek)!,
  period_number: (data.period_number || data.periodNumber)!,
  start_time: (data.start_time || data.startTime)!,
  end_time: (data.end_time || data.endTime)!,
  subject_id: (data.subject_id || data.subjectId)!,
  teacher_id: (data.teacher_id || data.teacherId)!,
  room_number: data.room_number ?? data.roomNumber ?? null,
})).refine(
  (d) =>
    d.day_of_week !== undefined &&
    d.period_number !== undefined &&
    !!d.start_time &&
    !!d.end_time &&
    !!d.subject_id &&
    !!d.teacher_id,
  {
    message: 'day_of_week, period_number, start_time, end_time, subject_id, and teacher_id are required for each slot',
  }
);

const saveTimetableGridSchema = z.object({
  class_id: z.string().uuid().optional(),
  classId: z.string().uuid().optional(),
  section_id: z.string().uuid().optional(),
  sectionId: z.string().uuid().optional(),
  academic_year_id: z.string().uuid().optional(),
  academicYearId: z.string().uuid().optional(),
  slots: z.array(saveGridSlotItemSchema),
}).transform((data) => ({
  class_id: (data.class_id || data.classId)!,
  section_id: (data.section_id || data.sectionId)!,
  academic_year_id: data.academic_year_id || data.academicYearId,
  slots: data.slots,
})).refine((d) => !!d.class_id && !!d.section_id, {
  message: 'class_id and section_id are required',
});

const uuidSchema = z.string().uuid('Invalid identifier format');

const assignSubstitutionSchema = z
  .object({
    timetable_slot_id: z.string().uuid(),
    substitution_date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'substitution_date must be YYYY-MM-DD'),
    original_teacher_id: z.string().uuid(),
    substitute_teacher_id: z.string().uuid(),
    remarks: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

const resetPasswordSchema = z
  .object({
    password: z.string().trim().min(6, 'Password must be at least 6 characters').max(72).optional(),
  })
  .strict();

const updateUsernameSchema = z
  .object({
    username: z.string().trim().min(2, 'Username must be at least 2 characters').max(100),
  })
  .strict();

const updateStudentSchema = z
  .object({
    first_name: z.string().trim().min(1).max(120).optional(),
    last_name: z.string().trim().max(120).optional(),
    email: z.string().trim().email('Invalid email format').max(255).nullable().or(z.literal('')).optional(),
    phone: z.string().trim().max(32).nullable().optional(),
    emergency_phone: z.string().trim().max(32).nullable().optional(),
    class_id: z.string().uuid().nullable().optional(),
    section_id: z.string().uuid().nullable().optional(),
    is_active: z.boolean().optional(),
    extra_data: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

const createStudentSchema = z
  .object({
    first_name: z.string().trim().max(120).optional(),
    last_name: z.string().trim().max(120).optional(),
    stu_name: z.string().trim().max(200).optional(),
    name: z.string().trim().max(200).optional(),
    full_name: z.string().trim().max(200).optional(),
    admission_number: z.string().trim().max(80).optional(),
    admission_no: z.string().trim().max(80).optional(),
    adm_no: z.string().trim().max(80).optional(),
    adm_no_sch: z.string().trim().max(80).optional(),
    reg_no: z.string().trim().max(80).optional(),
    username: z.string().trim().max(100).optional(),
    identifier: z.string().trim().max(100).optional(),
    email: z.string().trim().email('Invalid email format').max(255).nullable().or(z.literal('')).optional(),
    phone: z.string().trim().max(32).nullable().optional(),
    emergency_phone: z.string().trim().max(32).nullable().optional(),
    class_id: z.string().uuid().nullable().optional(),
    section_id: z.string().uuid().nullable().optional(),
    password: z.string().trim().min(6).max(72).optional(),
    sessionId: z.string().uuid().nullable().optional(),
    session_id: z.string().uuid().nullable().optional(),
  })
  .passthrough();

const createStaffSchema = z
  .object({
    first_name: z.string().trim().min(1, 'First name is required').max(120),
    last_name: z.string().trim().max(120).optional(),
    employee_code: z.string().trim().min(1, 'Employee code is required').max(80),
    identifier: z.string().trim().min(1, 'Username identifier is required').max(100),
    email: z.string().trim().email('Invalid email format').max(255).nullable().or(z.literal('')).optional(),
    phone: z.string().trim().max(32).nullable().optional(),
    password: z.string().trim().min(6).max(72).optional(),
    role: z.string().trim().max(40).optional(),
  })
  .passthrough();

const updateStaffSchema = z
  .object({
    first_name: z.string().trim().min(1).max(120).optional(),
    last_name: z.string().trim().max(120).optional(),
    email: z.string().trim().email('Invalid email format').max(255).nullable().or(z.literal('')).optional(),
    phone: z.string().trim().max(32).nullable().optional(),
    password: z.string().trim().min(6).max(72).optional(),
    is_active: z.boolean().optional(),
    role: z.string().trim().max(40).optional(),
  })
  .passthrough();

const bulkUploadStudentsSchema = z
  .object({
    students: z.array(z.record(z.string(), z.unknown())).min(1, 'Students list must not be empty').max(2000),
    sessionId: z.string().uuid().nullable().optional(),
    session_id: z.string().uuid().nullable().optional(),
  })
  .strict();

const bulkUploadStaffSchema = z
  .object({
    staff: z.array(z.record(z.string(), z.unknown())).min(1, 'Staff list must not be empty').max(1000),
  })
  .strict();

const createAdminHomeworkSchema = z
  .object({
    class_id: z.string().uuid(),
    section_id: z.string().uuid(),
    subject_id: z.string().uuid(),
    staff_id: z.string().uuid().nullable().optional(),
    title: z.string().trim().min(1, 'Title is required').max(255),
    description: z.string().trim().max(5000).optional(),
    assigned_date: z.string().trim().max(32).optional(),
    due_date: z.string().trim().min(1, 'Due date is required').max(32),
    attachment_name: z.string().trim().max(255).nullable().optional(),
    attachmentName: z.string().trim().max(255).nullable().optional(),
    s3_attachment_key: z.string().trim().max(500).nullable().optional(),
    s3AttachmentKey: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

const updateAdminHomeworkSchema = createAdminHomeworkSchema.partial().strict();

const updateComplaintStatusSchema = z
  .object({
    status: z.enum(['PENDING', 'IN_REVIEW', 'RESOLVED']),
    resolution_notes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

const saveAcademicAllocationsSchema = z
  .object({
    class_id: z.string().uuid(),
    section_id: z.string().uuid(),
    class_teacher_id: z.string().uuid().nullable().optional(),
    subject_allocations: z
      .array(
        z
          .object({
            subject_id: z.string().uuid(),
            teacher_id: z.string().uuid().nullable(),
          })
          .strict()
      )
      .max(100)
      .optional(),
  })
  .strict();

const updatePhotoUrlSchema = z
  .object({
    photo_url: z
      .string()
      .trim()
      .min(1, 'Valid photo_url is required')
      .max(2048)
      .refine((val) => /^https?:\/\//i.test(val) || val.startsWith('/'), {
        message: 'photo_url must be an http(s) URL or relative path',
      }),
  })
  .strict();

const updateTenantConfigSchema = z
  .object({
    name: z.string().trim().max(200).nullable().optional(),
    contactEmail: z.string().trim().email('Invalid contact email format').max(255).nullable().or(z.literal('')).optional(),
    contactPhone: z.string().trim().max(32).nullable().optional(),
    address: z.string().trim().max(500).nullable().optional(),
    branding: z.record(z.string(), z.unknown()).optional(),
    features: z.record(z.string(), z.boolean()).optional(),
  })
  .strict();

export class AdminController {
  /**
   * GET /api/v1/admin/dashboard/summary
   */
  static async getDashboardSummary(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const { date, class_id, classId, section_id, sectionId, month } = req.query;
      const summary = await AdminService.getDashboardSummary(
        user,
        typeof date === 'string' ? date : undefined,
        (class_id || classId) as string,
        (section_id || sectionId) as string,
        typeof month === 'string' ? month : undefined
      );
      res.status(200).json({
        success: true,
        data: summary,
      });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to fetch admin dashboard summary', { context: 'AdminController.getDashboardSummary' });
    }
  }

  /**
   * GET /api/v1/admin/timetable/grid
   */
  static async getTimetableGrid(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const classId = (req.query.class_id || req.query.classId) as string;
      const sectionId = (req.query.section_id || req.query.sectionId) as string;

      if (!classId || !sectionId) {
        res.status(400).json({
          success: false,
          error: 'class_id and section_id query parameters are required',
        });
        return;
      }

      const grid = await AdminService.getTimetableGrid(user, classId, sectionId);
      res.status(200).json({
        success: true,
        data: grid,
      });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to fetch timetable grid', { context: 'AdminController.getTimetableGrid' });
    }
  }

  /**
   * POST /api/v1/admin/timetable/grid
   */
  static async saveTimetableGrid(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const validated = saveTimetableGridSchema.parse(req.body);
      const updatedGrid = await AdminService.saveTimetableGrid(user, validated);
      res.status(200).json({
        success: true,
        data: updatedGrid,
        message: 'Master timetable grid updated successfully',
      });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to update timetable grid', { context: 'AdminController.saveTimetableGrid' });
    }
  }

  /**
   * GET /api/v1/admin/staff/teachers
   */
  static async getTeachers(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const teachers = await AdminService.getTeachers(user);
      res.status(200).json({ success: true, data: teachers });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to fetch teachers', { context: 'AdminController.getTeachers' });
    }
  }

  /**
   * GET /api/v1/admin/timetable/teacher/:teacherId
   */
  static async getTeacherTimetable(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const { teacherId } = req.params;
      const timetable = await AdminService.getTeacherTimetable(user, teacherId);
      res.status(200).json({ success: true, data: timetable });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to fetch teacher timetable', { context: 'AdminController.getTeacherTimetable' });
    }
  }

  /**
   * GET /api/v1/admin/timetable/substitutions
   */
  static async getSubstitutions(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const date = req.query.date as string | undefined;
      const substitutions = await AdminService.getSubstitutions(user, date);
      res.status(200).json({ success: true, data: substitutions });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to fetch substitutions', { context: 'AdminController.getSubstitutions' });
    }
  }

  /**
   * POST /api/v1/admin/timetable/substitutions
   */
  static async assignSubstitution(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const payload = assignSubstitutionSchema.parse(req.body ?? {});
      const sub = await AdminService.assignSubstitution(user, {
        ...payload,
        remarks: payload.remarks ?? undefined,
      });
      res.status(201).json({
        success: true,
        message: 'Substitution assigned successfully and synced with teacher app',
        data: sub,
      });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to assign substitution', { context: 'AdminController.assignSubstitution' });
    }
  }

  /**
   * DELETE /api/v1/admin/timetable/substitutions/:id
   */
  static async deleteSubstitution(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const id = uuidSchema.parse(req.params.id);
      const deleted = await AdminService.deleteSubstitution(user, id);
      if (!deleted) {
        res.status(404).json({ success: false, error: 'Substitution not found' });
        return;
      }
      res.status(200).json({ success: true, message: 'Substitution cancelled successfully' });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to cancel substitution', { context: 'AdminController.deleteSubstitution' });
    }
  }

  /**
   * GET /api/v1/admin/students
   */
  static async getStudentsList(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const classId = (req.query.class_id || req.query.classId) as string | undefined;
      const sectionId = (req.query.section_id || req.query.sectionId) as string | undefined;
      const classIdsParam = (req.query.class_ids || req.query.classIds) as string | string[] | undefined;
      const sectionIdsParam = (req.query.section_ids || req.query.sectionIds) as string | string[] | undefined;
      const search = req.query.search as string | undefined;
      const sessionId = (req.query.session_id || req.query.sessionId) as string | undefined;
      const isActiveParam = (req.query.is_active ?? req.query.status) as string | undefined;
      let isActive: boolean | null = true;
      if (isActiveParam !== undefined) {
        const normalizedStatus = isActiveParam.trim().toLowerCase();
        if (normalizedStatus === 'false' || normalizedStatus === 'inactive') {
          isActive = false;
        } else if (normalizedStatus === 'all') {
          isActive = null;
        }
      }

      // exited=true: only students with a TC, left or passed out (the normal list leaves them out)
      const exited = String(req.query.exited ?? '').trim().toLowerCase() === 'true';

      const classIds = Array.isArray(classIdsParam)
        ? classIdsParam
        : typeof classIdsParam === 'string'
        ? classIdsParam.split(',').map((s) => s.trim()).filter(Boolean)
        : undefined;

      const sectionIds = Array.isArray(sectionIdsParam)
        ? sectionIdsParam
        : typeof sectionIdsParam === 'string'
        ? sectionIdsParam.split(',').map((s) => s.trim()).filter(Boolean)
        : undefined;

      const students = await AdminService.getStudentsList(user, {
        classId,
        sectionId,
        classIds,
        sectionIds,
        search,
        sessionId,
        isActive: exited ? null : isActive,
        exited,
      });
      res.status(200).json({ success: true, data: students });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to fetch students list', { context: 'AdminController.getStudentsList' });
    }
  }

  /**
   * GET /api/v1/admin/students/:id
   */
  static async getStudentDetails(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const { id } = req.params;
      const student = await AdminService.getStudentDetails(user, id);
      res.status(200).json({ success: true, data: student });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to fetch student details', { context: 'AdminController.getStudentDetails' });
    }
  }

  /**
   * PATCH /api/v1/admin/students/:id
   */
  static async updateStudent(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const id = uuidSchema.parse(req.params.id);
      const updates = updateStudentSchema.parse(req.body ?? {});
      const updated = await AdminService.updateStudent(user, id, updates);
      res.status(200).json({ success: true, data: updated, message: 'Student updated successfully' });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to update student', { context: 'AdminController.updateStudent' });
    }
  }

  /**
   * PATCH /api/v1/admin/students/:studentId/status
   */
  static async updateStudentStatus(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const studentId = uuidSchema.parse(req.params.studentId);
      const { is_active } = z.object({ is_active: z.boolean() }).strict().parse(req.body ?? {});
      const updated = await AdminService.updateStudentStatus(user, studentId, is_active);
      res.status(200).json({
        success: true,
        data: updated,
        message: is_active ? 'Student marked Active successfully' : 'Student marked Inactive successfully',
      });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to update student status', { context: 'AdminController.updateStudentStatus' });
    }
  }

  /**
   * POST /api/v1/admin/students/:id/reset-password
   */
  static async resetStudentPassword(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const id = uuidSchema.parse(req.params.id);
      const { password } = resetPasswordSchema.parse(req.body ?? {});
      const result = await AdminService.resetStudentPassword(user, id, password);
      res.status(200).json({ success: true, message: 'Student password reset successfully', data: result });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to reset student password', { context: 'AdminController.resetStudentPassword' });
    }
  }

  /**
   * PATCH /api/v1/admin/students/:id/username
   */
  static async updateStudentUsername(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const id = uuidSchema.parse(req.params.id);
      const { username } = updateUsernameSchema.parse(req.body ?? {});
      const result = await AdminService.updateStudentUsername(user, id, username);
      res.status(200).json({ success: true, message: 'Student login ID updated successfully', data: result });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to update student login ID', { context: 'AdminController.updateStudentUsername' });
    }
  }

  /**
   * POST /api/v1/admin/students (New Admission Form)
   */
  static async createStudent(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const payload = createStudentSchema.parse(req.body ?? {});
      const created = await AdminService.createStudent(user, payload);
      res.status(201).json({ success: true, message: 'Student admission successfully created', data: created });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to create student admission', { context: 'AdminController.createStudent' });
    }
  }

  /**
   * GET /api/v1/admin/staff
   */
  static async getAllStaff(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const search = req.query.search as string | undefined;
      const isActiveParam = req.query.is_active as string | undefined;
      const isActive =
        isActiveParam === 'true' ? true : isActiveParam === 'false' ? false : undefined;
      const staff = await hidePrivateStaffDetails(user.userId, await AdminService.getAllStaff(user, search, isActive));
      res.status(200).json({ success: true, data: staff });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to fetch staff list', { context: 'AdminController.getAllStaff' });
    }
  }

  /**
   * POST /api/v1/admin/staff
   */
  static async createStaff(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const payload = createStaffSchema.parse(req.body ?? {});
      const created = await AdminService.createStaff(user, payload);
      res.status(201).json({ success: true, message: 'Staff created successfully', data: created });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to create staff member', { context: 'AdminController.createStaff' });
    }
  }

  /**
   * PATCH /api/v1/admin/staff/:id
   */
  static async updateStaff(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const id = uuidSchema.parse(req.params.id);
      const payload = updateStaffSchema.parse(req.body ?? {});
      const updated = await AdminService.updateStaff(user, id, payload);
      res.status(200).json({ success: true, message: 'Staff updated successfully', data: updated });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to update staff member', { context: 'AdminController.updateStaff' });
    }
  }

  /**
   * POST /api/v1/admin/staff/:id/reset-password
   */
  static async resetStaffPassword(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const id = uuidSchema.parse(req.params.id);
      const { password } = resetPasswordSchema.parse(req.body ?? {});
      const result = await AdminService.resetStaffPassword(user, id, password);
      res.status(200).json({ success: true, message: 'Staff password reset successfully', data: result });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to reset staff password', { context: 'AdminController.resetStaffPassword' });
    }
  }

  /**
   * DELETE /api/v1/admin/staff/:id
   */
  static async deleteStaff(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const id = uuidSchema.parse(req.params.id);
      await AdminService.deleteStaff(user, id);
      res.status(200).json({ success: true, message: 'Staff member deactivated successfully' });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to deactivate staff member', { context: 'AdminController.deleteStaff' });
    }
  }

  /**
   * GET /api/v1/admin/homework
   */
  static async getAdminHomework(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const classId = (req.query.class_id || req.query.classId) as string | undefined;
      const sectionId = (req.query.section_id || req.query.sectionId) as string | undefined;
      const subjectId = (req.query.subject_id || req.query.subjectId) as string | undefined;
      const search = req.query.search as string | undefined;

      const homework = await AdminService.getAdminHomework(user, { classId, sectionId, subjectId, search });
      res.status(200).json({ success: true, data: homework });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to fetch homework list', { context: 'AdminController.getAdminHomework' });
    }
  }

  /**
   * POST /api/v1/admin/homework
   */
  static async createAdminHomework(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const payload = createAdminHomeworkSchema.parse(req.body ?? {});
      const created = await AdminService.createAdminHomework(user, payload);
      res.status(201).json({ success: true, data: created, message: 'Homework assigned successfully' });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to create homework', { context: 'AdminController.createAdminHomework' });
    }
  }

  /**
   * PATCH /api/v1/admin/homework/:id
   */
  static async updateAdminHomework(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const id = uuidSchema.parse(req.params.id);
      const payload = updateAdminHomeworkSchema.parse(req.body ?? {});
      const updated = await AdminService.updateAdminHomework(user, id, payload);
      res.status(200).json({ success: true, data: updated, message: 'Homework updated successfully' });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to update homework', { context: 'AdminController.updateAdminHomework' });
    }
  }

  /**
   * DELETE /api/v1/admin/homework/:id
   */
  static async deleteAdminHomework(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const id = uuidSchema.parse(req.params.id);
      await AdminService.deleteAdminHomework(user, id);
      res.status(200).json({ success: true, message: 'Homework deleted successfully' });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to delete homework', { context: 'AdminController.deleteAdminHomework' });
    }
  }

  /**
   * GET /api/v1/admin/feedback
   */
  static async getAdminFeedback(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const data = await AdminService.getAdminFeedback(user);
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to fetch admin feedback', { context: 'AdminController.getAdminFeedback' });
    }
  }

  /**
   * PATCH /api/v1/admin/complaints/:id
   */
  static async updateComplaintStatus(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const id = uuidSchema.parse(req.params.id);
      const payload = updateComplaintStatusSchema.parse({
        ...(req.body ?? {}),
        ...(typeof req.body?.status === 'string' ? { status: req.body.status.trim().toUpperCase() } : {}),
      });
      const updated = await AdminService.updateComplaintStatus(user, id, {
        status: payload.status,
        resolution_notes: payload.resolution_notes ?? undefined,
      });
      res.status(200).json({ success: true, message: 'Grievance updated successfully', data: updated });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to update grievance status', { context: 'AdminController.updateComplaintStatus' });
    }
  }

  // 17. Bulk Upload Students
  static async bulkUploadStudents(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const { students, sessionId, session_id } = bulkUploadStudentsSchema.parse(req.body ?? {});
      const result = await AdminService.bulkUploadStudents(user, students, sessionId || session_id || null);
      res.status(200).json({ success: true, message: 'Students successfully processed and allocated', data: result });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to process student bulk upload', { context: 'AdminController.bulkUploadStudents' });
    }
  }

  // 18. Bulk Upload Staff
  static async bulkUploadStaff(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const { staff } = bulkUploadStaffSchema.parse(req.body ?? {});
      const result = await importStaff(user.schoolId, staff, { userId: user.userId, identifier: user.identifier });
      res.status(200).json({ success: true, message: 'Staff roster successfully processed', data: result });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to process staff bulk upload', { context: 'AdminController.bulkUploadStaff' });
    }
  }

  // 19. Get Academic Allocations
  static async getAcademicAllocations(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const data = await AdminService.getAcademicAllocations(user);
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to fetch academic allocations', { context: 'AdminController.getAcademicAllocations' });
    }
  }

  // 20. Save Academic Allocations
  static async saveAcademicAllocations(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const payload = saveAcademicAllocationsSchema.parse(req.body ?? {});
      const result = await AdminService.saveAcademicAllocations(user, payload);
      res.status(200).json({ success: true, message: 'Academic allocations successfully updated', data: result });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to update academic allocations', { context: 'AdminController.saveAcademicAllocations' });
    }
  }

  // 21. Student 360-Degree Inspector
  static async getStudentInspection(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const { id } = req.params;
      const data = await AdminService.getStudentInspection(user, id);
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to inspect student', { context: 'AdminController.getStudentInspection' });
    }
  }

  // 22. Teacher 360-Degree Inspector
  static async getTeacherInspection(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const { id } = req.params;
      const data = await AdminService.getTeacherInspection(user, id);
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to inspect teacher', { context: 'AdminController.getTeacherInspection' });
    }
  }

  // 23. Tenant Configuration (Dynamic Branding & Feature Switches)
  static async getTenantConfig(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const schoolId = user?.schoolId;
      const uuidRegex =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!schoolId || !uuidRegex.test(String(schoolId))) {
        res.status(400).json({ success: false, error: 'Valid schoolId is required' });
        return;
      }

      const { rows } = await pool.query(
        `SELECT
          id,
          name,
          code,
          COALESCE(NULLIF(TRIM(contact_email), ''), NULLIF(TRIM(branding_config->>'email'), ''), NULLIF(TRIM(admin_email), '')) AS contact_email,
          COALESCE(NULLIF(TRIM(contact_phone), ''), NULLIF(TRIM(branding_config->>'phone'), ''), NULLIF(TRIM(admin_phone), '')) AS contact_phone,
          COALESCE(NULLIF(TRIM(address), ''), NULLIF(TRIM(branding_config->>'address'), '')) AS address,
          website_url,
          menu_config,
          branding_config
         FROM schools
         WHERE id = $1`,
        [schoolId]
      );
      if (rows.length === 0) {
        res.status(404).json({ success: false, error: 'School not found' });
        return;
      }
      const s = rows[0];
      res.status(200).json({
        success: true,
        data: {
          id: s.id,
          name: s.name,
          code: s.code,
          contactEmail: s.contact_email,
          contactPhone: s.contact_phone,
          address: s.address,
          website_url: s.website_url || null,
          websiteUrl: s.website_url || null,
          branding: {
            ...s.branding_config,
            name: s.name,
            code: s.code,
            platformBrand: 'SAMAGRA',
            affiliation: s.branding_config?.affiliation || 'Affiliated to CBSE, New Delhi',
            logoUrl: s.branding_config?.logoUrl || '/logo-icon.png',
            tagline: s.branding_config?.tagline || 'The Complete School Platform',
            address: s.address || s.branding_config?.address || '',
            phone: s.contact_phone || s.branding_config?.phone || '',
            email: s.contact_email || s.branding_config?.email || '',
            websiteUrl: s.website_url || '',
            officeHours: s.branding_config?.officeHours || s.branding_config?.office_hours || '',
          },
          features: s.menu_config?.features || {
            fees: true,
            transport: true,
            extra_fees: true,
            annual_matrix: true,
            cheque_management: true,
            sibling_discount: true,
            defaulters: true,
          },
          menuConfig: s.menu_config || {},
        },
      });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to fetch tenant configuration', { context: 'AdminController.getTenantConfig' });
    }
  }

  static async updateTenantConfig(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const schoolId = user?.schoolId;
      const uuidRegex =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!schoolId || !uuidRegex.test(String(schoolId))) {
        res.status(400).json({ success: false, error: 'Valid schoolId is required' });
        return;
      }

      const { name, contactEmail, contactPhone, address, branding, features } = updateTenantConfigSchema.parse(req.body ?? {});

      const cleanOrNull = (val: unknown): string | null => {
        if (typeof val !== 'string') return null;
        const trimmed = val.trim();
        return trimmed.length > 0 ? trimmed : null;
      };

      const rawName = cleanOrNull(name ?? branding?.name);
      const rawEmail = cleanOrNull(contactEmail ?? branding?.email);
      const rawPhone = cleanOrNull(contactPhone ?? branding?.phone);
      const rawAddress = cleanOrNull(address ?? branding?.address);

      if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
        res.status(400).json({ success: false, error: 'Invalid contact email format' });
        return;
      }
      if (rawPhone && rawPhone.length < 5) {
        res.status(400).json({ success: false, error: 'Contact phone must be at least 5 characters' });
        return;
      }

      const current = await pool.query(
        'SELECT name, contact_email, contact_phone, address, menu_config, branding_config FROM schools WHERE id = $1',
        [schoolId]
      );
      if (current.rows.length === 0) {
        res.status(404).json({ success: false, error: 'School not found' });
        return;
      }

      const existing = current.rows[0];
      const nextName = rawName ?? existing.name;
      const nextEmail = rawEmail ?? existing.contact_email;
      const nextPhone = rawPhone ?? existing.contact_phone;
      const nextAddress = rawAddress ?? existing.address;

      const sanitizedBrandingPatch: Record<string, any> = {};
      if (branding && typeof branding === 'object') {
        for (const [k, v] of Object.entries(branding)) {
          if (v !== undefined && !(typeof v === 'string' && v.trim() === '' && ['name', 'address', 'phone', 'email'].includes(k))) {
            sanitizedBrandingPatch[k] = typeof v === 'string' ? v.trim() : v;
          }
        }
      }

      const mergedBranding = {
        ...(existing.branding_config || {}),
        ...sanitizedBrandingPatch,
        ...(nextName ? { name: nextName } : {}),
        ...(nextAddress ? { address: nextAddress } : {}),
        ...(nextPhone ? { phone: nextPhone } : {}),
        ...(nextEmail ? { email: nextEmail } : {}),
      };

      const mergedMenu = {
        ...(existing.menu_config || {}),
        features: {
          ...(existing.menu_config?.features || {}),
          ...(features && typeof features === 'object' ? features : {}),
        },
      };

      const { rows: updatedRows } = await pool.query(
        `UPDATE schools 
         SET name = $1,
             contact_email = $2,
             contact_phone = $3,
             address = $4,
             branding_config = $5,
             menu_config = $6,
             updated_at = NOW()
         WHERE id = $7
         RETURNING id, name, code, contact_email, contact_phone, address, branding_config, menu_config`,
        [
          nextName,
          nextEmail,
          nextPhone,
          nextAddress,
          JSON.stringify(mergedBranding),
          JSON.stringify(mergedMenu),
          schoolId,
        ]
      );

      res.status(200).json({
        success: true,
        message: 'Tenant configuration updated successfully',
        data: updatedRows[0],
      });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to update tenant configuration', { context: 'AdminController.updateTenantConfig' });
    }
  }

  /**
   * POST /api/v1/admin/upload/photo
   * Uploads a photo file directly to Cloudinary Media Library.
   * Returns Cloudinary secure_url, publicId, and asset metadata.
   */
  static async uploadPhoto(req: Request, res: Response): Promise<void> {
    photoUploadMiddleware(req, res, async (err: any) => {
      if (err) {
        console.error('[Upload Photo Middleware Error]:', err.message);
        res.status(400).json({ success: false, error: err.message || 'File upload error' });
        return;
      }
      const file = (req as any).file as Express.Multer.File | undefined;
      const user = (req as any).user;
      if (!file) {
        console.warn(`[Upload Photo Error]: No photo file provided in request from user ${user?.userId || 'unknown'}`);
        res.status(400).json({ success: false, error: 'No photo file provided' });
        return;
      }

      const validation = validateUploadedFile({
        buffer: file.buffer,
        fileName: file.originalname,
        allowedMimes: ALLOWED_PHOTO_TYPES,
        declaredMime: file.mimetype,
      });
      if (!validation.valid) {
        res.status(400).json({ success: false, error: validation.error });
        return;
      }

      console.info(`[Upload Photo API] Request received - User: ${user?.userId || 'system'}, Role: ${user?.roles?.join(',') || 'unknown'}, File: ${validation.safeFileName}, MIME: ${validation.verifiedMime}, Size: ${(file.size / 1024).toFixed(2)} KB`);

      try {
        const uploadResult = await CloudinaryService.uploadPhoto(file.buffer, {
          fileName: validation.safeFileName,
          mimeType: validation.verifiedMime,
          userId: user?.userId,
          role: user?.roles?.join(','),
          subfolder: 'photos',
        });

        console.info(`[Upload Photo API] Cloudinary upload successful - Public ID: ${uploadResult.publicId}, Secure URL: ${uploadResult.secureUrl}`);

        res.status(200).json({
          success: true,
          message: 'Photo uploaded successfully to Cloudinary',
          data: {
            photoUrl: uploadResult.secureUrl,
            publicId: uploadResult.publicId,
            format: uploadResult.format,
            bytes: uploadResult.bytes,
          },
        });
      } catch (error: any) {
        console.error('[Upload Photo API Error]: Cloudinary upload failed:', error);
        const status =
          typeof error?.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 500
            ? error.statusCode
            : 502;
        const isProd = (process.env.NODE_ENV || 'development') === 'production';
        res.status(status).json({
          success: false,
          error:
            isProd && status >= 500
              ? 'Failed to upload photo to Cloudinary'
              : error?.message || 'Failed to upload photo to Cloudinary',
        });
      }
    });
  }

  /**
   * PATCH /api/v1/admin/students/:id/photo
   */
  static async updateStudentPhoto(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const id = uuidSchema.parse(req.params.id);
      const { photo_url } = updatePhotoUrlSchema.parse(req.body ?? {});

      const result = await AdminService.updateStudentPhoto(user, id, photo_url);

      // Clean up previous Cloudinary photo asynchronously if present
      if (result && result.oldPhotoUrl && result.oldPhotoUrl !== photo_url && result.oldPhotoUrl.includes('cloudinary')) {
        CloudinaryService.deletePhoto(result.oldPhotoUrl).catch(() => {});
      }

      res.status(200).json({
        success: true,
        data: result.updated || result,
        message: 'Student photo updated successfully in database',
      });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to update student photo', { context: 'AdminController.updateStudentPhoto' });
    }
  }

  /**
   * DELETE /api/v1/admin/students/:id/photo
   */
  static async deleteStudentPhoto(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const id = uuidSchema.parse(req.params.id);

      const result = await AdminService.deleteStudentPhoto(user, id);

      if (result && result.oldPhotoUrl && result.oldPhotoUrl.includes('cloudinary')) {
        CloudinaryService.deletePhoto(result.oldPhotoUrl).catch(() => {});
      }

      res.status(200).json({
        success: true,
        data: result.deleted || result,
        message: 'Student photo removed successfully',
      });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to delete student photo', { context: 'AdminController.deleteStudentPhoto' });
    }
  }

  /**
   * PATCH /api/v1/admin/staff/:id/photo
   */
  static async updateStaffPhoto(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const id = uuidSchema.parse(req.params.id);
      const { photo_url } = updatePhotoUrlSchema.parse(req.body ?? {});

      const result = await AdminService.updateStaffPhoto(user, id, photo_url);

      if (result && result.oldPhotoUrl && result.oldPhotoUrl !== photo_url && result.oldPhotoUrl.includes('cloudinary')) {
        CloudinaryService.deletePhoto(result.oldPhotoUrl).catch(() => {});
      }

      res.status(200).json({
        success: true,
        data: result.updated || result,
        message: 'Staff photo updated successfully in database',
      });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to update staff photo', { context: 'AdminController.updateStaffPhoto' });
    }
  }

  /**
   * DELETE /api/v1/admin/staff/:id/photo
   */
  static async deleteStaffPhoto(req: Request, res: Response): Promise<void> {
    try {
      const user = (req as any).user;
      const id = uuidSchema.parse(req.params.id);

      const result = await AdminService.deleteStaffPhoto(user, id);

      if (result && result.oldPhotoUrl && result.oldPhotoUrl.includes('cloudinary')) {
        CloudinaryService.deletePhoto(result.oldPhotoUrl).catch(() => {});
      }

      res.status(200).json({
        success: true,
        data: result.deleted || result,
        message: 'Staff photo removed successfully',
      });
    } catch (error: any) {
      sendErrorResponse(res, error, 'Failed to delete staff photo', { context: 'AdminController.deleteStaffPhoto' });
    }
  }
}


