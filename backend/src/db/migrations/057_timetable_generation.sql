-- =====================================================================
-- 057: Academics > Timetable Generation
--
-- timetable_gen_plans    One row per timetable being made (draft): rules, workload and placed periods as JSON.
--                        `version` goes up on every save, so two people cannot overwrite each other.
-- timetable_gen_backups  What was in the Class Timetable (timetable_slots, teacher_substitutions) of the
--                        published classes just before a publish or a restore; used by "Restore".
-- timetable_gen_logs     Who did what, when.
--
-- Only new tables. Nothing is copied or changed in existing tables by this file; the Class Timetable
-- changes only when an admin presses Publish or Restore.
-- The module is OFF for every school until Super Admin turns it on (config/modules.registry.ts).
-- =====================================================================

CREATE TABLE IF NOT EXISTS timetable_gen_plans (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id         UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  academic_year_id  UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  name              VARCHAR(100) NOT NULL,
  setup             JSONB NOT NULL,
  lessons           JSONB NOT NULL DEFAULT '[]',
  placements        JSONB NOT NULL DEFAULT '[]',
  total_periods     INT NOT NULL DEFAULT 0,
  placed_periods    INT NOT NULL DEFAULT 0,
  hard_issues       INT NOT NULL DEFAULT 0,       -- mistakes found by the checker at the last save
  version           INT NOT NULL DEFAULT 1,
  published_at      TIMESTAMPTZ,
  published_version INT,
  created_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_timetable_gen_plans ON timetable_gen_plans (school_id, academic_year_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS timetable_gen_backups (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id         UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  academic_year_id  UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  plan_id           BIGINT REFERENCES timetable_gen_plans(id) ON DELETE SET NULL,
  reason            VARCHAR(10) NOT NULL CHECK (reason IN ('PUBLISH', 'RESTORE')),
  title             VARCHAR(160) NOT NULL,
  section_ids       UUID[] NOT NULL,
  slots             JSONB NOT NULL,
  substitutions     JSONB NOT NULL,
  slot_count        INT NOT NULL,
  substitution_count INT NOT NULL,
  created_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  restored_at       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ix_timetable_gen_backups ON timetable_gen_backups (school_id, created_at DESC);

CREATE TABLE IF NOT EXISTS timetable_gen_logs (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id        UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  plan_id          BIGINT,
  user_id          UUID REFERENCES users(id) ON DELETE SET NULL,
  user_identifier  VARCHAR(100),
  action           VARCHAR(30) NOT NULL,
  message          VARCHAR(500) NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_timetable_gen_logs ON timetable_gen_logs (school_id, created_at DESC);
