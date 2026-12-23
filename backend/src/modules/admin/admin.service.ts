import {
  AdminRepository,
  DashboardSummaryResponse,
  TimetableGridResponse,
} from './admin.repository';
import { TokenPayload } from '../../types/auth.types';
import { NoticeService } from '../notices/notice.service';

export class AdminService {
  /**
   * Retrieves Command Center Live Summary (KPIs, Section Attendance/HW pills, Leaves, Birthdays).
   */
  static async getDashboardSummary(
    user: TokenPayload,
    date?: string,
    classId?: string,
    sectionId?: string,
    month?: string
  ): Promise<DashboardSummaryResponse> {
    return AdminRepository.getDashboardSummary(user.schoolId, date, classId, sectionId, month);
  }

  /**
   * Retrieves full day-wise x period-wise master timetable grid for class & section.
   */
  static async getTimetableGrid(
    user: TokenPayload,
    classId: string,
    sectionId: string
  ): Promise<TimetableGridResponse> {
    if (!classId || !sectionId) {
      const error: any = new Error('class_id and section_id are required');
      error.statusCode = 400;
      throw error;
    }
    return AdminRepository.getTimetableGrid(user.schoolId, classId, sectionId);
  }

  /**
   * Saves / Updates Master Timetable Grid (supports split/combined periods).
   */
  static async saveTimetableGrid(
    user: TokenPayload,
    data: {
      class_id: string;
      section_id: string;
      academic_year_id?: string;
      slots: Array<{
        day_of_week: number;
        period_number: number;
        start_time: string;
        end_time: string;
        subject_id: string;
        teacher_id: string;
        room_number?: string | null;
      }>;
    }
  ): Promise<TimetableGridResponse> {
    if (!data.class_id || !data.section_id) {
      const error: any = new Error('class_id and section_id are required');
      error.statusCode = 400;
      throw error;
    }
    return AdminRepository.saveTimetableGrid(user.schoolId, data);
  }

  static async getTeachers(user: TokenPayload): Promise<any[]> {
    return AdminRepository.getTeachers(user.schoolId);
  }

  static async getTeacherTimetable(user: TokenPayload, teacherId: string): Promise<any[]> {
    return AdminRepository.getTeacherTimetable(user.schoolId, teacherId);
  }

  static async getSubstitutions(user: TokenPayload, date?: string): Promise<any[]> {
    return AdminRepository.getSubstitutions(user.schoolId, date);
  }

  static async assignSubstitution(
    user: TokenPayload,
    data: {
      timetable_slot_id: string;
      substitution_date: string;
      original_teacher_id: string;
      substitute_teacher_id: string;
      remarks?: string;
    }
  ): Promise<any> {
    if (!data.timetable_slot_id || !data.substitution_date || !data.original_teacher_id || !data.substitute_teacher_id) {
      const error: any = new Error('All substitution fields are required');
      error.statusCode = 400;
      throw error;
    }
    return AdminRepository.assignSubstitution(user.schoolId, data);
  }

  static async deleteSubstitution(user: TokenPayload, id: string): Promise<boolean> {
    return AdminRepository.deleteSubstitution(user.schoolId, id);
  }

  static async getStudentsList(
    user: TokenPayload,
    filters: { classId?: string; sectionId?: string; classIds?: string[]; sectionIds?: string[]; search?: string; sessionId?: string; isActive?: boolean | null; exited?: boolean }
  ): Promise<any[]> {
    return AdminRepository.getStudentsList(user.schoolId, filters);
  }

  static async getStudentDetails(user: TokenPayload, studentId: string): Promise<any> {
    const student = await AdminRepository.getStudentDetails(user.schoolId, studentId);
    if (!student) {
      const error: any = new Error('Student not found');
      error.statusCode = 404;
      throw error;
    }
    return student;
  }

