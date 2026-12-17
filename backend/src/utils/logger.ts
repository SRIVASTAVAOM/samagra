import pino from 'pino';
import { randomUUID } from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import pinoHttp from 'pino-http';

const nodeEnv = process.env.NODE_ENV || 'development';
const defaultLevel = nodeEnv === 'test' ? 'silent' : nodeEnv === 'production' ? 'info' : 'debug';

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'password',
  'newPassword',
  'currentPassword',
  'temporaryPassword',
  'tempPassword',
  'token',
  '*.password',
  '*.newPassword',
  '*.currentPassword',
  '*.temporaryPassword',
  '*.tempPassword',
  '*.token',
  '*.*.password',
  '*.*.newPassword',
  '*.*.currentPassword',
  '*.*.temporaryPassword',
  '*.*.tempPassword',
  '*.*.token',
];

export const logger = pino({
  level: process.env.LOG_LEVEL || defaultLevel,
  redact: {
    paths: REDACT_PATHS,
    censor: '[Redacted]',
  },
  base: {
    service: 'samagra-backend',
    env: nodeEnv,
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: {
    level: (label) => ({ level: label }),
  },
});

export function resolveRequestId(req: IncomingMessage, res: ServerResponse): string {
  const header = req.headers['x-request-id'];
  const existing = Array.isArray(header) ? header[0] : header;
  const reqId = typeof existing === 'string' && existing.trim().length > 0 && existing.length <= 128
    ? existing.trim()
    : randomUUID();
  if (!res.headersSent) {
    res.setHeader('x-request-id', reqId);
  }
  return reqId;
}

export const httpLogger = pinoHttp({
  logger,
  genReqId: resolveRequestId,
  customLogLevel: (_req, res, err) => {
    if (err || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
  customSuccessMessage: (req, res) => `${req.method} ${req.url} -> ${res.statusCode}`,
  customErrorMessage: (req, res, err) => `${req.method} ${req.url} -> ${res.statusCode}: ${err.message}`,
});
