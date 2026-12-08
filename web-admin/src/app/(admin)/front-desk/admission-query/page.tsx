'use client';

import React from 'react';
import Link from 'next/link';
import { HelpCircle, Save, RotateCcw, Search, Phone, CheckCircle2, AlertCircle } from 'lucide-react';
import { apiRequest } from '@/lib/api';

type Status = 'NEW' | 'FOLLOW_UP' | 'VISITED' | 'ADMITTED' | 'CLOSED';

type Enquiry = {
  id: string;
  enquiry_no: string;
  enquiry_date: string;
  student_name: string;
  gender: string | null;
  date_of_birth: string | null;
  class_sought: string;
  father_name: string;
  mother_name: string | null;
  mobile: string;
  source: string | null;
  follow_up_date: string | null;
  status: Status;
  remarks: string | null;
};

type ClassRow = { class_name: string };

const SOURCES = ['Walk-in', 'Phone Call', 'Website', 'Reference', 'Newspaper', 'Social Media', 'Hoarding / Banner'];
const STATUS_LABEL: Record<Status, string> = {
  NEW: 'New', FOLLOW_UP: 'Follow-up', VISITED: 'Visited', ADMITTED: 'Admitted', CLOSED: 'Closed',
};
const STATUS_STYLE: Record<Status, string> = {
  NEW: 'bg-blue-50 text-blue-700 ring-blue-200',
  FOLLOW_UP: 'bg-amber-50 text-amber-700 ring-amber-200',
  VISITED: 'bg-violet-50 text-violet-700 ring-violet-200',
  ADMITTED: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  CLOSED: 'bg-slate-100 text-slate-600 ring-slate-200',
};

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const emptyForm = () => ({
  enquiry_date: today(),
  student_name: '',
  gender: '',
  date_of_birth: '',
  class_sought: '',
  previous_school: '',
  previous_class: '',
  father_name: '',
  mother_name: '',
  mobile: '',
  alternate_mobile: '',
  email: '',
  address: '',
  city: '',
  source: 'Walk-in',
  reference_name: '',
  transport_needed: false,
  follow_up_date: '',
  remarks: '',
});
type Form = ReturnType<typeof emptyForm>;

