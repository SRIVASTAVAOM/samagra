'use client';

import React from 'react';
import { DoorOpen, Save, RotateCcw, Search, Printer, CheckCircle2, AlertCircle, X, GraduationCap, UserCog } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useTenant } from '@/context/TenantContext';

type PersonType = 'STUDENT' | 'STAFF';

type HalfDay = {
  id: string;
  pass_no: string;
  person_type: PersonType;
  person_name: string;
  ref_no: string | null;
  class_or_designation: string | null;
  reason: string;
  leave_at: string;
  return_time: string | null;
  picked_by_name: string | null;
  picked_by_relation: string | null;
  picked_by_mobile: string | null;
  approved_by: string | null;
  remarks: string | null;
  transport_info: TransportInfo;
};

/** Student's current Fees > Transport assignment; null = no transport. */
type TransportInfo = { stop: string; route: string | null; bus_no: string | null } | null;

type PersonOption = { id: string; name: string; refNo: string; detail: string; guardian?: string; phone?: string; transport?: TransportInfo };

/** Short form for the search list: "Yes (STOP NAME)" or "No". */
const transportText = (t?: TransportInfo) => (t?.stop ? `Yes (${t.stop})` : 'No');
/** Full form for the form and gate pass: "Yes (STOP NAME) · Route: X · Bus: Y" or "No". */
const transportDetail = (t?: TransportInfo) =>
  t?.stop
    ? [`Yes (${t.stop})`, t.route ? `Route: ${t.route}` : '', t.bus_no ? `Bus: ${t.bus_no}` : ''].filter(Boolean).join(' · ')
    : 'No';

const REASONS_STUDENT = ['Not feeling well', 'Family function', 'Medical appointment', 'Urgent family work', 'Out of station', 'Other'];
const REASONS_STAFF = ['Personal work', 'Medical appointment', 'Family emergency', 'Official work outside', 'Bank / government office', 'Other'];
const RELATIONS = ['Father', 'Mother', 'Guardian', 'Grandfather', 'Grandmother', 'Brother', 'Sister', 'Uncle', 'Aunt', 'Driver', 'Other'];

const pad = (n: number) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const nowTime = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });

const emptyForm = () => ({
  person_id: '',
  person_name: '',
  ref_no: '',
  class_or_designation: '',
  reason: '',
  reason_other: '',
  leave_time: nowTime(),
  return_time: 'Not returning today',
  picked_by_name: '',
  picked_by_relation: 'Father',
  picked_by_mobile: '',
  approved_by: '',
  remarks: '',
  transport: null as TransportInfo,
});
type Form = ReturnType<typeof emptyForm>;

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

