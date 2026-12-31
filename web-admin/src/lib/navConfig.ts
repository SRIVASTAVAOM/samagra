import {
  LayoutDashboard,
  Users,
  UserPlus,
  ArrowUpCircle,
  IdCard,
  FileText,
  FileCog,
  Receipt,
  Wallet,
  BarChart3,
  SlidersHorizontal,
  UserCheck,
  ClipboardCheck,
  ClipboardList,
  PenLine,
  FileSpreadsheet,
  CalendarDays,
  CalendarCog,
  Armchair,
  BookOpen,
  FolderOpen,
  Images,
  UserCog,
  CalendarCheck2,
  Megaphone,
  Bell,
  MessageSquare,
  FileBarChart,
  Database,
  CalendarRange,
  Layers,
  Library,
  Settings,
  Building2,
  ShieldCheck,
  Lock,
  ShoppingBag,
  Shirt,
  ConciergeBell,
  HelpCircle,
  BookUser,
  DoorOpen,
  NotebookPen,
  ReceiptIndianRupee,
  Globe,
  type LucideIcon,
} from 'lucide-react';
import { isSchoolModuleEnabledForPath } from './schoolModules';

/**
 * Single source of truth for the admin menu. Both the top header menu and the
 * sidebar render from this list, so a menu added here shows up in both layouts.
 *
 * An item without `href` is a planned screen: it is shown as "Soon" and is not clickable.
 */
/** `section` puts a small heading above the item in the header dropdown (e.g. Exams, Notices inside Academics). */
export type NavItem = { name: string; href?: string; icon: LucideIcon; section?: string };
export type NavGroup = { title: string; icon: LucideIcon; items: NavItem[] };

export const schoolNav: NavGroup[] = [
  {
    title: 'Dashboard',
    icon: LayoutDashboard,
    items: [{ name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard }],
  },
  {
    title: 'Front Desk',
    icon: ConciergeBell,
    items: [
      { name: 'Admission Query', href: '/front-desk/admission-query', icon: HelpCircle },
      { name: 'Add Visitor', href: '/front-desk/add-visitor', icon: BookUser },
      { name: 'Half Day', href: '/front-desk/half-day', icon: DoorOpen },
      { name: 'HRM', href: '/front-desk/hrm', icon: UserCog },
    ],
  },
  {
    title: 'Students',
    icon: Users,
    items: [
      { name: 'Admission', href: '/students/admission', icon: UserPlus },
      { name: 'Student List', href: '/students', icon: Users },
      { name: 'Promote Class', href: '/students/promote', icon: ArrowUpCircle },
      { name: 'Generate Transfer Certificate', href: '/students/tc', icon: FileText },
      { name: 'ID Card', icon: IdCard },
      { name: 'Student Report', href: '/students/reports', icon: FileBarChart, section: 'Reports' },
    ],
  },
  {
    title: 'Fees',
    icon: Receipt,
    items: [
      { name: 'Collect Fee', href: '/fees', icon: Receipt },
      { name: 'Receipts & Cheques', href: '/fees/receipts', icon: Wallet },
      { name: 'Fee Structure', href: '/fees/setup', icon: SlidersHorizontal },
      { name: 'Upload Fees', href: '/fees/upload', icon: FileSpreadsheet },
      { name: 'Fee Reports & Due List', href: '/fees/reports', icon: BarChart3, section: 'Reports' },
      { name: 'Book & Stationery', href: '/fees/books', icon: ShoppingBag, section: 'Store' },
      { name: 'School Uniform', href: '/fees/uniforms', icon: Shirt, section: 'Store' },
      { name: 'Store Reports', href: '/fees/store-reports', icon: BarChart3, section: 'Store' },
    ],
  },
  {
    title: 'Expenses',
    icon: ReceiptIndianRupee,
    items: [{ name: 'Daily Expense', href: '/expenses', icon: ReceiptIndianRupee }],
  },
  {
    title: 'Attendance',
    icon: UserCheck,
    items: [
      { name: 'Student Attendance', href: '/attendance/students', icon: UserCheck },
      { name: 'Staff Attendance', href: '/attendance/staff', icon: ClipboardCheck },
      { name: 'Attendance Report', href: '/students/reports?r=attendance-register', icon: FileBarChart, section: 'Reports' },
    ],
  },
  {
    title: 'Academics',
    icon: BookOpen,
    items: [
      { name: 'Class Timetable', href: '/timetable', icon: CalendarDays },
      { name: 'Timetable Generation', href: '/academics/timetable-generation', icon: CalendarCog },
      { name: 'Exam Sitting Arrangement', href: '/academics/exam-sitting', icon: Armchair },
      { name: 'Homework', href: '/homework', icon: BookOpen },
      { name: 'Log Diary', href: '/log-diary', icon: NotebookPen },
      { name: 'Study Material', href: '/academics/study-material', icon: FolderOpen },
      { name: 'Exam Setup', href: '/academics/exam-setup', icon: ClipboardList, section: 'Exams' },
      { name: 'Activity', href: '/academics/activity', icon: Images },
      { name: 'Marks Entry', href: '/academics/marks-entry', icon: PenLine, section: 'Exams' },
      { name: 'Report Cards', icon: FileSpreadsheet, section: 'Exams' },
      { name: 'Notices & Circulars', href: '/notices', icon: Megaphone, section: 'Notices' },
      { name: 'Push Notifications', href: '/notifications', icon: Bell, section: 'Notices' },
      { name: 'Feedback & Grievances', href: '/feedback', icon: MessageSquare, section: 'Notices' },
    ],
  },
  {
    title: 'Staff',
    icon: UserCog,
    items: [
      { name: 'Staff List', href: '/staff', icon: UserCog },
      { name: 'Staff Leaves', href: '/leaves/staff', icon: CalendarCheck2 },
      { name: 'Payroll', href: '/staff/payroll', icon: Wallet },
    ],
  },
  {
    title: 'Masters',
    icon: Database,
    items: [
      { name: 'Session', href: '/masters/session', icon: CalendarRange },
      { name: 'Class & Section', href: '/masters/classes', icon: Layers },
      { name: 'Subjects', href: '/subjects', icon: Library },
      { name: 'Teacher Allocations', href: '/academics/allocations', icon: UserCog },
      { name: 'Document Templates', href: '/masters/document-templates', icon: FileCog },
    ],
  },
  {
    title: 'Website',
    icon: Globe,
    items: [{ name: 'Website Manager', href: '/website', icon: Globe }],
  },
  {
    title: 'Settings',
    icon: Settings,
    items: [
      { name: 'School Profile', href: '/settings', icon: Building2 },
      { name: 'Users & Roles', href: '/settings/users', icon: ShieldCheck },
      { name: 'My Profile & Password', href: '/profile', icon: Lock },
    ],
  },
];

