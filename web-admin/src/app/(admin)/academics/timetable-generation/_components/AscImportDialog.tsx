'use client';

import React from 'react';
import { X } from 'lucide-react';
import { AscData, readAscFile, sameKey } from '@/lib/ascImport';
import { dayLimit, Lesson, Placement } from '@/lib/timetableEngine';
import { btnPrimary, btnSecondary, errText, fitPlacements, inputCls, newId, TabProps } from './shared';

type Kind = 'classes' | 'teachers' | 'subjects';
const TITLES: Record<Kind, string> = { classes: 'Classes', teachers: 'Teachers', subjects: 'Subjects' };

/** Reads an aSc file in the browser and matches its names with the school's own classes, teachers and subjects. */
export default function AscImportDialog({ doc, change, school, onClose }: TabProps & { onClose: (note?: string) => void }) {
  const [data, setData] = React.useState<AscData | null>(null);
  const [map, setMap] = React.useState<Record<Kind, string[]>>({ classes: [], teachers: [], subjects: [] });
  const [error, setError] = React.useState('');
  const [places, setPlaces] = React.useState(true);
  const lists = {
    classes: school.sections.filter((x) => x.is_active).map((x) => ({ id: x.id, name: x.name })),
    teachers: school.teachers.filter((x) => x.is_active).map((x) => ({ id: x.id, name: x.name })),
    subjects: school.subjects.filter((x) => x.is_active).map((x) => ({ id: x.id, name: x.name })),
  };

  const read = async (file: File | undefined) => {
    if (!file) return;
    setError(''); setData(null);
    try {
      const d = await readAscFile(file);
      const match = (k: Kind) => d[k].map((n) => {
        const hit = lists[k].filter((x) => sameKey(x.name) === sameKey(n));
        return hit.length === 1 ? hit[0].id : ''; // two people with one name: the user decides
      });
      setMap({ classes: match('classes'), teachers: match('teachers'), subjects: match('subjects') });
      setData(d);
    } catch (e) { setError(errText(e, 'This file could not be read')); }
  };

  const ready = data ? data.lessons.filter((l) => l.classes.every((c) => map.classes[c]) && l.parts.every((p) => p.teacher !== null && map.teachers[p.teacher] && map.subjects[p.subject])) : [];

  const run = () => {
    if (!data || !ready.length) return;
    if (doc.lessons.length && !window.confirm('The present workload and timetable of this draft will be replaced. Continue?')) return;
    const lessons: Lesson[] = [], placements: Placement[] = [];
    let outside = 0;
    for (const l of ready) {
      const id = newId(), perDay = new Map<number, number>();
      for (const x of l.slots) perDay.set(x.day, (perDay.get(x.day) ?? 0) + x.size);
      const most = Math.min(8, Math.max(0, ...perDay.values()));
      const row: Lesson = {
        id, sectionIds: [...new Set(l.classes.map((c) => map.classes[c]))].slice(0, 12),
        parts: l.parts.slice(0, 10).map((p) => ({ subjectId: map.subjects[p.subject], teacherId: map.teachers[p.teacher!] })),
        perWeek: Math.min(48, l.perWeek), doubles: Math.min(24, l.doubles),
      };
      // aSc had this subject more often in a day than the usual limit: keep what the school chose
      lessons.push(most > dayLimit(doc.setup, row) ? { ...row, maxPerDay: most } : row);
      if (places) for (const s of l.slots) if (s.day <= 6 && s.period + s.size - 1 <= 8) placements.push({ lessonId: id, day: s.day, period: s.period, size: s.size }); else outside++;
    }
    change((d) => {
      const periods = [...d.setup.periods];
      while (periods.length < Math.min(8, data.periods)) {
        const [h, m] = periods[periods.length - 1].end.split(':').map(Number), e = h * 60 + m + 40;
        periods.push({ start: periods[periods.length - 1].end, end: `${String(Math.floor(e / 60)).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}` });
      }
      const ct = Object.fromEntries(Object.entries(data.classTeachers).map(([c, t]) => [map.classes[Number(c)], map.teachers[t]]).filter(([c, t]) => c && t));
      return { ...d, lessons, placements: fitPlacements(lessons, placements), setup: { ...d.setup, periods, classTeachers: { ...d.setup.classTeachers, ...ct } } };
    });
    const left = data.lessons.length - ready.length;
    onClose(`${lessons.length} rows imported from aSc.${left ? ` ${left} left out because a name was not matched.` : ''}${outside ? ` ${outside} periods outside 6 days and 8 periods were not placed.` : ''}`);
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Import from aSc" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="flex max-h-full w-full max-w-4xl flex-col rounded-xl bg-white">
        <div className="flex items-center border-b border-slate-200 px-5 py-3"><h2 className="mr-auto text-base font-bold text-[#0f1d3a]">Import from aSc Timetables</h2>
          <button type="button" aria-label="Close" className="rounded p-1.5 hover:bg-slate-100 cursor-pointer" onClick={() => onClose()}><X className="h-4 w-4" /></button></div>
        <div className="space-y-4 overflow-auto p-5">
          <div>
            <input type="file" accept=".roz,.xml" aria-label="aSc file" className="text-sm" onChange={(e) => void read(e.target.files?.[0])} />
            <p className="mt-1 text-xs text-slate-500">Choose the .roz file, or the XML file from aSc (File, Export, aSc Timetables XML). Conditions set in aSc and rooms are not imported.</p>
          </div>
          {error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
          {data && (
            <>
              <p className="text-sm text-slate-700">{data.lessons.length} rows, {data.lessons.reduce((n, l) => n + l.perWeek, 0)} periods found. <b>{ready.length}</b> rows are fully matched.</p>
              {data.warnings.map((w) => <p key={w} className="text-xs text-amber-700">{w}</p>)}
              {(['classes', 'teachers', 'subjects'] as Kind[]).map((k) => {
                const open = data[k].map((n, i) => ({ n, i })).filter((x) => !map[k][x.i]).length;
                return (
                  <details key={k} open={open > 0} className="rounded-lg border border-slate-200">
                    <summary className="cursor-pointer px-4 py-2 text-sm font-semibold">{TITLES[k]}: {data[k].length - open} of {data[k].length} matched</summary>
                    <div className="grid gap-2 border-t border-slate-100 p-4 sm:grid-cols-2">
                      {data[k].map((n, i) => (
                        <label key={i} className="flex items-center gap-2 text-sm"><span className="min-w-0 flex-1 truncate" title={n}>{n}</span>
                          <select className={`${inputCls} w-44 ${map[k][i] ? '' : 'border-amber-400'}`} value={map[k][i] ?? ''} onChange={(e) => setMap((m) => ({ ...m, [k]: m[k].map((q, j) => (j === i ? e.target.value : q)) }))}>
                            <option value="">Leave out</option>{lists[k].map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                          </select></label>
                      ))}
                    </div>
                  </details>
                );
              })}
              <label className="flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" className="h-4 w-4" checked={places} onChange={(e) => setPlaces(e.target.checked)} /> Also bring the finished timetable, not only the workload</label>
            </>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
          <button type="button" className={btnSecondary} onClick={() => onClose()}>Cancel</button>
          <button type="button" className={btnPrimary} disabled={!ready.length} onClick={run}>Import {ready.length || ''} rows</button>
        </div>
      </div>
    </div>
  );
}
