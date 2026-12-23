'use client';

import React from 'react';
import type { Lesson, Level, Names, Placement, Setup } from '@/lib/timetableEngine';

export type Section = { id: string; class_id: string; name: string; class_name: string; section_name: string; is_active: boolean };
export type Subject = { id: string; name: string; code: string; is_active: boolean };
export type Teacher = { id: string; name: string; employee_code: string; is_active: boolean };
export type SchoolData = {
  year: { id: string; label: string };
  sections: Section[]; subjects: Subject[]; teachers: Teacher[];
  allocations: Array<{ section_id: string; subject_id: string; teacher_id: string }>;
  classTeachers: Array<{ section_id: string; teacher_id: string }>;
  current: Array<{ section_id: string; subject_id: string; teacher_id: string; periods: number }>;
};
export type Plan = { id: number; name: string; version: number; setup: Setup; lessons: Lesson[]; placements: Placement[]; published_at: string | null; published_version: number | null };
export type PlanListRow = { id: number; name: string; total_periods: number; placed_periods: number; hard_issues: number; version: number; published_at: string | null; published_version: number | null; updated_at: string; updated_by_name: string | null };
export type Doc = { name: string; setup: Setup; lessons: Lesson[]; placements: Placement[] };
/** Everything a tab needs: the timetable being edited and how to change it. */
export type TabProps = { doc: Doc; change: (fn: (d: Doc) => Doc) => void; school: SchoolData; names: Names };

export const inputCls = 'h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-[#0060e0] focus:ring-2 focus:ring-[#0060e0]/20';
export const btnPrimary = 'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-[#0060e0] hover:bg-[#004fba] disabled:opacity-60 text-white text-sm font-semibold transition cursor-pointer';
export const btnSecondary = 'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-700 text-sm font-semibold transition cursor-pointer';
export const card = 'rounded-xl border border-slate-200 bg-white';
export const th = 'px-3 py-2 text-left text-xs font-semibold text-slate-500';
export const td = 'px-3 py-2 text-sm text-slate-800';

export const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
export const newId = () => `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
export const time12 = (t: string) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

export type Msg = { type: 'ok' | 'err'; text: string } | null;
export function Notice({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return <div role="status" className={`rounded-lg border px-4 py-3 text-sm ${msg.type === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'}`}>{msg.text}</div>;
}

export function LevelPicker({ value, onChange, noMust, label }: { value: Level; onChange: (v: Level) => void; noMust?: boolean; label: string }) {
  const opts: Array<[Level, string]> = [['MUST', 'Must'], ['TRY', 'Try'], ['OFF', 'Off']];
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg bg-slate-100 p-0.5">
      {opts.filter(([k]) => !(noMust && k === 'MUST')).map(([k, text]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}
          className={`h-7 rounded-md px-3 text-xs font-semibold cursor-pointer ${value === k ? 'bg-white text-[#0f1d3a] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>{text}</button>
      ))}
    </div>
  );
}

export function NumberBox({ value, onChange, min, max, label, placeholder }: { value: number | null | undefined; onChange: (v: number | null) => void; min: number; max: number; label: string; placeholder?: string }) {
  return (
    <input type="number" aria-label={label} min={min} max={max} value={value ?? ''} placeholder={placeholder} className={`${inputCls} w-16`}
      onChange={(e) => { if (e.target.value === '') return onChange(null); const n = Math.round(Number(e.target.value)); if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n))); }} />
  );
}

/** Drops placed periods that no longer belong to the workload (row removed, or fewer periods). */
export function fitPlacements(lessons: Lesson[], placements: Placement[]): Placement[] {
  const left = new Map(lessons.map((l) => [l.id, l.perWeek]));
  return [...placements].sort((a, b) => Number(!!b.locked) - Number(!!a.locked)).filter((p) => {
    const n = left.get(p.lessonId) ?? 0;
    if (n < p.size) return false;
    left.set(p.lessonId, n - p.size);
    return true;
  });
}
export const withLessons = (d: Doc, lessons: Lesson[]): Doc => ({ ...d, lessons, placements: fitPlacements(lessons, d.placements) });
export const lessonLabel = (l: Lesson, names: Names) => [...new Set(l.parts.map((p) => names[p.subjectId] ?? '?'))].join(' / ');
