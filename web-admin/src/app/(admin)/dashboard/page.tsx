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
  CalendarCheck2,
  Cake,
  School,
  Wallet,
  ChevronRight,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useTenant } from '@/context/TenantContext';
import { DashboardSummaryResponse } from '@/lib/types';
import { DonutChart, CHART_COLORS } from '@/components/dashboard/DashboardCharts';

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

const longDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
};

const MONTH_OPTIONS = [
  ['CURRENT', 'Current month'],
  ['APR', 'April'], ['MAY', 'May'], ['JUN', 'June'], ['JUL', 'July'],
  ['AUG', 'August'], ['SEP', 'September'], ['OCT', 'October'], ['NOV', 'November'],
  ['DEC', 'December'], ['JAN', 'January'], ['FEB', 'February'], ['MAR', 'March'],
] as const;

const QUICK_LINKS = [
  { label: 'New Admission', href: '/students', icon: UserPlus, tone: 'bg-indigo-50 text-indigo-600' },
  { label: 'Fee Counter', href: '/fees', icon: Receipt, tone: 'bg-emerald-50 text-emerald-600' },
  { label: 'Student Attendance', href: '/attendance/students', icon: UserCheck, tone: 'bg-blue-50 text-blue-600' },
  { label: 'Staff Attendance', href: '/attendance/staff', icon: ClipboardCheck, tone: 'bg-purple-50 text-purple-600' },
  { label: 'Homework', href: '/homework', icon: BookOpen, tone: 'bg-amber-50 text-amber-600' },
  { label: 'Timetable', href: '/timetable', icon: CalendarDays, tone: 'bg-blue-50 text-blue-600' },
  { label: 'Notices', href: '/notices', icon: Megaphone, tone: 'bg-rose-50 text-rose-600' },
  { label: 'Report Cards', href: '/reports/greensheet', icon: FileSpreadsheet, tone: 'bg-emerald-50 text-emerald-600' },
  { label: 'Study Material', href: '/academics/study-material', icon: FolderOpen, tone: 'bg-amber-50 text-amber-600' },
  { label: 'Fee Reports', href: '/reports/daily-transactions', icon: Wallet, tone: 'bg-indigo-50 text-indigo-600' },
];

const selectCls =
  'w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg hover:border-slate-300 focus:outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/15 font-medium text-slate-800 cursor-pointer transition';

