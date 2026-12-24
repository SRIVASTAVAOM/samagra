-- =====================================================================
-- 060: Daily Expense
--
-- expense_heads       Heads made by the school: Tea, Diesel, Bus maintenance.
-- expenses            One entry = one voucher. Never deleted, only cancelled.
-- expense_logs        Every edit and cancel with its reason and the old values.
-- expense_popup_seen  Management user who has already seen the evening popup of a date.
--
-- Only new tables. Buses come from the existing "buses" table.
-- The module is OFF for every school until Super Admin turns it on (config/modules.registry.ts).
-- =====================================================================

CREATE TABLE IF NOT EXISTS expense_heads (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id   UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name        VARCHAR(60) NOT NULL,
  for_bus     BOOLEAN NOT NULL DEFAULT FALSE,      -- the entry can name a bus
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_expense_heads ON expense_heads (school_id, lower(name));

CREATE TABLE IF NOT EXISTS expenses (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id        UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  voucher_no       INT NOT NULL,                   -- 1, 2, 3 ... per school
  expense_date     DATE NOT NULL,
  head_id          BIGINT NOT NULL REFERENCES expense_heads(id),
  bus_id           BIGINT REFERENCES buses(id) ON DELETE SET NULL,
  detail           VARCHAR(300) NOT NULL,
  paid_to          VARCHAR(120),
  amount           NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  bill_url         TEXT,
  is_cancelled     BOOLEAN NOT NULL DEFAULT FALSE,
  created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  created_by_name  VARCHAR(150),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (school_id, voucher_no)
);
CREATE INDEX IF NOT EXISTS ix_expenses_date ON expenses (school_id, expense_date);

CREATE TABLE IF NOT EXISTS expense_logs (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  expense_id  BIGINT NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  action      VARCHAR(10) NOT NULL CHECK (action IN ('EDIT', 'CANCEL')),
  reason      VARCHAR(300) NOT NULL,
  old_values  JSONB,
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  user_name   VARCHAR(150),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_expense_logs ON expense_logs (expense_id, created_at);

CREATE TABLE IF NOT EXISTS expense_popup_seen (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seen_date  DATE NOT NULL,
  PRIMARY KEY (user_id, seen_date)
);
