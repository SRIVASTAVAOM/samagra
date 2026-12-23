'use client';

import React from 'react';
import { Printer } from 'lucide-react';
import PrintSheets, { PrintHead } from '@/components/common/PrintSheets';
import { useTenant } from '@/context/TenantContext';
import { DAY_NAMES, lessonTeachers } from '@/lib/timetableEngine';
import { btnPrimary, card, lessonLabel, TabProps, time12 } from './shared';

export default function PrintTab({ doc, school, names }: TabProps) {
  const { branding } = useTenant();
  const head = { name: branding?.name ?? '', logoUrl: branding?.logoUrl ?? '', address: branding?.address ?? '' };
  const s = doc.setup, byId = new Map(doc.lessons.map((l) => [l.id, l]));
  const [kind, setKind] = React.useState<'class' | 'teacher'>('class');
  const [off, setOff] = React.useState<Set<string>>(new Set());
  const [open, setOpen] = React.useState(false);
  const close = React.useCallback(() => setOpen(false), []);
  const all = kind === 'class' ? school.sections.filter((x) => doc.lessons.some((l) => l.sectionIds.includes(x.id))).map((x) => x.id)
    : [...new Set(doc.lessons.flatMap(lessonTeachers))].sort((a, b) => (names[a] ?? '').localeCompare(names[b] ?? ''));
  const chosen = all.filter((x) => !off.has(x));

  const sheet = (who: string) => {
    const mine = doc.placements.filter((p) => { const l = byId.get(p.lessonId); return !!l && (kind === 'class' ? l.sectionIds.includes(who) : lessonTeachers(l).includes(who)); });
    const n = new Set(mine.flatMap((p) => Array.from({ length: p.size }, (_, i) => `${p.day}-${p.period + i}`))).size;
    const ct = s.classTeachers[who];
    return (
      <section key={who} className="print-page">
        <PrintHead school={head} title={`${kind === 'class' ? 'Class Timetable' : 'Teacher Timetable'}: ${names[who]}`} sub={`Session ${school.year.label}${kind === 'class' ? (ct ? ` | Class teacher: ${names[ct]}` : '') : ` | ${n} periods a week`}`} />
        <table className="text-[11px]">
          <thead><tr><th>Day</th>{s.periods.map((p, i) => (
            <React.Fragment key={i}><th>{i + 1}<div className="whitespace-nowrap text-[9px] font-normal">{time12(p.start)} to {time12(p.end)}</div></th>{s.breaksAfter.includes(i + 1) && <th className="text-[9px]">Recess</th>}</React.Fragment>))}</tr></thead>
          <tbody>{s.days.map((d) => (
            <tr key={d}><th className="text-left">{DAY_NAMES[d]}</th>{s.periods.map((_, i) => {
              const here = mine.filter((x) => x.day === d && x.period <= i + 1 && i + 1 < x.period + x.size);
              return (
                <React.Fragment key={i}>
                  <td className="h-14 text-center">{here.map((x, k) => { const l = byId.get(x.lessonId)!; return (
                    <div key={k}><b>{kind === 'class' ? lessonLabel(l, names) : l.sectionIds.map((q) => names[q]).join(', ')}</b>
                      <div className="text-[10px]">{kind === 'class' ? lessonTeachers(l).map((t) => names[t]).join(', ') : [...new Set(l.parts.filter((q) => q.teacherId === who).map((q) => names[q.subjectId]))].join(', ')}</div></div>); })}</td>
                  {s.breaksAfter.includes(i + 1) && <td />}
                </React.Fragment>
              );
            })}</tr>
          ))}</tbody>
        </table>
      </section>
    );
  };

  return (
    <section className={`${card} p-5`}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5">{(['class', 'teacher'] as const).map((k) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setOff(new Set()); }} className={`h-8 rounded-md px-4 text-sm font-semibold cursor-pointer ${kind === k ? 'bg-white text-[#0f1d3a] shadow-sm' : 'text-slate-500'}`}>{k === 'class' ? 'Class-wise' : 'Teacher-wise'}</button>)}</div>
        <button type="button" className="text-sm font-semibold text-[#0060e0] hover:underline cursor-pointer" onClick={() => setOff(chosen.length ? new Set(all) : new Set())}>{chosen.length ? 'Clear all' : 'Choose all'}</button>
        <button type="button" className={`${btnPrimary} ml-auto`} disabled={!chosen.length || !doc.placements.length} onClick={() => setOpen(true)}><Printer className="h-4 w-4" /> Print {chosen.length} pages</button>
      </div>
      {!doc.placements.length && <p className="mt-3 text-sm text-slate-500">Generate the timetable first.</p>}
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">{all.map((x) => (
        <label key={x} className="flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" className="h-4 w-4" checked={!off.has(x)} onChange={() => setOff((o) => { const n = new Set(o); if (n.has(x)) n.delete(x); else n.add(x); return n; })} />{names[x]}</label>))}</div>
      {open && <PrintSheets title={`${chosen.length} timetables`} landscape onClose={close}>{chosen.map(sheet)}</PrintSheets>}
    </section>
  );
}
