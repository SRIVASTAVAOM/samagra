'use client';

import React from 'react';
import { Copy, Plus, Trash2, Upload, Wand2 } from 'lucide-react';
import { Lesson, LessonPart, lessonTeachers, weeklySlots } from '@/lib/timetableEngine';
import AscImportDialog from './AscImportDialog';
import { btnPrimary, btnSecondary, card, inputCls, newId, NumberBox, TabProps, td, th, withLessons } from './shared';

/** Who teaches what to which class, and how many periods a week. */
export default function WorkloadTab(props: TabProps) {
  const { doc, change, school, names } = props;
  const sections = school.sections.filter((x) => x.is_active || doc.lessons.some((l) => l.sectionIds.includes(x.id)));
  const [picked, setPicked] = React.useState('');
  const sec = sections.find((x) => x.id === picked) ?? sections[0];
  const [importing, setImporting] = React.useState(false);
  const [note, setNote] = React.useState('');
  const [add, setAdd] = React.useState<{ subjectId: string; teacherId: string; perWeek: number }>({ subjectId: '', teacherId: '', perWeek: 6 });
  const [copyFrom, setCopyFrom] = React.useState('');

  const total = new Map<string, number>(), load = new Map<string, number>();
  for (const l of doc.lessons) {
    for (const x of l.sectionIds) total.set(x, (total.get(x) ?? 0) + l.perWeek);
    for (const t of lessonTeachers(l)) load.set(t, (load.get(t) ?? 0) + l.perWeek);
  }
  const rows = sec ? doc.lessons.filter((l) => l.sectionIds.includes(sec.id)) : [];
  const edit = (id: string, fn: (l: Lesson) => Lesson) => change((d) => withLessons(d, d.lessons.map((l) => (l.id === id ? fn(l) : l))));
  const editPart = (id: string, i: number, p: Partial<LessonPart>) => edit(id, (l) => ({ ...l, parts: l.parts.map((q, j) => (j === i ? { ...q, ...p } : q)) }));

  const fillFromSchool = () => {
    const has = new Set(doc.lessons.flatMap((l) => l.sectionIds)), out: Lesson[] = [];
    let guessed = 0;
    for (const x of school.sections) {
      if (!x.is_active || has.has(x.id)) continue;
      const now = school.current.filter((c) => c.section_id === x.id);
      if (now.length) { for (const c of now) out.push({ id: newId(), sectionIds: [x.id], parts: [{ subjectId: c.subject_id, teacherId: c.teacher_id }], perWeek: Math.min(48, c.periods), doubles: 0 }); continue; }
      const al = school.allocations.filter((a) => a.section_id === x.id);
      if (!al.length) continue;
      const free = weeklySlots(doc.setup, x.id);
      al.forEach((a, i) => out.push({ id: newId(), sectionIds: [x.id], parts: [{ subjectId: a.subject_id, teacherId: a.teacher_id }], perWeek: Math.max(1, Math.floor(free / al.length) + (i < free % al.length ? 1 : 0)), doubles: 0 }));
      guessed++;
    }
    if (!out.length) { setNote('Nothing to add: classes without workload have no subject teachers in SAMAGRA yet.'); return; }
    change((d) => ({
      ...withLessons(d, [...d.lessons, ...out]),
      setup: { ...d.setup, classTeachers: { ...Object.fromEntries(school.classTeachers.map((c) => [c.section_id, c.teacher_id])), ...d.setup.classTeachers } },
    }));
    setNote(`${out.length} rows added.${guessed ? ` For ${guessed} classes the periods a week are only an equal share, so please correct them.` : ''}`);
  };

  const addRow = () => {
    if (!sec || !add.subjectId || !add.teacherId) return;
    change((d) => ({ ...d, lessons: [...d.lessons, { id: newId(), sectionIds: [sec.id], parts: [{ subjectId: add.subjectId, teacherId: add.teacherId }], perWeek: add.perWeek, doubles: 0 }] }));
    setAdd({ ...add, subjectId: '', teacherId: '' });
  };
  const copy = () => {
    if (!sec || !copyFrom) return;
    if (rows.length && !window.confirm(`Add the rows of ${names[copyFrom]} to ${sec.name}? Its present rows stay.`)) return;
    change((d) => ({ ...d, lessons: [...d.lessons, ...d.lessons.filter((l) => l.sectionIds.length === 1 && l.sectionIds[0] === copyFrom).map((l) => ({ ...l, id: newId(), sectionIds: [sec.id], parts: l.parts.map((p) => ({ ...p })) }))] }));
    setCopyFrom('');
  };

  const subjectSelect = (value: string, onChange: (v: string) => void, label: string) => (
    <select aria-label={label} className={`${inputCls} w-44`} value={value} onChange={(e) => e.target.value && onChange(e.target.value)}>
      {!value && <option value="">Subject</option>}
      {school.subjects.filter((x) => x.is_active || x.id === value).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
    </select>
  );
  const teacherSelect = (value: string, onChange: (v: string) => void, label: string) => (
    <select aria-label={label} className={`${inputCls} w-52`} value={value} onChange={(e) => e.target.value && onChange(e.target.value)}>
      {!value && <option value="">Teacher</option>}
      {value && !school.teachers.some((x) => x.id === value) && <option value={value}>{names[value] ?? 'Teacher not found'}</option>}
      {school.teachers.filter((x) => x.is_active || x.id === value).map((x) => <option key={x.id} value={x.id}>{x.name} ({load.get(x.id) ?? 0})</option>)}
    </select>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnSecondary} onClick={fillFromSchool}><Wand2 className="h-4 w-4" /> Fill from SAMAGRA</button>
        <button type="button" className={btnSecondary} onClick={() => setImporting(true)}><Upload className="h-4 w-4" /> Import from aSc</button>
        <span className="text-xs text-slate-500">{note || 'Fill takes subject teachers and periods already in SAMAGRA, only for classes that are empty here.'}</span>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[200px_minmax(0,1fr)]">
        <div className={`${card} flex max-h-[640px] gap-1 overflow-auto p-2 lg:flex-col`}>
          {sections.map((x) => {
            const n = total.get(x.id) ?? 0, have = weeklySlots(doc.setup, x.id), on = x.id === sec?.id;
            return (
              <button key={x.id} type="button" aria-pressed={on} onClick={() => setPicked(x.id)} className={`flex shrink-0 items-center justify-between gap-3 rounded-lg px-3 py-1.5 text-sm cursor-pointer ${on ? 'bg-[#eaf4ff] font-semibold text-[#0060e0]' : 'text-slate-700 hover:bg-slate-50'}`}>
                {x.name}<span className={`text-xs ${n > have ? 'font-bold text-red-600' : n === have ? 'text-emerald-700' : 'text-slate-400'}`}>{n}/{have}</span>
              </button>
            );
          })}
          {!sections.length && <p className="p-3 text-sm text-slate-500">Add classes and sections in Masters first.</p>}
        </div>
        {sec && (
          <div className={card}>
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
              <h2 className="mr-auto text-sm font-bold text-[#0f1d3a]">{sec.name}: {total.get(sec.id) ?? 0} of {weeklySlots(doc.setup, sec.id)} periods a week</h2>
              <select aria-label="Copy rows from class" className={inputCls} value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
                <option value="">Copy from class</option>
                {sections.filter((x) => x.id !== sec.id && total.get(x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              <button type="button" className={`${btnSecondary} h-9`} disabled={!copyFrom} onClick={copy}><Copy className="h-4 w-4" /> Copy</button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead><tr><th className={th}>Subject and teacher (periods a week)</th><th className={th}>Periods a week</th><th className={th}>Doubles</th><th className={th}>Max a day</th><th className={th}>Together with</th><th /></tr></thead>
                <tbody>
                  {rows.map((l) => (
                    <tr key={l.id} className="border-t border-slate-100 align-top">
                      <td className={td}>
                        <div className="space-y-1.5">
                          {l.parts.map((p, i) => (
                            <div key={i} className="flex flex-wrap items-center gap-1.5">
                              {subjectSelect(p.subjectId, (v) => editPart(l.id, i, { subjectId: v }), 'Subject')}
                              {teacherSelect(p.teacherId, (v) => editPart(l.id, i, { teacherId: v }), 'Teacher')}
                              {doc.setup.rooms.length > 0 && <select aria-label="Room" className={`${inputCls} w-32`} value={p.roomId ?? ''} onChange={(e) => editPart(l.id, i, { roomId: e.target.value || null })}>
                                <option value="">Class room</option>{doc.setup.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>}
                              {l.parts.length > 1 && <button type="button" aria-label="Remove this subject" className="rounded p-1 text-slate-400 hover:text-red-600 cursor-pointer" onClick={() => edit(l.id, (x) => ({ ...x, parts: x.parts.filter((_, j) => j !== i) }))}><Trash2 className="h-4 w-4" /></button>}
                            </div>
                          ))}
                          {l.parts.length < 10 && <button type="button" className="text-xs font-semibold text-[#0060e0] hover:underline cursor-pointer" title="For subjects taught at the same time to half the class, e.g. Physics / Accounts"
                            onClick={() => edit(l.id, (x) => ({ ...x, parts: [...x.parts, { ...x.parts[x.parts.length - 1] }] }))}>+ Subject at the same time</button>}
                        </div>
                      </td>
                      <td className={td}><NumberBox label="Periods a week" min={1} max={48} value={l.perWeek} onChange={(v) => v && edit(l.id, (x) => ({ ...x, perWeek: v, doubles: Math.min(x.doubles, Math.floor(v / 2)) }))} /></td>
                      <td className={td}><NumberBox label="Double periods" min={0} max={Math.floor(l.perWeek / 2)} value={l.doubles} onChange={(v) => edit(l.id, (x) => ({ ...x, doubles: v ?? 0 }))} /></td>
                      <td className={td}><NumberBox label="Max a day" min={1} max={8} value={l.maxPerDay} placeholder="Auto" onChange={(v) => edit(l.id, (x) => ({ ...x, maxPerDay: v }))} /></td>
                      <td className={td}>
                        <div className="flex max-w-[180px] flex-wrap items-center gap-1">
                          {l.sectionIds.filter((x) => x !== sec.id).map((x) => <button key={x} type="button" title="Remove this class" onClick={() => edit(l.id, (q) => ({ ...q, sectionIds: q.sectionIds.filter((z) => z !== x) }))} className="rounded bg-slate-100 px-2 py-1 text-xs cursor-pointer hover:bg-red-50">{names[x]} ×</button>)}
                          <select aria-label="Combine with class" className={`${inputCls} w-24`} value="" onChange={(e) => { const v = e.target.value; if (v) edit(l.id, (q) => ({ ...q, sectionIds: [...q.sectionIds, v].slice(0, 12) })); }}>
                            <option value="">Class</option>{sections.filter((x) => !l.sectionIds.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                          </select>
                        </div>
                      </td>
                      <td className={td}><button type="button" aria-label="Remove row" className="rounded p-1.5 text-slate-400 hover:text-red-600 cursor-pointer" onClick={() => change((d) => withLessons(d, d.lessons.filter((x) => x.id !== l.id)))}><Trash2 className="h-4 w-4" /></button></td>
                    </tr>
                  ))}
                  {!rows.length && <tr><td colSpan={6} className={`${td} py-6 text-center text-slate-500`}>No subjects yet for {sec.name}.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50 px-4 py-3">
              {subjectSelect(add.subjectId, (v) => setAdd({ ...add, subjectId: v }), 'New subject')}
              {teacherSelect(add.teacherId, (v) => setAdd({ ...add, teacherId: v }), 'New teacher')}
              <NumberBox label="New periods a week" min={1} max={48} value={add.perWeek} onChange={(v) => setAdd({ ...add, perWeek: v ?? 1 })} />
              <button type="button" className={`${btnPrimary} h-9`} disabled={!add.subjectId || !add.teacherId} onClick={addRow}><Plus className="h-4 w-4" /> Add</button>
            </div>
          </div>
        )}
      </div>
      {importing && <AscImportDialog {...props} onClose={(text) => { setImporting(false); if (text) setNote(text); }} />}
    </div>
  );
}
