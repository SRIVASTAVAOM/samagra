'use client';

import React from 'react';
import { createPortal } from 'react-dom';
import {
  UserPlus, Save, RotateCcw, Search, Printer, CheckCircle2, AlertCircle, X, Paperclip, Plus, Trash2, FileText,
  FileSpreadsheet, Download, Upload, HelpCircle, Loader2,
} from 'lucide-react';
import { API_BASE_URL, apiRequest } from '@/lib/api';
import { useTenant } from '@/context/TenantContext';
import { SessionSelect, resolveSession, useSessions } from '@/components/common/SessionSelect';

type FieldKind = 'text' | 'date' | 'enum' | 'mobile' | 'email' | 'digits' | 'number';
type Field = {
  key: string; label: string; group: string; kind: FieldKind; max?: number; digits?: number;
  options?: string[]; required?: boolean; excelRequired?: boolean; hint?: string;
};
type ClassRow = { class_name: string; sections: string[] };
type Doc = { id: number; doc_type: string; file_name: string; mime_type: string; size_bytes: number };
type Admitted = { id: string; admission_number: string; created_at: string; fields: Record<string, string>; documents: Doc[] };
type Recent = {
  id: string; admission_number: string; full_name: string; class_name: string | null; section_name: string | null;
  father_name: string | null; mobile: string | null; admission_date: string | null; document_count: number;
};
type Enquiry = {
  id: string; enquiry_no: string; student_name: string; gender: string | null; date_of_birth: string | null;
  class_sought: string; previous_school: string | null; previous_class: string | null; father_name: string;
  mother_name: string | null; mobile: string; alternate_mobile: string | null; email: string | null;
  address: string | null; city: string | null; transport_needed: boolean; status: string;
};
type ImportResult = {
  total: number;
  created: Array<{ row: number; admission_number: string; name: string; class_name: string }>;
  skipped: Array<{ row: number; name: string; reason: string }>;
  warnings: Array<{ row: number; name: string; message: string }>;
};

const GROUP_TITLES: Record<string, string> = {
  Admission: 'Admission details', Student: 'Student details', Father: "Father's details",
  Mother: "Mother's details", Guardian: 'Guardian details (if different from parents)', Address: 'Address',
};
const DOC_TYPES = [
  'Student Photo', 'Birth Certificate', 'Transfer Certificate (TC)', 'Aadhaar Card', 'Previous Report Card',
  'Caste Certificate', 'Parent ID Proof', 'Other',
];
const ACCEPT = '.pdf,.doc,.docx,.jpg,.jpeg,.png,.webp';
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_DOCS = 10;

const normalizeClassName = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^(?:class|grade|standard|std)+/, '');
const pad = (n: number) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const showDate = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('-') : iso ?? '');
const fileSize = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

const authHeader = (): Record<string, string> => {
  try {
    const t = localStorage.getItem('school_erp_token');
    return t ? { Authorization: `Bearer ${t}` } : {};
  } catch {
    return {};
  }
};

async function postForm<T>(path: string, body: FormData): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, { method: 'POST', headers: authHeader(), body });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || `Request failed with status ${res.status}`), { fields: json.fields });
  return json.data as T;
}

async function fetchBlob(path: string): Promise<Blob> {
  const res = await fetch(`${API_BASE_URL}${path}`, { headers: authHeader() });
  if (!res.ok) throw new Error('Could not open the file');
  return res.blob();
}

/** Same rules as the server, so mistakes show next to the field before saving. */
function checkField(f: Field, v: string): string | undefined {
  const s = v.trim();
  if (!s) return f.required ? `${f.label} is required` : undefined;
  switch (f.kind) {
    case 'mobile': return /^[6-9]\d{9}$/.test(s) ? undefined : 'Enter a valid 10-digit mobile number';
    case 'digits': return new RegExp(`^\\d{${f.digits}}$`).test(s) ? undefined : `Must be exactly ${f.digits} digits`;
    case 'email': return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? undefined : 'Enter a valid email';
    case 'number': return Number.isFinite(Number(s)) && Number(s) >= 0 ? undefined : 'Enter a valid number';
    case 'date': return f.key === 'date_of_birth' && s > today() ? 'Date of Birth cannot be in the future' : undefined;
    default: return s.length > (f.max ?? 200) ? `Too long (max ${f.max})` : undefined;
  }
}

const inputCls = (err?: string) =>
  `w-full h-10 px-3 rounded-lg border bg-white text-sm text-slate-900 outline-none transition
   focus:ring-2 focus:ring-[#0060e0]/20 focus:border-[#0060e0] disabled:bg-slate-50 ${err ? 'border-red-400' : 'border-slate-200'}`;

