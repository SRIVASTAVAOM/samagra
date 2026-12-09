'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  ImagePlus,
  LoaderCircle,
  MessageSquareText,
  RefreshCw,
  Send,
  Star,
  Ticket,
  X,
} from 'lucide-react';
import {
  api,
} from '@/lib/api';
import type {
  PlatformSupportTicket,
  PlatformSupportTicketCreateResult,
} from '@/lib/api';
import NextImage from 'next/image';

type Props = {
  originPath: string;
  onClose: () => void;
};

type TicketStatus = PlatformSupportTicket['status'];
type ModuleName =
  | 'Front Desk'
  | 'Students'
  | 'Fees'
  | 'Attendance'
  | 'Academics'
  | 'Staff'
  | 'Masters'
  | 'Settings'
  | 'Dashboard'
  | 'Other';

const MODULES: ModuleName[] = [
  'Front Desk',
  'Students',
  'Fees',
  'Attendance',
  'Academics',
  'Staff',
  'Masters',
  'Settings',
  'Dashboard',
  'Other',
];

const STATUS_STYLES: Record<TicketStatus, string> = {
  OPEN: 'bg-amber-100 text-amber-800 ring-amber-200',
  IN_PROGRESS: 'bg-blue-100 text-blue-800 ring-blue-200',
  RESOLVED: 'bg-emerald-100 text-emerald-800 ring-emerald-200',
  CLOSED: 'bg-slate-100 text-slate-700 ring-slate-200',
};

const PRIORITIES: Array<PlatformSupportTicket['priority']> = [
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL',
];

function moduleForPath(pathname: string): ModuleName {
  const path = pathname.toLowerCase();
  if (path.includes('front-desk')) return 'Front Desk';
  if (path.includes('attendance')) return 'Attendance';
  if (path.includes('student')) return 'Students';
  if (path.includes('fee')) return 'Fees';
  if (path.includes('staff') || path.includes('hrm')) return 'Staff';
  if (path.includes('master') || path.includes('class-master')) return 'Masters';
  if (path.includes('setting') || path.includes('tenant-config')) return 'Settings';
  if (path.includes('academic') || path.includes('timetable') || path.includes('exam') || path.includes('marks')) {
    return 'Academics';
  }
  if (path === '/' || path === '/admin' || path.includes('dashboard')) return 'Dashboard';
  return 'Other';
}

function normalizedText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function isSimilarSubject(first: string, second: string): boolean {
  const a = normalizedText(first);
  const b = normalizedText(second);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;

  const aWords = new Set(a.split(' '));
  const bWords = new Set(b.split(' '));
  const sharedWords = [...aWords].filter((word) => bWords.has(word)).length;
  const shorterWordCount = Math.min(aWords.size, bWords.size);
  return sharedWords >= 2 && sharedWords / shorterWordCount >= 0.6;
}

function formatTimestamp(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function safeScreenshotSource(value: string | null): string | null {
  if (!value) return null;
  return /^data:image\/[a-z0-9.+-]+;base64,/i.test(value) || /^https?:\/\//i.test(value)
    ? value
    : null;
}

function TicketFeedback({
  ticket,
  onSubmitted,
}: {
  ticket: PlatformSupportTicket;
  onSubmitted: (ticket: PlatformSupportTicket) => void;
}) {
  const [rating, setRating] = useState(ticket.feedback_rating ?? 0);
  const [comment, setComment] = useState(ticket.feedback_comment ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasSubmittedFeedback = ticket.feedback_rating != null;

  const submitFeedback = async () => {
    if (rating < 1 || rating > 5 || hasSubmittedFeedback) return;
    setSaving(true);
    setError(null);
    try {
      const updatedTicket = await api.support.submitPlatformTicketFeedback(ticket.id, {
        rating,
        feedback_comment: comment.trim() || null,
      });
      onSubmitted(updatedTicket);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not submit ticket feedback.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mt-4 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
      <h4 className="text-sm font-bold text-slate-800">How helpful was the resolution?</h4>
      {hasSubmittedFeedback ? (
        <div className="mt-2">
          <div className="flex items-center gap-1" aria-label={`Rated ${ticket.feedback_rating} out of 5 stars`}>
            {[1, 2, 3, 4, 5].map((value) => (
              <Star
                key={value}
                aria-hidden="true"
                className={`h-5 w-5 ${value <= (ticket.feedback_rating ?? 0) ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`}
              />
            ))}
            <span className="ml-1 text-xs text-slate-600">Feedback submitted</span>
          </div>
          {ticket.feedback_comment && (
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{ticket.feedback_comment}</p>
          )}
          {ticket.feedback_submitted_at && (
            <p className="mt-1 text-xs text-slate-500">
              Submitted: {formatTimestamp(ticket.feedback_submitted_at)}
            </p>
          )}
        </div>
      ) : (
        <>
          <div className="mt-2 flex items-center gap-1" role="group" aria-label="Rate the ticket resolution">
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                disabled={saving}
                onClick={() => setRating(value)}
                aria-label={`Rate ${value} out of 5 stars`}
                aria-pressed={rating === value}
                className="rounded p-1 text-amber-500 hover:bg-amber-100 disabled:opacity-60"
              >
                <Star
                  aria-hidden="true"
                  className={`h-6 w-6 ${value <= rating ? 'fill-amber-400' : 'text-slate-300'}`}
                />
              </button>
            ))}
          </div>
          <label className="mt-2 block">
            <span className="sr-only">Optional feedback comment</span>
            <textarea
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              maxLength={500}
              rows={2}
              placeholder="Optional comment (up to 500 characters)"
              disabled={saving}
              className="w-full resize-y rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100 disabled:opacity-60"
            />
          </label>
          {error && <p role="alert" className="mt-2 text-xs font-medium text-red-700">{error}</p>}
          <button
            type="button"
            disabled={saving || rating < 1}
            onClick={() => void submitFeedback()}
            className="mt-2 inline-flex h-9 items-center gap-2 rounded-lg bg-amber-500 px-3 text-xs font-bold text-white hover:bg-amber-600 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving && <LoaderCircle className="h-4 w-4 animate-spin" />}
            {saving ? 'Submitting...' : 'Submit feedback'}
          </button>
        </>
      )}
    </section>
  );
}

