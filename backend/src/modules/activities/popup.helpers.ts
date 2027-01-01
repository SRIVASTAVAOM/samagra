/**
 * Validation, expiry, and safe projection helpers for schools.popup_config.
 */
import { z } from 'zod';

export const todayInIndia = (): string =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export interface PopupConfig {
  enabled: boolean;
  title: string | null;
  session_label: string | null;
  phone: string | null;
  cta_text: string | null;
  cta_href: string | null;
  image_url: string | null;
  image_public_id: string | null;
  expires_at: string | null;
  updated_at: string | null;
}

export interface PopupResponse {
  enabled: boolean;
  title: string | null;
  session_label: string | null;
  phone: string | null;
  cta_text: string | null;
  cta_href: string | null;
  image_url: string | null;
  expires_at: string | null;
  updated_at: string | null;
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeCtaHref(value: string): boolean {
  if (/[\u0000-\u001F\u007F\s]/.test(value)) return false;
  if (value.startsWith('//')) return false;

  const colonIdx = value.indexOf(':');
  const firstDelimiter = value.search(/[/?#]/);
  if (colonIdx !== -1 && (firstDelimiter === -1 || colonIdx < firstDelimiter)) {
    return isSafeHttpUrl(value);
  }
  return true;
}

const optionalTrimmed = (max: number) =>
  z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => {
      if (v === null || v === undefined) return null;
      const t = v.trim();
      return t.length ? t : null;
    })
    .refine((v) => v === null || v.length <= max, {
      message: `Must be ${max} characters or fewer`,
    });

export const popupUpdateBody = z.object({
  enabled: z.boolean().default(false),
  title: optionalTrimmed(120),
  session_label: optionalTrimmed(80),
  phone: optionalTrimmed(20),
  cta_text: optionalTrimmed(40),
  cta_href: optionalTrimmed(300).refine(
    (v) => v === null || isSafeCtaHref(v),
    { message: 'CTA link must be a valid http(s) URL or relative path' }
  ),
  expires_at: optionalTrimmed(10).refine(
    (v) => v === null || isValidIsoDate(v),
    { message: 'Expiry date must be a valid YYYY-MM-DD calendar date' }
  ),
});

export type PopupUpdateInput = z.infer<typeof popupUpdateBody>;

export function isPopupExpired(
  expiresAt: string | null | undefined,
  todayIso = todayInIndia()
): boolean {
  if (typeof expiresAt !== 'string' || !isValidIsoDate(expiresAt)) return false;
  return todayIso > expiresAt;
}

function asNullableString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function normalizeRawConfig(raw: unknown): PopupConfig {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    enabled: obj.enabled === true,
    title: asNullableString(obj.title),
    session_label: asNullableString(obj.session_label),
    phone: asNullableString(obj.phone),
    cta_text: asNullableString(obj.cta_text),
    cta_href: asNullableString(obj.cta_href),
    image_url: asNullableString(obj.image_url),
    image_public_id: asNullableString(obj.image_public_id),
    expires_at: asNullableString(obj.expires_at),
    updated_at: asNullableString(obj.updated_at),
  };
}

/** Projects stored JSONB to the admin response (never exposes image_public_id). */
export function toAdminPopup(raw: unknown): PopupResponse {
  const c = normalizeRawConfig(raw);
  return {
    enabled: c.enabled,
    title: c.title,
    session_label: c.session_label,
    phone: c.phone,
    cta_text: c.cta_text,
    cta_href: c.cta_href,
    image_url: isSafeHttpUrl(c.image_url) ? c.image_url : null,
    expires_at: c.expires_at,
    updated_at: c.updated_at,
  };
}

/** Projects stored JSONB to the public response (never exposes image_public_id). */
export function toPublicPopup(raw: unknown): PopupResponse {
  const c = normalizeRawConfig(raw);
  return {
    enabled: true,
    title: c.title,
    session_label: c.session_label,
    phone: c.phone,
    cta_text: c.cta_text,
    cta_href: c.cta_href && isSafeCtaHref(c.cta_href) ? c.cta_href : null,
    image_url: isSafeHttpUrl(c.image_url) ? c.image_url : null,
    expires_at: c.expires_at,
    updated_at: c.updated_at,
  };
}
