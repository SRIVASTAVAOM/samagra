'use client';

import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { DAY_NAMES, lastPeriod, lessonTeachers, Level, Setup, TeacherRule } from '@/lib/timetableEngine';
import { btnSecondary, card, inputCls, LevelPicker, newId, NumberBox, TabProps, td, th } from './shared';

type RuleKey = keyof Setup['rules'];
const RULES: Array<{ key: RuleKey; title: string; hint: string; unit?: string; noMust?: boolean }> = [
  { key: 'teacherMaxDay', title: 'Most periods a day for a teacher', hint: 'You can set another number for one teacher below.', unit: 'periods' },
  { key: 'teacherMaxRun', title: 'Most periods in a row for a teacher', hint: 'Recess counts as a rest.', unit: 'periods' },
  { key: 'classTeacherFirst', title: 'Class teacher takes period 1', hint: 'On as many days as the class teacher has periods with the class.' },
  { key: 'teacherOff', title: 'Teacher not available', hint: 'Mark the times in the teacher list below.' },
  { key: 'subjectDay', title: 'Spread a subject over the week', hint: 'Not more often in a day than needed, or than "Max a day" in Workload.' },
  { key: 'doubles', title: 'Keep double periods together', hint: 'Never across the recess. With "Try" a double is cut when it does not fit.' },
  { key: 'subjectPeriods', title: 'Subject only in chosen periods', hint: 'e.g. Maths in 1 to 4, Games in 7 and 8. Choose below.' },
  { key: 'rooms', title: 'Labs and rooms', hint: 'Not more classes at a time than there are rooms.' },
  { key: 'teacherGaps', title: 'Few empty periods between a teacher’s classes', hint: '', noMust: true },
];

