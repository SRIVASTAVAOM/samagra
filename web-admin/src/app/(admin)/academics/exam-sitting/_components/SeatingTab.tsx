'use client';

import React from 'react';
import { Lock, Play } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { btnPrimary, btnSecondary, card, classLabel, errText, Exam, fmtDate, inputCls, Msg, Notice, Plan, SeatAt, seatName, Sitter, td, th, TINTS } from './shared';

type Need = { seats: number; sittings: Array<{ date: string | null; shift: number; planId: number | null; students: number; noRoll: number; unseated: number; classes: Array<{ name: string; students: number }> }> };
type Made = Array<{ seated: number; left: number; touching: number }>;

export default function SeatingTab({ exam, reload }: { exam: Exam; reload: () => Promise<void> }) {
  const [need, setNeed] = React.useState<Need | null>(null);
  const [plan, setPlan] = React.useState<Plan | null>(null);
  const [roomId, setRoomId] = React.useState(0);
  const [sel, setSel] = React.useState<Sitter | null>(null);
  const [find, setFind] = React.useState('');
  const [msg, setMsg] = React.useState<Msg>(null);
  const [busy, setBusy] = React.useState(false);

  const loadPlan = React.useCallback(async (id: number) => {
    const p = await apiRequest<Plan>(`/exam-sitting/plans/${id}`);
    setPlan(p); setSel(null);
    setRoomId((r) => (p.rooms.some((x) => x.id === r) ? r : p.rooms.find((x) => p.students.some((s) => s.seat?.roomId === x.id))?.id ?? p.rooms[0]?.id ?? 0));
  }, []);
  const load = React.useCallback(async () => {
    try {
      const n = await apiRequest<Need>(`/exam-sitting/exams/${exam.id}/need`);
      setNeed(n);
      const first = n.sittings.find((s) => s.planId);
      if (first) await loadPlan(first.planId!); else setPlan(null);
    } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not load the seating') }); }
  }, [exam.id, loadPlan]);
  React.useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);

  const run = async (fn: () => Promise<Msg>) => { setBusy(true); setMsg(null); try { setMsg(await fn()); } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not save') }); } setBusy(false); };
  const generate = (onlyMissing: boolean) => run(async () => {
    const r = await apiRequest<Made>(`/exam-sitting/exams/${exam.id}/generate`, { method: 'POST', body: JSON.stringify({ onlyMissing }) });
    await load(); await reload();
    const touching = r.reduce((n, x) => n + x.touching, 0);
    return { type: 'ok', text: `Seating made for ${r.reduce((n, x) => n + x.seated, 0)} seats. ${touching ? `${touching} students sit next to their own class; they are shown in red.` : 'Nobody sits next to their own class.'}` };
  });
  const move = (s: Sitter, to: SeatAt | null) => run(async () => { await apiRequest(`/exam-sitting/plans/${plan!.id}/move`, { method: 'POST', body: JSON.stringify({ studentId: s.id, to }) }); await loadPlan(plan!.id); return null; });
  const fix = (s: Sitter) => run(async () => { await apiRequest(`/exam-sitting/plans/${plan!.id}/fix`, { method: 'POST', body: JSON.stringify({ studentId: s.id, on: !s.fixed }) }); await loadPlan(plan!.id); return null; });

  const room = plan?.rooms.find((r) => r.id === roomId);
  const at = new Map(plan?.students.filter((s) => s.seat).map((s) => [`${s.seat!.roomId}|${s.seat!.row}|${s.seat!.line}|${s.seat!.seat}`, s]));
  const classes = [...new Set(plan?.students.map((s) => s.classId))];
  const tint = (s: Sitter) => TINTS[classes.indexOf(s.classId) % TINTS.length];
  const waiting = plan?.students.filter((s) => !s.seat) ?? [], touching = plan?.students.filter((s) => s.touching) ?? [];
  const q = find.trim().toLowerCase();
  const found = q.length > 1 ? plan?.students.filter((s) => s.name.toLowerCase().includes(q) || s.adm.toLowerCase().includes(q)).slice(0, 8) ?? [] : [];
  const made = need?.sittings.some((s) => s.planId), missing = need?.sittings.reduce((n, s) => n + (s.planId ? s.unseated : 0), 0) ?? 0;
  const label = (d: string | null, shift: number) => [d ? fmtDate(d) : 'Whole exam', exam.shifts.length > 1 ? exam.shifts[shift - 1]?.name : ''].filter(Boolean).join(', ');
  const roomTitle = (id: number) => plan?.rooms.find((r) => r.id === id);

  return (
    <div className="space-y-4">
      <Notice msg={msg} />
      <section className={card}>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
          <button type="button" className={btnPrimary} disabled={busy || !need?.sittings.length} onClick={() => { if (!made || window.confirm('Make the seating again? Seats changed by hand will be lost. Seats marked "Always this seat" stay.')) void generate(false); }}><Play className="h-4 w-4" /> {busy ? 'Working' : made ? 'Make seating again' : 'Make seating'}</button>
          {missing > 0 && <button type="button" className={btnSecondary} disabled={busy} onClick={() => void generate(true)}>Seat only the {missing} without a seat</button>}
          {need && <span className="ml-auto text-sm text-slate-600">{need.seats} seats in the chosen rooms</span>}
        </div>
        <div className="max-h-72 overflow-auto"><table className="w-full"><thead><tr><th className={th}>Sitting</th><th className={th}>Students</th><th className={th}>Seats left over</th><th className={th}>Without a seat</th><th className={th}>Classes</th><th /></tr></thead>
          <tbody>{need?.sittings.map((s) => { const short = s.students - need.seats; return (
            <tr key={`${s.date}${s.shift}`} className={`border-t border-slate-100 ${s.planId && s.planId === plan?.id ? 'bg-[#f3f8ff]' : ''}`}><td className={`${td} whitespace-nowrap font-semibold`}>{label(s.date, s.shift)}</td><td className={td}>{s.students}{s.noRoll > 0 && <span className="block text-xs text-amber-700">{s.noRoll} without roll no.</span>}</td>
              <td className={td}>{short > 0 ? <b className="text-red-600">{short} seats short</b> : -short}</td><td className={td}>{s.planId ? s.unseated || '' : 'Not made'}</td><td className={`${td} text-xs`}>{s.classes.map((c) => `${c.name}: ${c.students}`).join(', ')}</td>
              <td className={td}>{s.planId && <button type="button" className={`${btnSecondary} h-8`} disabled={busy} onClick={() => void run(async () => { await loadPlan(s.planId!); return null; })}>Open</button>}</td></tr>); })}
            {need && !need.sittings.length && <tr><td colSpan={6} className={`${td} py-6 text-center text-slate-500`}>Fill the date sheet first.</td></tr>}</tbody></table></div>
      </section>

      {plan && (
        <section className={`${card} p-4`}>
          <div className="flex flex-wrap items-center gap-3">
            <b className="text-sm text-[#0f1d3a]">{label(plan.date, plan.shift)}</b>
            <select aria-label="Room" className={inputCls} value={roomId} onChange={(e) => setRoomId(Number(e.target.value))}>{plan.rooms.map((r) => <option key={r.id} value={r.id}>{r.name} ({plan.students.filter((s) => s.seat?.roomId === r.id).length})</option>)}</select>
            <div className="relative"><input aria-label="Find a student" placeholder="Find a student" className={`${inputCls} w-52`} value={find} onChange={(e) => setFind(e.target.value)} />
              {found.length > 0 && <div className="absolute z-20 mt-1 w-80 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">{found.map((s) => <button key={s.id} type="button" className="block w-full px-3 py-1.5 text-left text-sm hover:bg-slate-50 cursor-pointer" onClick={() => { if (s.seat) setRoomId(s.seat.roomId); setSel(s); setFind(''); }}>{s.name} <span className="text-xs text-slate-500">{classLabel(s)}, {s.seat ? `${roomTitle(s.seat.roomId)?.name} ${seatName(roomTitle(s.seat.roomId), s.seat)}` : 'no seat'}</span></button>)}</div>}</div>
            <span className={`ml-auto text-sm font-semibold ${touching.length ? 'text-red-600' : 'text-emerald-700'}`}>{touching.length ? `${touching.length} students next to their own class` : 'No same class side by side'}</span>
          </div>
          <div className="mt-3 flex min-h-10 flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
            {sel ? <><span><b>{sel.name}</b>, {classLabel(sel)}, roll {sel.roll ?? 'none'}, adm. {sel.adm}.{sel.dues && <b className="text-amber-700"> Fees due.</b>} Click another seat, in any room, to move or exchange.</span>
              {sel.seat && <button type="button" className={`${btnSecondary} h-8`} disabled={busy} onClick={() => void fix(sel)}><Lock className="h-3.5 w-3.5" /> {sel.fixed ? 'Release this seat' : 'Always this seat'}</button>}
              {sel.seat && !sel.fixed && <button type="button" className={`${btnSecondary} h-8`} disabled={busy} onClick={() => void move(sel, null)}>Take off the seat</button>}
              <button type="button" className={`${btnSecondary} h-8`} onClick={() => setSel(null)}>Cancel</button></> : <span className="text-slate-500">Click a student, then the new seat. “₹” marks fees due; it does not stop anybody.</span>}
          </div>
          {room && (
            <div className="mt-3 overflow-x-auto pb-2">
              <div className="mb-2 w-fit rounded bg-slate-100 px-10 py-1 text-xs text-slate-600">Board</div>
              <table><tbody>{Array.from({ length: room.rows }, (_, r) => (
                <tr key={r}>{Array.from({ length: room.lines }, (_, l) => (
                  <td key={l} className="pb-2 pr-5"><div className="flex gap-1">{room.blocked.includes(`${r + 1}-${l + 1}`) ? <div className="flex h-14 items-center rounded border border-dashed border-slate-200 px-4 text-xs text-slate-400">Not in use</div> : Array.from({ length: room.seats }, (_, k) => {
                    const seat: SeatAt = { roomId: room.id, row: r + 1, line: l + 1, seat: k + 1 }, s = at.get(`${room.id}|${r + 1}|${l + 1}|${k + 1}`), on = !!s && sel?.id === s.id;
                    return (
                      <button key={k} type="button" disabled={busy} title={s ? `${s.name}, ${classLabel(s)}, ${seatName(room, seat)}` : seatName(room, seat)} onClick={() => { if (sel && !on) void move(sel, seat); else setSel(on ? null : s ?? null); }}
                        className={`h-14 w-[104px] rounded border px-1.5 py-1 text-left text-[11px] leading-tight cursor-pointer ${on ? 'border-[#0060e0] bg-[#0060e0] text-white' : s ? (s.touching ? 'border-red-400 bg-red-100 text-red-900' : tint(s)) : 'border-slate-200 bg-white text-slate-400'}`}>
                        <span className="flex justify-between"><span className="opacity-60">{seatName(room, seat)}</span>{s && <span>{s.dues && <span aria-label="Fees due">₹</span>}{s.fixed && <Lock className="ml-0.5 inline h-3 w-3" aria-label="Fixed seat" />}</span>}</span>
                        {s && <><b className="block truncate">{classLabel(s)} / {s.roll ?? '-'}</b><span className="block truncate">{s.name}</span></>}
                      </button>);
                  })}</div></td>))}</tr>))}</tbody></table>
            </div>
          )}
          {waiting.length > 0 && <div className="mt-2"><h3 className="text-xs font-bold text-red-700">Without a seat: {waiting.length}</h3><div className="mt-1.5 flex max-h-40 flex-wrap gap-1.5 overflow-auto">{waiting.map((s) => <button key={s.id} type="button" onClick={() => setSel(s)} className={`rounded border px-2 py-1 text-xs cursor-pointer ${sel?.id === s.id ? 'border-[#0060e0] bg-[#0060e0] text-white' : 'border-amber-300 bg-amber-50'}`}>{s.name}, {classLabel(s)}</button>)}</div></div>}
        </section>
      )}
    </div>
  );
}
