'use client';

/** Fee Details tab, and the upload steps both tabs share (sample file, check, save, result table). */
import React, { useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { API_BASE_URL, ApiError, authFetch } from '@/lib/api';
import { inr } from '@/lib/feeApi';
import { Btn, Empty, Notice, Panel, Tag, cx, useToast } from '@/components/fees/ui';

export interface BaseRow { row: number; admNo: string; name: string; className: string; status: 'OK' | 'ERROR'; messages: string[]; warnings: string[] }
export interface BaseResult<R extends BaseRow> { preview: boolean; fileRows: number; okRows: number; errorRows: number; students: number; totalAmount: number; rows: R[] }
interface Cell<R> { label: string; right?: boolean; show: (r: R) => React.ReactNode }

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const messageOf = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

async function request(path: string, init?: RequestInit): Promise<Response> {
  const res = await authFetch(`${API_BASE_URL}/fees/upload/${path}`, init);
  if (res.ok) return res;
  const json = await res.json().catch(() => ({}));
  throw new ApiError(json.error || `Request failed (${res.status})`, res.status, json.details);
}

export function UploadSteps<R extends BaseRow, T extends BaseResult<R>>({ yearId, path, fileName, about, cells, count, summary, okText }: {
  yearId: string; path: string; fileName: string; about: React.ReactNode; cells: Cell<R>[];
  /** What is saved, for the button and the message, e.g. '3 receipts' */
  count: (t: T) => string; summary: (t: T) => React.ReactNode; okText?: (r: R) => React.ReactNode;
}) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'' | 'sample' | 'check' | 'save'>('');
  const [onlyErrors, setOnlyErrors] = useState(false);

  const pick = (f: File | null) => {
    setFile(f); setResult(null); setError(''); setOnlyErrors(false);
    if (input.current) input.current.value = ''; // so the same file can be chosen again after it is corrected
  };

  const sample = async () => {
    setBusy('sample'); setError('');
    try {
      const res = await request(`${path}/template?sessionId=${encodeURIComponent(yearId)}`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = fileName;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) { setError(messageOf(e, 'Could not download the sample file')); } finally { setBusy(''); }
  };

  const send = async (preview: boolean) => {
    if (!file) return;
    setBusy(preview ? 'check' : 'save'); setError('');
    try {
      const fd = new FormData();
      fd.append('sessionId', yearId); fd.append('preview', String(preview)); fd.append('file', file);
      const data = (await (await request(path, { method: 'POST', body: fd })).json()).data as T;
      setResult(data);
      if (!preview) toast(data.okRows ? `Saved ${count(data)}` : 'Nothing was saved', !data.okRows);
    } catch (e) {
      setResult(null);
      setError(e instanceof TypeError ? 'The file could not be read or the server did not answer. If you changed the file in Excel, choose it again.' : messageOf(e, 'Upload failed'));
    } finally { setBusy(''); }
  };

  const saved = !!result && !result.preview;
  const rows = result ? result.rows.filter((r) => !onlyErrors || r.status === 'ERROR') : [];

  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2 mb-4">
        <Panel title="Step 1: Download sample file">
          <div className="text-sm text-slate-600 mb-3">{about}</div>
          <Btn onClick={sample} disabled={busy !== ''} className="inline-flex items-center gap-1.5">
            <Download size={15} aria-hidden="true" /> {busy === 'sample' ? 'Preparing…' : 'Download sample file'}
          </Btn>
        </Panel>
        <Panel title="Step 2: Check and save">
          <p className="text-sm text-slate-600 mb-3">Check the file first. Nothing is saved until you press Save, and rows with errors are never saved.</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#E4E6F2] bg-white px-3 py-2 text-sm text-slate-700 hover:border-[#7978E9] focus-within:border-[#7978E9]">
              <FileSpreadsheet size={15} className="text-[#4B49AC]" aria-hidden="true" />
              <span className="max-w-[220px] truncate">{file ? file.name : 'Choose Excel file'}</span>
              <input ref={input} type="file" accept=".xlsx" className="sr-only" disabled={busy !== ''} onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); }} />
            </label>
            <Btn kind="primary" onClick={() => send(true)} disabled={!file || busy !== '' || saved} className="inline-flex items-center gap-1.5">
              <Upload size={15} aria-hidden="true" /> {busy === 'check' ? 'Checking…' : 'Check file'}
            </Btn>
            {file && <Btn onClick={() => pick(null)} disabled={busy !== ''}>Clear</Btn>}
          </div>
        </Panel>
      </div>

      {error && <div className="mb-4" role="alert"><Notice kind="error">{error}</Notice></div>}

      {result && (
        <Panel title={saved ? 'Saved' : 'File checked, not saved yet'} actions={!saved && (
          <Btn kind="primary" onClick={() => send(false)} disabled={busy !== '' || !result.okRows}>
            {busy === 'save' ? 'Saving…' : result.okRows ? `Save ${count(result)}` : 'Nothing to save'}
          </Btn>
        )}>
          <div className="mb-4 space-y-2" aria-live="polite">
            {result.okRows > 0 && <Notice kind={saved ? 'ok' : 'info'}>{saved ? 'Saved' : 'Ready to save'}: {summary(result)}, {plural(result.students, 'student')}.</Notice>}
            {result.errorRows > 0 && (
              <Notice kind="error">
                {plural(result.errorRows, 'row')} with errors {saved ? (result.errorRows === 1 ? 'was' : 'were') : 'will be'} left out. Correct {result.errorRows === 1 ? 'it' : 'them'} in the Excel file and upload it again.
                Rows already saved are not added twice.
              </Notice>
            )}
          </div>
          {result.errorRows > 0 && (
            <label className="mb-2 flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} /> Show only rows with errors
            </label>
          )}
          {!rows.length ? <Empty>No rows to show.</Empty> : (
            <div className="overflow-x-auto rounded-xl border border-[#F0F1FA]">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#F5F7FF] text-left text-xs text-slate-500 whitespace-nowrap">
                    <th className="px-3 py-2.5 font-semibold">Row</th><th className="px-3 py-2.5 font-semibold">Student</th>
                    {cells.map((c) => <th key={c.label} className={cx('px-3 py-2.5 font-semibold', c.right && 'text-right')}>{c.label}</th>)}
                    <th className="px-3 py-2.5 font-semibold">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.row} className={cx('border-t border-[#F0F1FA] align-top', r.status === 'ERROR' && 'bg-red-50/40')}>
                      <td className="px-3 py-2 text-slate-500">{r.row}</td>
                      <td className="px-3 py-2 min-w-[150px]">
                        <div className="font-medium text-slate-900">{r.name || '—'}</div>
                        <div className="text-xs text-slate-500">{[r.admNo, r.className].filter(Boolean).join(' · ')}</div>
                      </td>
                      {cells.map((c) => <td key={c.label} className={cx('px-3 py-2 whitespace-nowrap', c.right && 'text-right tabular-nums')}>{c.show(r) || '—'}</td>)}
                      <td className="px-3 py-2 min-w-[240px]">
                        {r.status === 'ERROR' ? <Tag tone="bad">Error</Tag> : <><Tag tone="ok">{saved ? 'Saved' : 'OK'}</Tag>{okText && <span className="ml-2 text-xs text-slate-600">{okText(r)}</span>}</>}
                        {r.messages.length > 0 && <ul className="mt-1 list-disc pl-4 text-xs text-red-700">{r.messages.map((m, i) => <li key={i}>{m}</li>)}</ul>}
                        {r.warnings.length > 0 && <ul className="mt-1 list-disc pl-4 text-xs text-amber-700">{r.warnings.map((m, i) => <li key={i}>{m}</li>)}</ul>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {saved && <div className="mt-4"><Btn onClick={() => pick(null)}>Upload another file</Btn></div>}
        </Panel>
      )}
    </>
  );
}

interface DetailRow extends BaseRow { head: string; month: string; amount: number | null }

export default function FeeDetailsUpload({ yearId }: { yearId: string }) {
  return (
    <UploadSteps<DetailRow, BaseResult<DetailRow>>
      yearId={yearId} path="details" fileName="fee-details.xlsx"
      about={<>For fees outside the fee structure, such as old dues or a picnic. Fill <b>Fee Head</b>, <b>Month</b> and <b>Amount</b>. The fee head must exist in the Fee Head master.</>}
      cells={[
        { label: 'Fee head', show: (r) => r.head },
        { label: 'Month', show: (r) => r.month },
        { label: 'Amount', right: true, show: (r) => (r.amount === null ? '' : inr(r.amount)) },
      ]}
      count={(t) => plural(t.okRows, 'fee')}
      summary={(t) => <>{plural(t.okRows, 'fee')}, {inr(t.totalAmount)}</>}
    />
  );
}
