'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  LoaderCircle,
  MessageSquareText,
  RefreshCw,
  Search,
  Star,
  Ticket,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import type {
  PlatformSupportTicket,
  PlatformTicketFilters,
  PlatformTicketPriority,
  PlatformTicketStatus,
  PlatformTicketSummary,
} from '@/lib/api';
import type { SchoolRecord } from '@/lib/types';

type Props = {
  schools: SchoolRecord[];
};

type StatusFilter = PlatformTicketStatus | 'ALL';
type PriorityFilter = PlatformTicketPriority | 'ALL';
type TicketView = 'active' | 'history';

const EMPTY_SUMMARY: PlatformTicketSummary = {
  total_count: 0,
  open_count: 0,
  in_progress_count: 0,
  resolved_count: 0,
  closed_count: 0,
  high_priority_count: 0,
  critical_priority_count: 0,
};

const ACTIVE_STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'ALL', label: 'All active statuses' },
  { value: 'OPEN', label: 'Open' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
];

const HISTORY_STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'ALL', label: 'All history' },
  { value: 'RESOLVED', label: 'Resolved' },
  { value: 'CLOSED', label: 'Closed' },
];

const PRIORITY_OPTIONS: Array<{ value: PriorityFilter; label: string }> = [
  { value: 'ALL', label: 'All priorities' },
  { value: 'CRITICAL', label: 'Critical' },
  { value: 'HIGH', label: 'High' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'LOW', label: 'Low' },
];

const STATUS_STYLES: Record<PlatformTicketStatus, string> = {
  OPEN: 'bg-amber-50 text-amber-700 ring-amber-200',
  IN_PROGRESS: 'bg-blue-50 text-blue-700 ring-blue-200',
  RESOLVED: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  CLOSED: 'bg-slate-100 text-slate-600 ring-slate-200',
};

const PRIORITY_STYLES: Record<PlatformTicketPriority, string> = {
  CRITICAL: 'bg-rose-100 text-rose-800',
  HIGH: 'bg-orange-100 text-orange-800',
  MEDIUM: 'bg-sky-100 text-sky-800',
  LOW: 'bg-slate-100 text-slate-700',
};

const QUICK_REPLIES = [
  {
    label: 'Investigating',
    message: 'We are looking into this and will get back to you shortly.',
  },
  {
    label: 'Checking issue',
    message: 'Our team is checking this issue and will update you soon.',
  },
  {
    label: 'Need more details',
    message: 'Please share any additional details or affected IDs if available.',
  },
  {
    label: 'Resolved',
    message: 'This issue has been resolved. Please verify and share your rating.',
  },
] as const;

const selectClass =
  'h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100';

function makeFilters(
  schoolId: string,
  status: StatusFilter,
  priority: PriorityFilter,
  moduleName: string,
  search: string
): PlatformTicketFilters {
  return {
    ...(schoolId ? { schoolId } : {}),
    ...(status !== 'ALL' ? { status } : {}),
    ...(priority !== 'ALL' ? { priority } : {}),
    ...(moduleName !== 'ALL' ? { module: moduleName } : {}),
    ...(search.trim() ? { search: search.trim() } : {}),
  };
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function displayMeta(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return 'Metadata could not be displayed.';
  }
}

function safeScreenshotSource(value: string | null): string | null {
  if (!value) return null;
  return /^data:image\/[a-z0-9.+-]+;base64,/i.test(value) || /^https?:\/\//i.test(value)
    ? value
    : null;
}

function isTerminalTicket(status: PlatformTicketStatus): boolean {
  return status === 'RESOLVED' || status === 'CLOSED';
}

