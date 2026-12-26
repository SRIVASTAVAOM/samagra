'use client';

/** Extra staff details: form fields (add / edit), read-only view, and the bulk upload result. */
import React from 'react';
import { AlertCircle, CheckCircle2, IdCard } from 'lucide-react';

export interface StaffExtra {
  father_husband_name: string;
  date_of_birth: string;
  marital_status: string;
  category: string;
  emergency_phone: string;
  address: string;
  staff_type: string;
  experience_years: string;
  aadhaar_no: string;
  pan_no: string;
  uan_no: string;
  esi_no: string;
}

export const emptyStaffExtra: StaffExtra = {
  father_husband_name: '', date_of_birth: '', marital_status: '', category: '', emergency_phone: '', address: '',
  staff_type: '', experience_years: '', aadhaar_no: '', pan_no: '', uan_no: '', esi_no: '',
};

type Stored = { [K in keyof StaffExtra]?: string | number | null };

export function staffExtraOf(staff: Stored): StaffExtra {
  const out = { ...emptyStaffExtra };
  for (const k of Object.keys(out) as (keyof StaffExtra)[]) out[k] = staff[k] === null || staff[k] === undefined ? '' : String(staff[k]);
  return out;
}

type Field = {
  key: keyof StaffExtra;
  label: string;
  type?: 'date' | 'tel';
  placeholder?: string;
  options?: [string, string][];
  digitsOnly?: boolean;
  max?: number;
};

const FIELDS: Field[] = [
  { key: 'father_husband_name', label: 'Father / Husband Name', max: 150 },
  { key: 'date_of_birth', label: 'Date of Birth', type: 'date' },
  { key: 'marital_status', label: 'Marital Status', options: [['SINGLE', 'Single'], ['MARRIED', 'Married'], ['DIVORCED', 'Divorced'], ['WIDOWED', 'Widowed']] },
  { key: 'category', label: 'Category', options: [['GEN', 'GEN'], ['OBC', 'OBC'], ['SC', 'SC'], ['ST', 'ST'], ['EWS', 'EWS'], ['OTHER', 'Other']] },
  { key: 'emergency_phone', label: 'Emergency Phone', type: 'tel', max: 32 },
  { key: 'staff_type', label: 'Staff Type', options: [['TEACHING', 'Teaching'], ['NON_TEACHING', 'Non-teaching']] },
  { key: 'experience_years', label: 'Experience (years)', placeholder: 'e.g. 5', max: 4 },
  { key: 'aadhaar_no', label: 'Aadhaar Number', placeholder: '12 digits', digitsOnly: true, max: 12 },
  { key: 'pan_no', label: 'PAN Number', placeholder: 'ABCDE1234F', max: 10 },
  { key: 'uan_no', label: 'PF / UAN Number', placeholder: '12 digits', digitsOnly: true, max: 12 },
  { key: 'esi_no', label: 'ESI Number', placeholder: '10 or 17 digits', digitsOnly: true, max: 17 },
];

const inputCls = 'w-full text-sm px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 text-slate-800';

type FieldsProps = { value: StaffExtra; onChange: (patch: Partial<StaffExtra>) => void };

export function StaffExtraFields({ value, onChange }: FieldsProps) {
  return (
    <div className="pt-4 border-t border-slate-200 space-y-3">
      <h4 className="text-xs font-bold text-slate-700">More Details (optional)</h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <StaffExtraInputs value={value} onChange={onChange} />
      </div>
      <p className="text-[11px] text-slate-500">Bank account and IFSC are added from Edit Staff or Staff → Payroll.</p>
    </div>
  );
}

