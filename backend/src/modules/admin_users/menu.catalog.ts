/**
 * Menus and sub-menus an admin user can be given. Keys are the page paths of
 * the web panel menu (web-admin/src/lib/navConfig.ts) and must stay in step.
 * Dashboard is always allowed.
 */
export interface MenuItem { key: string; label: string }
export interface MenuGroup { title: string; items: MenuItem[] }

export const MENU: MenuGroup[] = [
  { title: 'Front Desk', items: [
    { key: '/front-desk/admission-query', label: 'Admission Query' },
    { key: '/front-desk/add-visitor', label: 'Add Visitor' },
    { key: '/front-desk/half-day', label: 'Half Day' },
    { key: '/front-desk/hrm', label: 'HRM' },
  ] },
  { title: 'Students', items: [
    { key: '/students/admission', label: 'Admission' },
    { key: '/students', label: 'Student List' },
    { key: '/students/promote', label: 'Promote Class' },
    { key: '/students/tc', label: 'Generate Transfer Certificate' },
    { key: '/students/reports', label: 'Student Report' },
  ] },
  { title: 'Fees', items: [
    { key: '/fees', label: 'Collect Fee' },
    { key: '/fees/receipts', label: 'Receipts & Cheques' },
    { key: '/fees/setup', label: 'Fee Structure' },
    { key: '/fees/upload', label: 'Upload Fees' },
    { key: '/fees/reports', label: 'Fee Reports & Due List' },
  ] },
  { title: 'Book & Stationery Store', items: [
    { key: 'store:book:menu', label: 'Menu Visibility' },
    { key: 'store:book:master_view', label: 'View Master' },
    { key: 'store:book:master_edit', label: 'Add / Edit Master' },
    { key: 'store:book:sale_create', label: 'Student Sale' },
    { key: 'store:book:sales_view', label: 'View Sales History' },
    { key: 'store:book:payment', label: 'Payment & Receipt' },
    { key: 'store:book:reports', label: 'View Reports' },
    { key: 'store:book:sale_cancel', label: 'Cancel Sale' },
  ] },
  { title: 'School Uniform Store', items: [
    { key: 'store:uniform:menu', label: 'Menu Visibility' },
    { key: 'store:uniform:master_view', label: 'View Master' },
    { key: 'store:uniform:master_edit', label: 'Add / Edit Master' },
    { key: 'store:uniform:sale_create', label: 'Student Sale' },
    { key: 'store:uniform:sales_view', label: 'View Sales History' },
    { key: 'store:uniform:payment', label: 'Payment & Receipt' },
    { key: 'store:uniform:reports', label: 'View Reports' },
    { key: 'store:uniform:sale_cancel', label: 'Cancel Sale' },
  ] },
  { title: 'Expenses', items: [
    { key: '/expenses', label: 'Daily Expense' },
  ] },
  { title: 'Attendance', items: [
    { key: '/attendance/students', label: 'Student Attendance' },
    { key: '/attendance/staff', label: 'Staff Attendance' },
    { key: '/students/reports?r=attendance-register', label: 'Attendance Report' },
  ] },
  { title: 'Academics', items: [
    { key: '/timetable', label: 'Class Timetable' },
    { key: '/academics/timetable-generation', label: 'Timetable Generation' },
    { key: '/academics/exam-sitting', label: 'Exam Sitting Arrangement' },
    { key: '/homework', label: 'Homework' },
    { key: '/academics/study-material', label: 'Study Material' },
    { key: '/academics/exam-setup', label: 'Exam Setup' },
    { key: '/academics/activity', label: 'Activity' },
    { key: '/academics/marks-entry', label: 'Marks Entry' },
    { key: '/notices', label: 'Notices & Circulars' },
    { key: '/notifications', label: 'Push Notifications' },
    { key: '/feedback', label: 'Feedback & Grievances' },
  ] },
  { title: 'Staff', items: [
    { key: '/staff', label: 'Staff List' },
    { key: '/leaves/staff', label: 'Staff Leaves' },
    { key: '/staff/payroll', label: 'Payroll' },
  ] },
  { title: 'Masters', items: [
    { key: '/masters/session', label: 'Session' },
    { key: '/masters/classes', label: 'Class & Section' },
    { key: '/subjects', label: 'Subjects' },
    { key: '/academics/allocations', label: 'Teacher Allocations' },
    { key: '/masters/document-templates', label: 'Document Templates' },
  ] },
  { title: 'Settings', items: [
    { key: '/settings', label: 'School Profile' },
    { key: '/settings/users', label: 'Users & Roles' },
  ] },
];

export const MENU_KEYS = new Set(MENU.flatMap((g) => g.items.map((i) => i.key)));
export const FEE_KEYS = ['/fees', '/fees/receipts', '/fees/setup', '/fees/upload', '/fees/reports'];
