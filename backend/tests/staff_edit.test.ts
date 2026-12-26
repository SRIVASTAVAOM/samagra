/** Edit Staff: bank, class teacher and subjects. No database: every query goes to the "db" function. */
import { changes, readStaffEdit, saveStaffEdit } from '../src/modules/admin/staff_edit';

const id = (n: number) => `0000000${n}-1111-4111-8111-111111111111`;
const [STAFF, C1, S1, S2, MATHS] = [1, 2, 3, 4, 5].map(id);
const user = { userId: id(8), schoolId: id(9), identifier: 'admin1' };

type Call = { sql: string; params: unknown[] };
function fake(answer: (sql: string) => unknown[]) {
  const calls: Call[] = [];
  const db = { query: async (sql: string, params: unknown[] = []) => { calls.push({ sql, params }); const rows = answer(sql); return { rows, rowCount: rows.length }; } };
  return { db: db as never, writes: () => calls.filter((c) => /^\s*(INSERT|UPDATE|DELETE)/.test(c.sql)) };
}
const base = (more: (sql: string) => unknown[] | undefined = () => undefined) => (sql: string) =>
  more(sql) ?? (sql.includes('FROM sections s') ? [{ name: 'Class 6 A' }] : sql.includes('FROM subjects') ? [{ name: 'Maths' }]
    : sql.includes('FROM academic_years') ? [{ id: id(7) }] : []);

test('bank values are checked; blank clears, not sent stays', () => {
  expect(readStaffEdit({ bank_account_no: ' 1234 5678 ', bank_ifsc: 'sbin0001234' })).toMatchObject({ bank_account_no: '12345678', bank_ifsc: 'SBIN0001234' });
  expect(readStaffEdit({ bank_account_no: '' }).bank_account_no).toBeNull();
  expect(readStaffEdit({ first_name: 'A' }).bank_account_no).toBeUndefined();
  expect(() => readStaffEdit({ bank_ifsc: 'SBIN1' })).toThrow('IFSC');
  expect(() => readStaffEdit({ bank_account_no: '12' })).toThrow('6 to 20 digits');
});

test('only the differences are added and removed', () => {
  const a = { class_id: C1, section_id: S1 };
  const b = { class_id: C1, section_id: S2 };
  expect(changes([a], [b, b])).toEqual({ add: [b], remove: [a] });
  expect(changes([a], [a])).toEqual({ add: [], remove: [] });
});

test('nothing sent, nothing written', async () => {
  const f = fake(base());
  await saveStaffEdit(f.db, user, STAFF, readStaffEdit({ first_name: 'A' }));
  expect(f.writes()).toEqual([]);
});

test('a changed bank field is saved and logged with old and new value; an unchanged one is not', async () => {
  const f = fake(base((s) => (s.includes('bank_account_no, bank_ifsc') ? [{ bank_account_no: '111111', bank_ifsc: 'SBIN0001234' }] : undefined)));
  await saveStaffEdit(f.db, user, STAFF, readStaffEdit({ bank_account_no: '222222', bank_ifsc: 'SBIN0001234' }));
  const w = f.writes();
  expect(w).toHaveLength(2);
  expect(w[0].params).toEqual([STAFF, '222222']);
  expect(w[1].sql).toContain('payroll_activity_logs');
  expect(w[1].params).toEqual(expect.arrayContaining(['BANK_UPDATE', 'admin1', '111111', '222222']));
});

test('a class or subject of another teacher is changed only after the admin agrees', async () => {
  const rows = base((s) => (s.includes('sa.staff_id <>') ? [{ name: 'Ravi Kumar' }] : s.includes('t.staff_id <>') ? [{ name: 'Neha Shah' }] : undefined));
  const sent = { class_teacher_of: [{ class_id: C1, section_id: S1 }], subjects_taught: [{ class_id: C1, section_id: S1, subject_id: MATHS }] };
  const f = fake(rows);
  await expect(saveStaffEdit(f.db, user, STAFF, readStaffEdit(sent))).rejects.toMatchObject({
    statusCode: 409, details: { taken: ['Class 6 A: class teacher is Ravi Kumar', 'Class 6 A, Maths: taught by Neha Shah'] },
  });
  expect(f.writes()).toEqual([]);

  const g = fake(rows);
  await saveStaffEdit(g.db, user, STAFF, readStaffEdit({ ...sent, replace_assigned: true }));
  expect(g.writes().map((w) => w.sql.trim().split(/\s+/).slice(0, 3).join(' '))).toEqual([
    'DELETE FROM staff_assignments', 'INSERT INTO staff_assignments',
    'INSERT INTO class_subjects', 'DELETE FROM teacher_subject_allocations', 'INSERT INTO teacher_subject_allocations',
  ]);
});

test('removing touches only this staff member; a class of another school is refused', async () => {
  const f = fake(base((s) => (s.includes('SELECT DISTINCT class_id, section_id FROM') ? [{ class_id: C1, section_id: S1 }] : undefined)));
  await saveStaffEdit(f.db, user, STAFF, readStaffEdit({ class_teacher_of: [] }));
  expect(f.writes()).toHaveLength(1);
  expect(f.writes()[0].params).toEqual([STAFF, C1, S1]);

  const g = fake(() => []);
  await expect(saveStaffEdit(g.db, user, STAFF, readStaffEdit({ class_teacher_of: [{ class_id: C1, section_id: S1 }] }))).rejects.toMatchObject({ statusCode: 400 });
  expect(g.writes()).toEqual([]);
});
