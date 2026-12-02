-- =====================================================================
-- 028: Front Desk — Visitor book
--
-- One row per visit. A visitor can be a parent/guardian (linked to a
-- student by name and class) or any other visitor. The photo is optional:
-- it is a small JPEG stored as a data URL, so a visit can always be saved
-- even when no camera is available or camera permission is denied.
-- Visitor numbers run per school and per year: VIS-2026-0001.
-- =====================================================================

CREATE TABLE IF NOT EXISTS visitors (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id      UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  visitor_no     VARCHAR(20) NOT NULL,

  visitor_type   VARCHAR(20) NOT NULL CHECK (visitor_type IN ('PARENT', 'OTHER')),
  visitor_name   VARCHAR(120) NOT NULL,
  mobile         VARCHAR(15) NOT NULL,
  address        VARCHAR(300),
  persons_count  SMALLINT NOT NULL DEFAULT 1 CHECK (persons_count BETWEEN 1 AND 50),

  purpose        VARCHAR(60) NOT NULL,
  whom_to_meet   VARCHAR(120),
  student_name   VARCHAR(120),
  student_class  VARCHAR(50),

  id_proof_type  VARCHAR(30),
  id_proof_no    VARCHAR(40),
  vehicle_no     VARCHAR(20),
  photo          TEXT,
  remarks        TEXT,

  check_in_at    TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  check_out_at   TIMESTAMP WITH TIME ZONE,

  created_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (school_id, visitor_no)
);

CREATE INDEX IF NOT EXISTS idx_visitors_school_checkin ON visitors (school_id, check_in_at DESC);
CREATE INDEX IF NOT EXISTS idx_visitors_school_mobile  ON visitors (school_id, mobile);
