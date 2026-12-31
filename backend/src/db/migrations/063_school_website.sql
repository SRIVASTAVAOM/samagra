-- =====================================================================
-- 062: School website URL
--
-- Adds optional website_url column on schools so Super Admin can store
-- each school's public website address and schools can read it via API.
-- =====================================================================

ALTER TABLE schools
  ADD COLUMN IF NOT EXISTS website_url TEXT;
