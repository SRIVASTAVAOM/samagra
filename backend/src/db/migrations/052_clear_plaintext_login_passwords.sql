-- Migration 052: Safely neutralize plaintext login_password storage without destructive column drop.
-- Prerequisites / Rollout guide:
--   1. Deploy application code that no longer writes or reads `login_password` (uses `users.password_hash` via bcrypt cost 12 only).
--   2. If any existing user rows still lack a valid bcrypt hash in `users.password_hash`, run:
--        npx ts-node src/scripts/backfillPasswordHashes.ts
--      BEFORE or AFTER applying this migration so no valid user is locked out.
--   3. After verifying in production that:
--        SELECT COUNT(*) FROM staff_profiles WHERE login_password IS NOT NULL;
--        SELECT COUNT(*) FROM student_profiles WHERE login_password IS NOT NULL;
--        SELECT COUNT(*) FROM users WHERE password_hash IS NULL OR password_hash !~ '^\$2[aby]\$[0-9]{2}\$.{53}$';
--      all return 0 (or zero active accounts), a future migration can safely execute:
--        ALTER TABLE staff_profiles DROP COLUMN IF EXISTS login_password;
--        ALTER TABLE student_profiles DROP COLUMN IF EXISTS login_password;

DO $$
DECLARE
  remaining_staff INTEGER := 0;
  remaining_students INTEGER := 0;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'staff_profiles' AND column_name = 'login_password'
  ) THEN
    ALTER TABLE staff_profiles ALTER COLUMN login_password DROP DEFAULT;

    UPDATE staff_profiles sp
    SET login_password = NULL
    FROM users u
    WHERE sp.user_id = u.id
      AND sp.login_password IS NOT NULL
      AND u.password_hash ~ '^\$2[aby]\$[0-9]{2}\$.{53}$';

    SELECT COUNT(*) INTO remaining_staff
    FROM staff_profiles
    WHERE login_password IS NOT NULL;

    IF remaining_staff > 0 THEN
      RAISE NOTICE '052_clear_plaintext_login_passwords: % staff_profiles rows still retain login_password because users.password_hash is missing/non-bcrypt; run backfillPasswordHashes.ts.', remaining_staff;
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'student_profiles' AND column_name = 'login_password'
  ) THEN
    ALTER TABLE student_profiles ALTER COLUMN login_password DROP DEFAULT;

    UPDATE student_profiles stp
    SET login_password = NULL
    FROM users u
    WHERE stp.user_id = u.id
      AND stp.login_password IS NOT NULL
      AND u.password_hash ~ '^\$2[aby]\$[0-9]{2}\$.{53}$';

    SELECT COUNT(*) INTO remaining_students
    FROM student_profiles
    WHERE login_password IS NOT NULL;

    IF remaining_students > 0 THEN
      RAISE NOTICE '052_clear_plaintext_login_passwords: % student_profiles rows still retain login_password because users.password_hash is missing/non-bcrypt; run backfillPasswordHashes.ts.', remaining_students;
    END IF;
  END IF;
END $$;