/** Search box that looks up students or staff of this school and fills the form when one is picked. */
function PersonSearch({ type, value, error, onType, onPick }: {
  type: PersonType; value: string; error?: string; onType: (v: string) => void; onPick: (p: PersonOption) => void;
}) {
  const [results, setResults] = React.useState<PersonOption[]>([]);
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const boxRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const q = value.trim();
    if (q.length < 2 || !open) return;
    let active = true;
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        if (type === 'STUDENT') {
          const queryTokens = q.split(/\s+/).filter(Boolean);
          const classQuery = /^(?:class|grade|standard|std)\s*\d/i.test(q) || /^\d/i.test(q);
          const matchQuery = classQuery ? q.replace(/^(?:class|grade|standard|std)\s*/i, '') : q;
          const matchTokens = matchQuery.split(/\s+/).map(token => token.toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean);
          const searchRows = [
            apiRequest<Array<Record<string, string | null>>>(`/admin/students?search=${encodeURIComponent(queryTokens[0])}`),
            ...(classQuery ? [apiRequest<Array<Record<string, string | null>>>('/admin/students')] : []),
          ];
          const rowSets = await Promise.all(searchRows);
          if (!active) return;
          const rows = [...new Map(rowSets.flat().map(r => [String(r.id), r])).values()];
          const matchingRows = rows.filter(r => {
            const fields = [r.full_name, r.student_name, r.admission_number, r.class_name, r.section_name]
              .map(v => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''));
            return matchTokens.length > 0 && matchTokens.every(token => fields.some(field => field.includes(token)));
          });
          const score = (r: Record<string, string | null>) => {
            const name = String(r.full_name ?? r.student_name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
            const className = String(r.class_name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
            const normalizedQuery = q.toLowerCase().replace(/[^a-z0-9]/g, '');
            return (name === normalizedQuery ? 100 : 0)
              + matchTokens.filter(token => name.includes(token)).length * 10
              + matchTokens.filter(token => className.includes(token)).length * 5;
          };
          setResults(matchingRows.sort((a, b) => score(b) - score(a)).slice(0, 15).map(r => ({
            id: String(r.id),
            name: String(r.full_name ?? r.student_name ?? '').trim(),
            refNo: String(r.admission_number ?? ''),
            detail: [r.class_name, r.section_name].filter(Boolean).join(' - '),
            guardian: String(r.father_name ?? r.guardian_name ?? ''),
            phone: String(r.emergency_phone || r.phone || ''),
            transport: ((r as Record<string, unknown>).transport_info as TransportInfo) ?? null,
          })));
        } else {
          const rows = await apiRequest<Array<Record<string, string | null>>>(`/admin/staff?search=${encodeURIComponent(q)}&is_active=true`);
          if (!active) return;
          setResults(rows.slice(0, 8).map(r => ({
            id: String(r.id),
            name: String(r.staff_name ?? '').trim(),
            refNo: String(r.employee_code ?? ''),
            detail: String(r.designation ?? r.department ?? ''),
          })));
        }
      } catch {
        if (active) setResults([]);
      } finally {
        if (active) setBusy(false);
      }
    }, 300);
    return () => { active = false; clearTimeout(t); };
  }, [value, type, open]);

  React.useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
        setBusy(false);
        setResults([]);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  return (
    <div ref={boxRef} className="relative">
      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
      <input
        className={`${inputCls(error)} pl-9`}
        value={value}
        placeholder={type === 'STUDENT' ? 'Search by student name or admission no.' : 'Search by staff name or employee code'}
        onChange={e => { onType(e.target.value); setResults([]); setBusy(false); setOpen(true); }}
        onFocus={() => { setResults([]); setBusy(false); setOpen(true); }}
        aria-label={type === 'STUDENT' ? 'Student' : 'Staff member'}
      />
      {open && value.trim().length >= 2 && (
        <div className="absolute z-30 mt-1 w-full rounded-lg bg-white shadow-lg ring-1 ring-slate-200 max-h-72 overflow-y-auto">
          {busy ? (
            <div className="px-3 py-2.5 text-sm text-slate-400">Searching…</div>
          ) : results.length === 0 ? (
            <div className="px-3 py-2.5 text-sm text-slate-400">No match found. You can continue with the typed name.</div>
          ) : results.map(r => (
            <button key={r.id} type="button" onClick={() => { onPick(r); setOpen(false); }}
              className="w-full text-left px-3 py-2 hover:bg-slate-50 cursor-pointer">
              <div className="text-sm font-medium text-slate-900">{r.name}</div>
              {type === 'STUDENT' ? (
                <>
                  <div className="text-xs text-slate-500">
                    Admission No. {r.refNo || '—'} · {r.detail || 'Class not set'}
                  </div>
                  {r.guardian && <div className="text-xs text-slate-500">Father / Guardian: {r.guardian}</div>}
                  <div className={`text-xs ${r.transport?.stop ? 'text-emerald-700 font-medium' : 'text-slate-500'}`}>
                    Transport: {transportText(r.transport)}
                  </div>
                </>
              ) : (
                <div className="text-xs text-slate-500">{[r.refNo, r.detail].filter(Boolean).join(' · ')}</div>
              )}
            </button>
          ))}
        </div>
      )}
      {error && <span className="block mt-1 text-xs text-red-600">{error}</span>}
    </div>
  );
}

