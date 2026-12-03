-- =====================================================================
-- 040: One current session per school
--
-- The seed used to mark its default session current on every deploy, so a
-- school whose admin had switched to another session could end up with two
-- current sessions. Repair: keep the session the admin switched to last
-- (Session Master log); without a switch, keep the latest-starting one.
-- Then the database allows only one current session per school.
-- =====================================================================

WITH multi AS (
  SELECT school_id FROM academic_years WHERE is_current GROUP BY school_id HAVING count(*) > 1
), keep AS (
  SELECT DISTINCT ON (y.school_id) y.school_id, y.id
    FROM academic_years y
    JOIN multi m ON m.school_id = y.school_id
    LEFT JOIN LATERAL (
      SELECT max(l.changed_at) AS at FROM session_logs l WHERE l.session_id = y.id AND l.action = 'SWITCH'
    ) sw ON TRUE
   WHERE y.is_current
   ORDER BY y.school_id, sw.at DESC NULLS LAST, y.start_date DESC
)
UPDATE academic_years y SET is_current = (y.id = k.id)
  FROM keep k WHERE y.school_id = k.school_id AND y.is_current;

CREATE UNIQUE INDEX IF NOT EXISTS ux_academic_years_one_current ON academic_years (school_id) WHERE is_current;
