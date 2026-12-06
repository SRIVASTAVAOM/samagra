-- =====================================================================
-- 042: Class & Section master
--
-- Classes and their sections are now defined in Masters > Class & Section.
-- Admissions, Excel import and bulk upload accept only these names and no
-- longer create classes or sections by themselves. Nothing is deleted:
-- a class or section is made inactive instead. Inactive ones take no new
-- admissions, imports or promotions; their existing students stay.
-- =====================================================================

ALTER TABLE classes  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE sections ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

-- Who changed what, shown on the master page
CREATE TABLE IF NOT EXISTS class_master_logs (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id   UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  action      VARCHAR(20) NOT NULL,
  message     TEXT NOT NULL,
  changed_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_class_master_logs_school ON class_master_logs (school_id, changed_at DESC);
