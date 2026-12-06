/**
 * Fee module settings (environment variables, all optional).
 *
 *   PAYMENT_GATEWAY          RAZORPAY | MOCK | NONE
 *                            Default: MOCK in development, NONE in production.
 *                            MOCK simulates payments and is refused in production.
 *   RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET / RAZORPAY_WEBHOOK_SECRET
 *   SMS_PROVIDER             CONSOLE (log only, default) | HTTP
 *   SMS_HTTP_URL / SMS_HTTP_AUTH_HEADER ('authkey: xxxx') / SMS_SENDER_ID
 *   APP_TZ                   default Asia/Kolkata
 */
import { env } from '../../config/env.config';

const isProd = env.NODE_ENV === 'production';
const requested = (process.env.PAYMENT_GATEWAY || (isProd ? 'NONE' : 'MOCK')).toUpperCase();

export const feeConfig = {
  isProd,
  PAYMENT_GATEWAY: (requested === 'MOCK' && isProd ? 'NONE' : requested) as 'RAZORPAY' | 'MOCK' | 'NONE',
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID || '',
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET || (isProd ? '' : 'mock_secret_for_local_testing'),
  RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET || '',
  SMS_PROVIDER: (process.env.SMS_PROVIDER || 'CONSOLE').toUpperCase() as 'CONSOLE' | 'HTTP',
  SMS_HTTP_URL: process.env.SMS_HTTP_URL || '',
  SMS_HTTP_AUTH_HEADER: process.env.SMS_HTTP_AUTH_HEADER || '',
  SMS_SENDER_ID: process.env.SMS_SENDER_ID || 'SCHOOL',
  // Pay-link tokens use their own key so they can never be used as login tokens
  PAY_LINK_SECRET: `${env.JWT_SECRET}:fee-pay-link`,
};