function Panel({
  title,
  subtitle,
  icon: Icon,
  action,
  children,
  className = '',
  bodyClassName = 'p-4 sm:p-5',
  id,
}: {
  title: string;
  subtitle?: string;
  icon: React.ElementType;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) {
  return (
    <section id={id} className={`bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden ${className}`}>
      <header className="px-4 sm:px-5 py-3 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-1 h-6 rounded-full bg-purple-500 shrink-0" />
          <Icon className="w-4 h-4 text-indigo-600 shrink-0" />
          <div className="min-w-0">
            <h3 className="font-semibold text-slate-900 text-sm tracking-tight truncate">{title}</h3>
            {subtitle && <p className="text-[11px] text-slate-500 truncate">{subtitle}</p>}
          </div>
        </div>
        {action}
      </header>
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

function LinkBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 px-2 py-1 rounded-md flex items-center gap-1 transition-colors cursor-pointer"
    >
      {children}
      <ArrowRight className="w-3.5 h-3.5" />
    </button>
  );
}

function StatTile({
  label,
  value,
  sub,
  icon: Icon,
  accent,
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon: React.ElementType;
  accent: string; // tailwind classes for the icon chip and left border
  onClick?: () => void;
}) {
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left bg-white rounded-xl border border-slate-200 shadow-xs p-4 flex items-start gap-3 ${
        onClick ? 'hover:border-indigo-300 hover:shadow-md transition cursor-pointer' : ''
      }`}
    >
      <span className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${accent}`}>
        <Icon className="w-5 h-5" />
      </span>
      <span className="min-w-0">
        <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</span>
        <span className="block text-xl font-bold text-slate-900 tabular-nums leading-tight mt-0.5">{value}</span>
        {sub && <span className="block text-[11px] text-slate-500 mt-0.5">{sub}</span>}
      </span>
    </Comp>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const { branding } = useTenant();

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
    return { total, paid, due, paidPct };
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

  return (
    <div className="space-y-5">
      {/* ================= WELCOME HEADER ================= */}
      <div className="relative overflow-hidden rounded-xl bg-indigo-600 text-white shadow-sm">
        <div className="absolute inset-y-0 right-0 w-1/2 bg-linear-to-l from-purple-500/25 to-transparent pointer-events-none" />
        <div className="relative px-5 py-5 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <span className="w-12 h-12 rounded-xl bg-white/10 ring-1 ring-white/20 flex items-center justify-center shrink-0">
              <School className="w-6 h-6" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-indigo-200">School Dashboard</p>
              <h2 className="text-lg sm:text-xl font-bold leading-tight truncate">{branding?.name || 'Your School'}</h2>
              <p className="text-xs text-indigo-100 mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="flex items-center gap-1">
                  <CalendarDays className="w-3.5 h-3.5" /> {longDate(viewDate)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white/10 ring-1 ring-white/20 font-semibold">
                  Session {sessionFor(viewDate)}
                </span>
                {!isToday && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-400 text-amber-950 font-semibold">
                    Viewing past date
                  </span>
                )}
              </p>
            </div>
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
              className="text-xs px-3 py-2 rounded-lg bg-white text-slate-800 font-medium border-0 focus:outline-none focus:ring-4 focus:ring-white/30 cursor-pointer"
            />
            {!isToday && (
              <button
                type="button"
                onClick={() => fetchSummary(todayISO())}
                className="text-xs px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 ring-1 ring-white/25 font-semibold transition cursor-pointer"
              >
                Today
              </button>
            )}
            <button
              type="button"
              onClick={() => fetchSummary()}
              disabled={loading}
              title="Refresh"
              aria-label="Refresh dashboard"
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 ring-1 ring-white/25 transition disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center justify-between gap-3 text-rose-800 text-xs">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            {error}
          </span>
          <button onClick={() => fetchSummary()} className="underline font-semibold hover:text-rose-950 cursor-pointer">
            Retry
          </button>
        </div>
      )}

      {/* ================= KPI STRIP ================= */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <StatTile
          label="Students"
          icon={Users}
          accent="bg-indigo-50 text-indigo-600"
          value={dash(attendance.total.toLocaleString('en-IN'))}
          sub={`${attendance.totalSections} sections`}
          onClick={() => router.push('/students')}
        />
        <StatTile
          label={`Attendance ${isToday ? 'today' : ''}`}
          icon={UserCheck}
          accent="bg-emerald-50 text-emerald-600"
          value={dash(`${attendance.pct}%`)}
          sub={`${attendance.present} present · ${attendance.absent} absent`}
          onClick={() => openAttendanceModal('PRESENT')}
        />
        <StatTile
          label="Staff present"
          icon={GraduationCap}
          accent="bg-blue-50 text-blue-600"
          value={dash(`${staff.present}/${staff.total}`)}
          sub={`${staff.absent} absent`}
          onClick={handleInspectTeacherDirect}
        />
        <StatTile
          label={`Fee ${isToday ? 'today' : 'on date'}`}
          icon={IndianRupee}
          accent="bg-emerald-50 text-emerald-600"
          value={dash(inr(daily.total))}
          sub={`${daily.count} receipt${daily.count === 1 ? '' : 's'}`}
          onClick={() => router.push('/reports/daily-transactions')}
        />
        <StatTile
          label="Pending dues"
          icon={AlertCircle}
          accent="bg-rose-50 text-rose-600"
          value={dash(inr(fee.due))}
          sub={`${fee.paidPct}% of ${inr(fee.total)} collected`}
          onClick={() => router.push('/fees')}
        />
        <StatTile
          label="Leave requests"
          icon={CalendarCheck2}
          accent="bg-amber-50 text-amber-600"
          value={dash(data?.kpis?.pending_leaves_count ?? pendingLeaves.length)}
          sub="awaiting approval"
          onClick={() => router.push('/leaves/staff')}
        />
      </div>

      {/* ================= QUICK LINKS ================= */}
      <Panel title="Quick links" icon={ChevronRight} bodyClassName="p-3 sm:p-4">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {QUICK_LINKS.map((q) => (
            <button
              key={q.label}
              type="button"
              onClick={() => router.push(q.href)}
              className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-white hover:border-indigo-300 hover:bg-indigo-50/40 transition text-left cursor-pointer group"
            >
              <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${q.tone}`}>
                <q.icon className="w-4 h-4" />
              </span>
              <span className="text-xs font-semibold text-slate-700 group-hover:text-indigo-700 leading-tight">{q.label}</span>
            </button>
          ))}
        </div>
      </Panel>

      {/* ================= ATTENDANCE + FEES ================= */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <Panel
          className="xl:col-span-5"
          title={`Student attendance – ${dayLabel}`}
          subtitle={`${attendance.markedSections} of ${attendance.totalSections} sections marked`}
          icon={UserCheck}
          action={<LinkBtn onClick={() => router.push('/attendance/students')}>Mark</LinkBtn>}
        >
          <div className="flex flex-col sm:flex-row items-center gap-5">
            <div className="w-48 shrink-0">
              <DonutChart
                slices={[
                  { label: 'Present', value: attendance.present, color: CHART_COLORS.present },
                  { label: 'Absent', value: attendance.absent, color: CHART_COLORS.absent },
                  { label: 'Not marked', value: attendance.notMarked, color: CHART_COLORS.notMarked },
                ]}
                centerValue={`${attendance.pct}%`}
                centerLabel="present"
              />
            </div>
            <div className="w-full space-y-2">
              {[
                { label: 'Present', value: attendance.present, dot: 'bg-emerald-500', tab: 'PRESENT' as const },
                { label: 'Absent', value: attendance.absent, dot: 'bg-rose-300', tab: 'ABSENT' as const },
                { label: 'Not marked', value: attendance.notMarked, dot: 'bg-slate-300', tab: null },
              ].map((r) => (
                <button
                  key={r.label}
                  type="button"
                  disabled={!r.tab}
                  onClick={() => r.tab && openAttendanceModal(r.tab)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg border border-slate-200 text-xs enabled:hover:border-indigo-300 enabled:hover:bg-indigo-50/40 enabled:cursor-pointer transition"
                >
                  <span className="flex items-center gap-2 font-medium text-slate-700">
                    <span className={`w-2.5 h-2.5 rounded-full ${r.dot}`} />
                    {r.label}
                  </span>
                  <span className="font-bold text-slate-900 tabular-nums">{dash(r.value.toLocaleString('en-IN'))}</span>
                </button>
              ))}
              <div className="pt-1">
                <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                  <span>Sections marked</span>
                  <span className="font-semibold text-slate-700">
                    {attendance.markedSections}/{attendance.totalSections}
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                    style={{
                      width: `${attendance.totalSections ? (attendance.markedSections / attendance.totalSections) * 100 : 0}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </Panel>

        <Panel
          className="xl:col-span-7"
          title="Fee collection"
          subtitle={`Session ${sessionFor(viewDate)} · ${fee.paidPct}% collected`}
          icon={Wallet}
          action={
            <div className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200 text-[11px]">
              {(
                [
                  ['TODAY', dayLabel],
                  ['MONTHLY', monthly.label.split(' ')[0]],
                  ['MATRIX', 'Month-wise'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setActiveFeeView(k)}
                  className={`px-2.5 py-1 rounded-md font-semibold whitespace-nowrap transition cursor-pointer ${
                    activeFeeView === k ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          }
        >
          {/* Filters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
            <select
              aria-label="Class"
              value={selectedClass}
              onChange={(e) => {
                setSelectedClass(e.target.value);
                setSelectedSection('ALL');
              }}
              className={selectCls}
            >
              <option value="ALL">All classes</option>
              {distinctClasses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <select aria-label="Section" value={selectedSection} onChange={(e) => setSelectedSection(e.target.value)} className={selectCls}>
              <option value="ALL">All sections</option>
              {sectionsFor(selectedClass).map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <select aria-label="Month" value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} className={selectCls}>
              {MONTH_OPTIONS.map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => fetchSummary(selectedDate)}
              disabled={loading}
              className="py-2 px-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" /> Apply
            </button>
          </div>

          {/* Summary row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 mb-4">
            {[
              { l: dayLabel, v: daily.total, c: 'text-emerald-700' },
              { l: monthly.label, v: monthly.total, c: 'text-blue-700' },
              { l: 'Total collected', v: fee.paid, c: 'text-slate-900' },
              { l: 'Pending dues', v: fee.due, c: 'text-rose-700' },
            ].map((x) => (
              <div key={x.l} className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 truncate">{x.l}</p>
                <p className={`text-base font-bold tabular-nums ${x.c}`}>{dash(inr(x.v))}</p>
              </div>
            ))}
          </div>

          {activeFeeView === 'MATRIX' ? (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="text-left py-2 px-3">Month</th>
                    <th className="text-right py-2 px-3">Scheduled</th>
                    <th className="text-right py-2 px-3">Collected</th>
                    <th className="text-right py-2 px-3">Pending</th>
                    <th className="text-left py-2 px-3 w-32">Collection</th>
                    <th className="text-center py-2 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthlyMatrix.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        {loading ? 'Loading…' : 'No fee schedule found for this session'}
                      </td>
                    </tr>
                  ) : (
                    monthlyMatrix.map((m) => {
                      const st = {
                        PAID: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
                        PARTIAL: 'bg-amber-50 text-amber-700 ring-amber-200',
                        OVERDUE: 'bg-rose-50 text-rose-700 ring-rose-200',
                        UPCOMING: 'bg-slate-50 text-slate-600 ring-slate-200',
                      }[m.status];
                      const label = { PAID: 'Paid', PARTIAL: 'Partial', OVERDUE: 'Overdue', UPCOMING: 'Upcoming' }[m.status];
                      return (
                        <tr key={m.month_key} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3 font-semibold text-slate-800 whitespace-nowrap">
                            {m.month_name} <span className="text-slate-400 font-normal">{m.year}</span>
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">{inr(m.scheduled_amount)}</td>
                          <td className="py-2 px-3 text-right tabular-nums text-emerald-700 font-semibold">{inr(m.collected_amount)}</td>
                          <td className="py-2 px-3 text-right tabular-nums text-rose-600">
                            {inr(m.pending_amount)}
                            {m.defaulters_count > 0 && (
                              <span className="block text-[10px] text-slate-400">{m.defaulters_count} students</span>
                            )}
                          </td>
                          <td className="py-2 px-3">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    m.collection_percentage >= 100 ? 'bg-emerald-500' : m.collection_percentage > 50 ? 'bg-indigo-600' : 'bg-amber-500'
                                  }`}
                                  style={{ width: `${Math.min(100, m.collection_percentage)}%` }}
                                />
                              </div>
                              <span className="text-[10px] font-semibold text-slate-600 tabular-nums w-8 text-right">
                                {m.collection_percentage}%
                              </span>
                            </div>
                          </td>
                          <td className="py-2 px-3 text-center">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ring-1 ${st}`}>{label}</span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              {[
                { k: 'cash' as const, l: 'Cash', icon: Banknote, tone: 'bg-emerald-50 text-emerald-600', mode: 'CASH' },
                { k: 'online' as const, l: 'Online / Bank', icon: CreditCard, tone: 'bg-blue-50 text-blue-600', mode: 'ONLINE' },
                { k: 'cheque' as const, l: 'Cheque / DD', icon: Landmark, tone: 'bg-amber-50 text-amber-600', mode: 'CHEQUES' },
                { k: 'upi' as const, l: 'UPI / App', icon: Smartphone, tone: 'bg-purple-50 text-purple-600', mode: 'APP_PAYMENTS' },
              ].map((m) => (
                <button
                  key={m.k}
                  type="button"
                  onClick={() => router.push(`/reports/daily-transactions?mode=${m.mode}`)}
                  className="text-left p-3 rounded-lg border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/30 transition cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <span className={`w-7 h-7 rounded-md flex items-center justify-center ${m.tone}`}>
                      <m.icon className="w-3.5 h-3.5" />
                    </span>
                    <span className="text-xs font-semibold text-slate-700">{m.l}</span>
                  </span>
                  <span className="block mt-2 text-sm font-bold text-slate-900 tabular-nums">{dash(inr(activeModes[m.k].amount))}</span>
                  <span className="block text-[10px] text-slate-500">
                    {activeModes[m.k].count} payment{activeModes[m.k].count === 1 ? '' : 's'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {/* ================= CLASS REGISTER + LEAVES / BIRTHDAYS ================= */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <Panel
          className="xl:col-span-8"
          title={`Class-wise register – ${dayLabel}`}
          subtitle={`Attendance marked in ${attendance.markedSections}/${attendance.totalSections} · Homework given in ${homeworkGiven}/${attendance.totalSections}`}
          icon={ClipboardCheck}
          bodyClassName=""
        >
          <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500 z-10">
                <tr>
                  <th className="text-left py-2 px-4">Class</th>
                  <th className="text-center py-2 px-3">Students</th>
                  <th className="text-center py-2 px-3">Present</th>
                  <th className="text-center py-2 px-3">Absent</th>
                  <th className="text-center py-2 px-3">Attendance</th>
                  <th className="text-center py-2 px-3">Homework</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.sections || []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      {loading ? 'Loading…' : 'No classes set up yet'}
                    </td>
                  </tr>
                ) : (
                  (data?.sections || []).map((s) => (
                    <tr key={`${s.class_id}_${s.section_id}`} className="hover:bg-slate-50/70">
                      <td className="py-2 px-4 font-semibold text-slate-800 whitespace-nowrap">
                        {s.class_name} – {s.section_name}
                      </td>
                      <td className="py-2 px-3 text-center tabular-nums">{s.total_students}</td>
                      <td className="py-2 px-3 text-center tabular-nums text-emerald-700 font-semibold">
                        {s.is_attendance_marked ? s.present_count : '—'}
                      </td>
                      <td className="py-2 px-3 text-center tabular-nums text-rose-600 font-semibold">
                        {s.is_attendance_marked ? s.absent_count : '—'}
                      </td>
                      <td className="py-2 px-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ring-1 ${
                            s.attendance_status === 'GREEN'
                              ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                              : 'bg-rose-50 text-rose-700 ring-rose-200'
                          }`}
                        >
                          {s.attendance_status === 'GREEN' ? 'Marked' : 'Pending'}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ring-1 ${
                            s.homework_status === 'GREEN'
                              ? 'bg-blue-50 text-blue-700 ring-blue-200'
                              : 'bg-amber-50 text-amber-700 ring-amber-200'
                          }`}
                        >
                          {s.homework_status === 'GREEN' ? `Given (${s.homework_count})` : 'Not given'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Panel>

        <div className="xl:col-span-4 space-y-5">
          <Panel
            title="Pending leave requests"
            icon={CalendarCheck2}
            bodyClassName="p-0"
            action={<LinkBtn onClick={() => router.push('/leaves/staff')}>All</LinkBtn>}
          >
            {pendingLeaves.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-400">No pending leave requests</p>
            ) : (
              <ul className="divide-y divide-slate-100 max-h-56 overflow-y-auto">
                {pendingLeaves.slice(0, 8).map((l) => (
                  <li key={l.id} className="px-4 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800 truncate">{l.applicant_name}</span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                          l.applicant_type === 'STAFF' ? 'bg-blue-50 text-blue-700' : 'bg-purple-50 text-purple-700'
                        }`}
                      >
                        {l.applicant_type === 'STAFF' ? 'Staff' : 'Student'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">
                      {toDMY(l.start_date)} → {toDMY(l.end_date)}
                      {l.leave_type ? ` · ${l.leave_type}` : ''} {l.detail ? ` · ${l.detail}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title={`Birthdays – ${dayLabel}`} icon={Cake} bodyClassName="p-0">
            {birthdays.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-400">No birthdays</p>
            ) : (
              <ul className="divide-y divide-slate-100 max-h-48 overflow-y-auto">
                {birthdays.map((b) => (
                  <li key={`${b.role}_${b.id}`} className="px-4 py-2.5 flex items-center gap-3 text-xs">
                    <span className="w-8 h-8 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center font-bold shrink-0">
                      {b.name?.[0] || '?'}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-semibold text-slate-800 truncate">{b.name}</span>
                      <span className="block text-[11px] text-slate-500 truncate">
                        {b.role === 'STAFF' ? 'Staff' : 'Student'}
                        {b.detail ? ` · ${b.detail}` : ''}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      {/* ================= STUDENT / TEACHER LOOKUP ================= */}
      <Panel
        id="institutional-inspector"
        className="scroll-mt-6"
        title="Student & teacher lookup"
        subtitle="Attendance, fees, guardians and timetable in one place"
        icon={Search}
        bodyClassName=""
        action={
          <div className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200 text-[11px]">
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
                className={`px-2.5 py-1 rounded-md font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                  inspectorTab === k ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        }
      >
        {/* Selection bar */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2">
          {inspectorTab === 'STUDENT' ? (
            <>
              <select
                aria-label="Class"
                value={inspectorClassId}
                onChange={(e) => {
                  setInspectorClassId(e.target.value);
                  setInspectorSectionId('ALL');
                }}
                className={`${selectCls} lg:col-span-2`}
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
                className={`${selectCls} lg:col-span-2`}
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
                className={`${selectCls} lg:col-span-5`}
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
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search name / roll no"
                  value={inspectorSearchQuery}
                  onChange={(e) => setInspectorSearchQuery(e.target.value)}
                  className={`${selectCls} pl-8 cursor-text`}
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
              className={`${selectCls} lg:col-span-6`}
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

        <div className="p-4 sm:p-5">
          {inspectorTab === 'STUDENT' ? (
            loadingStudentInspect ? (
              <LookupLoading label="Loading student details…" />
            ) : !studentInspection ? (
              <LookupEmpty icon={Users} title="No student selected" hint="Pick a student from the list above" />
            ) : (
              <div className="space-y-4">
                <ProfileStrip
                  initial={studentInspection.student?.first_name?.[0] || 'S'}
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
                        className={`px-2.5 py-1 rounded-lg ring-1 text-xs font-semibold flex items-center gap-1.5 ${
                          studentInspection.attendance?.status === 'PRESENT'
                            ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                            : studentInspection.attendance?.status === 'ABSENT'
                              ? 'bg-rose-50 text-rose-800 ring-rose-200'
                              : 'bg-amber-50 text-amber-800 ring-amber-200'
                        }`}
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
                        className={`px-2.5 py-1 rounded-lg ring-1 text-xs font-semibold ${
                          (studentInspection.fees?.due || 0) === 0
                            ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                            : 'bg-rose-50 text-rose-800 ring-rose-200'
                        }`}
                      >
                        {(studentInspection.fees?.due || 0) === 0 ? 'Fees clear' : `${inr(studentInspection.fees?.due)} due`}
                      </span>
                    </>
                  }
                />
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  <InfoCard title="Teachers" icon={GraduationCap} action={['Allocations', () => router.push('/academics/allocations')]}>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <p className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">Class teacher</p>
                      <p className="font-bold text-slate-900 text-sm">{studentInspection.class_teacher?.teacher_name || 'Not assigned'}</p>
                      {studentInspection.class_teacher?.phone && (
                        <p className="text-[11px] text-slate-500 flex items-center gap-1">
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
                        ['Total', studentInspection.fees?.total, 'text-slate-900'],
                        ['Paid', studentInspection.fees?.paid, 'text-emerald-700'],
                        ['Due', studentInspection.fees?.due, 'text-rose-700'],
                      ].map(([l, v, c]) => (
                        <div key={l as string} className="bg-white p-2 rounded-lg border border-slate-200">
                          <p className="text-[10px] text-slate-500">{l as string}</p>
                          <p className={`font-bold tabular-nums ${c}`}>{inr(v as number)}</p>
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
                    <p className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold pt-1">Periods today</p>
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
                initial={teacherInspection.teacher?.first_name?.[0] || 'T'}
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
                      className="px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg text-xs font-semibold text-slate-700 transition cursor-pointer"
                    >
                      Staff list
                    </button>
                    <button
                      type="button"
                      onClick={() => router.push('/academics/allocations')}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer"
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
      </Panel>

      {/* ================= RECENT ACTIVITY ================= */}
      <Panel
        title="Recent activity"
        icon={Clock}
        bodyClassName=""
        action={<LinkBtn onClick={() => router.push('/reports/daily-transactions')}>View all</LinkBtn>}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="text-left py-2 px-4 w-28">Date</th>
                <th className="text-left py-2 px-3 w-20">Time</th>
                <th className="text-left py-2 px-3">Activity</th>
                <th className="text-right py-2 px-4 w-32">User</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentActivities.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-400">No activity recorded yet</td>
                </tr>
              ) : (
                recentActivities.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70">
                    <td className="py-2 px-4 tabular-nums text-slate-600">{a.date}</td>
                    <td className="py-2 px-3 tabular-nums text-slate-500">{a.time}</td>
                    <td className="py-2 px-3 font-medium text-slate-800">{a.activity}</td>
                    <td className="py-2 px-4 text-right text-slate-500">{a.user}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* ================= ATTENDANCE ROSTER MODAL ================= */}
      {attendanceModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
          onClick={(e) => e.target === e.currentTarget && setAttendanceModalOpen(false)}
        >
          <div role="dialog" aria-modal="true" className="bg-white w-full max-w-2xl rounded-xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-indigo-600" />
                  Attendance – {toDMY(viewDate)}
                </h3>
                <p className="text-[11px] text-slate-500">Students marked present and absent</p>
              </div>
              <button
                onClick={() => setAttendanceModalOpen(false)}
                aria-label="Close"
                className="text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3 border-b border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg w-full sm:w-auto">
                {(['PRESENT', 'ABSENT'] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setAttendanceModalTab(t)}
                    className={`flex-1 sm:flex-none px-3 py-1 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                      attendanceModalTab === t ? 'bg-white shadow-xs text-slate-900' : 'text-slate-600'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${t === 'PRESENT' ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                    {t === 'PRESENT' ? `Present (${modalPresentList.length})` : `Absent (${modalAbsentList.length})`}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search name or roll no"
                  value={attendanceSearch}
                  onChange={(e) => setAttendanceSearch(e.target.value)}
                  className={`${selectCls} pl-8 cursor-text`}
                />
              </div>
            </div>
            <div className="overflow-auto">
              {filteredModalList.length === 0 ? (
                <LookupEmpty icon={Users} title="No students found" hint="Attendance may not be marked yet" />
              ) : (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="text-left py-2 px-4">Student</th>
                      <th className="text-left py-2 px-3">Roll No</th>
                      <th className="text-left py-2 px-3">Class</th>
                      <th className="py-2 px-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredModalList.map((st) => (
                      <tr key={st.id} className="hover:bg-slate-50/70">
                        <td className="py-2 px-4 font-semibold text-slate-800">{st.student_name}</td>
                        <td className="py-2 px-3 tabular-nums">{st.roll_number || st.admission_number || '—'}</td>
                        <td className="py-2 px-3">{st.class_name ? `${st.class_name} – ${st.section_name}` : '—'}</td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleInspectStudentFromModal(st.student_id || st.id)}
                            className="px-2 py-1 hover:bg-indigo-50 text-indigo-600 font-semibold rounded-md text-[11px] cursor-pointer"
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
    <div className="py-10 flex flex-col items-center justify-center text-slate-400 gap-2">
      <RefreshCw className="w-5 h-5 animate-spin text-indigo-600" />
      <p className="text-xs font-medium">{label}</p>
    </div>
  );
}

function LookupEmpty({ icon: Icon, title, hint }: { icon: React.ElementType; title: string; hint: string }) {
  return (
    <div className="py-10 text-center">
      <Icon className="w-9 h-9 mx-auto text-slate-300 mb-2" />
      <p className="font-semibold text-slate-700 text-sm">{title}</p>
      <p className="text-xs text-slate-400">{hint}</p>
    </div>
  );
}

function ProfileStrip({
  initial,
  name,
  tag,
  meta,
  badges,
}: {
  initial: string;
  name?: string;
  tag?: string;
  meta: [string, string | undefined | null][];
  badges?: React.ReactNode;
}) {
  return (
    <div className="p-4 rounded-xl bg-indigo-50/60 border border-indigo-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3.5 min-w-0">
        <span className="w-12 h-12 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-lg shrink-0">
          {initial}
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-semibold text-slate-900 text-base truncate">{name || '—'}</h4>
            {tag && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-white text-slate-600 ring-1 ring-slate-200">{tag}</span>
            )}
          </div>
          <p className="text-xs text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
            {meta.map(([k, v]) => (
              <span key={k}>
                {k}: <strong className="text-slate-700">{v || '—'}</strong>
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
    <div className="bg-slate-50/70 p-3.5 rounded-xl border border-slate-200 space-y-2.5">
      <div className="flex items-center justify-between pb-2 border-b border-slate-200">
        <span className="flex items-center gap-1.5 font-semibold text-slate-800">
          <Icon className="w-4 h-4 text-slate-400" />
          {title}
        </span>
        {action && (
          <button
            type="button"
            onClick={action[1]}
            className="text-[11px] font-semibold text-indigo-600 hover:bg-indigo-50 px-2 py-0.5 rounded-md cursor-pointer"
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
  if (rows.length === 0) return empty ? <p className="text-slate-400 italic text-[11px]">{empty}</p> : null;
  return (
    <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
      {rows.map(([a, b], i) => (
        <div key={i} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px]">
          <span className="font-semibold text-slate-700 truncate">{a}</span>
          <span className="text-slate-500 shrink-0">{b}</span>
        </div>
      ))}
    </div>
  );
}
