import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const LEGACY_DEFAULT_JWT_SECRET_SHA256 =
  '657a8e77611d220dd0f6a8ff9729b33c37af667b5055d2b2867d7d3ed4a5ed09';

function isLegacyDefaultSecret(secret: string): boolean {
  return crypto.createHash('sha256').update(secret).digest('hex') === LEGACY_DEFAULT_JWT_SECRET_SHA256;
}

export const envSchema = z
  .object({
    PORT: z.string().default('5001'),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    TRUST_PROXY: z.string().default('1'),
    DATABASE_URL: z.string().optional(),
    DB_HOST: z.string().default('localhost'),
    DB_PORT: z.string().default('5432'),
    DB_USER: z.string().default('omsrivastava'),
    DB_PASSWORD: z.string().default(''),
    DB_NAME: z.string().default('school_erp_db'),
    JWT_SECRET: z.string().optional(),
    JWT_EXPIRES_IN: z.string().default('7d'),
    JWT_WEB_EXPIRES_IN: z.string().default('7d'),
    JWT_MOBILE_EXPIRES_IN: z.string().default('30d'),
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    COOKIE_DOMAIN: z.string().optional(),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
    API_BASE_URL: z.string().optional(),
    // Cloudinary Storage Configuration
    CLOUDINARY_CLOUD_NAME: z.string().optional(),
    CLOUDINARY_API_KEY: z.string().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),
    CLOUDINARY_URL: z.string().optional(),
    CLOUDINARY_UPLOAD_PRESET: z.string().optional(),
    CLOUDINARY_FOLDER: z.string().default('school_erp'),
    AWS_REGION: z.string().default('ap-south-1'),
    AWS_S3_BUCKET_NAME: z.string().default('school-erp-dev-private-storage'),
    AWS_ACCESS_KEY_ID: z.string().optional(),
    AWS_SECRET_ACCESS_KEY: z.string().optional(),
    MAX_UPLOAD_SIZE_BYTES: z.string().default('10485760'), // Provisional 10MB default
    ALLOWED_MIME_TYPES: z.string().default('application/pdf,image/jpeg,image/png'),
  })
  .superRefine((data, ctx) => {
    const secret = data.JWT_SECRET?.trim() || '';
    if (data.NODE_ENV !== 'test') {
      if (secret.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            'JWT_SECRET must be explicitly configured and at least 32 characters long outside automated tests.',
          path: ['JWT_SECRET'],
        });
        return;
      }
      if (isLegacyDefaultSecret(secret)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            'JWT_SECRET must be distinct from the retired development default secret.',
          path: ['JWT_SECRET'],
        });
      }
    }
  })
  .transform((data) => ({
    ...data,
    JWT_SECRET:
      data.JWT_SECRET && data.JWT_SECRET.trim().length > 0
        ? data.JWT_SECRET.trim()
        : crypto.randomBytes(32).toString('hex'),
  }));

export function parseEnv(rawEnv: Record<string, string | undefined>) {
  return envSchema.parse(rawEnv);
}

export function safeParseEnv(rawEnv: Record<string, string | undefined>) {
  return envSchema.safeParse(rawEnv);
}

export const env = parseEnv(process.env);
