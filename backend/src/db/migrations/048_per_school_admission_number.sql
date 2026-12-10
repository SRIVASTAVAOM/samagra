-- Migration 048: Scope student admission_number uniqueness per school (multi-tenant isolation)
-- Keeps users.identifier globally UNIQUE untouched.

-- 1. Ensure student_profiles has school_id populated from users.school_id and NOT NULL
ALTER TABLE public.student_profiles
  ADD COLUMN IF NOT EXISTS school_id UUID REFERENCES public.schools(id) ON DELETE CASCADE;

UPDATE public.student_profiles sp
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
      AND table_name = 'student_profiles'
      AND column_name = 'school_id'
      AND is_nullable = 'YES'
  ) THEN
    ALTER TABLE public.student_profiles ALTER COLUMN school_id SET NOT NULL;
  END IF;
END $$;

-- 2. Drop any global UNIQUE constraint or standalone unique index solely on admission_number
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
      AND t.relname = 'student_profiles'
      AND c.contype = 'u'
      AND array_length(c.conkey, 1) = 1
      AND (
        SELECT a.attname
        FROM pg_attribute a
        WHERE a.attrelid = t.oid
          AND a.attnum = c.conkey[1]
      ) = 'admission_number'
  LOOP
    EXECUTE format('ALTER TABLE public.student_profiles DROP CONSTRAINT IF EXISTS %I', rec.conname);
  END LOOP;

  FOR rec IN
    SELECT idx.relname AS index_name
    FROM pg_index i
    JOIN pg_class t ON t.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_class idx ON idx.oid = i.indexrelid
    LEFT JOIN pg_constraint c ON c.conindid = i.indexrelid
    WHERE n.nspname = 'public'
      AND t.relname = 'student_profiles'
      AND i.indisunique = TRUE
      AND c.oid IS NULL
      AND i.indnatts = 1
      AND (
        SELECT a.attname
        FROM pg_attribute a
        WHERE a.attrelid = t.oid
          AND a.attnum = i.indkey[0]
      ) = 'admission_number'
  LOOP
    EXECUTE format('DROP INDEX IF EXISTS public.%I', rec.index_name);
  END LOOP;
END $$;

-- 3. Add composite UNIQUE constraint scoped to (school_id, admission_number)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'student_profiles'
      AND c.conname = 'uq_student_profiles_school_admission_number'
  ) THEN
    ALTER TABLE public.student_profiles
      ADD CONSTRAINT uq_student_profiles_school_admission_number
      UNIQUE (school_id, admission_number);
  END IF;
END $$;

-- 4. Supporting index for fast case-insensitive per-school admission number lookups
CREATE INDEX IF NOT EXISTS idx_student_profiles_school_adm_lower
  ON public.student_profiles (school_id, LOWER(TRIM(admission_number)));
