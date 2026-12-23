'use client';

import React from 'react';
import { Lock, LockOpen, Play, Square, Trash2, X } from 'lucide-react';
import { checkTimetable, DAY_NAMES, lastPeriod, Lesson, lessonTeachers, Placement, precheck, TimetableGenerator, Unplaced } from '@/lib/timetableEngine';
import { applyMove, Card, tryMove, trySwap } from '@/lib/timetableMoves';
import { btnPrimary, btnSecondary, card, inputCls, lessonLabel, TabProps } from './shared';

const placeKey = (p: Placement) => `${p.lessonId}|${p.day}|${p.period}|${p.size}`;
type Ask = { card: Card; day: number; period: number; out: Placement[]; why: string[] } | null;

export default function GenerateTab({ doc, change, school, names, busy, setBusy }: TabProps & { busy: boolean; setBusy: (b: boolean) => void }) {
  const s = doc.setup;
  const [view, setView] = React.useState<'class' | 'teacher'>('class');
  const [pick, setPick] = React.useState({ class: '', teacher: '' });
  const [sel, setSel] = React.useState<Card | null>(null);
  const [ask, setAsk] = React.useState<Ask>(null);
  const [say, setSay] = React.useState('');
  const [prog, setProg] = React.useState({ placed: 0, total: 0, phase: 'PLACE' });
  const [reasons, setReasons] = React.useState<Unplaced[]>([]);
  const stop = React.useRef(false), alive = React.useRef(true);
  React.useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const before = React.useMemo(() => precheck(doc.setup, doc.lessons, names), [doc.setup, doc.lessons, names]);
  const issues = React.useMemo(() => (doc.placements.length ? checkTimetable(doc.setup, doc.lessons, doc.placements, names) : []), [doc.setup, doc.lessons, doc.placements, names]);
  const byId = React.useMemo(() => new Map(doc.lessons.map((l) => [l.id, l])), [doc.lessons]);
  const hard = issues.filter((x) => x.hard), soft = issues.filter((x) => !x.hard && x.code !== 'MISSING');
  const red = new Set(hard.map((x) => `${x.lessonId}|${x.day}|${x.period}`));
  const total = doc.lessons.reduce((n, l) => n + l.perWeek, 0), placed = doc.placements.reduce((n, p) => n + p.size, 0);

  /** Kept periods stay where they are. The work is done in short steps so the page never freezes. */
  const generate = (keep: Placement[]) => {
    const wasLocked = new Set(doc.placements.filter((p) => p.locked).map(placeKey));
    const g = new TimetableGenerator(doc.setup, doc.lessons, names, keep, { placeMs: 45000, improveMs: keep.length && keep.length === doc.placements.length ? 500 : 10000, seed: Math.floor(Math.random() * 1e9) });
    stop.current = false;
    setBusy(true); setSel(null); setAsk(null); setSay('');
    setProg({ ...g.progress() });
    const tick = () => {
      if (!alive.current) { setBusy(false); return; }
      const done = g.step(30);
      if (!done && !stop.current) { setProg({ ...g.progress() }); setTimeout(tick, 0); return; }
      const r = g.result();
      change((d) => ({ ...d, placements: r.placements.map((p) => { const q: Placement = { lessonId: p.lessonId, day: p.day, period: p.period, size: p.size }; return wasLocked.has(placeKey(q)) ? { ...q, locked: true } : q; }) }));
      setReasons(r.unplaced);
      setSay(r.placed === r.total ? `Done. All ${r.total} periods are placed.` : `${r.placed} of ${r.total} periods are placed. See the reasons below.`);
      setBusy(false);
    };
    setTimeout(tick, 0);
  };

  const sections = school.sections.filter((x) => doc.lessons.some((l) => l.sectionIds.includes(x.id)));
  const teachers = [...new Set(doc.lessons.flatMap(lessonTeachers))].sort((a, b) => (names[a] ?? '').localeCompare(names[b] ?? ''));
  const list = view === 'class' ? sections.map((x) => x.id) : teachers;
  const who = list.includes(pick[view]) ? pick[view] : list[0];
  const isMine = (l: Lesson | undefined) => !!l && (view === 'class' ? l.sectionIds.includes(who) : lessonTeachers(l).includes(who));
  const mine = doc.placements.filter((p) => isMine(byId.get(p.lessonId)));

  // Periods still to be placed for this class or teacher
  const tray = doc.lessons.filter(isMine).map((l) => {
    const own = doc.placements.filter((p) => p.lessonId === l.id), left = l.perWeek - own.reduce((n, p) => n + p.size, 0);
    return { l, left, size: (left >= 2 && own.filter((p) => p.size === 2).length < l.doubles ? 2 : 1) as 1 | 2 };
  }).filter((x) => x.left > 0);

  const setPlacements = (placements: Placement[]) => change((d) => ({ ...d, placements }));
  const drop = (c: Card, day: number, period: number) => {
    if (busy) return;
    setAsk(null);
    if (c.from && c.from.day === day && c.from.period === period) { setSel(null); return; }
    if (c.from?.locked) { setSay('This period is locked. Unlock it first.'); return; }
    const t = tryMove(s, byId, doc.placements, c, day, period, names);
    if (t.blocked) { setSay(`Not moved: ${t.blocked}.`); return; }
    if (!t.clashes.length) { setPlacements(applyMove(doc.placements, c, day, period, [])); setSel(null); setSay('Moved.'); return; }
    if (t.clashes.length === 1) {
      const swapped = trySwap(s, byId, doc.placements, c, t.clashes[0], names);
      if (swapped) { setPlacements(swapped); setSel(null); setSay('The two periods changed places.'); return; }
    }
    setAsk({ card: c, day, period, out: t.clashes, why: [...new Set(t.why)] });
    setSay('');
  };
  const startDrag = (c: Card) => (e: React.DragEvent) => { e.dataTransfer.setData('text/plain', c.lessonId); e.dataTransfer.effectAllowed = 'move'; setSel(c); setAsk(null); };
  const lockAll = (on: boolean) => { const set = new Set(mine); setPlacements(doc.placements.map((p) => (set.has(p) ? { ...p, locked: on || undefined } : p))); setSel(null); };

  const cellState = (day: number, period: number) => {
    if (!sel) return '';
    const t = tryMove(s, byId, doc.placements, sel, day, period, names);
    if (!t.blocked && t.clashes.length === 1 && trySwap(s, byId, doc.placements, sel, t.clashes[0], names)) return 'bg-sky-50 ring-1 ring-inset ring-sky-300';
    return t.blocked ? 'bg-slate-100' : t.clashes.length ? 'bg-red-50 ring-1 ring-inset ring-red-200' : 'bg-emerald-50 ring-1 ring-inset ring-emerald-300';
  };

  return (
    <div className="space-y-4">
      <section className={`${card} p-4`}>
        <div className="flex flex-wrap items-center gap-2">
          {busy ? (
            <>
              <div className="min-w-[220px] flex-1">
                <div className="text-sm font-semibold text-slate-800">{prog.phase === 'PLACE' ? 'Placing periods' : 'Improving the timetable'}: {prog.placed} of {prog.total}</div>
                <div className="mt-1.5 h-2 overflow-hidden rounded bg-slate-100"><div className="h-full bg-[#0060e0]" style={{ width: `${prog.total ? (prog.placed / prog.total) * 100 : 0}%` }} /></div>
              </div>
              <button type="button" className={btnSecondary} onClick={() => { stop.current = true; }}><Square className="h-4 w-4" /> Stop and keep this</button>
            </>
          ) : (
            <>
              <button type="button" className={btnPrimary} disabled={!doc.lessons.length} onClick={() => {
                if (doc.placements.some((p) => !p.locked) && !window.confirm('Make the timetable again? Only locked periods stay where they are.')) return;
                generate(doc.placements.filter((p) => p.locked));
              }}><Play className="h-4 w-4" /> {doc.placements.length ? 'Generate again' : 'Generate'}</button>
              {placed > 0 && placed < total && <button type="button" className={btnSecondary} onClick={() => generate(doc.placements)}>Place only the missing {total - placed}</button>}
              <span className="ml-auto text-sm text-slate-600">{placed} of {total} periods placed{doc.placements.length > 0 && <>, <b className={hard.length ? 'text-red-600' : 'text-emerald-700'}>{hard.length ? `${hard.length} mistakes` : 'no clash'}</b></>}</span>
            </>
          )}
        </div>
        {say && <p role="status" className="mt-3 text-sm font-medium text-slate-700">{say}</p>}
        {before.length > 0 && (
          <details className="mt-3" open={before.some((x) => x.hard)}>
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">Check before generating: {before.filter((x) => x.hard).length} to correct, {before.filter((x) => !x.hard).length} to know</summary>
            <ul className="mt-2 max-h-52 space-y-1 overflow-auto text-sm">{before.map((x, i) => <li key={i} className={x.hard ? 'text-red-700' : 'text-slate-600'}>{x.message}</li>)}</ul>
          </details>
        )}
        {placed < total && reasons.length > 0 && !busy && (
          <details className="mt-3" open>
            <summary className="cursor-pointer text-sm font-semibold text-red-700">Why periods are not placed</summary>
            <ul className="mt-2 max-h-52 space-y-1 overflow-auto text-sm text-slate-700">{reasons.filter((r) => byId.has(r.lessonId)).map((r) => { const l = byId.get(r.lessonId)!; return <li key={r.lessonId}><b>{l.sectionIds.map((x) => names[x]).join(', ')} {lessonLabel(l, names)}</b> ({r.periods}): {r.reason}</li>; })}</ul>
          </details>
        )}
        {issues.length > 0 && !busy && (hard.length > 0 || soft.length > 0) && (
          <details className="mt-3" open={hard.length > 0}>
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">{hard.length} mistakes, {soft.length} wishes not met</summary>
            <ul className="mt-2 max-h-52 space-y-1 overflow-auto text-sm">{[...hard, ...soft].slice(0, 200).map((x, i) => <li key={i} className={x.hard ? 'text-red-700' : 'text-slate-600'}>{x.message}</li>)}</ul>
          </details>
        )}
      </section>

      {doc.placements.length > 0 && who && !busy && (
        <section className={`${card} p-4`}>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
              {(['class', 'teacher'] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => { setView(v); setSel(null); setAsk(null); }} className={`h-8 rounded-md px-4 text-sm font-semibold cursor-pointer ${view === v ? 'bg-white text-[#0f1d3a] shadow-sm' : 'text-slate-500'}`}>{v === 'class' ? 'Class' : 'Teacher'}</button>)}
            </div>
            <select aria-label={view === 'class' ? 'Class' : 'Teacher'} className={inputCls} value={who} onChange={(e) => { setPick({ ...pick, [view]: e.target.value }); setSel(null); setAsk(null); }}>{list.map((x) => <option key={x} value={x}>{names[x]}</option>)}</select>
            <button type="button" className={`${btnSecondary} h-9`} onClick={() => lockAll(true)}><Lock className="h-4 w-4" /> Lock all here</button>
            <button type="button" className={`${btnSecondary} h-9`} onClick={() => lockAll(false)}><LockOpen className="h-4 w-4" /> Unlock all here</button>
          </div>

          <div className="mt-3 min-h-10 rounded-lg bg-slate-50 px-3 py-2 text-sm">
            {ask ? (
              <div className="flex flex-wrap items-center gap-2"><span className="text-red-700">{ask.why.join('. ')}.</span>
                <button type="button" className={`${btnSecondary} h-8`} onClick={() => { setPlacements(applyMove(doc.placements, ask.card, ask.day, ask.period, ask.out)); setAsk(null); setSel(null); setSay(`Moved. ${ask.out.length} clashing ${ask.out.length === 1 ? 'period was' : 'periods were'} taken out and must be placed again.`); }}>Move here and take {ask.out.length === 1 ? 'that' : 'those'} out</button>
                <button type="button" className={`${btnSecondary} h-8`} onClick={() => { setAsk(null); setSel(null); }}>Cancel</button></div>
            ) : sel ? (
              <div className="flex flex-wrap items-center gap-2"><span>{lessonLabel(byId.get(sel.lessonId)!, names)}: click a green or blue place to move it.</span>
                {sel.from && <button type="button" className={`${btnSecondary} h-8`} onClick={() => { const on = !sel.from!.locked; setPlacements(doc.placements.map((p) => (p === sel.from ? { ...p, locked: on || undefined } : p))); setSel(null); }}>{sel.from.locked ? <><LockOpen className="h-4 w-4" /> Unlock</> : <><Lock className="h-4 w-4" /> Lock</>}</button>}
                {sel.from && !sel.from.locked && <button type="button" className={`${btnSecondary} h-8`} onClick={() => { setPlacements(doc.placements.filter((p) => p !== sel.from)); setSel(null); }}><Trash2 className="h-4 w-4" /> Take out</button>}
                <button type="button" aria-label="Cancel" className="rounded p-1.5 hover:bg-slate-200 cursor-pointer" onClick={() => setSel(null)}><X className="h-4 w-4" /></button></div>
            ) : <span className="text-slate-500">Drag a period to another place, or click it and then the new place. Green is free, blue changes places, red clashes.</span>}
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[860px] table-fixed border-collapse">
              <thead><tr><th className="w-24 border border-slate-200 bg-slate-50 p-2 text-left text-xs">Day</th>{s.periods.map((p, i) => <th key={i} className={`border border-slate-200 bg-slate-50 p-2 text-xs ${s.breaksAfter.includes(i) ? 'border-l-4 border-l-slate-300' : ''}`}>{i + 1}<div className="font-normal text-slate-500">{p.start}</div></th>)}</tr></thead>
              <tbody>{s.days.map((d) => (
                <tr key={d}>
                  <th className="border border-slate-200 bg-slate-50 p-2 text-left text-xs">{DAY_NAMES[d]}</th>
                  {s.periods.map((_, i) => {
                    const p = i + 1, here = mine.filter((x) => x.day === d && x.period <= p && p < x.period + x.size);
                    const none = view === 'class' ? p > lastPeriod(s, who, d) : p > (s.dayPeriods[d] ?? 99);
                    const off = view === 'teacher' && s.teachers[who]?.off?.includes(`${d}-${p}`);
                    return (
                      <td key={p} className={`h-16 border border-slate-200 p-1 align-top text-xs ${s.breaksAfter.includes(i) ? 'border-l-4 border-l-slate-300' : ''} ${none ? 'bg-slate-100' : cellState(d, p) || (off ? 'bg-amber-50' : '')}`}
                        onDragOver={(e) => { if (sel && !none) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (sel) drop(sel, d, p); }} onClick={() => { if (sel && !none) drop(sel, d, p); }}>
                        {here.map((x) => {
                          const l = byId.get(x.lessonId)!, on = sel?.from === x, bad = red.has(`${x.lessonId}|${d}|${p}`);
                          return (
                            <button key={placeKey(x)} type="button" draggable={!x.locked} onDragStart={startDrag({ lessonId: x.lessonId, size: x.size, from: x })}
                              onClick={(e) => { if (sel && !on) return; e.stopPropagation(); setAsk(null); setSay(''); setSel(on ? null : { lessonId: x.lessonId, size: x.size, from: x }); }}
                              className={`block w-full rounded px-1.5 py-1 text-left leading-tight cursor-pointer ${bad ? 'bg-red-100 text-red-800' : on ? 'bg-[#0060e0] text-white' : 'bg-white hover:bg-[#eaf4ff]'}`}>
                              <span className="flex items-start gap-1 font-semibold"><span className="min-w-0 flex-1 break-words">{view === 'class' ? lessonLabel(l, names) : l.sectionIds.map((q) => names[q]).join(', ')}</span>{x.locked && <Lock className="h-3 w-3 shrink-0" aria-label="Locked" />}</span>
                              <span className="block opacity-75">{view === 'class' ? lessonTeachers(l).map((t) => names[t]).join(', ') : [...new Set(l.parts.filter((q) => q.teacherId === who).map((q) => names[q.subjectId]))].join(', ')}</span>
                            </button>
                          );
                        })}
                        {off && !here.length && <span className="text-amber-700">Not available</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}</tbody>
            </table>
          </div>
          {tray.length > 0 && (
            <div className="mt-3"><h3 className="text-xs font-bold text-slate-600">Not placed</h3>
              <div className="mt-1.5 flex flex-wrap gap-2">{tray.map(({ l, left, size }) => {
                const on = sel?.lessonId === l.id && !sel.from, c: Card = { lessonId: l.id, size, from: null };
                return <button key={l.id} type="button" draggable onDragStart={startDrag(c)} onClick={() => { setAsk(null); setSel(on ? null : c); }} className={`rounded-lg border px-3 py-1.5 text-left text-xs cursor-pointer ${on ? 'border-[#0060e0] bg-[#0060e0] text-white' : 'border-amber-300 bg-amber-50'}`}>
                  <b>{view === 'teacher' ? `${l.sectionIds.map((q) => names[q]).join(', ')} ` : ''}{lessonLabel(l, names)}</b> × {left}{size === 2 ? ' (double)' : ''}<span className="block opacity-75">{lessonTeachers(l).map((t) => names[t]).join(', ')}</span></button>;
              })}</div></div>
          )}
        </section>
      )}
    </div>
  );
}
