'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Users,
  GraduationCap,
  CheckCircle,
  IndianRupee,
  Search,
  AlertCircle,
  Calendar,
  Banknote,
  CreditCard,
  Smartphone,
  Landmark,
  Clock,
  RefreshCw,
  X,
  BookOpen,
  CalendarDays,
  UserCheck,
  AlertTriangle,
  Phone,
  ArrowRight,
  Receipt,
  UserPlus,
  ClipboardCheck,
  Megaphone,
  FileSpreadsheet,
  FolderOpen,
  Cake,
  School,
  Wallet,
  TrendingUp,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useTenant } from '@/context/TenantContext';
import { DashboardSummaryResponse, AcademicMonthFeeSummary } from '@/lib/types';
import { UserAvatar } from '@/components/UserAvatar';

// Local YYYY-MM-DD (toISOString would give yesterday in IST before 05:30).
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const inr = (n: number | undefined | null) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

const toDMY = (iso?: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('-') : '—');

// Indian academic session runs April → March.
const sessionFor = (iso: string) => {
  const [y, m] = iso.split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
};

// Skydash-style palette (light blue, dark blue, purple, coral) on a soft lavender page.
const SKY = {
  primary: '#4B49AC',
  lightBlue: '#7DA0FA',
  darkBlue: '#4747A1',
  purple: '#7978E9',
  coral: '#F3797E',
  paleBlue: '#98BDFF',
  text: '#1F1F1F',
  muted: '#6C7383',
  page: '#F5F7FF',
};

const DEFAULT_BRANDING_LOGOS = new Set(['/samagra-mark.png', '/logo-icon.png']);

const MONTH_OPTIONS = [
  ['CURRENT', 'Current month'],
  ['APR', 'April'], ['MAY', 'May'], ['JUN', 'June'], ['JUL', 'July'],
  ['AUG', 'August'], ['SEP', 'September'], ['OCT', 'October'], ['NOV', 'November'],
  ['DEC', 'December'], ['JAN', 'January'], ['FEB', 'February'], ['MAR', 'March'],
] as const;

const QUICK_LINKS = [
  { label: 'New Admission', href: '/students', icon: UserPlus, color: SKY.lightBlue },
  { label: 'Fee Counter', href: '/fees', icon: Receipt, color: SKY.darkBlue },
  { label: 'Student Attendance', href: '/attendance/students', icon: UserCheck, color: SKY.purple },
  { label: 'Staff Attendance', href: '/attendance/staff', icon: ClipboardCheck, color: SKY.coral },
  { label: 'Homework', href: '/homework', icon: BookOpen, color: '#57B657' },
  { label: 'Timetable', href: '/timetable', icon: CalendarDays, color: SKY.lightBlue },
  { label: 'Notices', href: '/notices', icon: Megaphone, color: '#FFC100' },
  { label: 'Student Reports', href: '/students/reports', icon: FileSpreadsheet, color: SKY.purple },
  { label: 'Study Material', href: '/academics/study-material', icon: FolderOpen, color: SKY.coral },
  { label: 'Fee Reports', href: '/reports/daily-transactions', icon: Wallet, color: SKY.darkBlue },
];

const inputCls =
  'w-full text-xs px-3 py-2 bg-white border border-[#E3E6F5] rounded-lg hover:border-[#C9CCF0] focus:outline-none focus:border-[#7978E9] focus:ring-4 focus:ring-[#7978E9]/15 font-medium text-[#1F1F1F] cursor-pointer transition';

