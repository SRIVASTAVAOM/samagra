import {
  DashboardSummaryResponse,
  LoginResponse,
  SubjectItem,
  SubjectMasterItem,
  TimetableGridResponse,
  TimetableSlotEntry,
  ClassItem,
  AdminNoticeItem,
  SuperAdminMetrics,
  SchoolRecord,
  OnboardSchoolPayload,
  PublicSchoolBranding,
  CurrentUserProfile,
} from './types';

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ||
  (process.env.NODE_ENV === 'production'
    ? '/api/v1'
    : 'http://localhost:5001/api/v1');

export class ApiError extends Error {
  statusCode: number;
  details?: any;

  constructor(message: string, statusCode: number, details?: any) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }
  return fetch(input, {
    ...init,
    credentials: init.credentials ?? 'include',
    headers,
  });
}

export function setSession(user: any) {
  if (typeof window === 'undefined') return;
  localStorage.removeItem('school_erp_token');
  localStorage.setItem('school_erp_user', JSON.stringify(user));
}

export function clearSession() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem('school_erp_token');
  localStorage.removeItem('school_erp_user');
  localStorage.removeItem('samagra_menu_access');
}

export async function logoutSession(): Promise<void> {
  try {
    await authFetch(`${API_BASE_URL}/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    /* ignore network error while clearing local UI session */
  } finally {
    clearSession();
  }
}

export function getCurrentUser(): any | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem('school_erp_user');
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  unwrapData = true
): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.headers as Record<string, string>),
  };

  const response = await fetch(url, {
    ...options,
    credentials: options.credentials ?? 'include',
    headers,
  });

  const json = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401 && typeof window !== 'undefined') {
      clearSession();
      if (!window.location.pathname.includes('/login')) {
        window.location.href = '/login';
      }
    }
    if (response.status === 403 && json?.code === 'MODULE_DISABLED') {
      throw new ApiError(
        'This module is disabled for your school.',
        403,
        json.details
      );
    }
    throw new ApiError(
      json.error || json.message || `Request failed with status ${response.status}`,
      response.status,
      json.details
    );
  }

  return unwrapData && json.data !== undefined ? json.data : json;
}

export type PlatformTicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
export type PlatformTicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type PlatformSupportTicket = {
  id: string;
  ticket_no: string;
  school_id: string;
  raised_by_user_id: string;
  raised_by_name: string;
  raised_by_role: string;
  raised_by_phone: string | null;
  raised_by_email: string | null;
  module_name: string;
  page_route: string | null;
  source_platform: string;
  subject: string;
  description: string;
  priority: PlatformTicketPriority;
  status: PlatformTicketStatus;
  super_admin_reply: string | null;
  screenshot_data: string | null;
  technical_meta: Record<string, unknown> | null;
  resolved_by_user_id: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  feedback_rating: number | null;
  feedback_comment: string | null;
  feedback_submitted_at: string | null;
  school_name?: string;
  school_code?: string;
};

export type PlatformTicketSummary = {
  total_count: number;
  open_count: number;
  in_progress_count: number;
  resolved_count: number;
  closed_count: number;
  high_priority_count: number;
  critical_priority_count: number;
};

export type PlatformTicketsResponse = {
  tickets: PlatformSupportTicket[];
  summary: PlatformTicketSummary;
};

export type PlatformTicketFilters = {
  schoolId?: string;
  status?: PlatformTicketStatus;
  priority?: PlatformTicketPriority;
  module?: string;
  search?: string;
};

export type UpdatePlatformTicketPayload = {
  status?: PlatformTicketStatus;
  super_admin_reply?: string | null;
};

export type CreatePlatformSupportTicketPayload = {
  module_name: string;
  page_route: string;
  source_platform: 'WEB_ADMIN';
  subject: string;
  description: string;
  priority: PlatformTicketPriority;
  screenshot_data: string | null;
  technical_meta: Record<string, unknown>;
};

export type PlatformTicketFeedbackPayload = {
  rating: number;
  feedback_comment?: string | null;
};

export type PlatformSupportTicketCreateResult = {
  success: boolean;
  message: string;
  data: PlatformSupportTicket;
  duplicateWarning: Pick<PlatformSupportTicket, 'id' | 'ticket_no' | 'status' | 'subject'> | null;
};

export const api = {
  // Auth
  auth: {
    me: async (): Promise<CurrentUserProfile> => {
      return request<CurrentUserProfile>('/auth/me');
    },

    getSchoolBranding: async (code: string): Promise<PublicSchoolBranding | null> => {
      return request<PublicSchoolBranding | null>(
        `/auth/school-branding?code=${encodeURIComponent(code)}`
      );
    },

    login: async (identifier: string, password: string): Promise<LoginResponse['data']> => {
      const res = await request<LoginResponse['data']>('/auth/login', {
        method: 'POST',
        headers: { 'X-Client-Platform': 'web' },
        body: JSON.stringify({ identifier, password, clientType: 'web' }),
      });
      return res;
    },

    logout: async (): Promise<void> => {
      await logoutSession();
    },

    changePassword: async (
      currentPassword: string,
      newPassword: string
    ): Promise<{ success: boolean; message: string }> => {
      return request<{ success: boolean; message: string }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
    },

    getForgotRequirements: async (
      identifier: string
    ): Promise<{
      userType: string;
      identifier: string;
      maskedPhone?: string;
      maskedDob?: string;
      prompt: string;
    }> => {
      return request<{
        userType: string;
        identifier: string;
        maskedPhone?: string;
        maskedDob?: string;
        prompt: string;
      }>(`/auth/forgot-password/requirements?identifier=${encodeURIComponent(identifier)}`);
    },

    verifyForgotChallenge: async (payload: {
      identifier: string;
      phone?: string;
      dob?: string;
      email?: string;
    }): Promise<{
      resetToken: string;
      userType: string;
      name: string;
    }> => {
      return request<{
        resetToken: string;
        userType: string;
        name: string;
      }>('/auth/forgot-password/verify', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    resetPasswordWithToken: async (
      resetToken: string,
      newPassword: string
    ): Promise<{ message: string }> => {
      return request<{ message: string }>('/auth/forgot-password/reset', {
        method: 'POST',
        body: JSON.stringify({ resetToken, newPassword }),
      });
    },
  },

  // Admin Command Center & Core
  admin: {
    getDashboardSummary: async (
      params?: string | { date?: string; classId?: string; sectionId?: string; month?: string }
    ): Promise<DashboardSummaryResponse> => {
      if (typeof params === 'string') {
        const query = params ? `?date=${encodeURIComponent(params)}` : '';
        return request<DashboardSummaryResponse>(`/admin/dashboard/summary${query}`);
      }
      const q = new URLSearchParams();
      if (params?.date) q.append('date', params.date);
      if (params?.classId && params.classId !== 'ALL') q.append('class_id', params.classId);
      if (params?.sectionId && params.sectionId !== 'ALL') q.append('section_id', params.sectionId);
      if (params?.month && params.month !== 'CURRENT') q.append('month', params.month);
      const queryStr = q.toString() ? `?${q.toString()}` : '';
      return request<DashboardSummaryResponse>(`/admin/dashboard/summary${queryStr}`);
    },

    getTimetableGrid: async (
      classId: string,
      sectionId: string
    ): Promise<TimetableGridResponse> => {
      return request<TimetableGridResponse>(
        `/admin/timetable/grid?class_id=${encodeURIComponent(classId)}&section_id=${encodeURIComponent(sectionId)}`
      );
    },

    saveTimetableGrid: async (payload: {
      class_id: string;
      section_id: string;
      academic_year_id?: string;
      slots: TimetableSlotEntry[];
    }): Promise<TimetableGridResponse> => {
      return request<TimetableGridResponse>('/admin/timetable/grid', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    getTeachers: async (): Promise<any[]> => {
      return request<any[]>('/admin/staff/teachers');
    },

    getTeacherTimetable: async (teacherId: string): Promise<any[]> => {
      return request<any[]>(`/admin/timetable/teacher/${encodeURIComponent(teacherId)}`);
    },

    getSubstitutions: async (date?: string): Promise<any[]> => {
      const query = date ? `?date=${encodeURIComponent(date)}` : '';
      return request<any[]>(`/admin/timetable/substitutions${query}`);
    },

    assignSubstitution: async (payload: {
      timetable_slot_id: string;
      substitution_date: string;
      original_teacher_id: string;
      substitute_teacher_id: string;
      remarks?: string;
    }): Promise<any> => {
      return request('/admin/timetable/substitutions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    deleteSubstitution: async (id: string): Promise<any> => {
      return request(`/admin/timetable/substitutions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },

    getStudents: async (filters?: {
      class_id?: string;
      section_id?: string;
      class_ids?: string[];
      section_ids?: string[];
      search?: string;
      /** Students of this session; blank = current session */
      session_id?: string;
      is_active?: boolean | 'all';
    }): Promise<any[]> => {
      const params = new URLSearchParams();
      if (filters?.session_id) params.set('session_id', filters.session_id);
      if (filters?.is_active !== undefined) params.set('is_active', String(filters.is_active));
      if (filters?.class_id) params.set('class_id', filters.class_id);
      if (filters?.section_id) params.set('section_id', filters.section_id);
      if (filters?.class_ids && filters.class_ids.length > 0) {
        params.set('class_ids', filters.class_ids.join(','));
      }
      if (filters?.section_ids && filters.section_ids.length > 0) {
        params.set('section_ids', filters.section_ids.join(','));
      }
      if (filters?.search) params.set('search', filters.search);
      const qs = params.toString() ? `?${params.toString()}` : '';
      return request<any[]>(`/admin/students${qs}`);
    },

    createStudent: async (payload: any): Promise<any> => {
      return request<any>('/admin/students', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    bulkUploadStudents: async (students: any[], sessionId?: string): Promise<any> => {
      return request<any>('/admin/students/bulk-upload', {
        method: 'POST',
        body: JSON.stringify({ students, ...(sessionId ? { sessionId } : {}) }),
      });
    },

    getStudentDetails: async (id: string): Promise<any> => {
      return request<any>(`/admin/students/${encodeURIComponent(id)}`);
    },

    updateStudent: async (id: string, payload: any): Promise<any> => {
      return request<any>(`/admin/students/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },

    updateStudentStatus: async (
      studentId: string,
      is_active: boolean
    ): Promise<{ id: string; user_id: string; is_active: boolean }> => {
      return request<{ id: string; user_id: string; is_active: boolean }>(
        `/admin/students/${encodeURIComponent(studentId)}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify({ is_active }),
        }
      );
    },

    uploadPhoto: async (file: File): Promise<{
      photoUrl: string;
      publicId?: string;
      format?: string;
      bytes?: number;
    }> => {
      const formData = new FormData();
      formData.append('photo', file);
      const url = `${API_BASE_URL}/admin/upload/photo`;
      const response = await authFetch(url, {
        method: 'POST',
        body: formData,
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new ApiError(
          json.error || json.message || 'Failed to upload photo',
          response.status,
          json.details
        );
      }
      return json.data;
    },

    updateStudentPhoto: async (id: string, photo_url: string): Promise<any> => {
      return request<any>(`/admin/students/${encodeURIComponent(id)}/photo`, {
        method: 'PATCH',
        body: JSON.stringify({ photo_url }),
      });
    },

    deleteStudentPhoto: async (id: string): Promise<any> => {
      return request<any>(`/admin/students/${encodeURIComponent(id)}/photo`, {
        method: 'DELETE',
      });
    },

    updateStaffPhoto: async (id: string, photoUrl: string): Promise<any> => {
      return request<any>(`/admin/staff/${encodeURIComponent(id)}/photo`, {
        method: 'PATCH',
        body: JSON.stringify({ photo_url: photoUrl }),
      });
    },

    deleteStaffPhoto: async (id: string): Promise<any> => {
      return request<any>(`/admin/staff/${encodeURIComponent(id)}/photo`, {
        method: 'DELETE',
      });
    },

    resetStudentPassword: async (id: string, password?: string): Promise<any> => {
      return request<any>(`/admin/students/${encodeURIComponent(id)}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
    },

    updateStudentUsername: async (id: string, username: string): Promise<any> => {
      return request<any>(`/admin/students/${encodeURIComponent(id)}/username`, {
        method: 'PATCH',
        body: JSON.stringify({ username }),
      });
    },

    resetStaffPassword: async (id: string, password?: string): Promise<any> => {
      return request<any>(`/admin/staff/${encodeURIComponent(id)}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
    },

    // Staff Directory & Management
    getAllStaff: async (search?: string, isActive?: boolean): Promise<any[]> => {
      const params = new URLSearchParams();
      if (search) params.append('search', search);
      if (isActive !== undefined) params.append('is_active', String(isActive));
      const qs = params.toString() ? `?${params.toString()}` : '';
      return request<any[]>(`/admin/staff${qs}`);
    },

    createStaff: async (payload: any): Promise<any> => {
      return request('/admin/staff', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    bulkUploadStaff: async (staff: any[]): Promise<any> => {
      return request('/admin/staff/bulk-upload', {
        method: 'POST',
        body: JSON.stringify({ staff }),
      });
    },

    updateStaff: async (id: string, payload: any): Promise<any> => {
      return request(`/admin/staff/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },

    deleteStaff: async (id: string): Promise<any> => {
      return request(`/admin/staff/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },

    // Academic Class Teacher & Subject Teacher Allocations
    getAcademicAllocations: async (): Promise<any> => {
      return request<any>('/admin/academics/allocations');
    },

    saveAcademicAllocations: async (payload: {
      class_id: string;
      section_id: string;
      class_teacher_id?: string | null;
      subject_allocations?: Array<{ subject_id: string; teacher_id: string | null }>;
    }): Promise<any> => {
      return request<any>('/admin/academics/allocations', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    // Real-Time 360-Degree Dashboard Inspection
    getStudentInspection: async (id: string): Promise<any> => {
      return request<any>(`/admin/dashboard/student-inspect/${encodeURIComponent(id)}`);
    },

    getTeacherInspection: async (id: string): Promise<any> => {
      return request<any>(`/admin/dashboard/teacher-inspect/${encodeURIComponent(id)}`);
    },

    // Homework Management (View & Assign)
    getHomework: async (filters?: {
      class_id?: string;
      section_id?: string;
      subject_id?: string;
      search?: string;
    }): Promise<any[]> => {
      const params = new URLSearchParams();
      if (filters?.class_id) params.set('class_id', filters.class_id);
      if (filters?.section_id) params.set('section_id', filters.section_id);
      if (filters?.subject_id) params.set('subject_id', filters.subject_id);
      if (filters?.search) params.set('search', filters.search);
      const qs = params.toString() ? `?${params.toString()}` : '';
      return request<any[]>(`/admin/homework${qs}`);
    },

    createHomework: async (payload: {
      class_id: string;
      section_id: string;
      subject_id: string;
      staff_id?: string;
      title: string;
      description?: string;
      assigned_date?: string;
      due_date: string;
      attachment_name?: string;
      attachmentName?: string;
      s3_attachment_key?: string;
      s3AttachmentKey?: string;
    }): Promise<any> => {
      return request('/admin/homework', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    updateHomework: async (
      id: string,
      payload: {
        class_id?: string;
        section_id?: string;
        subject_id?: string;
        staff_id?: string;
        title?: string;
        description?: string;
        assigned_date?: string;
        due_date?: string;
        attachment_name?: string;
        attachmentName?: string;
        s3_attachment_key?: string;
        s3AttachmentKey?: string;
      }
    ): Promise<any> => {
      return request(`/admin/homework/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },

    deleteHomework: async (id: string): Promise<any> => {
      return request(`/admin/homework/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },

    uploadHomeworkAttachment: async (file: File): Promise<{
      fileKey: string;
      attachmentUrl: string;
      attachmentName: string;
      sizeBytes: number;
      format: string;
    }> => {
      const url = `${API_BASE_URL}/homework/attachment-upload?fileName=${encodeURIComponent(file.name)}`;
      const response = await authFetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
        },
        body: file,
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new ApiError(
          json.error || json.message || 'Failed to upload homework attachment',
          response.status,
          json.details
        );
      }
      return json.data;
    },

    // Feedback & Complaints
    getFeedback: async (): Promise<{ feedback: any[]; complaints: any[] }> => {
      return request<{ feedback: any[]; complaints: any[] }>('/admin/feedback');
    },

    updateComplaintStatus: async (
      id: string,
      payload: { status: string; resolution_notes?: string }
    ): Promise<any> => {
      return request(`/admin/complaints/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },

    // Study Materials & Academic Repository (Live sync with Student & Teacher Apps)
    getMaterials: async (filters?: {
      class_id?: string;
      section_id?: string;
      subject_id?: string;
      type?: string;
      search?: string;
    }): Promise<any[]> => {
      const params = new URLSearchParams();
      if (filters?.class_id) params.set('class_id', filters.class_id);
      if (filters?.section_id) params.set('section_id', filters.section_id);
      if (filters?.subject_id) params.set('subject_id', filters.subject_id);
      if (filters?.type && filters.type !== 'ALL') params.set('type', filters.type);
      if (filters?.search) params.set('search', filters.search);
      const qs = params.toString() ? `?${params.toString()}` : '';
      return request<any[]>(`/admin/materials${qs}`);
    },

    uploadMaterialFile: async (file: File): Promise<{
      fileKey: string;
      fileUrl: string;
      fileName: string;
      sizeBytes: number;
      contentType: string;
    }> => {
      const url = `${API_BASE_URL}/materials/upload?fileName=${encodeURIComponent(file.name)}`;
      const response = await authFetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
        },
        body: file,
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new ApiError(
          json.error || json.message || 'Failed to upload study material file',
          response.status,
          json.details
        );
      }
      return json.data;
    },

    createMaterial: async (payload: {
      class_id: string;
      section_id?: string;
      subject_id: string;
      staff_id?: string;
      title: string;
      description?: string;
      material_type?: string;
      file_name: string;
      file_size_bytes?: number;
      content_type?: string;
      s3_file_key?: string;
    }): Promise<any> => {
      return request('/admin/materials', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    updateMaterial: async (
      id: string,
      payload: {
        class_id?: string;
        section_id?: string | null;
        subject_id?: string;
        title?: string;
        description?: string;
        material_type?: string;
        file_name?: string;
      }
    ): Promise<any> => {
      return request(`/admin/materials/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },

    deleteMaterial: async (id: string): Promise<any> => {
      return request(`/admin/materials/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },

    getMaterialDownloadUrl: async (id: string): Promise<{ downloadUrl: string; fileName: string; isMock: boolean }> => {
      return request<{ downloadUrl: string; fileName: string; isMock: boolean }>(`/materials/${encodeURIComponent(id)}/download-url`);
    },

    getTenantConfig: async (): Promise<any> => {
      return request('/admin/tenant-config');
    },

    updateTenantConfig: async (payload: { name?: string; contactEmail?: string; contactPhone?: string; address?: string; branding?: any; features?: any }): Promise<any> => {
      return request('/admin/tenant-config', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },
  },

  // Academics & Exams Lookups
  academics: {
    getSubjects: async (): Promise<SubjectItem[]> => {
      return request<SubjectItem[]>('/academics/subjects');
    },
    getSubjectsMaster: async (): Promise<SubjectMasterItem[]> => {
      return request<SubjectMasterItem[]>('/academics/subjects/master');
    },
    createSubject: async (payload: { name: string; code: string; type?: string; class_ids?: string[] }): Promise<any> => {
      return request<any>('/academics/subjects', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    updateSubject: async (id: string, payload: { name?: string; code?: string; type?: string; is_active?: boolean; class_ids?: string[] }): Promise<any> => {
      return request<any>(`/academics/subjects/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },
    deleteSubject: async (id: string): Promise<any> => {
      return request<any>(`/academics/subjects/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },
    getClasses: async (): Promise<ClassItem[]> => {
      return request<ClassItem[]>('/academics/classes');
    },
  },

  // Notices Management (Live sync with Student and Teacher Apps)
  notices: {
    list: async (): Promise<AdminNoticeItem[]> => {
      return request<AdminNoticeItem[]>('/notices');
    },
    create: async (data: {
      title: string;
      content: string;
      target_role?: string;
      target_class_id?: string | null;
      target_section_id?: string | null;
      target_student_id?: string | null;
      priority?: 'INFO' | 'NORMAL' | 'URGENT';
      channel?: 'IN_APP' | 'PUSH' | 'SMS' | 'EMAIL';
    }): Promise<AdminNoticeItem> => {
      return request<AdminNoticeItem>('/notices', {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },
    delete: async (id: string): Promise<any> => {
      return request(`/notices/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },
  },

  // Leave Management (Dual-visibility Approvals)
  leaves: {
    getStaffManagementQueue: async (filters?: {
      status?: string;
      timeframe?: string;
      search?: string;
    }): Promise<any[]> => {
      const params = new URLSearchParams();
      if (filters?.status && filters.status !== 'ALL') params.set('status', filters.status);
      if (filters?.timeframe && filters.timeframe !== 'all') params.set('timeframe', filters.timeframe);
      if (filters?.search?.trim()) params.set('search', filters.search.trim());
      const qs = params.toString() ? `?${params.toString()}` : '';
      return request<any[]>(`/leaves/staff/management-queue${qs}`);
    },

    updateStudentLeaveStatus: async (
      id: string,
      status: 'APPROVED' | 'REJECTED',
      remarks?: string
    ): Promise<any> => {
      return request(`/leaves/student/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, remarks }),
      });
    },

    decideStaffLeave: async (
      id: string,
      decision: 'APPROVED' | 'REJECTED',
      comment?: string
    ): Promise<any> => {
      return request(`/leaves/staff/${encodeURIComponent(id)}/decide`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, comment }),
      });
    },
  },

  // Fee Management & Collections (Live sync with Student Receipts)
  attendance: {
    getClassStudentAttendance: async (
      classId: string,
      sectionId: string,
      date: string
    ): Promise<any[]> => {
      return request<any[]>(
        `/attendance/student/class/${encodeURIComponent(classId)}/${encodeURIComponent(sectionId)}?date=${encodeURIComponent(date)}`
      );
    },

    markStudentAttendance: async (payload: {
      class_id: string;
      section_id: string;
      attendance_date: string;
      records: Array<{ student_id: string; status: 'PRESENT' | 'ABSENT'; remarks?: string | null }>;
    }): Promise<any> => {
      return request('/attendance/student', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    getAllStaffAttendance: async (date: string): Promise<any[]> => {
      return request<any[]>(
        `/attendance/staff/management-overview?date=${encodeURIComponent(date)}`
      );
    },

    markStaffAttendance: async (payload: {
      attendance_date: string;
      records: Array<{
        staffId: string;
        status: 'PRESENT' | 'ABSENT';
        inTime?: string | null;
        outTime?: string | null;
        remarks?: string | null;
      }>;
    }): Promise<any> => {
      return request('/attendance/staff', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
  },

  // Level 1: Super Admin (Platform Owner)
  superAdmin: {
    getMetrics: async (): Promise<SuperAdminMetrics> => {
      return request<SuperAdminMetrics>('/super-admin/metrics');
    },

    getSchools: async (filters?: { search?: string; status?: string; plan?: string }): Promise<SchoolRecord[]> => {
      const params = new URLSearchParams();
      if (filters?.search) params.append('search', filters.search);
      if (filters?.status) params.append('status', filters.status);
      if (filters?.plan) params.append('plan', filters.plan);
      const queryStr = params.toString() ? `?${params.toString()}` : '';
      return request<SchoolRecord[]>(`/super-admin/schools${queryStr}`);
    },

    getSchoolById: async (schoolId: string): Promise<any> => {
      return request(`/super-admin/schools/${encodeURIComponent(schoolId)}`);
    },

    onboardSchool: async (payload: OnboardSchoolPayload): Promise<{ school: SchoolRecord; adminCredentials: any }> => {
      return request('/super-admin/schools', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    updateSchoolStatus: async (schoolId: string, status: 'ACTIVE' | 'SUSPENDED'): Promise<any> => {
      return request(`/super-admin/schools/${encodeURIComponent(schoolId)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
    },

    updateSchoolPlan: async (schoolId: string, payload: { plan: string; maxStudents?: number; subscriptionExpiresAt?: string }): Promise<any> => {
      return request(`/super-admin/schools/${encodeURIComponent(schoolId)}/plan`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },

    restoreCredentials: async (): Promise<any> => {
      return request('/super-admin/restore-credentials', {
        method: 'POST',
      });
    },

    updateSchoolConfig: async (
      schoolId: string,
      payload: {
        name?: string;
        contactEmail?: string;
        contactPhone?: string;
        address?: string;
        websiteUrl?: string | null;
        branding?: any;
        features?: any;
        menuConfig?: any;
      }
    ): Promise<any> => {
      return request(`/super-admin/schools/${encodeURIComponent(schoolId)}/config`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },

    getPlatformTickets: async (
      filters: PlatformTicketFilters = {}
    ): Promise<PlatformTicketsResponse> => {
      const params = new URLSearchParams();
      if (filters.schoolId) params.set('schoolId', filters.schoolId);
      if (filters.status) params.set('status', filters.status);
      if (filters.priority) params.set('priority', filters.priority);
      const moduleName = filters.module?.trim();
      const search = filters.search?.trim();
      if (moduleName) params.set('module', moduleName);
      if (search) params.set('search', search);
      const query = params.toString();
      return request<PlatformTicketsResponse>(
        `/super-admin/tickets${query ? `?${query}` : ''}`
      );
    },

    updatePlatformTicket: async (
      ticketId: string,
      payload: UpdatePlatformTicketPayload
    ): Promise<PlatformSupportTicket> => {
      return request<PlatformSupportTicket>(
        `/super-admin/tickets/${encodeURIComponent(ticketId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      );
    },
  },

  support: {
    getMySchoolTickets: async (): Promise<PlatformSupportTicket[]> => {
      return request<PlatformSupportTicket[]>('/support/platform-tickets/my-school');
    },

    submitPlatformTicketFeedback: async (
      ticketId: string,
      payload: PlatformTicketFeedbackPayload
    ): Promise<PlatformSupportTicket> => {
      return request<PlatformSupportTicket>(
        `/support/platform-tickets/${encodeURIComponent(ticketId)}/feedback`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
    },

    createPlatformTicket: async (
      payload: CreatePlatformSupportTicketPayload
    ): Promise<PlatformSupportTicketCreateResult> => {
      return request<PlatformSupportTicketCreateResult>(
        '/support/platform-tickets',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        false
      );
    },
  },
};

/** Low-level JSON request with the session token; for screens that do not have a helper in `api` yet. */
export { request as apiRequest };

export interface PopupConfig {
  enabled: boolean;
  title: string | null;
  session_label: string | null;
  phone: string | null;
  cta_text: string | null;
  cta_href: string | null;
  image_url: string | null;
  expires_at: string | null;
  updated_at: string | null;
}

export interface PopupUpdateInput {
  enabled: boolean;
  title: string | null;
  session_label: string | null;
  phone: string | null;
  cta_text: string | null;
  cta_href: string | null;
  expires_at: string | null;
}

export async function getPopup(): Promise<PopupConfig> {
  return request<PopupConfig>('/activities/popup');
}

export async function updatePopup(payload: PopupUpdateInput): Promise<PopupConfig> {
  return request<PopupConfig>('/activities/popup', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function uploadPopupImage(file: File): Promise<PopupConfig> {
  const formData = new FormData();
  formData.append('photo', file);
  const response = await authFetch(`${API_BASE_URL}/activities/popup/image`, {
    method: 'POST',
    body: formData,
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && typeof window !== 'undefined') {
      clearSession();
      if (!window.location.pathname.includes('/login')) {
        window.location.href = '/login';
      }
    }
    throw new ApiError(
      json.error || json.message || `Request failed with status ${response.status}`,
      response.status,
      json.details
    );
  }
  return (json.data ?? json) as PopupConfig;
}

export async function deletePopupImage(): Promise<PopupConfig> {
  return request<PopupConfig>('/activities/popup/image', {
    method: 'DELETE',
  });
}
