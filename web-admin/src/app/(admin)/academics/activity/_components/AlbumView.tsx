'use client';

import React from 'react';
import { apiRequest } from '@/lib/api';
import { Album, audience, btnPrimary, btnSecondary, card, Context, errText, fmtRange, inputCls, Msg, Notice, Photo, uploadPhoto } from './shared';

export default function AlbumView({ id, ctx, onBack }: { id: number; ctx: Context; onBack: () => void }) {
  const admin = ctx.role === 'ADMIN';
  const [album, setAlbum] = React.useState<Album | null>(null);
  const [msg, setMsg] = React.useState<Msg>(null);
  const [progress, setProgress] = React.useState('');
  React.useEffect(() => {
    let live = true;
    apiRequest<Album>(`/activities/${id}`).then((a) => { if (live) setAlbum(a); }).catch((e) => { if (live) setMsg({ type: 'err', text: errText(e, 'Could not load the photos') }); });
    return () => { live = false; };
  }, [id]);
  const setPhotos = (fn: (p: Photo[]) => Photo[]) => setAlbum((a) => (a ? { ...a, photos: fn(a.photos) } : a));

  const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target, all = [...(input.files ?? [])];
    input.value = '';
    if (!album || !all.length) return;
    const free = ctx.max_photos - album.photos.length, files = all.slice(0, free), failed: string[] = [];
    setMsg(null);
    let done = 0;
    for (const [i, file] of files.entries()) {
      setProgress(`Uploading ${i + 1} of ${files.length}`);
      try { const p = await uploadPhoto(id, file); done += 1; setPhotos((x) => [...x, p]); } catch (err) { failed.push(`${file.name}: ${errText(err, 'not uploaded')}`); }
    }
    setProgress('');
    if (all.length > files.length) failed.push(`${all.length - files.length} photo(s) left out, because the limit is ${ctx.max_photos}`);
    setMsg(failed.length ? { type: 'err', text: `${done} uploaded. ${failed.join('. ')}` } : { type: 'ok', text: `${done} photo(s) uploaded` });
  };
  const change = async (p: Photo, body: Partial<Pick<Photo, 'caption' | 'on_website'>>) => {
    try { const n = await apiRequest<Photo>(`/activities/photos/${p.id}`, { method: 'PATCH', body: JSON.stringify(body) }); setPhotos((x) => x.map((y) => (y.id === p.id ? n : y))); setMsg(null); } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not change the photo') }); }
  };
  const remove = async (p: Photo) => {
    if (!window.confirm('Delete this photo? This cannot be undone.')) return;
    try { await apiRequest(`/activities/photos/${p.id}`, { method: 'DELETE' }); setPhotos((x) => x.filter((y) => y.id !== p.id)); setMsg({ type: 'ok', text: 'Photo deleted' }); } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not delete the photo') }); }
  };

  return (
    <div className="space-y-4">
      <button type="button" className={`${btnSecondary} h-9`} onClick={onBack}>‹ All activities</button>
      <Notice msg={msg} />
      {!album && !msg && <p className="text-sm text-slate-500">Loading</p>}
      {album && <section className={`${card} p-5`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-lg font-bold text-[#0f1d3a]">{album.name}</h2><p className="text-sm text-slate-600">{fmtRange(album)} · {audience(album)} · {album.photos.length} of {ctx.max_photos} photos</p></div>
          {album.can_upload && album.photos.length < ctx.max_photos && (
            <label className={`${btnPrimary} focus-within:ring-2 focus-within:ring-[#0060e0]/40 ${progress ? 'pointer-events-none opacity-60' : ''}`}><span aria-live="polite">{progress || 'Upload photos'}</span><input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={!!progress} onChange={upload} /></label>)}
        </div>
        {!album.can_upload && !album.photos.length && <p className="text-sm text-slate-600">No photos yet. The admin has not allowed teachers to upload here.</p>}
        {album.can_upload && !album.photos.length && <p className="text-sm text-slate-600">No photos yet. Choose photos to upload; you can select many together.</p>}
        {admin && album.photos.length > 0 && <p className="mb-3 text-sm text-slate-600">{album.photos.filter((p) => p.on_website).length} photo(s) shown on the school website. Anyone can see these.</p>}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">{album.photos.map((p) => (
          <figure key={p.id} className="space-y-1.5">
            {/* eslint-disable-next-line @next/next/no-img-element -- photo from Cloudinary */}
            <a href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={p.caption || album.name} loading="lazy" className="h-40 w-full rounded-lg object-cover" /></a>
            {admin ? <input key={p.caption ?? ''} aria-label="Caption" placeholder="Caption" maxLength={150} defaultValue={p.caption ?? ''} className={`${inputCls} w-full`} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={(e) => { const v = e.target.value.trim(); if (v !== (p.caption ?? '')) void change(p, { caption: v }); }} />
              : p.caption && <figcaption className="text-sm text-slate-700">{p.caption}</figcaption>}
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500"><span className="truncate">By {p.uploaded_by_name ?? 'unknown'}</span>{p.can_delete && <button type="button" className="font-semibold text-rose-700 hover:underline cursor-pointer" onClick={() => remove(p)}>Delete</button>}</div>
            {admin && <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={p.on_website} onChange={(e) => void change(p, { on_website: e.target.checked })} />Show on website</label>}
          </figure>))}</div>
      </section>}
    </div>
  );
}
