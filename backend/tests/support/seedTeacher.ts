/**
 * Seed school helpers for tests that use the demo logins (teacher1, student1).
 * Other tests may change shared data (e.g. saving Academic Allocations replaces a
 * class's allocations), so a test that needs teacher1's Maths class puts it back first.
 */
import { pool } from '../../src/config/db.config';

/** teacher1 teaches MATH10 in the seed's Grade 10 / Section A for the current session; returns those ids. */
export async function ensureTeacher1Maths() {
  const { rows } = await pool.query(`
    SELECT sp.id AS staff_id, u.school_id, c.id AS class_id, s.id AS section_id, sub.id AS subject_id, y.id AS year_id
      FROM users u JOIN staff_profiles sp ON sp.user_id = u.id
      JOIN classes c ON c.school_id = u.school_id AND c.name = 'Grade 10'
      JOIN sections s ON s.class_id = c.id AND s.name = 'Section A'
      JOIN subjects sub ON sub.school_id = u.school_id AND sub.code = 'MATH10'
      JOIN academic_years y ON y.school_id = u.school_id AND y.is_current
     WHERE u.identifier = 'teacher1'
     ORDER BY c.created_at LIMIT 1`);
  if (!rows.length) throw new Error('Seed data missing: run npm run seed (teacher1, Grade 10 / Section A, MATH10)');
  const r = rows[0];
  await pool.query(
    `INSERT INTO teacher_subject_allocations (staff_id, class_id, section_id, subject_id, academic_year_id)
     SELECT $1, $2, $3, $4, $5
      WHERE NOT EXISTS (SELECT 1 FROM teacher_subject_allocations WHERE staff_id = $1 AND class_id = $2 AND section_id = $3 AND subject_id = $4)`,
    [r.staff_id, r.class_id, r.section_id, r.subject_id, r.year_id]
  );
  return { schoolId: r.school_id as string, staffId: r.staff_id as string, classId: r.class_id as string, sectionId: r.section_id as string, subjectId: r.subject_id as string };
}

/**
 * teacher1 is class teacher of the seed's Grade 10 / Section A (with its wing), and a second teacher
 * of the same wing exists to recommend teacher1's leave. Returns a signed-in token for the recommender.
 */
/** teacher1 is class teacher (homeroom) of the seed's Grade 10 / Section A, with its wing. */
export async function ensureTeacher1ClassTeacher() {
  const t = await ensureTeacher1Maths();
  const wing = (await pool.query('SELECT wing_id FROM classes WHERE id = $1', [t.classId])).rows[0].wing_id as string;
  await pool.query(
    `INSERT INTO staff_assignments (staff_id, wing_id, class_id, section_id, assignment_type)
     SELECT $1, $2, $3, $4, 'CLASS_TEACHER'
      WHERE NOT EXISTS (SELECT 1 FROM staff_assignments WHERE staff_id = $1 AND class_id = $3 AND section_id = $4)`,
    [t.staffId, wing, t.classId, t.sectionId]);
  await pool.query('UPDATE staff_assignments SET wing_id = $2 WHERE staff_id = $1 AND wing_id IS NULL', [t.staffId, wing]);
  return { ...t, wingId: wing };
}

export async function wingRecommender(jwtSecret: string) {
  const jwt = await import('jsonwebtoken');
  const t = await ensureTeacher1ClassTeacher();
  const wing = t.wingId;
  const code = `REC${Date.now().toString().slice(-7)}`;
  const u = await pool.query(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1, $2, 'x') RETURNING id`, [t.schoolId, code.toLowerCase()]);
  await pool.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name = 'TEACHER'`, [u.rows[0].id]);
  const sp = await pool.query(`INSERT INTO staff_profiles (user_id, employee_code, first_name, last_name) VALUES ($1, $2, 'Rekha', 'Senior') RETURNING id`, [u.rows[0].id, code]);
  await pool.query(`INSERT INTO staff_assignments (staff_id, wing_id, assignment_type) VALUES ($1, $2, 'WING_COORDINATOR')`, [sp.rows[0].id, wing])
    .catch(() => pool.query(`INSERT INTO staff_assignments (staff_id, wing_id, class_id, section_id, assignment_type) VALUES ($1, $2, $3, $4, 'CLASS_TEACHER')`, [sp.rows[0].id, wing, t.classId, t.sectionId]));
  return jwt.sign({ userId: u.rows[0].id, schoolId: t.schoolId, identifier: code, email: null, roles: ['TEACHER'], profileId: sp.rows[0].id, wingId: wing, classId: null, sectionId: null },
    jwtSecret, { expiresIn: '1h' });
}
