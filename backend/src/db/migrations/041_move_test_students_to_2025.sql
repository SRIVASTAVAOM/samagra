-- =====================================================================
-- 041: One-time fix for the 20 test students of the Excel file
--      "Test Students 2025-26.xlsx" (names ending in "(Test)", admission
--      date 01-04-2025). They were imported before admissions created a
--      session record, and the fee sync then put them in 2026-2027.
--      They belong to the session covering 01-04-2025 (2025-2026).
--
-- For each such student: the record in another session is replaced by one
-- in 2025-2026 with the same class, section and fee category. Skipped when:
--   * the school has no session covering 01-04-2025
--   * the student is already in that session
--   * the record has a fee receipt, payment order or refund, or the student
--     has left (TC / LEFT / PASSED OUT)
-- Unpaid dues of the removed record go with it; 2025-2026 dues are made by
-- the fee sync of that session.
-- =====================================================================

CREATE TEMP TABLE mv_test_students ON COMMIT DROP AS
SELECT e.id AS en_id, e.school_id, e.student_id, e.class_id, e.section_id, e.fee_category_id, y.id AS target
  FROM fee_enrollments e
  JOIN student_profiles sp ON sp.id = e.student_id
  JOIN academic_years y ON y.school_id = e.school_id AND DATE '2025-04-01' BETWEEN y.start_date AND y.end_date
 WHERE TRIM(CONCAT(sp.first_name, ' ', sp.last_name)) LIKE '%(Test)'
   AND sp.admission_date = DATE '2025-04-01'
   AND e.session_id <> y.id
   AND e.exit_status IS NULL
   AND NOT EXISTS (SELECT 1 FROM fee_enrollments x WHERE x.student_id = e.student_id AND x.session_id = y.id)
   AND NOT EXISTS (SELECT 1 FROM receipts r WHERE r.enrollment_id = e.id)
   AND NOT EXISTS (SELECT 1 FROM payment_orders po WHERE po.enrollment_id = e.id)
   AND NOT EXISTS (SELECT 1 FROM refunds rf JOIN student_fee_dues d ON d.id = rf.due_id WHERE d.enrollment_id = e.id);

-- A student with records in two other sessions keeps only one move (the latest record)
DELETE FROM mv_test_students m
 WHERE EXISTS (SELECT 1 FROM mv_test_students o WHERE o.student_id = m.student_id AND o.en_id > m.en_id);

DELETE FROM fee_enrollments WHERE id IN (SELECT en_id FROM mv_test_students);

INSERT INTO fee_enrollments (school_id, student_id, session_id, class_id, section_id, fee_category_id, is_new_admission)
SELECT school_id, student_id, target, class_id, section_id, fee_category_id, TRUE
  FROM mv_test_students
ON CONFLICT (student_id, session_id) DO NOTHING;
