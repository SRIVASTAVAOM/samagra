/**
 * Small shared helpers local to the Store module (audit log + atomic receipts).
 * Reuses DB pool, transactions, money math, and error classes from fee.lib.ts.
 */
import { PoolClient } from 'pg';
import { Db, one, notFound } from '../fees/fee.lib';

export type CounterDomain = 'BOOK' | 'UNIFORM' | 'BOOK_PAY' | 'UNIFORM_PAY';
export type AuditDomain = 'BOOK' | 'UNIFORM' | 'COMMON';

const PREFIX_MAP: Record<CounterDomain, string> = {
  BOOK: 'BK',
  UNIFORM: 'UN',
  BOOK_PAY: 'BKP',
  UNIFORM_PAY: 'UNP',
};

/**
 * Generates the next unique sequential receipt code using a single atomic upsert:
 * e.g. BK/2026-27/000001, UN/2026-27/000001, BKP/2026-27/000001, UNP/2026-27/000001
 */
export async function nextStoreReceiptCode(
  c: PoolClient,
  schoolId: string,
  sessionId: string,
  domain: CounterDomain
): Promise<{ seqNo: number; receiptCode: string }> {
  const sess = await one<{ label: string }>(
    c,
    'SELECT label FROM academic_years WHERE id = $1 AND school_id = $2',
    [sessionId, schoolId]
  );
  if (!sess) throw notFound('Academic year');

  const row = await one<{ last_no: number }>(
    c,
    `INSERT INTO store_receipt_counters (school_id, session_id, domain, last_no)
     VALUES ($1, $2, $3, 1)
     ON CONFLICT (school_id, session_id, domain)
     DO UPDATE SET last_no = store_receipt_counters.last_no + 1
     RETURNING last_no`,
    [schoolId, sessionId, domain]
  );
  const seqNo = Number(row!.last_no);
  const cleanLabel = sess.label.trim().replace(/\s+/g, '');
  const receiptCode = `${PREFIX_MAP[domain]}/${cleanLabel}/${String(seqNo).padStart(6, '0')}`;
  return { seqNo, receiptCode };
}

export async function storeAudit(
  db: Db,
  schoolId: string,
  sessionId: string | null,
  domain: AuditDomain,
  userId: string | null,
  action: string,
  entity: string,
  entityId: number | null,
  details?: unknown
): Promise<void> {
  await db.query(
    `INSERT INTO store_audit_logs (school_id, session_id, domain, user_id, action, entity, entity_id, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [schoolId, sessionId, domain, userId, action, entity, entityId, details ? JSON.stringify(details) : null]
  );
}