// ── Printed admission form ────────────────────────────────────────────────

function AdmissionPrint({ data, fields, school, photoUrl }: {
  data: Admitted; fields: Field[]; school: { name: string; logoUrl: string; address: string; phone: string }; photoUrl: string | null;
}) {
  const v = data.fields;
  const groups = ['Admission', 'Student', 'Father', 'Mother', 'Guardian', 'Address'];
  return (
    <div className="text-slate-900 bg-white text-[12px] leading-snug">
      <div className="flex items-center gap-3 border-b-2 border-slate-800 pb-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {school.logoUrl && <img src={school.logoUrl} alt="" className="w-14 h-14 object-contain" />}
        <div className="flex-1 text-center">
          <div className="text-xl font-bold uppercase">{school.name || 'School Name'}</div>
          {(school.address || school.phone) && <div className="text-[11px]">{[school.address, school.phone].filter(Boolean).join(' · ')}</div>}
          <div className="mt-1 text-base font-bold tracking-wide">STUDENT ADMISSION FORM</div>
        </div>
        <div className="w-24 h-28 border border-slate-800 flex items-center justify-center overflow-hidden shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photoUrl ? <img src={photoUrl} alt="Student" className="w-full h-full object-cover" /> : <span className="text-[10px] text-slate-500 text-center px-1">Affix photo</span>}
        </div>
      </div>

      {groups.map(g => {
        const list = fields.filter(f => f.group === g);
        if (g === 'Guardian' && !list.some(f => v[f.key])) return null;
        return (
          <div key={g} className="mt-3" style={{ breakInside: 'avoid' }}>
            <div className="font-bold uppercase text-[11px] bg-slate-100 border border-slate-400 px-2 py-1">{GROUP_TITLES[g]}</div>
            <table className="w-full border-collapse">
              <tbody>
                {Array.from({ length: Math.ceil(list.length / 2) }, (_, i) => list.slice(i * 2, i * 2 + 2)).map((pair, i) => (
                  <tr key={i}>
                    {pair.map(f => (
                      <React.Fragment key={f.key}>
                        <td className="border border-slate-400 px-2 py-1 font-semibold w-[18%]">{f.label}</td>
                        <td className="border border-slate-400 px-2 py-1 w-[32%]">{f.kind === 'date' ? showDate(v[f.key]) : v[f.key] ?? ''}</td>
                      </React.Fragment>
                    ))}
                    {pair.length === 1 && <><td className="border border-slate-400" /><td className="border border-slate-400" /></>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}

      <div className="mt-3" style={{ breakInside: 'avoid' }}>
        <div className="font-bold uppercase text-[11px] bg-slate-100 border border-slate-400 px-2 py-1">Documents submitted</div>
        <div className="border border-t-0 border-slate-400 px-2 py-1.5">
          {data.documents.length ? data.documents.map(d => d.doc_type).join(', ') : 'None'}
        </div>
      </div>

      <div className="mt-3 text-[11px]" style={{ breakInside: 'avoid' }}>
        I hereby declare that the information given above is true to the best of my knowledge. I agree to abide by the rules of the school.
      </div>
      <div className="grid grid-cols-3 gap-6 mt-12 text-center text-[11px]" style={{ breakInside: 'avoid' }}>
        <div className="border-t border-slate-800 pt-1 font-semibold">Parent / Guardian Signature</div>
        <div className="border-t border-slate-800 pt-1 font-semibold">Admission In-charge</div>
        <div className="border-t border-slate-800 pt-1 font-semibold">Principal</div>
      </div>
      <div className="mt-3 text-[10px] text-slate-500 text-right">Admission No. {data.admission_number} · Printed {showDate(today())}</div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────

export default function AdmissionPage() {
  const { branding } = useTenant();
  const school = { name: branding?.name ?? '', logoUrl: branding?.logoUrl ?? '', address: branding?.address ?? '', phone: branding?.phone ?? '' };

  const [tab, setTab] = React.useState<'form' | 'import'>('form');
  // Session the admission or import goes into ('' = current session)
  const sessions = useSessions();
  const [sessionId, setSessionId] = React.useState('');
  const admitSession = resolveSession(sessions, sessionId);
  const [fields, setFields] = React.useState<Field[]>([]);
  const [classes, setClasses] = React.useState<ClassRow[]>([]);
  const [classesLoaded, setClassesLoaded] = React.useState(false);
  const [setupError, setSetupError] = React.useState('');

  const [values, setValues] = React.useState<Record<string, string>>({});
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [numberTaken, setNumberTaken] = React.useState(false);
  const [docs, setDocs] = React.useState<Array<{ key: number; type: string; file: File | null }>>([{ key: 1, type: 'Student Photo', file: null }]);
  const [docError, setDocError] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [enquiry, setEnquiry] = React.useState<Enquiry | null>(null);
  const enquiryRef = React.useRef<Enquiry | null>(null);
  const queryEnquiryHandled = React.useRef(false);
  const [enqSearch, setEnqSearch] = React.useState('');
  const [enqResults, setEnqResults] = React.useState<Enquiry[]>([]);
  const [enqOpen, setEnqOpen] = React.useState(false);
  const [enqNote, setEnqNote] = React.useState('');

  const [recent, setRecent] = React.useState<Recent[]>([]);
  const [recentSearch, setRecentSearch] = React.useState('');
  const [printData, setPrintData] = React.useState<Admitted | null>(null);
  const [photoUrl, setPhotoUrl] = React.useState<string | null>(null);

  const [importFile, setImportFile] = React.useState<File | null>(null);
  const [importing, setImporting] = React.useState(false);
  const [importResult, setImportResult] = React.useState<ImportResult | null>(null);
  const [importError, setImportError] = React.useState('');

  const blankValues = React.useCallback((): Record<string, string> => ({ admission_date: today(), nationality: 'Indian' }), []);

  const loadNumber = React.useCallback(async () => {
    try {
      const r = await apiRequest<{ admission_number: string }>('/admissions/next-number');
      setValues(v => ({ ...v, admission_number: r.admission_number }));
      setNumberTaken(false);
    } catch { /* the field stays editable */ }
  }, []);

  const loadRecent = React.useCallback(async (q: string) => {
    try {
      setRecent(await apiRequest<Recent[]>(`/admissions/recent${q.trim() ? `?search=${encodeURIComponent(q.trim())}` : ''}`));
    } catch { /* list is optional */ }
  }, []);

  React.useEffect(() => {
    (async () => {
      try {
        const [f, c] = await Promise.all([apiRequest<Field[]>('/admissions/fields'), apiRequest<ClassRow[]>('/admissions/classes')]);
        setFields(f);
        setClasses(c);
        setClassesLoaded(true);
        setValues(blankValues());
        void loadNumber();
      } catch (err) {
        setSetupError(err instanceof Error ? err.message : 'Could not load the admission form');
      }
    })();
  }, [blankValues, loadNumber]);

  React.useEffect(() => {
    const t = setTimeout(() => { void loadRecent(recentSearch); }, recentSearch ? 350 : 0);
    return () => clearTimeout(t);
  }, [recentSearch, loadRecent]);

  // Enquiry search (only enquiries not yet admitted)
  React.useEffect(() => {
    if (!enqOpen) return;
    const t = setTimeout(async () => {
      try {
        const q = enqSearch.trim();
        const data = await apiRequest<{ items: Enquiry[] }>(`/enquiries${q ? `?search=${encodeURIComponent(q)}` : ''}`);
        setEnqResults(data.items.filter(e => e.status !== 'ADMITTED' && e.status !== 'CLOSED').slice(0, 10));
      } catch {
        setEnqResults([]);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [enqSearch, enqOpen]);

  const set = (key: string, value: string) => {
    setValues(v => ({ ...v, [key]: value }));
    setErrors(e => { const n = { ...e }; delete n[key]; if (key === 'father_mobile' || key === 'mother_mobile') delete n.father_mobile; return n; });
    if (key === 'admission_number') setNumberTaken(false);
  };

  const pickEnquiry = React.useCallback((e: Enquiry) => {
    const soughtClass = normalizeClassName(e.class_sought);
    const cls = classes.find(c => normalizeClassName(c.class_name) === soughtClass);
    setValues(v => ({
      ...v,
      student_name: e.student_name,
      gender: e.gender ?? '',
      date_of_birth: e.date_of_birth ?? '',
      class_name: cls?.class_name ?? '',
      section_name: '',
      previous_school: e.previous_school ?? '',
      previous_class: e.previous_class ?? '',
      father_name: e.father_name,
      mother_name: e.mother_name ?? '',
      father_mobile: e.mobile,
      mother_mobile: e.alternate_mobile ?? '',
      father_email: e.email ?? '',
      address: e.address ?? '',
      city: e.city ?? '',
      transport: e.transport_needed ? 'Yes' : 'No',
    }));
    setErrors({});
    setMessage(null);
    enquiryRef.current = e;
    setEnquiry(e);
    setEnqOpen(false);
    setEnqSearch('');
    setEnqNote(cls ? '' : `Class '${e.class_sought}' from the enquiry is not a class of this school — please select the class.`);
  }, [classes]);

  React.useEffect(() => {
    if (!classesLoaded || queryEnquiryHandled.current) return;
    if (enquiryRef.current) {
      queryEnquiryHandled.current = true;
      return;
    }

    const enquiryId = new URLSearchParams(window.location.search).get('enquiryId');
    if (!enquiryId) {
      queryEnquiryHandled.current = true;
      return;
    }

    let active = true;
    void (async () => {
      try {
        const data = await apiRequest<{ items: Enquiry[] }>('/enquiries');
        const requested = data.items.find(e =>
          e.id === enquiryId && e.status !== 'ADMITTED' && e.status !== 'CLOSED',
        );
        if (!active) return;
        if (enquiryRef.current) {
          queryEnquiryHandled.current = true;
          return;
        }
        queryEnquiryHandled.current = true;
        if (requested) {
          pickEnquiry(requested);
        } else {
          setMessage({ type: 'err', text: 'The requested enquiry is no longer available for admission.' });
        }
      } catch (err) {
        if (active) {
          queryEnquiryHandled.current = true;
          setMessage({
            type: 'err',
            text: err instanceof Error ? `Could not load the requested enquiry: ${err.message}` : 'Could not load the requested enquiry.',
          });
        }
      }
    })();
    return () => { active = false; };
  }, [classesLoaded, pickEnquiry]);

  const checkNumber = async () => {
    const no = (values.admission_number ?? '').trim();
    if (!no) return;
    try {
      const r = await apiRequest<{ available: boolean }>(`/admissions/check-number?no=${encodeURIComponent(no)}`);
      setNumberTaken(!r.available);
      if (!r.available) setErrors(e => ({ ...e, admission_number: 'This admission number already exists' }));
    } catch { /* checked again on save */ }
  };

  const resetForm = () => {
    setValues(blankValues());
    setErrors({});
    setDocs([{ key: Date.now(), type: 'Student Photo', file: null }]);
    setDocError('');
    enquiryRef.current = null;
    setEnquiry(null);
    setEnqNote('');
    void loadNumber();
  };

  const openPrint = async (data: Admitted) => {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    setPhotoUrl(null);
    setPrintData(data);
    const photo = data.documents.find(d => d.doc_type === 'Student Photo' && d.mime_type.startsWith('image/'));
    if (photo) {
      try { setPhotoUrl(URL.createObjectURL(await fetchBlob(`/admissions/${data.id}/documents/${photo.id}`))); } catch { /* print without photo */ }
    }
  };

  const printStudent = async (id: string) => {
    try { await openPrint(await apiRequest<Admitted>(`/admissions/${id}`)); }
    catch (err) { alert(err instanceof Error ? err.message : 'Could not open the admission form'); }
  };

  const openDoc = async (studentId: string, d: Doc) => {
    try {
      const url = URL.createObjectURL(await fetchBlob(`/admissions/${studentId}/documents/${d.id}`));
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener';
      if (!d.mime_type.startsWith('image/') && d.mime_type !== 'application/pdf') a.download = d.file_name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not open the document');
    }
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setMessage(null);
    const found: Record<string, string> = {};
    for (const f of fields) {
      const msg = checkField(f, values[f.key] ?? '');
      if (msg) found[f.key] = msg;
    }
    if (!found.father_mobile && !found.mother_mobile && !(values.father_mobile ?? '').trim() && !(values.mother_mobile ?? '').trim()) {
      found.father_mobile = 'Enter Father or Mother mobile number';
    }
    if (numberTaken) found.admission_number = 'This admission number already exists';
    setErrors(found);
    if (Object.keys(found).length) {
      setMessage({ type: 'err', text: 'Please correct the highlighted fields.' });
      document.querySelector('[data-field-error="true"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setSaving(true);
    try {
      const fd = new FormData();
      const payload: Record<string, string> = {};
      for (const f of fields) if ((values[f.key] ?? '').trim()) payload[f.key] = values[f.key].trim();
      fd.append('data', JSON.stringify({ ...payload, ...(enquiry ? { enquiry_id: enquiry.id } : {}), ...(sessionId ? { session_id: sessionId } : {}) }));
      docs.filter(d => d.file).forEach(d => { fd.append('documents', d.file as File); fd.append('doc_types', d.type); });
      const saved = await postForm<Admitted>('/admissions', fd);
      setMessage({ type: 'ok', text: `Admission done — ${saved.fields.student_name}, Admission No. ${saved.admission_number}${admitSession ? `, session ${admitSession.label}` : ''}${enquiry ? ` (from enquiry ${enquiry.enquiry_no})` : ''}` });
      resetForm();
      void loadRecent(recentSearch);
      void openPrint(saved);
    } catch (err) {
      const e = err as Error & { fields?: Record<string, string> };
      if (e.fields) setErrors(e.fields);
      if (e.fields?.admission_number) setNumberTaken(true);
      setMessage({ type: 'err', text: e.message || 'Could not save the admission. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const downloadTemplate = async () => {
    try {
      const url = URL.createObjectURL(await fetchBlob('/admissions/import-template'));
      const a = document.createElement('a');
      a.href = url; a.download = 'student-admission-template.xlsx'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not download the template');
    }
  };

  const runImport = async () => {
    if (!importFile) { setImportError('Choose the filled Excel file first'); return; }
    setImportError('');
    setImportResult(null);
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      if (sessionId) fd.append('session_id', sessionId);
      setImportResult(await postForm<ImportResult>('/admissions/import', fd));
      setImportFile(null);
      void loadRecent(recentSearch);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  const renderField = (f: Field) => {
    const v = values[f.key] ?? '';
    const err = errors[f.key];
    let input: React.ReactNode;
    if (f.key === 'class_name' && classes.length) {
      input = (
        <select className={inputCls(err)} value={v} onChange={e => { set('class_name', e.target.value); set('section_name', ''); setEnqNote(''); }}>
          <option value="">Select class</option>
          {classes.map(c => <option key={c.class_name}>{c.class_name}</option>)}
        </select>
      );
    } else if (f.key === 'section_name' && classes.length) {
      const secs = classes.find(c => c.class_name === values.class_name)?.sections ?? [];
      input = secs.length ? (
        <select className={inputCls(err)} value={v} onChange={e => set('section_name', e.target.value)} disabled={!values.class_name}>
          <option value="">{values.class_name ? 'Select section' : 'Select class first'}</option>
          {secs.map(s => <option key={s}>{s}</option>)}
        </select>
      ) : (
        <input className={inputCls(err)} value={v} onChange={e => set('section_name', e.target.value)} maxLength={f.max} disabled={!values.class_name} placeholder={values.class_name ? 'e.g. A' : 'Select class first'} />
      );
    } else if (f.kind === 'enum') {
      input = (
        <select className={inputCls(err)} value={v} onChange={e => set(f.key, e.target.value)}>
          <option value="">Select</option>
          {f.options!.map(o => <option key={o}>{o}</option>)}
        </select>
      );
    } else if (f.kind === 'date') {
      input = <input type="date" max={f.key === 'date_of_birth' ? today() : undefined} className={inputCls(err)} value={v} onChange={e => set(f.key, e.target.value)} />;
    } else if (f.kind === 'mobile' || f.kind === 'digits') {
      const len = f.kind === 'mobile' ? 10 : f.digits;
      input = <input inputMode="numeric" maxLength={len} className={inputCls(err)} value={v} placeholder={`${len} digits`} onChange={e => set(f.key, e.target.value.replace(/\D/g, ''))} />;
    } else {
      input = (
        <input type={f.kind === 'email' ? 'email' : f.kind === 'number' ? 'number' : 'text'} min={f.kind === 'number' ? 0 : undefined}
          className={inputCls(err)} value={v} maxLength={f.max} onChange={e => set(f.key, e.target.value)}
          onBlur={f.key === 'admission_number' ? () => void checkNumber() : undefined} />
      );
    }
    const wide = f.key === 'address' || f.key === 'guardian_address' || f.key === 'medical_notes' || f.key === 'previous_school';
    return (
      <label key={f.key} className={`block ${wide ? 'sm:col-span-2' : ''}`} data-field-error={err ? 'true' : undefined}>
        <span className="block text-xs font-semibold text-slate-600 mb-1">
          {f.label} {f.required && <span className="text-red-500">*</span>}
          {f.key === 'admission_number' && <span className="ml-1 font-normal text-slate-400">(auto, editable)</span>}
        </span>
        {input}
        {err && <span className="block mt-1 text-xs text-red-600">{err}</span>}
      </label>
    );
  };

  if (setupError) {
    return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{setupError}</div>;
  }

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#eaf4ff] text-[#0060e0] flex items-center justify-center"><UserPlus className="w-5 h-5" /></span>
        <h1 className="text-xl font-bold text-[#0f1d3a] mr-auto">Admission</h1>
        <SessionSelect id="admission-session" sessions={sessions} value={sessionId} onChange={setSessionId} activeOnly label="Admission into session" />
        <div className="inline-flex rounded-lg bg-slate-100 p-1">
          {([['form', 'New Admission', UserPlus], ['import', 'Import from Excel', FileSpreadsheet]] as const).map(([k, label, Icon]) => (
            <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}
              className={`inline-flex items-center gap-1.5 h-8 px-4 rounded-md text-sm font-semibold transition cursor-pointer ${tab === k ? 'bg-white text-[#0f1d3a] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'form' ? (
        <form onSubmit={submit} noValidate className="no-print space-y-4">
          {/* Admission from enquiry */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-3">
              <HelpCircle className="w-4 h-4 text-[#0060e0]" />
              <span className="text-sm font-bold text-[#0f1d3a]">Admission from enquiry</span>
              <span className="text-xs text-slate-400">Optional — pick an enquiry to fill its details</span>
            </div>
            {enquiry ? (
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-[#eaf4ff] px-3 py-2 text-sm">
                <span className="font-semibold text-[#0060e0]">{enquiry.enquiry_no}</span>
                <span className="text-slate-800">{enquiry.student_name} · {enquiry.class_sought} · {enquiry.father_name} · {enquiry.mobile}</span>
                <button type="button" onClick={resetForm} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-red-600 cursor-pointer">
                  <X className="w-3.5 h-3.5" /> Remove
                </button>
              </div>
            ) : (
              <div className="relative mt-3 max-w-xl">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input className={`${inputCls()} pl-9`} value={enqSearch} placeholder="Search enquiry by student name, mobile or enquiry no."
                  onChange={e => { setEnqSearch(e.target.value); setEnqOpen(true); }} onFocus={() => setEnqOpen(true)}
                  onBlur={() => setTimeout(() => setEnqOpen(false), 200)} aria-label="Search enquiry" />
                {enqOpen && (
                  <div className="absolute z-30 mt-1 w-full rounded-lg bg-white shadow-lg ring-1 ring-slate-200 max-h-72 overflow-y-auto">
                    {enqResults.length === 0 ? (
                      <div className="px-3 py-2.5 text-sm text-slate-400">No open enquiries found.</div>
                    ) : enqResults.map(e => (
                      <button key={e.id} type="button" onMouseDown={ev => ev.preventDefault()} onClick={() => pickEnquiry(e)}
                        className="w-full text-left px-3 py-2 hover:bg-slate-50 cursor-pointer">
                        <div className="text-sm font-medium text-slate-900">{e.student_name} <span className="text-xs font-semibold text-[#0060e0]">{e.enquiry_no}</span></div>
                        <div className="text-xs text-slate-500">{e.class_sought} · {e.father_name} · {e.mobile}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {enqNote && <p className="mt-2 text-xs text-amber-700">{enqNote}</p>}
          </div>

          {['Admission', 'Student', 'Father', 'Mother', 'Guardian', 'Address'].map(g => (
            <div key={g} className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
              <h3 className="text-sm font-bold text-[#0f1d3a] mb-4 pb-2 border-b border-slate-100">{GROUP_TITLES[g]}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {fields.filter(f => f.group === g).map(renderField)}
              </div>
            </div>
          ))}

          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between mb-4 pb-2 border-b border-slate-100">
              <h3 className="text-sm font-bold text-[#0f1d3a]">Documents <span className="ml-1 text-xs font-semibold text-slate-400">Optional · PDF, Word or image · up to 5 MB each</span></h3>
              <button type="button" disabled={docs.length >= MAX_DOCS}
                onClick={() => setDocs(list => [...list, { key: Date.now(), type: DOC_TYPES.find(t => !list.some(d => d.type === t)) ?? 'Other', file: null }])}
                className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Add document
              </button>
            </div>
            <div className="space-y-3">
              {docs.map(d => (
                <div key={d.key} className="flex flex-wrap items-center gap-3">
                  <select aria-label="Document type" className={inputCls().replace('w-full', 'w-full sm:w-60')} value={d.type}
                    onChange={e => setDocs(list => list.map(x => (x.key === d.key ? { ...x, type: e.target.value } : x)))}>
                    {DOC_TYPES.map(t => <option key={t}>{t}</option>)}
                  </select>
                  <label className="flex-1 min-w-[220px] flex items-center gap-2 h-10 px-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 text-sm cursor-pointer hover:border-[#0060e0]">
                    <Paperclip className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className={`truncate ${d.file ? 'text-slate-900' : 'text-slate-400'}`}>{d.file ? `${d.file.name} (${fileSize(d.file.size)})` : 'Choose file'}</span>
                    <input type="file" accept={ACCEPT} className="hidden" aria-label={`${d.type} file`}
                      onChange={e => {
                        const file = e.target.files?.[0] ?? null;
                        e.target.value = '';
                        setDocError('');
                        if (file && file.size > MAX_BYTES) { setDocError(`${file.name} is larger than 5 MB. Please choose a smaller file.`); return; }
                        setDocs(list => list.map(x => (x.key === d.key ? { ...x, file } : x)));
                      }} />
                  </label>
                  <button type="button" aria-label="Remove document"
                    onClick={() => setDocs(list => (list.length > 1 ? list.filter(x => x.key !== d.key) : [{ ...d, file: null }]))}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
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
            <button type="submit" disabled={saving || !fields.length}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-[#0060e0] hover:bg-[#004fba] disabled:opacity-60 text-white text-sm font-semibold transition cursor-pointer">
              <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save Admission'}
            </button>
            <button type="button" onClick={() => { resetForm(); setMessage(null); }}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition cursor-pointer">
              <RotateCcw className="w-4 h-4" /> Reset
            </button>
          </div>
        </form>
      ) : (
        <div className="no-print space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start gap-4">
              <div className="flex-1 min-w-[260px]">
                <div className="text-sm font-bold text-[#0f1d3a]">Step 1 — Download the template</div>
                <p className="mt-1 text-xs text-slate-500">
                  The Excel file has one column for every admission field ({fields.length} columns), dropdowns for Gender, Category, Class and others,
                  and an Instructions sheet. Only <b>Student Name</b> and <b>Class</b> are required. Fill from row 2 and do not change the column names.
                </p>
              </div>
              <button type="button" onClick={() => void downloadTemplate()}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer">
                <Download className="w-4 h-4" /> Download Template
              </button>
            </div>
            <div className="border-t border-slate-100 pt-4 flex flex-wrap items-center gap-3">
              <div className="w-full text-sm font-bold text-[#0f1d3a]">Step 2 — Upload the filled file</div>
              <label className="flex-1 min-w-[260px] flex items-center gap-2 h-10 px-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 text-sm cursor-pointer hover:border-[#0060e0]">
                <FileSpreadsheet className="w-4 h-4 text-slate-400 shrink-0" />
                <span className={`truncate ${importFile ? 'text-slate-900' : 'text-slate-400'}`}>{importFile ? `${importFile.name} (${fileSize(importFile.size)})` : 'Choose .xlsx file'}</span>
                <input type="file" accept=".xlsx" className="hidden" aria-label="Excel file"
                  onChange={e => { setImportFile(e.target.files?.[0] ?? null); setImportError(''); e.target.value = ''; }} />
              </label>
              <button type="button" onClick={() => void runImport()} disabled={importing || !importFile}
                className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-[#0060e0] hover:bg-[#004fba] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer">
                {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} {importing ? 'Importing…' : 'Import Students'}
              </button>
            </div>
            {importError && <div className="flex items-center gap-2 rounded-lg px-4 py-3 text-sm bg-red-50 text-red-700 border border-red-200"><AlertCircle className="w-4 h-4" />{importError}</div>}
          </div>

          {importResult && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {([['Rows in file', importResult.total, 'text-[#0f1d3a]'], ['Imported', importResult.created.length, 'text-emerald-700'],
                  ['Skipped', importResult.skipped.length, 'text-red-600'], ['Fields left blank / changed', importResult.warnings.length, 'text-amber-700']] as const).map(([l, n, c]) => (
                  <div key={l} className="rounded-lg border border-slate-200 p-3"><div className="text-xs text-slate-500">{l}</div><div className={`text-xl font-bold ${c}`}>{n}</div></div>
                ))}
              </div>
              {importResult.skipped.length > 0 && (
                <div>
                  <div className="text-sm font-bold text-red-700 mb-2">Skipped rows (not imported)</div>
                  <table className="w-full text-sm"><tbody className="divide-y divide-slate-100">
                    {importResult.skipped.map((s, i) => (
                      <tr key={i}><td className="py-1.5 pr-3 w-20 text-slate-500">Row {s.row}</td><td className="py-1.5 pr-3 w-48 font-medium">{s.name || '—'}</td><td className="py-1.5 text-red-700">{s.reason}</td></tr>
                    ))}
                  </tbody></table>
                </div>
              )}
              {importResult.warnings.length > 0 && (
                <div>
                  <div className="text-sm font-bold text-amber-700 mb-2">Imported with changes</div>
                  <table className="w-full text-sm"><tbody className="divide-y divide-slate-100">
                    {importResult.warnings.map((w, i) => (
                      <tr key={i}><td className="py-1.5 pr-3 w-20 text-slate-500">Row {w.row}</td><td className="py-1.5 pr-3 w-48 font-medium">{w.name}</td><td className="py-1.5 text-amber-800">{w.message}</td></tr>
                    ))}
                  </tbody></table>
                </div>
              )}
              {importResult.created.length > 0 && (
                <div>
                  <div className="text-sm font-bold text-emerald-700 mb-2">Imported students</div>
                  <table className="w-full text-sm"><tbody className="divide-y divide-slate-100">
                    {importResult.created.map((c, i) => (
                      <tr key={i}><td className="py-1.5 pr-3 w-20 text-slate-500">Row {c.row}</td><td className="py-1.5 pr-3 w-36 font-semibold text-[#0060e0]">{c.admission_number}</td><td className="py-1.5 pr-3">{c.name}</td><td className="py-1.5 text-slate-600">{c.class_name}</td></tr>
                    ))}
                  </tbody></table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="no-print rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-3 p-4 border-b border-slate-100">
          <h2 className="text-sm font-bold text-[#0f1d3a] mr-auto">Recent admissions</h2>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={recentSearch} onChange={e => setRecentSearch(e.target.value)} placeholder="Search name, admission no. or father"
              className="h-9 w-64 pl-9 pr-3 rounded-lg border border-slate-200 text-sm outline-none focus:border-[#0060e0]" />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Admission No.</th><th className="px-4 py-2.5">Student</th><th className="px-4 py-2.5">Class</th>
                <th className="px-4 py-2.5">Father / Mobile</th><th className="px-4 py-2.5">Admission Date</th><th className="px-4 py-2.5">Documents</th><th className="px-4 py-2.5"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recent.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No admissions yet.</td></tr>
              ) : recent.map(r => (
                <tr key={r.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-2.5 font-semibold text-[#0060e0] whitespace-nowrap">{r.admission_number}</td>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{r.full_name}</td>
                  <td className="px-4 py-2.5 text-slate-700">{[r.class_name, r.section_name].filter(Boolean).join(' - ') || '—'}</td>
                  <td className="px-4 py-2.5"><div className="text-slate-900">{r.father_name ?? '—'}</div><div className="text-xs text-slate-500">{r.mobile ?? ''}</div></td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">{showDate(r.admission_date ?? '')}</td>
                  <td className="px-4 py-2.5 text-slate-600">{r.document_count || 'None'}</td>
                  <td className="px-4 py-2.5 text-right">
                    <button type="button" onClick={() => void printStudent(r.id)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
                      <Printer className="w-3 h-3" /> Print Form
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {printData && (
        <>
          {/* A copy of the form placed directly under <body>; when printing, only it is shown, so it can run onto more pages. */}
          <style>{`
            .admission-print-root { display: none; }
            @media print {
              @page { size: A4 portrait; margin: 10mm; }
              body > *:not(.admission-print-root) { display: none !important; }
              .admission-print-root { display: block !important; }
            }
          `}</style>
          {createPortal(
            <div className="admission-print-root">
              <AdmissionPrint data={printData} fields={fields} school={school} photoUrl={photoUrl} />
            </div>,
            document.body,
          )}
          <div role="dialog" aria-label="Admission form" className="fixed inset-0 z-50 bg-slate-900/60 flex items-start justify-center p-4 overflow-y-auto">
            <div className="bg-white rounded-xl w-full max-w-4xl my-4">
              <div className="no-print flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-100">
                <span className="text-sm font-bold text-[#0f1d3a] mr-auto">Admission Form — {printData.admission_number}</span>
                {printData.documents.map(d => (
                  <button key={d.id} type="button" onClick={() => void openDoc(printData.id, d)}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 text-xs text-[#0060e0] hover:bg-slate-50 cursor-pointer">
                    <FileText className="w-3.5 h-3.5" /> {d.doc_type}
                  </button>
                ))}
                <button type="button" onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#0060e0] hover:bg-[#004fba] text-white text-sm font-semibold cursor-pointer">
                  <Printer className="w-4 h-4" /> Print
                </button>
                <button type="button" aria-label="Close" onClick={() => { setPrintData(null); if (photoUrl) URL.revokeObjectURL(photoUrl); setPhotoUrl(null); }}
                  className="p-2 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
              <div className="admission-print p-6" aria-label="Admission form preview">
                <AdmissionPrint data={printData} fields={fields} school={school} photoUrl={photoUrl} />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
