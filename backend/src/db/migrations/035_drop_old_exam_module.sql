-- =====================================================================
-- 035: Remove the old exam module (decided to rebuild exams from scratch)
--
-- Permanently drops the tables of migration 005 and their data:
-- exams, exam_datesheets, exam_marks, exam_marks_audit, report_cards.
-- The new exam setup, marks entry and report cards use new tables.
-- =====================================================================

DROP TABLE IF EXISTS exam_marks_audit CASCADE;
DROP TABLE IF EXISTS exam_marks CASCADE;
DROP TABLE IF EXISTS report_cards CASCADE;
DROP TABLE IF EXISTS exam_datesheets CASCADE;
DROP TABLE IF EXISTS exams CASCADE;
