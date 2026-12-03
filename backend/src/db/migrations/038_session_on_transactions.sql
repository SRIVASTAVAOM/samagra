-- =====================================================================
-- 038: Session on every transaction table
--
-- Day-to-day records (attendance, leaves, homework, visitors, enquiries,
-- notices, complaints, ...) get a session_id. The database fills it by
-- itself from the record's date, so every screen and the mobile app keep
-- working without change and no row is left without a session:
--   * the session whose start..end covers the date
--   * else the school's current session
-- Old rows are filled the same way. Masters (students, staff, classes,
-- subjects, users, ...) stay without a session on purpose.
-- =====================================================================

-- Session of a school for a date
CREATE OR REPLACE FUNCTION session_for(p_school UUID, p_date DATE) RETURNS UUID
LANGUAGE sql STABLE AS $$
  SELECT id FROM (
    SELECT id, 1 AS pri, start_date FROM academic_years
     WHERE school_id = p_school AND p_date BETWEEN start_date AND end_date
    UNION ALL
    SELECT id, 2, start_date FROM academic_years WHERE school_id = p_school AND is_current
  ) x ORDER BY pri, start_date DESC LIMIT 1
$$;

-- Trigger: TG_ARGV[0] = date column, TG_ARGV[1] = 'date' or 'ts' (timestamp, read in India time)
CREATE OR REPLACE FUNCTION set_row_session() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  j JSONB := to_jsonb(NEW);
  col TEXT := TG_ARGV[0];
  v TEXT;
  d DATE;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.session_id IS NOT NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.session_id IS NOT NULL
     AND (to_jsonb(OLD) ->> col) IS NOT DISTINCT FROM (j ->> col)
     AND (to_jsonb(OLD) ->> 'school_id') IS NOT DISTINCT FROM (j ->> 'school_id') THEN
    RETURN NEW;
  END IF;
  v := j ->> col;
  IF v IS NULL THEN d := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  ELSIF TG_ARGV[1] = 'ts' THEN d := (v::timestamptz AT TIME ZONE 'Asia/Kolkata')::date;
  ELSE d := v::date;
  END IF;
  NEW.session_id := session_for((j ->> 'school_id')::uuid, d);
  RETURN NEW;
END $$;

-- Homework submissions take the session of their homework
CREATE OR REPLACE FUNCTION set_completion_session() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.session_id IS NULL OR (TG_OP = 'UPDATE' AND NEW.homework_id IS DISTINCT FROM OLD.homework_id) THEN
    NEW.session_id := (SELECT session_id FROM homework_assignments WHERE id = NEW.homework_id);
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE
  -- table, date column, kind ('date' or 'ts')
  r RECORD;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('student_attendance_records', 'attendance_date',  'date'),
    ('staff_attendance_records',   'attendance_date',  'date'),
    ('student_leaves',             'start_date',       'date'),
    ('staff_leaves',               'start_date',       'date'),
    ('half_days',                  'leave_at',         'ts'),
    ('homework_assignments',       'assigned_date',    'date'),
    ('academic_materials',         'created_at',       'ts'),
    ('teacher_substitutions',      'substitution_date','date'),
    ('visitors',                   'check_in_at',      'ts'),
    ('admission_enquiries',        'enquiry_date',     'date'),
    ('notices',                    'published_at',     'ts'),
    ('student_complaints',         'created_at',       'ts'),
    ('school_feedback',            'created_at',       'ts'),
    ('sms_outbox',                 'created_at',       'ts'),
    ('student_documents',          'uploaded_at',      'ts')
  ) AS t(tbl, col, kind)
  LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES academic_years(id) ON DELETE SET NULL', r.tbl);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (session_id)', 'ix_' || r.tbl || '_session', r.tbl);

    -- Fill old rows: session covering the date, else the current session
    EXECUTE format($q$
      UPDATE %1$I t SET session_id = ay.id FROM academic_years ay
       WHERE t.session_id IS NULL AND ay.school_id = t.school_id
         AND (%2$s) BETWEEN ay.start_date AND ay.end_date$q$,
      r.tbl,
      CASE WHEN r.kind = 'ts' THEN format('(COALESCE(t.%I, now()) AT TIME ZONE ''Asia/Kolkata'')::date', r.col)
           ELSE format('COALESCE(t.%I, (now() AT TIME ZONE ''Asia/Kolkata'')::date)', r.col) END);
    EXECUTE format($q$
      UPDATE %1$I t SET session_id = ay.id FROM academic_years ay
       WHERE t.session_id IS NULL AND ay.school_id = t.school_id AND ay.is_current$q$, r.tbl);

    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_session ON %I', r.tbl, r.tbl);
    EXECUTE format('CREATE TRIGGER trg_%s_session BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_row_session(%L, %L)',
      r.tbl, r.tbl, r.col, r.kind);
  END LOOP;
END $$;

-- Notices without a publish time use the time they were made
UPDATE notices n SET session_id = session_for(n.school_id, (n.created_at AT TIME ZONE 'Asia/Kolkata')::date)
 WHERE n.published_at IS NULL AND n.created_at IS NOT NULL;

-- Homework submissions
ALTER TABLE student_homework_completions ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES academic_years(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ix_student_homework_completions_session ON student_homework_completions (session_id);
UPDATE student_homework_completions c SET session_id = h.session_id
  FROM homework_assignments h WHERE h.id = c.homework_id AND c.session_id IS NULL;
DROP TRIGGER IF EXISTS trg_student_homework_completions_session ON student_homework_completions;
CREATE TRIGGER trg_student_homework_completions_session BEFORE INSERT OR UPDATE ON student_homework_completions
  FOR EACH ROW EXECUTE FUNCTION set_completion_session();
