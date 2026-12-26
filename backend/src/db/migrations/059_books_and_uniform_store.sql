-- =====================================================================
-- 059: Book & Stationery + School Uniform Store (Additive Only)
-- Zero changes to existing fee, payment, receipt, or student tables.
-- Multi-tenancy: scoped by school_id + session_id (academic_years).
-- =====================================================================

-- ---------- 1. BOOK & STATIONERY MASTER ----------
CREATE TABLE IF NOT EXISTS store_book_sets (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id       UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  session_id      UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  class_id        UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  name            VARCHAR(150) NOT NULL,
  description     TEXT,
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (school_id, session_id, class_id, name)
);
CREATE INDEX IF NOT EXISTS ix_store_book_sets_tenant
  ON store_book_sets (school_id, session_id, class_id) WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS store_book_items (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id           UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  book_set_id         BIGINT NOT NULL REFERENCES store_book_sets(id) ON DELETE CASCADE,
  category            VARCHAR(20) NOT NULL
                      CHECK (category IN ('TEXTBOOK','WORKBOOK','NOTEBOOK','STATIONERY','OTHER')),
  item_name           VARCHAR(200) NOT NULL,
  publisher_or_brand  VARCHAR(150),
  isbn_or_sku         VARCHAR(80),
  unit_price          NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0),
  default_qty         INT NOT NULL DEFAULT 1 CHECK (default_qty > 0),
  is_optional         BOOLEAN NOT NULL DEFAULT FALSE,  -- TRUE e.g. Notebooks
  is_active           BOOLEAN NOT NULL DEFAULT TRUE,
  -- Optional inventory fields for future expansion
  track_stock         BOOLEAN NOT NULL DEFAULT FALSE,
  stock_qty           INT CHECK (stock_qty IS NULL OR stock_qty >= 0),
  low_stock_threshold INT CHECK (low_stock_threshold IS NULL OR low_stock_threshold >= 0),
  sort_order          INT NOT NULL DEFAULT 0,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_store_book_items_set
  ON store_book_items (school_id, book_set_id, category) WHERE is_active = TRUE;

-- ---------- 2. SCHOOL UNIFORM MASTER ----------
CREATE TABLE IF NOT EXISTS store_uniform_items (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id       UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  session_id      UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  class_id        UUID REFERENCES classes(id) ON DELETE SET NULL, -- NULL = all classes
  season          VARCHAR(12) NOT NULL CHECK (season IN ('SUMMER','WINTER','ALL_SEASON')),
  item_name       VARCHAR(200) NOT NULL,
  gender          VARCHAR(10) NOT NULL DEFAULT 'UNISEX' CHECK (gender IN ('BOYS','GIRLS','UNISEX')),
  description     TEXT,
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order      INT NOT NULL DEFAULT 0,
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_store_uniform_items_scope
  ON store_uniform_items (
    school_id,
    session_id,
    COALESCE(class_id, '00000000-0000-0000-0000-000000000000'::uuid),
    season,
    lower(item_name)
  );
CREATE INDEX IF NOT EXISTS ix_store_uniform_items_tenant
  ON store_uniform_items (school_id, session_id, class_id, season) WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS store_uniform_variants (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id           UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  uniform_item_id     BIGINT NOT NULL REFERENCES store_uniform_items(id) ON DELETE CASCADE,
  size_label          VARCHAR(40) NOT NULL,           -- '28', '30', 'M', 'L', 'FREE_SIZE'
  is_free_size        BOOLEAN NOT NULL DEFAULT FALSE,
  sku                 VARCHAR(80),
  unit_price          NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0),
  is_active           BOOLEAN NOT NULL DEFAULT TRUE,
  -- Optional inventory fields for future expansion
  track_stock         BOOLEAN NOT NULL DEFAULT FALSE,
  stock_qty           INT CHECK (stock_qty IS NULL OR stock_qty >= 0),
  low_stock_threshold INT CHECK (low_stock_threshold IS NULL OR low_stock_threshold >= 0),
  sort_order          INT NOT NULL DEFAULT 0,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (uniform_item_id, size_label)
);
CREATE INDEX IF NOT EXISTS ix_store_uniform_variants_item
  ON store_uniform_variants (school_id, uniform_item_id) WHERE is_active = TRUE;

