import { env } from './env.config';

const EXTRA_CORS_ORIGINS = new Set(
  (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
);

const ALLOWED_EXACT_ORIGINS = new Set([
  'https://samagraerp.in',
  'https://admin.samagraerp.in',
  'https://www.samagraerp.in',
  'https://dlsc.dlintschool.info',
]);

const PROD_ORIGIN_PATTERNS: RegExp[] = [
  /^https:\/\/[a-z0-9-]+\.samagraerp\.in$/i,
];

const DEV_LOCAL_ORIGIN_PATTERNS: RegExp[] = [
  /^http:\/\/([a-z0-9-]+\.)?localhost(:\d+)?$/i,
  /^http:\/\/127\.0\.0\.1(:\d+)?$/i,
];

export function isAllowedCorsOrigin(
  origin: string,
  nodeEnv: string = env.NODE_ENV,
  extraOrigins: Set<string> = EXTRA_CORS_ORIGINS
): boolean {
  if (ALLOWED_EXACT_ORIGINS.has(origin) || extraOrigins.has(origin)) {
    return true;
  }
  if (PROD_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin))) {
    return true;
  }
  if (nodeEnv !== 'production' && DEV_LOCAL_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin))) {
    return true;
  }
  return false;
}
