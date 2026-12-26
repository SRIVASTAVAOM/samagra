/** Activity: input rules, who may see or upload, and the shared queries. */
import { z } from 'zod';
import { AppError, Db, isoDate, many, one } from '../fees/fee.lib';
import type { AuthenticatedRequest } from '../../types/auth.types';

export const ACTIVITY_TYPES = ['ASSEMBLY', 'CELEBRATION', 'COMPETITION', 'HOLIDAY', 'SPORTS', 'OTHER'] as const;
export const MAX_PHOTOS = 30;
const MAX_RANGE_DAYS = 500;
const MAX_ACTIVITY_DAYS = 60;

export type Role = 'ADMIN' | 'TEACHER' | 'STUDENT';
export interface User { userId: string; schoolId: string; identifier: string; role: Role }

export function userOf(req: AuthenticatedRequest): User {
  const u = req.user;
  if (!u) throw new AppError(401, 'UNAUTHORIZED', 'Please sign in');
  if (!u.schoolId) throw new AppError(403, 'FORBIDDEN', 'No school is linked to this account');
  const role: Role = u.roles.includes('ADMIN') ? 'ADMIN' : u.roles.includes('TEACHER') ? 'TEACHER' : 'STUDENT';
  return { userId: u.userId, schoolId: u.schoolId, identifier: u.identifier ?? '', role };
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
export const idParam = z.coerce.number().int().positive();
const date = z.string().regex(isoDate, 'Use YYYY-MM-DD').refine((v) => {
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
}, 'Use a valid date');
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

export const rangeQuery = z.object({ from: date, to: date })
  .refine((q) => q.from <= q.to, { message: '"From" date must be on or before "To" date', path: ['from'] })
  .refine((q) => days(q.from, q.to) <= MAX_RANGE_DAYS, { message: 'Choose a shorter period', path: ['to'] });

const name = z.string().trim().min(2, 'Write the activity name').max(100);
const datesOk = (b: { start_date: string; end_date: string }) => b.start_date <= b.end_date;
const lengthOk = (b: { start_date: string; end_date: string }) => days(b.start_date, b.end_date) < MAX_ACTIVITY_DAYS;
const DATES = { message: 'The last date must be on or after the first date', path: ['end_date'] };
const LENGTH = { message: `One activity can be up to ${MAX_ACTIVITY_DAYS} days`, path: ['end_date'] };

export const activityBody = z.object({
  name,
  type: z.enum(ACTIVITY_TYPES),
  start_date: date,
  end_date: date,
  details: z.string().trim().max(500).nullish(),
  whole_school: z.boolean(),
  class_ids: z.array(z.string().uuid()).max(100).default([]),
  student_view: z.boolean().default(true),
  teacher_view: z.boolean().default(true),
  teacher_upload: z.boolean().default(false),
})
  .refine(datesOk, DATES)
  .refine(lengthOk, LENGTH)
  .refine((b) => b.whole_school || b.class_ids.length > 0, { message: 'Choose at least one class', path: ['class_ids'] })
  // A teacher who cannot see the activity cannot upload to it either
  .transform((b) => ({ ...b, class_ids: b.whole_school ? [] : [...new Set(b.class_ids)], teacher_upload: b.teacher_view && b.teacher_upload }));
export type ActivityInput = z.infer<typeof activityBody>;

const bulkRow = z.object({
  name,
  type: z.string().trim().toUpperCase().pipe(z.enum(ACTIVITY_TYPES, { errorMap: () => ({ message: `Type must be one of ${ACTIVITY_TYPES.join(', ')}` }) })),
  start_date: date,
  end_date: z.string().trim().default(''),
  classes: z.string().trim().default(''),
  details: z.string().trim().max(500).default(''),
}).transform((r) => ({ ...r, end_date: r.end_date || r.start_date }))
  .refine((r) => date.safeParse(r.end_date).success, { message: 'Use a valid date', path: ['end_date'] })
  .refine(datesOk, DATES)
  .refine(lengthOk, LENGTH);
export const bulkBody = z.object({ rows: z.array(z.record(z.string(), z.unknown())).min(1, 'The file has no rows').max(500, 'Upload up to 500 rows at a time') });

const classKey = (v: string) => v.toLowerCase().replace(/\s+/g, ' ').trim();
const actKey = (r: { name: string; start_date: string }) => `${r.start_date}|${classKey(r.name)}`;

/** Checks every row of the calendar file. "classes" is empty, "Whole school", or names separated by commas. */
export function readBulk(
  rows: Array<Record<string, unknown>>,
  classes: Array<{ id: string; name: string }>,
  existing: Array<{ name: string; start_date: string }>,
): { items: ActivityInput[]; errors: Array<{ row: number; message: string }> } {
  const byName = new Map(classes.map((c) => [classKey(c.name), c.id]));
  const seen = new Set(existing.map(actKey));
  const items: ActivityInput[] = [], errors: Array<{ row: number; message: string }> = [];
  rows.forEach((raw, i) => {
    const row = i + 2; // row 1 of the file has the headings
    const p = bulkRow.safeParse(raw);
    if (!p.success) { const e = p.error.issues[0]; errors.push({ row, message: `${e.path.join('.') || 'row'}: ${e.message}` }); return; }
    const r = p.data;
    const names = ['', 'whole school', 'all'].includes(classKey(r.classes)) ? [] : r.classes.split(',').map((x) => x.trim()).filter(Boolean);
    const unknown = names.filter((n) => !byName.has(classKey(n)));
    if (unknown.length) { errors.push({ row, message: `Class not found: ${unknown.join(', ')}` }); return; }
    if (seen.has(actKey(r))) { errors.push({ row, message: `"${r.name}" on ${r.start_date} is already in the calendar or the file` }); return; }
    seen.add(actKey(r));
    items.push({
      name: r.name, type: r.type, start_date: r.start_date, end_date: r.end_date, details: r.details || null,
      whole_school: names.length === 0, class_ids: [...new Set(names.map((n) => byName.get(classKey(n))!))],
      student_view: true, teacher_view: true, teacher_upload: false,
    });
  });
  return { items, errors };
}

export const photoBody = z.object({ caption: z.string().trim().max(150).nullish(), on_website: z.boolean().optional() })
  .refine((b) => b.caption !== undefined || b.on_website !== undefined, 'Nothing to change');

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------
export interface Activity {
  id: number; name: string; type: string; start_date: string; end_date: string; details: string | null; whole_school: boolean;
  student_view: boolean; teacher_view: boolean; teacher_upload: boolean;
  classes: Array<{ id: string; name: string }>; photo_count: number; website_count: number; cover_url: string | null;
}

/** What this person may see. $1 = school, $2 = user (only for a student). */
export function visibleSql(role: Role): string {
  if (role === 'ADMIN') return 'TRUE';
  if (role === 'TEACHER') return 'a.teacher_view';
  return `a.student_view AND (a.whole_school OR EXISTS (
    SELECT 1 FROM activity_classes x JOIN student_profiles sp ON sp.current_class_id = x.class_id
     WHERE x.activity_id = a.id AND sp.user_id = $2))`;
}

const SELECT = `
  SELECT a.id, a.name, a.type, a.start_date, a.end_date, a.details, a.whole_school, a.student_view, a.teacher_view, a.teacher_upload,
         COALESCE((SELECT json_agg(json_build_object('id', c.id, 'name', c.name) ORDER BY c.sort_order NULLS LAST, c.name)
                     FROM activity_classes x JOIN classes c ON c.id = x.class_id WHERE x.activity_id = a.id), '[]'::json) AS classes,
         (SELECT COUNT(*)::int FROM activity_photos p WHERE p.activity_id = a.id) AS photo_count,
         (SELECT COUNT(*)::int FROM activity_photos p WHERE p.activity_id = a.id AND p.on_website) AS website_count,
         (SELECT p.url FROM activity_photos p WHERE p.activity_id = a.id ORDER BY p.id LIMIT 1) AS cover_url
    FROM school_activities a
   WHERE a.school_id = $1`;

const scope = (u: User): unknown[] => (u.role === 'STUDENT' ? [u.schoolId, u.userId] : [u.schoolId]);

export async function listActivities(db: Db, u: User, from: string, to: string): Promise<Activity[]> {
  const p = scope(u), n = p.length;
  return many<Activity>(db, `${SELECT} AND ${visibleSql(u.role)} AND a.start_date <= $${n + 2} AND a.end_date >= $${n + 1}
    ORDER BY a.start_date, a.id`, [...p, from, to]);
}

export async function findActivity(db: Db, u: User, id: number): Promise<Activity | null> {
  const p = scope(u);
  return one<Activity>(db, `${SELECT} AND ${visibleSql(u.role)} AND a.id = $${p.length + 1}`, [...p, id]);
}

export const canUpload = (u: User, a: Pick<Activity, 'teacher_view' | 'teacher_upload'>): boolean =>
  u.role === 'ADMIN' || (u.role === 'TEACHER' && a.teacher_view && a.teacher_upload);

/** Admin removes any photo; a teacher removes only a photo they uploaded. */
export const canDeletePhoto = (u: User, uploadedBy: string | null): boolean =>
  u.role === 'ADMIN' || (u.role === 'TEACHER' && uploadedBy === u.userId);
