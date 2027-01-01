'use client';

/**
 * Website Manager (/website): generic, tenant-scoped page for School Admins to
 * open their live school website and manage all photos marked for the website.
 */
import React from 'react';
import Link from 'next/link';
import { ExternalLink, Globe, Info, Trash2, Upload } from 'lucide-react';
import {
  apiRequest,
  deletePopupImage,
  getPopup,
  PopupConfig,
  updatePopup,
  uploadPopupImage,
} from '@/lib/api';
import { useTenant } from '@/context/TenantContext';
import {
  Activity,
  addDays,
  btnPrimary,
  btnSecondary,
  card,
  errText,
  fmtDate,
  inputCls,
  Msg,
  Notice,
  todayStr,
  uploadPhoto,
} from '../academics/activity/_components/shared';

type GalleryPhoto = {
  id: number;
  activity_id: number;
  activity_name: string;
  activity_type: string;
  start_date: string;
  end_date: string;
  url: string;
  caption: string | null;
  on_website: boolean;
  uploaded_by_name: string | null;
  created_at: string;
};

type FilterMode = 'live' | 'all';

function safeHttpUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function todayInIndia(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function isPopupExpiredIst(expiresAt: string | null | undefined): boolean {
  if (!expiresAt || !/^\d{4}-\d{2}-\d{2}$/.test(expiresAt)) return false;
  return todayInIndia() > expiresAt;
}

const POPUP_MAX_BYTES = 5 * 1024 * 1024;
const POPUP_ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export default function WebsiteManagerPage() {
  const { tenant } = useTenant();
  const websiteUrl = safeHttpUrl(
    tenant?.websiteUrl || tenant?.website_url || tenant?.branding?.websiteUrl || null
  );

  const [photos, setPhotos] = React.useState<GalleryPhoto[] | null>(null);
  const [activities, setActivities] = React.useState<Activity[]>([]);
  const [filter, setFilter] = React.useState<FilterMode>('live');
  const [msg, setMsg] = React.useState<Msg>(null);
  const [busyId, setBusyId] = React.useState<number | null>(null);

  // Quick upload state
  const [showUpload, setShowUpload] = React.useState(false);
  const [selectedActivityId, setSelectedActivityId] = React.useState<string>('');
  const [caption, setCaption] = React.useState('');
  const [onWebsiteDefault, setOnWebsiteDefault] = React.useState(true);
  const [uploading, setUploading] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  // Popup banner state
  const [popup, setPopup] = React.useState<PopupConfig | null>(null);
  const [popupEnabled, setPopupEnabled] = React.useState(false);
  const [popupTitle, setPopupTitle] = React.useState('');
  const [popupSessionLabel, setPopupSessionLabel] = React.useState('');
  const [popupPhone, setPopupPhone] = React.useState('');
  const [popupCtaText, setPopupCtaText] = React.useState('');
  const [popupCtaHref, setPopupCtaHref] = React.useState('');
  const [popupExpiresAt, setPopupExpiresAt] = React.useState('');
  const [popupMsg, setPopupMsg] = React.useState<Msg>(null);
  const [popupSaving, setPopupSaving] = React.useState(false);
  const [popupImgBusy, setPopupImgBusy] = React.useState(false);

  const applyPopupState = React.useCallback((cfg: PopupConfig) => {
    setPopup(cfg);
    setPopupEnabled(Boolean(cfg.enabled));
    setPopupTitle(cfg.title ?? '');
    setPopupSessionLabel(cfg.session_label ?? '');
    setPopupPhone(cfg.phone ?? '');
    setPopupCtaText(cfg.cta_text ?? '');
    setPopupCtaHref(cfg.cta_href ?? '');
    setPopupExpiresAt(cfg.expires_at ?? '');
  }, []);

  React.useEffect(() => {
    let active = true;
    getPopup()
      .then((cfg) => {
        if (active) applyPopupState(cfg);
      })
      .catch((e) => {
        if (active) setPopupMsg({ type: 'err', text: errText(e, 'Could not load popup settings') });
      });
    return () => {
      active = false;
    };
  }, [applyPopupState]);

  const handleSavePopup = async (e: React.FormEvent) => {
    e.preventDefault();
    setPopupSaving(true);
    setPopupMsg(null);
    try {
      const updated = await updatePopup({
        enabled: popupEnabled,
        title: popupTitle.trim() || null,
        session_label: popupSessionLabel.trim() || null,
        phone: popupPhone.trim() || null,
        cta_text: popupCtaText.trim() || null,
        cta_href: popupCtaHref.trim() || null,
        expires_at: popupExpiresAt.trim() || null,
      });
      applyPopupState(updated);
      setPopupMsg({ type: 'ok', text: 'Popup banner settings saved.' });
    } catch (err) {
      setPopupMsg({ type: 'err', text: errText(err, 'Could not save popup settings') });
    } finally {
      setPopupSaving(false);
    }
  };

  const handlePopupImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!POPUP_ALLOWED_TYPES.has(file.type)) {
      setPopupMsg({ type: 'err', text: 'Please select a JPG, PNG, or WebP image.' });
      return;
    }
    if (file.size > POPUP_MAX_BYTES) {
      setPopupMsg({ type: 'err', text: 'Image must be 5 MB or less.' });
      return;
    }

    setPopupImgBusy(true);
    setPopupMsg(null);
    try {
      const updated = await uploadPopupImage(file);
      setPopup(updated);
      setPopupMsg({ type: 'ok', text: 'Popup poster image updated.' });
    } catch (err) {
      setPopupMsg({ type: 'err', text: errText(err, 'Could not upload popup image') });
    } finally {
      setPopupImgBusy(false);
    }
  };

  const handlePopupImageRemove = async () => {
    if (!popup?.image_url) return;
    if (!window.confirm('Remove the popup poster image?')) return;
    setPopupImgBusy(true);
    setPopupMsg(null);
    try {
      const updated = await deletePopupImage();
      setPopup(updated);
      setPopupMsg({ type: 'ok', text: 'Popup poster image removed.' });
    } catch (err) {
      setPopupMsg({ type: 'err', text: errText(err, 'Could not remove popup image') });
    } finally {
      setPopupImgBusy(false);
    }
  };

  const loadData = React.useCallback(async () => {
    try {
      const today = todayStr();
      const [photoRows, activityRows] = await Promise.all([
        apiRequest<GalleryPhoto[]>('/activities/photos'),
        apiRequest<Activity[]>(`/activities?from=${addDays(today, -365)}&to=${addDays(today, 90)}`),
      ]);
      setPhotos(photoRows);
      const latestFirst = [...activityRows].reverse();
      setActivities(latestFirst);
      setSelectedActivityId((prev) =>
        prev && latestFirst.some((a) => String(a.id) === prev)
          ? prev
          : latestFirst[0]
          ? String(latestFirst[0].id)
          : ''
      );
    } catch (e) {
      setMsg({ type: 'err', text: errText(e, 'Could not load website gallery photos') });
    }
  }, []);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const toggleWebsiteVisibility = async (photo: GalleryPhoto) => {
    const nextValue = !photo.on_website;
    setBusyId(photo.id);
    setMsg(null);
    try {
      await apiRequest(`/activities/photos/${photo.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ on_website: nextValue }),
      });
      setPhotos((prev) =>
        prev ? prev.map((p) => (p.id === photo.id ? { ...p, on_website: nextValue } : p)) : prev
      );
      setMsg({
        type: 'ok',
        text: nextValue ? 'Photo is now live on your website.' : 'Photo hidden from your website.',
      });
    } catch (e) {
      setMsg({ type: 'err', text: errText(e, 'Could not update photo visibility') });
    } finally {
      setBusyId(null);
    }
  };

  const deletePhoto = async (photo: GalleryPhoto) => {
    if (!window.confirm('Delete this photo permanently? This cannot be undone.')) return;
    setBusyId(photo.id);
    setMsg(null);
    try {
      await apiRequest(`/activities/photos/${photo.id}`, { method: 'DELETE' });
      setPhotos((prev) => (prev ? prev.filter((p) => p.id !== photo.id) : prev));
      setMsg({ type: 'ok', text: 'Photo deleted.' });
    } catch (e) {
      setMsg({ type: 'err', text: errText(e, 'Could not delete the photo') });
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    if (!files.length) return;

    const activityId = Number(selectedActivityId);
    if (!activityId) {
      setMsg({ type: 'err', text: 'Please select an activity before uploading.' });
      return;
    }

    setUploading(true);
    setMsg(null);
    const trimmedCaption = caption.trim();
    const failed: string[] = [];
    let uploadedCount = 0;

    for (const file of files) {
      try {
        const uploaded = await uploadPhoto(activityId, file);
        if (onWebsiteDefault || trimmedCaption) {
          await apiRequest(`/activities/photos/${uploaded.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              on_website: onWebsiteDefault,
              ...(trimmedCaption ? { caption: trimmedCaption } : {}),
            }),
          });
        }
        uploadedCount += 1;
      } catch (err) {
        failed.push(`${file.name}: ${errText(err, 'not uploaded')}`);
      }
    }

    setUploading(false);
    setCaption('');
    await loadData();

    if (failed.length) {
      setMsg({
        type: 'err',
        text: `${uploadedCount} uploaded. ${failed.join('. ')}`,
      });
    } else {
      setMsg({
        type: 'ok',
        text: `${uploadedCount} photo(s) uploaded${onWebsiteDefault ? ' and published to your website' : ''}.`,
      });
      setShowUpload(false);
    }
  };

  const allPhotos = photos ?? [];
  const liveCount = allPhotos.filter((p) => p.on_website).length;
  const shownPhotos = filter === 'live' ? allPhotos.filter((p) => p.on_website) : allPhotos;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0f1d3a]">Website Manager</h1>
          <p className="text-sm text-slate-600">
            Manage the photos appearing on your school&apos;s public website.
          </p>
        </div>
        <button
          type="button"
          className={btnPrimary}
          onClick={() => setShowUpload((open) => !open)}
        >
          <Upload className="h-4 w-4" />
          {showUpload ? 'Close Upload' : 'Quick Upload'}
        </button>
      </div>

      {/* Top Banner Card */}
      {websiteUrl ? (
        <section className={`${card} flex flex-wrap items-center justify-between gap-4 p-5`}>
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0060e0]/10 text-[#0060e0]">
              <Globe className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#0f1d3a]">Live School Website</p>
              <p className="truncate text-sm text-slate-600">{websiteUrl}</p>
            </div>
          </div>
          <a
            href={websiteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`${btnPrimary} inline-flex items-center gap-1.5`}
          >
            Open Live Website <ExternalLink className="h-4 w-4" />
          </a>
        </section>
      ) : (
        <section className="flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sky-900">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-sky-600" />
          <p className="text-sm">
            Your school website is not linked yet. Contact Samagra support to activate your school website.
          </p>
        </section>
      )}

      <Notice msg={msg} />

      {/* Website Popup Banner Card */}
      <section className={`${card} space-y-5 p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-[#0f1d3a]">Website Popup Banner</h2>
              {(() => {
                const expired = popupEnabled && isPopupExpiredIst(popupExpiresAt.trim() || null);
                if (expired) {
                  return (
                    <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                      Expired
                    </span>
                  );
                }
                if (popupEnabled) {
                  return (
                    <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                      Live
                    </span>
                  );
                }
                return (
                  <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                    Hidden
                  </span>
                );
              })()}
            </div>
            <p className="text-xs text-slate-600">
              Show an announcement or admission popup when visitors open your school website.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={popupEnabled}
            disabled={popupSaving}
            onClick={() => setPopupEnabled((prev) => !prev)}
            className={`inline-flex items-center gap-2 text-sm font-semibold cursor-pointer ${
              popupSaving ? 'opacity-50 pointer-events-none' : ''
            } ${popupEnabled ? 'text-emerald-700' : 'text-slate-600'}`}
          >
            <span
              className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
                popupEnabled ? 'bg-emerald-600' : 'bg-slate-300'
              }`}
            >
              <span
                className={`mt-0.5 inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  popupEnabled ? 'translate-x-5.5' : 'translate-x-0.5'
                }`}
              />
            </span>
            <span>{popupEnabled ? 'Enabled' : 'Disabled'}</span>
          </button>
        </div>

        <Notice msg={popupMsg} />

        {/* Poster image upload / preview */}
        <div className="flex flex-wrap items-start gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <div className="h-28 w-44 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
            {popup?.image_url ? (
              /* eslint-disable-next-line @next/next/no-img-element -- popup poster from Cloudinary */
              <img
                src={popup.image_url}
                alt={popupTitle || 'Popup poster preview'}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center px-3 text-center text-xs text-slate-400">
                No poster image
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-sm font-semibold text-[#0f1d3a]">Poster Image</p>
            <p className="text-xs text-slate-600">
              JPG, PNG, or WebP (max 5 MB). For fast loading on mobile, ~100–200 KB WebP is recommended.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <label
                className={`${btnSecondary} inline-flex cursor-pointer items-center gap-1.5 ${
                  popupImgBusy ? 'pointer-events-none opacity-60' : ''
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>
                  {popupImgBusy
                    ? 'Uploading...'
                    : popup?.image_url
                    ? 'Replace Image'
                    : 'Upload Image'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  disabled={popupImgBusy}
                  onChange={handlePopupImageUpload}
                />
              </label>
              {popup?.image_url && (
                <button
                  type="button"
                  disabled={popupImgBusy}
                  onClick={() => void handlePopupImageRemove()}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove Image
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Popup text fields */}
        <form onSubmit={(e) => void handleSavePopup(e)} className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1 text-sm font-medium text-slate-700">
            <span>Title</span>
            <input
              type="text"
              maxLength={120}
              placeholder="e.g., Admissions Open"
              className={`${inputCls} w-full`}
              value={popupTitle}
              onChange={(e) => setPopupTitle(e.target.value)}
              disabled={popupSaving}
            />
          </label>

          <label className="space-y-1 text-sm font-medium text-slate-700">
            <span>Session Label</span>
            <input
              type="text"
              maxLength={80}
              placeholder="e.g., Session 2027-28"
              className={`${inputCls} w-full`}
              value={popupSessionLabel}
              onChange={(e) => setPopupSessionLabel(e.target.value)}
              disabled={popupSaving}
            />
          </label>

          <label className="space-y-1 text-sm font-medium text-slate-700">
            <span>Phone</span>
            <input
              type="text"
              maxLength={20}
              placeholder="e.g., +91 98765 43210"
              className={`${inputCls} w-full`}
              value={popupPhone}
              onChange={(e) => setPopupPhone(e.target.value)}
              disabled={popupSaving}
            />
          </label>

          <label className="space-y-1 text-sm font-medium text-slate-700">
            <span>CTA Button Text</span>
            <input
              type="text"
              maxLength={40}
              placeholder="e.g., Enquire Now"
              className={`${inputCls} w-full`}
              value={popupCtaText}
              onChange={(e) => setPopupCtaText(e.target.value)}
              disabled={popupSaving}
            />
          </label>

          <label className="space-y-1 text-sm font-medium text-slate-700">
            <span>CTA Link</span>
            <input
              type="text"
              maxLength={300}
              placeholder="admissions.html#enquiry"
              className={`${inputCls} w-full`}
              value={popupCtaHref}
              onChange={(e) => setPopupCtaHref(e.target.value)}
              disabled={popupSaving}
            />
          </label>

          <label className="space-y-1 text-sm font-medium text-slate-700">
            <span>Expiry Date</span>
            <input
              type="date"
              className={`${inputCls} w-full`}
              value={popupExpiresAt}
              onChange={(e) => setPopupExpiresAt(e.target.value)}
              disabled={popupSaving}
            />
          </label>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-1 md:col-span-2">
            <button
              type="submit"
              disabled={popupSaving}
              className={btnPrimary}
            >
              {popupSaving ? 'Saving...' : 'Save Popup Settings'}
            </button>
          </div>
        </form>
      </section>

      {/* Quick Upload Panel */}
      {showUpload && (
        <section className={`${card} space-y-4 p-5`}>
          <h2 className="text-base font-bold text-[#0f1d3a]">Upload Photo to Website</h2>
          {activities.length === 0 ? (
            <p className="text-sm text-slate-600">
              No activity exists yet.{' '}
              <Link href="/academics/activity" className="font-semibold text-[#0060e0] hover:underline">
                Create an activity first
              </Link>{' '}
              to organize and upload photos.
            </p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              <label className="space-y-1 text-sm font-medium text-slate-700">
                <span>Activity</span>
                <select
                  className={`${inputCls} w-full`}
                  value={selectedActivityId}
                  onChange={(e) => setSelectedActivityId(e.target.value)}
                  disabled={uploading}
                >
                  {activities.map((a) => (
                    <option key={a.id} value={String(a.id)}>
                      {a.name} ({fmtDate(a.start_date)})
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-sm font-medium text-slate-700">
                <span>Caption (optional)</span>
                <input
                  type="text"
                  maxLength={150}
                  placeholder="Short description shown on the website"
                  className={`${inputCls} w-full`}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  disabled={uploading}
                />
              </label>

              <label className="flex items-center gap-2 text-sm text-slate-700 md:col-span-2">
                <input
                  type="checkbox"
                  checked={onWebsiteDefault}
                  onChange={(e) => setOnWebsiteDefault(e.target.checked)}
                  disabled={uploading}
                />
                Show on website immediately
              </label>

              <div className="flex flex-wrap items-center gap-3 md:col-span-2">
                <label
                  className={`${btnPrimary} cursor-pointer ${uploading ? 'pointer-events-none opacity-60' : ''}`}
                >
                  <Upload className="h-4 w-4" />
                  <span>{uploading ? 'Uploading...' : 'Choose photo(s)'}</span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    disabled={uploading}
                    onChange={handleQuickUpload}
                  />
                </label>
                <span className="text-xs text-slate-500">JPG, PNG, or WebP (max 5 MB each)</span>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Filter Toggle & Photo Grid */}
      <section className={`${card} space-y-4 p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => setFilter('live')}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold cursor-pointer transition ${
                filter === 'live'
                  ? 'bg-white text-[#0060e0] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Live on Website ({liveCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold cursor-pointer transition ${
                filter === 'all'
                  ? 'bg-white text-[#0060e0] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Photos ({allPhotos.length})
            </button>
          </div>
          <Link href="/academics/activity" className={`${btnSecondary} h-9 inline-flex items-center`}>
            Manage Activities
          </Link>
        </div>

        {!photos && !msg && <p className="text-sm text-slate-500">Loading photos...</p>}

        {photos && shownPhotos.length === 0 && (
          <div className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-sm text-slate-600">
            {filter === 'live'
              ? 'No photos are currently shown on your website. Switch to "All Photos" or upload a new photo.'
              : 'No activity photos uploaded yet. Use "Quick Upload" above to add your first photo.'}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shownPhotos.map((photo) => {
            const isBusy = busyId === photo.id;
            return (
              <article
                key={photo.id}
                className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white"
              >
                <a href={photo.url} target="_blank" rel="noopener noreferrer" className="block bg-slate-100">
                  {/* eslint-disable-next-line @next/next/no-img-element -- photo from Cloudinary */}
                  <img
                    src={photo.url}
                    alt={photo.caption || photo.activity_name}
                    loading="lazy"
                    className="h-44 w-full object-cover"
                  />
                </a>
                <div className="flex flex-1 flex-col gap-2 p-3">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="truncate text-sm font-semibold text-[#0f1d3a]">
                      {photo.caption || 'No caption'}
                    </p>
                    <p className="truncate text-xs text-slate-600">
                      {photo.activity_name} · {fmtDate(photo.start_date)}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={photo.on_website}
                      disabled={isBusy}
                      onClick={() => void toggleWebsiteVisibility(photo)}
                      className={`inline-flex items-center gap-2 text-xs font-semibold cursor-pointer ${
                        isBusy ? 'opacity-50 pointer-events-none' : ''
                      } ${photo.on_website ? 'text-emerald-700' : 'text-slate-600'}`}
                    >
                      <span
                        className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                          photo.on_website ? 'bg-emerald-600' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                            photo.on_website ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </span>
                      <span>{photo.on_website ? 'Live' : 'Hidden'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void deletePhoto(photo)}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                      aria-label={`Delete photo from ${photo.activity_name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
