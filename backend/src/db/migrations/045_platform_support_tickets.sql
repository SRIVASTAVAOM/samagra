CREATE TABLE IF NOT EXISTS platform_support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_no TEXT NOT NULL UNIQUE,
  school_id UUID NOT NULL REFERENCES schools(id),
  raised_by_user_id UUID NOT NULL REFERENCES users(id),
  raised_by_name TEXT NOT NULL,
  raised_by_role TEXT NOT NULL,
  raised_by_phone TEXT,
  raised_by_email TEXT,
  module_name TEXT NOT NULL,
  page_route TEXT,
  source_platform TEXT NOT NULL DEFAULT 'WEB_ADMIN',
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'MEDIUM'
    CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  status TEXT NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')),
  screenshot_data TEXT,
  technical_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  super_admin_reply TEXT,
  resolved_by_user_id UUID REFERENCES users(id),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_platform_support_tickets_school_status_created_at
  ON platform_support_tickets (school_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_platform_support_tickets_status_priority_created_at
  ON platform_support_tickets (status, priority, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_platform_support_tickets_module_name
  ON platform_support_tickets (module_name);
