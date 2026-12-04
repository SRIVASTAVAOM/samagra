-- =====================================================================
-- 039: Every student belongs to a session
--
-- Students admitted before admissions created a session record (and never
-- picked up by the fee sync or promotion) are put in the session of their
-- admission date: the session whose start..end covers that date, else the
-- school's current session. Class and section are their present ones, the
-- fee category is GENERAL. Dues are made later by the fee sync, as before.
-- Students already in any session are left as they are.
-- =====================================================================

INSERT INTO fee_enrollments (school_id, student_id, session_id, class_id, section_id, fee_category_id, is_new_admission)
SELECT x.school_id, x.student_id, x.session_id, x.class_id, x.section_id,
       (SELECT fc.id FROM fee_categories fc WHERE fc.school_id = x.school_id AND fc.name = 'GENERAL'),
       COALESCE(x.admission_date >= y.start_date, FALSE)
  FROM (
    SELECT u.school_id, sp.id AS student_id, sp.current_class_id AS class_id, sp.current_section_id AS section_id, sp.admission_date,
           session_for(u.school_id, COALESCE(sp.admission_date, (sp.created_at AT TIME ZONE 'Asia/Kolkata')::date, CURRENT_DATE)) AS session_id
      FROM student_profiles sp
      JOIN users u ON u.id = sp.user_id
     WHERE sp.current_class_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM fee_enrollments e WHERE e.student_id = sp.id)
  ) x
  JOIN academic_years y ON y.id = x.session_id
ON CONFLICT (student_id, session_id) DO NOTHING;
