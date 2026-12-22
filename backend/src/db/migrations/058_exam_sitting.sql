-- =====================================================================
-- 058: Academics > Exam Sitting Arrangement
--
-- exam_sitting_rooms   Rooms: rows x lines of desks, 1 to 3 seats on a desk, desks not in use.
-- exam_sitting_exams   One exam of a session: shifts, chosen rooms, same seat for the whole exam or a new one daily.
-- exam_sitting_papers  Date sheet: which class (or section) has which paper on a date and shift.
-- exam_sitting_plans   One seating: per shift (same seat) or per date and shift (daily).
-- exam_sitting_seats   Student -> room, row, line, seat.
-- exam_sitting_fixed   Students who always keep one seat (e.g. special needs).
-- exam_sitting_duties  Teacher on duty per date, shift and room.
-- exam_sitting_logs    Who did what, when. Roll number changes keep the old and new number.
--
-- Only new tables. The one existing column the module writes is student_profiles.roll_number, and only when
-- an admin presses Save on the Roll Numbers tab.
-- The module is OFF for every school until Super Admin turns it on (config/modules.registry.ts).
-- =====================================================================

CREATE TABLE IF NOT EXISTS exam_sitting_rooms (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id   UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name        VARCHAR(50) NOT NULL,
  row_count   SMALLINT NOT NULL CHECK (row_count BETWEEN 1 AND 30),
  line_count  SMALLINT NOT NULL CHECK (line_count BETWEEN 1 AND 15),
  desk_seats  SMALLINT NOT NULL CHECK (desk_seats BETWEEN 1 AND 3),
  blocked     JSONB NOT NULL DEFAULT '[]',         -- desks not in use: ["row-line"]
  sort_order  INT NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_exam_sitting_rooms ON exam_sitting_rooms (school_id, lower(name)) WHERE is_active;

CREATE TABLE IF NOT EXISTS exam_sitting_exams (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id         UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  academic_year_id  UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  name              VARCHAR(100) NOT NULL,
  seat_mode         VARCHAR(5) NOT NULL DEFAULT 'FIXED' CHECK (seat_mode IN ('FIXED', 'DAILY')),
  fill_mode         VARCHAR(6) NOT NULL DEFAULT 'FEWEST' CHECK (fill_mode IN ('FEWEST', 'SPREAD')),
  shifts            JSONB NOT NULL,                -- [{name, start, end}], shift 1 first
  room_ids          BIGINT[] NOT NULL DEFAULT '{}',
  duty_per_room     SMALLINT NOT NULL DEFAULT 1 CHECK (duty_per_room BETWEEN 1 AND 3),
  duty_staff        UUID[] NOT NULL DEFAULT '{}',  -- staff who can be given duty
  created_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_exam_sitting_exams ON exam_sitting_exams (school_id, academic_year_id);

CREATE TABLE IF NOT EXISTS exam_sitting_papers (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  exam_id     BIGINT NOT NULL REFERENCES exam_sitting_exams(id) ON DELETE CASCADE,
  exam_date   DATE NOT NULL,
  shift       SMALLINT NOT NULL CHECK (shift BETWEEN 1 AND 3),
  class_id    UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  section_id  UUID REFERENCES sections(id) ON DELETE CASCADE,   -- NULL: the whole class
  subject     VARCHAR(100) NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_exam_sitting_papers ON exam_sitting_papers (exam_id, exam_date, shift, class_id, COALESCE(section_id, '00000000-0000-0000-0000-000000000000'::uuid));

CREATE TABLE IF NOT EXISTS exam_sitting_plans (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  exam_id     BIGINT NOT NULL REFERENCES exam_sitting_exams(id) ON DELETE CASCADE,
  exam_date   DATE,                                -- NULL: the same seats on every date
  shift       SMALLINT NOT NULL,
  made_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_exam_sitting_plans ON exam_sitting_plans (exam_id, shift, COALESCE(exam_date, DATE '1900-01-01'));

CREATE TABLE IF NOT EXISTS exam_sitting_seats (
  plan_id     BIGINT NOT NULL REFERENCES exam_sitting_plans(id) ON DELETE CASCADE,
  student_id  UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  room_id     BIGINT NOT NULL REFERENCES exam_sitting_rooms(id) ON DELETE CASCADE,
  row_no      SMALLINT NOT NULL,
  line_no     SMALLINT NOT NULL,
  seat_no     SMALLINT NOT NULL,
  PRIMARY KEY (plan_id, student_id),
  UNIQUE (plan_id, room_id, row_no, line_no, seat_no)
);

CREATE TABLE IF NOT EXISTS exam_sitting_fixed (
  exam_id     BIGINT NOT NULL REFERENCES exam_sitting_exams(id) ON DELETE CASCADE,
  student_id  UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  room_id     BIGINT NOT NULL REFERENCES exam_sitting_rooms(id) ON DELETE CASCADE,
  row_no      SMALLINT NOT NULL,
  line_no     SMALLINT NOT NULL,
  seat_no     SMALLINT NOT NULL,
  PRIMARY KEY (exam_id, student_id)
);

CREATE TABLE IF NOT EXISTS exam_sitting_duties (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  exam_id     BIGINT NOT NULL REFERENCES exam_sitting_exams(id) ON DELETE CASCADE,
  exam_date   DATE NOT NULL,
  shift       SMALLINT NOT NULL,
  room_id     BIGINT NOT NULL REFERENCES exam_sitting_rooms(id) ON DELETE CASCADE,
  place       SMALLINT NOT NULL,                   -- 1st, 2nd or 3rd teacher of the room
  staff_id    UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
  UNIQUE (exam_id, exam_date, shift, room_id, place),
  UNIQUE (exam_id, exam_date, shift, staff_id)
);

CREATE TABLE IF NOT EXISTS exam_sitting_logs (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id        UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  exam_id          BIGINT,
  user_id          UUID REFERENCES users(id) ON DELETE SET NULL,
  user_identifier  VARCHAR(100),
  action           VARCHAR(30) NOT NULL,
  message          VARCHAR(500) NOT NULL,
  details          JSONB,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_exam_sitting_logs ON exam_sitting_logs (school_id, created_at DESC);