export const TEACHER_ACTIVITY = '/academics/activity';
const marksItem: NavItem = { name: 'Marks Entry', href: '/academics/marks-entry', icon: PenLine };
const teacherActivityOn = () => isSchoolModuleEnabledForPath(TEACHER_ACTIVITY);

/**
 * Teachers on the web panel can open Marks Entry, Activity (when the school has it) and their own profile.
 * The first menu is worked out each time it is drawn, because the module can be turned on or off at any time.
 */
export const teacherNav: NavGroup[] = [
  {
    icon: PenLine,
    get title() { return teacherActivityOn() ? 'Academics' : 'Marks Entry'; },
    get items() { return teacherActivityOn() ? [marksItem, { name: 'Activity', href: TEACHER_ACTIVITY, icon: Images }] : [marksItem]; },
  },
  { title: 'Account', icon: UserCog, items: [{ name: 'My Profile', href: '/profile', icon: UserCog }] },
];
export const TEACHER_HOME = '/academics/marks-entry';

/** A teacher (not an admin) signed in to the web panel. */
export const isTeacherOnly = (roles?: string[]) => !!roles?.includes('TEACHER') && !roles.includes('ADMIN') && !roles.includes('SUPER_ADMIN');

export function normalizePathname(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

export const superAdminNav: NavGroup[] = [
  {
    title: 'Platform',
    icon: Building2,
    items: [
      { name: 'Schools', href: '/super-admin', icon: Building2 },
      { name: 'Document Templates', href: '/super-admin/document-templates', icon: FileCog },
    ],
  },
  {
    title: 'Account',
    icon: UserCog,
    items: [{ name: 'My Profile', href: '/profile', icon: UserCog }],
  },
];

/** The menu item for a path is the one with the longest matching href, so /fees/setup does not also light up /fees. */
export function activeHref(pathname: string, groups: NavGroup[]): string | null {
  const currentPath = normalizePathname(pathname);
  let best: string | null = null;
  for (const g of groups) for (const i of g.items) {
    if (!i.href) continue;
    const href = normalizePathname(i.href);
    if (currentPath === href || currentPath.startsWith(href + '/')) {
      if (!best || href.length > best.length) best = href;
    }
  }
  return best;
}

export type NavLayout = 'header' | 'sidebar';
const LAYOUT_KEY = 'samagra_nav_layout';

/** Header is the default; the choice is remembered per browser. Storage can be unavailable, so reads and writes never throw. */
export function readNavLayout(): NavLayout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'sidebar' ? 'sidebar' : 'header';
  } catch {
    return 'header';
  }
}

export function saveNavLayout(layout: NavLayout) {
  try {
    localStorage.setItem(LAYOUT_KEY, layout);
  } catch {
    /* ignore: the switch still works for this visit */
  }
}
