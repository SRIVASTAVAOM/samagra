-- Migration 050: Scope staff employee_code uniqueness per school (multi-tenant isolation)
-- Keeps users.identifier globally UNIQUE untouched and preserves compatibility via BEFORE trigger.

-- 1. Ensure public.staff_profiles has school_id populated from public.users.school_id and NOT NULL
ALTER TABLE public.staff_profiles
  ADD COLUMN IF NOT EXISTS school_id UUID REFERENCES public.schools(id) ON DELETE CASCADE;

UPDATE public.staff_profiles sp
SET school_id = u.school_id
FROM public.users u
WHERE sp.user_id = u.id
  AND sp.school_id IS NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'staff_profiles'
      AND column_name = 'school_id'
      AND is_nullable = 'YES'
  ) THEN
    ALTER TABLE public.staff_profiles ALTER COLUMN school_id SET NOT NULL;
  END IF;
END $$;

-- 2. Auto-populate and validate staff_profiles.school_id against users.school_id
CREATE OR REPLACE FUNCTION public.fn_sync_staff_profile_school_id()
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
        RAISE EXCEPTION 'staff_profiles.school_id (%) must match users.school_id (%)', NEW.school_id, v_user_school_id;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_staff_profile_school_id ON public.staff_profiles;

CREATE TRIGGER trg_sync_staff_profile_school_id
  BEFORE INSERT OR UPDATE OF user_id, school_id ON public.staff_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_sync_staff_profile_school_id();

-- 3. Drop any single-column global UNIQUE constraint or standalone unique index on staff_profiles(employee_code)
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'staff_profiles'
      AND c.contype = 'u'
      AND array_length(c.conkey, 1) = 1
      AND (
        SELECT a.attname
        FROM pg_attribute a
        WHERE a.attrelid = t.oid
          AND a.attnum = c.conkey[1]
      ) = 'employee_code'
  LOOP
    EXECUTE format('ALTER TABLE public.staff_profiles DROP CONSTRAINT IF EXISTS %I', rec.conname);
  END LOOP;

  FOR rec IN
    SELECT idx.relname AS index_name
    FROM pg_index i
    JOIN pg_class t ON t.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_class idx ON idx.oid = i.indexrelid
    LEFT JOIN pg_constraint c ON c.conindid = i.indexrelid
    WHERE n.nspname = 'public'
      AND t.relname = 'staff_profiles'
      AND i.indisunique = TRUE
      AND c.oid IS NULL
      AND i.indnatts = 1
      AND (
        SELECT a.attname
        FROM pg_attribute a
        WHERE a.attrelid = t.oid
          AND a.attnum = i.indkey[0]
      ) = 'employee_code'
  LOOP
    EXECUTE format('DROP INDEX IF EXISTS public.%I', rec.index_name);
  END LOOP;
END $$;

-- 4. Add composite UNIQUE (school_id, employee_code) and supporting case-insensitive index
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'staff_profiles'
      AND c.conname = 'uq_staff_profiles_school_employee_code'
  ) THEN
    ALTER TABLE public.staff_profiles
      ADD CONSTRAINT uq_staff_profiles_school_employee_code
      UNIQUE (school_id, employee_code);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_staff_profiles_school_emp_lower
  ON public.staff_profiles (school_id, LOWER(TRIM(employee_code)));
