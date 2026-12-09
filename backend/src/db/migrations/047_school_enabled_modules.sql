-- Migration 047: School-level enabled_modules toggle column
-- NULL means all modules are enabled (full backward compatibility for existing schools).
ALTER TABLE schools
  ADD COLUMN IF NOT EXISTS enabled_modules JSONB DEFAULT NULL;
