-- =====================================================================
-- 056: More staff details (Staff form and staff bulk upload)
--
-- Adds only new, empty columns to staff_profiles. No existing data is changed.
-- Bank account no. and IFSC are already on staff_profiles (054_payroll.sql).
-- =====================================================================

ALTER TABLE staff_profiles
  ADD COLUMN IF NOT EXISTS father_husband_name VARCHAR(150),
  ADD COLUMN IF NOT EXISTS marital_status      VARCHAR(20),   -- SINGLE, MARRIED, DIVORCED, WIDOWED
  ADD COLUMN IF NOT EXISTS category            VARCHAR(20),   -- GEN, OBC, SC, ST, EWS, OTHER
  ADD COLUMN IF NOT EXISTS address             VARCHAR(500),
  ADD COLUMN IF NOT EXISTS staff_type          VARCHAR(20),   -- TEACHING, NON_TEACHING
  ADD COLUMN IF NOT EXISTS experience_years    NUMERIC(4,1),
  ADD COLUMN IF NOT EXISTS aadhaar_no          VARCHAR(12),
  ADD COLUMN IF NOT EXISTS pan_no              VARCHAR(10),
  ADD COLUMN IF NOT EXISTS uan_no              VARCHAR(12),   -- PF (EPFO) universal account number
  ADD COLUMN IF NOT EXISTS esi_no              VARCHAR(17);