  static async updateStudent(user: TokenPayload, studentId: string, updates: any): Promise<any> {
    const updated = await AdminRepository.updateStudent(user.schoolId, studentId, updates);
    if (!updated) {
      const error: any = new Error('Student not found or unauthorized');
      error.statusCode = 404;
      throw error;
    }
    return updated;
  }

  static async updateStudentStatus(
    user: TokenPayload,
    studentId: string,
    isActive: boolean
  ): Promise<{ id: string; user_id: string; is_active: boolean }> {
    const updated = await AdminRepository.updateStudentStatus(user.schoolId, studentId, isActive);
    if (!updated) {
      const error: any = new Error('Student not found');
      error.statusCode = 404;
      throw error;
    }
    return updated;
  }

  static async resetStudentPassword(user: TokenPayload, studentId: string, customPassword?: string): Promise<any> {
    return AdminRepository.resetStudentPassword(user.schoolId, studentId, customPassword);
  }

  static async createStudent(user: TokenPayload, data: any): Promise<any> {
    const hasName = data.first_name || data.stu_name || data.name || data.full_name;
    const hasAdmNo = data.admission_number || data.admission_no || data.adm_no || data.adm_no_sch || data.reg_no || data.username || data.identifier;
    if (!hasName || !hasAdmNo) {
      const error: any = new Error('Student name and Admission number are required for student admission');
      error.statusCode = 400;
      throw error;
    }

    const rawAadhaar = (data.aadhaar || data.aadhar || data.aadhaar_no || data.aadhar_no || '').toString().trim();
    if (rawAadhaar && !/^\d{12}$/.test(rawAadhaar)) {
      const error: any = new Error('Aadhaar number must be exactly 12 digits');
      error.statusCode = 400;
      throw error;
    }

    const phoneFields = [data.primary_phone, data.phone, data.mobile, data.fat_mobile, data.mot_mobile];
    for (const p of phoneFields) {
      const rawPhone = (p || '').toString().trim();
      if (rawPhone && !/^\d{10}$/.test(rawPhone)) {
        const error: any = new Error('Phone number must be exactly 10 digits');
        error.statusCode = 400;
        throw error;
      }
    }

    const rawPin = (data.pin || data.pincode || '').toString().trim();
    if (rawPin && !/^\d{6}$/.test(rawPin)) {
      const error: any = new Error('PIN code must be exactly 6 digits');
      error.statusCode = 400;
      throw error;
    }

    const rawEmail = (data.email || '').toString().trim();
    if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      const error: any = new Error('Invalid email format');
      error.statusCode = 400;
      throw error;
    }

    const rawDob = (data.date_of_birth || data.dob || '').toString().trim();
    if (rawDob) {
      const parsedDob = new Date(rawDob);
      if (!Number.isNaN(parsedDob.getTime()) && parsedDob > new Date()) {
        const error: any = new Error('Date of birth cannot be in the future');
        error.statusCode = 400;
        throw error;
      }
    }

