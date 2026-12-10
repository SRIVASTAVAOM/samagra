'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  NotebookPen,
  Plus,
  Calendar,
  Filter,
  RotateCcw,
  Edit3,
  Trash2,
  X,
  CheckCircle2,
  AlertCircle,
  Clock,
  Eye,
  Lock,
  ChevronDown,
  ChevronUp,
  History,
  Loader2,
  BookOpen,
} from 'lucide-react';
import { api, apiRequest } from '@/lib/api';
import { ClassItem, SubjectItem } from '@/lib/types';

type VisibilityType = 'ALL' | 'STAFF_ONLY';

interface LogDiaryEntry {
  id: string;
  school_id: string;
  session_id: string | null;
  session_label?: string | null;
  log_date: string;
  class_id: string;
  class_name: string | null;
  section_id: string | null;
  section_name: string | null;
  subject_id: string | null;
  subject_name: string | null;
  subject_code: string | null;
  teacher_id: string | null;
  teacher_name: string | null;
  period_number: number | null;
  topic_taught: string;
  classwork: string | null;
  homework: string | null;
  remarks: string | null;
  attachment_url: string | null;
  visibility: VisibilityType;
  created_by: string;
  created_by_name: string | null;
  updated_by: string | null;
  updated_by_name: string | null;
  edit_note: string | null;
  created_at: string;
  updated_at: string;
}

interface PendingClassItem {
  class_id: string;
  class_name: string;
  section_id: string | null;
  section_name: string | null;
}

interface LogDiarySummary {
  log_date: string;
  total_entries: number;
  edited_entries: number;
  pending_classes_count: number;
  pending_classes: PendingClassItem[];
}

interface StaffOption {
  id: string;
  user_id: string;
  staff_name: string;
  employee_code?: string;
}

const todayISO = () => new Date().toISOString().slice(0, 10);

