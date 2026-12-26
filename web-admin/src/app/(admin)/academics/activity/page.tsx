'use client';

/** Activity: school activity calendar and the photos of each activity. Teachers get the same page without the admin controls. */
import React from 'react';
import { apiRequest } from '@/lib/api';
import CalendarTab from './_components/CalendarTab';
import PhotosTab from './_components/PhotosTab';
import { Context, errText, Msg, Notice } from './_components/shared';

type Tab = 'calendar' | 'photos';
const TABS: Array<[Tab, string]> = [['calendar', 'Activity calendar'], ['photos', 'Activity photos']];

export default function ActivityPage() {
  const [tab, setTab] = React.useState<Tab>('calendar');
  const [openId, setOpenId] = React.useState<number | null>(null);
  const [ctx, setCtx] = React.useState<Context | null>(null);
  const [msg, setMsg] = React.useState<Msg>(null);
  React.useEffect(() => {
    let live = true;
    apiRequest<Context>('/activities/context').then((c) => { if (live) setCtx(c); }).catch((e) => { if (live) setMsg({ type: 'err', text: errText(e, 'Could not load the activities') }); });
    return () => { live = false; };
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold text-[#0f1d3a]">Activity</h1>
      <div className="flex flex-wrap gap-1 border-b border-slate-200">{TABS.map(([k, label]) => (
        <button key={k} type="button" aria-pressed={tab === k} onClick={() => { setTab(k); setOpenId(null); }} className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold cursor-pointer ${tab === k ? 'border-[#0060e0] text-[#0060e0]' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>{label}</button>))}</div>
      <Notice msg={msg} />
      {!ctx && !msg && <p className="text-sm text-slate-500">Loading</p>}
      {ctx && tab === 'calendar' && <CalendarTab ctx={ctx} onPhotos={(id) => { setOpenId(id); setTab('photos'); }} />}
      {ctx && tab === 'photos' && <PhotosTab ctx={ctx} openId={openId} setOpenId={setOpenId} />}
    </div>
  );
}
