/**
 * Shared helpers for the fee module: database access, money and date
 * arithmetic, errors, request context, tenant guard and audit log.
 */
import { Pool, PoolClient, types as pgTypes } from 'pg';
import { Request, Response, NextFunction, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { pool as appPool } from '../../config/db.config';
import { AuthenticatedRequest } from '../../types/auth.types';

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------
// The fee module reads DATE columns as 'YYYY-MM-DD' strings (no timezone
// shifts) and BIGINT ids as numbers. These parsers apply to the fee pool only,
// so the rest of the application keeps its existing behaviour.
const feeTypes = {
  getTypeParser(oid: number, format?: any) {
    if (oid === 1082) return (v: string) => v; // DATE
    if (oid === 20) return (v: string) => Number(v); // BIGINT (ids never approach 2^53)
    return pgTypes.getTypeParser(oid, format);
  },
};

export const feePool = new Pool({ ...(appPool as any).options, types: feeTypes, max: 10 });
feePool.on('error', (err) => console.error('[fees] idle client error:', err));

export type Db = Pool | PoolClient;

/** Runs fn inside a transaction; rolls back on any error. */
export async function withTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await feePool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export async function one<T = any>(db: Db, sql: string, params: unknown[] = []): Promise<T | null> {
  const r = await db.query(sql, params);
  return (r.rows[0] as T) ?? null;
}

export async function many<T = any>(db: Db, sql: string, params: unknown[] = []): Promise<T[]> {
  const r = await db.query(sql, params);
  return r.rows as T[];
}

// ---------------------------------------------------------------------------
// Money: all arithmetic in integer paise; the database stores NUMERIC(12,2)
// ---------------------------------------------------------------------------
export const toPaise = (v: string | number | null | undefined): number =>
  v === null || v === undefined || v === '' ? 0 : Math.round(Number(v) * 100);
export const toRupees = (p: number): number => Math.round(p) / 100;
export const sqlAmt = (p: number): string => (Math.round(p) / 100).toFixed(2);

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------
/** Today's date as 'YYYY-MM-DD' in the school's timezone (default Asia/Kolkata). */
export function today(tz = process.env.APP_TZ || 'Asia/Kolkata'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------
/** A business-rule violation; the message is safe to show to the user. */
export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}
export const badRequest = (code: string, msg: string, details?: unknown) => new AppError(400, code, msg, details);
export const notFound = (what: string) => new AppError(404, 'NOT_FOUND', `${what} not found`);
export const conflict = (code: string, msg: string) => new AppError(409, code, msg);

const fail = (res: Response, status: number, code: string, message: string, details?: unknown) =>
  res.status(status).json({ success: false, error: message, code, details });

export function feeErrorHandler(err: any, _req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) return next(err);
  const isProd = (process.env.NODE_ENV || 'development') === 'production';
  if (err instanceof ZodError) {
    const first = err.issues[0];
    const field = first?.path.join('.');
    return fail(res, 400, 'VALIDATION', field ? `${field}: ${first.message}` : 'Invalid input',
      err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
  }
  if (err instanceof AppError) return fail(res, err.status, err.code, err.message, err.details);
  if (err?.code === '23505') {
    console.error('[fees DB duplicate]', err);
    return fail(res, 409, 'DUPLICATE', 'This record already exists', isProd ? undefined : err.detail);
  }
  if (err?.code === '23503') {
    console.error('[fees DB bad reference]', err);
    return fail(res, 400, 'BAD_REFERENCE', 'A referenced record does not exist', isProd ? undefined : err.detail);
  }
  if (err?.code === '23514') {
    console.error('[fees DB check constraint]', err);
    return fail(res, 400, 'CHECK_FAILED', 'Value violates a data rule', isProd ? undefined : err.constraint);
  }
  if (err?.code === '22P02') return fail(res, 400, 'BAD_ID', 'Invalid id');
  if (err?.type === 'entity.parse.failed') return fail(res, 400, 'BAD_JSON', 'Malformed JSON body');
  console.error('[fees]', err);
  return fail(res, 500, 'INTERNAL', 'Server error');
}

/** Express 4 does not catch rejected promises; this forwards them to the error handler. */
export const h = (fn: (req: AuthenticatedRequest, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req as AuthenticatedRequest, res).catch(next); };

export const ok = (res: Response, data: unknown, status = 200) => res.status(status).json({ success: true, data });

// ---------------------------------------------------------------------------
// Request context and fee roles
// ---------------------------------------------------------------------------
// Fee permissions: ADMIN can do everything. ACCOUNTANT and CASHIER are kept as
// levels so restricted counter logins can be added without changing the engine.
export type FeeRole = 'ADMIN' | 'ACCOUNTANT' | 'CASHIER';
export interface FeeUser { userId: string; schoolId: string; role: FeeRole }

export function me(req: AuthenticatedRequest): FeeUser {
  const u = req.user;
  if (!u) throw new AppError(401, 'UNAUTHORIZED', 'Please sign in');
  if (!u.schoolId) throw new AppError(403, 'FORBIDDEN', 'No school is linked to this account');
  return { userId: u.userId, schoolId: u.schoolId, role: 'ADMIN' };
}

/** Role guard. ADMIN is always allowed. */
export const allow = (...roles: FeeRole[]): RequestHandler => (req, _res, next) => {
  const role = me(req as AuthenticatedRequest).role;
  if (role !== 'ADMIN' && !roles.includes(role)) {
    return next(new AppError(403, 'FORBIDDEN', 'Your role does not have permission for this action'));
  }
  next();
};

// ---------------------------------------------------------------------------
// Tenant guard: every id received from a client is checked against the
// caller's school before it is used.
// ---------------------------------------------------------------------------
const checks = {
  session: 'SELECT id FROM academic_years WHERE id = $1 AND school_id = $2',
  class: 'SELECT id FROM classes WHERE id = $1 AND school_id = $2',
  section: 'SELECT s.id FROM sections s JOIN classes c ON c.id = s.class_id WHERE s.id = $1 AND c.school_id = $2',
  student: 'SELECT id FROM v_fee_students WHERE id = $1 AND school_id = $2',
  head: 'SELECT id FROM fee_heads WHERE id = $1 AND school_id = $2',
  category: 'SELECT id FROM fee_categories WHERE id = $1 AND school_id = $2',
  bank: 'SELECT id FROM banks WHERE id = $1 AND school_id = $2',
  bus: 'SELECT id FROM buses WHERE id = $1 AND school_id = $2',
  period: `SELECT p.id FROM fee_periods p JOIN academic_years s ON s.id = p.session_id WHERE p.id = $1 AND s.school_id = $2`,
  route: `SELECT r.id FROM transport_routes r JOIN academic_years s ON s.id = r.session_id WHERE r.id = $1 AND s.school_id = $2`,
  stop: `SELECT t.id FROM transport_stops t JOIN transport_routes r ON r.id = t.route_id
         JOIN academic_years s ON s.id = r.session_id WHERE t.id = $1 AND s.school_id = $2`,
  enrollment: 'SELECT id FROM fee_enrollments WHERE id = $1 AND school_id = $2',
  due: `SELECT d.id FROM student_fee_dues d JOIN fee_enrollments e ON e.id = d.enrollment_id WHERE d.id = $1 AND e.school_id = $2`,
  receipt: 'SELECT id FROM receipts WHERE id = $1 AND school_id = $2',
  payment: `SELECT p.id FROM receipt_payments p JOIN receipts r ON r.id = p.receipt_id WHERE p.id = $1 AND r.school_id = $2`,
} as const;

const labels: Record<keyof typeof checks, string> = {
  session: 'Academic year', class: 'Class', section: 'Section', student: 'Student', head: 'Fee head',
  category: 'Fee category', bank: 'Bank', bus: 'Bus', period: 'Period', route: 'Route', stop: 'Stop',
  enrollment: 'Student fee record', due: 'Fee due', receipt: 'Receipt', payment: 'Payment',
};

export async function own(db: Db, kind: keyof typeof checks, id: string | number | null | undefined, schoolId: string) {
  if (id === null || id === undefined) return;
  const r = await one(db, checks[kind], [id, schoolId]);
  if (!r) throw notFound(labels[kind]);
}

export async function audit(db: Db, schoolId: string, userId: string | null, action: string, entity: string, entityId: number | null, details?: unknown) {
  await db.query(
    'INSERT INTO fee_audit_logs (school_id, user_id, action, entity, entity_id, details) VALUES ($1,$2,$3,$4,$5,$6)',
    [schoolId, userId, action, entity, entityId, details ? JSON.stringify(details) : null],
  );
}

/** Serialises money operations per enrollment so two counters cannot double-collect the same dues. */
export async function lockEnrollment(db: Db, enrollmentId: number) {
  await db.query('SELECT id FROM fee_enrollments WHERE id = $1 FOR UPDATE', [enrollmentId]);
}

/**
 * Class order: the school's own sequence (classes.sort_order, set on the Promote Class screen),
 * then natural order: 'Class 2' before 'Class 10'; names without numbers (Nursery, LKG) first.
 */
export const CLASS_ORDER = `c.sort_order NULLS LAST, NULLIF(regexp_replace(c.name, '\\D', '', 'g'), '')::int NULLS FIRST, c.name`;

/** System heads and the default category; created on first use for schools added later. */
export async function ensureFeeSetup(db: Db, schoolId: string) {
  await db.query(`
    INSERT INTO fee_heads (school_id, code, name, head_type, priority, is_system) VALUES
      ($1,'TRANSPORT','Transport Fee','TRANSPORT',50,TRUE),
      ($1,'LATE_FINE','Late Fee','FINE',900,TRUE),
      ($1,'CHQ_BOUNCE','Cheque Return Charges','MISC',950,TRUE)
    ON CONFLICT (school_id, code) DO NOTHING`, [schoolId]);
  await db.query(`INSERT INTO fee_categories (school_id, name, description) VALUES ($1,'GENERAL','Default category with no concession')
                  ON CONFLICT (school_id, name) DO NOTHING`, [schoolId]);
}

export const isoDate = /^\d{4}-\d{2}-\d{2}$/;
