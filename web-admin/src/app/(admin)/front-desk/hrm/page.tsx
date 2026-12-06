'use client';

import React from 'react';
import {
  UserCog, Save, RotateCcw, Search, Phone, CheckCircle2, AlertCircle, Paperclip, Plus, Trash2, FileText, Download, Printer,
} from 'lucide-react';
import { API_BASE_URL, apiRequest } from '@/lib/api';

type Status = 'APPLIED' | 'SHORTLISTED' | 'INTERVIEW' | 'SELECTED' | 'REJECTED' | 'ON_HOLD' | 'JOINED';
type Doc = { id: number; doc_type: string; file_name: string; mime_type: string; size_bytes: number };
type Applicant = {
  id: string;
  applicant_no: string;
  applied_on: string;
  full_name: string;
  gender: string | null;
  mobile: string;
  email: string | null;
  city: string | null;
  post_applied: string;
  subject: string | null;
  qualification: string | null;
  experience_years: number | null;
  last_organisation: string | null;
  current_salary: number | null;
  expected_salary: number | null;
  notice_period: string | null;
  source: string | null;
  status: Status;
  interview_date: string | null;
  remarks: string | null;
  documents: Doc[];
};

const POSTS = [
  'PRT Teacher', 'TGT Teacher', 'PGT Teacher', 'Pre-Primary Teacher', 'Sports Teacher', 'Music / Dance Teacher',
  'Computer Teacher', 'Librarian', 'Lab Assistant', 'Accountant', 'Clerk / Office Staff', 'Receptionist',
  'Driver', 'Conductor', 'Peon / Helper', 'Security Guard', 'Other',
];
const SOURCES = ['Walk-in', 'Reference', 'Newspaper', 'Job Portal', 'Social Media', 'Website', 'Other'];
const DOC_TYPES = ['Resume', 'Salary Slip', 'Experience Letter', 'Qualification Certificate', 'ID Proof', 'Photo', 'Other'];
const STATUS_LABEL: Record<Status, string> = {
  APPLIED: 'Applied', SHORTLISTED: 'Shortlisted', INTERVIEW: 'Interview', SELECTED: 'Selected',
  REJECTED: 'Rejected', ON_HOLD: 'On Hold', JOINED: 'Joined',
};
const STATUS_STYLE: Record<Status, string> = {
  APPLIED: 'bg-blue-50 text-blue-700 ring-blue-200',
  SHORTLISTED: 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  INTERVIEW: 'bg-amber-50 text-amber-700 ring-amber-200',
  SELECTED: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  REJECTED: 'bg-red-50 text-red-700 ring-red-200',
  ON_HOLD: 'bg-slate-100 text-slate-600 ring-slate-200',
  JOINED: 'bg-violet-50 text-violet-700 ring-violet-200',
};
const ACCEPT = '.pdf,.doc,.docx,.jpg,.jpeg,.png,.webp';
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_DOCS = 8;

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const monthStart = () => { const d = new Date(); return ymd(new Date(d.getFullYear(), d.getMonth(), 1)); };
const money = (n: number | null) => (n === null || n === undefined ? '—' : `₹${Number(n).toLocaleString('en-IN')}`);
const fileSize = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

const emptyForm = () => ({
  applied_on: today(),
  full_name: '', gender: '', date_of_birth: '', mobile: '', alternate_mobile: '', email: '', address: '', city: '',
  post_applied: '', post_other: '', subject: '', qualification: '', experience_years: '', last_organisation: '',
  current_salary: '', expected_salary: '', notice_period: '', source: 'Walk-in', interview_date: '', remarks: '',
});
type Form = ReturnType<typeof emptyForm>;
type DocRow = { key: number; type: string; file: File | null };