function TechnicalMetadata({ ticket }: { ticket: PlatformSupportTicket }) {
  const metadata = asRecord(ticket.technical_meta);
  const browser = asRecord(metadata.browser);
  const viewport = asRecord(metadata.viewport);
  const route = metadata.pathname || metadata.route || ticket.page_route;
  const viewportText = viewport.width !== undefined && viewport.height !== undefined
    ? `${displayMeta(viewport.width)} x ${displayMeta(viewport.height)}`
    : metadata.viewport_width !== undefined && metadata.viewport_height !== undefined
      ? `${displayMeta(metadata.viewport_width)} x ${displayMeta(metadata.viewport_height)}`
      : '';
  const browserText = browser.userAgent ?? metadata.userAgent ?? metadata.user_agent;
  const platformText = browser.platform ?? metadata.platform;
  const deviceText = metadata.device ?? metadata.device_name;
  const lastApiError =
    metadata.lastApiError ??
    metadata.last_api_error ??
    metadata.last_api_error_message;
  const entries = [
    { label: 'Route', value: route },
    { label: 'Viewport', value: viewportText },
    { label: 'Browser', value: browserText },
    { label: 'Device / platform', value: deviceText || platformText },
    { label: 'Last API error', value: lastApiError },
    { label: 'Current URL', value: metadata.current_url ?? metadata.url },
    { label: 'Captured', value: metadata.captured_at ?? metadata.timestamp },
  ].filter((entry) => displayMeta(entry.value));

  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <h3 className="text-sm font-bold text-slate-800">Technical metadata</h3>
      {entries.length ? (
        <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[130px_1fr]">
          {entries.map((entry) => (
            <React.Fragment key={entry.label}>
              <dt className="text-xs font-semibold text-slate-500">{entry.label}</dt>
              <dd className="break-words text-xs text-slate-700">{displayMeta(entry.value)}</dd>
            </React.Fragment>
          ))}
        </dl>
      ) : (
        <p className="text-xs text-slate-500">No technical metadata was captured.</p>
      )}
    </div>
  );
}

