import { Router } from 'express';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { AdminController } from './admin.controller';
import { getStaffEdit } from './staff_edit';
import { MaterialsController } from '../materials/materials.controller';
import { bulkImportMetricsMiddleware } from '../../utils/bulkImportTracer';

const router = Router();

// All Admin web portal endpoints require authentication and ADMIN or SUPER_ADMIN role
router.use(authenticateToken);
// The school's name and branding (read only) are shown in the web header to teachers too
router.get('/tenant-config', requireRole(['ADMIN', 'SUPER_ADMIN', 'TEACHER']), AdminController.getTenantConfig);
router.use(requireRole(['ADMIN', 'SUPER_ADMIN']));

// Require explicit x-school-id header when SUPER_ADMIN accesses school-scoped admin routes without a token schoolId
router.use((req: any, res, next) => {
  if (req.user && (!req.user.schoolId || req.user.schoolId.trim() === '')) {
    const headerSchoolId = req.headers['x-school-id'];
    if (typeof headerSchoolId !== 'string' || headerSchoolId.trim() === '') {
      res.status(400).json({
        success: false,
        error: 'Bad Request: x-school-id header is required when no schoolId is bound to the token',
      });
      return;
    }
    req.user.schoolId = headerSchoolId.trim();
  }
  next();
});

// Web Admin Command Center Dashboard Summary
router.get('/dashboard/summary', AdminController.getDashboardSummary);

// Master Timetable Grid Management
router.get('/timetable/grid', AdminController.getTimetableGrid);
router.post('/timetable/grid', AdminController.saveTimetableGrid);

// Staff Teachers Lookup for Allocations / Substitutions
router.get('/staff/teachers', AdminController.getTeachers);
router.get('/timetable/teacher/:teacherId', AdminController.getTeacherTimetable);

// Timetable Teacher Substitutions (Live sync with Teacher App)
router.get('/timetable/substitutions', AdminController.getSubstitutions);
router.post('/timetable/substitutions', AdminController.assignSubstitution);
router.delete('/timetable/substitutions/:id', AdminController.deleteSubstitution);

// Media Photo Upload & Profile Photo Management
router.post('/upload/photo', AdminController.uploadPhoto);

// Student Directory & Profile Endpoints
router.get('/students', AdminController.getStudentsList);
router.post('/students', AdminController.createStudent);
router.post('/students/bulk-upload', bulkImportMetricsMiddleware('students'), AdminController.bulkUploadStudents);
router.get('/students/:id', AdminController.getStudentDetails);
router.patch('/students/:id', AdminController.updateStudent);
router.patch('/students/:studentId/status', AdminController.updateStudentStatus);
router.patch('/students/:id/photo', AdminController.updateStudentPhoto);
router.delete('/students/:id/photo', AdminController.deleteStudentPhoto);
router.post('/students/:id/reset-password', AdminController.resetStudentPassword);
router.patch('/students/:id/username', AdminController.updateStudentUsername);

// Staff Directory & Management Endpoints (CRUD)
router.get('/staff', AdminController.getAllStaff);
router.post('/staff', AdminController.createStaff);
router.post('/staff/bulk-upload', bulkImportMetricsMiddleware('staff'), AdminController.bulkUploadStaff);
router.patch('/staff/:id', AdminController.updateStaff);
router.patch('/staff/:id/photo', AdminController.updateStaffPhoto);
router.delete('/staff/:id/photo', AdminController.deleteStaffPhoto);
router.post('/staff/:id/reset-password', AdminController.resetStaffPassword);
router.delete('/staff/:id', AdminController.deleteStaff);
router.get('/staff/:id/edit-details', getStaffEdit);

// Academic Class Teacher & Subject Teacher Allocation Hub
router.get('/academics/allocations', AdminController.getAcademicAllocations);
router.post('/academics/allocations', AdminController.saveAcademicAllocations);

// Real-Time Dashboard 360-Degree Inspector
router.get('/dashboard/student-inspect/:id', AdminController.getStudentInspection);
router.get('/dashboard/teacher-inspect/:id', AdminController.getTeacherInspection);

// View & Assign Homework (Upload, assign, edit, delete across classes)
router.get('/homework', AdminController.getAdminHomework);
router.post('/homework', AdminController.createAdminHomework);
router.patch('/homework/:id', AdminController.updateAdminHomework);
router.delete('/homework/:id', AdminController.deleteAdminHomework);

// View Feedback & Student Grievances
router.get('/feedback', AdminController.getAdminFeedback);
router.patch('/complaints/:id', AdminController.updateComplaintStatus);

// Study Material & Academic Repository (Upload, view, edit, delete across school)
router.get('/materials', MaterialsController.getAdminMaterials);
router.post('/materials', MaterialsController.createAdminMaterial);
router.patch('/materials/:id', MaterialsController.updateAdminMaterial);
router.delete('/materials/:id', MaterialsController.deleteAdminMaterial);

// Tenant Configuration (Dynamic Branding & Feature Switches)
router.patch('/tenant-config', AdminController.updateTenantConfig);

export default router;


