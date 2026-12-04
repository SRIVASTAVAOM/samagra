-- =====================================================================
-- 037: Admin users with menu access
--
-- * admin_user_profiles  details of a school admin user and the menus and
--                        sub-menus they may open. full_access = every menu,
--                        including menus added later. Admin users without a
--                        row here (created before this) keep full access.
-- * admin_user_logs      who created / changed which admin user, and when
-- =====================================================================

CREATE TABLE IF NOT EXISTS admin_user_profiles (
  user_id       UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  school_id     UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  full_name     VARCHAR(150) NOT NULL,
  designation   VARCHAR(100),
  full_access   BOOLEAN NOT NULL DEFAULT FALSE,
  menu_access   JSONB NOT NULL DEFAULT '[]'::jsonb,   -- list of allowed sub-menu keys (page paths)
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_admin_user_profiles_school ON admin_user_profiles (school_id);

CREATE TABLE IF NOT EXISTS admin_user_logs (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id    UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  user_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  action       VARCHAR(20) NOT NULL,
  message      TEXT NOT NULL,
  changed_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_admin_user_logs_school ON admin_user_logs (school_id, changed_at DESC);
