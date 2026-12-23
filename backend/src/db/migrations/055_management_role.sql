-- =====================================================================
-- 055: Management login
--
-- A MANAGEMENT user (chairman, director, manager, ...) of one school. The ID is
-- created only by the Super Admin. Management sees the school's overview and
-- reports through its own API (/api/v1/management) and may only make a
-- student, staff member or admin ID inactive or active again.
--
-- Migration 010 had merged an older MANAGEMENT role into ADMIN; this role is
-- new and separate: none of the ADMIN APIs accept it.
--
-- management_profiles        name and designation of each management user
-- management_activity_logs   every inactive / active change: who, whom, when, reason
-- =====================================================================

INSERT INTO roles (name) VALUES ('MANAGEMENT') ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS management_profiles (
  user_id      UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  school_id    UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  full_name    VARCHAR(150) NOT NULL,
  designation  VARCHAR(100),                       -- Chairman, Director, Manager, ...
  created_by   UUID REFERENCES users(id) ON DELETE SET NULL,   -- Super Admin
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_management_profiles_school ON management_profiles (school_id);

CREATE TABLE IF NOT EXISTS management_activity_logs (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id        UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  user_id          UUID REFERENCES users(id) ON DELETE SET NULL,    -- who made the change
  user_identifier  VARCHAR(120),                                    -- login id at the time
  user_name        VARCHAR(150),
  user_role        VARCHAR(20) NOT NULL,                            -- MANAGEMENT or SUPER_ADMIN
  action           VARCHAR(30) NOT NULL CHECK (action IN ('INACTIVE', 'ACTIVE', 'CREATE', 'UPDATE', 'PASSWORD_RESET')),
  target_type      VARCHAR(12) NOT NULL CHECK (target_type IN ('STUDENT', 'STAFF', 'ADMIN', 'MANAGEMENT')),
  target_user_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  target_name      VARCHAR(150),                                    -- copied at the time
  target_ref       VARCHAR(120),                                    -- admission no., employee code or login id
  reason           VARCHAR(500),                                    -- optional
  details          JSONB,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_management_log_school_time ON management_activity_logs (school_id, created_at DESC);
