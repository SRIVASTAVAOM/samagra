ALTER TABLE platform_support_tickets
  ADD COLUMN IF NOT EXISTS feedback_rating SMALLINT
    CHECK (feedback_rating BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS feedback_comment TEXT,
  ADD COLUMN IF NOT EXISTS feedback_submitted_at TIMESTAMPTZ;
