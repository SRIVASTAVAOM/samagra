-- =====================================================================
-- 054: Staff > Payroll
--
-- salary_heads                 Head master: earnings (Basic, HRA, ...) and deductions (PF, Advance, ...)
-- staff_salary_structures      A staff member's monthly salary from a date (a new row on each revision)
-- staff_salary_structure_items Amount of each head in that structure
-- payroll_months               One salary sheet per school and month (DRAFT, then FINAL = locked)
-- payroll_lines                One row per staff in a month: attendance days, payable days, totals, payment
-- payroll_line_items           Head-wise amounts of a line (head name copied so old sheets stay the same)
-- payroll_activity_logs        Who changed what, from which login id, when (old and new value)
--
-- Payable days = days in month - absent days (not covered by approved leave) - 0.5 x half days.
-- Days not marked in Staff Attendance are not deducted. Payable days can be entered by hand
-- (days_source = 'MANUAL'); saved days are kept until attendance is fetched again on request.
-- A prorated head pays (amount / days in month) x payable days; a fixed head pays its full amount.
--
-- Staff bank details (account no., IFSC) are kept on staff_profiles and are entered and
-- changed only from the Payroll salary details screen. They can be printed on the salary sheet.
-- =====================================================================

ALTER TABLE staff_profiles
  ADD COLUMN IF NOT EXISTS bank_account_no VARCHAR(30),
  ADD COLUMN IF NOT EXISTS bank_ifsc       VARCHAR(11);

CREATE TABLE IF NOT EXISTS salary_heads (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id   UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name        VARCHAR(60) NOT NULL,
  head_type   VARCHAR(10) NOT NULL CHECK (head_type IN ('EARNING', 'DEDUCTION')),
  prorate     BOOLEAN NOT NULL DEFAULT TRUE,     -- TRUE: cut by payable days; FALSE: fixed amount
  sort_order  INT NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (school_id, name)
);

CREATE TABLE IF NOT EXISTS staff_salary_structures (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id       UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  staff_id        UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
  effective_from  DATE NOT NULL,                  -- first day of the month it applies from
  remarks         VARCHAR(300),
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (staff_id, effective_from)
);
CREATE INDEX IF NOT EXISTS ix_salary_struct_school ON staff_salary_structures (school_id, staff_id, effective_from DESC);

CREATE TABLE IF NOT EXISTS staff_salary_structure_items (
  structure_id  BIGINT NOT NULL REFERENCES staff_salary_structures(id) ON DELETE CASCADE,
  head_id       BIGINT NOT NULL REFERENCES salary_heads(id),
  amount        NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  PRIMARY KEY (structure_id, head_id)
);

CREATE TABLE IF NOT EXISTS payroll_months (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id     UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  month         DATE NOT NULL CHECK (EXTRACT(DAY FROM month) = 1),   -- 2026-12-01 = December 2026
  status        VARCHAR(10) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'FINAL')),
  finalized_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  finalized_at  TIMESTAMPTZ,
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (school_id, month)
);

CREATE TABLE IF NOT EXISTS payroll_lines (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  payroll_month_id  BIGINT NOT NULL REFERENCES payroll_months(id) ON DELETE CASCADE,
  staff_id          UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
  staff_name        VARCHAR(120) NOT NULL,          -- copied at the time of the sheet
  employee_code     VARCHAR(50),
  designation       VARCHAR(100),

  days_in_month     INT NOT NULL,
  present_days      NUMERIC(5,1) NOT NULL DEFAULT 0,
  absent_days       NUMERIC(5,1) NOT NULL DEFAULT 0, -- absent, not covered by approved leave
  leave_days        NUMERIC(5,1) NOT NULL DEFAULT 0, -- approved leave days in the month
  half_days         NUMERIC(5,1) NOT NULL DEFAULT 0,
  payable_days      NUMERIC(5,1) NOT NULL CHECK (payable_days >= 0),
  days_source       VARCHAR(10) NOT NULL DEFAULT 'AUTO' CHECK (days_source IN ('AUTO', 'MANUAL')),
  attendance_fetched_at TIMESTAMPTZ,

  gross             NUMERIC(12,2) NOT NULL DEFAULT 0,
  deductions        NUMERIC(12,2) NOT NULL DEFAULT 0,
  net               NUMERIC(12,2) NOT NULL DEFAULT 0,

  payment_status    VARCHAR(10) NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID', 'PAID')),
  paid_on           DATE,
  payment_mode      VARCHAR(10) CHECK (payment_mode IN ('CASH', 'BANK', 'UPI', 'CHEQUE')),
  payment_ref       VARCHAR(100),
  remarks           VARCHAR(300),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (payroll_month_id, staff_id)
);

CREATE TABLE IF NOT EXISTS payroll_line_items (
  line_id      BIGINT NOT NULL REFERENCES payroll_lines(id) ON DELETE CASCADE,
  head_id      BIGINT NOT NULL REFERENCES salary_heads(id),
  head_name    VARCHAR(60) NOT NULL,
  head_type    VARCHAR(10) NOT NULL CHECK (head_type IN ('EARNING', 'DEDUCTION')),
  prorate      BOOLEAN NOT NULL,
  full_amount  NUMERIC(12,2) NOT NULL,              -- monthly amount from the salary structure
  amount       NUMERIC(12,2) NOT NULL,              -- amount for this month (after proration or edit)
  is_manual    BOOLEAN NOT NULL DEFAULT FALSE,      -- TRUE when the amount was edited by hand
  PRIMARY KEY (line_id, head_id)
);

CREATE TABLE IF NOT EXISTS payroll_activity_logs (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id        UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  user_id          UUID REFERENCES users(id) ON DELETE SET NULL,
  user_identifier  VARCHAR(120),                    -- login id at the time of the change
  user_name        VARCHAR(120),
  action           VARCHAR(40) NOT NULL,            -- e.g. HEAD_UPDATE, STRUCTURE_SAVE, DAYS_EDIT, AMOUNT_EDIT, FINALIZE
  entity           VARCHAR(40) NOT NULL,
  entity_id        BIGINT,
  staff_id         UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
  month            DATE,
  field            VARCHAR(60),
  old_value        TEXT,
  new_value        TEXT,
  details          JSONB,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_payroll_log_school_time ON payroll_activity_logs (school_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_payroll_log_staff ON payroll_activity_logs (school_id, staff_id, created_at DESC);
