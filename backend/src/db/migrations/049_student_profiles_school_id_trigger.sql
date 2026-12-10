-- Migration 049: Auto-populate and validate student_profiles.school_id against users.school_id
-- Keeps NOT NULL and UNIQUE (school_id, admission_number) strictly enforced while
-- preserving compatibility with callers that omit school_id on INSERT into student_profiles.

CREATE OR REPLACE FUNCTION public.fn_sync_student_profile_school_id()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_user_school_id UUID;
BEGIN
  IF NEW.user_id IS NOT NULL THEN
    SELECT school_id INTO v_user_school_id
    FROM public.users
    WHERE id = NEW.user_id;

    IF v_user_school_id IS NOT NULL THEN
      IF NEW.school_id IS NULL THEN
        NEW.school_id := v_user_school_id;
      ELSIF NEW.school_id <> v_user_school_id THEN
        RAISE EXCEPTION 'student_profiles.school_id (%) must match users.school_id (%)', NEW.school_id, v_user_school_id;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_student_profile_school_id ON public.student_profiles;

CREATE TRIGGER trg_sync_student_profile_school_id
  BEFORE INSERT OR UPDATE OF user_id, school_id ON public.student_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_sync_student_profile_school_id();
