-- Migration 051: Log Diary module (daily class/period teaching logs, classwork, homework & remarks)
-- Note: Session master table in this schema is public.academic_years (see 001_initial_schema.sql & 033_session_master.sql).

CREATE TABLE IF NOT EXISTS public.log_diary_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  session_id UUID REFERENCES public.academic_years(id) ON DELETE SET NULL,
  log_date DATE NOT NULL DEFAULT CURRENT_DATE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  section_id UUID REFERENCES public.sections(id) ON DELETE SET NULL,
  subject_id UUID REFERENCES public.subjects(id) ON DELETE SET NULL,
  teacher_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  period_number INTEGER,
  topic_taught VARCHAR(255) NOT NULL,
  classwork TEXT,
  homework TEXT,
  remarks TEXT,
  attachment_url TEXT,
  visibility VARCHAR(20) NOT NULL DEFAULT 'ALL' CHECK (visibility IN ('ALL', 'STAFF_ONLY')),
  created_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  edit_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_log_diary_school_date
  ON public.log_diary_entries (school_id, log_date DESC);

CREATE INDEX IF NOT EXISTS idx_log_diary_school_class_date
  ON public.log_diary_entries (school_id, class_id, section_id, log_date DESC);

CREATE INDEX IF NOT EXISTS idx_log_diary_school_session
  ON public.log_diary_entries (school_id, session_id);

CREATE INDEX IF NOT EXISTS idx_log_diary_teacher
  ON public.log_diary_entries (school_id, teacher_id, log_date DESC);
