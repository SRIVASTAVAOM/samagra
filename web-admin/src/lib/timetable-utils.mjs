export function sameTimetableAssignments(expected, actual) {
  if (expected.length !== actual.length) return false;

  const assignmentKey = (slot) =>
    JSON.stringify([slot.day_of_week, slot.period_number, slot.subject_id, slot.teacher_id]);
  const counts = new Map();

  expected.forEach((slot) => {
    const key = assignmentKey(slot);
    counts.set(key, (counts.get(key) || 0) + 1);
  });

  for (const slot of actual) {
    const key = assignmentKey(slot);
    const count = counts.get(key);
    if (!count) return false;
    if (count === 1) counts.delete(key);
    else counts.set(key, count - 1);
  }

  return counts.size === 0;
}
