'use client';

/**
 * TC template editor (Document Template Engine).
 * Mixed layout: the numbered field list flows by itself (reorder, show/hide,
 * relabel, spacing), while text, images (logo, signature, stamp) and lines are
 * placed freely on the A4 page by dragging. "PDF preview" shows the exact
 * output from the server. Each save is a new version; issued TCs keep theirs.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, Image as ImageIcon, Minus, Plus, RefreshCw, Trash2, Type, Upload } from 'lucide-react';
import { docApi, docBlob, docUpload, type Asset, type DocField, type Item, type Layout } from '@/lib/docApi';
import { Btn, Empty, Field, Input, Notice, Panel, Select, Tabs, Tag, cx, useDialog, useToast } from '@/components/fees/ui';

const PX = 3; // screen pixels per mm (A4 = 630 x 891 px)
const PT_MM = 25.4 / 72; // mm per point
const FONT_CSS: Record<string, string> = { TIMES: '"Times New Roman", Times, serif', HELVETICA: 'Helvetica, Arial, sans-serif', COURIER: '"Courier New", Courier, monospace' };
const r1 = (v: number) => Math.round(v * 2) / 2; // 0.5 mm steps
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const uid = () => Math.random().toString(36).slice(2, 9);

type Sel = { kind: 'item'; id: string } | { kind: 'flow' } | null;
interface TemplateResp { saved: boolean; versionNo: number | null; layout: Layout; versions: { id: number; version_no: number; note: string | null; created_at: string; created_by_name: string; issued: number }[] }

export function TemplateEditor({ schoolId, canPreviewStudent = true }: { schoolId?: string | null; canPreviewStudent?: boolean }) {
  const toast = useToast();
  const ask = useDialog();
  const [fields, setFields] = useState<DocField[]>([]);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [meta, setMeta] = useState<Omit<TemplateResp, 'layout'> | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [urls, setUrls] = useState<Record<number, string>>({});
  const [sel, setSel] = useState<Sel>(null);
  const [tab, setTab] = useState<'page' | 'fields' | 'items'>('fields');
  const [view, setView] = useState<'design' | 'pdf'>('design');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [types, t, a] = await Promise.all([
        docApi<{ type: string; fields: DocField[] }[]>('GET', '/types', undefined, schoolId),
        docApi<TemplateResp>('GET', '/templates/tc', undefined, schoolId),
        docApi<Asset[]>('GET', '/assets', undefined, schoolId),
      ]);
      setFields(types.find((x) => x.type === 'TC')?.fields ?? []);
      const { layout: l, ...m } = t;
      setLayout(l); setMeta(m); setAssets(a); setDirty(false); setError(null);
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      setError(err.statusCode === 404 ? 'Document templates are not available on the server yet. Deploy the latest backend, then reload this page.' : err.message ?? 'Could not load');
    }
  }, [schoolId]);
  // The parent remounts the editor (key) when the school changes
  useEffect(() => { load(); }, [load]);

  // Image / PDF files shown on the design canvas
  useEffect(() => {
    if (!layout) return;
    const ids = [layout.background.assetId, ...layout.items.map((i) => i.assetId)].filter((x): x is number => !!x && !urls[x]);
    ids.forEach(async (id) => {
      try {
        const blob = await docBlob('GET', `/assets/${id}/file`, undefined, schoolId);
        const src = blob.type === 'application/pdf' ? await pdfToImage(blob) : URL.createObjectURL(blob);
        setUrls((u) => ({ ...u, [id]: src }));
      } catch { setUrls((u) => ({ ...u, [id]: '' })); }
    });
  }, [layout, schoolId, urls]);

  const update = (fn: (l: Layout) => Layout) => { setLayout((l) => (l ? fn(l) : l)); setDirty(true); };
  const setItem = (id: string, patch: Partial<Item>) => update((l) => ({ ...l, items: l.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
  const selected = sel?.kind === 'item' ? layout?.items.find((i) => i.id === sel.id) ?? null : null;

  const save = async () => {
    if (!layout) return;
    const v = await ask({ heading: 'Save template', text: 'A new version is saved. TCs already issued keep the version they were issued with.', confirm: 'Save',
      fields: [{ name: 'note', label: 'What changed (optional)', placeholder: 'e.g. New letterhead' }] });
    if (!v) return;
    setBusy(true);
    try {
      const r = await docApi<{ versionNo: number }>('POST', '/templates/tc', { layout, ...(v.note?.trim() ? { note: v.note.trim() } : {}) }, schoolId);
      toast(`Template saved as version ${r.versionNo}`);
      await load();
    } catch (e: unknown) { toast((e as Error).message, true); } finally { setBusy(false); }
  };

  const loadVersion = async (id: string) => {
    if (!id) return;
    if (dirty && !(await ask({ heading: 'Discard changes?', text: 'Unsaved changes in the editor will be lost.', confirm: 'Open version', danger: true }))) return;
    try {
      const v = await docApi<{ version_no: number; layout: Layout }>('GET', `/templates/tc/versions/${id}`, undefined, schoolId);
      setLayout(v.layout); setDirty(true); setSel(null);
      toast(`Version ${v.version_no} opened. Save to make it the current design.`);
    } catch (e: unknown) { toast((e as Error).message, true); }
  };

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!layout || !meta) return <Panel><Empty>Loading…</Empty></Panel>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 shadow-[0_2px_10px_rgba(75,73,172,0.06)]">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <b className="text-slate-800">Transfer Certificate</b>
          {meta.saved ? <Tag tone="ok">Version {meta.versionNo}</Tag> : <Tag tone="hold">Not saved yet: default design</Tag>}
          {dirty && <Tag tone="hold">Unsaved changes</Tag>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {meta.versions.length > 0 && (
            <Select aria-label="Open a saved version" className="w-56 py-1.5" value="" onChange={(e) => loadVersion(e.target.value)}>
              <option value="">Saved versions…</option>
              {meta.versions.map((v) => <option key={v.id} value={v.id}>v{v.version_no} · {new Date(v.created_at).toLocaleDateString('en-IN')} · {v.created_by_name}{v.issued ? ` · ${v.issued} TC` : ''}{v.note ? ` · ${v.note}` : ''}</option>)}
            </Select>
          )}
          <Btn size="sm" onClick={async () => {
            if (await ask({ heading: 'Start from the default design?', text: 'The editor is reset to the standard TC design. Nothing is saved until you click Save.', confirm: 'Reset', danger: true })) {
              try {
                setLayout(await docApi<Layout>('GET', '/templates/tc/default', undefined, schoolId));
                setDirty(true); setSel(null);
              } catch (e: unknown) { toast((e as Error).message, true); }
            }
          }}>Reset</Btn>
          <Btn kind="primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save template'}</Btn>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)] items-start">
        <div className="space-y-4">
          <Tabs value={tab} onChange={setTab} items={[['page', 'Page & letterhead'], ['fields', 'Fields'], ['items', 'Text & images']]} />
          {tab === 'page' && <PagePanel layout={layout} update={update} assets={assets} schoolId={schoolId} onUploaded={(a) => setAssets((x) => [a, ...x])} />}
          {tab === 'fields' && <FieldsPanel layout={layout} update={update} fields={fields} />}
          {tab === 'items' && (
            <ItemsPanel layout={layout} update={update} fields={fields} assets={assets} selected={selected} schoolId={schoolId}
              select={(id) => setSel(id ? { kind: 'item', id } : null)} setItem={setItem} onUploaded={(a) => setAssets((x) => [a, ...x])} />
          )}
        </div>

        <div>
          <div className="mb-3 inline-flex rounded-lg border border-slate-200 bg-white p-0.5" role="group" aria-label="View">
            {([['design', 'Design'], ['pdf', 'PDF preview']] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}
                className={cx('px-3 py-1.5 text-sm rounded-md cursor-pointer', view === k ? 'bg-[#4B49AC] text-white' : 'text-slate-700 hover:bg-slate-100')}>{l}</button>
            ))}
          </div>
          {view === 'design'
            ? <Canvas layout={layout} fields={fields} urls={urls} sel={sel} setSel={(s) => { setSel(s); if (s?.kind === 'item') setTab('items'); if (s?.kind === 'flow') setTab('fields'); }} update={update} setItem={setItem} />
            : <PdfPreview layout={layout} schoolId={schoolId} canPreviewStudent={canPreviewStudent} />}
          {view === 'design' && <p className="mt-2 text-xs text-slate-500">Drag text, images and lines to place them; drag the corner to resize. Drag the field list to move it up or down. Arrow keys move the selected item (Shift = 5 mm). Use PDF preview to see the exact print.</p>}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Design canvas
// ---------------------------------------------------------------------------
function Canvas({ layout, fields, urls, sel, setSel, update, setItem }: {
  layout: Layout; fields: DocField[]; urls: Record<number, string>; sel: Sel; setSel: (s: Sel) => void;
  update: (fn: (l: Layout) => Layout) => void; setItem: (id: string, p: Partial<Item>) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const sample = useMemo(() => Object.fromEntries([...fields.map((f) => [f.key, f.sample]), ...layout.customFields.map((c) => [c.key, `(${c.label})`])]), [fields, layout.customFields]);
  const fill = (t: string) => t.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/g, (_, k) => sample[k] ?? `{{${k}}}`);
  const pt = (size: number) => size * PT_MM * PX; // font size in px
  const m = layout.page.margins;
  const f = layout.flow;

  const drag = (e: React.PointerEvent, kind: 'move' | 'resize' | 'flow', item?: Item) => {
    e.preventDefault(); e.stopPropagation();
    const sx = e.clientX, sy = e.clientY;
    const start = item ? { x: item.x, y: item.y, w: item.w, h: item.h } : { x: 0, y: f.top, w: 0, h: 0 };
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / PX, dy = (ev.clientY - sy) / PX;
      if (kind === 'flow') update((l) => ({ ...l, flow: { ...l.flow, top: clamp(r1(start.y + dy), 0, 280) } }));
      else if (kind === 'move' && item) setItem(item.id, { x: clamp(r1(start.x + dx), 0, 210 - start.w), y: clamp(r1(start.y + dy), 0, 297 - start.h) });
      else if (item) setItem(item.id, { w: clamp(r1(start.w + dx), 2, 210 - start.x), h: clamp(r1(start.h + dy), item.type === 'LINE' ? 0 : 2, 297 - start.y) });
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (sel?.kind !== 'item') return;
    const it = layout.items.find((i) => i.id === sel.id);
    if (!it) return;
    const step = e.shiftKey ? 5 : 0.5;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (d) { e.preventDefault(); setItem(it.id, { x: clamp(it.x + d[0], 0, 210 - it.w), y: clamp(it.y + d[1], 0, 297 - it.h) }); }
  };

  const visible = f.fields.filter((x) => x.visible);
  return (
    <div className="overflow-auto rounded-2xl bg-slate-200/70 p-4">
      <div ref={box} tabIndex={0} onKeyDown={onKey} onPointerDown={() => setSel(null)}
        className="relative mx-auto bg-white shadow-lg outline-none" style={{ width: 210 * PX, height: 297 * PX, fontFamily: FONT_CSS[layout.font.family], color: layout.font.color }}>
        {layout.background.assetId && urls[layout.background.assetId] && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={urls[layout.background.assetId]} alt="" className="pointer-events-none absolute inset-0 h-full w-full select-none" draggable={false} />
        )}
        {/* margins guide */}
        <div className="pointer-events-none absolute border border-dashed border-sky-300/70" style={{ left: m.left * PX, top: m.top * PX, right: m.right * PX, bottom: m.bottom * PX }} />

        {/* Field list (flow) */}
        <div onPointerDown={(e) => { setSel({ kind: 'flow' }); drag(e, 'flow'); }}
          className={cx('absolute cursor-ns-resize rounded-sm', sel?.kind === 'flow' ? 'ring-2 ring-[#4B49AC]' : 'hover:ring-1 hover:ring-sky-400')}
          style={{ left: m.left * PX, top: f.top * PX, width: (210 - m.left - m.right) * PX, fontSize: pt(f.fontSize), lineHeight: 1.25 }}>
          {visible.map((row, i) => (
            <div key={row.key} className="flex" style={{ marginBottom: f.lineGap * PX }}>
              {f.numbered && <span style={{ width: 8 * PX, flexShrink: 0 }}>{i + 1}.</span>}
              <span style={{ width: (f.labelWidth - 3) * PX, flexShrink: 0, fontWeight: f.labelBold ? 700 : 400 }}>{row.label}</span>
              <span style={{ width: 4 * PX, flexShrink: 0 }}>:</span>
              <span style={{ fontWeight: f.valueBold ? 700 : 400, textDecoration: f.underlineValues ? 'underline' : undefined }}>{sample[row.key] ?? ''}</span>
            </div>
          ))}
          {!visible.length && <div className="text-xs text-slate-400">No fields shown</div>}
        </div>

        {/* Free items */}
        {layout.items.map((it) => {
          const on = sel?.kind === 'item' && sel.id === it.id;
          return (
            <div key={it.id} onPointerDown={(e) => { setSel({ kind: 'item', id: it.id }); drag(e, 'move', it); }}
              className={cx('absolute cursor-move', on ? 'ring-2 ring-[#4B49AC]' : 'hover:ring-1 hover:ring-sky-400')}
              style={{ left: it.x * PX, top: it.y * PX, width: it.w * PX, height: Math.max(it.h * PX, it.type === 'LINE' ? 4 : 0) }}>
              {it.type === 'TEXT' && (
                <div style={{
                  fontSize: pt(it.fontSize ?? layout.font.size), lineHeight: 1.25, fontWeight: it.bold ? 700 : 400, fontStyle: it.italic ? 'italic' : undefined,
                  textDecoration: it.underline ? 'underline' : undefined, textAlign: (it.align ?? 'LEFT').toLowerCase() as 'left' | 'center' | 'right', color: it.color,
                  whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
                }}>{fill(it.text ?? '') || <span className="text-slate-300">Text</span>}</div>
              )}
              {it.type === 'IMAGE' && (it.assetId && urls[it.assetId]
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={urls[it.assetId]} alt="" draggable={false} className="pointer-events-none h-full w-full object-contain select-none" />
                : <div className="flex h-full w-full items-center justify-center border border-dashed border-slate-300 text-[10px] text-slate-400">Image</div>)}
              {it.type === 'LINE' && <div className="absolute left-0 top-0 w-full border-t" style={{ borderColor: it.color ?? layout.font.color }} />}
              {on && <span onPointerDown={(e) => drag(e, 'resize', it)} className="absolute -right-1.5 -bottom-1.5 h-3 w-3 cursor-nwse-resize rounded-sm border border-white bg-[#4B49AC]" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Renders the first page of a PDF letterhead to an image for the canvas. */
async function pdfToImage(blob: Blob): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  const page = await doc.getPage(1);
  const vp = page.getViewport({ scale: 2 });
  const canvas = document.createElement('canvas');
  canvas.width = vp.width; canvas.height = vp.height;
  await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport: vp }).promise;
  return canvas.toDataURL('image/png');
}

// ---------------------------------------------------------------------------
// Side panels
// ---------------------------------------------------------------------------
function Num({ label, value, onChange, min = 0, max = 297, step = 0.5 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number }) {
  return (
    <Field label={label}>
      <Input type="number" min={min} max={max} step={step} value={value} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(clamp(v, min, max)); }} />
    </Field>
  );
}

