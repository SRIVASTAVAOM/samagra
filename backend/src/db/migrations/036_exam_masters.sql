-- =====================================================================
-- 036: Exam Masters (new exam module, part 1)
--
-- * exam_grade_scales     grading scales (scholastic marks bands, co-scholastic grades)
-- * exam_groups           a class group for one session, with its structure (JSON):
--                         terms (attendance rule), tests (max marks), report card
--                         columns (as is / best of / average / sum), subjects
--                         (scholastic or co-scholastic, order, tests not taken),
--                         report card types and the final (annual) result rule.
--                         Structure keys are stable so marks can refer to them.
-- * exam_group_classes    which classes follow a group (one group per class per session)
-- * exam_signatures       principal / coordinator / class teacher signature images
-- * exam_signature_map    coordinator of each class, class teacher signature of each section
-- * exam_remarks          remarks bank for class teachers
-- =====================================================================

CREATE TABLE IF NOT EXISTS exam_grade_scales (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id   UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name        VARCHAR(80) NOT NULL,
  kind        VARCHAR(15) NOT NULL CHECK (kind IN ('SCHOLASTIC','CO_SCHOLASTIC')),
  bands       JSONB NOT NULL,      -- [{grade, min, max, description}] (min/max in % for scholastic)
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (school_id, name)
);

CREATE TABLE IF NOT EXISTS exam_groups (
  id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id               UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  session_id              UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  name                    VARCHAR(80) NOT NULL,
  scholastic_scale_id     BIGINT REFERENCES exam_grade_scales(id) ON DELETE SET NULL,
  co_scholastic_scale_id  BIGINT REFERENCES exam_grade_scales(id) ON DELETE SET NULL,
  structure               JSONB NOT NULL,
  updated_by              UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id, name)
);

CREATE TABLE IF NOT EXISTS exam_group_classes (
  group_id    BIGINT NOT NULL REFERENCES exam_groups(id) ON DELETE CASCADE,
  session_id  UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  class_id    UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, class_id),
  UNIQUE (session_id, class_id)
);

CREATE TABLE IF NOT EXISTS exam_signatures (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id   UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  role        VARCHAR(15) NOT NULL CHECK (role IN ('PRINCIPAL','COORDINATOR','CLASS_TEACHER')),
  name        VARCHAR(120) NOT NULL,
  asset_id    BIGINT REFERENCES document_assets(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (school_id, role, name)
);

CREATE TABLE IF NOT EXISTS exam_signature_map (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id       UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  class_id        UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  section_id      UUID REFERENCES sections(id) ON DELETE CASCADE,  -- NULL = class level (coordinator)
  role            VARCHAR(15) NOT NULL CHECK (role IN ('COORDINATOR','CLASS_TEACHER')),
  signature_id    BIGINT NOT NULL REFERENCES exam_signatures(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_exam_signature_map
  ON exam_signature_map (class_id, COALESCE(section_id, '00000000-0000-0000-0000-000000000000'::uuid), role);

CREATE TABLE IF NOT EXISTS exam_remarks (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id   UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  text        VARCHAR(300) NOT NULL,
  sort_order  INT NOT NULL DEFAULT 0,
  UNIQUE (school_id, text)
);
