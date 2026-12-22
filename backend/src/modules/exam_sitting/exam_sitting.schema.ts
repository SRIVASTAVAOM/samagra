/** What the Exam Sitting API accepts, and small rules without the database. */
import { z } from 'zod';

const uuid = z.string().uuid();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:MM');
export const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD').refine((d) => { const x = new Date(`${d}T00:00:00Z`); return !Number.isNaN(x.getTime()) && x.toISOString().startsWith(d); }, 'This date does not exist');
export const shiftNo = z.number().int().min(1).max(3);
const idNum = z.number().int().positive();

export const roomBody = z.object({
  name: z.string().trim().min(1, 'Room name is required').max(50),
  rows: z.number().int().min(1).max(30), lines: z.number().int().min(1).max(15), seats: z.number().int().min(1).max(3),
  blocked: z.array(z.string().regex(/^\d{1,2}-\d{1,2}$/)).max(450).default([]),
  confirm: z.boolean().default(false),
}).transform((r) => ({ ...r, blocked: [...new Set(r.blocked)].filter((b) => { const [a, c] = b.split('-').map(Number); return a >= 1 && a <= r.rows && c >= 1 && c <= r.lines; }) }))
  .refine((r) => r.blocked.length < r.rows * r.lines, 'At least one desk must be in use');

export const examBody = z.object({
  name: z.string().trim().min(1, 'Exam name is required').max(100),
  seatMode: z.enum(['FIXED', 'DAILY']), fillMode: z.enum(['FEWEST', 'SPREAD']),
  shifts: z.array(z.object({ name: z.string().trim().min(1, 'Shift name is required').max(30), start: time, end: time }).refine((s) => s.end > s.start, 'A shift must end after it starts')).min(1).max(3),
  roomIds: z.array(idNum).max(300), dutyPerRoom: z.number().int().min(1).max(3), dutyStaff: z.array(uuid).max(1000),
});

export const papersBody = z.object({
  papers: z.array(z.object({ date: dateStr, shift: shiftNo, classId: uuid, sectionId: uuid.nullable(), subject: z.string().trim().min(1).max(100) })).max(3000),
}).superRefine((b, c) => {
  const seen = new Set<string>(), whole = new Set(b.papers.filter((p) => !p.sectionId).map((p) => `${p.date}|${p.shift}|${p.classId}`));
  for (const p of b.papers) {
    const slot = `${p.date}|${p.shift}|${p.classId}`, k = `${slot}|${p.sectionId ?? ''}`;
    if (seen.has(k) || (p.sectionId && whole.has(slot))) { c.addIssue({ code: 'custom', message: `A class has two papers on ${p.date} in the same shift` }); return; }
    seen.add(k);
  }
});

export const seatBody = z.object({ roomId: idNum, row: z.number().int().min(1).max(30), line: z.number().int().min(1).max(15), seat: z.number().int().min(1).max(3) });

export const rollBody = z.object({
  classId: uuid, sectionId: uuid.nullable(),
  // `old` is what the user saw; if it changed meanwhile, nothing is saved
  items: z.array(z.object({ studentId: uuid, old: z.string().max(50).nullable(), roll: z.string().trim().max(20).nullable() })).min(1).max(500),
});
export const rollKey = (r: string) => (/^\d+$/.test(r) ? String(Number(r)) : r.toLowerCase());
/** Mistakes in the roll numbers of one section; [] when they can be saved. */
export function rollErrors(items: Array<{ roll: string | null }>): string[] {
  const seen = new Map<string, number>(), out: string[] = [];
  for (const { roll } of items) {
    if (!roll) continue;
    if (!/^[A-Za-z0-9/ -]+$/.test(roll)) out.push(`"${roll}" can only have letters, digits, - and /`);
    if (roll.replace(/\D/g, '').length > 9) out.push(`"${roll}" is too long`);
    seen.set(rollKey(roll), (seen.get(rollKey(roll)) ?? 0) + 1);
  }
  for (const [k, n] of seen) if (n > 1) out.push(`Roll number ${k} is given to ${n} students`);
  return out;
}