/** One copy of the printed gate pass. */
function GatePass({ pass, copy, school }: { pass: HalfDay; copy: string; school: { name: string; logoUrl: string; address: string; phone: string } }) {
  const isStudent = pass.person_type === 'STUDENT';
  const rows: Array<[string, string]> = isStudent
    ? [
        ['Student name', pass.person_name],
        ['Admission no.', pass.ref_no ?? '—'],
        ['Class', pass.class_or_designation ?? '—'],
        ['Reason', pass.reason],
        ['Picked up by', `${pass.picked_by_name ?? '—'}${pass.picked_by_relation ? ` (${pass.picked_by_relation})` : ''}`],
        ['Mobile no.', pass.picked_by_mobile ?? '—'],
        ['Transport', transportDetail(pass.transport_info)],
      ]
    : [
        ['Staff name', pass.person_name],
        ['Employee code', pass.ref_no ?? '—'],
        ['Designation', pass.class_or_designation ?? '—'],
        ['Reason', pass.reason],
        ['Returning', pass.return_time ?? '—'],
      ];
  if (pass.remarks) rows.push(['Remarks', pass.remarks]);
  const firstSign = isStudent ? 'Parent / Guardian' : 'Staff Signature';

  return (
    <div className="border-2 border-slate-800 rounded-md p-4 text-slate-900 bg-white" style={{ breakInside: 'avoid' }}>
      <div className="flex items-center gap-3 border-b-2 border-slate-800 pb-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {school.logoUrl && <img src={school.logoUrl} alt="" className="w-12 h-12 object-contain" />}
        <div className="flex-1 text-center">
          <div className="text-lg font-bold uppercase leading-tight">{school.name || 'School Name'}</div>
          {(school.address || school.phone) && <div className="text-[11px]">{[school.address, school.phone].filter(Boolean).join(' · ')}</div>}
        </div>
        <div className="text-[10px] font-semibold border border-slate-800 rounded px-1.5 py-0.5 uppercase">{copy}</div>
      </div>

      <div className="flex items-center justify-between mt-2">
        <div className="text-base font-bold tracking-wide">GATE PASS — {isStudent ? 'STUDENT' : 'STAFF'} HALF DAY</div>
        <div className="text-sm"><span className="font-semibold">Pass No.:</span> {pass.pass_no}</div>
      </div>
      <div className="flex gap-6 text-sm mt-1">
        <div><span className="font-semibold">Date:</span> {fmtDate(pass.leave_at)}</div>
        <div><span className="font-semibold">Time out:</span> {fmtTime(pass.leave_at)}</div>
      </div>

      <table className="w-full mt-2 text-sm border-collapse">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <td className="border border-slate-400 px-2 py-1 font-semibold w-36 align-top">{k}</td>
              <td className="border border-slate-400 px-2 py-1">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="grid grid-cols-3 gap-4 mt-10 text-center text-xs">
        <div><div className="border-t border-slate-800 pt-1 font-semibold">{firstSign}</div></div>
        <div>
          <div className="border-t border-slate-800 pt-1 font-semibold">Approved By (Authorised Signatory)</div>
          {pass.approved_by && <div className="mt-0.5">{pass.approved_by}</div>}
        </div>
        <div><div className="border-t border-slate-800 pt-1 font-semibold">Security Guard</div></div>
      </div>
    </div>
  );
}

