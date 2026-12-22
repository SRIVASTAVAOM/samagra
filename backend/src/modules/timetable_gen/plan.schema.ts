/** Shape of a saved timetable plan, and the rows a publish writes into the Class Timetable. */
import { z } from 'zod';
import type { Lesson, Placement, Setup } from './engine';

const uuid = z.string().uuid();
const level = z.enum(['MUST', 'TRY', 'OFF']);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:MM');
const period = z.number().int().min(1).max(8); // the Class Timetable holds periods 1 to 8
const id = z.string().min(1).max(60);
const limit = z.number().int().min(1).max(8);

export const setupSchema = z.object({
  days: z.array(z.number().int().min(1).max(6)).min(1).max(6).refine((d) => new Set(d).size === d.length, 'A day is there twice'),
  periods: z.array(z.object({ start: time, end: time })).min(1).max(8),
  breaksAfter: z.array(period).max(7),
  dayPeriods: z.record(z.string().regex(/^[1-6]$/), period),
  sectionPeriods: z.record(uuid, period),
  classTeachers: z.record(uuid, uuid),
  rooms: z.array(z.object({ id, name: z.string().trim().min(1).max(50), count: z.number().int().min(1).max(50) })).max(60),
  rules: z.object({
    teacherMaxDay: z.object({ level, value: limit }),
    teacherMaxRun: z.object({ level, value: limit }),
    teacherOff: z.object({ level }),
    classTeacherFirst: z.object({ level }),
    subjectDay: z.object({ level }),
    subjectPeriods: z.object({ level }),
    doubles: z.object({ level }),
    rooms: z.object({ level }),
    teacherGaps: z.object({ level }),
  }),
  teachers: z.record(uuid, z.object({ maxDay: limit.nullish(), maxRun: limit.nullish(), off: z.array(z.string().regex(/^[1-6]-[1-8]$/)).max(48).optional() })),
  subjects: z.record(uuid, z.object({ periods: z.array(period).max(8).optional() })),
}).superRefine((s, c) => {
  s.periods.forEach((p, i) => {
    if (p.end <= p.start) c.addIssue({ code: 'custom', message: `Period ${i + 1} must end after it starts`, path: ['periods', i] });
    if (i && p.start < s.periods[i - 1].end) c.addIssue({ code: 'custom', message: `Period ${i + 1} starts before period ${i} ends`, path: ['periods', i] });
  });
});

export const lessonsSchema = z.array(z.object({
  id,
  sectionIds: z.array(uuid).min(1).max(12).refine((x) => new Set(x).size === x.length, 'A class is there twice'),
  parts: z.array(z.object({ subjectId: uuid, teacherId: uuid, roomId: id.nullish() })).min(1).max(10),
  perWeek: z.number().int().min(1).max(48),
  doubles: z.number().int().min(0).max(24),
  maxPerDay: limit.nullish(),
})).max(3000).refine((x) => new Set(x.map((l) => l.id)).size === x.length, 'Two workload rows have the same id');

export const placementsSchema = z.array(z.object({
  lessonId: id, day: z.number().int().min(1).max(6), period, size: z.union([z.literal(1), z.literal(2)]), locked: z.boolean().optional(),
})).max(6000);

export interface SlotRow { classId: string; sectionId: string; day: number; period: number; start: string; end: string; subjectId: string; teacherId: string; room: string | null }

/** Class Timetable rows of the chosen sections; a lesson with several parts gives one row per teacher. */
export function slotRows(s: Setup, lessons: Lesson[], placements: Placement[], sectionIds: string[], classOf: Map<string, string>): SlotRow[] {
  const byId = new Map(lessons.map((l) => [l.id, l])), want = new Set(sectionIds), out: SlotRow[] = [], seen = new Set<string>();
  for (const pl of placements) {
    const l = byId.get(pl.lessonId);
    if (!l) continue;
    for (let p = pl.period; p < pl.period + pl.size; p++) for (const sec of l.sectionIds) if (want.has(sec) && s.periods[p - 1]) for (const q of l.parts) {
      const k = [sec, pl.day, p, q.subjectId, q.teacherId].join('|');
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({
        classId: classOf.get(sec)!, sectionId: sec, day: pl.day, period: p, start: `${s.periods[p - 1].start}:00`, end: `${s.periods[p - 1].end}:00`,
        subjectId: q.subjectId, teacherId: q.teacherId, room: s.rooms.find((r) => r.id === q.roomId)?.name ?? null,
      });
    }
  }
  return out.sort((a, b) => a.sectionId.localeCompare(b.sectionId) || a.day - b.day || a.period - b.period);
}

export interface FreeTeacher { id: string; name: string; load: number; sameClass: boolean; sameSubject: boolean }
/** Best cover first: knows the class, teaches the subject, has the fewest periods that day. */
export const rankCover = (list: FreeTeacher[]) => [...list].sort((a, b) =>
  (Number(b.sameClass) * 3 + Number(b.sameSubject) * 2 - b.load) - (Number(a.sameClass) * 3 + Number(a.sameSubject) * 2 - a.load) || a.name.localeCompare(b.name));
