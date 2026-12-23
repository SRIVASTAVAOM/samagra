/**
 * Dues engine — synchronises student_fee_dues with the fee structure and transport.
 *
 * Idempotent; safe to run any number of times:
 *  1. Build the expected dues from fee_structure (class, NEW/OLD) and transport stops.
 *  2. Insert dues that are missing.
 *  3. Update changed amounts, unless the new amount would fall below what is already paid.
 *  4. Void dues that are no longer expected, unless they have payments.
 *  5. Recalculate category concessions on dues that have no payments yet.
 * Rows that cannot be changed because of payments are returned as `conflicts`.
 */
import { PoolClient } from 'pg';
import { many, one } from './fee.lib';

export interface GenerateScope { schoolId: string; sessionId: string; classId?: string | null; enrollmentId?: number | null; enrollmentIds?: number[] | null }

// Paid amount of due `d` (active receipts only)
const PAID = `(SELECT COALESCE(SUM(ri.amount),0) FROM receipt_items ri JOIN receipts r ON r.id = ri.receipt_id AND r.status = 'ACTIVE' WHERE ri.due_id = d.id)`;
const MATCH = `d.enrollment_id = e.en_id AND d.head_id = e.head_id AND d.period_id = e.period_id AND d.source = e.source AND NOT d.is_void`;