export default function HalfDayPage() {
  const { branding } = useTenant();
  const school = {
    name: branding?.name ?? '',
    logoUrl: branding?.logoUrl ?? '',
    address: branding?.address ?? '',
    phone: branding?.phone ?? '',
  };

  const [type, setType] = React.useState<PersonType>('STUDENT');
  const [form, setForm] = React.useState<Form>(emptyForm);
  const [errors, setErrors] = React.useState<Partial<Record<keyof Form, string>>>({});
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [printPass, setPrintPass] = React.useState<HalfDay | null>(null);

  const [list, setList] = React.useState<HalfDay[]>([]);
  const [date, setDate] = React.useState(today);
  const [filterType, setFilterType] = React.useState<'' | PersonType>('');
  const [search, setSearch] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [listError, setListError] = React.useState('');

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm(f => ({ ...f, [key]: value }));
    setErrors(e => ({ ...e, [key]: undefined }));
  };

  const load = React.useCallback(async (d: string, t: '' | PersonType, q: string) => {
    setLoading(true);
    setListError('');
    try {
      const params = new URLSearchParams({ date: d });
      if (t) params.set('type', t);
      if (q.trim()) params.set('search', q.trim());
      setList(await apiRequest<HalfDay[]>(`/half-days?${params}`));
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Could not load half day entries');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const t = setTimeout(() => { void load(date, filterType, search); }, search ? 350 : 0);
    return () => clearTimeout(t);
  }, [date, filterType, search, load]);

  const switchType = (t: PersonType) => {
    setType(t);
    setForm(emptyForm());
    setErrors({});
    setMessage(null);
  };

  const validate = (): Partial<Record<keyof Form, string>> => {
    const e: Partial<Record<keyof Form, string>> = {};
    if (form.person_name.trim().length < 2) e.person_name = type === 'STUDENT' ? 'Select or enter the student' : 'Select or enter the staff member';
    if (!form.reason) e.reason = 'Select a reason';
    if (form.reason === 'Other' && form.reason_other.trim().length < 2) e.reason_other = 'Write the reason';
    if (!/^\d{2}:\d{2}$/.test(form.leave_time)) e.leave_time = 'Enter leaving time';
    if (type === 'STUDENT') {
      if (form.picked_by_name.trim().length < 2) e.picked_by_name = 'Enter who is picking up the student';
      if (!/^[6-9]\d{9}$/.test(form.picked_by_mobile.trim())) e.picked_by_mobile = 'Enter a valid 10-digit mobile number';
    }
    return e;
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setMessage(null);
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length) {
      setMessage({ type: 'err', text: 'Please correct the highlighted fields.' });
      return;
    }
    setSaving(true);
    try {
      const leaveAt = new Date(`${today()}T${form.leave_time}:00`).toISOString();
      const saved = await apiRequest<HalfDay>('/half-days', {
        method: 'POST',
        body: JSON.stringify({
          person_type: type,
          student_id: type === 'STUDENT' ? form.person_id || null : null,
          staff_id: type === 'STAFF' ? form.person_id || null : null,
          person_name: form.person_name.trim(),
          ref_no: form.ref_no,
          class_or_designation: form.class_or_designation,
          reason: form.reason === 'Other' ? form.reason_other.trim() : form.reason,
          leave_at: leaveAt,
          return_time: type === 'STAFF' ? form.return_time : null,
          picked_by_name: type === 'STUDENT' ? form.picked_by_name : null,
          picked_by_relation: type === 'STUDENT' ? form.picked_by_relation : null,
          picked_by_mobile: type === 'STUDENT' ? form.picked_by_mobile.trim() : null,
          approved_by: form.approved_by,
          remarks: form.remarks,
        }),
      });
      setMessage({ type: 'ok', text: `Half day saved — Gate Pass No. ${saved.pass_no}` });
      setForm(emptyForm());
      setErrors({});
      setPrintPass(saved);
      if (date === today()) void load(date, filterType, search);
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Could not save. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const reasons = type === 'STUDENT' ? REASONS_STUDENT : REASONS_STAFF;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#eaf4ff] text-[#0060e0] flex items-center justify-center">
          <DoorOpen className="w-5 h-5" />
        </span>
        <h1 className="text-xl font-bold text-[#0f1d3a]">Half Day</h1>
      </div>

      <form onSubmit={submit} noValidate className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-5">
        <div className="inline-flex rounded-lg bg-slate-100 p-1">
          {([['STUDENT', 'Student', GraduationCap], ['STAFF', 'Teacher / Staff', UserCog]] as const).map(([value, label, Icon]) => (
            <button key={value} type="button" aria-pressed={type === value} onClick={() => switchType(value)}
              className={`inline-flex items-center gap-1.5 h-8 px-4 rounded-md text-sm font-semibold transition cursor-pointer ${type === value ? 'bg-white text-[#0f1d3a] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="sm:col-span-2 lg:col-span-1">
            <span className="block text-xs font-semibold text-slate-600 mb-1">{type === 'STUDENT' ? 'Student' : 'Teacher / Staff'} <span className="text-red-500">*</span></span>
            <PersonSearch
              type={type}
              value={form.person_name}
              error={errors.person_name}
              onType={v => { set('person_name', v); set('person_id', ''); set('transport', null); }}
              onPick={p => {
                setForm(f => ({
                  ...f,
                  person_id: p.id,
                  person_name: p.name,
                  ref_no: p.refNo,
                  class_or_designation: p.detail,
                  transport: p.transport ?? null,
                  ...(type === 'STUDENT' && p.guardian && !f.picked_by_name ? { picked_by_name: p.guardian, picked_by_relation: 'Father' } : {}),
                  ...(type === 'STUDENT' && p.phone && /^[6-9]\d{9}$/.test(p.phone) && !f.picked_by_mobile ? { picked_by_mobile: p.phone } : {}),
                }));
                setErrors({});
              }}
            />
          </div>
          <Field label={type === 'STUDENT' ? 'Admission no.' : 'Employee code'}>
            <input className={inputCls()} value={form.ref_no} onChange={e => set('ref_no', e.target.value)} maxLength={40} />
          </Field>
          <Field label={type === 'STUDENT' ? 'Class - Section' : 'Designation'}>
            <input className={inputCls()} value={form.class_or_designation} onChange={e => set('class_or_designation', e.target.value)} maxLength={80} />
          </Field>

          <Field label="Reason" required error={errors.reason}>
            <select className={inputCls(errors.reason)} value={form.reason} onChange={e => set('reason', e.target.value)}>
              <option value="">Select reason</option>
              {reasons.map(r => <option key={r}>{r}</option>)}
            </select>
          </Field>
          {form.reason === 'Other' ? (
            <Field label="Write the reason" required error={errors.reason_other}>
              <input className={inputCls(errors.reason_other)} value={form.reason_other} onChange={e => set('reason_other', e.target.value)} maxLength={300} />
            </Field>
          ) : <div className="hidden lg:block" />}
          <Field label="Leaving time" required error={errors.leave_time}>
            <input type="time" className={inputCls(errors.leave_time)} value={form.leave_time} onChange={e => set('leave_time', e.target.value)} />
          </Field>

          {type === 'STUDENT' ? (
            <>
              <div className="sm:col-span-2">
                <Field label="Transport">
                  <input className={`${inputCls()} bg-slate-50`} readOnly tabIndex={-1}
                    value={form.person_id ? transportDetail(form.transport) : ''}
                    title={form.person_id ? transportDetail(form.transport) : undefined}
                    placeholder="Shown after selecting a student" />
                </Field>
              </div>
              <Field label="Picked up by" required error={errors.picked_by_name}>
                <input className={inputCls(errors.picked_by_name)} value={form.picked_by_name} onChange={e => set('picked_by_name', e.target.value)} maxLength={120} />
              </Field>
              <Field label="Relation" required>
                <select className={inputCls()} value={form.picked_by_relation} onChange={e => set('picked_by_relation', e.target.value)}>
                  {RELATIONS.map(r => <option key={r}>{r}</option>)}
                </select>
              </Field>
              <Field label="Mobile no." required error={errors.picked_by_mobile}>
                <input inputMode="numeric" maxLength={10} placeholder="10 digit" className={inputCls(errors.picked_by_mobile)} value={form.picked_by_mobile}
                  onChange={e => set('picked_by_mobile', e.target.value.replace(/\D/g, ''))} />
              </Field>
            </>
          ) : (
            <Field label="Returning">
              <select className={inputCls()} value={form.return_time} onChange={e => set('return_time', e.target.value)}>
                <option>Not returning today</option>
                <option>Returning after 1 hour</option>
                <option>Returning after 2 hours</option>
                <option>Returning after lunch</option>
              </select>
            </Field>
          )}

          <Field label="Approved by">
            <input className={inputCls()} value={form.approved_by} onChange={e => set('approved_by', e.target.value)} maxLength={120} placeholder="Principal / In-charge name" />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Remarks">
              <input className={inputCls()} value={form.remarks} onChange={e => set('remarks', e.target.value)} maxLength={1000} />
            </Field>
          </div>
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
            <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save & Generate Gate Pass'}
          </button>
          <button type="button" onClick={() => { setForm(emptyForm()); setErrors({}); setMessage(null); }}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition cursor-pointer">
            <RotateCcw className="w-4 h-4" /> Reset
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-3 p-4 border-b border-slate-100">
          <h2 className="text-sm font-bold text-[#0f1d3a] mr-auto">Half day register <span className="ml-1 text-xs font-semibold text-slate-400">{list.length} passes</span></h2>
          <input type="date" max={today()} value={date} onChange={e => setDate(e.target.value || today())} aria-label="Date"
            className="h-9 px-3 rounded-lg border border-slate-200 text-sm outline-none focus:border-[#0060e0]" />
          <select value={filterType} onChange={e => setFilterType(e.target.value as '' | PersonType)} aria-label="Type"
            className="h-9 px-3 rounded-lg border border-slate-200 text-sm outline-none focus:border-[#0060e0]">
            <option value="">Students & staff</option>
            <option value="STUDENT">Students</option>
            <option value="STAFF">Teachers / staff</option>
          </select>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or pass no."
              className="h-9 w-56 pl-9 pr-3 rounded-lg border border-slate-200 text-sm outline-none focus:border-[#0060e0]" />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Pass No.</th>
                <th className="px-4 py-2.5">Name</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Reason</th>
                <th className="px-4 py-2.5">Picked up by / Returning</th>
                <th className="px-4 py-2.5">Time out</th>
                <th className="px-4 py-2.5"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
              ) : listError ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-red-600">{listError}</td></tr>
              ) : list.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No half day entries for this day.</td></tr>
              ) : list.map(h => (
                <tr key={h.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-2.5 font-semibold text-[#0060e0] whitespace-nowrap">{h.pass_no}</td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-900">{h.person_name}</div>
                    <div className="text-xs text-slate-500">{[h.ref_no, h.class_or_designation].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${h.person_type === 'STUDENT' ? 'bg-blue-50 text-blue-700' : 'bg-violet-50 text-violet-700'}`}>
                      {h.person_type === 'STUDENT' ? 'Student' : 'Staff'}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">{h.reason}</td>
                  <td className="px-4 py-2.5 text-slate-700">
                    {h.person_type === 'STUDENT' ? `${h.picked_by_name ?? ''}${h.picked_by_relation ? ` (${h.picked_by_relation})` : ''}` : h.return_time ?? '—'}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">{fmtTime(h.leave_at)}</td>
                  <td className="px-4 py-2.5 text-right">
                    <button type="button" onClick={() => setPrintPass(h)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
                      <Printer className="w-3 h-3" /> Print
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {printPass && (
        <>
          {/* While the pass is open, printing shows only the pass (portrait A4, two copies). */}
          <style>{`
            @media print {
              @page { size: A4 portrait; margin: 10mm; }
              body * { visibility: hidden !important; }
              .gatepass-print, .gatepass-print * { visibility: visible !important; }
              .gatepass-print { position: fixed; inset: 0; padding: 0; }
            }
          `}</style>
          <div role="dialog" aria-label="Gate pass" className="fixed inset-0 z-50 bg-slate-900/60 flex items-start justify-center p-4 overflow-y-auto">
            <div className="bg-white rounded-xl w-full max-w-3xl my-4">
              <div className="no-print flex items-center justify-between px-4 py-3 border-b border-slate-100">
                <span className="text-sm font-bold text-[#0f1d3a]">Gate Pass {printPass.pass_no}</span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#0060e0] hover:bg-[#004fba] text-white text-sm font-semibold cursor-pointer">
                    <Printer className="w-4 h-4" /> Print
                  </button>
                  <button type="button" onClick={() => setPrintPass(null)} aria-label="Close"
                    className="p-2 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
                </div>
              </div>
              <div className="gatepass-print p-4 space-y-4">
                <GatePass pass={printPass} copy="Office Copy" school={school} />
                <div className="border-t-2 border-dashed border-slate-400 relative">
                  <span className="absolute left-1/2 -translate-x-1/2 -top-2.5 bg-white px-2 text-[10px] text-slate-500">Cut here</span>
                </div>
                <GatePass pass={printPass} copy="Gate Copy" school={school} />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