function validate(f: Form): Partial<Record<keyof Form, string>> {
  const e: Partial<Record<keyof Form, string>> = {};
  if (f.full_name.trim().length < 2) e.full_name = 'Enter applicant name';
  if (!/^[6-9]\d{9}$/.test(f.mobile.trim())) e.mobile = 'Enter a valid 10-digit mobile number';
  if (f.alternate_mobile.trim() && !/^[6-9]\d{9}$/.test(f.alternate_mobile.trim())) e.alternate_mobile = 'Enter a valid 10-digit number';
  if (f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = 'Enter a valid email';
  if (!f.post_applied) e.post_applied = 'Select the post';
  if (f.post_applied === 'Other' && f.post_other.trim().length < 2) e.post_other = 'Write the post name';
  if (f.date_of_birth && f.date_of_birth > today()) e.date_of_birth = 'Date of birth cannot be in the future';
  const num = (v: string, max: number) => v.trim() === '' || (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= max);
  if (!num(f.experience_years, 60)) e.experience_years = 'Enter years (0–60)';
  if (!num(f.current_salary, 10_000_000)) e.current_salary = 'Enter a valid amount';
  if (!num(f.expected_salary, 10_000_000)) e.expected_salary = 'Enter a valid amount';
  return e;
}

const inputCls = (err?: string) =>
  `w-full h-10 px-3 rounded-lg border bg-white text-sm text-slate-900 outline-none transition
   focus:ring-2 focus:ring-[#0060e0]/20 focus:border-[#0060e0] ${err ? 'border-red-400' : 'border-slate-200'}`;

function Field({ label, required, error, children }: { label: string; required?: boolean; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-slate-600 mb-1">{label} {required && <span className="text-red-500">*</span>}</span>
      {children}
      {error && <span className="block mt-1 text-xs text-red-600">{error}</span>}
    </label>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <h3 className="text-sm font-bold text-[#0f1d3a] mb-4 pb-2 border-b border-slate-100">{title}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">{children}</div>
    </div>
  );
}

const authHeader = (): Record<string, string> => {
  try {
    const t = localStorage.getItem('school_erp_token');
    return t ? { Authorization: `Bearer ${t}` } : {};
  } catch {
    return {};
  }
};

export default function HrmPage() {
  const [form, setForm] = React.useState<Form>(emptyForm);
  const [docs, setDocs] = React.useState<DocRow[]>([{ key: 1, type: 'Resume', file: null }]);
  const [errors, setErrors] = React.useState<Partial<Record<keyof Form, string>>>({});
  const [docError, setDocError] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [items, setItems] = React.useState<Applicant[]>([]);
  const [posts, setPosts] = React.useState<string[]>([]);
  const [from, setFrom] = React.useState(monthStart);
  const [to, setTo] = React.useState(today);
  const [status, setStatus] = React.useState<Status | ''>('');
  const [post, setPost] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [listError, setListError] = React.useState('');

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm(f => ({ ...f, [key]: value }));
    setErrors(e => ({ ...e, [key]: undefined }));
  };

  const load = React.useCallback(async () => {
    setLoading(true);
    setListError('');
    try {
      const params = new URLSearchParams();
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      if (status) params.set('status', status);
      if (post) params.set('post', post);
      if (search.trim()) params.set('search', search.trim());
      const data = await apiRequest<{ items: Applicant[]; posts: string[] }>(`/hrm/applicants?${params}`);
      setItems(data.items);
      setPosts(data.posts);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Could not load applicants');
    } finally {
      setLoading(false);
    }
  }, [from, to, status, post, search]);

  React.useEffect(() => {
    const t = setTimeout(() => { void load(); }, search ? 350 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  const pickFile = (key: number, file: File | null) => {
    setDocError('');
    if (file && file.size > MAX_BYTES) {
      setDocError(`${file.name} is larger than 5 MB. Please choose a smaller file.`);
      return;
    }
    setDocs(list => list.map(d => (d.key === key ? { ...d, file } : d)));
  };

  const resetForm = () => {
    setForm(emptyForm());
    setDocs([{ key: Date.now(), type: 'Resume', file: null }]);
    setErrors({});
    setDocError('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length) {
      setMessage({ type: 'err', text: 'Please correct the highlighted fields.' });
      return;
    }
    setSaving(true);
    try {
      const { post_other, ...rest } = form;
      const payload = {
        ...rest,
        post_applied: form.post_applied === 'Other' ? post_other.trim() : form.post_applied,
        mobile: form.mobile.trim(),
        alternate_mobile: form.alternate_mobile.trim(),
      };
      const fd = new FormData();
      fd.append('data', JSON.stringify(payload));
      docs.filter(d => d.file).forEach(d => {
        fd.append('documents', d.file as File);
        fd.append('doc_types', d.type);
      });
      const res = await fetch(`${API_BASE_URL}/hrm/applicants`, { method: 'POST', headers: authHeader(), body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Request failed with status ${res.status}`);
      const saved = json.data as Applicant;
      setMessage({
        type: 'ok',
        text: `Applicant saved — No. ${saved.applicant_no}${saved.documents.length ? ` with ${saved.documents.length} document(s)` : ' (no documents)'}`,
      });
      resetForm();
      void load();
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Could not save the applicant. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (a: Applicant, s: Status) => {
    try {
      const updated = await apiRequest<Applicant>(`/hrm/applicants/${a.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: s }) });
      setItems(list => list.map(i => (i.id === a.id ? updated : i)));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not update the status');
    }
  };

  const openDoc = async (a: Applicant, d: Doc) => {
    try {
      const res = await fetch(`${API_BASE_URL}/hrm/applicants/${a.id}/documents/${d.id}`, { headers: authHeader() });
      if (!res.ok) throw new Error('Could not open the document');
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener';
      if (!d.mime_type.startsWith('image/') && d.mime_type !== 'application/pdf') link.download = d.file_name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not open the document');
    }
  };

  const exportCsv = () => {
    const head = ['Applicant No.', 'Applied On', 'Name', 'Gender', 'Mobile', 'Email', 'City', 'Post', 'Subject', 'Qualification',
      'Experience (yrs)', 'Last Organisation', 'Current Salary', 'Expected Salary', 'Notice Period', 'Source', 'Status',
      'Interview Date', 'Documents', 'Remarks'];
    const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = items.map(a => [
      a.applicant_no, a.applied_on, a.full_name, a.gender, a.mobile, a.email, a.city, a.post_applied, a.subject, a.qualification,
      a.experience_years, a.last_organisation, a.current_salary, a.expected_salary, a.notice_period, a.source,
      STATUS_LABEL[a.status], a.interview_date, a.documents.map(d => d.doc_type).join('; '), a.remarks,
    ].map(cell).join(','));
    const blob = new Blob(['﻿' + [head.map(cell).join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `job-applicants-${from || 'all'}-to-${to || 'all'}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  };

  const countBy = (s: Status) => items.filter(a => a.status === s).length;
  const byPost = Object.entries(items.reduce<Record<string, number>>((m, a) => { m[a.post_applied] = (m[a.post_applied] ?? 0) + 1; return m; }, {}))
    .sort((x, y) => y[1] - x[1]);

  return (
    <div className="space-y-6">
      <div className="no-print flex items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#eaf4ff] text-[#0060e0] flex items-center justify-center"><UserCog className="w-5 h-5" /></span>
        <h1 className="text-xl font-bold text-[#0f1d3a]">HRM — Job Applicants</h1>
      </div>

      <form onSubmit={submit} noValidate className="no-print space-y-4">
        <Section title="Personal details">
          <Field label="Applicant name" required error={errors.full_name}>
            <input className={inputCls(errors.full_name)} value={form.full_name} onChange={e => set('full_name', e.target.value)} maxLength={120} />
          </Field>
          <Field label="Mobile no." required error={errors.mobile}>
            <input inputMode="numeric" maxLength={10} placeholder="10 digit" className={inputCls(errors.mobile)} value={form.mobile} onChange={e => set('mobile', e.target.value.replace(/\D/g, ''))} />
          </Field>
          <Field label="Alternate mobile" error={errors.alternate_mobile}>
            <input inputMode="numeric" maxLength={10} className={inputCls(errors.alternate_mobile)} value={form.alternate_mobile} onChange={e => set('alternate_mobile', e.target.value.replace(/\D/g, ''))} />
          </Field>
          <Field label="Email" error={errors.email}>
            <input type="email" className={inputCls(errors.email)} value={form.email} onChange={e => set('email', e.target.value)} maxLength={150} />
          </Field>
          <Field label="Gender">
            <select className={inputCls()} value={form.gender} onChange={e => set('gender', e.target.value)}>
              <option value="">Select</option><option>Male</option><option>Female</option><option>Other</option>
            </select>
          </Field>
          <Field label="Date of birth" error={errors.date_of_birth}>
            <input type="date" max={today()} className={inputCls(errors.date_of_birth)} value={form.date_of_birth} onChange={e => set('date_of_birth', e.target.value)} />
          </Field>
          <Field label="City">
            <input className={inputCls()} value={form.city} onChange={e => set('city', e.target.value)} maxLength={80} />
          </Field>
          <div className="sm:col-span-1 lg:col-span-2">
            <Field label="Address">
              <input className={inputCls()} value={form.address} onChange={e => set('address', e.target.value)} maxLength={300} />
            </Field>
          </div>
        </Section>

        <Section title="Job details">
          <Field label="Post applied for" required error={errors.post_applied}>
            <select className={inputCls(errors.post_applied)} value={form.post_applied} onChange={e => set('post_applied', e.target.value)}>
              <option value="">Select post</option>
              {POSTS.map(p => <option key={p}>{p}</option>)}
            </select>
          </Field>
          {form.post_applied === 'Other' && (
            <Field label="Post name" required error={errors.post_other}>
              <input className={inputCls(errors.post_other)} value={form.post_other} onChange={e => set('post_other', e.target.value)} maxLength={80} />
            </Field>
          )}
          <Field label="Subject">
            <input className={inputCls()} value={form.subject} onChange={e => set('subject', e.target.value)} maxLength={80} placeholder="For teaching posts" />
          </Field>
          <Field label="Highest qualification">
            <input className={inputCls()} value={form.qualification} onChange={e => set('qualification', e.target.value)} maxLength={150} placeholder="e.g. M.Sc, B.Ed" />
          </Field>
          <Field label="Experience (years)" error={errors.experience_years}>
            <input type="number" min={0} max={60} step={0.5} className={inputCls(errors.experience_years)} value={form.experience_years} onChange={e => set('experience_years', e.target.value)} />
          </Field>
          <Field label="Last school / organisation">
            <input className={inputCls()} value={form.last_organisation} onChange={e => set('last_organisation', e.target.value)} maxLength={150} />
          </Field>
          <Field label="Current salary (monthly)" error={errors.current_salary}>
            <input type="number" min={0} className={inputCls(errors.current_salary)} value={form.current_salary} onChange={e => set('current_salary', e.target.value)} />
          </Field>
          <Field label="Expected salary (monthly)" error={errors.expected_salary}>
            <input type="number" min={0} className={inputCls(errors.expected_salary)} value={form.expected_salary} onChange={e => set('expected_salary', e.target.value)} />
          </Field>
          <Field label="Notice period">
            <select className={inputCls()} value={form.notice_period} onChange={e => set('notice_period', e.target.value)}>
              <option value="">Select</option>
              <option>Immediate</option><option>15 days</option><option>1 month</option><option>2 months</option><option>3 months</option>
            </select>
          </Field>
          <Field label="Source">
            <select className={inputCls()} value={form.source} onChange={e => set('source', e.target.value)}>
              {SOURCES.map(s => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Applied on">
            <input type="date" max={today()} className={inputCls()} value={form.applied_on} onChange={e => set('applied_on', e.target.value || today())} />
          </Field>
          <Field label="Interview date">
            <input type="date" className={inputCls()} value={form.interview_date} onChange={e => set('interview_date', e.target.value)} />
          </Field>
          <div className="sm:col-span-2 lg:col-span-3">
            <Field label="Remarks">
              <textarea rows={2} className={`${inputCls()} h-auto py-2`} value={form.remarks} onChange={e => set('remarks', e.target.value)} maxLength={1000} />
            </Field>
          </div>
        </Section>

        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between mb-4 pb-2 border-b border-slate-100">
            <h3 className="text-sm font-bold text-[#0f1d3a]">Documents <span className="ml-1 text-xs font-semibold text-slate-400">Optional · PDF, Word or image · up to 5 MB each</span></h3>
            <button type="button" disabled={docs.length >= MAX_DOCS}
              onClick={() => setDocs(list => [...list, { key: Date.now(), type: list.some(d => d.type === 'Salary Slip') ? 'Other' : 'Salary Slip', file: null }])}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> Add document
            </button>
          </div>
          <div className="space-y-3">
            {docs.map(d => (
              <div key={d.key} className="flex flex-wrap items-center gap-3">
                <select aria-label="Document type" className={inputCls().replace('w-full', 'w-full sm:w-56')} value={d.type}
                  onChange={e => setDocs(list => list.map(x => (x.key === d.key ? { ...x, type: e.target.value } : x)))}>
                  {DOC_TYPES.map(t => <option key={t}>{t}</option>)}
                </select>
                <label className="flex-1 min-w-[220px] flex items-center gap-2 h-10 px-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 text-sm cursor-pointer hover:border-[#0060e0]">
                  <Paperclip className="w-4 h-4 text-slate-400 shrink-0" />
                  <span className={`truncate ${d.file ? 'text-slate-900' : 'text-slate-400'}`}>
                    {d.file ? `${d.file.name} (${fileSize(d.file.size)})` : 'Choose file'}
                  </span>
                  <input type="file" accept={ACCEPT} className="hidden" aria-label={`${d.type} file`}
                    onChange={e => { pickFile(d.key, e.target.files?.[0] ?? null); e.target.value = ''; }} />
                </label>
                <button type="button" aria-label="Remove document"
                  onClick={() => setDocs(list => (list.length > 1 ? list.filter(x => x.key !== d.key) : [{ ...d, file: null }]))}
                  className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
          {docError && <p className="mt-3 text-xs text-red-600">{docError}</p>}
        </div>

        {message && (
          <div className={`flex items-center gap-2 rounded-lg px-4 py-3 text-sm ${message.type === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
            {message.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {message.text}
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={saving}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-[#0060e0] hover:bg-[#004fba] disabled:opacity-60 text-white text-sm font-semibold transition cursor-pointer">
            <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save Applicant'}
          </button>
          <button type="button" onClick={() => { resetForm(); setMessage(null); }}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition cursor-pointer">
            <RotateCcw className="w-4 h-4" /> Reset
          </button>
        </div>
      </form>

      {/* ── Report ─────────────────────────────────────────── */}
      <div className="rounded-xl border border-slate-200 bg-white hrm-report">
        <div className="flex flex-wrap items-end gap-3 p-4 border-b border-slate-100">
          <h2 className="text-sm font-bold text-[#0f1d3a] mr-auto self-center">Job applicants report</h2>
          <label className="no-print text-xs font-semibold text-slate-500">From
            <input type="date" value={from} onChange={e => setFrom(e.target.value)} className="block h-9 px-2 rounded-lg border border-slate-200 text-sm text-slate-900 outline-none focus:border-[#0060e0]" />
          </label>
          <label className="no-print text-xs font-semibold text-slate-500">To
            <input type="date" value={to} onChange={e => setTo(e.target.value)} className="block h-9 px-2 rounded-lg border border-slate-200 text-sm text-slate-900 outline-none focus:border-[#0060e0]" />
          </label>
          <label className="no-print text-xs font-semibold text-slate-500">Post
            <select value={post} onChange={e => setPost(e.target.value)} className="block h-9 px-2 rounded-lg border border-slate-200 text-sm text-slate-900 outline-none focus:border-[#0060e0]">
              <option value="">All posts</option>
              {posts.map(p => <option key={p}>{p}</option>)}
            </select>
          </label>
          <label className="no-print text-xs font-semibold text-slate-500">Status
            <select value={status} onChange={e => setStatus(e.target.value as Status | '')} className="block h-9 px-2 rounded-lg border border-slate-200 text-sm text-slate-900 outline-none focus:border-[#0060e0]">
              <option value="">All</option>
              {(Object.keys(STATUS_LABEL) as Status[]).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </label>
          <div className="no-print relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or mobile"
              className="h-9 w-56 pl-9 pr-3 rounded-lg border border-slate-200 text-sm outline-none focus:border-[#0060e0]" />
          </div>
          <button type="button" onClick={exportCsv} disabled={!items.length}
            className="no-print inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer">
            <Download className="w-4 h-4" /> Excel
          </button>
          <button type="button" onClick={() => window.print()} disabled={!items.length}
            className="no-print inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer">
            <Printer className="w-4 h-4" /> Print
          </button>
        </div>

        <div className="p-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="text-xs text-slate-500">Total</div>
            <div className="text-xl font-bold text-[#0f1d3a]">{items.length}</div>
          </div>
          {(Object.keys(STATUS_LABEL) as Status[]).map(s => (
            <button key={s} type="button" onClick={() => setStatus(status === s ? '' : s)}
              className={`text-left rounded-lg border p-3 cursor-pointer transition ${status === s ? 'border-[#0060e0] bg-[#eaf4ff]' : 'border-slate-200 hover:bg-slate-50'}`}>
              <div className="text-xs text-slate-500">{STATUS_LABEL[s]}</div>
              <div className="text-xl font-bold text-[#0f1d3a]">{countBy(s)}</div>
            </button>
          ))}
        </div>

        {byPost.length > 0 && (
          <div className="px-4 pb-4 flex flex-wrap gap-2">
            {byPost.map(([p, n]) => (
              <span key={p} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-xs text-slate-700">
                {p} <span className="font-bold text-[#0f1d3a]">{n}</span>
              </span>
            ))}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-3 py-2.5">Applicant No.</th>
                <th className="px-3 py-2.5">Applied On</th>
                <th className="px-3 py-2.5">Name / Mobile</th>
                <th className="px-3 py-2.5">Post</th>
                <th className="px-3 py-2.5">Qualification / Exp.</th>
                <th className="px-3 py-2.5">Salary (Cur. / Exp.)</th>
                <th className="px-3 py-2.5">Documents</th>
                <th className="px-3 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
              ) : listError ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-red-600">{listError}</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">No applicants for the selected filters.</td></tr>
              ) : items.map(a => (
                <tr key={a.id} className="hover:bg-slate-50/60 align-top">
                  <td className="px-3 py-2.5 font-semibold text-[#0060e0] whitespace-nowrap">{a.applicant_no}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">{a.applied_on}</td>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-slate-900">{a.full_name}</div>
                    <a href={`tel:${a.mobile}`} className="inline-flex items-center gap-1 text-xs text-[#0060e0] hover:underline"><Phone className="w-3 h-3" />{a.mobile}</a>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="text-slate-900">{a.post_applied}</div>
                    {a.subject && <div className="text-xs text-slate-500">{a.subject}</div>}
                  </td>
                  <td className="px-3 py-2.5 text-slate-700">
                    <div>{a.qualification ?? '—'}</div>
                    <div className="text-xs text-slate-500">{a.experience_years !== null ? `${a.experience_years} yrs` : ''}{a.last_organisation ? ` · ${a.last_organisation}` : ''}</div>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-slate-700">{money(a.current_salary)} / {money(a.expected_salary)}</td>
                  <td className="px-3 py-2.5">
                    {a.documents.length === 0 ? <span className="text-xs text-slate-400">None</span> : (
                      <div className="flex flex-col gap-1">
                        {a.documents.map(d => (
                          <button key={d.id} type="button" onClick={() => void openDoc(a, d)} title={d.file_name}
                            className="inline-flex items-center gap-1 text-xs text-[#0060e0] hover:underline cursor-pointer text-left">
                            <FileText className="w-3 h-3 shrink-0" />{d.doc_type}
                          </button>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <select value={a.status} onChange={e => void changeStatus(a, e.target.value as Status)} aria-label={`Status of ${a.applicant_no}`}
                      className={`h-7 pl-2 pr-6 rounded-full text-xs font-semibold ring-1 border-0 cursor-pointer ${STATUS_STYLE[a.status]}`}>
                      {(Object.keys(STATUS_LABEL) as Status[]).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                    </select>
                    {a.interview_date && <div className="mt-1 text-[11px] text-slate-500">Interview: {a.interview_date}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
