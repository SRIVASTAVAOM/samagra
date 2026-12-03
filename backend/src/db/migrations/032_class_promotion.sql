-- =====================================================================
-- 032: Class promotion and Last Year Balance
--
-- * classes.sort_order: the school's class sequence (Nursery, LKG, 1, 2 ...).
--   Used to suggest the next class on promotion and to sort class lists.
-- * fee_enrollments.promoted_from_enrollment_id: the previous year's
--   enrollment this one was promoted from.
-- * fee_enrollments.last_year_balance_in: where the unpaid balance of the
--   previous year is collected, chosen once at promotion:
--     OLD - in the previous academic year (default, nothing moves)
--     NEW - in this academic year, shown as "Last Year Balance"
--   The previous year's dues are not copied. With NEW, they are paid from
--   the new year's fee screen (receipt in the new year's series), so the
--   balance stays the same in both years and is counted only once in totals.
-- =====================================================================

ALTER TABLE classes ADD COLUMN IF NOT EXISTS sort_order INT;

ALTER TABLE fee_enrollments
  ADD COLUMN IF NOT EXISTS promoted_from_enrollment_id BIGINT REFERENCES fee_enrollments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_year_balance_in VARCHAR(3) CHECK (last_year_balance_in IN ('OLD','NEW')),
  ADD COLUMN IF NOT EXISTS promoted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS promoted_by UUID REFERENCES users(id) ON DELETE SET NULL;

-- One promotion per previous-year enrollment
CREATE UNIQUE INDEX IF NOT EXISTS ux_fe_promoted_from ON fee_enrollments (promoted_from_enrollment_id)
  WHERE promoted_from_enrollment_id IS NOT NULL;

-- v_due_status: new columns at the end say where each due is collected.
-- is_carried = the due belongs to a previous year whose balance is collected in the next year.
CREATE OR REPLACE VIEW v_due_status AS
SELECT
  d.id                       AS due_id,
  d.enrollment_id,
  e.student_id,
  e.session_id,
  e.class_id,
  e.school_id,
  d.head_id,
  h.code                     AS head_code,
  h.name                     AS head_name,
  h.head_type,
  h.priority                 AS head_priority,
  d.period_id,
  p.code                     AS period_code,
  p.sort_order               AS period_sort,
  COALESCE(d.due_date, p.due_date) AS due_date,
  d.source,
  d.gross_amount,
  COALESCE(c.conc, 0)                              AS concession,
  d.gross_amount - COALESCE(c.conc, 0)             AS net_amount,
  COALESCE(pd.paid, 0)                             AS paid,
  d.gross_amount - COALESCE(c.conc, 0) - COALESCE(pd.paid, 0) AS balance,
  COALESCE(rf.refunded, 0)                         AS refunded,
  COALESCE(ne.id, e.id)                            AS collect_enrollment_id,
  COALESCE(ne.session_id, e.session_id)            AS collect_session_id,
  COALESCE(ne.class_id, e.class_id)                AS collect_class_id,
  (ne.id IS NOT NULL)                              AS is_carried
FROM student_fee_dues d
JOIN fee_enrollments e   ON e.id = d.enrollment_id
JOIN fee_heads h         ON h.id = d.head_id
LEFT JOIN fee_periods p  ON p.id = d.period_id
LEFT JOIN fee_enrollments ne ON ne.promoted_from_enrollment_id = e.id AND ne.last_year_balance_in = 'NEW'
LEFT JOIN LATERAL (
  SELECT SUM(sc.amount) AS conc FROM student_concessions sc
  WHERE sc.due_id = d.id AND sc.is_active
) c ON TRUE
LEFT JOIN LATERAL (
  SELECT SUM(ri.amount) AS paid FROM receipt_items ri
  JOIN receipts r ON r.id = ri.receipt_id AND r.status = 'ACTIVE'
  WHERE ri.due_id = d.id
) pd ON TRUE
LEFT JOIN LATERAL (
  SELECT SUM(rf.amount) AS refunded FROM refunds rf WHERE rf.due_id = d.id
) rf ON TRUE
WHERE d.is_void = FALSE;

-- Per-enrollment totals. A carried balance is counted once: in the new year's
-- balance (and last_year_balance), and in the old year's carried_forward only.
CREATE OR REPLACE VIEW v_student_balance AS
SELECT
  x.school_id, x.session_id, x.enrollment_id, x.student_id, x.class_id,
  SUM(x.gross)      AS gross,
  SUM(x.concession) AS concession,
  SUM(x.net)        AS net,
  SUM(x.paid)       AS paid,
  SUM(x.balance)    AS balance,
  SUM(x.last_year)  AS last_year_balance,
  SUM(x.carried)    AS carried_forward
FROM (
  SELECT v.school_id, v.session_id, v.enrollment_id, v.student_id, v.class_id,
         v.gross_amount AS gross, v.concession, v.net_amount AS net, v.paid,
         CASE WHEN v.is_carried THEN 0 ELSE v.balance END AS balance,
         0::numeric AS last_year,
         CASE WHEN v.is_carried THEN v.balance ELSE 0 END AS carried
    FROM v_due_status v
  UNION ALL
  SELECT v.school_id, v.collect_session_id, v.collect_enrollment_id, v.student_id, v.collect_class_id,
         0, 0, 0, 0, v.balance, v.balance, 0
    FROM v_due_status v
   WHERE v.is_carried
) x
GROUP BY x.school_id, x.session_id, x.enrollment_id, x.student_id, x.class_id;
