'use client';

import React from 'react';
import { Printer } from 'lucide-react';
import PrintSheets, { PrintHead } from '@/components/common/PrintSheets';
import { useTenant } from '@/context/TenantContext';
import { apiRequest } from '@/lib/api';
import { btnPrimary, card, classLabel, Duties, errText, Exam, fmtDate, fmtDay, hasPaper, inputCls, lineName, Msg, Notice, Plan, Room, School, seatName, Sitter, time12 } from './shared';

type Kind = 'gate' | 'notice' | 'slips' | 'attendance' | 'map' | 'duty';
const KINDS: Array<[Kind, string, string]> = [
  ['gate', 'Room door list', 'Who sits in this room and on which seat'],
  ['notice', 'Notice board list', 'Class by class: roll number, room and seat'],
  ['slips', 'Desk slips', 'Small slips to paste on the desks'],
  ['attendance', 'Attendance sheet', 'For one date, with place for copy number and signature'],
  ['map', 'Room map', 'The room as the teacher sees it'],
  ['duty', 'Duty chart', 'Which teacher is in which room'],
];
const seatSort = (a: Sitter, b: Sitter) => a.seat!.line - b.seat!.line || a.seat!.row - b.seat!.row || a.seat!.seat - b.seat!.seat;
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

export default function PrintTab({ exam, school }: { exam: Exam; school: School }) {
  const { branding } = useTenant();
  const head = { name: branding?.name ?? '', logoUrl: branding?.logoUrl ?? '', address: branding?.address ?? '' };
  const [kind, setKind] = React.useState<Kind>('gate');
  const [planId, setPlanId] = React.useState(exam.plans[0]?.id ?? 0);
  const [date, setDate] = React.useState('');
  const [roomId, setRoomId] = React.useState(0);
  const [ready, setReady] = React.useState<{ plan: Plan | null; duties: Duties | null } | null>(null);
  const [msg, setMsg] = React.useState<Msg>(null);
  const [busy, setBusy] = React.useState(false);
  const close = React.useCallback(() => setReady(null), []);
  const chosen = exam.plans.find((p) => p.id === planId);
  const dates = [...new Set(exam.papers.filter((p) => p.shift === chosen?.shift && (!chosen?.date || p.date === chosen.date)).map((p) => p.date))].sort();
  const day = dates.includes(date) ? date : dates[0] ?? '';
  const when = (d: string | null, shift: number) => { const s = exam.shifts[shift - 1]; return [d ? `${fmtDate(d)} (${fmtDay(d)})` : '', s ? `${s.name}, ${time12(s.start)} to ${time12(s.end)}` : ''].filter(Boolean).join(' | '); };

  const open = async () => {
    setBusy(true); setMsg(null);
    try {
      if (kind === 'duty') {
        const duties = await apiRequest<Duties>(`/exam-sitting/exams/${exam.id}/duties`);
        if (!duties.duties.length) throw new Error('Make the duty chart first');
        setReady({ plan: null, duties });
      } else {
        const [plan, duties] = await Promise.all([apiRequest<Plan>(`/exam-sitting/plans/${planId}`), kind === 'attendance' ? apiRequest<Duties>(`/exam-sitting/exams/${exam.id}/duties`) : null]);
        if (!plan.students.some((s) => s.seat)) throw new Error('Make the seating first');
        setReady({ plan, duties });
      }
    } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not prepare the print') }); }
    setBusy(false);
  };

  const pages = (): React.ReactNode[] => {
    if (!ready) return [];
    const { plan, duties } = ready;
    if (kind === 'duty' && duties) {
      const slots = [...new Map(duties.rooms.map((r) => [`${r.date}|${r.shift}`, r])).values()], rooms = school.rooms.filter((r) => duties.rooms.some((x) => x.roomId === r.id));
      const name = (id: string | null) => school.staff.find((s) => s.id === id)?.name ?? '';
      return chunk(rooms, 7).map((part, i) => (
        <section key={i} className="print-page"><PrintHead school={head} title={`${exam.name}: Duty Chart`} sub={`Session ${school.year.label}`} />
          <table className="text-[11px]"><thead><tr><th>Date</th>{part.map((r) => <th key={r.id}>{r.name}</th>)}</tr></thead><tbody>{slots.map((t) => (
            <tr key={`${t.date}${t.shift}`}><td><b>{fmtDate(t.date)}</b><div>{fmtDay(t.date)}{exam.shifts.length > 1 ? `, ${exam.shifts[t.shift - 1]?.name}` : ''}</div></td>{part.map((r) => <td key={r.id} className="text-center">{duties.rooms.some((x) => x.date === t.date && x.shift === t.shift && x.roomId === r.id) ? duties.duties.filter((d) => d.date === t.date && d.shift === t.shift && d.room_id === r.id && d.staff_id).sort((a, b) => a.place - b.place).map((d) => <div key={d.place}>{name(d.staff_id)}</div>) : '-'}</td>)}</tr>))}</tbody></table></section>));
    }
    if (!plan) return [];
    const seated = plan.students.filter((s) => s.seat && (!roomId || s.seat.roomId === roomId));
    const roomOf = new Map(plan.rooms.map((r) => [r.id, r]));
    const inRoom = (r: Room, list = seated) => list.filter((s) => s.seat!.roomId === r.id);
    const rooms = plan.rooms.filter((r) => inRoom(r).length);
    const sub = when(plan.date, plan.shift);
    const perClass = (list: Sitter[]) => { const m = new Map<string, number>(); for (const s of list) m.set(classLabel(s), (m.get(classLabel(s)) ?? 0) + 1); return [...m].map(([c, n]) => `${c}: ${n}`).join(', '); };
    if (kind === 'gate') return rooms.map((r) => { const list = inRoom(r); return (
      <section key={r.id} className="print-page"><PrintHead school={head} title={`${exam.name}: ${r.name}`} sub={<>{sub}<div>{list.length} students ({perClass(list)})</div></>} />
        <table className="text-xs"><thead><tr><th>S. no.</th><th>Class</th><th>Roll no.</th><th>Name</th><th>Admission no.</th><th>Seat</th></tr></thead><tbody>{list.map((s, i) => <tr key={s.id}><td>{i + 1}</td><td>{classLabel(s)}</td><td>{s.roll}</td><td>{s.name}</td><td>{s.adm}</td><td><b>{seatName(r, s.seat!)}</b></td></tr>)}</tbody></table></section>); });
    if (kind === 'notice') { const groups = [...new Set(seated.map(classLabel))]; return groups.map((g) => (
      <section key={g} className="print-page"><PrintHead school={head} title={`${exam.name}: Class ${g}`} sub={sub} />
        <table className="text-xs"><thead><tr><th>Roll no.</th><th>Name</th><th>Father</th><th>Room</th><th>Seat</th></tr></thead><tbody>{seated.filter((s) => classLabel(s) === g).map((s) => { const r = roomOf.get(s.seat!.roomId); return <tr key={s.id}><td>{s.roll}</td><td>{s.name}</td><td>{s.father}</td><td>{r?.name}</td><td><b>{seatName(r, s.seat!)}</b></td></tr>; })}</tbody></table></section>)); }
    if (kind === 'slips') return rooms.flatMap((r) => chunk([...inRoom(r)].sort(seatSort), 21).map((part, i) => (
      <section key={`${r.id}-${i}`} className="print-page"><div className="grid grid-cols-3 gap-2">{part.map((s) => (
        <div key={s.id} className="border border-dashed border-black p-2 text-center text-xs" style={{ breakInside: 'avoid', height: '35mm' }}><div className="truncate text-[10px]">{exam.name}{plan.date ? `, ${fmtDate(plan.date)}` : ''}</div><div className="mt-1 truncate text-sm font-bold">{s.name}</div><div>Class {classLabel(s)}</div><div className="text-lg font-bold leading-tight">Roll no. {s.roll ?? '-'}</div><div>{r.name}, seat <b>{seatName(r, s.seat!)}</b></div></div>))}</div></section>)));
    if (kind === 'attendance') {
      const now = exam.papers.filter((p) => p.date === day && p.shift === plan.shift), here = seated.filter((s) => now.some((p) => hasPaper(p, s)));
      return plan.rooms.filter((r) => inRoom(r, here).length).map((r) => { const list = inRoom(r, here); const staff = duties?.duties.filter((d) => d.date === day && d.shift === plan.shift && d.room_id === r.id && d.staff_id).map((d) => school.staff.find((s) => s.id === d.staff_id)?.name).join(', '); return (
        <section key={r.id} className="print-page"><PrintHead school={head} title={`${exam.name}: Attendance, ${r.name}`} sub={<>{when(day, plan.shift)}<div>{perClass(list)}{staff ? ` | On duty: ${staff}` : ''}</div></>} />
          <table className="text-xs"><thead><tr><th>Seat</th><th>Class</th><th>Roll no.</th><th>Name</th><th>Subject</th><th style={{ width: '24mm' }}>Copy no.</th><th style={{ width: '34mm' }}>Signature</th></tr></thead><tbody>{list.map((s) => <tr key={s.id} style={{ height: '8mm' }}><td><b>{seatName(r, s.seat!)}</b></td><td>{classLabel(s)}</td><td>{s.roll}</td><td>{s.name}</td><td>{now.find((p) => hasPaper(p, s))?.subject}</td><td /><td /></tr>)}</tbody></table>
          <div className="mt-6 flex justify-between text-xs" style={{ breakInside: 'avoid' }}><span>Present: ________ &nbsp; Absent: ________</span><span>Signature of teacher: ____________________</span></div></section>); });
    }
    return rooms.map((r) => { const at = new Map(inRoom(r).map((s) => [`${s.seat!.row}|${s.seat!.line}|${s.seat!.seat}`, s])); return (
      <section key={r.id} className="print-page"><PrintHead school={head} title={`${exam.name}: Map of ${r.name}`} sub={sub} /><div className="mx-auto mb-2 w-1/2 border border-black py-0.5 text-center text-xs">Board</div>
        <table className="table-fixed text-center text-[10px] leading-tight"><thead><tr>{Array.from({ length: r.lines }, (_, l) => <th key={l} colSpan={r.seats}>Line {lineName(l + 1)}</th>)}</tr></thead><tbody>{Array.from({ length: r.rows }, (_, i) => <tr key={i} style={{ height: '15mm' }}>{Array.from({ length: r.lines }, (_, l) => (r.blocked.includes(`${i + 1}-${l + 1}`) ? <td key={l} colSpan={r.seats}>Not in use</td> : Array.from({ length: r.seats }, (_, k) => { const s = at.get(`${i + 1}|${l + 1}|${k + 1}`); return <td key={`${l}-${k}`} className="overflow-hidden" style={{ borderLeftWidth: k ? 1 : 3 }}>{s && <><b>{classLabel(s)} / {s.roll ?? '-'}</b><div>{s.name}</div></>}</td>; })))}</tr>)}</tbody></table></section>); });
  };

  return (
    <div className="space-y-4">
      <Notice msg={msg} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{KINDS.map(([k, title, hint]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setMsg(null); }} className={`rounded-xl border bg-white p-4 text-left cursor-pointer ${kind === k ? 'border-[#0060e0] ring-1 ring-[#0060e0]' : 'border-slate-200 hover:bg-slate-50'}`}><b className="text-sm text-[#0f1d3a]">{title}</b><span className="mt-0.5 block text-xs text-slate-500">{hint}</span></button>)}</div>
      <section className={`${card} flex flex-wrap items-end gap-4 p-5 text-xs text-slate-600`}>
        {kind !== 'duty' && <>
          <label>Sitting<select className={`${inputCls} mt-1 block`} value={planId} onChange={(e) => setPlanId(Number(e.target.value))}>{exam.plans.map((p) => <option key={p.id} value={p.id}>{[p.date ? fmtDate(p.date) : 'Whole exam', exam.shifts.length > 1 ? exam.shifts[p.shift - 1]?.name : ''].filter(Boolean).join(', ')}</option>)}</select></label>
          {kind === 'attendance' && !chosen?.date && <label>Date<select className={`${inputCls} mt-1 block`} value={day} onChange={(e) => setDate(e.target.value)}>{dates.map((d) => <option key={d} value={d}>{fmtDate(d)}</option>)}</select></label>}
          {kind !== 'notice' && <label>Room<select className={`${inputCls} mt-1 block`} value={roomId} onChange={(e) => setRoomId(Number(e.target.value))}><option value={0}>All rooms</option>{school.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}
        </>}
        <button type="button" className={btnPrimary} disabled={busy || (kind !== 'duty' && !planId)} onClick={() => { if (kind === 'notice') setRoomId(0); void open(); }}><Printer className="h-4 w-4" /> {busy ? 'Preparing' : 'Open print'}</button>
        {!exam.plans.length && <span className="pb-2.5 text-sm">Make the seating first.</span>}
      </section>
      {ready && <PrintSheets title={KINDS.find((k) => k[0] === kind)![1]} landscape={kind === 'map' || kind === 'duty'} onClose={close}>{pages()}</PrintSheets>}
    </div>
  );
}
