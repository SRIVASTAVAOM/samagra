-- =====================================================================
-- 027: Front Desk — Admission enquiries
--
-- One row per enquiry taken at the front desk (walk-in, phone, website...).
-- Enquiry numbers run per school and per year: ENQ-2026-0001.
-- The row id is an identity (auto-increment) key, like other new tables.
-- =====================================================================

CREATE TABLE IF NOT EXISTS admission_enquiries (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id         UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  enquiry_no        VARCHAR(20) NOT NULL,
  enquiry_date      DATE NOT NULL DEFAULT CURRENT_DATE,

  -- Student
  student_name      VARCHAR(120) NOT NULL,
  gender            VARCHAR(10),
  date_of_birth     DATE,
  class_sought      VARCHAR(50) NOT NULL,
  previous_school   VARCHAR(150),
  previous_class    VARCHAR(50),

  -- Parent / contact
  father_name       VARCHAR(120) NOT NULL,
  mother_name       VARCHAR(120),
  mobile            VARCHAR(15) NOT NULL,
  alternate_mobile  VARCHAR(15),
  email             VARCHAR(150),
  address           TEXT,
  city              VARCHAR(80),

  -- Front desk tracking
  source            VARCHAR(30),
  reference_name    VARCHAR(120),
  transport_needed  BOOLEAN NOT NULL DEFAULT FALSE,
  follow_up_date    DATE,
  status            VARCHAR(20) NOT NULL DEFAULT 'NEW'
                    CHECK (status IN ('NEW', 'FOLLOW_UP', 'VISITED', 'ADMITTED', 'CLOSED')),
  remarks           TEXT,

  created_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (school_id, enquiry_no)
);

CREATE INDEX IF NOT EXISTS idx_admission_enquiries_school_date
  ON admission_enquiries (school_id, enquiry_date DESC);
CREATE INDEX IF NOT EXISTS idx_admission_enquiries_school_status
  ON admission_enquiries (school_id, status);
CREATE INDEX IF NOT EXISTS idx_admission_enquiries_school_mobile
  ON admission_enquiries (school_id, mobile);