/** The inputs only, to be placed in a two-column grid; `only` picks some of them. */
export function StaffExtraInputs({ value, onChange, only }: FieldsProps & { only?: (keyof StaffExtra)[] }) {
  const id = React.useId();
  return (
    <>
        {FIELDS.filter((f) => !only || only.includes(f.key)).map((f) => (
          <div key={f.key}>
            <label htmlFor={`${id}-${f.key}`} className="block text-xs font-semibold text-slate-700 mb-1">{f.label}</label>
            {f.options ? (
              <select id={`${id}-${f.key}`} value={value[f.key]} onChange={(e) => onChange({ [f.key]: e.target.value })} className={inputCls}>
                <option value="">-- Select --</option>
                {f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            ) : (
              <input
                id={`${id}-${f.key}`}
                type={f.type ?? 'text'}
                inputMode={f.digitsOnly ? 'numeric' : undefined}
                autoComplete="off"
                placeholder={f.placeholder}
                value={value[f.key]}
                onChange={(e) => {
                  let v = e.target.value;
                  if (f.digitsOnly) v = v.replace(/\D/g, '');
                  if (f.key === 'pan_no') v = v.toUpperCase().replace(/\s/g, '');
                  onChange({ [f.key]: f.max ? v.slice(0, f.max) : v });
                }}
                className={inputCls}
              />
            )}
          </div>
        ))}
        {(!only || only.includes('address')) && <div className="sm:col-span-2">
          <label htmlFor={`${id}-address`} className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
          <textarea id={`${id}-address`} rows={2} maxLength={500} value={value.address} onChange={(e) => onChange({ address: e.target.value })} className={inputCls} />
        </div>}
    </>
  );
}

export function StaffExtraView({ staff }: { staff: Stored }) {
  const extra = staffExtraOf(staff);
  const shown: { label: string; text: string }[] = [
    // Emergency phone is already shown in the contact section
    ...FIELDS.filter((f) => f.key !== 'emergency_phone').map((f) => ({
      label: f.label,
      text: f.options?.find(([v]) => v === extra[f.key])?.[1] ?? extra[f.key],
    })),
    { label: 'Address', text: extra.address },
  ];
  return (
    <div>
      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5 flex items-center gap-1.5">
        <IdCard className="w-3.5 h-3.5 text-slate-400" />
        More Details
      </h4>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {shown.map((s) => (
          <div key={s.label} className={`bg-slate-50 p-3 rounded-xl border border-slate-200 ${s.label === 'Address' ? 'col-span-2 sm:col-span-3' : ''}`}>
            <p className="text-[11px] text-slate-500">{s.label}</p>
            <p className="text-sm font-semibold text-slate-800 mt-0.5 break-words">{s.text || '—'}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

interface RowNote { row: number; employee_code: string; name: string; message: string }
export interface StaffUploadResultData { total: number; created: number; skipped: number; skippedRows?: RowNote[]; warnings?: RowNote[] }

function Notes({ title, notes, cls }: { title: string; notes: RowNote[]; cls: string }) {
  if (!notes.length) return null;
  return (
    <div className={`p-3 rounded-xl border text-xs ${cls}`}>
      <p className="font-bold mb-1.5">{title} ({notes.length})</p>
      <ul className="space-y-1 max-h-48 overflow-y-auto">
        {notes.map((n, i) => (
          <li key={i}>
            <strong>Line {n.row}</strong>{n.employee_code || n.name ? ` · ${[n.employee_code, n.name].filter(Boolean).join(' ')}` : ''}: {n.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function StaffUploadResult({ result }: { result: StaffUploadResultData }) {
  const some = result.created > 0;
  return (
    <div className="space-y-2">
      <div className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${some ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
        {some ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />}
        <span><strong>{result.created}</strong> of {result.total} staff added{result.skipped ? <>, <strong>{result.skipped}</strong> not added</> : null}.</span>
      </div>
      <Notes title="Not added" notes={result.skippedRows ?? []} cls="bg-rose-50 border-rose-200 text-rose-900" />
      <Notes title="Added, but please check" notes={result.warnings ?? []} cls="bg-amber-50 border-amber-200 text-amber-900" />
    </div>
  );
}