function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />{label}</label>;
}

function UploadButton({ kinds, schoolId, onUploaded }: { kinds: [string, string][]; schoolId?: string | null; onUploaded: (a: Asset) => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState(kinds[0][0]);
  const [busy, setBusy] = useState(false);
  const go = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast('The file is larger than 5 MB', true); return; }
    const fd = new FormData(); fd.append('kind', kind); fd.append('file', file);
    setBusy(true);
    try { const a = await docUpload<Asset>('/assets', fd, schoolId); onUploaded(a); toast(`${file.name} uploaded`); }
    catch (e: unknown) { toast((e as Error).message, true); }
    finally { setBusy(false); if (input.current) input.current.value = ''; }
  };
  return (
    <div className="flex items-center gap-2">
      {kinds.length > 1 && (
        <Select aria-label="File type" className="w-32 py-1.5" value={kind} onChange={(e) => setKind(e.target.value)}>
          {kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
      )}
      <input ref={input} type="file" accept="image/png,image/jpeg,application/pdf" className="hidden" onChange={(e) => go(e.target.files?.[0])} />
      <Btn size="sm" disabled={busy} onClick={() => input.current?.click()}><Upload size={13} className="inline -mt-0.5 mr-1" aria-hidden="true" />{busy ? 'Uploading…' : `Upload ${kinds.length > 1 ? '' : kinds[0][1].toLowerCase()}`}</Btn>
    </div>
  );
}

