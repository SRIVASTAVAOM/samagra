import { rateLimit, RateLimitRequestHandler } from 'express-rate-limit';
import { env } from '../config/env.config';

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  message: string;
  skipSuccessfulRequests?: boolean;
}

/**
 * Creates a standardized IP rate limiter with standard RateLimit headers
 * and JSON 429 error responses.
 */
export function createRateLimiter(options: RateLimiterOptions): RateLimitRequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    max: options.max,
    standardHeaders: true,
    legacyHeaders: false,
    ...(options.skipSuccessfulRequests !== undefined
      ? { skipSuccessfulRequests: options.skipSuccessfulRequests }
      : {}),
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        code: 'RATE_LIMIT_EXCEEDED',
        error: options.message,
      });
    },
  });
}

const isTestEnv = env.NODE_ENV === 'test';

/** General API ceiling across /api/v1 routes (300 requests / 15 min per IP in non-test). */
export const apiRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: isTestEnv ? 10_000 : 300,
  message: 'Too many requests from this IP. Please try again later.',
});

/** Strict limiter on POST /api/v1/auth/login (30 failed requests / 15 min per IP in non-test). */
export const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: isTestEnv ? 10_000 : 30,
  skipSuccessfulRequests: true,
  message: 'Too many login attempts from this IP. Please try again after 15 minutes.',
});

/** Strict limiter on /api/v1/auth/forgot-password/* (5 requests / 15 min per IP in non-test). */
export const forgotPasswordRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: isTestEnv ? 10_000 : 5,
  message: 'Too many password recovery requests from this IP. Please try again later.',
});

/** Limiter on public parent payment endpoints /api/v1/fees/public/orders/* (30 req / 15 min per IP). */
export const publicPaymentRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: isTestEnv ? 10_000 : 30,
  message: 'Too many payment requests from this IP. Please wait a few minutes and try again.',
});