export async function generateDues(c: PoolClient, s: GenerateScope) {
  // One generation per academic year at a time
  await c.query('SELECT pg_advisory_xact_lock(1001, hashtext($1::text))', [s.sessionId]);
  const transportHead = await one(c, `SELECT id FROM fee_heads WHERE school_id = $1 AND code = 'TRANSPORT'`, [s.schoolId]);
  const p = [s.schoolId, s.sessionId, s.classId ?? null, s.enrollmentId ?? null, s.enrollmentIds && s.enrollmentIds.length ? s.enrollmentIds : null];

  await c.query(`CREATE TEMP TABLE IF NOT EXISTS tmp_scope (en_id BIGINT PRIMARY KEY) ON COMMIT DROP`);
  await c.query(`CREATE TEMP TABLE IF NOT EXISTS tmp_expected (en_id BIGINT, head_id BIGINT, period_id BIGINT, amount NUMERIC(12,2), source VARCHAR(10)) ON COMMIT DROP`);
  await c.query('TRUNCATE tmp_scope, tmp_expected');

  await c.query(`
    INSERT INTO tmp_scope
    SELECT e.id FROM fee_enrollments e
     WHERE e.school_id = $1 AND e.session_id = $2
       AND ($3::uuid IS NULL OR e.class_id = $3)
       AND ($4::bigint IS NULL OR e.id = $4)
       AND ($5::bigint[] IS NULL OR e.id = ANY($5::bigint[]))`, p);

  // Block collections on these students while syncing
  await c.query('SELECT 1 FROM fee_enrollments WHERE id IN (SELECT en_id FROM tmp_scope) FOR UPDATE');

  // 1a. Expected dues from the fee structure
  await c.query(`
    INSERT INTO tmp_expected
    SELECT en.id, fs.head_id, fs.period_id, SUM(fs.amount), 'STRUCTURE'
      FROM tmp_scope sc
      JOIN fee_enrollments en ON en.id = sc.en_id
      JOIN fee_structure fs ON fs.session_id = en.session_id AND fs.class_id = en.class_id
           AND (fs.applies_to = 'ALL' OR (fs.applies_to = 'NEW') = en.is_new_admission)
      JOIN fee_periods fp ON fp.id = fs.period_id
      LEFT JOIN fee_periods xp ON xp.id = en.exit_period_id
     WHERE xp.id IS NULL OR fp.sort_order < xp.sort_order
     GROUP BY en.id, fs.head_id, fs.period_id
    HAVING SUM(fs.amount) > 0`);

  // 1b. Expected transport dues (latest assignment wins if two overlap)
  if (transportHead) {
    await c.query(`
      INSERT INTO tmp_expected
      SELECT en_id, $1, period_id, fare, 'TRANSPORT' FROM (
        SELECT DISTINCT ON (en.id, p.id) en.id AS en_id, p.id AS period_id, ts.monthly_fare AS fare
          FROM tmp_scope sc
          JOIN fee_enrollments en   ON en.id = sc.en_id
          JOIN student_transport t  ON t.enrollment_id = en.id
          JOIN transport_stops ts   ON ts.id = t.stop_id
          JOIN fee_periods f        ON f.id = t.from_period_id
          LEFT JOIN fee_periods tp  ON tp.id = t.to_period_id
          JOIN fee_periods p        ON p.session_id = en.session_id AND p.transport_applicable
                                    AND p.sort_order >= f.sort_order AND (tp.id IS NULL OR p.sort_order <= tp.sort_order)
          LEFT JOIN fee_periods xp  ON xp.id = en.exit_period_id
         WHERE xp.id IS NULL OR p.sort_order < xp.sort_order
         ORDER BY en.id, p.id, t.id DESC
      ) x WHERE fare > 0`, [transportHead.id]);
  }

  // 2. Missing dues
  const ins = await c.query(`
    INSERT INTO student_fee_dues (enrollment_id, head_id, period_id, gross_amount, source)
    SELECT e.en_id, e.head_id, e.period_id, e.amount, e.source FROM tmp_expected e
     WHERE NOT EXISTS (SELECT 1 FROM student_fee_dues d WHERE ${MATCH})`);

  // 3. Changed amounts — must stay >= paid + retained concessions
  const changed = await many(c, `
    SELECT d.id AS due_id, d.enrollment_id, d.head_id, d.period_id, d.gross_amount AS old_amount, e.amount AS new_amount,
           ${PAID} AS paid,
           (SELECT COALESCE(SUM(sc.amount),0) FROM student_concessions sc WHERE sc.due_id = d.id AND sc.is_active
               AND (sc.source <> 'CATEGORY' OR ${PAID} > 0)) AS kept_conc
      FROM student_fee_dues d JOIN tmp_expected e ON ${MATCH}
     WHERE d.gross_amount <> e.amount`);
  const conflicts: any[] = [];
  const toUpdateIds: string[] = [];
  const toUpdateAmounts: string[] = [];
  for (const r of changed) {
    if (Number(r.new_amount) >= Number(r.paid) + Number(r.kept_conc)) {
      toUpdateIds.push(String(r.due_id));
      toUpdateAmounts.push(String(r.new_amount));
    } else {
      conflicts.push({ ...r, reason: 'New amount is lower than the amount already paid; review manually' });
    }
  }
  let updated = 0;
  if (toUpdateIds.length > 0) {
    const upd = await c.query(
      `UPDATE student_fee_dues d
          SET gross_amount = u.amount
         FROM UNNEST($1::bigint[], $2::numeric(12,2)[]) AS u(id, amount)
        WHERE d.id = u.id`,
      [toUpdateIds, toUpdateAmounts]
    );
    updated = upd.rowCount ?? toUpdateIds.length;
  }

  // 4. Dues no longer expected — void if unpaid, otherwise report
  const stale = await many(c, `
    SELECT d.id AS due_id, d.enrollment_id, d.head_id, d.period_id, d.gross_amount, ${PAID} AS paid
      FROM student_fee_dues d JOIN tmp_scope sc ON sc.en_id = d.enrollment_id
     WHERE d.source IN ('STRUCTURE','TRANSPORT') AND NOT d.is_void
       AND NOT EXISTS (SELECT 1 FROM tmp_expected e WHERE ${MATCH})`);
  const toVoidIds: string[] = [];
  for (const r of stale) {
    if (Number(r.paid) === 0) {
      toVoidIds.push(String(r.due_id));
    } else {
      conflicts.push({ ...r, reason: 'Due is no longer in the structure/transport but has payments' });
    }
  }
  let voided = 0;
  if (toVoidIds.length > 0) {
    const vd = await c.query('UPDATE student_fee_dues SET is_void = TRUE WHERE id = ANY($1::bigint[])', [toVoidIds]);
    voided = vd.rowCount ?? toVoidIds.length;
  }

  // 5. Category concessions on unpaid dues
  await c.query(`
    DELETE FROM student_concessions sc USING student_fee_dues d, tmp_scope s
     WHERE sc.due_id = d.id AND d.enrollment_id = s.en_id AND sc.source = 'CATEGORY' AND ${PAID} = 0`);
  const conc = await c.query(`
    INSERT INTO student_concessions (due_id, amount, source, reason)
    SELECT due_id, amt, 'CATEGORY', reason FROM (
      SELECT d.id AS due_id,
             LEAST(CASE r.conc_type WHEN 'PERCENT' THEN ROUND(d.gross_amount * r.value / 100, 2) ELSE r.value END,
                   d.gross_amount - (SELECT COALESCE(SUM(x.amount),0) FROM student_concessions x WHERE x.due_id = d.id AND x.is_active)) AS amt,
             'Category: ' || cat.name AS reason
        FROM student_fee_dues d
        JOIN tmp_scope s ON s.en_id = d.enrollment_id
        JOIN fee_enrollments en ON en.id = d.enrollment_id
        JOIN fee_categories cat ON cat.id = en.fee_category_id
        JOIN LATERAL (
          SELECT * FROM category_concession_rules r
           WHERE r.session_id = en.session_id AND r.category_id = en.fee_category_id AND r.head_id = d.head_id
             AND (r.period_id = d.period_id OR r.period_id IS NULL)
           ORDER BY r.period_id NULLS LAST LIMIT 1) r ON TRUE
       WHERE NOT d.is_void AND d.source IN ('STRUCTURE','TRANSPORT')
         AND NOT EXISTS (SELECT 1 FROM student_concessions x WHERE x.due_id = d.id AND x.source = 'CATEGORY' AND x.is_active)
    ) q WHERE amt > 0`);

  const students = await one(c, 'SELECT count(*)::int AS n FROM tmp_scope');
  return { students: students.n, inserted: ins.rowCount ?? 0, updated, voided, categoryConcessions: conc.rowCount ?? 0, conflicts };
}