function PagePanel({ layout, update, assets, schoolId, onUploaded }: { layout: Layout; update: (fn: (l: Layout) => Layout) => void; assets: Asset[]; schoolId?: string | null; onUploaded: (a: Asset) => void }) {
  const m = layout.page.margins;
  const setM = (k: keyof typeof m, v: number) => update((l) => ({ ...l, page: { margins: { ...l.page.margins, [k]: v } } }));
  const letterheads = assets.filter((a) => a.kind === 'LETTERHEAD');
  return (
    <Panel title="Page & letterhead">
      <div className="space-y-4">
        <div>
          <Field label="Letterhead (covers the whole A4 page)">
            <Select value={layout.background.assetId ?? ''} onChange={(e) => update((l) => ({ ...l, background: { assetId: e.target.value ? Number(e.target.value) : null } }))}>
              <option value="">No letterhead (plain paper)</option>
              {letterheads.map((a) => <option key={a.id} value={a.id}>{a.file_name}</option>)}
            </Select>
          </Field>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500">A4 image (PNG/JPG) or PDF, up to 5 MB.</span>
            <UploadButton kinds={[['LETTERHEAD', 'Letterhead']]} schoolId={schoolId} onUploaded={(a) => { onUploaded(a); update((l) => ({ ...l, background: { assetId: a.id } })); }} />
          </div>
          {layout.background.assetId && <p className="mt-2 text-xs text-slate-500">With a printed letterhead, remove the school name and address texts under Text &amp; images so they do not print twice.</p>}
        </div>
        <div className="grid grid-cols-4 gap-2">
          <Num label="Top (mm)" value={m.top} onChange={(v) => setM('top', v)} max={150} />
          <Num label="Right" value={m.right} onChange={(v) => setM('right', v)} max={100} />
          <Num label="Bottom" value={m.bottom} onChange={(v) => setM('bottom', v)} max={150} />
          <Num label="Left" value={m.left} onChange={(v) => setM('left', v)} max={100} />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Font">
            <Select value={layout.font.family} onChange={(e) => update((l) => ({ ...l, font: { ...l.font, family: e.target.value as Layout['font']['family'] } }))}>
              <option value="TIMES">Times</option><option value="HELVETICA">Helvetica</option><option value="COURIER">Courier</option>
            </Select>
          </Field>
          <Num label="Text size (pt)" value={layout.font.size} onChange={(v) => update((l) => ({ ...l, font: { ...l.font, size: v } }))} min={6} max={20} />
          <Field label="Colour"><Input type="color" className="h-[38px] p-1" value={layout.font.color} onChange={(e) => update((l) => ({ ...l, font: { ...l.font, color: e.target.value } }))} /></Field>
        </div>
      </div>
    </Panel>
  );
}

