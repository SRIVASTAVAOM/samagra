-- =====================================================================
-- 033: Session Master
--
-- * academic_years.is_active: inactive sessions are hidden from session
--   choices on the fee and promotion screens; their data is kept.
--   The current session is always active.
-- * session_logs: every change made on the Session Master screen
--   (add, active/inactive, switch of the current session) with who and when.
-- =====================================================================

ALTER TABLE academic_years ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS session_logs (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id   UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  session_id  UUID REFERENCES academic_years(id) ON DELETE SET NULL,
  action      VARCHAR(20) NOT NULL CHECK (action IN ('ADD','ACTIVATE','DEACTIVATE','SWITCH')),
  message     TEXT NOT NULL,
  changed_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_session_logs_school ON session_logs (school_id, changed_at DESC);