function Card({
  title,
  subtitle,
  action,
  children,
  className = '',
  bodyClassName = 'px-5 pb-5',
  id,
}: {
  title?: string;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) {
  return (
    <section id={id} className={`bg-white rounded-[20px] shadow-[0_4px_24px_rgba(75,73,172,0.06)] overflow-hidden ${className}`}>
      {title && (
        <header className="px-5 pt-5 pb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-semibold text-[15px] text-[#1F1F1F] truncate">{title}</h3>
            {subtitle && <p className="text-xs text-[#6C7383] mt-0.5">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

function LinkBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-xs font-semibold text-[#4B49AC] hover:bg-[#4B49AC]/10 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
    >
      {children}
      <ArrowRight className="w-3.5 h-3.5" />
    </button>
  );
}

function ColorStat({
  label,
  value,
  sub,
  color,
  icon: Icon,
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  sub: React.ReactNode;
  color: string;
  icon: React.ElementType;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ background: color }}
      className="relative overflow-hidden text-left text-white rounded-[20px] p-4 sm:p-5 min-h-[128px] flex flex-col justify-between hover:brightness-105 hover:-translate-y-0.5 transition cursor-pointer shadow-[0_6px_18px_rgba(75,73,172,0.18)]"
    >
      <Icon className="absolute -right-3 -bottom-3 w-20 h-20 text-white/15" />
      <span className="text-sm font-medium text-white/90">{label}</span>
      <span className="text-xl sm:text-[28px] font-bold leading-none tabular-nums my-2 break-all">{value}</span>
      <span className="text-xs text-white/85">{sub}</span>
    </button>
  );
}

/** Simple illustrated school scene for the welcome card (original artwork). */
function SchoolScene() {
  return (
    <svg viewBox="0 0 400 200" className="absolute inset-0 w-full h-full" preserveAspectRatio="xMidYMax slice" aria-hidden>
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7DA0FA" />
          <stop offset="1" stopColor="#C9D8FF" />
        </linearGradient>
      </defs>
      <rect width="400" height="200" fill="url(#sky)" />
      <circle cx="40" cy="52" r="20" fill="#FFD66B" />
      <g fill="#ffffff" opacity="0.9">
        <ellipse cx="110" cy="44" rx="26" ry="9" />
        <ellipse cx="130" cy="38" rx="18" ry="10" />
        <ellipse cx="250" cy="28" rx="22" ry="7" />
        <ellipse cx="266" cy="23" rx="14" ry="8" />
      </g>
      <path d="M0 165 Q100 140 200 160 T400 150 V200 H0Z" fill="#8FD18F" />
      <path d="M0 180 Q120 165 240 178 T400 172 V200 H0Z" fill="#57B657" />
      {/* building */}
      <rect x="140" y="88" width="130" height="78" fill="#FFF6EC" />
      <polygon points="132,90 205,55 278,90" fill="#F3797E" />
      <rect x="196" y="35" width="2" height="24" fill="#4B49AC" />
      <polygon points="198,35 216,40 198,45" fill="#FFC100" />
      <rect x="190" y="126" width="30" height="40" rx="2" fill="#4B49AC" />
      <g fill="#7978E9">
        <rect x="152" y="100" width="20" height="16" rx="2" />
        <rect x="238" y="100" width="20" height="16" rx="2" />
        <rect x="152" y="130" width="20" height="16" rx="2" />
        <rect x="238" y="130" width="20" height="16" rx="2" />
      </g>
      <circle cx="205" cy="80" r="8" fill="#ffffff" stroke="#4B49AC" strokeWidth="2" />
      {/* trees */}
      <rect x="92" y="140" width="5" height="28" fill="#8B5E3C" />
      <circle cx="94" cy="132" r="17" fill="#3E9E3E" />
      <rect x="312" y="138" width="5" height="30" fill="#8B5E3C" />
      <circle cx="314" cy="128" r="19" fill="#3E9E3E" />
    </svg>
  );
}

/** Skydash "Sales report" style grouped bars: collected vs pending per month. */
function FeeBarChart({ months }: { months: AcademicMonthFeeSummary[] }) {
  const max = Math.max(1, ...months.map((m) => Math.max(m.collected_amount, m.pending_amount)));
  return (
    <div className="flex items-end gap-1.5 sm:gap-3 h-48 pt-2">
      {months.map((m) => (
        <div
          key={m.month_key}
          className="flex-1 flex flex-col items-center gap-1 min-w-0 h-full"
          title={`${m.month_name} ${m.year}\nCollected: ${inr(m.collected_amount)}\nPending: ${inr(m.pending_amount)}\nScheduled: ${inr(m.scheduled_amount)}${m.defaulters_count ? `\n${m.defaulters_count} students pending` : ''}`}
        >
          <div className="flex-1 w-full flex items-end justify-center gap-0.5 sm:gap-1">
            <div
              className="w-1/2 max-w-3 rounded-t-md transition-all duration-500"
              style={{ height: `${(m.collected_amount / max) * 100}%`, background: SKY.primary, minHeight: m.collected_amount ? 3 : 0 }}
            />
            <div
              className="w-1/2 max-w-3 rounded-t-md transition-all duration-500"
              style={{ height: `${(m.pending_amount / max) * 100}%`, background: SKY.paleBlue, minHeight: m.pending_amount ? 3 : 0 }}
            />
          </div>
          <span className="text-[10px] text-[#6C7383] font-medium">{m.month_name.slice(0, 3)}</span>
        </div>
      ))}
    </div>
  );
}

/** Ring chart for the dark "detailed report" card. */
function Ring({ slices, center, label }: { slices: { value: number; color: string }[]; center: string; label: string }) {
  const total = slices.reduce((a, s) => a + s.value, 0);
  const R = 60;
  const C = 2 * Math.PI * R;
  let off = 0;
  return (
    <svg viewBox="0 0 160 160" className="w-40 h-40" role="img" aria-label={`${label}: ${center}`}>
      <circle cx="80" cy="80" r={R} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="16" />
      {total > 0 &&
        slices.map((s, i) => {
          const len = (s.value / total) * C;
          const el = (
            <circle
              key={i}
              cx="80"
              cy="80"
              r={R}
              fill="none"
              stroke={s.color}
              strokeWidth="16"
              strokeDasharray={`${len} ${C - len}`}
              strokeDashoffset={-off}
              transform="rotate(-90 80 80)"
            />
          );
          off += len;
          return el;
        })}
      <text x="80" y="80" textAnchor="middle" fontSize="20" fontWeight="700" fill="currentColor">
        {center}
      </text>
      <text x="80" y="98" textAnchor="middle" fontSize="10" fill="currentColor" opacity="0.75">
        {label}
      </text>
    </svg>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const { branding } = useTenant();
  const [failedHeroImageUrl, setFailedHeroImageUrl] = useState('');
  const configuredLogoUrl = branding.logoUrl?.trim() || '';
  const heroImageUrl = [
    branding.campusImageUrl?.trim(),
    branding.heroImageUrl?.trim(),
    configuredLogoUrl && !DEFAULT_BRANDING_LOGOS.has(configuredLogoUrl) ? configuredLogoUrl : '',
  ].find((url): url is string => Boolean(url)) || '';
  const showHeroImage = Boolean(heroImageUrl) && failedHeroImageUrl !== heroImageUrl;

  // Primary data state
  const [data, setData] = useState<DashboardSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Fee filter states
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [selectedSection, setSelectedSection] = useState<string>('ALL');
  const [selectedMonth, setSelectedMonth] = useState<string>('CURRENT');
  const [selectedDate, setSelectedDate] = useState<string>(todayISO);
  const [activeFeeView, setActiveFeeView] = useState<'TODAY' | 'MONTHLY' | 'MATRIX'>('TODAY');

  // Attendance roster modal
  const [attendanceModalOpen, setAttendanceModalOpen] = useState(false);
  const [attendanceModalTab, setAttendanceModalTab] = useState<'PRESENT' | 'ABSENT'>('PRESENT');
  const [attendanceSearch, setAttendanceSearch] = useState('');

  // Student / teacher lookup
  const [inspectorTab, setInspectorTab] = useState<'STUDENT' | 'TEACHER'>('STUDENT');
  const [inspectorClassId, setInspectorClassId] = useState<string>('ALL');
  const [inspectorSectionId, setInspectorSectionId] = useState<string>('ALL');
  const [inspectorSearchQuery, setInspectorSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');

  const [studentsList, setStudentsList] = useState<any[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [studentInspection, setStudentInspection] = useState<any | null>(null);
  const [loadingStudentInspect, setLoadingStudentInspect] = useState<boolean>(false);

  const [teachersList, setTeachersList] = useState<any[]>([]);
  const [selectedTeacherId, setSelectedTeacherId] = useState<string | null>(null);
  const [teacherInspection, setTeacherInspection] = useState<any | null>(null);
  const [loadingTeacherInspect, setLoadingTeacherInspect] = useState<boolean>(false);

  // Guards so a slow, older response never overwrites a newer one.
  const summaryReq = useRef(0);
  const studentListReq = useRef(0);
  const studentReq = useRef(0);
  const teacherReq = useRef(0);

  const loadStudentInspection = async (studentId: string) => {
    const reqId = ++studentReq.current;
    try {
      setLoadingStudentInspect(true);
      const res = await api.admin.getStudentInspection(studentId);
      if (reqId === studentReq.current) setStudentInspection(res);
    } catch (e) {
      console.error('Error loading student inspection:', e);
      if (reqId === studentReq.current) setStudentInspection(null);
    } finally {
      if (reqId === studentReq.current) setLoadingStudentInspect(false);
    }
  };

  const loadTeacherInspection = async (teacherId: string) => {
    const reqId = ++teacherReq.current;
    try {
      setLoadingTeacherInspect(true);
      const res = await api.admin.getTeacherInspection(teacherId);
      if (reqId === teacherReq.current) setTeacherInspection(res);
    } catch (e) {
      console.error('Error loading teacher inspection:', e);
      if (reqId === teacherReq.current) setTeacherInspection(null);
    } finally {
      if (reqId === teacherReq.current) setLoadingTeacherInspect(false);
    }
  };

  const fetchInspectorStudents = async () => {
    const reqId = ++studentListReq.current;
    try {
      const res = await api.admin.getStudents({
        class_id: inspectorClassId === 'ALL' ? undefined : inspectorClassId,
        section_id: inspectorSectionId === 'ALL' ? undefined : inspectorSectionId,
        search: debouncedSearch.trim() || undefined,
      });
      if (reqId !== studentListReq.current) return;
      const list = Array.isArray(res) ? res : [];
      setStudentsList(list);
      if (list.length > 0) {
        if (!selectedStudentId || !list.some((s: any) => s.id === selectedStudentId)) {
          setSelectedStudentId(list[0].id);
          loadStudentInspection(list[0].id);
        }
      } else {
        studentReq.current++;
        setSelectedStudentId(null);
        setStudentInspection(null);
        setLoadingStudentInspect(false);
      }
    } catch (e) {
      console.error('Error fetching students for inspector:', e);
    }
  };

  const fetchInspectorTeachers = async () => {
    try {
      const res = await api.admin.getAllStaff(undefined, true);
      const list = Array.isArray(res) ? res : [];
      setTeachersList(list);
      if (list.length > 0 && (!selectedTeacherId || !list.some((t: any) => t.id === selectedTeacherId))) {
        setSelectedTeacherId(list[0].id);
        loadTeacherInspection(list[0].id);
      }
    } catch (e) {
      console.error('Error fetching teachers for inspector:', e);
    }
  };

  // Debounce the lookup search so we don't hit the API on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(inspectorSearchQuery), 350);
    return () => clearTimeout(t);
  }, [inspectorSearchQuery]);

  useEffect(() => {
    fetchInspectorStudents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inspectorClassId, inspectorSectionId, debouncedSearch]);

  useEffect(() => {
    fetchInspectorTeachers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scrollToInspector = () =>
    setTimeout(() => document.getElementById('institutional-inspector')?.scrollIntoView({ behavior: 'smooth' }), 100);

  const handleInspectStudentFromModal = (studentId: string) => {
    setAttendanceModalOpen(false);
    setInspectorTab('STUDENT');
    setSelectedStudentId(studentId);
    loadStudentInspection(studentId);
    scrollToInspector();
  };

  const handleInspectTeacherDirect = () => {
    setInspectorTab('TEACHER');
    scrollToInspector();
  };

  // Fetch dashboard summary
  const fetchSummary = async (dateParam?: string) => {
    const reqId = ++summaryReq.current;
    try {
      setLoading(true);
      setError(null);
      const queryDate = typeof dateParam === 'string' ? dateParam : selectedDate;
      const res = await api.admin.getDashboardSummary({
        date: queryDate,
        classId: selectedClass,
        sectionId: selectedSection,
        month: selectedMonth,
      });
      if (reqId !== summaryReq.current) return;
      setData(res);
      if (res.date) setSelectedDate(res.date);
    } catch (err: any) {
      if (reqId === summaryReq.current) setError(err?.message || 'Failed to load dashboard data.');
    } finally {
      if (reqId === summaryReq.current) setLoading(false);
    }
  };

  useEffect(() => {
    fetchSummary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const viewDate = data?.date || selectedDate;
  const isToday = viewDate === todayISO();
  const dayLabel = isToday ? 'Today' : toDMY(viewDate);

  const distinctClasses = useMemo(() => {
    const map = new Map<string, string>();
    (data?.sections || []).forEach((s) => map.set(s.class_id, s.class_name));
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [data?.sections]);

  const sectionsFor = (classId: string) => {
    const secs = data?.sections || [];
    if (classId === 'ALL') {
      const map = new Map<string, string>();
      secs.forEach((s) => map.set(s.section_id, s.section_name));
      return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
    }
    return secs.filter((s) => s.class_id === classId).map((s) => ({ id: s.section_id, name: s.section_name }));
  };

  // ---------- Attendance ----------
  const attendance = useMemo(() => {
    const secs = data?.sections || [];
    const total = data?.today_status?.total_students ?? secs.reduce((a, s) => a + (s.total_students || 0), 0);
    const list = data?.today_student_attendance;
    const present =
      data?.today_status?.present_students ??
      (list ? list.filter((s) => s.status === 'PRESENT').length : secs.reduce((a, s) => a + (s.present_count || 0), 0));
    const absent =
      data?.today_status?.absent_students ??
      (list ? list.filter((s) => s.status === 'ABSENT').length : data?.kpis?.total_absent_students ?? 0);
    const notMarked = Math.max(0, total - present - absent);
    const markedSections = data?.kpis?.attendance_marked_sections ?? secs.filter((s) => s.is_attendance_marked).length;
    const totalSections = data?.kpis?.total_sections ?? secs.length;
    const pct = present + absent > 0 ? Math.round((present / (present + absent)) * 100) : 0;
    return { total, present, absent, notMarked, markedSections, totalSections, pct };
  }, [data]);

  const staff = useMemo(() => {
    const total = data?.today_status?.total_teachers ?? data?.kpis?.total_faculty ?? 0;
    const absent = data?.today_status?.absent_teachers ?? data?.kpis?.total_absent_staff ?? 0;
    const present = data?.today_status?.present_teachers ?? Math.max(0, total - absent);
    return { total, present, absent };
  }, [data]);

  const homeworkGiven = data?.kpis?.homework_assigned_sections ?? (data?.sections || []).filter((s) => s.has_homework).length;

  // ---------- Fees ----------
  const emptyModes = {
    cash: { amount: 0, count: 0 },
    online: { amount: 0, count: 0 },
    cheque: { amount: 0, count: 0 },
    upi: { amount: 0, count: 0 },
  };
  const daily = {
    total: data?.daily_collection?.total_received ?? data?.today_status?.today_fee_collection ?? 0,
    count: data?.daily_collection?.received_count ?? 0,
    byMode: data?.daily_collection?.by_mode ?? emptyModes,
  };
  const monthly = {
    label: data?.monthly_collection?.month || 'This month',
    total: data?.monthly_collection?.total_received ?? 0,
    count: data?.monthly_collection?.received_count ?? 0,
    byMode: data?.monthly_collection?.by_mode ?? emptyModes,
  };
  const fee = useMemo(() => {
    const total = data?.fee_overview?.total_fee ?? 0;
    const paid = data?.fee_overview?.paid_fee ?? 0;
    const due = data?.fee_overview?.due_fee ?? 0;
    const paidPct = data?.fee_overview?.paid_percentage ?? (total > 0 ? Math.round((paid / total) * 100) : 0);
    const dueStudents = (data?.fee_overview as { students_with_dues?: number } | undefined)?.students_with_dues;
    return { total, paid, due, paidPct, dueStudents };
  }, [data?.fee_overview]);
  const monthlyMatrix = data?.monthly_matrix || [];
  const activeModes = activeFeeView === 'TODAY' ? daily.byMode : monthly.byMode;

  const pendingLeaves = data?.pending_leaves || [];
  const birthdays = data?.today_birthdays || [];
  const recentActivities = data?.recent_activities ?? [];

  // ---------- Attendance modal ----------
  const modalPresentList = useMemo(
    () => (data?.today_student_attendance || []).filter((s) => s.status === 'PRESENT'),
    [data]
  );
  const modalAbsentList = useMemo(
    () => (data?.today_student_attendance || []).filter((s) => s.status === 'ABSENT'),
    [data]
  );
  const filteredModalList = useMemo(() => {
    const list = attendanceModalTab === 'PRESENT' ? modalPresentList : modalAbsentList;
    const q = attendanceSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((s) =>
      `${s.student_name} ${s.roll_number || ''} ${s.admission_number || ''} ${s.class_name || ''} ${s.section_name || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [attendanceModalTab, modalPresentList, modalAbsentList, attendanceSearch]);

  useEffect(() => {
    if (!attendanceModalOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setAttendanceModalOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [attendanceModalOpen]);

  const openAttendanceModal = (tab: 'PRESENT' | 'ABSENT') => {
    setAttendanceModalTab(tab);
    setAttendanceSearch('');
    setAttendanceModalOpen(true);
  };

  const dash = (v: React.ReactNode) => (loading && !data ? '…' : v);

  const modeRows = [
    { k: 'cash' as const, l: 'Cash', icon: Banknote, color: '#FFC100', mode: 'CASH' },
    { k: 'online' as const, l: 'Online / Bank', icon: CreditCard, color: SKY.paleBlue, mode: 'ONLINE' },
    { k: 'cheque' as const, l: 'Cheque / DD', icon: Landmark, color: SKY.coral, mode: 'CHEQUES' },
    { k: 'upi' as const, l: 'UPI / App', icon: Smartphone, color: '#57B657', mode: 'APP_PAYMENTS' },
  ];
  const modesTotal = modeRows.reduce((a, m) => a + (activeModes[m.k]?.amount || 0), 0);
  const pendingSections = attendance.totalSections - attendance.markedSections;

  return (
    <div className="space-y-6 text-[#1F1F1F]">
      {/* ================= WELCOME ================= */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold">Welcome, {branding?.name || 'Admin'}</h2>
          <p className="text-sm text-[#6C7383] mt-1">
            {loading && !data ? (
              'Loading today’s summary…'
            ) : pendingSections > 0 ? (
              <>
                Attendance is still pending in{' '}
                <button
                  type="button"
                  onClick={() => router.push('/attendance/students')}
                  className="font-semibold text-[#4B49AC] hover:underline cursor-pointer"
                >
                  {pendingSections} section{pendingSections === 1 ? '' : 's'}
                </button>
                {(data?.kpis?.pending_leaves_count ?? 0) > 0 && (
                  <> and <span className="font-semibold text-[#4B49AC]">{data?.kpis?.pending_leaves_count} leave requests</span> need approval</>
                )}
                .
              </>
            ) : (
              <>All sections have marked attendance. Everything is on track!</>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
                    <label className="sr-only" htmlFor="dash-date">Date</label>
          <input
            id="dash-date"
            type="date"
            value={selectedDate}
            max={todayISO()}
            onChange={(e) => {
              setSelectedDate(e.target.value);
              if (e.target.value) fetchSummary(e.target.value);
            }}
            className="text-xs px-3 py-2 rounded-lg bg-white text-[#1F1F1F] font-medium border-0 shadow-[0_2px_10px_rgba(75,73,172,0.08)] focus:outline-none focus:ring-4 focus:ring-[#7978E9]/20 cursor-pointer"
          />
          {!isToday && (
            <button
              type="button"
              onClick={() => fetchSummary(todayISO())}
              className="text-xs px-3 py-2 rounded-lg bg-[#4B49AC] text-white font-semibold hover:bg-[#3f3d99] transition cursor-pointer"
            >
              Today
            </button>
          )}
          <button
            type="button"
            onClick={() => fetchSummary()}
            disabled={loading}
            aria-label="Refresh dashboard"
            title="Refresh"
            className="p-2 rounded-lg bg-white text-[#4B49AC] shadow-[0_2px_10px_rgba(75,73,172,0.08)] hover:bg-[#4B49AC] hover:text-white transition disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-[#F3797E]/10 rounded-xl flex items-center justify-between gap-3 text-[#b8434a] text-xs">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button onClick={() => fetchSummary()} className="underline font-semibold cursor-pointer">
            Retry
          </button>
        </div>
      )}

      {/* ================= HERO + COLOUR STATS ================= */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="relative overflow-hidden rounded-[20px] min-h-[260px] shadow-[0_4px_24px_rgba(75,73,172,0.10)]">
          <SchoolScene />
          {showHeroImage && (
            <>
              <img
                src={heroImageUrl}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 z-0 h-full w-full object-cover"
                onError={() => setFailedHeroImageUrl(heroImageUrl)}
              />
              <div className="absolute inset-0 z-10 bg-gradient-to-br from-slate-950/45 via-slate-900/20 to-slate-950/55" />
            </>
          )}
          <div className="absolute top-5 right-5 z-20 text-right text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
            <p className="text-3xl font-bold leading-none flex items-center justify-end gap-2">
              <School className="w-6 h-6" />
              {sessionFor(viewDate)}
            </p>
            <p className="text-sm font-medium mt-1">Academic session</p>
          </div>
          <div className="absolute left-5 bottom-5 right-5 z-20 flex flex-wrap gap-2">
            {[
              ['Students', attendance.total],
              ['Staff', staff.total],
              ['Sections', attendance.totalSections],
            ].map(([l, v]) => (
              <span key={l as string} className="px-3 py-1.5 rounded-xl bg-white/95 backdrop-blur text-xs font-semibold text-[#3d3b91] shadow-md ring-1 ring-white/60">
                {l}: <span className="tabular-nums">{dash(Number(v).toLocaleString('en-IN'))}</span>
              </span>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:gap-6">
          <ColorStat
            label={`Attendance ${isToday ? 'today' : 'on date'}`}
            value={dash(`${attendance.pct}%`)}
            sub={`${attendance.present} present · ${attendance.absent} absent`}
            color={SKY.lightBlue}
            icon={UserCheck}
            onClick={() => openAttendanceModal('PRESENT')}
          />
          <ColorStat
            label={`Fee collected ${isToday ? 'today' : 'on date'}`}
            value={dash(inr(daily.total))}
            sub={`${daily.count} receipt${daily.count === 1 ? '' : 's'}`}
            color={SKY.darkBlue}
            icon={IndianRupee}
            onClick={() => router.push('/reports/daily-transactions')}
          />
          <ColorStat
            label="Staff present"
            value={dash(`${staff.present}/${staff.total}`)}
            sub={`${staff.absent} absent today`}
            color={SKY.purple}
            icon={GraduationCap}
            onClick={handleInspectTeacherDirect}
          />
          <ColorStat
            label="Pending dues"
            value={dash(inr(fee.due))}
            sub={fee.dueStudents !== undefined
              ? `${fee.dueStudents} student${fee.dueStudents === 1 ? '' : 's'} · all sessions · ${100 - Math.min(100, fee.paidPct)}% of total fee`
              : `${100 - Math.min(100, fee.paidPct)}% of total fee`}
            color={SKY.coral}
            icon={AlertCircle}
            onClick={() => router.push('/fees')}
          />
        </div>
      </div>

      {/* ================= ATTENDANCE DETAILS + FEE REPORT ================= */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card
          title="Attendance details"
          subtitle={`${attendance.markedSections} of ${attendance.totalSections} sections marked · ${dayLabel}`}
          action={<LinkBtn onClick={() => router.push('/attendance/students')}>Mark attendance</LinkBtn>}
        >
          <div className="grid grid-cols-3 gap-3 mb-5">
            {[
              { l: 'Present', v: attendance.present, c: '#57B657', tab: 'PRESENT' as const },
              { l: 'Absent', v: attendance.absent, c: SKY.coral, tab: 'ABSENT' as const },
              { l: 'Not marked', v: attendance.notMarked, c: SKY.muted, tab: null },
            ].map((x) => (
              <button
                key={x.l}
                type="button"
                disabled={!x.tab}
                onClick={() => x.tab && openAttendanceModal(x.tab)}
                className="text-left rounded-xl p-3 bg-[#F5F7FF] enabled:hover:bg-[#ECEFFF] enabled:cursor-pointer transition"
              >
                <span className="block text-xs text-[#6C7383]">{x.l}</span>
                <span className="block text-2xl font-bold tabular-nums mt-1" style={{ color: x.c }}>
                  {dash(x.v.toLocaleString('en-IN'))}
                </span>
              </button>
            ))}
          </div>
          <div className="space-y-3.5">
            {[
              { l: 'Students present', v: attendance.pct, c: '#57B657' },
              {
                l: 'Sections marked',
                v: attendance.totalSections ? Math.round((attendance.markedSections / attendance.totalSections) * 100) : 0,
                c: SKY.lightBlue,
              },
              {
                l: 'Homework given',
                v: attendance.totalSections ? Math.round((homeworkGiven / attendance.totalSections) * 100) : 0,
                c: SKY.purple,
              },
              { l: 'Staff present', v: staff.total ? Math.round((staff.present / staff.total) * 100) : 0, c: SKY.darkBlue },
            ].map((b) => (
              <div key={b.l}>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-[#6C7383] font-medium">{b.l}</span>
                  <span className="font-semibold tabular-nums">{b.v}%</span>
                </div>
                <div className="h-2 bg-[#F0F1FA] rounded-full overflow-hidden">
                  <div className="h-full rounded-full transition-all duration-700" style={{ width: `${b.v}%`, background: b.c }} />
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card
          title="Fee report"
          subtitle={`Session ${sessionFor(viewDate)} · month-wise collected vs pending`}
          action={<LinkBtn onClick={() => router.push('/fees')}>Fee counter</LinkBtn>}
        >
          <div className="flex flex-wrap items-end gap-x-8 gap-y-2 mb-2">
            <div>
              <p className="text-xs text-[#6C7383]">Total collected</p>
              <p className="text-2xl font-bold tabular-nums">{dash(inr(fee.paid))}</p>
            </div>
            <div>
              <p className="text-xs text-[#6C7383]">Total fee</p>
              <p className="text-lg font-semibold tabular-nums text-[#6C7383]">{dash(inr(fee.total))}</p>
            </div>
            <div className="ml-auto flex items-center gap-4 text-xs text-[#6C7383]">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded" style={{ background: SKY.primary }} /> Collected
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded" style={{ background: SKY.paleBlue }} /> Pending
              </span>
            </div>
          </div>
          {monthlyMatrix.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-xs text-[#6C7383] bg-[#F5F7FF] rounded-xl">
              {loading ? 'Loading…' : 'No fee schedule found for this session'}
            </div>
          ) : (
            <FeeBarChart months={monthlyMatrix} />
          )}
        </Card>
      </div>

      {/* ================= DETAILED FEE REPORT (dark card) ================= */}
      <section className="rounded-[20px] text-white p-5 sm:p-6 shadow-[0_8px_30px_rgba(75,73,172,0.30)]" style={{ background: SKY.primary }}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h3 className="text-lg font-semibold">Detailed fee collection</h3>
            <p className="text-xs text-white/70">Payment-mode wise collection · filter by class, section and month</p>
          </div>
          <div className="inline-flex p-1 bg-white/10 rounded-xl text-xs">
            {(
              [
                ['TODAY', dayLabel],
                ['MONTHLY', monthly.label],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setActiveFeeView(k)}
                className={`px-3 py-1.5 rounded-lg font-semibold whitespace-nowrap transition cursor-pointer ${
                  activeFeeView === k ? 'bg-white text-[#4B49AC]' : 'text-white/80 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-3 space-y-4">
            <div>
              <p className="text-xs text-white/70">{activeFeeView === 'TODAY' ? `Collected ${dayLabel === 'Today' ? 'today' : `on ${dayLabel}`}` : `Collected in ${monthly.label}`}</p>
              <p className="text-3xl font-bold tabular-nums">
                {dash(inr(activeFeeView === 'TODAY' ? daily.total : monthly.total))}
              </p>
              <p className="text-xs text-white/70 mt-1">
                {activeFeeView === 'TODAY' ? daily.count : monthly.count} receipts
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { v: selectedClass, set: (x: string) => { setSelectedClass(x); setSelectedSection('ALL'); }, opts: [['ALL', 'All classes'], ...distinctClasses.map((c) => [c.id, c.name])], label: 'Class' },
                { v: selectedSection, set: setSelectedSection, opts: [['ALL', 'All sections'], ...sectionsFor(selectedClass).map((s) => [s.id, s.name])], label: 'Section' },
                { v: selectedMonth, set: setSelectedMonth, opts: MONTH_OPTIONS.map(([a, b]) => [a, b]), label: 'Month' },
              ].map((f) => (
                <select
                  key={f.label}
                  aria-label={f.label}
                  value={f.v}
                  onChange={(e) => f.set(e.target.value)}
                  className="w-full text-xs px-2.5 py-2 rounded-lg bg-white/10 border border-white/20 text-white font-medium focus:outline-none focus:ring-2 focus:ring-white/40 cursor-pointer [&>option]:text-[#1F1F1F]"
                >
                  {f.opts.map(([val, lab]) => (
                    <option key={val} value={val}>{lab}</option>
                  ))}
                </select>
              ))}
              <button
                type="button"
                onClick={() => fetchSummary(selectedDate)}
                disabled={loading}
                className="py-2 rounded-lg bg-white text-[#4B49AC] text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-white/90 disabled:opacity-60 transition cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" /> Apply
              </button>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-3">
            {modeRows.map((m) => {
              const amt = activeModes[m.k]?.amount || 0;
              const pct = modesTotal ? Math.round((amt / modesTotal) * 100) : 0;
              return (
                <button
                  key={m.k}
                  type="button"
                  onClick={() => router.push(`/reports/daily-transactions?mode=${m.mode}`)}
                  className="w-full grid grid-cols-12 items-center gap-3 text-left group cursor-pointer"
                >
                  <span className="col-span-4 flex items-center gap-2 text-sm font-medium">
                    <m.icon className="w-4 h-4 opacity-80" /> {m.l}
                  </span>
                  <span className="col-span-5 h-2 bg-white/15 rounded-full overflow-hidden">
                    <span className="block h-full rounded-full transition-all duration-700" style={{ width: `${pct}%`, background: m.color }} />
                  </span>
                  <span className="col-span-3 text-right text-sm font-semibold tabular-nums group-hover:underline">
                    {dash(inr(amt))}
                    <span className="block text-[10px] font-normal text-white/60">{activeModes[m.k]?.count || 0} payments</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-3 flex flex-col items-center">
            <Ring
              slices={[
                { value: fee.paid, color: '#ffffff' },
                { value: fee.due, color: SKY.coral },
              ]}
              center={`${fee.paidPct}%`}
              label="fee collected"
            />
            <div className="flex gap-4 text-xs mt-2 text-white/80">
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-white" /> Paid</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: SKY.coral }} /> Due {dash(inr(fee.due))}</span>
            </div>
          </div>
        </div>
      </section>

      {/* ================= QUICK LINKS ================= */}
      <Card title="Quick links" bodyClassName="px-5 pb-5">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {QUICK_LINKS.map((q) => (
            <button
              key={q.label}
              type="button"
              onClick={() => router.push(q.href)}
              className="flex items-center gap-3 p-3 rounded-xl bg-[#F5F7FF] hover:bg-white hover:shadow-[0_4px_16px_rgba(75,73,172,0.12)] transition text-left cursor-pointer group"
            >
              <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 text-white" style={{ background: q.color }}>
                <q.icon className="w-4 h-4" />
              </span>
              <span className="text-xs font-semibold text-[#1F1F1F] group-hover:text-[#4B49AC] leading-tight">{q.label}</span>
            </button>
          ))}
        </div>
      </Card>

      {/* ================= CLASS REGISTER + LEAVES / BIRTHDAYS ================= */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <Card
          className="xl:col-span-7"
          title="Class-wise register"
          subtitle={`${dayLabel} · attendance and homework status of every section`}
          bodyClassName=""
        >
          <div className="overflow-x-auto max-h-[440px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-white z-10 text-[#6C7383]">
                <tr className="border-b border-[#F0F1FA]">
                  <th className="text-left font-semibold py-3 px-5">Class</th>
                  <th className="text-center font-semibold py-3 px-2">Students</th>
                  <th className="text-left font-semibold py-3 px-2 w-40">Present</th>
                  <th className="text-center font-semibold py-3 px-2">Attendance</th>
                  <th className="text-center font-semibold py-3 px-5">Homework</th>
                </tr>
              </thead>
              <tbody>
                {(data?.sections || []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#6C7383]">
                      {loading ? 'Loading…' : 'No classes set up yet'}
                    </td>
                  </tr>
                ) : (
                  (data?.sections || []).map((s) => {
                    const pct = s.total_students ? Math.round((s.present_count / s.total_students) * 100) : 0;
                    return (
                      <tr key={`${s.class_id}_${s.section_id}`} className="border-b border-[#F7F8FD] hover:bg-[#F5F7FF]">
                        <td className="py-3 px-5 font-semibold whitespace-nowrap">
                          {s.class_name} – {s.section_name}
                        </td>
                        <td className="py-3 px-2 text-center tabular-nums text-[#6C7383]">{s.total_students}</td>
                        <td className="py-3 px-2">
                          {s.is_attendance_marked ? (
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-1.5 bg-[#F0F1FA] rounded-full overflow-hidden">
                                <div
                                  className="h-full rounded-full"
                                  style={{ width: `${pct}%`, background: pct >= 75 ? '#57B657' : pct >= 50 ? '#FFC100' : SKY.coral }}
                                />
                              </div>
                              <span className="tabular-nums text-[11px] w-14 text-right">
                                {s.present_count}/{s.total_students}
                              </span>
                            </div>
                          ) : (
                            <span className="text-[#6C7383]">—</span>
                          )}
                        </td>
                        <td className="py-3 px-2 text-center">
                          <span
                            className="px-2.5 py-1 rounded-md text-[10px] font-bold text-white"
                            style={{ background: s.attendance_status === 'GREEN' ? '#57B657' : SKY.coral }}
                          >
                            {s.attendance_status === 'GREEN' ? 'Marked' : 'Pending'}
                          </span>
                        </td>
                        <td className="py-3 px-5 text-center">
                          <span
                            className="px-2.5 py-1 rounded-md text-[10px] font-bold"
                            style={
                              s.homework_status === 'GREEN'
                                ? { background: '#7DA0FA33', color: SKY.darkBlue }
                                : { background: '#FFC10033', color: '#9a7300' }
                            }
                          >
                            {s.homework_status === 'GREEN' ? `Given (${s.homework_count})` : 'Not given'}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="xl:col-span-5 space-y-6">
          <Card
            title="Leave requests"
            subtitle={`${pendingLeaves.length} awaiting approval`}
            bodyClassName="px-5 pb-4"
            action={<LinkBtn onClick={() => router.push('/leaves/staff')}>All</LinkBtn>}
          >
            {pendingLeaves.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#6C7383] bg-[#F5F7FF] rounded-xl">No pending leave requests</p>
            ) : (
              <ul className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {pendingLeaves.slice(0, 8).map((l) => (
                  <li key={l.id} className="flex items-center gap-3 p-2.5 rounded-xl bg-[#F5F7FF]">
                    <span
                      className="w-9 h-9 rounded-full text-white flex items-center justify-center font-bold text-sm shrink-0"
                      style={{ background: l.applicant_type === 'STAFF' ? SKY.purple : SKY.lightBlue }}
                    >
                      {l.applicant_name?.[0] || '?'}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-xs truncate">{l.applicant_name}</span>
                        <span className="text-[10px] font-bold text-[#4B49AC] shrink-0">
                          {l.applicant_type === 'STAFF' ? 'Staff' : 'Student'}
                        </span>
                      </span>
                      <span className="block text-[11px] text-[#6C7383] truncate">
                        {toDMY(l.start_date)} → {toDMY(l.end_date)}
                        {l.leave_type ? ` · ${l.leave_type}` : ''}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title={`Birthdays · ${dayLabel}`} subtitle="Wish them today!" bodyClassName="px-5 pb-4">
            {birthdays.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#6C7383] bg-[#F5F7FF] rounded-xl">No birthdays</p>
            ) : (
              <ul className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {birthdays.map((b) => (
                  <li key={`${b.role}_${b.id}`} className="flex items-center gap-3 p-2.5 rounded-xl bg-[#F5F7FF]">
                    <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-white" style={{ background: SKY.coral }}>
                      <Cake className="w-4 h-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-semibold text-xs truncate">{b.name}</span>
                      <span className="block text-[11px] text-[#6C7383] truncate">
                        {b.role === 'STAFF' ? 'Staff' : 'Student'}
                        {b.detail ? ` · ${b.detail}` : ''}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {/* ================= STUDENT / TEACHER LOOKUP ================= */}
      <Card
        id="institutional-inspector"
        className="scroll-mt-6"
        title="Student & teacher lookup"
        subtitle="Attendance, fees, guardians and timetable in one place"
        bodyClassName=""
        action={
          <div className="inline-flex p-1 bg-[#F5F7FF] rounded-xl text-xs">
            {(
              [
                ['STUDENT', `Students (${studentsList.length})`, Users],
                ['TEACHER', `Teachers (${teachersList.length})`, GraduationCap],
              ] as const
            ).map(([k, label, Icon]) => (
              <button
                key={k}
                type="button"
                onClick={() => setInspectorTab(k)}
                className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                  inspectorTab === k ? 'bg-[#4B49AC] text-white' : 'text-[#6C7383] hover:text-[#1F1F1F]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        }
      >
        <div className="px-5 pb-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2">
          {inspectorTab === 'STUDENT' ? (
            <>
              <select
                aria-label="Class"
                value={inspectorClassId}
                onChange={(e) => {
                  setInspectorClassId(e.target.value);
                  setInspectorSectionId('ALL');
                }}
                className={`${inputCls} lg:col-span-2`}
              >
                <option value="ALL">All classes</option>
                {distinctClasses.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <select
                aria-label="Section"
                value={inspectorSectionId}
                onChange={(e) => setInspectorSectionId(e.target.value)}
                className={`${inputCls} lg:col-span-2`}
              >
                <option value="ALL">All sections</option>
                {sectionsFor(inspectorClassId).map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              <select
                aria-label="Student"
                value={selectedStudentId || ''}
                onChange={(e) => {
                  setSelectedStudentId(e.target.value);
                  if (e.target.value) loadStudentInspection(e.target.value);
                }}
                className={`${inputCls} lg:col-span-5`}
              >
                {studentsList.length === 0 ? (
                  <option value="">No students found</option>
                ) : (
                  studentsList.map((st: any) => (
                    <option key={st.id} value={st.id}>
                      {st.full_name || `${st.first_name} ${st.last_name}`} (Roll {st.roll_number || st.admission_number || '—'}
                      {st.class_name ? ` · ${st.class_name}-${st.section_name}` : ''})
                    </option>
                  ))
                )}
              </select>
              <div className="relative lg:col-span-3">
                <Search className="w-3.5 h-3.5 text-[#6C7383] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search name / roll no"
                  value={inspectorSearchQuery}
                  onChange={(e) => setInspectorSearchQuery(e.target.value)}
                  className={`${inputCls} pl-8 cursor-text`}
                />
              </div>
            </>
          ) : (
            <select
              aria-label="Teacher"
              value={selectedTeacherId || ''}
              onChange={(e) => {
                setSelectedTeacherId(e.target.value);
                if (e.target.value) loadTeacherInspection(e.target.value);
              }}
              className={`${inputCls} lg:col-span-6`}
            >
              {teachersList.length === 0 ? (
                <option value="">No teachers found</option>
              ) : (
                teachersList.map((t: any) => (
                  <option key={t.id} value={t.id}>
                    {t.staff_name || `${t.first_name} ${t.last_name}`} ({t.employee_code || 'No code'} · {t.designation || 'Teacher'})
                  </option>
                ))
              )}
            </select>
          )}
        </div>

        <div className="px-5 pb-5">
          {inspectorTab === 'STUDENT' ? (
            loadingStudentInspect ? (
              <LookupLoading label="Loading student details…" />
            ) : !studentInspection ? (
              <LookupEmpty icon={Users} title="No student selected" hint="Pick a student from the list above" />
            ) : (
              <div className="space-y-4">
                <ProfileStrip
                  color={SKY.lightBlue}
                  initial={studentInspection.student?.first_name?.[0] || 'S'}
                  photoUrl={studentInspection.student?.photo_url || studentInspection.student?.avatar_url}
                  name={studentInspection.student?.full_name}
                  tag={`${studentInspection.student?.class_name ?? ''}-${studentInspection.student?.section_name ?? ''}`}
                  meta={[
                    ['Roll No', studentInspection.student?.roll_number],
                    ['Adm No', studentInspection.student?.admission_number],
                    ['Parent', studentInspection.student?.emergency_phone || studentInspection.student?.phone],
                  ]}
                  badges={
                    <>
                      <span
                        className="px-3 py-1.5 rounded-lg text-xs font-bold text-white flex items-center gap-1.5"
                        style={{
                          background:
                            studentInspection.attendance?.status === 'PRESENT'
                              ? '#57B657'
                              : studentInspection.attendance?.status === 'ABSENT'
                                ? SKY.coral
                                : '#FFC100',
                        }}
                      >
                        {studentInspection.attendance?.status === 'PRESENT' ? (
                          <><CheckCircle className="w-3.5 h-3.5" /> Present today</>
                        ) : studentInspection.attendance?.status === 'ABSENT' ? (
                          <><AlertCircle className="w-3.5 h-3.5" /> Absent today</>
                        ) : (
                          <><Clock className="w-3.5 h-3.5" /> Not marked</>
                        )}
                      </span>
                      <span
                        className="px-3 py-1.5 rounded-lg text-xs font-bold text-white"
                        style={{ background: (studentInspection.fees?.due || 0) === 0 ? '#57B657' : SKY.coral }}
                      >
                        {(studentInspection.fees?.due || 0) === 0 ? 'Fees clear' : `${inr(studentInspection.fees?.due)} due`}
                      </span>
                    </>
                  }
                />
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  <InfoCard title="Teachers" icon={GraduationCap} action={['Allocations', () => router.push('/academics/allocations')]}>
                    <div className="bg-white p-2.5 rounded-lg">
                      <p className="text-[10px] uppercase tracking-wide text-[#6C7383] font-semibold">Class teacher</p>
                      <p className="font-bold text-sm">{studentInspection.class_teacher?.teacher_name || 'Not assigned'}</p>
                      {studentInspection.class_teacher?.phone && (
                        <p className="text-[11px] text-[#6C7383] flex items-center gap-1">
                          <Phone className="w-3 h-3" /> {studentInspection.class_teacher.phone}
                        </p>
                      )}
                    </div>
                    <RowList
                      empty="No subject teachers assigned"
                      rows={(studentInspection.subject_teachers || []).map((st: any) => [st.subject_name, st.teacher_name])}
                    />
                  </InfoCard>
                  <InfoCard title="Fees" icon={IndianRupee} action={['Fee counter', () => router.push('/fees')]}>
                    <div className="grid grid-cols-3 gap-1.5 text-center">
                      {[
                        ['Total', studentInspection.fees?.total, SKY.text],
                        ['Paid', studentInspection.fees?.paid, '#3e8e3e'],
                        ['Due', studentInspection.fees?.due, '#d14b52'],
                      ].map(([l, v, c]) => (
                        <div key={l as string} className="bg-white p-2 rounded-lg">
                          <p className="text-[10px] text-[#6C7383]">{l as string}</p>
                          <p className="font-bold tabular-nums" style={{ color: c as string }}>{inr(v as number)}</p>
                        </div>
                      ))}
                    </div>
                    <RowList
                      empty="No fee receipts yet"
                      rows={(studentInspection.fees?.receipts || []).map((r: any) => [
                        `#${r.receipt_number || 'RCPT'} · ${r.payment_mode || ''}`,
                        inr(Number(r.amount_paid)),
                      ])}
                    />
                  </InfoCard>
                  <InfoCard title="Guardians & today" icon={CalendarDays} action={['Timetable', () => router.push('/timetable')]}>
                    <RowList
                      empty=""
                      rows={[
                        ['Father', studentInspection.student?.father_name || '—'],
                        ['Mother', studentInspection.student?.mother_name || '—'],
                        ['Login ID', studentInspection.student?.username || '—'],
                      ]}
                    />
                    <p className="text-[10px] uppercase tracking-wide text-[#6C7383] font-semibold pt-1">Periods today</p>
                    <RowList
                      empty="No periods today"
                      rows={(studentInspection.today_schedule || []).map((s: any) => [
                        s.subject_name,
                        `${s.start_time?.slice(0, 5) ?? ''}–${s.end_time?.slice(0, 5) ?? ''}`,
                      ])}
                    />
                  </InfoCard>
                </div>
              </div>
            )
          ) : loadingTeacherInspect ? (
            <LookupLoading label="Loading teacher details…" />
          ) : !teacherInspection ? (
            <LookupEmpty icon={GraduationCap} title="No teacher selected" hint="Pick a teacher from the list above" />
          ) : (
            <div className="space-y-4">
              <ProfileStrip
                color={SKY.purple}
                initial={teacherInspection.teacher?.first_name?.[0] || 'T'}
                photoUrl={teacherInspection.teacher?.photo_url || teacherInspection.teacher?.avatar_url}
                name={teacherInspection.teacher?.full_name}
                tag={teacherInspection.teacher?.designation || 'Teacher'}
                meta={[
                  ['Code', teacherInspection.teacher?.employee_code],
                  ['Dept', teacherInspection.teacher?.department || 'Academics'],
                  ['Phone', teacherInspection.teacher?.phone],
                ]}
                badges={
                  <>
                    <button
                      type="button"
                      onClick={() => router.push('/staff')}
                      className="px-3 py-1.5 bg-white rounded-lg text-xs font-semibold text-[#4B49AC] hover:bg-[#F5F7FF] transition cursor-pointer"
                    >
                      Staff list
                    </button>
                    <button
                      type="button"
                      onClick={() => router.push('/academics/allocations')}
                      className="px-3 py-1.5 bg-[#4B49AC] hover:bg-[#3f3d99] text-white rounded-lg text-xs font-semibold transition cursor-pointer"
                    >
                      Assign classes
                    </button>
                  </>
                }
              />
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <InfoCard title="Class teacher of" icon={School}>
                  <RowList
                    empty="Not a class teacher"
                    rows={(teacherInspection.class_teacher_of || []).map((c: any) => [`${c.class_name} – ${c.section_name}`, '✓'])}
                  />
                </InfoCard>
                <InfoCard title={`Subjects taught (${teacherInspection.subjects_taught?.length || 0})`} icon={BookOpen}>
                  <RowList
                    empty="No subject allocations"
                    rows={(teacherInspection.subjects_taught || []).map((s: any) => [
                      s.subject_name,
                      `${s.class_name} – ${s.section_name}`,
                    ])}
                  />
                </InfoCard>
                <InfoCard title="Today's periods" icon={Clock} action={['Timetable', () => router.push('/timetable')]}>
                  <RowList
                    empty="Free today, or timetable not set"
                    rows={(teacherInspection.today_classes || []).map((c: any) => [
                      `${c.subject_name} · ${c.class_name}-${c.section_name}`,
                      `${c.start_time?.slice(0, 5) ?? ''}–${c.end_time?.slice(0, 5) ?? ''}`,
                    ])}
                  />
                </InfoCard>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* ================= RECENT ACTIVITY ================= */}
      <Card
        title="Recent activity"
        subtitle="Latest actions across the school"
        bodyClassName=""
        action={<LinkBtn onClick={() => router.push('/reports/daily-transactions')}>View all</LinkBtn>}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-[#6C7383]">
              <tr className="border-b border-[#F0F1FA]">
                <th className="text-left font-semibold py-3 px-5 w-28">Date</th>
                <th className="text-left font-semibold py-3 px-2 w-20">Time</th>
                <th className="text-left font-semibold py-3 px-2">Activity</th>
                <th className="text-right font-semibold py-3 px-5 w-32">User</th>
              </tr>
            </thead>
            <tbody>
              {recentActivities.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-[#6C7383]">No activity recorded yet</td>
                </tr>
              ) : (
                recentActivities.map((a) => (
                  <tr key={a.id} className="border-b border-[#F7F8FD] hover:bg-[#F5F7FF]">
                    <td className="py-3 px-5 tabular-nums text-[#6C7383] whitespace-nowrap">{a.date}</td>
                    <td className="py-3 px-2 tabular-nums text-[#6C7383]">{a.time}</td>
                    <td className="py-3 px-2 font-medium flex items-center gap-2">
                      <TrendingUp className="w-3.5 h-3.5 text-[#7978E9] shrink-0" />
                      {a.activity}
                    </td>
                    <td className="py-3 px-5 text-right">
                      <span className="px-2 py-0.5 rounded-md bg-[#7DA0FA]/15 text-[#4747A1] font-semibold">{a.user}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* ================= ATTENDANCE ROSTER MODAL ================= */}
      {attendanceModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F1F1F]/50 backdrop-blur-sm"
          onClick={(e) => e.target === e.currentTarget && setAttendanceModalOpen(false)}
        >
          <div role="dialog" aria-modal="true" className="bg-white w-full max-w-2xl rounded-[20px] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 flex items-center justify-between" style={{ background: SKY.primary }}>
              <div className="text-white">
                <h3 className="font-semibold text-sm flex items-center gap-2">
                  <Calendar className="w-4 h-4" />
                  Attendance – {toDMY(viewDate)}
                </h3>
                <p className="text-[11px] text-white/70">Students marked present and absent</p>
              </div>
              <button
                onClick={() => setAttendanceModalOpen(false)}
                aria-label="Close"
                className="text-white/80 hover:text-white hover:bg-white/10 rounded-md p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3 bg-[#F5F7FF] flex flex-col sm:flex-row items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-1 bg-white rounded-xl w-full sm:w-auto">
                {(['PRESENT', 'ABSENT'] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setAttendanceModalTab(t)}
                    className="flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer"
                    style={
                      attendanceModalTab === t
                        ? { background: t === 'PRESENT' ? '#57B657' : SKY.coral, color: '#fff' }
                        : { color: SKY.muted }
                    }
                  >
                    {t === 'PRESENT' ? `Present (${modalPresentList.length})` : `Absent (${modalAbsentList.length})`}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#6C7383] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search name or roll no"
                  value={attendanceSearch}
                  onChange={(e) => setAttendanceSearch(e.target.value)}
                  className={`${inputCls} pl-8 cursor-text`}
                />
              </div>
            </div>
            <div className="overflow-auto">
              {filteredModalList.length === 0 ? (
                <LookupEmpty icon={Users} title="No students found" hint="Attendance may not be marked yet" />
              ) : (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-white text-[#6C7383]">
                    <tr className="border-b border-[#F0F1FA]">
                      <th className="text-left font-semibold py-2.5 px-5">Student</th>
                      <th className="text-left font-semibold py-2.5 px-2">Roll No</th>
                      <th className="text-left font-semibold py-2.5 px-2">Class</th>
                      <th className="py-2.5 px-5" />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredModalList.map((st) => (
                      <tr key={st.id} className="border-b border-[#F7F8FD] hover:bg-[#F5F7FF]">
                        <td className="py-2.5 px-5 font-semibold">{st.student_name}</td>
                        <td className="py-2.5 px-2 tabular-nums text-[#6C7383]">{st.roll_number || st.admission_number || '—'}</td>
                        <td className="py-2.5 px-2 text-[#6C7383]">{st.class_name ? `${st.class_name} – ${st.section_name}` : '—'}</td>
                        <td className="py-2.5 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => handleInspectStudentFromModal(st.student_id || st.id)}
                            className="px-2.5 py-1 hover:bg-[#4B49AC]/10 text-[#4B49AC] font-semibold rounded-md text-[11px] cursor-pointer"
                          >
                            View
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function LookupLoading({ label }: { label: string }) {
  return (
    <div className="py-10 flex flex-col items-center justify-center text-[#6C7383] gap-2">
      <RefreshCw className="w-5 h-5 animate-spin text-[#4B49AC]" />
      <p className="text-xs font-medium">{label}</p>
    </div>
  );
}

function LookupEmpty({ icon: Icon, title, hint }: { icon: React.ElementType; title: string; hint: string }) {
  return (
    <div className="py-10 text-center">
      <Icon className="w-9 h-9 mx-auto text-[#C9CCF0] mb-2" />
      <p className="font-semibold text-sm">{title}</p>
      <p className="text-xs text-[#6C7383]">{hint}</p>
    </div>
  );
}

function ProfileStrip({
  color,
  initial,
  photoUrl,
  name,
  tag,
  meta,
  badges,
}: {
  color: string;
  initial: string;
  photoUrl?: string | null;
  name?: string;
  tag?: string;
  meta: [string, string | undefined | null][];
  badges?: React.ReactNode;
}) {
  return (
    <div className="p-4 rounded-2xl bg-[#F5F7FF] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3.5 min-w-0">
        <UserAvatar
          src={photoUrl}
          name={name || initial}
          sizeClass="w-12 h-12"
          textClass="font-bold text-lg text-white"
          style={{ background: color }}
        />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-semibold text-base truncate">{name || '—'}</h4>
            {tag && <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-white text-[#4B49AC]">{tag}</span>}
          </div>
          <p className="text-xs text-[#6C7383] flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
            {meta.map(([k, v]) => (
              <span key={k}>
                {k}: <strong className="text-[#1F1F1F]">{v || '—'}</strong>
              </span>
            ))}
          </p>
        </div>
      </div>
      {badges && <div className="flex flex-wrap items-center gap-2">{badges}</div>}
    </div>
  );
}

function InfoCard({
  title,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  icon: React.ElementType;
  action?: [string, () => void];
  children: React.ReactNode;
}) {
  return (
    <div className="bg-[#F5F7FF] p-3.5 rounded-2xl space-y-2.5">
      <div className="flex items-center justify-between pb-1">
        <span className="flex items-center gap-1.5 font-semibold">
          <Icon className="w-4 h-4 text-[#7978E9]" />
          {title}
        </span>
        {action && (
          <button
            type="button"
            onClick={action[1]}
            className="text-[11px] font-semibold text-[#4B49AC] hover:bg-[#4B49AC]/10 px-2 py-0.5 rounded-md cursor-pointer"
          >
            {action[0]}
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

function RowList({ rows, empty }: { rows: [React.ReactNode, React.ReactNode][]; empty: string }) {
  if (rows.length === 0) return empty ? <p className="text-[#6C7383] italic text-[11px]">{empty}</p> : null;
  return (
    <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
      {rows.map(([a, b], i) => (
        <div key={i} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg text-[11px]">
          <span className="font-semibold truncate">{a}</span>
          <span className="text-[#6C7383] shrink-0">{b}</span>
        </div>
      ))}
    </div>
  );
}
