import { Response } from 'express';
import { ZodError } from 'zod';
import { logger } from './logger';

export interface ErrorResponseOptions {
  code?: string;
  context?: string;
  structured?: boolean;
}

function isProduction(): boolean {
  return (process.env.NODE_ENV || 'development') === 'production';
}

const PG_ERROR_MAP: Record<string, { status: number; code: string; message: string }> = {
  '23505': { status: 409, code: 'DUPLICATE', message: 'A duplicate record already exists.' },
  '23503': { status: 400, code: 'BAD_REFERENCE', message: 'A referenced record does not exist or is in use.' },
  '23514': { status: 400, code: 'CHECK_FAILED', message: 'Input value violates a data constraint.' },
  '23502': { status: 400, code: 'MISSING_REQUIRED_FIELD', message: 'A required database field is missing.' },
  '22P02': { status: 400, code: 'INVALID_IDENTIFIER', message: 'Invalid ID or value format.' },
};

function formatPayload(
  message: string,
  code: string | undefined,
  structured: boolean,
  details?: unknown
): Record<string, unknown> {
  if (structured) {
    return {
      success: false,
      error: {
        code: code || 'REQUEST_FAILED',
        message,
      },
      ...(details !== undefined ? { details } : {}),
    };
  }
  return {
    success: false,
    error: message,
    ...(code ? { code } : {}),
    ...(details !== undefined ? { details } : {}),
  };
}

/**
 * Sends a sanitized HTTP error response and logs internal errors server-side.
 * Never leaks stack traces, PostgreSQL constraint/detail fields, or raw internal
 * error messages on unexpected 500s when NODE_ENV === 'production'.
 */
export function sendErrorResponse(
  res: Response,
  error: any,
  fallbackMessage = 'Internal server error',
  options: ErrorResponseOptions = {}
): Response {
  const structured = Boolean(options.structured);
  const prod = isProduction();

  if (error instanceof ZodError) {
    const first = error.issues[0];
    const field = first?.path.join('.');
    const msg = field ? `${field}: ${first.message}` : first?.message || 'Validation failed';
    return res
      .status(400)
      .json(formatPayload(msg, options.code || 'VALIDATION_ERROR', structured, error.issues));
  }

  if (error?.type === 'entity.parse.failed') {
    return res.status(400).json(formatPayload('Malformed JSON request body', 'BAD_JSON', structured));
  }

  const pgMapped = error?.code && PG_ERROR_MAP[String(error.code)];
  if (pgMapped) {
    logger.error(
      { err: error, pgCode: error.code, context: options.context || 'DB' },
      `DB error in ${options.context || 'request'}`
    );
    const devDetail = !prod ? error.detail || error.constraint : undefined;
    return res
      .status(pgMapped.status)
      .json(formatPayload(pgMapped.message, pgMapped.code, structured, devDetail));
  }

  const explicitStatus = typeof error?.statusCode === 'number'
    ? error.statusCode
    : typeof error?.status === 'number'
    ? error.status
    : null;

  if (explicitStatus !== null && explicitStatus >= 400 && explicitStatus < 500) {
    const safeMsg = typeof error?.message === 'string' && error.message ? error.message : fallbackMessage;
    return res
      .status(explicitStatus)
      .json(formatPayload(safeMsg, error?.code || options.code, structured, error?.details));
  }

  logger.error(
    { err: error, context: options.context || 'Unhandled' },
    `Unhandled server error in ${options.context || 'request'}`
  );
  const responseMessage = !prod && typeof error?.message === 'string' && error.message
    ? error.message
    : fallbackMessage;

  return res
    .status(500)
    .json(formatPayload(responseMessage, options.code || 'INTERNAL_SERVER_ERROR', structured));
}