    return AdminRepository.createStudent(user.schoolId, data);
  }

  static async updateStudentUsername(user: TokenPayload, studentId: string, username: string): Promise<any> {
    const clean = (username || '').trim();
    if (!clean || clean.length < 2) {
      const error: any = new Error('Login ID / Username must be at least 2 characters');
      error.statusCode = 400;
      throw error;
    }
    return AdminRepository.updateStudentUsername(user.schoolId, studentId, clean);
  }

  // Staff Management
  static async getAllStaff(user: TokenPayload, search?: string, isActive?: boolean): Promise<any[]> {
    return AdminRepository.getAllStaff(user.schoolId, search, isActive);
  }

  static async createStaff(user: TokenPayload, data: any): Promise<any> {
    if (!data.first_name || !data.employee_code || !data.identifier) {
      const error: any = new Error('First name, Employee Code, and Username (identifier) are required');
      error.statusCode = 400;
      throw error;
    }
    return AdminRepository.createStaff(user.schoolId, data);
  }

  static async updateStaff(user: TokenPayload, staffId: string, data: any): Promise<any> {
    return AdminRepository.updateStaff(user.schoolId, staffId, data);
  }

  static async resetStaffPassword(user: TokenPayload, staffId: string, customPassword?: string): Promise<any> {
    return AdminRepository.resetStaffPassword(user.schoolId, staffId, customPassword);
  }

  static async deleteStaff(user: TokenPayload, staffId: string): Promise<any> {
    return AdminRepository.deleteStaff(user.schoolId, staffId);
  }

  // Homework Management (View, Upload/Assign, Edit, Delete)
  static async getAdminHomework(
    user: TokenPayload,
    filters: { classId?: string; sectionId?: string; subjectId?: string; search?: string }
  ): Promise<any[]> {
    return AdminRepository.getAdminHomework(user.schoolId, filters);
  }

  static async createAdminHomework(user: TokenPayload, data: any): Promise<any> {
    if (!data.class_id || !data.section_id || !data.subject_id || !data.title || !data.due_date) {
      const error: any = new Error('Class, Section, Subject, Title, and Due Date are required');
      error.statusCode = 400;
      throw error;
    }
    return AdminRepository.createAdminHomework(
      user.schoolId,
      {
        classId: data.class_id,
        sectionId: data.section_id,
        subjectId: data.subject_id,
        staffId: data.staff_id,
        title: data.title,
        description: data.description || '',
        assignedDate: data.assigned_date,
        dueDate: data.due_date,
        attachmentName: data.attachment_name !== undefined ? data.attachment_name : data.attachmentName,
        s3AttachmentKey: data.s3_attachment_key !== undefined ? data.s3_attachment_key : data.s3AttachmentKey,
      },
      user.userId
    );
  }

  static async updateAdminHomework(user: TokenPayload, homeworkId: string, data: any): Promise<any> {
    const updated = await AdminRepository.updateAdminHomework(user.schoolId, homeworkId, {
      classId: data.class_id,
      sectionId: data.section_id,
      subjectId: data.subject_id,
      staffId: data.staff_id,
      title: data.title,
      description: data.description,
      assignedDate: data.assigned_date,
      dueDate: data.due_date,
      attachmentName: data.attachment_name !== undefined ? data.attachment_name : data.attachmentName,
      s3AttachmentKey: data.s3_attachment_key !== undefined ? data.s3_attachment_key : data.s3AttachmentKey,
    });
    if (!updated) {
      const error: any = new Error('Homework record not found or unauthorized');
      error.statusCode = 404;
      throw error;
    }
    return updated;
  }

  static async deleteAdminHomework(user: TokenPayload, homeworkId: string): Promise<boolean> {
    const deleted = await AdminRepository.deleteAdminHomework(user.schoolId, homeworkId);
    if (!deleted) {
      const error: any = new Error('Homework record not found or cannot be deleted');
      error.statusCode = 404;
      throw error;
    }
    return deleted;
  }

  // Feedback & Complaints
  static async getAdminFeedback(user: TokenPayload): Promise<{ feedback: any[]; complaints: any[] }> {
    return AdminRepository.getAdminFeedback(user.schoolId);
  }

  static async updateComplaintStatus(
    user: TokenPayload,
    complaintId: string,
    data: { status: string; resolution_notes?: string }
  ): Promise<any> {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!complaintId || !uuidRegex.test(complaintId.trim())) {
      const error: any = new Error('Invalid complaint ID');
      error.statusCode = 400;
      throw error;
    }

    const validStatuses = ['PENDING', 'IN_REVIEW', 'RESOLVED'];
    const normalizedStatus =
      typeof data.status === 'string' ? data.status.trim().toUpperCase() : '';
    if (!validStatuses.includes(normalizedStatus)) {
      const error: any = new Error(
        'Status must be one of PENDING, IN_REVIEW, or RESOLVED'
      );
      error.statusCode = 400;
      throw error;
    }

    const updated = await AdminRepository.updateComplaintStatus(
      user.schoolId,
      complaintId.trim(),
      {
        status: normalizedStatus,
        resolution_notes: data.resolution_notes,
      }
    );

    if (!updated) {
      const error: any = new Error('Complaint not found');
      error.statusCode = 404;
      throw error;
    }

    if (updated.student_id) {
      const statusLabel = normalizedStatus.replace('_', ' ');
      const notes = updated.resolution_notes
        ? ` Response: ${updated.resolution_notes}`
        : '';
      try {
        await NoticeService.createNotice(user, {
          title: `Complaint Update: ${String(updated.title || '').slice(0, 180)}`,
          content: `Your grievance status has been updated to ${statusLabel}.${notes}`,
          target_role: 'STUDENT',
          target_student_id: updated.student_id,
          priority: normalizedStatus === 'RESOLVED' ? 'NORMAL' : 'INFO',
          channel: 'IN_APP',
          idempotencyKey: `complaint_${updated.id}_${normalizedStatus}_${updated.resolution_notes || ''}`,
        });
      } catch (noticeErr) {
        console.warn('[Complaint Notice Warning]:', (noticeErr as any)?.message || noticeErr);
      }
    }

    return updated;
  }

  // Bulk Ingestion & Academic Allocation Hub
  static async bulkUploadStudents(user: TokenPayload, students: any[], sessionId: string | null = null): Promise<any> {
    if (!Array.isArray(students) || students.length === 0) {
      const error: any = new Error('Students list is required and must not be empty');
      error.statusCode = 400;
      throw error;
    }
    return AdminRepository.bulkUploadStudents(user.schoolId, students, sessionId);
  }

  static async bulkUploadStaff(user: TokenPayload, staffList: any[]): Promise<any> {
    if (!Array.isArray(staffList) || staffList.length === 0) {
      const error: any = new Error('Staff list is required and must not be empty');
      error.statusCode = 400;
      throw error;
    }
    return AdminRepository.bulkUploadStaff(user.schoolId, staffList);
  }

  static async getAcademicAllocations(user: TokenPayload): Promise<any> {
    return AdminRepository.getAcademicAllocations(user.schoolId);
  }

  static async saveAcademicAllocations(user: TokenPayload, data: any): Promise<any> {
    if (!data.class_id || !data.section_id) {
      const error: any = new Error('Class ID and Section ID are required');
      error.statusCode = 400;
      throw error;
    }
    return AdminRepository.saveAcademicAllocations(user.schoolId, data);
  }

  static async getStudentInspection(user: TokenPayload, studentId: string): Promise<any> {
    const data = await AdminRepository.getStudentInspection(user.schoolId, studentId);
    if (!data) {
      const error: any = new Error('Student profile not found');
      error.statusCode = 404;
      throw error;
    }
    return data;
  }

  static async getTeacherInspection(user: TokenPayload, teacherId: string): Promise<any> {
    const data = await AdminRepository.getTeacherInspection(user.schoolId, teacherId);
    if (!data) {
      const error: any = new Error('Teacher profile not found');
      error.statusCode = 404;
      throw error;
    }
    return data;
  }

  static async updateStudentPhoto(user: TokenPayload, studentId: string, photoUrl: string): Promise<any> {
    return await AdminRepository.updateStudentPhoto(user.schoolId, studentId, photoUrl);
  }

  static async deleteStudentPhoto(user: TokenPayload, studentId: string): Promise<any> {
    return await AdminRepository.deleteStudentPhoto(user.schoolId, studentId);
  }

  static async updateStaffPhoto(user: TokenPayload, staffId: string, photoUrl: string): Promise<any> {
    return await AdminRepository.updateStaffPhoto(user.schoolId, staffId, photoUrl);
  }

  static async deleteStaffPhoto(user: TokenPayload, staffId: string): Promise<any> {
    return await AdminRepository.deleteStaffPhoto(user.schoolId, staffId);
  }
}