export default function RulesTab({ doc, change, school, names }: TabProps) {
  const s = doc.setup, n = s.periods.length;
  const set = (fn: (s: Setup) => Setup) => change((d) => ({ ...d, setup: fn(d.setup) }));
  const setLevel = (k: RuleKey, level: Level) => set((x) => ({ ...x, rules: { ...x.rules, [k]: { ...x.rules[k], level } } }));
  const setTeacher = (id: string, r: Partial<TeacherRule>) => set((x) => {
    const next = { ...x.teachers[id], ...r }, teachers = { ...x.teachers };
    if (!next.maxDay && !next.maxRun && !next.off?.length) delete teachers[id]; else teachers[id] = next;
    return { ...x, teachers };
  });
  const [open, setOpen] = React.useState<string | null>(null);

  const load = new Map<string, number>();
  for (const l of doc.lessons) for (const t of lessonTeachers(l)) load.set(t, (load.get(t) ?? 0) + l.perWeek);
  const teachers = [...load.keys()].sort((a, b) => (names[a] ?? '').localeCompare(names[b] ?? ''));
  const subjects = [...new Set(doc.lessons.flatMap((l) => l.parts.map((p) => p.subjectId)))].sort((a, b) => (names[a] ?? '').localeCompare(names[b] ?? ''));
  const used = new Set(doc.lessons.flatMap((l) => l.sectionIds));
  const sections = school.sections.filter((x) => used.has(x.id));

  return (
    <div className="space-y-5">
      <section className={`${card} divide-y divide-slate-100`}>
        <div className="px-5 py-3 text-xs text-slate-500"><b className="text-slate-700">Must</b>: never broken. <b className="text-slate-700">Try</b>: kept wherever possible.</div>
        {RULES.map((r) => {
          const v = s.rules[r.key] as { level: Level; value?: number };
          return (
            <div key={r.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
              <div className="min-w-[240px] flex-1"><div className="text-sm font-semibold text-slate-800">{r.title}</div>{r.hint && <div className="text-xs text-slate-500">{r.hint}</div>}</div>
              {r.unit && v.level !== 'OFF' && <NumberBox label={r.title} min={1} max={8} value={v.value} onChange={(q) => q && set((x) => ({ ...x, rules: { ...x.rules, [r.key]: { ...x.rules[r.key], value: q } } }))} />}
              <LevelPicker label={r.title} value={v.level} noMust={r.noMust} onChange={(l) => setLevel(r.key, l)} />
            </div>
          );
        })}
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <section className={card}>
          <h2 className="px-5 pt-4 text-sm font-bold text-[#0f1d3a]">Teachers</h2>
          <div className="max-h-[560px] overflow-auto p-2">
            <table className="w-full">
              <thead><tr><th className={th}>Teacher</th><th className={th}>Periods a week</th><th className={th}>Max a day</th><th className={th}>Max in a row</th><th className={th}>Not available</th></tr></thead>
              <tbody>
                {teachers.map((t) => {
                  const r = s.teachers[t] ?? {}, off = r.off ?? [];
                  return (
                    <React.Fragment key={t}>
                      <tr className="border-t border-slate-100">
                        <td className={td}>{names[t]}</td><td className={td}>{load.get(t)}</td>
                        <td className={td}><NumberBox label={`Max a day for ${names[t]}`} min={1} max={8} value={r.maxDay} placeholder={String(s.rules.teacherMaxDay.value)} onChange={(v) => setTeacher(t, { maxDay: v })} /></td>
                        <td className={td}><NumberBox label={`Max in a row for ${names[t]}`} min={1} max={8} value={r.maxRun} placeholder={String(s.rules.teacherMaxRun.value)} onChange={(v) => setTeacher(t, { maxRun: v })} /></td>
                        <td className={td}><button type="button" aria-expanded={open === t} className="text-sm font-semibold text-[#0060e0] hover:underline cursor-pointer" onClick={() => setOpen(open === t ? null : t)}>{off.length ? `${off.length} periods` : 'Set'}</button></td>
                      </tr>
                      {open === t && (
                        <tr><td colSpan={5} className="bg-slate-50 px-3 py-3">
                          <p className="mb-2 text-xs text-slate-500">Click a period, or a day, in which {names[t]} cannot take a class.</p>
                          <table>
                            <tbody>{s.days.map((d) => {
                              const keys = Array.from({ length: Math.min(n, s.dayPeriods[d] ?? 99) }, (_, i) => `${d}-${i + 1}`);
                              const all = keys.every((k) => off.includes(k));
                              return (
                                <tr key={d}>
                                  <td className="pr-3"><button type="button" className="text-xs font-semibold text-slate-600 hover:underline cursor-pointer" onClick={() => setTeacher(t, { off: all ? off.filter((k) => !keys.includes(k)) : [...new Set([...off, ...keys])] })}>{DAY_NAMES[d]}</button></td>
                                  {keys.map((k, i) => {
                                    const x = off.includes(k);
                                    return <td key={k} className="p-0.5"><button type="button" aria-pressed={x} aria-label={`${DAY_NAMES[d]} period ${i + 1} not available`} onClick={() => setTeacher(t, { off: x ? off.filter((q) => q !== k) : [...off, k] })}
                                      className={`h-7 w-8 rounded border text-xs cursor-pointer ${x ? 'border-red-300 bg-red-100 text-red-700' : 'border-slate-200 bg-white text-slate-600'}`}>{i + 1}</button></td>;
                                  })}
                                </tr>
                              );
                            })}</tbody>
                          </table>
                        </td></tr>
                      )}
                    </React.Fragment>
                  );
                })}
                {!teachers.length && <tr><td colSpan={5} className={`${td} text-slate-500`}>Teachers appear here after you enter the workload.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <div className="space-y-5">
          <section className={card}>
            <h2 className="px-5 pt-4 text-sm font-bold text-[#0f1d3a]">Class teachers</h2>
            <div className="grid max-h-72 gap-2 overflow-auto p-4 sm:grid-cols-2">
              {sections.map((x) => {
                const here = new Set(doc.lessons.filter((l) => l.sectionIds.includes(x.id)).flatMap(lessonTeachers));
                const cur = s.classTeachers[x.id];
                if (cur) here.add(cur);
                return (
                  <label key={x.id} className="flex items-center gap-2 text-sm"><span className="w-20 shrink-0">{x.name}</span>
                    <select className={`${inputCls} min-w-0 flex-1`} value={cur ?? ''} onChange={(e) => set((q) => { const c = { ...q.classTeachers }; if (e.target.value) c[x.id] = e.target.value; else delete c[x.id]; return { ...q, classTeachers: c }; })}>
                      <option value="">None</option>{[...here].map((t) => <option key={t} value={t}>{names[t]}</option>)}
                    </select></label>
                );
              })}
              {!sections.length && <p className="text-sm text-slate-500">Enter the workload first.</p>}
            </div>
          </section>

          <section className={card}>
            <h2 className="px-5 pt-4 text-sm font-bold text-[#0f1d3a]">Labs and rooms</h2>
            <p className="px-5 text-xs text-slate-500">Only rooms that can run short. Then choose the room in Workload.</p>
            <div className="space-y-2 p-4">
              {s.rooms.map((r) => (
                <div key={r.id} className="flex items-center gap-2">
                  <input aria-label="Room name" className={`${inputCls} flex-1`} maxLength={50} value={r.name} onChange={(e) => set((x) => ({ ...x, rooms: x.rooms.map((q) => (q.id === r.id ? { ...q, name: e.target.value } : q)) }))} />
                  <span className="text-xs text-slate-500">How many</span>
                  <NumberBox label={`How many ${r.name}`} min={1} max={50} value={r.count} onChange={(v) => v && set((x) => ({ ...x, rooms: x.rooms.map((q) => (q.id === r.id ? { ...q, count: v } : q)) }))} />
                  <button type="button" aria-label={`Remove ${r.name}`} className="rounded p-1 text-slate-400 hover:text-red-600 cursor-pointer" onClick={() => change((d) => ({
                    ...d, setup: { ...d.setup, rooms: d.setup.rooms.filter((q) => q.id !== r.id) },
                    lessons: d.lessons.map((l) => (l.parts.some((p) => p.roomId === r.id) ? { ...l, parts: l.parts.map((p) => (p.roomId === r.id ? { ...p, roomId: null } : p)) } : l)),
                  }))}><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
              <button type="button" className={`${btnSecondary} h-9`} onClick={() => set((x) => ({ ...x, rooms: [...x.rooms, { id: newId(), name: `Room ${x.rooms.length + 1}`, count: 1 }] }))}><Plus className="h-4 w-4" /> Add room</button>
            </div>
          </section>

          <section className={card}>
            <h2 className="px-5 pt-4 text-sm font-bold text-[#0f1d3a]">Periods for a subject</h2>
            <p className="px-5 text-xs text-slate-500">Nothing marked means any period.</p>
            <div className="max-h-72 space-y-1 overflow-auto p-4">
              {subjects.map((q) => {
                const on = s.subjects[q]?.periods ?? [];
                return (
                  <div key={q} className="flex items-center gap-1"><span className="min-w-0 flex-1 truncate text-sm">{names[q]}</span>
                    {s.periods.map((_, i) => {
                      const x = on.includes(i + 1);
                      return <button key={i} type="button" aria-pressed={x} aria-label={`${names[q]} in period ${i + 1}`} className={`h-7 w-7 rounded border text-xs cursor-pointer ${x ? 'border-[#0060e0] bg-[#eaf4ff] font-semibold text-[#0060e0]' : 'border-slate-200 text-slate-500'}`}
                        onClick={() => set((z) => { const p = x ? on.filter((k) => k !== i + 1) : [...on, i + 1].sort(); const c = { ...z.subjects }; if (p.length) c[q] = { periods: p }; else delete c[q]; return { ...z, subjects: c }; })}>{i + 1}</button>;
                    })}
                  </div>
                );
              })}
              {!subjects.length && <p className="text-sm text-slate-500">Enter the workload first.</p>}
            </div>
          </section>
        </div>
      </div>
      {sections.some((x) => s.days.some((d) => lastPeriod(s, x.id, d) < 1)) && <p className="text-sm text-red-600">A class has a day without periods.</p>}
    </div>
  );
}
