'use client';

import React from 'react';
import { Armchair, ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { useUnsavedWarning } from '@/components/common/useUnsavedWarning';
import { apiRequest } from '@/lib/api';
import DateSheetTab from './_components/DateSheetTab';
import DutyTab from './_components/DutyTab';
import PrintTab from './_components/PrintTab';
import RollTab from './_components/RollTab';
import RoomsTab from './_components/RoomsTab';
import SeatingTab from './_components/SeatingTab';
import SettingsTab from './_components/SettingsTab';
import { btnPrimary, btnSecondary, card, errText, Exam, fmtDate, fmtDateTime, inputCls, Msg, Notice, School, td, th } from './_components/shared';

type Top = 'exams' | 'rooms' | 'roll' | 'activity';
const TOP: Array<[Top, string]> = [['exams', 'Exams'], ['rooms', 'Rooms'], ['roll', 'Roll Numbers'], ['activity', 'Activity']];
type Step = 'settings' | 'dates' | 'seating' | 'duty' | 'print';
const STEPS: Array<[Step, string]> = [['settings', '1. Settings'], ['dates', '2. Date sheet'], ['seating', '3. Seating'], ['duty', '4. Duty'], ['print', '5. Print']];
type ExamRow = { id: number; name: string; seat_mode: string; from_date: string | null; to_date: string | null; papers: number; rooms: number; seated: number };
type LogRow = { id: number; message: string; created_at: string; user_name: string | null };
const LEAVE = 'You have changes that are not saved. Leave without saving?';

export default function ExamSittingPage() {
  const [top, setTop] = React.useState<Top>('exams');
  const [school, setSchool] = React.useState<School | null>(null);
  const [exams, setExams] = React.useState<ExamRow[] | null>(null);
  const [logs, setLogs] = React.useState<LogRow[] | null>(null);
  const [exam, setExam] = React.useState<Exam | null>(null);
  const [step, setStep] = React.useState<Step>('settings');
  const [name, setName] = React.useState('');
  const [dirty, setDirty] = React.useState(false);
  const [msg, setMsg] = React.useState<Msg>(null);
  const [busy, setBusy] = React.useState(false);
  useUnsavedWarning(dirty && top !== 'roll', LEAVE);

  const fail = (e: unknown, text: string) => setMsg({ type: 'err', text: errText(e, text) });
  const loadSchool = React.useCallback(async () => { try { setSchool(await apiRequest<School>('/exam-sitting/context')); } catch (e) { fail(e, 'Could not load classes and rooms'); } }, []);
  const loadExams = React.useCallback(async () => { try { setExams(await apiRequest<ExamRow[]>('/exam-sitting/exams')); } catch (e) { fail(e, 'Could not load exams'); } }, []);
  React.useEffect(() => { const t = setTimeout(() => { void loadSchool(); void loadExams(); }, 0); return () => clearTimeout(t); }, [loadSchool, loadExams]);
  const examId = exam?.id;
  const reloadExam = React.useCallback(async () => { if (examId) setExam(await apiRequest<Exam>(`/exam-sitting/exams/${examId}`)); }, [examId]);

  const leave = () => { if (dirty && !window.confirm(LEAVE)) return false; setDirty(false); setMsg(null); return true; };
  const run = async (fn: () => Promise<void>, text: string) => { setBusy(true); setMsg(null); try { await fn(); } catch (e) { fail(e, text); } setBusy(false); };
  const open = async (id: number) => { const e = await apiRequest<Exam>(`/exam-sitting/exams/${id}`); setExam(e); setStep(e.plans.length ? 'seating' : e.papers.length ? 'dates' : 'settings'); };
  const pickTop = (t: Top) => {
    if (!leave()) return;
    setTop(t);
    if (t === 'exams') void loadExams();
    if (t === 'activity') void run(async () => { setLogs(await apiRequest<LogRow[]>('/exam-sitting/logs')); }, 'Could not load the activity');
  };

  if (exam && school) return (
    <div className="space-y-5">
      <div className="flex items-center gap-2"><button type="button" aria-label="Back to all exams" className="rounded-lg p-2 hover:bg-slate-100 cursor-pointer" onClick={() => { if (leave()) { setExam(null); void loadExams(); } }}><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="text-xl font-bold text-[#0f1d3a]">{exam.name}</h1>{dirty && <span className="text-xs font-semibold text-amber-700">Not saved</span>}</div>
      <div className="flex flex-wrap gap-1 border-b border-slate-200">{STEPS.map(([k, label]) => <button key={k} type="button" aria-pressed={step === k} onClick={() => { if (k !== step && leave()) setStep(k); }} className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold cursor-pointer ${step === k ? 'border-[#0060e0] text-[#0060e0]' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{label}</button>)}</div>
      {step === 'settings' && <SettingsTab exam={exam} school={school} reload={reloadExam} setDirty={setDirty} />}
      {step === 'dates' && <DateSheetTab exam={exam} school={school} reload={reloadExam} setDirty={setDirty} />}
      {step === 'seating' && <SeatingTab exam={exam} reload={reloadExam} />}
      {step === 'duty' && <DutyTab exam={exam} school={school} />}
      {step === 'print' && <PrintTab exam={exam} school={school} />}
    </div>
  );
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#eaf4ff] text-[#0060e0]"><Armchair className="h-5 w-5" /></span>
        <h1 className="text-xl font-bold text-[#0f1d3a]">Exam Sitting Arrangement</h1>{school && <span className="text-sm text-slate-500">Session {school.year.label}</span>}</div>
      <div className="inline-flex flex-wrap rounded-lg bg-slate-100 p-1">{TOP.map(([k, label]) => <button key={k} type="button" aria-pressed={top === k} onClick={() => pickTop(k)} className={`h-8 rounded-md px-4 text-sm font-semibold cursor-pointer ${top === k ? 'bg-white text-[#0f1d3a] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>{label}</button>)}</div>
      <Notice msg={msg} />
      {top === 'exams' && (
        <>
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void run(async () => { const r = await apiRequest<{ id: number }>('/exam-sitting/exams', { method: 'POST', body: JSON.stringify({ name: name.trim() }) }); setName(''); await open(r.id); }, 'Could not make the exam'); }}>
            <input aria-label="Name of the new exam" placeholder="Name, e.g. Half Yearly" maxLength={100} className={`${inputCls} h-10 w-72`} value={name} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className={btnPrimary} disabled={busy || !name.trim() || !school}><Plus className="h-4 w-4" /> New exam</button>
            {school && !school.rooms.length && <span className="text-sm text-amber-700">Add the rooms first, in the Rooms tab.</span>}
          </form>
          <div className={`${card} overflow-x-auto`}><table className="w-full"><thead><tr><th className={th}>Exam</th><th className={th}>Dates</th><th className={th}>Papers</th><th className={th}>Rooms</th><th className={th}>Students seated</th><th className={th}>Seat</th><th /></tr></thead>
            <tbody>{exams?.map((x) => (
              <tr key={x.id} className="border-t border-slate-100"><td className={td}><button type="button" disabled={busy || !school} className="font-semibold text-[#0060e0] hover:underline cursor-pointer" onClick={() => void run(() => open(x.id), 'Could not open')}>{x.name}</button></td>
                <td className={td}>{x.from_date && x.to_date ? `${fmtDate(x.from_date)} to ${fmtDate(x.to_date)}` : ''}</td><td className={td}>{x.papers}</td><td className={td}>{x.rooms}</td><td className={td}>{x.seated}</td><td className={td}>{x.seat_mode === 'FIXED' ? 'Same all days' : 'New every date'}</td>
                <td className={td}><button type="button" aria-label={`Delete ${x.name}`} className={`${btnSecondary} h-8 px-2.5`} disabled={busy} onClick={() => { if (window.confirm(`Delete "${x.name}" with its date sheet, seating and duties?`)) void run(async () => { await apiRequest(`/exam-sitting/exams/${x.id}`, { method: 'DELETE' }); await loadExams(); }, 'Could not delete'); }}><Trash2 className="h-4 w-4" /></button></td></tr>))}
              {exams?.length === 0 && <tr><td colSpan={7} className={`${td} py-8 text-center text-slate-500`}>No exam yet. Give a name above to start.</td></tr>}
              {!exams && !msg && <tr><td colSpan={7} className={`${td} py-8 text-center text-slate-500`}>Loading</td></tr>}</tbody></table></div>
        </>
      )}
      {top === 'rooms' && school && <RoomsTab rooms={school.rooms} reload={loadSchool} />}
      {top === 'roll' && school && <RollTab classes={school.classes} reload={loadSchool} setDirty={setDirty} />}
      {top === 'activity' && <div className={`${card} overflow-x-auto`}><table className="w-full"><thead><tr><th className={th}>When</th><th className={th}>Who</th><th className={th}>What</th></tr></thead><tbody>{logs?.map((l) => <tr key={l.id} className="border-t border-slate-100"><td className={`${td} whitespace-nowrap`}>{fmtDateTime(l.created_at)}</td><td className={td}>{l.user_name}</td><td className={td}>{l.message}</td></tr>)}{logs?.length === 0 && <tr><td colSpan={3} className={`${td} py-6 text-center text-slate-500`}>Nothing yet.</td></tr>}</tbody></table></div>}
    </div>
  );
}
