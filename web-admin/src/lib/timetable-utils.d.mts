import type { TimetableSlotEntry } from './types';

export function sameTimetableAssignments(
  expected: TimetableSlotEntry[],
  actual: TimetableSlotEntry[]
): boolean;
