'use client';

import React from 'react';
import { apiRequest, ApiError } from '@/lib/api';
import { btnPrimary, btnSecondary, card, Context, downloadSample, errText, Msg, Notice, readCalendarFile } from './shared';

type RowError = { row: number; message: string };

/** Adds many calendar entries from a file. The server saves all rows, or none when a row has a mistake. */
export default function BulkUpload({ ctx, onDone, onCancel }: { ctx: Context; onDone: (added: number) => void; onCancel: () => void }) {
  const [rows, setRows] = React.useState<Array<Record<string, string>>>([]);
  const [msg, setMsg] = React.useState<Msg>(null);
  const [errors, setErrors] = React.useState<RowError[]>([]);
  const [busy, setBusy] = React.useState(false);

  const read = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target, file = input.files?.[0];
    setRows([]); setErrors([]); setMsg(null);
    if (!file) return;
    try {
      const list = readCalendarFile(await file.text());
      if (!list.length) throw new Error('The file has no rows');
      setRows(list);
    } catch (err) { setMsg({ type: 'err', text: errText(err, 'Could not read the file') }); }
    input.value = '';
  };
  const send = async () => {
    setBusy(true); setMsg(null); setErrors([]);
    try { onDone((await apiRequest<{ added: number }>('/activities/bulk', { method: 'POST', body: JSON.stringify({ rows }) })).added); } catch (err) {
      setMsg({ type: 'err', text: errText(err, 'Could not save the calendar') });
      if (err instanceof ApiError && Array.isArray(err.details)) setErrors((err.details as RowError[]).filter((x) => typeof x.row === 'number'));
      setBusy(false);
    }
  };

  return (
    <section className={`${card} space-y-4 p-5 text-sm text-slate-700`}>
      <h2 className="font-bold text-[#0f1d3a]">Upload calendar from Excel</h2>
      <p>Download the sample, fill it in Excel, and save it as CSV. In the classes column, write Whole school or class names separated by commas.</p>
      <Notice msg={msg} />
      {errors.length > 0 && <ul className="max-h-60 space-y-1 overflow-y-auto rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-800">{errors.map((x) => <li key={x.row}>Row {x.row}: {x.message}</li>)}</ul>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnSecondary} onClick={() => downloadSample(ctx.classes)}>Download sample</button>
        <label className={`${btnSecondary} focus-within:ring-2 focus-within:ring-[#0060e0]/40`}>Choose file<input type="file" accept=".csv,text/csv" className="sr-only" onChange={read} /></label>
        {rows.length > 0 && <button type="button" className={btnPrimary} disabled={busy} onClick={send}>{busy ? 'Saving' : `Add ${rows.length} activities`}</button>}
        <button type="button" className={btnSecondary} onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}
