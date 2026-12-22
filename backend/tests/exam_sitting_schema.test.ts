import { ruleFor } from '../src/modules/admin_users/access.guard';
import { examBody, papersBody, rollErrors, roomBody } from '../src/modules/exam_sitting/exam_sitting.schema';

const C = '11111111-1111-4111-8111-111111111111', S = '22222222-2222-4222-8222-222222222222';
const paper = (x = {}) => ({ date: '2027-02-10', shift: 1, classId: C, sectionId: null, subject: 'Maths', ...x });

test('rooms: desks outside the room are dropped, and one desk must stay in use', () => {
  expect(roomBody.parse({ name: ' Room 1 ', rows: 5, lines: 4, seats: 2, blocked: ['1-1', '1-1', '9-1'] })).toMatchObject({ name: 'Room 1', blocked: ['1-1'] });
  expect(roomBody.safeParse({ name: 'R', rows: 1, lines: 1, seats: 2, blocked: ['1-1'] }).success).toBe(false);
  expect(roomBody.safeParse({ name: 'R', rows: 5, lines: 4, seats: 4 }).success).toBe(false);
});

test('date sheet: a class cannot have two papers at the same time', () => {
  expect(papersBody.safeParse({ papers: [paper(), paper({ shift: 2 }), paper({ date: '2027-02-11' })] }).success).toBe(true);
  expect(papersBody.safeParse({ papers: [paper(), paper({ subject: 'Hindi' })] }).success).toBe(false);
  expect(papersBody.safeParse({ papers: [paper(), paper({ sectionId: S })] }).success).toBe(false);
  expect(papersBody.safeParse({ papers: [paper({ date: '2027-02-30' })] }).success).toBe(false);
});

test('exam settings: a shift must end after it starts', () => {
  const e = { name: 'Half Yearly', seatMode: 'FIXED', fillMode: 'FEWEST', shifts: [{ name: 'Morning', start: '09:00', end: '12:00' }], roomIds: [1], dutyPerRoom: 1, dutyStaff: [] };
  expect(examBody.safeParse(e).success).toBe(true);
  expect(examBody.safeParse({ ...e, shifts: [{ name: 'Morning', start: '12:00', end: '09:00' }] }).success).toBe(false);
});

test('roll numbers: 7 and 07 are the same; blanks are allowed', () => {
  expect(rollErrors([{ roll: '1' }, { roll: '2' }, { roll: null }, { roll: null }, { roll: 'A-1' }])).toEqual([]);
  expect(rollErrors([{ roll: '7' }, { roll: '07' }])).toHaveLength(1);
  expect(rollErrors([{ roll: 'a1' }, { roll: 'A1' }])).toHaveLength(1);
  expect(rollErrors([{ roll: '1234567890' }, { roll: '=1+1' }])).toHaveLength(2);
});

test('limited admins need the Exam Sitting menu for every call', () => {
  for (const m of ['GET', 'POST', 'PUT', 'DELETE']) expect(ruleFor(m, '/api/v1/exam-sitting/roll-numbers')?.keys).toEqual(['/academics/exam-sitting']);
});
