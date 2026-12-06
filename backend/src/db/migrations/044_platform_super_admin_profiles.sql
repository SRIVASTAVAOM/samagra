ALTER TABLE users
  ADD COLUMN IF NOT EXISTS display_name VARCHAR(150);

UPDATE users
SET is_active = FALSE,
    updated_at = CURRENT_TIMESTAMP
WHERE LOWER(identifier) = 'superadmin';

DELETE FROM user_roles
WHERE user_id IN (
  SELECT id FROM users WHERE LOWER(identifier) = 'superadmin'
);
