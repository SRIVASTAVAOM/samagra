'use client';

/**
 * Students → Student Report: read-only reports with filters, on screen and as
 * Excel / PDF / Print. The report list, filters and columns come from the server.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { canOpenHref } from '@/lib/menuAccess';
import { Download, FileSpreadsheet, Printer, Search, Star } from 'lucide-react';
import { API_BASE_URL, ApiError, api, authFetch } from '@/lib/api';
import { feeApi } from '@/lib/feeApi';
import { Btn, Empty, Field, Input, Notice, PageHeader, Panel, Select, cx, useToast, ToastProvider } from '@/components/fees/ui';

type FilterType = 'session' | 'class' | 'section' | 'select' | 'date' | 'month' | 'number' | 'columns' | 'session2';
interface FilterDef { key: string; label: string; type: FilterType; options?: [string, string][]; default?: string; required?: boolean; hint?: string }
interface ReportDef { id: string; group: string; name: string; description: string; filters: FilterDef[] }
interface Col { key: string; label: string; type?: 'text' | 'number' | 'date' | 'percent' }
interface Result { title: string; subtitle: string[]; columns: Col[]; rows: Record<string, unknown>[]; totals?: Record<string, unknown> | null; note?: string }
interface Choice { key: string; label: string; group: string }
interface Year { id: string; label: string; start_date: string; is_current: boolean }
interface Cls { id: string; name: string; sections: { id: string; name: string }[] }

const FAV_KEY = 'samagra_report_favs';
const VIEW_KEY = 'samagra_report_views';
const readJson = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) || '') as T; } catch { return d; } };
const writeJson = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };
const dmy = (v: unknown) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? '')); return m ? `${m[3]}-${m[2]}-${m[1]}` : String(v ?? ''); };
function show(c: Col, v: unknown) {
  if (v === null || v === undefined || v === '') return '';
  if (c.type === 'date') return dmy(v);
  if (c.type === 'percent') return `${Number(v).toFixed(1)}%`;
  if (c.type === 'number') return Number(v).toLocaleString('en-IN');
  return String(v);
}

async function fetchReport(id: string, qs: string, format?: 'xlsx' | 'pdf'): Promise<Response> {
  const res = await authFetch(`${API_BASE_URL}/student-reports/${id}?${qs}${format ? `&format=${format}` : ''}`);
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new ApiError(j.error || `Request failed (${res.status})`, res.status);
  }
  return res;
}

export default function StudentReportsPage() {
  return (
    <ToastProvider>
      <React.Suspense fallback={null}>
        <Reports />
      </React.Suspense>
    </ToastProvider>
  );
}

function Reports() {
  const params = useSearchParams();
  const [defs, setDefs] = useState<ReportDef[] | null>(null);
  const [choices, setChoices] = useState<{ columns: Choice[]; fields: Choice[] }>({ columns: [], fields: [] });
  const [years, setYears] = useState<Year[]>([]);
  const [classes, setClasses] = useState<Cls[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(params.get('r'));
  const [q, setQ] = useState('');
  const [favs, setFavs] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    Promise.all([
      authFetch(`${API_BASE_URL}/student-reports`).then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new ApiError(j.error || `Request failed (${r.status})`, r.status);
        return j.data as { reports: ReportDef[]; columns: { columns: Choice[]; fields: Choice[] } };
      }),
      feeApi<{ years: Year[]; classes: Cls[] }>('GET', '/setup/context'),
    ]).then(([c, ctx]) => {
      if (!live) return;
      setDefs(c.reports); setChoices(c.columns);
      setYears([...ctx.years].sort((a, b) => String(b.start_date).localeCompare(String(a.start_date))));
      setClasses(ctx.classes);
      setFavs(readJson<string[]>(FAV_KEY, []));
      setActive((a) => a ?? c.reports[0]?.id ?? null);
    }).catch((e: ApiError) => {
      if (live) setError(e.statusCode === 404 ? 'Student reports are not available on the server yet. Deploy the latest backend, then reload this page.' : e.message);
    });
    return () => { live = false; };
  }, []);

  const toggleFav = (id: string) => setFavs((f) => { const n = f.includes(id) ? f.filter((x) => x !== id) : [...f, id]; writeJson(FAV_KEY, n); return n; });

  if (error) return (<><PageHeader title="Student Report" /><Notice kind="error">{error}</Notice></>);
  if (!defs) return (<><PageHeader title="Student Report" /><Panel><Empty>Loading…</Empty></Panel></>);

  const term = q.trim().toLowerCase();
  const visible = defs.filter((d) => !term || `${d.name} ${d.description} ${d.group}`.toLowerCase().includes(term));
  const groups = [...(favs.length && !term ? ['Favourites'] : []), ...new Set(visible.map((d) => d.group))];
  const def = defs.find((d) => d.id === active) ?? null;

  return (
    <>
      <PageHeader title="Student Report" sub="Read-only reports. Every report can be downloaded as Excel or PDF, or printed." />
      <div className="grid gap-4 xl:grid-cols-[300px_minmax(0,1fr)] items-start">
        <Panel bodyClass="p-3" className="xl:sticky xl:top-20">
          <div className="relative mb-2">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <Input className="pl-8 py-1.5" placeholder="Find a report" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a report" />
          </div>
          <nav aria-label="Reports" className="max-h-[70vh] overflow-auto">
            {groups.map((g) => {
              const items = g === 'Favourites' ? defs.filter((d) => favs.includes(d.id)) : visible.filter((d) => d.group === g);
              if (!items.length) return null;
              return (
                <div key={g} className="mb-2">
                  <div className="px-2 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{g}</div>
                  {items.map((d) => (
                    <div key={`${g}-${d.id}`} className={cx('group flex items-center rounded-lg', active === d.id ? 'bg-[#4B49AC] text-white' : 'hover:bg-[#F5F7FF]')}>
                      <button type="button" onClick={() => setActive(d.id)} className="flex-1 px-2.5 py-1.5 text-left text-sm cursor-pointer">{d.name}</button>
                      <button type="button" aria-label={favs.includes(d.id) ? `Remove ${d.name} from favourites` : `Add ${d.name} to favourites`} onClick={() => toggleFav(d.id)}
                        className={cx('px-2 cursor-pointer', favs.includes(d.id) ? (active === d.id ? 'text-amber-300' : 'text-amber-500') : 'opacity-0 group-hover:opacity-60')}>
                        <Star size={13} fill={favs.includes(d.id) ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  ))}
                </div>
              );
            })}
            {!term && canOpenHref('/fees/reports') && (
              <div className="mb-2">
                <div className="px-2 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Fees</div>
                <Link href="/fees/reports" className="block rounded-lg px-2.5 py-1.5 text-sm hover:bg-[#F5F7FF]">Fee reports & due list →</Link>
              </div>
            )}
            {term && !visible.length && <p className="px-2 py-3 text-sm text-slate-500">No report matches “{q}”.</p>}
          </nav>
        </Panel>
        {def ? <ReportView key={def.id} def={def} years={years} classes={classes} choices={choices} /> : <Panel><Empty>Choose a report.</Empty></Panel>}
      </div>
    </>
  );
}

function ReportView({ def, years, classes, choices }: { def: ReportDef; years: Year[]; classes: Cls[]; choices: { columns: Choice[]; fields: Choice[] } }) {
  const toast = useToast();
  const current = years.find((y) => y.is_current) ?? years[0];
  const previous = years.find((y) => current && y.start_date < current.start_date);
  const initial = useMemo(() => {
    const v: Record<string, string> = {};
    for (const f of def.filters) {
      if (f.type === 'session') v[f.key] = def.filters.some((x) => x.type === 'session2') ? previous?.id ?? current?.id ?? '' : current?.id ?? '';
      else if (f.type === 'session2') v[f.key] = current?.id ?? '';
      else if (f.type === 'month') v[f.key] = new Date().toISOString().slice(0, 7);
      else v[f.key] = f.default ?? '';
    }
    return v;
  }, [def, current, previous]);
  const [v, setV] = useState<Record<string, string>>(initial);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const set = (k: string, val: string) => setV((x) => ({ ...x, [k]: val, ...(k === 'classId' ? { sectionId: '' } : {}) }));
  const cls = classes.find((c) => c.id === v.classId);
  const missingRequired = def.filters.find((f) => f.required && !v[f.key]);
  const qs = new URLSearchParams(Object.entries(v).filter(([, x]) => x !== '')).toString();

  const run = useCallback(async () => {
    setBusy('show');
    try { setResult(await (await fetchReport(def.id, qs)).json().then((j) => j.data as Result)); }
    catch (e: unknown) { toast((e as Error).message, true); } finally { setBusy(null); }
  }, [def.id, qs, toast]);

  // Reports without required choices show straight away
  useEffect(() => {
    if (!def.filters.some((f) => f.required)) run();
    // Runs once when the report opens; later runs are by the button
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const file = async (format: 'xlsx' | 'pdf', print = false) => {
    setBusy(format + (print ? 'p' : ''));
    try {
      const res = await fetchReport(def.id, qs, format);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      if (print) window.open(url, '_blank', 'noopener');
      else {
        const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `${def.name}.${format}`;
        const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e: unknown) { toast((e as Error).message, true); } finally { setBusy(null); }
  };

  const handleToggleStudentStatus = async (row: Record<string, unknown>) => {
    const studentId = typeof row.id === 'string' ? row.id : '';
    if (!studentId || typeof row.is_active !== 'boolean') return;
    const nextActive = !row.is_active;
    const studentName = String(row.name || row.adm_no || 'this student');
    const msg = nextActive
      ? `Mark ${studentName} as Active? The student will reappear in teacher rosters and regain app login.`
      : `Mark ${studentName} as Inactive? The student will be hidden from teacher rosters and logged out immediately.`;
    if (!window.confirm(msg)) return;
    setTogglingId(studentId);
    try {
      await api.admin.updateStudentStatus(studentId, nextActive);
      setResult((prev) =>
        prev ? { ...prev, rows: prev.rows.filter((r) => r.id !== studentId) } : prev
      );
      toast(`${studentName} marked ${nextActive ? 'Active' : 'Inactive'}.`);
    } catch (e: unknown) {
      toast((e as Error).message || 'Failed to update student status', true);
    } finally {
      setTogglingId(null);
    }
  };

  const dayCols = result?.columns.filter((c) => /^d\d{1,2}$/.test(c.key)).length ?? 0;
  const hasStatusActions = Boolean(
    def.id === 'exits' &&
      (v.type === 'ACTIVE' || v.type === 'INACTIVE') &&
      result?.rows.some((r) => typeof r.id === 'string' && typeof r.is_active === 'boolean')
  );
  return (
    <div className="space-y-4 min-w-0">
      <Panel title={def.name} actions={
        <div className="flex flex-wrap gap-2">
          <Btn size="sm" onClick={() => file('xlsx')} disabled={!!busy || !!missingRequired}><FileSpreadsheet size={13} className="inline -mt-0.5 mr-1" aria-hidden="true" />{busy === 'xlsx' ? 'Preparing…' : 'Excel'}</Btn>
          <Btn size="sm" onClick={() => file('pdf')} disabled={!!busy || !!missingRequired}><Download size={13} className="inline -mt-0.5 mr-1" aria-hidden="true" />{busy === 'pdf' ? 'Preparing…' : 'PDF'}</Btn>
          <Btn size="sm" onClick={() => file('pdf', true)} disabled={!!busy || !!missingRequired}><Printer size={13} className="inline -mt-0.5 mr-1" aria-hidden="true" />{busy === 'pdfp' ? 'Preparing…' : 'Print'}</Btn>
        </div>
      }>
        <p className="mb-4 text-sm text-slate-500">{def.description}</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {def.filters.filter((f) => f.type !== 'columns').map((f) => (
            <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`} hint={f.hint}>
              {(f.type === 'session' || f.type === 'session2') && (
                <Select value={v[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)}>
                  {years.map((y) => <option key={y.id} value={y.id}>{y.label}{y.is_current ? ' (current)' : ''}</option>)}
                </Select>
              )}
              {f.type === 'class' && (
                <Select value={v[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)}>
                  <option value="">{f.required ? 'Select class' : 'All classes'}</option>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              )}
              {f.type === 'section' && (
                <Select value={v[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} disabled={!cls}>
                  <option value="">All sections</option>
                  {cls?.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              )}
              {f.type === 'select' && (
                <Select value={v[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)}>
                  {f.options?.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </Select>
              )}
              {f.type === 'date' && <Input type="date" value={v[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />}
              {f.type === 'month' && <Input type="month" value={v[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />}
              {f.type === 'number' && <Input type="number" min={0} max={100} value={v[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />}
            </Field>
          ))}
        </div>
        {def.filters.filter((f) => f.type === 'columns').map((f) => (
          <ColumnPicker key={f.key} reportId={def.id} label={f.label} list={f.key === 'fields' ? choices.fields : choices.columns}
            value={v[f.key] ?? ''} onChange={(val) => set(f.key, val)} />
        ))}
        <div className="mt-4 flex items-center justify-end gap-3">
          {missingRequired && <span className="text-xs text-slate-500">Choose {missingRequired.label.toLowerCase()} to see the report.</span>}
          <Btn kind="primary" onClick={run} disabled={!!busy || !!missingRequired}>{busy === 'show' ? 'Loading…' : 'Show report'}</Btn>
        </div>
      </Panel>

      {result && (
        <Panel bodyClass="p-0" title={<span>{result.title}</span>} actions={<span className="text-sm text-slate-500">{result.rows.length} row{result.rows.length === 1 ? '' : 's'}</span>}>
          <div className="px-5 pt-3 text-xs text-slate-500">{result.subtitle.join(' · ')}</div>
          {result.note && <div className="px-5 pt-1 text-xs text-slate-600">{result.note}</div>}
          {!result.rows.length ? <Empty>No records for the selected filters.</Empty> : (
            <div className="mt-3 max-h-[70vh] overflow-auto">
              <table className={cx('w-full', dayCols ? 'text-[11px]' : 'text-sm')}>
                <thead className="sticky top-0 z-10 bg-[#F5F7FF]">
                  <tr className="text-xs text-slate-600">
                    {result.columns.map((c) => (
                      <th key={c.key} className={cx('whitespace-nowrap border-b border-slate-200 font-semibold', dayCols ? 'px-1.5 py-1.5' : 'px-3 py-2',
                        c.type === 'number' || c.type === 'percent' ? 'text-right' : /^d\d/.test(c.key) ? 'text-center' : 'text-left')}>{c.label}</th>
                    ))}
                    {hasStatusActions && (
                      <th className="whitespace-nowrap border-b border-slate-200 px-3 py-2 text-right font-semibold">Action</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((r, i) => (
                    <tr key={typeof r.id === 'string' ? r.id : i} className="border-b border-slate-100 even:bg-slate-50/50 hover:bg-indigo-50/40">
                      {result.columns.map((c) => {
                        const val = show(c, r[c.key]);
                        const day = /^d\d{1,2}$/.test(c.key);
                        if (hasStatusActions && c.key === 'type' && typeof r.is_active === 'boolean') {
                          return (
                            <td key={c.key} className="px-3 py-1.5">
                              <span className={cx(
                                'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold',
                                r.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                              )}>
                                {r.is_active ? 'Active' : 'Inactive'}
                              </span>
                            </td>
                          );
                        }
                        return (
                          <td key={c.key} className={cx(dayCols ? 'px-1.5 py-1' : 'px-3 py-1.5', c.type === 'number' || c.type === 'percent' ? 'text-right tabular-nums' : day ? 'text-center' : '',
                            day && val === 'A' && 'font-semibold text-red-600', day && val === 'P' && 'text-emerald-700', c.key === 'name' && 'whitespace-nowrap')}>{val}</td>
                        );
                      })}
                      {hasStatusActions && typeof r.id === 'string' && typeof r.is_active === 'boolean' && (
                        <td className="px-3 py-1.5 text-right whitespace-nowrap">
                          <Btn
                            size="sm"
                            disabled={togglingId === r.id}
                            onClick={() => handleToggleStudentStatus(r)}
                          >
                            {togglingId === r.id
                              ? 'Updating…'
                              : r.is_active
                              ? 'Mark Inactive'
                              : 'Mark Active'}
                          </Btn>
                        </td>
                      )}
                    </tr>
                  ))}
                  {result.totals && (
                    <tr className="sticky bottom-0 bg-white font-semibold border-t-2 border-slate-300">
                      {result.columns.map((c) => <td key={c.key} className={cx('px-3 py-2', c.type === 'number' || c.type === 'percent' ? 'text-right tabular-nums' : '')}>{show(c, result.totals![c.key])}</td>)}
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}

/** Column / field chooser with saved views (kept in this browser). */
function ColumnPicker({ reportId, label, list, value, onChange }: { reportId: string; label: string; list: Choice[]; value: string; onChange: (v: string) => void }) {
  const chosen = value ? value.split(',') : [];
  const [views, setViews] = useState<Record<string, string>>(() => readJson<Record<string, Record<string, string>>>(VIEW_KEY, {})[reportId] ?? {});
  const groups = [...new Set(list.map((c) => c.group))];
  const toggle = (k: string, on: boolean) => {
    const next = on ? [...chosen, k] : chosen.filter((x) => x !== k);
    onChange(list.map((c) => c.key).filter((x) => next.includes(x)).join(','));
  };
  const saveView = () => {
    const name = window.prompt('Name for this column set (e.g. UDISE details)')?.trim();
    if (!name) return;
    const all = readJson<Record<string, Record<string, string>>>(VIEW_KEY, {});
    all[reportId] = { ...(all[reportId] ?? {}), [name]: value };
    writeJson(VIEW_KEY, all); setViews(all[reportId]);
  };
  const removeView = (name: string) => {
    const all = readJson<Record<string, Record<string, string>>>(VIEW_KEY, {});
    delete all[reportId]?.[name];
    writeJson(VIEW_KEY, all); setViews({ ...(all[reportId] ?? {}) });
  };
  return (
    <div className="mt-4 rounded-xl border border-[#F0F1FA] p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-600">{label} ({chosen.length} selected)</span>
        <div className="flex flex-wrap items-center gap-2">
          {Object.keys(views).length > 0 && (
            <Select aria-label="Saved column sets" className="w-48 py-1" value="" onChange={(e) => { if (e.target.value) onChange(views[e.target.value]); }}>
              <option value="">Saved column sets…</option>
              {Object.keys(views).map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          )}
          {Object.keys(views).length > 0 && (
            <Select aria-label="Delete a saved column set" className="w-36 py-1" value="" onChange={(e) => { if (e.target.value) removeView(e.target.value); }}>
              <option value="">Delete a set…</option>
              {Object.keys(views).map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          )}
          <Btn size="sm" onClick={saveView} disabled={!chosen.length}>Save this set</Btn>
          <Btn size="sm" kind="link" onClick={() => onChange(list.map((c) => c.key).join(','))}>All</Btn>
          <Btn size="sm" kind="link" onClick={() => onChange('')}>None</Btn>
        </div>
      </div>
      <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-4">
        {groups.map((g) => (
          <div key={g}>
            <div className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{g}</div>
            {list.filter((c) => c.group === g).map((c) => (
              <label key={c.key} className="flex items-center gap-2 py-0.5 text-sm text-slate-700">
                <input type="checkbox" checked={chosen.includes(c.key)} onChange={(e) => toggle(c.key, e.target.checked)} />{c.label}
              </label>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
