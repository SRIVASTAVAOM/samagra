'use client';

import React from 'react';
import { apiRequest } from '@/lib/api';
import AlbumView from './AlbumView';
import { Activity, addDays, audience, card, Context, errText, fmtRange, inputCls, Msg, Notice, todayStr } from './shared';

/** Albums of the last year and the next three months; an open album shows its photos. */
export default function PhotosTab({ ctx, openId, setOpenId }: { ctx: Context; openId: number | null; setOpenId: (id: number | null) => void }) {
  const [rows, setRows] = React.useState<Activity[] | null>(null);
  const [find, setFind] = React.useState('');
  const [msg, setMsg] = React.useState<Msg>(null);
  React.useEffect(() => {
    if (openId) return;
    let live = true;
    const t = todayStr();
    apiRequest<Activity[]>(`/activities?from=${addDays(t, -365)}&to=${addDays(t, 90)}`)
      .then((r) => { if (live) setRows([...r].reverse()); })
      .catch((e) => { if (live) setMsg({ type: 'err', text: errText(e, 'Could not load the activities') }); });
    return () => { live = false; };
  }, [openId]);

  if (openId) return <AlbumView key={openId} id={openId} ctx={ctx} onBack={() => setOpenId(null)} />;
  const shown = (rows ?? []).filter((a) => a.name.toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <div className="space-y-4">
      <Notice msg={msg} />
      <input aria-label="Search activity" placeholder="Search activity" className={`${inputCls} w-full sm:w-72`} value={find} onChange={(e) => setFind(e.target.value)} />
      {!rows && !msg && <p className="text-sm text-slate-500">Loading</p>}
      {rows && !shown.length && <p className={`${card} p-5 text-sm text-slate-600`}>{rows.length ? 'No activity with this name.' : 'No activity yet. Add it in the calendar first, then upload its photos here.'}</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{shown.map((a) => (
        <button key={a.id} type="button" onClick={() => setOpenId(a.id)} className={`${card} overflow-hidden text-left cursor-pointer hover:border-[#0060e0]`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- photo from Cloudinary */}
          {a.cover_url ? <img src={a.cover_url} alt="" loading="lazy" className="h-36 w-full object-cover" /> : <div className="flex h-36 items-center justify-center bg-slate-100 text-sm text-slate-500">No photos yet</div>}
          <div className="p-3"><p className="truncate font-semibold text-slate-900">{a.name}</p><p className="truncate text-sm text-slate-600">{fmtRange(a)} · {audience(a)}</p>
            <p className="text-xs text-slate-500">{a.photo_count} of {ctx.max_photos} photos{ctx.role === 'ADMIN' && a.website_count ? `, ${a.website_count} on website` : ''}</p></div>
        </button>))}</div>
    </div>
  );
}
