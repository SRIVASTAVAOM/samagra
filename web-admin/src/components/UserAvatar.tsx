'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export interface UserAvatarProps {
  src?: string | null;
  name?: string | null;
  sizeClass?: string;
  textClass?: string;
  roundedClass?: string;
  bgClass?: string;
  className?: string;
  style?: React.CSSProperties;
  enablePreview?: boolean;
  subtitle?: string | null;
}

function getInitials(name?: string | null): string {
  const parts = (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

function resolveAvatarUrl(src?: string | null): string | null {
  if (typeof src !== 'string') return null;
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  return null;
}

export function UserAvatar({
  src,
  name,
  sizeClass = 'w-9 h-9',
  textClass = 'text-xs font-bold',
  roundedClass = 'rounded-full',
  bgClass = 'bg-indigo-100 text-indigo-700',
  className = '',
  style,
  enablePreview = false,
  subtitle,
}: UserAvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const resolvedSrc = resolveAvatarUrl(src);
  const showImage = Boolean(resolvedSrc && failedSrc !== resolvedSrc);

  useEffect(() => {
    if (!previewOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreviewOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewOpen]);

  const avatarNode = showImage && resolvedSrc ? (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={resolvedSrc}
      alt={name?.trim() || 'User avatar'}
      onError={() => setFailedSrc(resolvedSrc)}
      className={`${sizeClass} ${roundedClass} object-cover shrink-0 ${className}`.trim()}
    />
  ) : (
    <span
      aria-label={name?.trim() || 'User avatar'}
      style={style}
      className={`${sizeClass} ${roundedClass} ${bgClass} ${textClass} inline-flex items-center justify-center shrink-0 select-none ${className}`.trim()}
    >
      {getInitials(name)}
    </span>
  );

  if (!enablePreview) {
    return avatarNode;
  }

  const trimmedSubtitle = subtitle?.trim() || '';

  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setPreviewOpen(true);
        }}
        title={name?.trim() ? `Preview ${name.trim()} photo` : 'Preview photo'}
        className={`inline-flex shrink-0 ${roundedClass} cursor-pointer transition hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-indigo-400`}
      >
        {avatarNode}
      </button>

      {previewOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={name?.trim() ? `${name.trim()} profile photo` : 'Profile photo preview'}
            onClick={() => setPreviewOpen(false)}
            className="fixed inset-0 z-[100] flex items-center justify-center p-6 backdrop-blur-md bg-slate-950/60"
          >
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              aria-label="Close photo preview"
              className="absolute top-5 right-5 flex h-10 w-10 items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/60 transition cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <div
              onClick={(event) => event.stopPropagation()}
              className="flex flex-col items-center text-center max-w-xs w-full"
            >
              <div className="h-[230px] w-[230px] rounded-full ring-4 ring-white/85 shadow-2xl overflow-hidden flex items-center justify-center bg-slate-800">
                {showImage && resolvedSrc ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={resolvedSrc}
                    alt={name?.trim() || 'User avatar'}
                    onError={() => setFailedSrc(resolvedSrc)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span
                    style={style}
                    className={`h-full w-full ${bgClass} flex items-center justify-center text-6xl font-bold select-none`}
                  >
                    {getInitials(name)}
                  </span>
                )}
              </div>

              <p className="mt-4 text-lg font-bold text-white tracking-tight">
                {name?.trim() || 'Profile'}
              </p>

              {trimmedSubtitle && (
                <span className="mt-2 inline-flex items-center rounded-full border border-white/25 bg-white/15 px-3.5 py-1 text-xs font-medium text-white/95">
                  {trimmedSubtitle}
                </span>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
