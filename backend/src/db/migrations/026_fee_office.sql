-- =====================================================================
-- 026: Fee Office — row-wise fee engine
--
-- Replaces the earlier fee module (migrations 019–021). The earlier tables
-- are NOT dropped: they are renamed with a legacy_ prefix so any existing
-- data stays in the database and can be reviewed or migrated later.
--
-- Design:
--  * Dues are stored row-wise: one row in student_fee_dues per enrollment,
--    fee head and period. New heads or periods add rows, never columns.
--  * Paid amounts are never stored. They are derived from receipt_items of
--    ACTIVE receipts (v_due_status), so cancellations and cheque returns
--    need no compensating updates.
--  * Students, classes, sections, academic years, schools and users are the
--    existing SAMAGRA tables (UUID keys). Fee-internal tables use BIGINT
--    identity keys.
-- =====================================================================

-- ---------- 0. KEEP THE EARLIER FEE TABLES UNDER A legacy_ PREFIX ----------
ALTER TABLE IF EXISTS fee_receipt_items       RENAME TO legacy_fee_receipt_items;
ALTER TABLE IF EXISTS fee_receipts            RENAME TO legacy_fee_receipts;
ALTER TABLE IF EXISTS student_fee_concessions RENAME TO legacy_student_fee_concessions;
ALTER TABLE IF EXISTS student_fees            RENAME TO legacy_student_fees;
ALTER TABLE IF EXISTS fee_structure_items     RENAME TO legacy_fee_structure_items;
ALTER TABLE IF EXISTS fee_structures          RENAME TO legacy_fee_structures;
ALTER TABLE IF EXISTS fee_cycles              RENAME TO legacy_fee_cycles;
ALTER TABLE IF EXISTS fee_head_slots          RENAME TO legacy_fee_head_slots;
ALTER TABLE IF EXISTS fee_heads               RENAME TO legacy_fee_heads;
ALTER TABLE IF EXISTS fee_counter_shifts      RENAME TO legacy_fee_counter_shifts;
ALTER TABLE IF EXISTS transport_route_slabs   RENAME TO legacy_transport_route_slabs;
ALTER TABLE IF EXISTS transport_head_settings RENAME TO legacy_transport_head_settings;

-- ---------- 1. SCHOOL SETTINGS, AUDIT ----------
ALTER TABLE schools ADD COLUMN IF NOT EXISTS receipt_prefix VARCHAR(10) NOT NULL DEFAULT 'R';

