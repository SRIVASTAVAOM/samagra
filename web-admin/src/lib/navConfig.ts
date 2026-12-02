import {
  LayoutDashboard,
  Users,
  UserPlus,
  ArrowUpCircle,
  IdCard,
  Receipt,
  Wallet,
  BarChart3,
  SlidersHorizontal,
  UserCheck,
  ClipboardCheck,
  ClipboardList,
  PenLine,
  FileSpreadsheet,
  GraduationCap,
  CalendarDays,
  BookOpen,
  FolderOpen,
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
  type LucideIcon,
} from 'lucide-react';

/**
 * Single source of truth for the admin menu. Both the top header menu and the
 * sidebar render from this list, so a menu added here shows up in both layouts.
 *
 * An item without `href` is a planned screen: it is shown as "Soon" and is not clickable.
 */
export type NavItem = { name: string; href?: string; icon: LucideIcon };
export type NavGroup = { title: string; icon: LucideIcon; items: NavItem[] };

export const schoolNav: NavGroup[] = [
  {
    title: 'Dashboard',
    icon: LayoutDashboard,
    items: [{ name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard }],
  },
  {
    title: 'Students',
    icon: Users,
    items: [
      { name: 'Admission', icon: UserPlus },
      { name: 'Student List', href: '/students', icon: Users },
      { name: 'Promote Class', icon: ArrowUpCircle },
      { name: 'TC / ID Card', icon: IdCard },
    ],
  },
  {
    title: 'Fees',
    icon: Receipt,
    items: [
      { name: 'Collect Fee', href: '/fees', icon: Receipt },
      { name: 'Receipts & Cheques', href: '/fees/receipts', icon: Wallet },
      { name: 'Due List & Reports', href: '/fees/reports', icon: BarChart3 },
      { name: 'Fee Structure', href: '/fees/setup', icon: SlidersHorizontal },
    ],
  },
  {
    title: 'Attendance',
    icon: UserCheck,
    items: [
      { name: 'Student Attendance', href: '/attendance/students', icon: UserCheck },
      { name: 'Staff Attendance', href: '/attendance/staff', icon: ClipboardCheck },
    ],
  },
  {
    title: 'Exams',
    icon: GraduationCap,
    items: [
      { name: 'Exam Setup', icon: ClipboardList },
      { name: 'Marks Entry', icon: PenLine },
      { name: 'Report Cards', href: '/reports/greensheet', icon: FileSpreadsheet },
    ],
  },
  {
    title: 'Academics',
    icon: BookOpen,
    items: [
      { name: 'Class Timetable', href: '/timetable', icon: CalendarDays },
      { name: 'Homework', href: '/homework', icon: BookOpen },
      { name: 'Study Material', href: '/academics/study-material', icon: FolderOpen },
    ],
  },
  {
    title: 'Staff',
    icon: UserCog,
    items: [
      { name: 'Staff List', href: '/staff', icon: UserCog },
      { name: 'Staff Leaves', href: '/leaves/staff', icon: CalendarCheck2 },
    ],
  },
  {
    title: 'Notices',
    icon: Megaphone,
    items: [
      { name: 'Notices & Circulars', href: '/notices', icon: Megaphone },
      { name: 'Push Notifications', href: '/notifications', icon: Bell },
      { name: 'Feedback & Grievances', href: '/feedback', icon: MessageSquare },
    ],
  },
  {
    title: 'Reports',
    icon: FileBarChart,
    items: [
      { name: 'Daily Transactions', href: '/reports/daily-transactions', icon: FileBarChart },
      { name: 'Attendance Report', icon: UserCheck },
      { name: 'Student Report', icon: Users },
    ],
  },
  {
    title: 'Masters',
    icon: Database,
    items: [
      { name: 'Session', icon: CalendarRange },
      { name: 'Class & Section', icon: Layers },
      { name: 'Subjects', href: '/subjects', icon: Library },
      { name: 'Teacher Allocations', href: '/academics/allocations', icon: UserCog },
    ],
  },
  {
    title: 'Settings',
    icon: Settings,
    items: [
      { name: 'School Profile', href: '/settings', icon: Building2 },
      { name: 'Users & Roles', icon: ShieldCheck },
      { name: 'Change Password', icon: Lock },
    ],
  },
];

export const superAdminNav: NavGroup[] = [
  {
    title: 'Platform',
    icon: Building2,
    items: [{ name: 'Schools', href: '/super-admin', icon: Building2 }],
  },
];

/** The menu item for a path is the one with the longest matching href, so /fees/setup does not also light up /fees. */
export function activeHref(pathname: string, groups: NavGroup[]): string | null {
  let best: string | null = null;
  for (const g of groups) for (const i of g.items) {
    if (!i.href) continue;
    if (pathname === i.href || pathname.startsWith(i.href + '/')) {
      if (!best || i.href.length > best.length) best = i.href;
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
