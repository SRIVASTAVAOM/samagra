/**
 * Keeps a student's session record (fee_enrollments) in step with admissions
 * and class changes, so Student List and every session-wise screen find them.
 *
 *  enrollStudents        admission / bulk upload: puts students in a session
 *                        (the chosen one, else the current session) with their
 *                        class, section and the GENERAL fee category, then
 *                        creates their dues for that session.
 *  moveCurrentEnrollment class or section changed in Student List: the
 *                        current-session record follows and dues are re-synced.
 */
import { PoolClient } from 'pg';
import { one, many, badRequest } from './fee.lib';
import { generateDues } from './dues.engine';

// Older modules read `statusCode`; fee errors carry `status`
const withStatus = <E extends { status: number }>(e: E) => Object.assign(e, { statusCode: e.status });

/** The chosen session (must belong to the school and be active), else the current session. */
export async function admissionSession(c: PoolClient, schoolId: string, sessionId?: string | null): Promise<{ id: string; label: string } | null> {
  if (sessionId) {
    const y = await one(c, 'SELECT id, label, is_active FROM academic_years WHERE id = $1 AND school_id = $2', [sessionId, schoolId]);
    if (!y) throw withStatus(badRequest('BAD_SESSION', 'Session not found'));
    if (!y.is_active) throw withStatus(badRequest('SESSION_INACTIVE', `Session ${y.label} is inactive. Make it active in Session Master first`));
    return { id: y.id, label: y.label };
  }
  return one(c, 'SELECT id, label FROM academic_years WHERE school_id = $1 AND is_current', [schoolId]);
}

export async function enrollStudents(c: PoolClient, o: { schoolId: string; studentIds: string[]; sessionId?: string | null; newAdmission?: boolean }) {
  const ids = [...new Set(o.studentIds.filter(Boolean))];
  if (!ids.length) return { sessionId: null as string | null, enrolled: 0 };
  const y = await admissionSession(c, o.schoolId, o.sessionId);
  if (!y) return { sessionId: null, enrolled: 0 };
  const general = (await one(c, `SELECT id FROM fee_categories WHERE school_id = $1 AND name = 'GENERAL'`, [o.schoolId]))?.id ?? null;
  const rows = await many(c, `
    INSERT INTO fee_enrollments (school_id, student_id, session_id, class_id, section_id, fee_category_id, is_new_admission)
    SELECT $1, sp.id, y.id, sp.current_class_id, sp.current_section_id, $4,
           CASE WHEN $5::boolean THEN TRUE ELSE COALESCE(sp.admission_date >= y.start_date, FALSE) END
      FROM student_profiles sp JOIN users u ON u.id = sp.user_id AND u.school_id = $1
      JOIN academic_years y ON y.id = $3
     WHERE sp.id = ANY($2::uuid[]) AND sp.current_class_id IS NOT NULL
    ON CONFLICT (student_id, session_id) DO UPDATE SET class_id = EXCLUDED.class_id, section_id = EXCLUDED.section_id
      WHERE fee_enrollments.exit_status IS NULL
        AND (fee_enrollments.class_id <> EXCLUDED.class_id OR fee_enrollments.section_id IS DISTINCT FROM EXCLUDED.section_id)
    RETURNING id`, [o.schoolId, ids, y.id, general, !!o.newAdmission]);
  if (rows.length > 0) {
    await generateDues(c, { schoolId: o.schoolId, sessionId: y.id, enrollmentIds: rows.map((r) => Number(r.id)) });
  }
  return { sessionId: y.id, enrolled: rows.length };
}

export async function moveCurrentEnrollment(c: PoolClient, schoolId: string, studentId: string) {
  const rows = await many(c, `
    UPDATE fee_enrollments e SET class_id = sp.current_class_id, section_id = sp.current_section_id
      FROM student_profiles sp, academic_years y
     WHERE sp.id = $2 AND e.student_id = sp.id AND e.school_id = $1 AND y.id = e.session_id AND y.is_current
       AND e.exit_status IS NULL AND sp.current_class_id IS NOT NULL
       AND (e.class_id <> sp.current_class_id OR e.section_id IS DISTINCT FROM sp.current_section_id)
    RETURNING e.id, e.session_id`, [schoolId, studentId]);
  if (rows.length > 0) {
    const bySession = new Map<string, number[]>();
    for (const r of rows) {
      const list = bySession.get(r.session_id) ?? [];
      list.push(Number(r.id));
      bySession.set(r.session_id, list);
    }
    for (const [sessionId, enrollmentIds] of bySession) {
      await generateDues(c, { schoolId, sessionId, enrollmentIds });
    }
  }
  return rows.length;
}