/** Checks the same rules as the server, so mistakes show next to the field before saving. */
function validate(f: Form): Partial<Record<keyof Form, string>> {
  const e: Partial<Record<keyof Form, string>> = {};
  if (f.student_name.trim().length < 2) e.student_name = 'Enter student name';
  if (!f.class_sought) e.class_sought = 'Select a class';
  if (f.father_name.trim().length < 2) e.father_name = 'Enter father name';
  if (!/^[6-9]\d{9}$/.test(f.mobile.trim())) e.mobile = 'Enter a valid 10-digit mobile number';
  if (f.alternate_mobile.trim() && !/^[6-9]\d{9}$/.test(f.alternate_mobile.trim())) e.alternate_mobile = 'Enter a valid 10-digit number';
  if (f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = 'Enter a valid email';
  if (f.date_of_birth && f.date_of_birth > today()) e.date_of_birth = 'Date of birth cannot be in the future';
  if (f.follow_up_date && f.follow_up_date < f.enquiry_date) e.follow_up_date = 'Follow-up date must be on or after the enquiry date';
  return e;
}

const inputCls = (err?: string) =>
  `w-full h-10 px-3 rounded-lg border bg-white text-sm text-slate-900 outline-none transition
   focus:ring-2 focus:ring-[#0060e0]/20 focus:border-[#0060e0] ${err ? 'border-red-400' : 'border-slate-200'}`;

function Field({ label, required, error, children }: { label: string; required?: boolean; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-slate-600 mb-1">
        {label} {required && <span className="text-red-500">*</span>}
      </span>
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

export default function AdmissionQueryPage() {
  const [form, setForm] = React.useState<Form>(emptyForm);
  const [errors, setErrors] = React.useState<Partial<Record<keyof Form, string>>>({});
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [items, setItems] = React.useState<Enquiry[]>([]);
  const [classes, setClasses] = React.useState<ClassRow[]>([]);
  const [classesLoading, setClassesLoading] = React.useState(true);
  const [classesError, setClassesError] = React.useState('');
  const [counts, setCounts] = React.useState<Partial<Record<Status, number>>>({});
  const [filter, setFilter] = React.useState<Status | ''>('');
  const [search, setSearch] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [listError, setListError] = React.useState('');

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm(f => ({ ...f, [key]: value }));
    setErrors(e => ({ ...e, [key]: undefined }));
  };

  React.useEffect(() => {
    let active = true;
    void apiRequest<ClassRow[]>('/admissions/classes')
      .then(data => { if (active) setClasses(data); })
      .catch(err => { if (active) setClassesError(err instanceof Error ? err.message : 'Could not load classes'); })
      .finally(() => { if (active) setClassesLoading(false); });
    return () => { active = false; };
  }, []);

  const load = React.useCallback(async (status: Status | '', q: string) => {
    setLoading(true);
    setListError('');
    try {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (q.trim()) params.set('search', q.trim());
      const data = await apiRequest<{ items: Enquiry[]; counts: Partial<Record<Status, number>> }>(
        `/enquiries${params.toString() ? `?${params}` : ''}`,
      );
      setItems(data.items);
      setCounts(data.counts);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Could not load enquiries');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const t = setTimeout(() => { void load(filter, search); }, search ? 350 : 0);
    return () => clearTimeout(t);
  }, [filter, search, load]);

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
      const saved = await apiRequest<Enquiry>('/enquiries', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          gender: form.gender || null,
          mobile: form.mobile.trim(),
          alternate_mobile: form.alternate_mobile.trim(),
        }),
      });
      setMessage({ type: 'ok', text: `Enquiry saved — No. ${saved.enquiry_no}` });
      setForm(emptyForm());
      setErrors({});
      void load(filter, search);
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Could not save the enquiry. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (item: Enquiry, status: Status) => {
    try {
      const updated = await apiRequest<Enquiry>(`/enquiries/${item.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, follow_up_date: item.follow_up_date }),
      });
      setItems(list => list.map(i => (i.id === item.id ? { ...i, ...updated } : i)));
      void load(filter, search);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not update the status');
    }
  };

  const total = Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#eaf4ff] text-[#0060e0] flex items-center justify-center">
          <HelpCircle className="w-5 h-5" />
        </span>
        <div>
          <h1 className="text-xl font-bold text-[#0f1d3a]">Admission Query</h1>
        </div>
      </div>

      <form onSubmit={submit} noValidate className="space-y-4">
        <Section title="Student details">
          <Field label="Student name" required error={errors.student_name}>
            <input className={inputCls(errors.student_name)} value={form.student_name} onChange={e => set('student_name', e.target.value)} maxLength={120} />
          </Field>
          <Field label="Admission for class" required error={errors.class_sought}>
            <select className={inputCls(errors.class_sought)} value={form.class_sought} onChange={e => set('class_sought', e.target.value)}>
              <option value="">{classesLoading ? 'Loading classes…' : 'Select class'}</option>
              {classes.map(c => <option key={c.class_name} value={c.class_name}>{c.class_name}</option>)}
            </select>
            {classesError && <span className="block mt-1 text-xs text-red-600">{classesError}</span>}
          </Field>
          <Field label="Gender">
            <select className={inputCls()} value={form.gender} onChange={e => set('gender', e.target.value)}>
              <option value="">Select</option>
              <option>Male</option><option>Female</option><option>Other</option>
            </select>
          </Field>
          <Field label="Date of birth" error={errors.date_of_birth}>
            <input type="date" max={today()} className={inputCls(errors.date_of_birth)} value={form.date_of_birth} onChange={e => set('date_of_birth', e.target.value)} />
          </Field>
          <Field label="Previous school">
            <input className={inputCls()} value={form.previous_school} onChange={e => set('previous_school', e.target.value)} maxLength={150} />
          </Field>
          <Field label="Previous class">
            <input className={inputCls()} value={form.previous_class} onChange={e => set('previous_class', e.target.value)} maxLength={50} />
          </Field>
        </Section>

        <Section title="Parent details">
          <Field label="Father name" required error={errors.father_name}>
            <input className={inputCls(errors.father_name)} value={form.father_name} onChange={e => set('father_name', e.target.value)} maxLength={120} />
          </Field>
          <Field label="Mother name">
            <input className={inputCls()} value={form.mother_name} onChange={e => set('mother_name', e.target.value)} maxLength={120} />
          </Field>
          <Field label="Mobile no." required error={errors.mobile}>
            <input inputMode="numeric" maxLength={10} className={inputCls(errors.mobile)} value={form.mobile} onChange={e => set('mobile', e.target.value.replace(/\D/g, ''))} placeholder="10 digit" />
          </Field>
          <Field label="Alternate mobile" error={errors.alternate_mobile}>
            <input inputMode="numeric" maxLength={10} className={inputCls(errors.alternate_mobile)} value={form.alternate_mobile} onChange={e => set('alternate_mobile', e.target.value.replace(/\D/g, ''))} />
          </Field>
          <Field label="Email" error={errors.email}>
            <input type="email" className={inputCls(errors.email)} value={form.email} onChange={e => set('email', e.target.value)} maxLength={150} />
          </Field>
          <Field label="City">
            <input className={inputCls()} value={form.city} onChange={e => set('city', e.target.value)} maxLength={80} />
          </Field>
          <div className="sm:col-span-2 lg:col-span-3">
            <Field label="Address">
              <input className={inputCls()} value={form.address} onChange={e => set('address', e.target.value)} maxLength={500} />
            </Field>
          </div>
        </Section>

        <Section title="Enquiry details">
          <Field label="Enquiry date" required>
            <input type="date" max={today()} className={inputCls()} value={form.enquiry_date} onChange={e => set('enquiry_date', e.target.value || today())} />
          </Field>
          <Field label="How did they hear about us?">
            <select className={inputCls()} value={form.source} onChange={e => set('source', e.target.value)}>
              {SOURCES.map(s => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Reference name">
            <input className={inputCls()} value={form.reference_name} onChange={e => set('reference_name', e.target.value)} maxLength={120} placeholder={form.source === 'Reference' ? 'Referred by' : ''} />
          </Field>
          <Field label="Next follow-up date" error={errors.follow_up_date}>
            <input type="date" min={form.enquiry_date} className={inputCls(errors.follow_up_date)} value={form.follow_up_date} onChange={e => set('follow_up_date', e.target.value)} />
          </Field>
          <label className="flex items-center gap-2 mt-6 text-sm text-slate-700 cursor-pointer">
            <input type="checkbox" className="w-4 h-4 accent-[#0060e0]" checked={form.transport_needed} onChange={e => set('transport_needed', e.target.checked)} />
            School transport required
          </label>
          <div className="sm:col-span-2 lg:col-span-3">
            <Field label="Remarks">
              <textarea rows={2} className={`${inputCls()} h-auto py-2`} value={form.remarks} onChange={e => set('remarks', e.target.value)} maxLength={1000} />
            </Field>
          </div>
        </Section>

        {message && (
          <div className={`flex items-center gap-2 rounded-lg px-4 py-3 text-sm ${message.type === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
            {message.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {message.text}
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={saving}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-[#0060e0] hover:bg-[#004fba] disabled:opacity-60 text-white text-sm font-semibold transition cursor-pointer">
            <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save Enquiry'}
          </button>
          <button type="button" onClick={() => { setForm(emptyForm()); setErrors({}); setMessage(null); }}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition cursor-pointer">
            <RotateCcw className="w-4 h-4" /> Reset
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-3 p-4 border-b border-slate-100">
          <h2 className="text-sm font-bold text-[#0f1d3a] mr-auto">Enquiry list</h2>
          <div className="flex flex-wrap gap-1.5">
            {(['', 'NEW', 'FOLLOW_UP', 'VISITED', 'ADMITTED', 'CLOSED'] as const).map(s => (
              <button key={s || 'ALL'} type="button" onClick={() => setFilter(s)}
                className={`h-8 px-3 rounded-full text-xs font-semibold transition cursor-pointer ${filter === s ? 'bg-[#0f1d3a] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                {s ? STATUS_LABEL[s] : 'All'} ({s ? counts[s] ?? 0 : total})
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, mobile or enquiry no."
              className="h-9 w-64 pl-9 pr-3 rounded-lg border border-slate-200 text-sm outline-none focus:border-[#0060e0]" />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Enquiry No.</th>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Student</th>
                <th className="px-4 py-2.5">Class</th>
                <th className="px-4 py-2.5">Father / Mobile</th>
                <th className="px-4 py-2.5">Source</th>
                <th className="px-4 py-2.5">Follow-up</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={9} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
              ) : listError ? (
                <tr><td colSpan={9} className="px-4 py-8 text-center text-red-600">{listError}</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={9} className="px-4 py-8 text-center text-slate-400">No enquiries yet.</td></tr>
              ) : items.map(item => (
                <tr key={item.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3 font-semibold text-[#0060e0] whitespace-nowrap">{item.enquiry_no}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-slate-600">{item.enquiry_date}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{item.student_name}</div>
                    {item.gender && <div className="text-xs text-slate-400">{item.gender}</div>}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">{item.class_sought}</td>
                  <td className="px-4 py-3">
                    <div className="text-slate-900">{item.father_name}</div>
                    <a href={`tel:${item.mobile}`} className="inline-flex items-center gap-1 text-xs text-[#0060e0] hover:underline">
                      <Phone className="w-3 h-3" />{item.mobile}
                    </a>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{item.source ?? '—'}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-slate-600">{item.follow_up_date ?? '—'}</td>
                  <td className="px-4 py-3">
                    <select value={item.status} onChange={e => void changeStatus(item, e.target.value as Status)}
                      aria-label={`Status of ${item.enquiry_no}`}
                      className={`h-7 pl-2 pr-6 rounded-full text-xs font-semibold ring-1 border-0 cursor-pointer ${STATUS_STYLE[item.status]}`}>
                      {(Object.keys(STATUS_LABEL) as Status[]).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {item.status !== 'ADMITTED' && item.status !== 'CLOSED' && (
                      <Link href={`/students/admission?enquiryId=${encodeURIComponent(item.id)}`}
                        className="text-xs font-semibold text-[#0060e0] hover:underline">
                        Admit
                      </Link>
                    )}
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