function FieldsPanel({ layout, update, fields }: { layout: Layout; update: (fn: (l: Layout) => Layout) => void; fields: DocField[] }) {
  const f = layout.flow;
  const setF = (patch: Partial<Layout['flow']>) => update((l) => ({ ...l, flow: { ...l.flow, ...patch } }));
  const rows = f.fields;
  const setRows = (r: Layout['flow']['fields']) => setF({ fields: r });
  const [add, setAdd] = useState('');
  const [custom, setCustom] = useState('');
  const [dragI, setDragI] = useState<number | null>(null);
  const used = new Set(rows.map((r) => r.key));
  const options = [...fields.filter((x) => !['tc_no', 'issue_date'].includes(x.key)), ...layout.customFields.map((c) => ({ key: c.key, label: c.label, group: 'Custom', source: 'manual' as const, sample: '' }))]
    .filter((x) => !used.has(x.key));
  const groups = [...new Set(options.map((o) => o.group))];
  const sourceOf = (k: string) => fields.find((x) => x.key === k)?.source ?? 'manual';

  const move = (i: number, j: number) => {
    if (j < 0 || j >= rows.length || i === j) return;
    const next = [...rows]; const [r] = next.splice(i, 1); next.splice(j, 0, r); setRows(next);
  };
  const addCustom = () => {
    const label = custom.trim();
    if (!label) return;
    let key = `custom_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || uid()}`;
    while (layout.customFields.some((c) => c.key === key)) key = `${key.slice(0, 33)}_${uid().slice(0, 4)}`;
    update((l) => ({ ...l, customFields: [...l.customFields, { key, label }], flow: { ...l.flow, fields: [...l.flow.fields, { key, label, visible: true }] } }));
    setCustom('');
  };

  return (
    <Panel title="Field list">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <Num label="Starts at (mm from top)" value={f.top} onChange={(v) => setF({ top: v })} max={280} />
          <Num label="Label width (mm)" value={f.labelWidth} onChange={(v) => setF({ labelWidth: v })} min={20} max={180} />
          <Num label="Gap between rows (mm)" value={f.lineGap} onChange={(v) => setF({ lineGap: v })} max={30} step={0.2} />
          <Num label="Text size (pt)" value={f.fontSize} onChange={(v) => setF({ fontSize: v })} min={6} max={20} />
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <Toggle label="Number the rows" on={f.numbered} set={(v) => setF({ numbered: v })} />
          <Toggle label="Bold labels" on={f.labelBold} set={(v) => setF({ labelBold: v })} />
          <Toggle label="Bold values" on={f.valueBold} set={(v) => setF({ valueBold: v })} />
          <Toggle label="Underline values" on={f.underlineValues} set={(v) => setF({ underlineValues: v })} />
        </div>

        <ul className="divide-y divide-slate-100 rounded-xl border border-[#F0F1FA]">
          {rows.map((r, i) => (
            <li key={r.key} draggable onDragStart={() => setDragI(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (dragI !== null) move(dragI, i); setDragI(null); }}
              className={cx('flex items-center gap-1.5 px-2 py-1.5', dragI === i && 'opacity-50', !r.visible && 'bg-slate-50')}>
              <GripVertical size={14} className="shrink-0 cursor-grab text-slate-400" aria-hidden="true" />
              <input type="checkbox" checked={r.visible} aria-label={`Show ${r.label}`} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, visible: e.target.checked } : x)))} />
              <input value={r.label} aria-label="Label" onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                className="min-w-0 flex-1 rounded border border-transparent px-1 py-0.5 text-sm hover:border-slate-200 focus:border-[#7978E9] focus:outline-none" />
              <span title={sourceOf(r.key) === 'auto' ? 'Filled from the ERP' : 'Entered when issuing'} className={cx('shrink-0 rounded px-1 text-[10px] font-semibold', sourceOf(r.key) === 'auto' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700')}>
                {sourceOf(r.key) === 'auto' ? 'AUTO' : 'MANUAL'}
              </span>
              <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, i - 1)} className="p-0.5 text-slate-500 disabled:opacity-30"><ArrowUp size={13} /></button>
              <button type="button" aria-label="Move down" disabled={i === rows.length - 1} onClick={() => move(i, i + 1)} className="p-0.5 text-slate-500 disabled:opacity-30"><ArrowDown size={13} /></button>
              <button type="button" aria-label={`Remove ${r.label}`} onClick={() => setRows(rows.filter((_, j) => j !== i))} className="p-0.5 text-slate-400 hover:text-red-600"><Trash2 size={13} /></button>
            </li>
          ))}
          {!rows.length && <li className="px-3 py-4 text-center text-sm text-slate-500">No fields. Add some below.</li>}
        </ul>

        <div className="flex gap-2">
          <Select aria-label="Add a field" value={add} onChange={(e) => setAdd(e.target.value)} className="flex-1">
            <option value="">Add an ERP field…</option>
            {groups.map((g) => <optgroup key={g} label={g}>{options.filter((o) => o.group === g).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</optgroup>)}
          </Select>
          <Btn size="sm" disabled={!add} onClick={() => { const o = options.find((x) => x.key === add); if (o) setRows([...rows, { key: o.key, label: o.label, visible: true }]); setAdd(''); }}><Plus size={13} className="inline -mt-0.5" aria-hidden="true" /> Add</Btn>
        </div>
        <div className="flex gap-2">
          <Input value={custom} maxLength={200} placeholder="New custom field, e.g. House" onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addCustom(); }} />
          <Btn size="sm" disabled={!custom.trim()} onClick={addCustom}>Add custom</Btn>
        </div>
        <p className="text-xs text-slate-500">AUTO fields are filled from the ERP; MANUAL ones are typed when issuing. Every value can still be corrected before issuing a TC.</p>
      </div>
    </Panel>
  );
}

