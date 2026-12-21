/**
 * SQL for a student's current transport (Fees > Transport assignment).
 *
 * Gives a JSON object { stop, route, bus_no } or NULL (no transport).
 * `enrollmentSql` is an SQL expression giving the fee_enrollments.id of the student's
 * session. The "current period" is the last period of that session whose due date is
 * before the start of next month (India time), or the first period if none is yet due.
 * The assignment that covers that period is used.
 */
export const currentTransportSql = (enrollmentSql: string): string => `(
  SELECT json_build_object('stop', ts.name, 'route', r.name, 'bus_no', b.bus_no)
    FROM student_transport t
    JOIN transport_stops ts ON ts.id = t.stop_id
    JOIN transport_routes r ON r.id = ts.route_id
    LEFT JOIN buses b ON b.id = r.bus_id
    JOIN fee_periods f ON f.id = t.from_period_id
    LEFT JOIN fee_periods tp ON tp.id = t.to_period_id
    JOIN fee_enrollments te ON te.id = t.enrollment_id
    CROSS JOIN LATERAL (
      SELECT COALESCE(
        (SELECT MAX(p.sort_order) FROM fee_periods p
          WHERE p.session_id = te.session_id
            AND p.due_date < (date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata') + INTERVAL '1 month')::date),
        (SELECT MIN(p.sort_order) FROM fee_periods p WHERE p.session_id = te.session_id)
      ) AS sort_order
    ) cur
   WHERE t.enrollment_id = ${enrollmentSql}
     AND f.sort_order <= cur.sort_order
     AND (tp.id IS NULL OR tp.sort_order >= cur.sort_order)
   ORDER BY f.sort_order DESC, t.id DESC
   LIMIT 1
)`;

/** Same, for a student id: uses the student's enrollment in the current session (India date). */
export const currentTransportForStudentSql = (studentIdSql: string, schoolIdSql: string): string =>
  currentTransportSql(`(
    SELECT e2.id FROM fee_enrollments e2
     WHERE e2.student_id = ${studentIdSql}
       AND e2.session_id = session_for(${schoolIdSql}, (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date)
     LIMIT 1
  )`);