-- ---------- 3. RECEIPT SEQUENCES (INDEPENDENT OF FEE RECEIPTS) ----------
-- BOOK -> 'BK/<session>/<seq>', UNIFORM -> 'UN/<session>/<seq>'
-- BOOK_PAY -> 'BKP/<session>/<seq>', UNIFORM_PAY -> 'UNP/<session>/<seq>'
CREATE TABLE IF NOT EXISTS store_receipt_counters (
  school_id   UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  session_id  UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  domain      VARCHAR(12) NOT NULL CHECK (domain IN ('BOOK','UNIFORM','BOOK_PAY','UNIFORM_PAY')),
  last_no     INT NOT NULL DEFAULT 0,
  PRIMARY KEY (school_id, session_id, domain)
);

-- ---------- 4. SALES HEADER ----------
CREATE TABLE IF NOT EXISTS store_sales (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id          UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  session_id         UUID NOT NULL REFERENCES academic_years(id),
  domain             VARCHAR(10) NOT NULL CHECK (domain IN ('BOOK','UNIFORM')),
  sale_no            INT NOT NULL,
  receipt_code       VARCHAR(50) NOT NULL,             -- e.g. 'BK/2026-27/000001' or 'UN/2026-27/000001'
  sale_date          DATE NOT NULL,
  student_id         UUID NOT NULL REFERENCES student_profiles(id),
  class_id           UUID REFERENCES classes(id) ON DELETE SET NULL,   -- snapshotted at sale time
  section_id         UUID REFERENCES sections(id) ON DELETE SET NULL,  -- snapshotted at sale time
  -- Historical monetary totals (derived & validated in tx)
  subtotal_mandatory NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (subtotal_mandatory >= 0),
  subtotal_optional  NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (subtotal_optional >= 0),
  gross_total        NUMERIC(12,2) NOT NULL CHECK (gross_total >= 0),
  discount_amount    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  discount_reason    TEXT,
  net_payable        NUMERIC(12,2) NOT NULL CHECK (net_payable >= 0),
  paid_total         NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (paid_total >= 0),
  balance_due        NUMERIC(12,2) GENERATED ALWAYS AS (net_payable - paid_total) STORED,
  status             VARCHAR(12) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CANCELLED')),
  remarks            TEXT,
  idempotency_key    VARCHAR(100),                     -- prevents duplicate sale creation
  sold_by            UUID REFERENCES users(id) ON DELETE SET NULL,
  cancelled_at       TIMESTAMPTZ,
  cancelled_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  cancel_reason      TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (discount_amount <= gross_total),
  CHECK (net_payable = gross_total - discount_amount),
  CHECK (paid_total <= net_payable),
  UNIQUE (school_id, session_id, domain, sale_no),
  UNIQUE (school_id, receipt_code)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_store_sales_idempotency
  ON store_sales (school_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_store_sales_lookup
  ON store_sales (school_id, session_id, domain, sale_date DESC, status);
CREATE INDEX IF NOT EXISTS ix_store_sales_student
  ON store_sales (school_id, student_id, session_id, domain);
CREATE INDEX IF NOT EXISTS ix_store_sales_class_sec
  ON store_sales (school_id, session_id, class_id, section_id) WHERE status = 'ACTIVE';

-- ---------- 5. SALE LINE ITEMS (PRICE & METADATA SNAPSHOT) ----------
CREATE TABLE IF NOT EXISTS store_sale_items (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id            UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  sale_id              BIGINT NOT NULL REFERENCES store_sales(id) ON DELETE CASCADE,
  domain               VARCHAR(10) NOT NULL CHECK (domain IN ('BOOK','UNIFORM')),
  -- Nullable source refs so historical invoices survive master edits/deactivations
  book_item_id         BIGINT REFERENCES store_book_items(id) ON DELETE SET NULL,
  uniform_item_id      BIGINT REFERENCES store_uniform_items(id) ON DELETE SET NULL,
  uniform_variant_id   BIGINT REFERENCES store_uniform_variants(id) ON DELETE SET NULL,
  -- Snapshotted historical attributes
  item_name_snapshot   VARCHAR(200) NOT NULL,
  category_snapshot    VARCHAR(30) NOT NULL,         -- TEXTBOOK/NOTEBOOK or SUMMER/WINTER/ALL_SEASON
  size_label_snapshot  VARCHAR(40),                  -- NULL for books; '32'/'FREE_SIZE' for uniforms
  is_optional_snapshot BOOLEAN NOT NULL DEFAULT FALSE,
  unit_price_snapshot  NUMERIC(12,2) NOT NULL CHECK (unit_price_snapshot >= 0),
  qty                  INT NOT NULL CHECK (qty > 0),
  line_total           NUMERIC(12,2) GENERATED ALWAYS AS (unit_price_snapshot * qty) STORED,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_store_sale_items_sale
  ON store_sale_items (sale_id);
CREATE INDEX IF NOT EXISTS ix_store_sale_items_report
  ON store_sale_items (school_id, domain, category_snapshot);
CREATE INDEX IF NOT EXISTS ix_store_sale_items_book_item
  ON store_sale_items (school_id, book_item_id) WHERE book_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_store_sale_items_uniform_variant
  ON store_sale_items (school_id, uniform_item_id, uniform_variant_id) WHERE uniform_item_id IS NOT NULL;

-- ---------- 6. PAYMENTS (SUPPORTS FULL, PARTIAL, SPLIT & IDEMPOTENCY) ----------
CREATE TABLE IF NOT EXISTS store_payments (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id            UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  session_id           UUID NOT NULL REFERENCES academic_years(id),
  sale_id              BIGINT NOT NULL REFERENCES store_sales(id) ON DELETE CASCADE,
  domain               VARCHAR(10) NOT NULL CHECK (domain IN ('BOOK','UNIFORM')),
  payment_receipt_code VARCHAR(50) NOT NULL,           -- e.g. 'BKP/2026-27/000001' or 'UNP/2026-27/000001'
  payment_date         DATE NOT NULL,
  payment_mode         VARCHAR(15) NOT NULL
                       CHECK (payment_mode IN ('CASH','UPI','CARD','BANK_TRANSFER','CHEQUE','OTHER')),
  amount               NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reference_no         VARCHAR(100),                   -- UTR / Txn ID / Cheque No
  bank_name            VARCHAR(120),
  status               VARCHAR(10) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CANCELLED')),
  remarks              TEXT,
  idempotency_key      VARCHAR(100),                   -- prevents duplicate payment submissions
  collected_by         UUID REFERENCES users(id) ON DELETE SET NULL,
  cancelled_at         TIMESTAMPTZ,
  cancelled_by         UUID REFERENCES users(id) ON DELETE SET NULL,
  cancel_reason        TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (school_id, payment_receipt_code)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_store_payments_idempotency
  ON store_payments (school_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_store_payments_sale
  ON store_payments (sale_id) WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS ix_store_payments_report
  ON store_payments (school_id, session_id, domain, payment_date, payment_mode) WHERE status = 'ACTIVE';

-- ---------- 7. STORE AUDIT LOGS (IMMUTABLE TRAIL) ----------
CREATE TABLE IF NOT EXISTS store_audit_logs (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id   UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  session_id  UUID REFERENCES academic_years(id) ON DELETE SET NULL,
  domain      VARCHAR(10) NOT NULL CHECK (domain IN ('BOOK','UNIFORM','COMMON')),
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  action      VARCHAR(60) NOT NULL,   -- MASTER_CREATE, MASTER_EDIT, SESSION_COPY, SALE_CREATE, SALE_CANCEL, PAYMENT_ADD, RECEIPT_REPRINT
  entity      VARCHAR(60) NOT NULL,   -- store_book_sets, store_uniform_items, store_sales, store_payments
  entity_id   BIGINT,
  details     JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_store_audit_tenant_time
  ON store_audit_logs (school_id, domain, created_at DESC);