function TicketDetails({
  ticket,
  onClose,
  onSaved,
}: {
  ticket: PlatformSupportTicket;
  onClose: () => void;
  onSaved: (ticket: PlatformSupportTicket) => Promise<boolean>;
}) {
  const [selectedStatus, setSelectedStatus] = useState<PlatformTicketStatus>(ticket.status);
  const [reply, setReply] = useState(ticket.super_admin_reply ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [listRefreshed, setListRefreshed] = useState(true);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const saveTicket = async (nextStatus: PlatformTicketStatus) => {
    if (isTerminalTicket(ticket.status)) {
      setError('Ticket is resolved/closed. Raise a new ticket for a new issue.');
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const updated = await api.superAdmin.updatePlatformTicket(ticket.id, {
        status: nextStatus,
        super_admin_reply: reply.trim(),
      });
      setSelectedStatus(updated.status);
      setReply(updated.super_admin_reply ?? '');
      setListRefreshed(await onSaved(updated));
      setSaved(true);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not update this ticket.');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isTerminalTicket(ticket.status)) return;
    const formStatus = new FormData(event.currentTarget).get('status');
    if (
      formStatus !== 'OPEN' &&
      formStatus !== 'IN_PROGRESS' &&
      formStatus !== 'RESOLVED' &&
      formStatus !== 'CLOSED'
    ) {
      setError('Select a valid ticket status before saving.');
      return;
    }
    setSelectedStatus(formStatus);
    void saveTicket(formStatus);
  };

  const screenshotSource = safeScreenshotSource(ticket.screenshot_data);

  return (
    <div className="fixed inset-0 z-[70] flex justify-end">
      <button
        type="button"
        aria-label="Close ticket details"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-slate-950/50 backdrop-blur-[2px]"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="ticket-detail-title"
        className="relative flex h-dvh w-full max-w-2xl flex-col bg-white shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-7">
          <div className="min-w-0">
            <p className="font-mono text-xs font-bold text-indigo-600">{ticket.ticket_no}</p>
            <h2 id="ticket-detail-title" className="mt-1 break-words text-lg font-bold text-slate-900">
              {ticket.subject}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {ticket.school_name} ({ticket.school_code}) | {ticket.module_name}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close ticket details"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-7">
          <div className="flex flex-wrap gap-2 text-xs">
            <span className={`rounded-full px-2.5 py-1 font-bold ring-1 ${STATUS_STYLES[ticket.status]}`}>
              {ticket.status.replace('_', ' ')}
            </span>
            <span className={`rounded-full px-2.5 py-1 font-bold ${PRIORITY_STYLES[ticket.priority]}`}>
              {ticket.priority}
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
              {ticket.source_platform}
            </span>
          </div>

          <section className="rounded-xl border border-slate-200 p-4">
            <h3 className="text-sm font-bold text-slate-800">Description</h3>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">
              {ticket.description}
            </p>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-bold text-slate-800">Screenshot attachment</h3>
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">
              {screenshotSource ? (
                  <a
                    href={screenshotSource}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`View screenshot attached to ${ticket.ticket_no}`}
                    className="block"
                  >
                    <Image
                      src={screenshotSource}
                      alt={`Screenshot attached to ${ticket.ticket_no}`}
                      width={1000}
                      height={700}
                      unoptimized
                      className="max-h-80 w-full object-contain"
                    />
                  </a>
              ) : ticket.screenshot_data ? (
                <p className="p-3 text-xs text-slate-500">This attachment format cannot be previewed.</p>
              ) : (
                <p className="p-3 text-xs text-slate-500">No screenshot was attached.</p>
              )}
            </div>
          </section>

          <TechnicalMetadata ticket={ticket} />

          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
            <span>Created: {formatDate(ticket.created_at)}</span>
            <span>Updated: {formatDate(ticket.updated_at)}</span>
            {ticket.resolved_at && <span>Resolved: {formatDate(ticket.resolved_at)}</span>}
          </div>

          {isTerminalTicket(ticket.status) ? (
            <div role="status" className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              Ticket is resolved/closed. Raise a new ticket for a new issue.
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-4 rounded-xl border border-slate-200 p-4">
              <h3 className="text-sm font-bold text-slate-800">Update ticket</h3>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-600">Status</span>
                <select
                  name="status"
                  value={selectedStatus}
                  onChange={(event) => setSelectedStatus(event.target.value as PlatformTicketStatus)}
                  className={selectClass}
                >
                  {[
                    { value: 'OPEN', label: 'Open' },
                    { value: 'IN_PROGRESS', label: 'In Progress' },
                    { value: 'RESOLVED', label: 'Resolved' },
                    { value: 'CLOSED', label: 'Closed' },
                  ].map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-600">Super-Admin reply</span>
                <div className="mb-2 flex flex-wrap gap-2">
                  {QUICK_REPLIES.map((prompt) => (
                    <button
                      key={prompt.label}
                      type="button"
                      onClick={() => setReply((current) =>
                        current.trim()
                          ? `${current.trimEnd()}\n\n${prompt.message}`
                          : prompt.message
                      )}
                      className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 transition hover:bg-indigo-100"
                    >
                      {prompt.label}
                    </button>
                  ))}
                </div>
                <textarea
                  value={reply}
                  onChange={(event) => setReply(event.target.value)}
                  maxLength={20_000}
                  rows={4}
                  placeholder="Add an update for the school administrator..."
                  className="w-full resize-y rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                />
              </label>
              {error && (
                <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                  {error}
                </div>
              )}
              {saved && (
                <div className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                  listRefreshed
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-amber-200 bg-amber-50 text-amber-800'
                }`}>
                  {listRefreshed ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
                  {listRefreshed
                    ? 'Ticket updated and list refreshed.'
                    : 'Ticket updated, but the list could not be refreshed.'}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-bold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <MessageSquareText className="h-4 w-4" />}
                  {saving ? 'Saving...' : 'Save update'}
                </button>
                {ticket.status !== 'RESOLVED' && ticket.status !== 'CLOSED' && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveTicket('RESOLVED')}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                    {saving ? 'Resolving...' : 'Mark as Resolved'}
                  </button>
                )}
              </div>
            </form>
          )}

          {ticket.feedback_rating != null && (
            <section className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
              <h3 className="text-sm font-bold text-slate-800">School feedback</h3>
              <div className="flex flex-wrap items-center gap-1" aria-label={`Rated ${ticket.feedback_rating} out of 5 stars`}>
                {[1, 2, 3, 4, 5].map((value) => (
                  <Star
                    key={value}
                    aria-hidden="true"
                    className={`h-5 w-5 ${value <= (ticket.feedback_rating ?? 0) ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`}
                  />
                ))}
                <span className="ml-1 text-sm font-semibold text-slate-700">
                  {ticket.feedback_rating}/5
                </span>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm text-slate-700">
                {ticket.feedback_comment || 'No comment provided.'}
              </p>
              {ticket.feedback_submitted_at && (
                <p className="text-xs text-slate-500">
                  Submitted: {formatDate(ticket.feedback_submitted_at)}
                </p>
              )}
            </section>
          )}
        </div>
      </section>
    </div>
  );
}

export default function PlatformTicketsPanel({ schools }: Props) {
  const [ticketView, setTicketView] = useState<TicketView>('active');
  const [schoolId, setSchoolId] = useState('');
  const [status, setStatus] = useState<StatusFilter>('ALL');
  const [priority, setPriority] = useState<PriorityFilter>('ALL');
  const [moduleName, setModuleName] = useState('ALL');
  const [search, setSearch] = useState('');
  const [tickets, setTickets] = useState<PlatformSupportTicket[]>([]);
  const [availableModules, setAvailableModules] = useState<string[]>([]);
  const [summary, setSummary] = useState<PlatformTicketSummary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedTicket, setSelectedTicket] = useState<PlatformSupportTicket | null>(null);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      api.superAdmin.getPlatformTickets(makeFilters(schoolId, status, priority, moduleName, search))
        .then((response) => {
          if (!active) return;
          setTickets(response.tickets);
          setAvailableModules((current) => [...new Set([
            ...current,
            ...response.tickets.map((ticket) => ticket.module_name).filter(Boolean),
          ])].sort((a, b) => a.localeCompare(b)));
          setSummary(response.summary);
          setError(null);
        })
        .catch((fetchError: unknown) => {
          if (active) {
            setError(fetchError instanceof Error ? fetchError.message : 'Could not load support tickets.');
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, search ? 300 : 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [moduleName, priority, reloadKey, schoolId, search, status]);

  const modules = useMemo(() => {
    const values = new Set(availableModules);
    if (moduleName !== 'ALL') values.add(moduleName);
    return [...values].sort((a, b) => a.localeCompare(b));
  }, [availableModules, moduleName]);

  const visibleTickets = useMemo(
    () => tickets.filter((ticket) => ticketView === 'active'
      ? !isTerminalTicket(ticket.status)
      : isTerminalTicket(ticket.status)),
    [ticketView, tickets]
  );

  const changeTicketView = (view: TicketView) => {
    setTicketView(view);
    if (status !== 'ALL') {
      setLoading(true);
      setStatus('ALL');
    }
  };

  const changeSchool = (value: string) => {
    setLoading(true);
    setSchoolId(value);
  };
  const changeStatus = (value: StatusFilter) => {
    setLoading(true);
    setStatus(value);
  };
  const changePriority = (value: PriorityFilter) => {
    setLoading(true);
    setPriority(value);
  };
  const changeModule = (value: string) => {
    setLoading(true);
    setModuleName(value);
  };
  const changeSearch = (value: string) => {
    setLoading(true);
    setSearch(value);
  };

  const refreshAfterSave = async (updatedTicket: PlatformSupportTicket): Promise<boolean> => {
    setSelectedTicket(updatedTicket);
    setTickets((current) => current.map((ticket) =>
      ticket.id === updatedTicket.id ? updatedTicket : ticket
    ));
    setLoading(true);
    setError(null);
    try {
      const response = await api.superAdmin.getPlatformTickets(
        makeFilters(schoolId, status, priority, moduleName, search)
      );
      setTickets(response.tickets);
      setAvailableModules((current) => [...new Set([
        ...current,
        ...response.tickets.map((ticket) => ticket.module_name).filter(Boolean),
      ])].sort((a, b) => a.localeCompare(b)));
      setSummary(response.summary);
      return true;
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : 'Ticket saved, but the list could not be refreshed.');
      return false;
    } finally {
      setLoading(false);
    }
  };

  const highCriticalCount =
    summary.high_priority_count + summary.critical_priority_count;
  const summaryCards = [
    { label: 'Total', value: summary.total_count, color: 'text-slate-900' },
    { label: 'Open', value: summary.open_count, color: 'text-amber-700' },
    { label: 'In Progress', value: summary.in_progress_count, color: 'text-blue-700' },
    { label: 'High / Critical', value: highCriticalCount, color: 'text-rose-700' },
    { label: 'Resolved', value: summary.resolved_count, color: 'text-emerald-700' },
  ];

  return (
    <section className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {summaryCards.map((card) => (
          <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{card.label}</p>
            <p className={`mt-1 text-2xl font-black ${card.color}`}>{card.value}</p>
          </div>
        ))}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
        <div className="flex flex-col gap-4 border-b border-slate-200 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">Platform Support Tickets</h2>
              <p className="mt-1 text-xs text-slate-500">
                Review school-reported issues, inspect context, and post resolution updates.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setReloadKey((key) => key + 1);
              }}
              disabled={loading}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          <div role="tablist" aria-label="Ticket queue" className="flex gap-2 border-b border-slate-200">
            {([
              { value: 'active', label: 'Active Queue' },
              { value: 'history', label: 'Resolved / History' },
            ] as const).map((view) => (
              <button
                key={view.value}
                type="button"
                role="tab"
                aria-selected={ticketView === view.value}
                onClick={() => changeTicketView(view.value)}
                className={`border-b-2 px-3 py-2 text-sm font-semibold ${
                  ticketView === view.value
                    ? 'border-indigo-600 text-indigo-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {view.label}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-500">School</span>
              <select value={schoolId} onChange={(event) => changeSchool(event.target.value)} className={`${selectClass} w-full`}>
                <option value="">All schools</option>
                {schools.map((school) => (
                  <option key={school.id} value={school.id}>{school.name} ({school.code})</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-500">Status</span>
              <select value={status} onChange={(event) => changeStatus(event.target.value as StatusFilter)} className={`${selectClass} w-full`}>
                {(ticketView === 'active' ? ACTIVE_STATUS_OPTIONS : HISTORY_STATUS_OPTIONS)
                  .map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-500">Priority</span>
              <select value={priority} onChange={(event) => changePriority(event.target.value as PriorityFilter)} className={`${selectClass} w-full`}>
                {PRIORITY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-500">Module</span>
              <select value={moduleName} onChange={(event) => changeModule(event.target.value)} className={`${selectClass} w-full`}>
                <option value="ALL">All modules</option>
                {modules.map((module) => <option key={module} value={module}>{module}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-500">Search</span>
              <span className="relative block">
                <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => changeSearch(event.target.value)}
                  placeholder="Ticket, subject, school, raised by..."
                  className={`${selectClass} w-full pl-9`}
                />
              </span>
            </label>
          </div>
        </div>

        {error && (
          <div role="alert" className="m-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="min-w-[1100px] w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Ticket No.</th>
                <th className="px-4 py-3">School</th>
                <th className="px-4 py-3">Raised By</th>
                <th className="px-4 py-3">Origin / Location</th>
                <th className="px-4 py-3">Subject / Priority</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    <span className="inline-flex items-center gap-2">
                      <LoaderCircle className="h-4 w-4 animate-spin" />
                      Loading tickets...
                    </span>
                  </td>
                </tr>
              ) : visibleTickets.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-14 text-center text-slate-500">
                    <Ticket className="mx-auto h-7 w-7 text-slate-300" />
                    <p className="mt-2 font-semibold text-slate-700">
                      No {ticketView === 'active' ? 'active' : 'resolved or closed'} tickets match these filters.
                    </p>
                  </td>
                </tr>
              ) : visibleTickets.map((ticket) => (
                <tr key={ticket.id} className="align-top transition hover:bg-indigo-50/40">
                  <td className="px-4 py-3.5">
                    <button
                      type="button"
                      onClick={() => setSelectedTicket(ticket)}
                      className="font-mono font-bold text-indigo-700 hover:text-indigo-900 hover:underline"
                    >
                      {ticket.ticket_no}
                    </button>
                    <div className="mt-1 text-[10px] text-slate-400">Open details</div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="max-w-[170px] font-semibold text-slate-800">{ticket.school_name}</div>
                    <div className="mt-1 font-mono text-[10px] text-slate-500">{ticket.school_code}</div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="font-semibold text-slate-800">{ticket.raised_by_name}</div>
                    <div className="mt-0.5 text-[10px] text-slate-500">{ticket.raised_by_role}</div>
                    {ticket.raised_by_phone && <div className="mt-0.5 text-[10px] text-slate-500">{ticket.raised_by_phone}</div>}
                    {ticket.raised_by_email && <div className="mt-0.5 max-w-[190px] break-all text-[10px] text-slate-500">{ticket.raised_by_email}</div>}
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="font-semibold text-slate-800">{ticket.module_name}</div>
                    <div title={ticket.page_route ?? ''} className="mt-1 max-w-[190px] break-all font-mono text-[10px] text-slate-500">
                      {ticket.page_route || 'Route not provided'}
                    </div>
                    <div className="mt-1 text-[10px] text-slate-400">{ticket.source_platform}</div>
                  </td>
                  <td className="max-w-[240px] px-4 py-3.5">
                    <div className="font-semibold text-slate-800">{ticket.subject}</div>
                    <span className={`mt-1.5 inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${PRIORITY_STYLES[ticket.priority]}`}>
                      {ticket.priority}
                    </span>
                  </td>
                  <td className="px-4 py-3.5">
                    <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold ring-1 ${STATUS_STYLES[ticket.status]}`}>
                      {ticket.status.replace('_', ' ')}
                    </span>
                    {ticket.feedback_rating != null && (
                      <span
                        aria-label={`School rating: ${ticket.feedback_rating} out of 5`}
                        className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-800"
                      >
                        <Star aria-hidden="true" className="h-3 w-3 fill-amber-400 text-amber-500" />
                        {ticket.feedback_rating}/5
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock3 className="h-3.5 w-3.5 text-slate-400" />
                      {formatDate(ticket.created_at)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-100 px-4 py-3 text-[11px] text-slate-500">
          {visibleTickets.length} {visibleTickets.length === 1 ? 'ticket' : 'tickets'} in the current view.
        </div>
      </div>

      {selectedTicket && (
        <TicketDetails
          key={selectedTicket.id}
          ticket={selectedTicket}
          onClose={() => setSelectedTicket(null)}
          onSaved={refreshAfterSave}
        />
      )}
    </section>
  );
}