export default function LogDiaryPage() {
  const [entries, setEntries] = useState<LogDiaryEntry[]>([]);
  const [totalEntriesCount, setTotalEntriesCount] = useState(0);
  const [summary, setSummary] = useState<LogDiarySummary | null>(null);
  const [pendingExpanded, setPendingExpanded] = useState(false);

  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [staffList, setStaffList] = useState<StaffOption[]>([]);

  const [loading, setLoading] = useState(true);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Filters
  const [selectedDate, setSelectedDate] = useState<string>(todayISO());
  const [allDates, setAllDates] = useState(false);
  const [filterClassId, setFilterClassId] = useState<string>('ALL');
  const [filterSectionId, setFilterSectionId] = useState<string>('ALL');
  const [filterSubjectId, setFilterSubjectId] = useState<string>('ALL');
  const [filterTeacherId, setFilterTeacherId] = useState<string>('ALL');
  const [filterVisibility, setFilterVisibility] = useState<'ALL_TYPES' | VisibilityType>('ALL_TYPES');

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<LogDiaryEntry | null>(null);
  const [formData, setFormData] = useState({
    log_date: todayISO(),
    class_id: '',
    section_id: '',
    subject_id: '',
    teacher_id: '',
    period_number: '',
    topic_taught: '',
    classwork: '',
    homework: '',
    remarks: '',
    attachment_url: '',
    visibility: 'ALL' as VisibilityType,
    edit_note: '',
  });

  const filterSections = useMemo(() => {
    if (filterClassId === 'ALL') return [];
    const cls = classes.find((c) => c.id === filterClassId);
    return cls?.sections || [];
  }, [classes, filterClassId]);

  const modalSections = useMemo(() => {
    if (!formData.class_id) return [];
    const cls = classes.find((c) => c.id === formData.class_id);
    return cls?.sections || [];
  }, [classes, formData.class_id]);

  const loadMetadata = useCallback(async () => {
    try {
      const [clsRes, subRes, staffRes] = await Promise.all([
        api.academics.getClasses(),
        api.academics.getSubjects(),
        api.admin.getAllStaff(undefined, true),
      ]);
      setClasses(Array.isArray(clsRes) ? clsRes : []);
      setSubjects(Array.isArray(subRes) ? subRes : []);
      const validStaff = (Array.isArray(staffRes) ? staffRes : []).filter(
        (s: StaffOption) => Boolean(s.user_id)
      );
      setStaffList(validStaff);
    } catch {
      // Non-fatal; dropdowns simply remain empty if a lookup fails
    }
  }, []);

  const loadEntries = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const params = new URLSearchParams();
      if (!allDates && selectedDate) params.set('log_date', selectedDate);
      if (filterClassId !== 'ALL') params.set('class_id', filterClassId);
      if (filterSectionId !== 'ALL') params.set('section_id', filterSectionId);
      if (filterSubjectId !== 'ALL') params.set('subject_id', filterSubjectId);
      if (filterTeacherId !== 'ALL') params.set('teacher_id', filterTeacherId);
      if (filterVisibility !== 'ALL_TYPES') params.set('visibility', filterVisibility);
      params.set('limit', '50');

      const data = await apiRequest<{ entries: LogDiaryEntry[]; total: number }>(
        `/log-diary?${params.toString()}`
      );
      setEntries(data.entries || []);
      setTotalEntriesCount(data.total ?? 0);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load log diary entries.');
    } finally {
      setLoading(false);
    }
  }, [allDates, selectedDate, filterClassId, filterSectionId, filterSubjectId, filterTeacherId, filterVisibility]);

  const loadSummary = useCallback(async () => {
    const summaryDate = selectedDate || todayISO();
    setSummaryLoading(true);
    try {
      const data = await apiRequest<LogDiarySummary>(
        `/log-diary/summary?log_date=${encodeURIComponent(summaryDate)}`
      );
      setSummary(data);
    } catch {
      setSummary(null);
    } finally {
      setSummaryLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    loadEntries();
  }, [loadEntries]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const showSuccess = (msg: string) => {
    setSuccessMessage(msg);
    setTimeout(() => setSuccessMessage(null), 4000);
  };

  const resetFilters = () => {
    setAllDates(false);
    setSelectedDate(todayISO());
    setFilterClassId('ALL');
    setFilterSectionId('ALL');
    setFilterSubjectId('ALL');
    setFilterTeacherId('ALL');
    setFilterVisibility('ALL_TYPES');
  };

  const openCreateModal = (preset?: { class_id?: string; section_id?: string | null }) => {
    setEditingEntry(null);
    setErrorMessage(null);
    setFormData({
      log_date: selectedDate || todayISO(),
      class_id: preset?.class_id || classes[0]?.id || '',
      section_id: preset?.section_id || '',
      subject_id: '',
      teacher_id: '',
      period_number: '',
      topic_taught: '',
      classwork: '',
      homework: '',
      remarks: '',
      attachment_url: '',
      visibility: 'ALL',
      edit_note: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (entry: LogDiaryEntry) => {
    setEditingEntry(entry);
    setErrorMessage(null);
    setFormData({
      log_date: entry.log_date || todayISO(),
      class_id: entry.class_id || '',
      section_id: entry.section_id || '',
      subject_id: entry.subject_id || '',
      teacher_id: entry.teacher_id || '',
      period_number: entry.period_number ? String(entry.period_number) : '',
      topic_taught: entry.topic_taught || '',
      classwork: entry.classwork || '',
      homework: entry.homework || '',
      remarks: entry.remarks || '',
      attachment_url: entry.attachment_url || '',
      visibility: entry.visibility || 'ALL',
      edit_note: entry.edit_note || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.class_id || !formData.topic_taught.trim()) {
      setErrorMessage('Class and Topic Taught are required.');
      return;
    }
    setSaving(true);
    setErrorMessage(null);
    try {
      const payload: Record<string, unknown> = {
        log_date: formData.log_date || todayISO(),
        class_id: formData.class_id,
        section_id: formData.section_id || null,
        subject_id: formData.subject_id || null,
        teacher_id: formData.teacher_id || null,
        period_number: formData.period_number ? Number(formData.period_number) : null,
        topic_taught: formData.topic_taught.trim(),
        classwork: formData.classwork.trim() || null,
        homework: formData.homework.trim() || null,
        remarks: formData.remarks.trim() || null,
        attachment_url: formData.attachment_url.trim() || null,
        visibility: formData.visibility,
      };

      if (editingEntry) {
        payload.edit_note = formData.edit_note.trim() || null;
        await apiRequest(`/log-diary/${encodeURIComponent(editingEntry.id)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showSuccess('Log diary entry updated with audit trail.');
      } else {
        await apiRequest('/log-diary', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showSuccess('Log diary entry added successfully.');
      }

      setModalOpen(false);
      await Promise.all([loadEntries(), loadSummary()]);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save log diary entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (entry: LogDiaryEntry) => {
    if (!window.confirm(`Delete log entry "${entry.topic_taught}" for ${entry.class_name || 'class'}?`)) {
      return;
    }
    try {
      await apiRequest(`/log-diary/${encodeURIComponent(entry.id)}`, {
        method: 'DELETE',
      });
      showSuccess('Log diary entry deleted.');
      await Promise.all([loadEntries(), loadSummary()]);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to delete log diary entry.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-amber-50 text-amber-600 border border-amber-200">
              <NotebookPen className="w-5 h-5" />
            </span>
            Daily Log Diary
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Track period-wise topics taught, classwork, homework, and teacher remarks across classes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openCreateModal()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0f1d3a] hover:bg-[#162a52] text-white text-xs font-bold shadow-sm transition cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Log Entry
        </button>
      </div>

      {/* Feedback Banners */}
      {successMessage && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          {successMessage}
        </div>
      )}
      {errorMessage && !modalOpen && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            {errorMessage}
          </span>
          <button onClick={() => setErrorMessage(null)} className="text-rose-500 hover:text-rose-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top KPI Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Total Entries ({selectedDate || todayISO()})
            </span>
            <BookOpen className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-2">
            {summaryLoading ? '…' : summary?.total_entries ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {allDates ? `${totalEntriesCount} matching across all dates` : 'Recorded for selected date'}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Pending Classes
            </span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="flex items-baseline justify-between mt-2">
            <span className="text-2xl font-black text-slate-900">
              {summaryLoading ? '…' : summary?.pending_classes_count ?? 0}
            </span>
            {summary && summary.pending_classes.length > 0 && (
              <button
                type="button"
                onClick={() => setPendingExpanded((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 hover:text-amber-800 cursor-pointer"
              >
                {pendingExpanded ? 'Hide classes' : 'View pending'}
                {pendingExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Active class-sections with zero entries on this date
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Edited by Admin
            </span>
            <History className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-2">
            {summaryLoading ? '…' : summary?.edited_entries ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Entries reviewed or updated with audit note
          </div>
        </div>
      </div>

      {/* Expandable Pending Classes Chips */}
      {pendingExpanded && summary && summary.pending_classes.length > 0 && (
        <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 space-y-2.5">
          <div className="text-xs font-bold text-amber-900">
            Classes awaiting Log Diary entry for {summary.log_date} (click any chip to add):
          </div>
          <div className="flex flex-wrap gap-2">
            {summary.pending_classes.map((pc) => (
              <button
                key={`${pc.class_id}-${pc.section_id || 'none'}`}
                type="button"
                onClick={() => openCreateModal({ class_id: pc.class_id, section_id: pc.section_id })}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-amber-200 hover:border-amber-400 text-xs font-semibold text-slate-800 shadow-2xs cursor-pointer transition"
              >
                <Plus className="w-3 h-3 text-amber-600" />
                {pc.class_name}
                {pc.section_name ? ` - ${pc.section_name}` : ''}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
            <Filter className="w-3.5 h-3.5" />
            Filters
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setAllDates(false);
                setSelectedDate(todayISO());
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                !allDates && selectedDate === todayISO()
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setAllDates((prev) => !prev)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                allDates
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              All Dates
            </button>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Date</label>
            <div className="relative">
              <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
              <input
                type="date"
                value={selectedDate}
                disabled={allDates}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 disabled:bg-slate-100 disabled:text-slate-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Class</label>
            <select
              value={filterClassId}
              onChange={(e) => {
                setFilterClassId(e.target.value);
                setFilterSectionId('ALL');
              }}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white"
            >
              <option value="ALL">All Classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Section</label>
            <select
              value={filterSectionId}
              disabled={filterClassId === 'ALL'}
              onChange={(e) => setFilterSectionId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white disabled:bg-slate-100"
            >
              <option value="ALL">All Sections</option>
              {filterSections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Subject</label>
            <select
              value={filterSubjectId}
              onChange={(e) => setFilterSubjectId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white"
            >
              <option value="ALL">All Subjects</option>
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Teacher</label>
            <select
              value={filterTeacherId}
              onChange={(e) => setFilterTeacherId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white"
            >
              <option value="ALL">All Teachers</option>
              {staffList.map((st) => (
                <option key={st.user_id} value={st.user_id}>
                  {st.staff_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Visibility</label>
            <select
              value={filterVisibility}
              onChange={(e) => setFilterVisibility(e.target.value as 'ALL_TYPES' | VisibilityType)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white"
            >
              <option value="ALL_TYPES">All</option>
              <option value="ALL">Parents &amp; Staff (ALL)</option>
              <option value="STAFF_ONLY">Staff Only (STAFF_ONLY)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Entries List */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading log diary entries...
        </div>
      ) : entries.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
          <NotebookPen className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="text-sm font-bold text-slate-700">No log diary entries found</div>
          <p className="text-xs text-slate-400">
            Try switching filters or add a new teaching log entry for {allDates ? 'any date' : selectedDate}.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs hover:border-slate-300 transition space-y-3"
            >
              {/* Meta Header */}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold">
                    {entry.log_date}
                  </span>
                  {entry.period_number && (
                    <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold">
                      Period {entry.period_number}
                    </span>
                  )}
                  <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold">
                    {entry.class_name || 'Class'}
                    {entry.section_name ? ` - ${entry.section_name}` : ''}
                  </span>
                  {entry.subject_name && (
                    <span className="px-2.5 py-1 rounded-lg bg-sky-50 text-sky-800 border border-sky-200 text-xs font-semibold">
                      {entry.subject_name}
                    </span>
                  )}
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                      entry.visibility === 'STAFF_ONLY'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}
                  >
                    {entry.visibility === 'STAFF_ONLY' ? (
                      <>
                        <Lock className="w-3 h-3" />
                        STAFF_ONLY
                      </>
                    ) : (
                      <>
                        <Eye className="w-3 h-3" />
                        ALL
                      </>
                    )}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditModal(entry)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer transition"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(entry)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-xs font-semibold text-rose-700 cursor-pointer transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>

              {/* Topic & Content */}
              <div>
                <h3 className="text-sm font-bold text-slate-900">{entry.topic_taught}</h3>
                <div className="text-xs text-slate-500 mt-0.5">
                  Teacher: <span className="font-semibold text-slate-700">{entry.teacher_name || entry.created_by_name || 'Staff'}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Classwork
                  </div>
                  <div className="text-slate-700 whitespace-pre-wrap">{entry.classwork || '—'}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Homework
                  </div>
                  <div className="text-slate-700 whitespace-pre-wrap">{entry.homework || '—'}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Remarks
                  </div>
                  <div className="text-slate-700 whitespace-pre-wrap">{entry.remarks || '—'}</div>
                </div>
              </div>

              {/* Audit Trail Badge */}
              {entry.updated_by && (
                <div
                  title={entry.edit_note || 'Edited'}
                  className="inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-violet-50 border border-violet-200 text-xs text-violet-900"
                >
                  <History className="w-3.5 h-3.5 text-violet-600 shrink-0" />
                  <span className="font-semibold">
                    Edited by {entry.updated_by_name || 'Admin'}
                  </span>
                  {entry.edit_note && (
                    <span className="text-violet-700">— &ldquo;{entry.edit_note}&rdquo;</span>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {editingEntry ? 'Edit Log Diary Entry' : 'Add Log Diary Entry'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingEntry
                    ? 'Changes are tracked with your user ID and optional edit reason.'
                    : 'Record daily teaching progress, classwork, homework, and remarks.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              {errorMessage && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-semibold">
                  {errorMessage}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={formData.log_date}
                    onChange={(e) => setFormData({ ...formData, log_date: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Class *</label>
                  <select
                    required
                    value={formData.class_id}
                    onChange={(e) => setFormData({ ...formData, class_id: e.target.value, section_id: '' })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white"
                  >
                    <option value="">Select Class</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Section</label>
                  <select
                    value={formData.section_id}
                    onChange={(e) => setFormData({ ...formData, section_id: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white"
                  >
                    <option value="">All Sections</option>
                    {modalSections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Subject</label>
                  <select
                    value={formData.subject_id}
                    onChange={(e) => setFormData({ ...formData, subject_id: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white"
                  >
                    <option value="">Optional Subject</option>
                    {subjects.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Period #</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    placeholder="e.g. 2"
                    value={formData.period_number}
                    onChange={(e) => setFormData({ ...formData, period_number: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Visibility</label>
                  <select
                    value={formData.visibility}
                    onChange={(e) => setFormData({ ...formData, visibility: e.target.value as VisibilityType })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white"
                  >
                    <option value="ALL">Parents &amp; Staff (ALL)</option>
                    <option value="STAFF_ONLY">Staff Only (STAFF_ONLY)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Teacher</label>
                <select
                  value={formData.teacher_id}
                  onChange={(e) => setFormData({ ...formData, teacher_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white"
                >
                  <option value="">Default (Current Logged-in User)</option>
                  {staffList.map((st) => (
                    <option key={st.user_id} value={st.user_id}>
                      {st.staff_name} {st.employee_code ? `(${st.employee_code})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Topic Taught *</label>
                <input
                  type="text"
                  required
                  maxLength={255}
                  placeholder="e.g. Chapter 4: Quadratic Equations"
                  value={formData.topic_taught}
                  onChange={(e) => setFormData({ ...formData, topic_taught: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Classwork</label>
                  <textarea
                    rows={3}
                    placeholder="Summary of classwork covered..."
                    value={formData.classwork}
                    onChange={(e) => setFormData({ ...formData, classwork: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Homework</label>
                  <textarea
                    rows={3}
                    placeholder="Assigned homework or revision..."
                    value={formData.homework}
                    onChange={(e) => setFormData({ ...formData, homework: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Remarks</label>
                <textarea
                  rows={2}
                  placeholder="Teacher observations or classroom remarks..."
                  value={formData.remarks}
                  onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800"
                />
              </div>

              {editingEntry && (
                <div>
                  <label className="block text-xs font-semibold text-violet-800 mb-1">
                    Edit Note (Reason for edit)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Added missing homework page numbers"
                    value={formData.edit_note}
                    onChange={(e) => setFormData({ ...formData, edit_note: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-violet-200 bg-violet-50/40 text-xs text-slate-800"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#0f1d3a] hover:bg-[#162a52] text-white text-xs font-bold shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {saving ? 'Saving...' : editingEntry ? 'Save Changes' : 'Create Log Entry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