CREATE TABLE fee_audit_logs (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id   UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  action      VARCHAR(60) NOT NULL,                      -- e.g. RECEIPT_CANCEL
  entity      VARCHAR(60) NOT NULL,
  entity_id   BIGINT,
  details     JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_fee_audit_school_time ON fee_audit_logs (school_id, created_at);

-- ---------- 2. FEE PERIODS (billing months/quarters of an academic year) ----------
CREATE TABLE fee_periods (
  id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id            UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  code                  VARCHAR(10) NOT NULL,             -- 'APR', 'Q1'
  name                  VARCHAR(40) NOT NULL,             -- 'April 2026'
  sort_order            INT NOT NULL,
  due_date              DATE NOT NULL,                     -- late fee applies after this date
  transport_applicable  BOOLEAN NOT NULL DEFAULT TRUE,     -- FALSE for months without bus service
  UNIQUE (session_id, code),
  UNIQUE (session_id, sort_order)
);

-- ---------- 3. FEE MASTERS ----------
-- head_type:
--   RECURRING  every period (tuition, computer)
--   ONE_TIME   once a year (admission, annual charges); set in one period of the structure
--   TRANSPORT  derived from the stop fare, not the structure
--   FINE       late fee, created by the system
--   MISC       manual charges, cheque return charge, etc.
CREATE TABLE fee_heads (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id      UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  code           VARCHAR(30) NOT NULL,
  name           VARCHAR(80) NOT NULL,
  head_type      VARCHAR(20) NOT NULL CHECK (head_type IN ('RECURRING','ONE_TIME','TRANSPORT','FINE','MISC')),
  is_refundable  BOOLEAN NOT NULL DEFAULT FALSE,
  priority       INT NOT NULL DEFAULT 100,                 -- lower = settled first in AUTO allocation
  is_system      BOOLEAN NOT NULL DEFAULT FALSE,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (school_id, code)
);

-- session x class x head x period = amount; applies_to ALL / NEW (new admissions) / OLD (continuing)
CREATE TABLE fee_structure (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id  UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  class_id    UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  head_id     BIGINT NOT NULL REFERENCES fee_heads(id),
  period_id   BIGINT NOT NULL REFERENCES fee_periods(id),
  applies_to  VARCHAR(3) NOT NULL DEFAULT 'ALL' CHECK (applies_to IN ('ALL','NEW','OLD')),
  amount      NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  UNIQUE (session_id, class_id, head_id, period_id, applies_to)
);

CREATE TABLE fee_categories (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id    UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name         VARCHAR(60) NOT NULL,
  description  TEXT,
  UNIQUE (school_id, name)
);

-- PERCENT or FLAT per period on one head; period_id NULL = every period of that head
CREATE TABLE category_concession_rules (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id   UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  category_id  BIGINT NOT NULL REFERENCES fee_categories(id),
  head_id      BIGINT NOT NULL REFERENCES fee_heads(id),
  period_id    BIGINT REFERENCES fee_periods(id),
  conc_type    VARCHAR(7) NOT NULL CHECK (conc_type IN ('PERCENT','FLAT')),
  value        NUMERIC(12,2) NOT NULL CHECK (value > 0),
  CHECK (conc_type <> 'PERCENT' OR value <= 100)
);
CREATE UNIQUE INDEX ux_ccr ON category_concession_rules (session_id, category_id, head_id, COALESCE(period_id, 0));

CREATE TABLE banks (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id  UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name       VARCHAR(100) NOT NULL,
  UNIQUE (school_id, name)
);

-- ---------- 4. FEE ENROLLMENT (student x academic year) ----------
-- Class, section and fee category of a student for one academic year.
-- Created from the Student Directory; keeps history across years.
CREATE TABLE fee_enrollments (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id         UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id        UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  session_id        UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  class_id          UUID NOT NULL REFERENCES classes(id),
  section_id        UUID REFERENCES sections(id) ON DELETE SET NULL,
  fee_category_id   BIGINT REFERENCES fee_categories(id),
  is_new_admission  BOOLEAN NOT NULL DEFAULT FALSE,
  exit_period_id    BIGINT REFERENCES fee_periods(id),     -- TC/LEFT: no dues from this period onward
  exit_status       VARCHAR(12) CHECK (exit_status IN ('TC','LEFT','PASSED_OUT')),
  exit_date         DATE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (student_id, session_id)
);
CREATE INDEX ix_fe_session_class ON fee_enrollments (session_id, class_id);
CREATE INDEX ix_fe_school ON fee_enrollments (school_id);

-- ---------- 5. TRANSPORT ----------
CREATE TABLE buses (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id     UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  bus_no        VARCHAR(30) NOT NULL,
  driver_name   VARCHAR(100),
  driver_phone  VARCHAR(15),
  capacity      INT,
  UNIQUE (school_id, bus_no)
);

CREATE TABLE transport_routes (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id  UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  bus_id      BIGINT REFERENCES buses(id),
  name        VARCHAR(100) NOT NULL,
  UNIQUE (session_id, name)
);

CREATE TABLE transport_stops (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  route_id       BIGINT NOT NULL REFERENCES transport_routes(id) ON DELETE CASCADE,
  name           VARCHAR(100) NOT NULL,
  monthly_fare   NUMERIC(12,2) NOT NULL CHECK (monthly_fare >= 0),
  UNIQUE (route_id, name)
);

-- Stop assignment for a range of periods. A change of stop is a new row.
CREATE TABLE student_transport (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  enrollment_id       BIGINT NOT NULL REFERENCES fee_enrollments(id) ON DELETE CASCADE,
  stop_id             BIGINT NOT NULL REFERENCES transport_stops(id),
  from_period_id      BIGINT NOT NULL REFERENCES fee_periods(id),
  to_period_id        BIGINT REFERENCES fee_periods(id),   -- NULL = until year end
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_st_enrollment ON student_transport (enrollment_id);

-- ---------- 6. LATE FEE RULE ----------
-- PER_DAY   days late x amount, capped at max_amount
-- PER_MONTH 30-day blocks late (rounded up) x amount, capped at max_amount
-- FLAT      amount, once per period
CREATE TABLE fine_rules (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id  UUID NOT NULL UNIQUE REFERENCES academic_years(id) ON DELETE CASCADE,
  fine_type   VARCHAR(9) NOT NULL CHECK (fine_type IN ('PER_DAY','PER_MONTH','FLAT')),
  amount      NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  grace_days  INT NOT NULL DEFAULT 0 CHECK (grace_days >= 0),
  max_amount  NUMERIC(12,2),
  is_active   BOOLEAN NOT NULL DEFAULT TRUE
);

-- ---------- 7. STUDENT FEE DUES ----------
-- source: STRUCTURE | TRANSPORT | FINE (late fee) | MANUAL (ad-hoc charge) | BOUNCE (cheque return charge)
-- is_void: excluded from all totals; rows are kept for history.
CREATE TABLE student_fee_dues (
  id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  enrollment_id           BIGINT NOT NULL REFERENCES fee_enrollments(id) ON DELETE CASCADE,
  head_id                 BIGINT NOT NULL REFERENCES fee_heads(id),
  period_id               BIGINT REFERENCES fee_periods(id),
  gross_amount            NUMERIC(12,2) NOT NULL CHECK (gross_amount >= 0),
  source                  VARCHAR(10) NOT NULL CHECK (source IN ('STRUCTURE','TRANSPORT','FINE','MANUAL','BOUNCE')),
  due_date                DATE,                            -- NULL = period due date
  remarks                 TEXT,
  is_void                 BOOLEAN NOT NULL DEFAULT FALSE,
  created_by_receipt_id   BIGINT,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_dues_generated ON student_fee_dues (enrollment_id, head_id, period_id, source)
  WHERE source IN ('STRUCTURE','TRANSPORT') AND is_void = FALSE;
CREATE UNIQUE INDEX ux_dues_fine ON student_fee_dues (enrollment_id, period_id)
  WHERE source = 'FINE' AND is_void = FALSE;
CREATE INDEX ix_dues_enrollment ON student_fee_dues (enrollment_id);

-- source: CATEGORY (rule-based), MANUAL (granted by staff), WAIVER (late fee waived)
CREATE TABLE student_concessions (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  due_id       BIGINT NOT NULL REFERENCES student_fee_dues(id) ON DELETE CASCADE,
  amount       NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  source       VARCHAR(10) NOT NULL CHECK (source IN ('CATEGORY','MANUAL','WAIVER')),
  reason       TEXT,
  approved_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_conc_due ON student_concessions (due_id) WHERE is_active;

-- ---------- 8. COUNTER SHIFTS ----------
CREATE TABLE cashier_shifts (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id      UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  opened_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  opening_cash   NUMERIC(12,2) NOT NULL DEFAULT 0,
  closed_at      TIMESTAMPTZ,
  expected_cash  NUMERIC(12,2),
  counted_cash   NUMERIC(12,2),
  difference     NUMERIC(12,2),
  remarks        TEXT,
  status         VARCHAR(6) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CLOSED'))
);
CREATE UNIQUE INDEX ux_one_open_shift ON cashier_shifts (user_id) WHERE status = 'OPEN';

-- ---------- 9. RECEIPTS ----------
CREATE TABLE receipt_counters (
  school_id   UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  session_id  UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  last_no     INT NOT NULL DEFAULT 0,
  PRIMARY KEY (school_id, session_id)
);

CREATE TABLE receipts (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id           UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  session_id          UUID NOT NULL REFERENCES academic_years(id),
  receipt_no          INT NOT NULL,
  receipt_code        VARCHAR(40) NOT NULL,                -- 'R/2026-27/000123'
  receipt_date        DATE NOT NULL,
  enrollment_id       BIGINT NOT NULL REFERENCES fee_enrollments(id),
  total_amount        NUMERIC(12,2) NOT NULL CHECK (total_amount > 0),
  fine_amount         NUMERIC(12,2) NOT NULL DEFAULT 0,
  status              VARCHAR(9) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CANCELLED','BOUNCED')),
  channel             VARCHAR(7) NOT NULL DEFAULT 'COUNTER' CHECK (channel IN ('COUNTER','ONLINE')),
  remarks             TEXT,
  collected_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  shift_id            BIGINT REFERENCES cashier_shifts(id),
  replaces_receipt_id BIGINT REFERENCES receipts(id),
  cancelled_at        TIMESTAMPTZ,
  cancelled_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  cancel_reason       TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (school_id, session_id, receipt_no)
);
CREATE INDEX ix_receipts_date ON receipts (school_id, receipt_date);
CREATE INDEX ix_receipts_enrollment ON receipts (enrollment_id);

ALTER TABLE student_fee_dues
  ADD CONSTRAINT fk_dues_receipt FOREIGN KEY (created_by_receipt_id) REFERENCES receipts(id);

CREATE TABLE receipt_items (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  receipt_id  BIGINT NOT NULL REFERENCES receipts(id),
  due_id      BIGINT NOT NULL REFERENCES student_fee_dues(id),
  amount      NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  UNIQUE (receipt_id, due_id)
);
CREATE INDEX ix_items_due ON receipt_items (due_id);

CREATE TABLE receipt_payments (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  receipt_id       BIGINT NOT NULL REFERENCES receipts(id),
  mode             VARCHAR(8) NOT NULL CHECK (mode IN ('CASH','CHEQUE','DD','UPI','CARD','NEFT','ONLINE')),
  amount           NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  instrument_no    VARCHAR(60),
  instrument_date  DATE,
  bank_id          BIGINT REFERENCES banks(id),
  status           VARCHAR(8) NOT NULL DEFAULT 'CLEARED' CHECK (status IN ('CLEARED','PENDING','BOUNCED')),
  cleared_date     DATE,
  bounce_date      DATE,
  bounce_reason    TEXT,
  CHECK (mode NOT IN ('CHEQUE','DD') OR instrument_no IS NOT NULL)
);
CREATE INDEX ix_payments_receipt ON receipt_payments (receipt_id);

-- ---------- 10. REFUNDS ----------
CREATE TABLE refunds (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id     UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  due_id        BIGINT NOT NULL REFERENCES student_fee_dues(id),
  refund_date   DATE NOT NULL,
  amount        NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  mode          VARCHAR(8) NOT NULL CHECK (mode IN ('CASH','CHEQUE','NEFT','UPI')),
  reference_no  VARCHAR(60),
  reason        TEXT NOT NULL,
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  shift_id      BIGINT REFERENCES cashier_shifts(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_refunds_due ON refunds (due_id);

-- ---------- 11. ONLINE PAYMENTS ----------
CREATE TABLE payment_orders (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id            UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  enrollment_id        BIGINT NOT NULL REFERENCES fee_enrollments(id),
  gateway              VARCHAR(20) NOT NULL,
  gateway_order_id     VARCHAR(80) NOT NULL UNIQUE,
  amount               NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  allocation           JSONB NOT NULL,
  -- REVIEW: money received but the receipt could not be issued automatically
  status               VARCHAR(7) NOT NULL DEFAULT 'CREATED' CHECK (status IN ('CREATED','PAID','FAILED','REVIEW')),
  review_note          TEXT,
  gateway_payment_id   VARCHAR(80),
  receipt_id           BIGINT REFERENCES receipts(id),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at              TIMESTAMPTZ
);

-- ---------- 12. SMS REMINDERS ----------
CREATE TABLE sms_outbox (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id     UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id    UUID REFERENCES student_profiles(id) ON DELETE SET NULL,
  phone         VARCHAR(20) NOT NULL,
  message       TEXT NOT NULL,
  purpose       VARCHAR(20) NOT NULL DEFAULT 'REMINDER',
  status        VARCHAR(7) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','SENT','FAILED')),
  provider_ref  VARCHAR(80),
  error         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at       TIMESTAMPTZ
);
CREATE INDEX ix_sms_status ON sms_outbox (school_id, status);

-- ---------- 13. VIEWS ----------
-- Staff display name for receipts and reports
CREATE VIEW v_fee_users AS
SELECT u.id, u.school_id,
       COALESCE(NULLIF(TRIM(CONCAT(sp.first_name, ' ', sp.last_name)), ''), u.identifier) AS full_name
  FROM users u LEFT JOIN staff_profiles sp ON sp.user_id = u.id;

-- Student details used by the fee screens
CREATE VIEW v_fee_students AS
SELECT sp.id,
       u.school_id,
       sp.admission_number AS adm_no,
       TRIM(CONCAT(sp.first_name, ' ', sp.last_name)) AS name,
       sp.father_name,
       COALESCE(NULLIF(sp.emergency_phone, ''), u.phone) AS phone,
       sp.current_class_id,
       sp.current_section_id,
       sp.is_active
  FROM student_profiles sp JOIN users u ON u.id = sp.user_id;

-- Gross, concession, net, paid, balance and refunded for every due
CREATE VIEW v_due_status AS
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
  COALESCE(rf.refunded, 0)                         AS refunded
FROM student_fee_dues d
JOIN fee_enrollments e   ON e.id = d.enrollment_id
JOIN fee_heads h         ON h.id = d.head_id
LEFT JOIN fee_periods p  ON p.id = d.period_id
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

-- Per-enrollment totals
CREATE VIEW v_student_balance AS
SELECT
  v.school_id, v.session_id, v.enrollment_id, v.student_id, v.class_id,
  SUM(v.gross_amount) AS gross,
  SUM(v.concession)   AS concession,
  SUM(v.net_amount)   AS net,
  SUM(v.paid)         AS paid,
  SUM(v.balance)      AS balance
FROM v_due_status v
GROUP BY v.school_id, v.session_id, v.enrollment_id, v.student_id, v.class_id;

-- Shapes used by the admin dashboard and student profile summaries
-- One row per payment of an active receipt (collection by mode)
CREATE VIEW v_fee_payment_lines AS
SELECT p.id, r.id AS receipt_id, r.school_id, e.student_id, r.receipt_code AS receipt_number,
       r.receipt_date AS payment_date, r.created_at,
       CASE WHEN p.mode IN ('CHEQUE','DD') THEN 'CHEQUE'
            WHEN p.mode IN ('NEFT','CARD') THEN 'BANK_TRANSFER'
            ELSE p.mode END AS payment_mode,
       p.amount AS amount_paid
  FROM receipt_payments p
  JOIN receipts r ON r.id = p.receipt_id AND r.status = 'ACTIVE'
  JOIN fee_enrollments e ON e.id = r.enrollment_id;

-- One row per active receipt
CREATE VIEW v_fee_receipt_list AS
SELECT r.id, r.school_id, e.student_id, r.receipt_code AS receipt_number, r.receipt_date AS payment_date,
       r.total_amount AS amount_paid, r.created_at,
       (SELECT string_agg(DISTINCT p.mode, '+') FROM receipt_payments p WHERE p.receipt_id = r.id) AS payment_mode
  FROM receipts r JOIN fee_enrollments e ON e.id = r.enrollment_id
 WHERE r.status = 'ACTIVE';

-- One row per due, net of concessions
CREATE VIEW v_fee_due_lines AS
SELECT v.due_id AS id, v.school_id, v.student_id, v.due_date, d.created_at,
       v.net_amount AS amount, v.paid AS amount_paid,
       CASE WHEN v.balance <= 0 THEN 'PAID' WHEN v.paid > 0 THEN 'PARTIAL' ELSE 'PENDING' END AS status
  FROM v_due_status v JOIN student_fee_dues d ON d.id = v.due_id;

-- ---------- 14. DEFAULT HEADS AND CATEGORY FOR EXISTING SCHOOLS ----------
-- New schools get these on first use of the fee screens (see fee setup service).
INSERT INTO fee_heads (school_id, code, name, head_type, priority, is_system)
SELECT s.id, h.code, h.name, h.head_type, h.priority, TRUE
  FROM schools s
 CROSS JOIN (VALUES ('TRANSPORT','Transport Fee','TRANSPORT',50),
                    ('LATE_FINE','Late Fee','FINE',900),
                    ('CHQ_BOUNCE','Cheque Return Charges','MISC',950)) AS h(code, name, head_type, priority)
ON CONFLICT (school_id, code) DO NOTHING;

INSERT INTO fee_categories (school_id, name, description)
SELECT id, 'GENERAL', 'Default category with no concession' FROM schools
ON CONFLICT (school_id, name) DO NOTHING;
