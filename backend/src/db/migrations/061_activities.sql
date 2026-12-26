-- =====================================================================
-- 061: Activity (Academics > Activity)
--
-- school_activities  Calendar entries: assembly, holiday, sports day ...
-- activity_classes   Classes of an activity that is not for the whole school.
-- activity_photos    Photos of an activity. on_website = shown on the school's public website.
--
-- Only new tables. No existing table is changed.
-- The module is OFF for every school until Super Admin turns it on (config/modules.registry.ts).
-- =====================================================================

CREATE TABLE IF NOT EXISTS school_activities (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id       UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name            VARCHAR(100) NOT NULL,
  type            VARCHAR(20) NOT NULL CHECK (type IN ('ASSEMBLY', 'CELEBRATION', 'COMPETITION', 'HOLIDAY', 'SPORTS', 'OTHER')),
  start_date      DATE NOT NULL,
  end_date        DATE NOT NULL,
  details         VARCHAR(500),
  whole_school    BOOLEAN NOT NULL DEFAULT TRUE,
  student_view    BOOLEAN NOT NULL DEFAULT TRUE,
  teacher_view    BOOLEAN NOT NULL DEFAULT TRUE,
  teacher_upload  BOOLEAN NOT NULL DEFAULT FALSE,
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS ix_school_activities_date ON school_activities (school_id, start_date);

CREATE TABLE IF NOT EXISTS activity_classes (
  activity_id  BIGINT NOT NULL REFERENCES school_activities(id) ON DELETE CASCADE,
  class_id     UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  PRIMARY KEY (activity_id, class_id)
);
CREATE INDEX IF NOT EXISTS ix_activity_classes_class ON activity_classes (class_id);

CREATE TABLE IF NOT EXISTS activity_photos (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  activity_id       BIGINT NOT NULL REFERENCES school_activities(id) ON DELETE CASCADE,
  url               TEXT NOT NULL,
  public_id         TEXT NOT NULL,
  caption           VARCHAR(150),
  on_website        BOOLEAN NOT NULL DEFAULT FALSE,
  uploaded_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  uploaded_by_name  VARCHAR(150),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_activity_photos ON activity_photos (activity_id, id);
