'use client';

/** Edit Staff: the class, subject and bank sections. */
import React from 'react';
import { Plus, X } from 'lucide-react';
import { apiRequest } from '@/lib/api';

export interface AssignedSection { class_id: string; section_id: string; class_name: string; section_name: string }
export interface AssignedSubject extends AssignedSection { subject_id: string; subject_name: string }

/** Loaded when the window opens; the staff list does not carry these details. */
export interface StaffEditDetails {
  bank_account_no: string | null;
  bank_ifsc: string | null;
  class_teacher_of: AssignedSection[];
  subjects_taught: AssignedSubject[];
}

export const loadStaffEditDetails = (staffId: string) =>
  apiRequest<StaffEditDetails>(`/admin/staff/${encodeURIComponent(staffId)}/edit-details`);

interface Option { id: string; name: string }
export interface ClassOption extends Option { sections: Option[] }

export const inputCls = 'w-full text-sm px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 text-slate-800 disabled:opacity-50';
export const labelCls = 'block text-xs font-semibold text-slate-700 mb-1';

export function FormSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="pt-4 border-t border-slate-200 space-y-3">
      <h4 className="text-sm font-bold text-slate-800">{title}</h4>
      {children}
    </section>
  );
}

function Chips({ items, empty, onRemove }: { items: { key: string; text: string }[]; empty: string; onRemove: (index: number) => void }) {
  if (!items.length) return <p className="text-xs text-slate-500">{empty}</p>;
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((x, i) => (
        <li key={x.key} className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-xs font-semibold text-slate-800">
          {x.text}
          <button type="button" onClick={() => onRemove(i)} aria-label={`Remove ${x.text}`} className="p-0.5 rounded hover:bg-indigo-100 text-slate-500 hover:text-rose-700">
            <X className="w-3.5 h-3.5" />
          </button>
        </li>
      ))}
    </ul>
  );
}

const sameSection = (a: AssignedSection, b: AssignedSection) => a.class_id === b.class_id && a.section_id === b.section_id;

export function ClassAndSubjects({ value, onChange, classes, subjects, onPending }: {
  value: StaffEditDetails;
  onChange: (patch: Partial<StaffEditDetails>) => void;
  classes: ClassOption[];
  subjects: Option[];
  /** true while a class is chosen but not added yet, so that it is not lost on save */
  onPending: (pending: boolean) => void;
}) {
  const id = React.useId();
  const [classId, setClassId] = React.useState('');
  const [sectionId, setSectionId] = React.useState('');
  const [subjectId, setSubjectId] = React.useState('');
  const [teacher, setTeacher] = React.useState(false);

  const cls = classes.find((c) => c.id === classId);
  const sec = cls?.sections.find((s) => s.id === sectionId);
  const sub = subjects.find((s) => s.id === subjectId);
  const ready = Boolean(cls && sec && (sub || teacher));
  const pending = Boolean(classId || subjectId || teacher);
  React.useEffect(() => { onPending(pending); }, [pending, onPending]);

  const add = () => {
    if (!cls || !sec) return;
    const at: AssignedSection = { class_id: cls.id, section_id: sec.id, class_name: cls.name, section_name: sec.name };
    const patch: Partial<StaffEditDetails> = {};
    if (teacher && !value.class_teacher_of.some((r) => sameSection(r, at))) patch.class_teacher_of = [...value.class_teacher_of, at];
    if (sub && !value.subjects_taught.some((r) => sameSection(r, at) && r.subject_id === sub.id)) {
      patch.subjects_taught = [...value.subjects_taught, { ...at, subject_id: sub.id, subject_name: sub.name }];
    }
    onChange(patch);
    setClassId(''); setSectionId(''); setSubjectId(''); setTeacher(false);
  };

  return (
    <FormSection title="Class and Subjects">
      <div>
        <p className={labelCls}>Class teacher of</p>
        <Chips
          empty="Not a class teacher"
          items={value.class_teacher_of.map((r) => ({ key: `${r.class_id}${r.section_id}`, text: `${r.class_name} - ${r.section_name}` }))}
          onRemove={(i) => onChange({ class_teacher_of: value.class_teacher_of.filter((_, n) => n !== i) })}
        />
      </div>
      <div>
        <p className={labelCls}>Subjects taught</p>
        <Chips
          empty="No subject assigned"
          items={value.subjects_taught.map((r) => ({ key: `${r.class_id}${r.section_id}${r.subject_id}`, text: `${r.class_name} - ${r.section_name}: ${r.subject_name}` }))}
          onRemove={(i) => onChange({ subjects_taught: value.subjects_taught.filter((_, n) => n !== i) })}
        />
      </div>
      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor={`${id}-class`} className={labelCls}>Class</label>
            <select id={`${id}-class`} value={classId} onChange={(e) => { setClassId(e.target.value); setSectionId(''); }} className={`${inputCls} bg-white`}>
              <option value="">-- Select --</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-section`} className={labelCls}>Section</label>
            <select id={`${id}-section`} value={sectionId} disabled={!cls} onChange={(e) => setSectionId(e.target.value)} className={`${inputCls} bg-white`}>
              <option value="">-- Select --</option>
              {cls?.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-subject`} className={labelCls}>Subject</label>
            <select id={`${id}-subject`} value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className={`${inputCls} bg-white`}>
              <option value="">-- No subject --</option>
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
            <input type="checkbox" checked={teacher} onChange={(e) => setTeacher(e.target.checked)} className="w-4 h-4" />
            Class teacher of this section
          </label>
          <button type="button" disabled={!ready} onClick={add} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition disabled:opacity-50">
            <Plus className="w-3.5 h-3.5" /> Add
          </button>
        </div>
      </div>
    </FormSection>
  );
}

export function BankDetails({ value, onChange }: { value: StaffEditDetails; onChange: (patch: Partial<StaffEditDetails>) => void }) {
  const id = React.useId();
  return (
    <FormSection title="Bank Details">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor={`${id}-account`} className={labelCls}>Bank Account Number</label>
          <input id={`${id}-account`} type="text" inputMode="numeric" autoComplete="off" maxLength={20} value={value.bank_account_no ?? ''}
            onChange={(e) => onChange({ bank_account_no: e.target.value.replace(/\D/g, '') })} className={inputCls} />
        </div>
        <div>
          <label htmlFor={`${id}-ifsc`} className={labelCls}>IFSC Code</label>
          <input id={`${id}-ifsc`} type="text" autoComplete="off" maxLength={11} placeholder="SBIN0001234" value={value.bank_ifsc ?? ''}
            onChange={(e) => onChange({ bank_ifsc: e.target.value.toUpperCase().replace(/\s/g, '') })} className={inputCls} />
        </div>
      </div>
      <p className="text-[11px] text-slate-500">Payroll uses the same details. Every change is saved in the Payroll activity log.</p>
    </FormSection>
  );
}
