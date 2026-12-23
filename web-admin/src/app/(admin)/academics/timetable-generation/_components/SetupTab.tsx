'use client';

import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { DAY_NAMES, Setup } from '@/lib/timetableEngine';
import { btnSecondary, card, inputCls, NumberBox, TabProps, td, th } from './shared';

const mins = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const clock = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

/** Working days, period times, recess, short days and classes with fewer periods. */
export default function SetupTab({ doc, change, school }: TabProps) {
  const s = doc.setup;
  const set = (fn: (s: Setup) => Setup) => change((d) => ({ ...d, setup: fn(d.setup) }));
  const n = s.periods.length;
  const used = new Set(doc.lessons.flatMap((l) => l.sectionIds));
  const [quick, setQuick] = React.useState({ start: '08:00', len: 45, recessAfter: 4, recess: 20 });
  const fill = () => set((x) => {
    let m = mins(quick.start);
    const periods = x.periods.map((_, i) => { const p = { start: clock(m), end: clock(m + quick.len) }; m += quick.len + (quick.recess && i + 1 === quick.recessAfter ? quick.recess : 0); return p; });
    return { ...x, periods, breaksAfter: quick.recess && quick.recessAfter < x.periods.length ? [quick.recessAfter] : [] };
  });
  const removeLast = () => set((x) => {
    const k = x.periods.length - 1;
    const cut = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).filter(([, v]) => v < k));
    return { ...x, periods: x.periods.slice(0, k), breaksAfter: x.breaksAfter.filter((b) => b < k), dayPeriods: cut(x.dayPeriods), sectionPeriods: cut(x.sectionPeriods) };
  });

  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <section className={`${card} p-5`}>
        <h2 className="text-sm font-bold text-[#0f1d3a]">Working days</h2>
        <p className="mt-0.5 text-xs text-slate-500">Set fewer periods for a short day, e.g. Saturday.</p>
        <div className="mt-3 space-y-2">
          {[1, 2, 3, 4, 5, 6].map((d) => {
            const on = s.days.includes(d);
            return (
              <div key={d} className="flex h-9 items-center gap-4">
                <label className="flex w-36 items-center gap-2 text-sm text-slate-800 cursor-pointer">
                  <input type="checkbox" className="h-4 w-4" checked={on} disabled={on && s.days.length === 1}
                    onChange={() => set((x) => ({ ...x, days: on ? x.days.filter((q) => q !== d) : [...x.days, d].sort() }))} /> {DAY_NAMES[d]}
                </label>
                {on && <label className="flex items-center gap-2 text-xs text-slate-500">Periods
                  <NumberBox label={`Periods on ${DAY_NAMES[d]}`} min={1} max={n} value={s.dayPeriods[d] ?? null} placeholder={String(n)}
                    onChange={(v) => set((x) => { const p = { ...x.dayPeriods }; if (!v || v >= n) delete p[d]; else p[d] = v; return { ...x, dayPeriods: p }; })} /></label>}
              </div>
            );
          })}
        </div>
      </section>

      <section className={`${card} p-5`}>
        <h2 className="text-sm font-bold text-[#0f1d3a]">Periods and recess</h2>
        <div className="mt-3 flex flex-wrap items-end gap-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          <label>First period<input type="time" className={`${inputCls} mt-1 block`} value={quick.start} onChange={(e) => e.target.value && setQuick({ ...quick, start: e.target.value })} /></label>
          <label>Minutes<span className="mt-1 block"><NumberBox label="Minutes in a period" min={10} max={120} value={quick.len} onChange={(v) => setQuick({ ...quick, len: v ?? 40 })} /></span></label>
          <label>Recess after<span className="mt-1 block"><NumberBox label="Recess after period" min={1} max={7} value={quick.recessAfter} onChange={(v) => setQuick({ ...quick, recessAfter: v ?? 4 })} /></span></label>
          <label>Recess minutes<span className="mt-1 block"><NumberBox label="Recess minutes" min={0} max={90} value={quick.recess} onChange={(v) => setQuick({ ...quick, recess: v ?? 0 })} /></span></label>
          <button type="button" className={`${btnSecondary} h-9`} onClick={fill}>Fill times</button>
        </div>
        <table className="mt-3 w-full">
          <thead><tr><th className={th}>Period</th><th className={th}>Starts</th><th className={th}>Ends</th><th className={th}>Recess after</th><th /></tr></thead>
          <tbody>
            {s.periods.map((p, i) => (
              <tr key={i} className="border-t border-slate-100">
                <td className={td}>{i + 1}</td>
                {(['start', 'end'] as const).map((k) => (
                  <td key={k} className={td}><input type="time" aria-label={`Period ${i + 1} ${k}`} className={inputCls} value={p[k]}
                    onChange={(e) => e.target.value && set((x) => ({ ...x, periods: x.periods.map((q, j) => (j === i ? { ...q, [k]: e.target.value } : q)) }))} /></td>
                ))}
                <td className={td}>{i < n - 1 && <input type="checkbox" className="h-4 w-4" aria-label={`Recess after period ${i + 1}`} checked={s.breaksAfter.includes(i + 1)}
                  onChange={(e) => set((x) => ({ ...x, breaksAfter: e.target.checked ? [...x.breaksAfter, i + 1].sort((a, b) => a - b) : x.breaksAfter.filter((b) => b !== i + 1) }))} />}</td>
                <td className={td}>{i === n - 1 && n > 1 && <button type="button" aria-label="Remove last period" onClick={removeLast} className="rounded p-1 text-slate-400 hover:text-red-600 cursor-pointer"><Trash2 className="h-4 w-4" /></button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {n < 8 && <button type="button" className={`${btnSecondary} mt-3 h-9`} onClick={() => set((x) => { const e = mins(x.periods[n - 1].end); return { ...x, periods: [...x.periods, { start: clock(e), end: clock(e + 40) }] }; })}><Plus className="h-4 w-4" /> Add period</button>}
        {n === 8 && <p className="mt-2 text-xs text-slate-500">8 is the most the Class Timetable can hold.</p>}
      </section>

      <section className={`${card} p-5 xl:col-span-2`}>
        <h2 className="text-sm font-bold text-[#0f1d3a]">Classes with fewer periods a day</h2>
        <p className="mt-0.5 text-xs text-slate-500">Leave empty when the class has all {n} periods.</p>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {school.sections.filter((x) => x.is_active || used.has(x.id)).map((x) => (
            <label key={x.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-1.5 text-sm">{x.name}
              <NumberBox label={`Periods a day for ${x.name}`} min={1} max={n} value={s.sectionPeriods[x.id] ?? null} placeholder={String(n)}
                onChange={(v) => set((q) => { const p = { ...q.sectionPeriods }; if (!v || v >= n) delete p[x.id]; else p[x.id] = v; return { ...q, sectionPeriods: p }; })} />
            </label>
          ))}
        </div>
      </section>
    </div>
  );
}