async function compressScreenshot(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Choose an image file to attach.');
  }

  const objectUrl = URL.createObjectURL(file);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Could not read the selected image.'));
      image.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  const maxSide = 1280;
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Screenshot compression is not available in this browser.');

  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  let dataUrl = '';
  for (const quality of [0.76, 0.62, 0.48, 0.36]) {
    dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length <= 4_900_000) return dataUrl;
  }
  throw new Error('The image is too large to attach. Choose a smaller screenshot.');
}

const inputClass =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-amber-500 focus:ring-2 focus:ring-amber-100';

export default function RaiseComplainModal({ originPath, onClose }: Props) {
  const [activeTab, setActiveTab] = useState<'new' | 'tickets'>('new');
  const [ticketView, setTicketView] = useState<'active' | 'history'>('active');
  const [moduleName, setModuleName] = useState<ModuleName>(() => moduleForPath(originPath));
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<PlatformSupportTicket['priority']>('MEDIUM');
  const [screenshotData, setScreenshotData] = useState<string | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
  const [screenshotLoading, setScreenshotLoading] = useState(false);
  const [screenshotError, setScreenshotError] = useState<string | null>(null);
  const [tickets, setTickets] = useState<PlatformSupportTicket[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState(true);
  const [ticketsRefreshing, setTicketsRefreshing] = useState(false);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [postDuplicateWarning, setPostDuplicateWarning] =
    useState<PlatformSupportTicketCreateResult['duplicateWarning']>(null);
  const [submitting, setSubmitting] = useState(false);
  const subjectInputRef = useRef<HTMLInputElement>(null);

  const loadTickets = useCallback(async (refresh = false) => {
    if (refresh) setTicketsRefreshing(true);
    try {
      const result = await api.support.getMySchoolTickets();
      setTickets(result);
    } catch (error) {
      setTicketsError(error instanceof Error ? error.message : 'Could not load school tickets.');
    } finally {
      setTicketsLoading(false);
      setTicketsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.support.getMySchoolTickets()
      .then((result) => {
        if (active) setTickets(result);
      })
      .catch((error: unknown) => {
        if (active) {
          setTicketsError(error instanceof Error ? error.message : 'Could not load school tickets.');
        }
      })
      .finally(() => {
        if (active) setTicketsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    subjectInputRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const duplicateTicket = useMemo(() => {
    if (subject.trim().length < 3) return null;
    return tickets.find((ticket) =>
      (ticket.status === 'OPEN' || ticket.status === 'IN_PROGRESS') &&
      normalizedText(ticket.module_name) === normalizedText(moduleName) &&
      isSimilarSubject(ticket.subject, subject)
    ) || null;
  }, [moduleName, subject, tickets]);

  const visibleTickets = useMemo(
    () => tickets.filter((ticket) => ticketView === 'active'
      ? ticket.status === 'OPEN' || ticket.status === 'IN_PROGRESS'
      : ticket.status === 'RESOLVED' || ticket.status === 'CLOSED'),
    [ticketView, tickets]
  );

  const handleScreenshot = async (file: File | null) => {
    if (!file) return;
    setScreenshotError(null);
    setScreenshotLoading(true);
    try {
      const dataUrl = await compressScreenshot(file);
      setScreenshotData(dataUrl);
      setScreenshotPreview(dataUrl);
    } catch (error) {
      setScreenshotError(error instanceof Error ? error.message : 'Could not attach the image.');
    } finally {
      setScreenshotLoading(false);
    }
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLElement>) => {
    const imageItem = Array.from(event.clipboardData.items).find((item) =>
      item.type.startsWith('image/')
    );
    if (!imageItem) return;
    event.preventDefault();
    void handleScreenshot(imageItem.getAsFile());
  };

  const refreshTickets = () => {
    setTicketsError(null);
    void loadTickets(true);
  };

  const removeScreenshot = () => {
    setScreenshotData(null);
    setScreenshotPreview(null);
    setScreenshotError(null);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);
    setPostDuplicateWarning(null);
    setSubmitting(true);

    try {
      const result = await api.support.createPlatformTicket({
        module_name: moduleName,
        page_route: originPath,
        source_platform: 'WEB_ADMIN',
        subject: subject.trim(),
        description: description.trim(),
        priority,
        screenshot_data: screenshotData,
        technical_meta: {
          browser: {
            userAgent: navigator.userAgent,
            platform: navigator.platform,
          },
          viewport: {
            width: window.innerWidth,
            height: window.innerHeight,
          },
          current_url: window.location.href,
          pathname: window.location.pathname,
          captured_at: new Date().toISOString(),
        },
      });

      setSubmitSuccess(`Ticket ${result.data.ticket_no} was submitted.`);
      setPostDuplicateWarning(result.duplicateWarning);
      setSubject('');
      setDescription('');
      setPriority('MEDIUM');
      removeScreenshot();
      setTicketsError(null);
      void loadTickets();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Could not submit the ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] flex justify-end">
      <button
        type="button"
        aria-label="Close support drawer"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-slate-950/50 backdrop-blur-[2px]"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="support-drawer-title"
        className="relative flex h-dvh w-full max-w-2xl flex-col bg-white shadow-2xl"
        onPaste={handlePaste}
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-7">
          <div className="min-w-0">
            <p className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-amber-600">
              <MessageSquareText className="h-4 w-4" />
              Platform Support
            </p>
            <h2 id="support-drawer-title" className="text-xl font-bold text-slate-900">
              Raise Complain &amp; Support
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Send an issue to the Samagra platform team.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close support drawer"
            className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div role="tablist" className="grid grid-cols-2 border-b border-slate-200 px-5 sm:px-7">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'new'}
            onClick={() => setActiveTab('new')}
            className={`border-b-2 px-2 py-3 text-sm font-semibold transition ${
              activeTab === 'new'
                ? 'border-amber-500 text-amber-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Raise New Complain
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'tickets'}
            onClick={() => setActiveTab('tickets')}
            className={`border-b-2 px-2 py-3 text-sm font-semibold transition ${
              activeTab === 'tickets'
                ? 'border-amber-500 text-amber-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            My School Tickets
            {tickets.length > 0 && (
              <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                {tickets.length}
              </span>
            )}
          </button>
        </div>

        {activeTab === 'new' ? (
          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-7">
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2.5">
                <span className="text-xs font-bold uppercase tracking-wide text-indigo-700">Location</span>
                <span
                  title={originPath}
                  className="max-w-full truncate rounded-md bg-white px-2.5 py-1 font-mono text-xs text-indigo-900 ring-1 ring-indigo-100"
                >
                  {originPath || '/'}
                </span>
                <span className="text-xs text-indigo-700">Read-only page context</span>
              </div>

              {duplicateTicket && (
                <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-950">
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">A similar open ticket already exists.</p>
                    <p className="mt-0.5 text-xs text-amber-800">
                      {duplicateTicket.ticket_no} | {duplicateTicket.subject} | {duplicateTicket.status.replace('_', ' ')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('tickets')}
                    className="shrink-0 rounded-md px-2 py-1 text-xs font-bold text-amber-800 underline underline-offset-2 hover:text-amber-950"
                  >
                    View tickets
                  </button>
                </div>
              )}

              {postDuplicateWarning && (
                <div className="flex items-start gap-3 rounded-xl border border-orange-200 bg-orange-50 p-3.5 text-sm text-orange-950">
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-orange-600" />
                  <div>
                    <p className="font-semibold">This ticket may already be under review.</p>
                    <p className="mt-0.5 text-xs text-orange-800">
                      Existing ticket {postDuplicateWarning.ticket_no} | {postDuplicateWarning.subject} | {postDuplicateWarning.status.replace('_', ' ')}
                    </p>
                  </div>
                </div>
              )}

              {submitSuccess && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm font-medium text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  {submitSuccess}
                </div>
              )}
              {submitError && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">
                  {submitError}
                </div>
              )}

              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">Module</span>
                <select
                  value={moduleName}
                  onChange={(event) => setModuleName(event.target.value as ModuleName)}
                  className={inputClass}
                >
                  {MODULES.map((module) => <option key={module}>{module}</option>)}
                </select>
              </label>

              <div className="grid gap-4 sm:grid-cols-[1fr_170px]">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">Subject</span>
                  <input
                    ref={subjectInputRef}
                    required
                    maxLength={255}
                    value={subject}
                    onChange={(event) => setSubject(event.target.value)}
                    placeholder="Briefly describe the issue"
                    className={inputClass}
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">Priority</span>
                  <select
                    value={priority}
                    onChange={(event) => setPriority(event.target.value as PlatformSupportTicket['priority'])}
                    className={inputClass}
                  >
                    {PRIORITIES.map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">Description</span>
                <textarea
                  required
                  maxLength={20_000}
                  rows={5}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="What happened? Include the steps to reproduce it and what you expected."
                  className={`${inputClass} resize-y`}
                />
                <span className="mt-1 block text-right text-[11px] text-slate-400">
                  {description.length}/20,000
                </span>
              </label>

              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                      <ImagePlus className="h-4 w-4 text-slate-500" />
                      Screenshot <span className="font-normal text-slate-400">Optional</span>
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Paste with Cmd+V / Ctrl+V, or upload an image. It is resized and compressed before attaching.
                    </p>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100">
                    {screenshotLoading ? (
                      <LoaderCircle className="h-4 w-4 animate-spin" />
                    ) : (
                      <ImagePlus className="h-4 w-4" />
                    )}
                    Choose image
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      disabled={screenshotLoading}
                      onChange={(event) => {
                        void handleScreenshot(event.target.files?.[0] || null);
                        event.currentTarget.value = '';
                      }}
                    />
                  </label>
                </div>

                {screenshotError && (
                  <p role="alert" className="mt-3 text-xs font-medium text-red-700">{screenshotError}</p>
                )}
                {screenshotPreview && (
                  <div className="mt-4 flex items-start gap-3">
                    <NextImage
                      src={screenshotPreview}
                      alt="Screenshot attached to this support ticket"
                      width={220}
                      height={160}
                      unoptimized
                      className="max-h-40 max-w-[220px] rounded-lg border border-slate-200 bg-white object-contain"
                    />
                    <button
                      type="button"
                      onClick={removeScreenshot}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                    >
                      <X className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>
                )}
              </div>
            </div>

            <footer className="flex items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-4 sm:px-7">
              <p className="hidden items-center gap-1.5 text-xs text-slate-500 sm:flex">
                <Clock3 className="h-3.5 w-3.5" />
                Browser details are attached securely to help diagnose the issue.
              </p>
              <button
                type="submit"
                disabled={submitting || screenshotLoading}
                className="ml-auto inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 text-sm font-bold text-white transition hover:bg-amber-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                {submitting ? 'Submitting...' : 'Submit Ticket'}
              </button>
            </footer>
          </form>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3 sm:px-7">
              <p className="text-sm text-slate-500">Tickets raised by your school, newest first.</p>
              <button
                type="button"
                disabled={ticketsRefreshing}
                onClick={refreshTickets}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${ticketsRefreshing ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
            <div role="tablist" aria-label="School ticket queue" className="flex gap-2 border-b border-slate-200 px-5 sm:px-7">
              {([
                { value: 'active', label: 'Active Queue' },
                { value: 'history', label: 'Resolved / History' },
              ] as const).map((view) => (
                <button
                  key={view.value}
                  type="button"
                  role="tab"
                  aria-selected={ticketView === view.value}
                  onClick={() => setTicketView(view.value)}
                  className={`border-b-2 px-3 py-2 text-sm font-semibold ${
                    ticketView === view.value
                      ? 'border-amber-500 text-amber-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {view.label}
                </button>
              ))}
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-5 sm:px-7">
              {ticketsLoading ? (
                <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
                  <LoaderCircle className="h-5 w-5 animate-spin" />
                  Loading school tickets...
                </div>
              ) : ticketsError ? (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                  <p className="font-semibold">Tickets could not be loaded.</p>
                  <p className="mt-1">{ticketsError}</p>
                  <button
                    type="button"
                    onClick={refreshTickets}
                    className="mt-3 rounded-md bg-white px-3 py-1.5 text-xs font-bold text-red-800 ring-1 ring-red-200 hover:bg-red-100"
                  >
                    Try again
                  </button>
                </div>
              ) : visibleTickets.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 px-5 py-14 text-center">
                  <Ticket className="mx-auto h-8 w-8 text-slate-300" />
                  <p className="mt-3 text-sm font-semibold text-slate-700">
                    {tickets.length === 0
                      ? 'No tickets yet'
                      : ticketView === 'active'
                        ? 'No active tickets'
                        : 'No resolved or closed tickets'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {tickets.length === 0
                      ? 'Submitted support tickets will appear here.'
                      : 'Tickets in the other view are not shown here.'}
                  </p>
                </div>
              ) : visibleTickets.map((ticket) => (
                <article key={ticket.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-bold text-amber-700">{ticket.ticket_no}</p>
                      <h3 className="mt-1 break-words text-sm font-bold text-slate-900">{ticket.subject}</h3>
                    </div>
                    <span className={`inline-flex shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${STATUS_STYLES[ticket.status]}`}>
                      {ticket.status.replace('_', ' ')}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2 text-xs">
                    <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-700">{ticket.module_name}</span>
                    <span className="rounded-md bg-slate-100 px-2 py-1 font-semibold text-slate-700">{ticket.priority}</span>
                    {ticket.page_route && (
                      <span title={ticket.page_route} className="max-w-full truncate rounded-md bg-slate-50 px-2 py-1 font-mono text-slate-500">
                        {ticket.page_route}
                      </span>
                    )}
                  </div>

                  {ticket.super_admin_reply && (
                    <div className="mt-3 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2.5">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-blue-700">Super-Admin Reply</p>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-blue-950">{ticket.super_admin_reply}</p>
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                    <span>Raised: {formatTimestamp(ticket.created_at)}</span>
                    <span>Updated: {formatTimestamp(ticket.updated_at)}</span>
                    {ticket.resolved_at && <span>Resolved: {formatTimestamp(ticket.resolved_at)}</span>}
                  </div>

                  {(ticket.status === 'RESOLVED' || ticket.status === 'CLOSED') && (
                    <div role="status" className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                      Ticket is resolved/closed. Raise a new ticket for a new issue.
                    </div>
                  )}

                  <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50">
                    <summary className="cursor-pointer px-3 py-2.5 text-xs font-semibold text-amber-800">
                      View complaint details
                    </summary>
                    <div className="space-y-3 border-t border-slate-200 p-3">
                      <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">
                        {ticket.description || 'No complaint details were provided.'}
                      </p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span>
                          Status:{' '}
                          <span className={`inline-flex rounded-full px-2 py-0.5 font-bold ring-1 ${STATUS_STYLES[ticket.status]}`}>
                            {ticket.status.replace('_', ' ')}
                          </span>
                        </span>
                        <span>Raised: {formatTimestamp(ticket.created_at)}</span>
                      </div>
                      {ticket.screenshot_data ? (() => {
                        const screenshotSource = safeScreenshotSource(ticket.screenshot_data);
                        return (
                          <div>
                            <p className="mb-2 text-xs font-semibold text-slate-600">Screenshot attachment</p>
                            {screenshotSource ? (
                              <a
                                href={screenshotSource}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`View screenshot attached to ${ticket.ticket_no}`}
                                className="inline-block"
                              >
                                <NextImage
                                  src={screenshotSource}
                                  alt={`Screenshot attached to ${ticket.ticket_no}`}
                                  width={500}
                                  height={350}
                                  unoptimized
                                  className="max-h-64 max-w-full rounded-lg border border-slate-200 bg-white object-contain"
                                />
                              </a>
                            ) : (
                              <p className="text-xs text-slate-500">This attachment format cannot be previewed.</p>
                            )}
                          </div>
                        );
                      })() : (
                        <p className="text-xs text-slate-500">No screenshot was attached.</p>
                      )}
                    </div>
                  </details>
                  {ticket.status === 'RESOLVED' && (
                    <TicketFeedback
                      ticket={ticket}
                      onSubmitted={(updatedTicket) => {
                        setTickets((current) => current.map((currentTicket) =>
                          currentTicket.id === updatedTicket.id ? updatedTicket : currentTicket
                        ));
                      }}
                    />
                  )}
                </article>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>,
    document.body
  );
}
