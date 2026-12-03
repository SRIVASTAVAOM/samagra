-- =====================================================================
-- 030: Front Desk — HRM job applicants
--
-- One row per job applicant who comes to the school. Only name, mobile and
-- post are required. Documents (resume, salary slip, ...) are optional and
-- stored in their own table, so an applicant can be saved with none.
-- Files are kept in the database (BYTEA, max 5 MB each, checked by the API)
-- because this deployment has no external file storage configured.
-- Applicant numbers run per school and year: APP-2026-0001.
-- =====================================================================

CREATE TABLE IF NOT EXISTS job_applicants (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id          UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  applicant_no       VARCHAR(20) NOT NULL,
  applied_on         DATE NOT NULL DEFAULT CURRENT_DATE,

  full_name          VARCHAR(120) NOT NULL,
  gender             VARCHAR(10),
  date_of_birth      DATE,
  mobile             VARCHAR(15) NOT NULL,
  alternate_mobile   VARCHAR(15),
  email              VARCHAR(150),
  address            VARCHAR(300),
  city               VARCHAR(80),

  post_applied       VARCHAR(80) NOT NULL,
  subject            VARCHAR(80),
  qualification      VARCHAR(150),
  experience_years   NUMERIC(4,1),
  last_organisation  VARCHAR(150),
  current_salary     NUMERIC(10,2),
  expected_salary    NUMERIC(10,2),
  notice_period      VARCHAR(40),
  source             VARCHAR(40),

  status             VARCHAR(20) NOT NULL DEFAULT 'APPLIED'
                     CHECK (status IN ('APPLIED', 'SHORTLISTED', 'INTERVIEW', 'SELECTED', 'REJECTED', 'ON_HOLD', 'JOINED')),
  interview_date     DATE,
  remarks            TEXT,

  created_by         UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at         TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (school_id, applicant_no)
);

CREATE INDEX IF NOT EXISTS idx_job_applicants_school_date ON job_applicants (school_id, applied_on DESC);
CREATE INDEX IF NOT EXISTS idx_job_applicants_school_status ON job_applicants (school_id, status);

CREATE TABLE IF NOT EXISTS job_applicant_documents (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  applicant_id  BIGINT NOT NULL REFERENCES job_applicants(id) ON DELETE CASCADE,
  doc_type      VARCHAR(40) NOT NULL,
  file_name     VARCHAR(200) NOT NULL,
  mime_type     VARCHAR(100) NOT NULL,
  size_bytes    INTEGER NOT NULL,
  content       BYTEA NOT NULL,
  uploaded_at   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_job_applicant_documents_applicant ON job_applicant_documents (applicant_id);
