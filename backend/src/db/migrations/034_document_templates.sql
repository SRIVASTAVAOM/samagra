-- =====================================================================
-- 034: Document Template Engine (first document type: Transfer Certificate)
--
-- * document_templates           one design per school and document type (TC now;
--                                Bonafide, Character certificate ... later)
-- * document_template_versions   every save is a new, unchangeable version
-- * document_assets              letterhead, logo, signature, stamp (image/PDF)
-- * issued_documents             each issued TC: number, date, the data printed
--                                and the template version used, frozen at issue
-- * document_counters            sequential numbers per school, type and session
-- * document_number_settings     number prefix and format per school and type
-- =====================================================================

CREATE TABLE IF NOT EXISTS document_assets (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id   UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  kind        VARCHAR(20) NOT NULL CHECK (kind IN ('LETTERHEAD','LOGO','SIGNATURE','STAMP','IMAGE')),
  file_name   VARCHAR(255) NOT NULL,
  mime_type   VARCHAR(100) NOT NULL,
  size_bytes  INT NOT NULL,
  data        BYTEA NOT NULL,
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_document_assets_school ON document_assets (school_id);

CREATE TABLE IF NOT EXISTS document_templates (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id           UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  doc_type            VARCHAR(30) NOT NULL,
  name                VARCHAR(120) NOT NULL,
  current_version_id  BIGINT,
  created_by          UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (school_id, doc_type)
);

CREATE TABLE IF NOT EXISTS document_template_versions (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  template_id  BIGINT NOT NULL REFERENCES document_templates(id) ON DELETE CASCADE,
  version_no   INT NOT NULL,
  layout       JSONB NOT NULL,
  note         VARCHAR(200),
  created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (template_id, version_no)
);

ALTER TABLE document_templates DROP CONSTRAINT IF EXISTS fk_document_templates_current;
ALTER TABLE document_templates ADD CONSTRAINT fk_document_templates_current
  FOREIGN KEY (current_version_id) REFERENCES document_template_versions(id) ON DELETE SET NULL;

-- Number format per school and type: PREFIX/2026-27/0001 (session part optional)
CREATE TABLE IF NOT EXISTS document_number_settings (
  school_id        UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  doc_type         VARCHAR(30) NOT NULL,
  prefix           VARCHAR(15) NOT NULL,
  include_session  BOOLEAN NOT NULL DEFAULT TRUE,
  digits           INT NOT NULL DEFAULT 4 CHECK (digits BETWEEN 1 AND 8),
  updated_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, doc_type)
);

CREATE TABLE IF NOT EXISTS document_counters (
  school_id   UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  doc_type    VARCHAR(30) NOT NULL,
  session_id  UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  last_no     INT NOT NULL DEFAULT 0,
  PRIMARY KEY (school_id, doc_type, session_id)
);

CREATE TABLE IF NOT EXISTS issued_documents (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id            UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  doc_type             VARCHAR(30) NOT NULL,
  student_id           UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  session_id           UUID REFERENCES academic_years(id) ON DELETE SET NULL,
  enrollment_id        BIGINT REFERENCES fee_enrollments(id) ON DELETE SET NULL,
  doc_no               VARCHAR(60) NOT NULL,
  issue_date           DATE NOT NULL,
  template_version_id  BIGINT NOT NULL REFERENCES document_template_versions(id),
  data                 JSONB NOT NULL,      -- every value printed, frozen at issue
  status               VARCHAR(12) NOT NULL DEFAULT 'ISSUED' CHECK (status IN ('ISSUED','CANCELLED')),
  exit_period_id       BIGINT REFERENCES fee_periods(id) ON DELETE SET NULL,
  print_count          INT NOT NULL DEFAULT 0,
  login_disabled       BOOLEAN NOT NULL DEFAULT FALSE,  -- student login was switched off by this TC
  issued_by            UUID REFERENCES users(id) ON DELETE SET NULL,
  issued_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  cancelled_by         UUID REFERENCES users(id) ON DELETE SET NULL,
  cancelled_at         TIMESTAMPTZ,
  cancel_reason        TEXT,
  UNIQUE (school_id, doc_type, doc_no)
);
CREATE INDEX IF NOT EXISTS ix_issued_documents_student ON issued_documents (student_id);
-- One active TC per student
CREATE UNIQUE INDEX IF NOT EXISTS ux_issued_tc_active ON issued_documents (student_id, doc_type) WHERE status = 'ISSUED';
