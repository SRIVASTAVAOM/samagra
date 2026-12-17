import { CookieOptions, Request, Response } from 'express';
import { env } from '../config/env.config';

export const SESSION_COOKIE_NAME = 'samagra_session';

export type AuthTokenSource = 'bearer' | 'cookie';

/**
 * Extracts JWT from Authorization Bearer header first (preserving mobile Bearer auth),
 * then falls back to the HttpOnly web session cookie.
 */
export function extractAuthToken(req: Request): { token: string; source: AuthTokenSource } | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      return { token, source: 'bearer' };
    }
  }

  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.trim().length > 0) {
    return { token: cookieToken.trim(), source: 'cookie' };
  }

  return null;
}

export function parseDurationToMs(duration: string, fallbackMs = 7 * 24 * 60 * 60 * 1000): number {
  const trimmed = duration.trim();
  const match = /^(\d+)\s*(ms|s|m|h|d)$/i.exec(trimmed);
  if (!match) {
    const numeric = Number(trimmed);
    return Number.isFinite(numeric) && numeric > 0 ? numeric * 1000 : fallbackMs;
  }
  const value = Number(match[1]);
  switch (match[2].toLowerCase()) {
    case 'ms':
      return value;
    case 's':
      return value * 1000;
    case 'm':
      return value * 60 * 1000;
    case 'h':
      return value * 60 * 60 * 1000;
    case 'd':
      return value * 24 * 60 * 60 * 1000;
    default:
      return fallbackMs;
  }
}

export function getSessionCookieBaseOptions(): CookieOptions {
  const sameSite = env.COOKIE_SAME_SITE;
  const secure = env.NODE_ENV === 'production' || sameSite === 'none';
  return {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };
}

export function setSessionCookie(res: Response, token: string): void {
  const maxAge = parseDurationToMs(env.JWT_WEB_EXPIRES_IN);
  res.cookie(SESSION_COOKIE_NAME, token, {
    ...getSessionCookieBaseOptions(),
    maxAge,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, getSessionCookieBaseOptions());
}