function ItemsPanel({ layout, update, fields, assets, selected, select, setItem, schoolId, onUploaded }: {
  layout: Layout; update: (fn: (l: Layout) => Layout) => void; fields: DocField[]; assets: Asset[]; selected: Item | null;
  select: (id: string | null) => void; setItem: (id: string, p: Partial<Item>) => void; schoolId?: string | null; onUploaded: (a: Asset) => void;
}) {
  const images = assets.filter((a) => a.kind !== 'LETTERHEAD');
  const addItem = (it: Omit<Item, 'id'>) => { const id = uid(); update((l) => ({ ...l, items: [...l.items, { id, ...it }] })); select(id); };
  const all = [...fields, ...layout.customFields.map((c) => ({ key: c.key, label: c.label }))];
  const label = (it: Item) => it.type === 'TEXT' ? (it.text || 'Text').slice(0, 40) : it.type === 'IMAGE' ? (assets.find((a) => a.id === it.assetId)?.file_name ?? 'Image') : 'Line';

  return (
    <div className="space-y-4">
      <Panel title="Text & images">
        <div className="flex flex-wrap gap-2 mb-3">
          <Btn size="sm" onClick={() => addItem({ type: 'TEXT', x: 20, y: 100, w: 80, h: 6, text: 'New text', fontSize: layout.font.size })}><Type size={13} className="inline -mt-0.5 mr-1" aria-hidden="true" />Text</Btn>
          <Btn size="sm" onClick={() => addItem({ type: 'IMAGE', x: 150, y: 250, w: 40, h: 18, assetId: images[0]?.id ?? null })}><ImageIcon size={13} className="inline -mt-0.5 mr-1" aria-hidden="true" />Image</Btn>
          <Btn size="sm" onClick={() => addItem({ type: 'LINE', x: 15, y: 120, w: 180, h: 0 })}><Minus size={13} className="inline -mt-0.5 mr-1" aria-hidden="true" />Line</Btn>
        </div>
        <ul className="max-h-60 overflow-auto divide-y divide-slate-100 rounded-xl border border-[#F0F1FA]">
          {layout.items.map((it) => (
            <li key={it.id}>
              <button type="button" onClick={() => select(it.id)} className={cx('flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm cursor-pointer', selected?.id === it.id ? 'bg-[#F5F7FF] text-[#4B49AC] font-medium' : 'hover:bg-slate-50')}>
                <span className="w-12 shrink-0 text-[10px] font-semibold text-slate-400">{it.type}</span><span className="truncate">{label(it)}</span>
              </button>
            </li>
          ))}
          {!layout.items.length && <li className="px-3 py-4 text-center text-sm text-slate-500">Nothing placed yet.</li>}
        </ul>
      </Panel>

      {selected && (
        <Panel title={`Selected ${selected.type.toLowerCase()}`} actions={<Btn size="sm" kind="danger" onClick={() => { update((l) => ({ ...l, items: l.items.filter((i) => i.id !== selected.id) })); select(null); }}><Trash2 size={13} className="inline -mt-0.5" aria-hidden="true" /> Remove</Btn>}>
          <div className="space-y-3">
            {selected.type === 'TEXT' && (
              <>
                <Field label="Text" hint="Fields in {{ }} are filled for each student, e.g. {{student_name}}">
                  <textarea rows={3} className="w-full rounded-lg border border-[#E4E6F2] px-3 py-2 text-sm focus:border-[#7978E9] focus:outline-none" value={selected.text ?? ''} onChange={(e) => setItem(selected.id, { text: e.target.value })} />
                </Field>
                <Select aria-label="Insert a field" value="" onChange={(e) => { if (e.target.value) setItem(selected.id, { text: `${selected.text ?? ''}{{${e.target.value}}}` }); }}>
                  <option value="">Insert a field…</option>
                  {all.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                </Select>
                <div className="grid grid-cols-3 gap-2">
                  <Num label="Size (pt)" value={selected.fontSize ?? layout.font.size} onChange={(v) => setItem(selected.id, { fontSize: v })} min={5} max={72} />
                  <Field label="Align">
                    <Select value={selected.align ?? 'LEFT'} onChange={(e) => setItem(selected.id, { align: e.target.value as Item['align'] })}>
                      <option value="LEFT">Left</option><option value="CENTER">Centre</option><option value="RIGHT">Right</option>
                    </Select>
                  </Field>
                  <Field label="Colour"><Input type="color" className="h-[38px] p-1" value={selected.color ?? layout.font.color} onChange={(e) => setItem(selected.id, { color: e.target.value })} /></Field>
                </div>
                <div className="flex gap-4">
                  <Toggle label="Bold" on={!!selected.bold} set={(v) => setItem(selected.id, { bold: v })} />
                  <Toggle label="Italic" on={!!selected.italic} set={(v) => setItem(selected.id, { italic: v })} />
                  <Toggle label="Underline" on={!!selected.underline} set={(v) => setItem(selected.id, { underline: v })} />
                </div>
              </>
            )}
            {selected.type === 'IMAGE' && (
              <>
                <Field label="Image">
                  <Select value={selected.assetId ?? ''} onChange={(e) => setItem(selected.id, { assetId: e.target.value ? Number(e.target.value) : null })}>
                    <option value="">Choose an image…</option>
                    {images.map((a) => <option key={a.id} value={a.id}>{a.kind.charAt(0) + a.kind.slice(1).toLowerCase()}: {a.file_name}</option>)}
                  </Select>
                </Field>
                <UploadButton kinds={[['SIGNATURE', 'Signature'], ['STAMP', 'Stamp'], ['LOGO', 'Logo'], ['IMAGE', 'Other']]} schoolId={schoolId}
                  onUploaded={(a) => { onUploaded(a); setItem(selected.id, { assetId: a.id }); }} />
              </>
            )}
            <div className="grid grid-cols-4 gap-2">
              <Num label="X (mm)" value={selected.x} onChange={(v) => setItem(selected.id, { x: v })} max={210} />
              <Num label="Y (mm)" value={selected.y} onChange={(v) => setItem(selected.id, { y: v })} max={297} />
              <Num label="Width" value={selected.w} onChange={(v) => setItem(selected.id, { w: v })} max={210} />
              {selected.type !== 'LINE' && <Num label="Height" value={selected.h} onChange={(v) => setItem(selected.id, { h: v })} max={297} />}
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Exact PDF preview
// ---------------------------------------------------------------------------
function PdfPreview({ layout, schoolId, canPreviewStudent }: { layout: Layout; schoolId?: string | null; canPreviewStudent: boolean }) {
  const toast = useToast();
  const [src, setSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ id: string; name: string; admission_number: string; class_name: string | null }[]>([]);
  const [student, setStudent] = useState<{ id: string; name: string } | null>(null);
  const key = JSON.stringify({ layout, s: student?.id });

  const render = useCallback(async () => {
    setBusy(true);
    try {
      const blob = await docBlob('POST', '/templates/tc/preview', { layout, ...(student ? { studentId: student.id } : {}) }, schoolId);
      setSrc((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(blob); });
    } catch (e: unknown) { toast((e as Error).message, true); } finally { setBusy(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, schoolId, toast]);
  useEffect(() => { const t = setTimeout(render, 400); return () => clearTimeout(t); }, [render]);

  useEffect(() => {
    if (!canPreviewStudent || q.trim().length < 2) return;
    let live = true;
    const t = setTimeout(() => {
      docApi<typeof found>('GET', `/tc/students?q=${encodeURIComponent(q.trim())}`).then((r) => { if (live) setFound(r); }).catch(() => { if (live) setFound([]); });
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, canPreviewStudent]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {canPreviewStudent && (
          <div className="relative w-72">
            <Input placeholder="Preview with a student (name or adm. no)" value={q} onChange={(e) => setQ(e.target.value)} />
            {q.trim().length >= 2 && found.length > 0 && (
              <ul className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                {found.map((s) => (
                  <li key={s.id}><button type="button" className="w-full px-3 py-1.5 text-left text-sm hover:bg-[#F5F7FF] cursor-pointer" onClick={() => { setStudent({ id: s.id, name: s.name }); setQ(''); setFound([]); }}>
                    {s.name} <span className="text-slate-500">· {s.admission_number}{s.class_name ? ` · ${s.class_name}` : ''}</span></button></li>
                ))}
              </ul>
            )}
          </div>
        )}
        <span className="text-sm text-slate-600">{student ? <>Showing <b>{student.name}</b> <button type="button" className="ml-1 text-sky-700 underline" onClick={() => setStudent(null)}>use sample data</button></> : 'Showing sample data'}</span>
        <Btn size="sm" onClick={render} disabled={busy}><RefreshCw size={13} className={cx('inline -mt-0.5 mr-1', busy && 'animate-spin')} aria-hidden="true" />Refresh</Btn>
      </div>
      {src ? <iframe title="TC PDF preview" src={src} className="h-[900px] w-full rounded-xl border border-slate-200 bg-white" /> : <Panel><Empty>Preparing preview…</Empty></Panel>}
    </div>
  );
}
