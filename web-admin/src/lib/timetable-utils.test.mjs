import assert from 'node:assert/strict';
import test from 'node:test';
import { sameTimetableAssignments } from './timetable-utils.mjs';

const assignment = (day, period, subject, teacher) => ({
  day_of_week: day,
  period_number: period,
  subject_id: subject,
  teacher_id: teacher,
});

test('matches multiple persisted assignments independent of response order', () => {
  const expected = [
    assignment(1, 1, 'subject-a', 'teacher-a'),
    assignment(2, 3, 'subject-b', 'teacher-b'),
  ];

  assert.equal(sameTimetableAssignments(expected, [...expected].reverse()), true);
});

test('rejects missing, changed, and duplicated assignments', () => {
  const expected = [
    assignment(1, 1, 'subject-a', 'teacher-a'),
    assignment(1, 1, 'subject-a', 'teacher-a'),
  ];

  assert.equal(sameTimetableAssignments(expected, [expected[0]]), false);
  assert.equal(
    sameTimetableAssignments(expected, [
      expected[0],
      assignment(1, 1, 'subject-a', 'teacher-b'),
    ]),
    false
  );
});
