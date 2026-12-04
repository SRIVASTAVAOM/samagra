/**
 * Exam structure of a class group: validation and the CBSE starting template.
 *
 * terms[]        name, weight (for a weighted final result), attendance rule,
 *                tests[] (marks are entered against these, each with max marks),
 *                columns[] (what the report card shows: one test as is / converted,
 *                best of, average or sum of tests, shown "out of" a number)
 * subjects[]     scholastic (added to total) or co-scholastic (grade only),
 *                in report card order; skipTests = tests the subject does not take
 * reportTypes[]  e.g. "Mid Term Progress Report" (Term I), "Annual Report" (both terms)
 * final          how the annual (final) result is made from the terms
 */
import { z } from 'zod';
import { randomUUID } from 'crypto';

const key = z.string().regex(/^[a-z0-9_-]{2,40}$/, 'Invalid key');
const name = (max: number) => z.string().trim().min(1, 'Name is required').max(max);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const marks = z.number().positive('Must be more than 0').max(1000);

export const testSchema = z.object({ key, name: name(40), maxMarks: marks });
export const columnSchema = z.object({
  key, label: name(60), outOf: marks,
  method: z.enum(['AS_IS', 'BEST_OF', 'AVERAGE', 'SUM']),
  tests: z.array(key).min(1, 'Choose at least one test').max(10),
});
export const termSchema = z.object({
  key, name: name(40), weight: z.number().min(0).max(100).default(0),
  attendance: z.object({ mode: z.enum(['AUTO', 'MANUAL']), from: date.nullable().optional(), to: date.nullable().optional() }),
  tests: z.array(testSchema).max(20),
  columns: z.array(columnSchema).max(15),
});
export const subjectSchema = z.object({
  key, subjectId: z.string().uuid().nullable(), name: name(80),
  kind: z.enum(['SCHOLASTIC', 'CO_SCHOLASTIC']),
  skipTests: z.array(key).max(40).default([]),
});
export const reportTypeSchema = z.object({ key, title: name(80), terms: z.array(key).min(1, 'Choose at least one term'), showFinal: z.boolean().default(false) });

export const structureSchema = z.object({
  terms: z.array(termSchema).min(1, 'Add at least one term').max(4),
  subjects: z.array(subjectSchema).max(40),
  reportTypes: z.array(reportTypeSchema).max(6),
  final: z.object({ method: z.enum(['AVERAGE', 'SUM', 'WEIGHTED', 'LAST_TERM']), label: name(40) }),
}).superRefine((s, ctx) => {
  const err = (message: string, path: (string | number)[]) => ctx.addIssue({ code: z.ZodIssueCode.custom, message, path });
  const seen = new Set<string>();
  const once = (k: string, path: (string | number)[]) => { if (seen.has(k)) err(`Duplicate key ${k}`, path); seen.add(k); };
  const names = (list: { name?: string; label?: string; title?: string }[], what: string, path: (string | number)[]) => {
    const n = new Set<string>();
    list.forEach((x, i) => { const v = (x.name ?? x.label ?? x.title ?? '').toLowerCase(); if (n.has(v)) err(`${what} "${x.name ?? x.label ?? x.title}" is added twice`, [...path, i]); n.add(v); });
  };
  names(s.terms, 'Term', ['terms']);
  s.terms.forEach((t, ti) => {
    once(t.key, ['terms', ti, 'key']);
    names(t.tests, `Test in ${t.name}`, ['terms', ti, 'tests']);
    names(t.columns, `Column in ${t.name}`, ['terms', ti, 'columns']);
    if (t.attendance.mode === 'AUTO') {
      if (!t.attendance.from || !t.attendance.to) err(`${t.name}: give the attendance From and To dates, or choose Manual`, ['terms', ti, 'attendance']);
      else if (t.attendance.from > t.attendance.to) err(`${t.name}: attendance From date is after To date`, ['terms', ti, 'attendance']);
    }
    const testKeys = new Set(t.tests.map((x) => x.key));
    t.tests.forEach((x, i) => once(x.key, ['terms', ti, 'tests', i, 'key']));
    t.columns.forEach((c, ci) => {
      once(c.key, ['terms', ti, 'columns', ci, 'key']);
      if (new Set(c.tests).size !== c.tests.length) err(`${t.name} / ${c.label}: a test is chosen twice`, ['terms', ti, 'columns', ci, 'tests']);
      c.tests.forEach((k) => { if (!testKeys.has(k)) err(`${t.name} / ${c.label}: the test is not in ${t.name}`, ['terms', ti, 'columns', ci, 'tests']); });
      if (c.method === 'AS_IS' && c.tests.length !== 1) err(`${t.name} / ${c.label}: "As it is" uses exactly one test`, ['terms', ti, 'columns', ci, 'tests']);
      if ((c.method === 'BEST_OF' || c.method === 'AVERAGE') && c.tests.length < 2) err(`${t.name} / ${c.label}: choose at least two tests for ${c.method === 'BEST_OF' ? 'Best of' : 'Average'}`, ['terms', ti, 'columns', ci, 'tests']);
    });
  });
  const allTests = new Set(s.terms.flatMap((t) => t.tests.map((x) => x.key)));
  const termKeys = new Set(s.terms.map((t) => t.key));
  names(s.subjects, 'Subject', ['subjects']);
  const subjIds = new Set<string>();
  s.subjects.forEach((x, i) => {
    once(x.key, ['subjects', i, 'key']);
    if (x.subjectId) { if (subjIds.has(x.subjectId)) err(`Subject "${x.name}" is added twice`, ['subjects', i]); subjIds.add(x.subjectId); }
    x.skipTests.forEach((k) => { if (!allTests.has(k)) err(`${x.name}: unknown test`, ['subjects', i, 'skipTests']); });
  });
  names(s.reportTypes, 'Report card', ['reportTypes']);
  s.reportTypes.forEach((r, i) => {
    once(r.key, ['reportTypes', i, 'key']);
    r.terms.forEach((k) => { if (!termKeys.has(k)) err(`${r.title}: unknown term`, ['reportTypes', i, 'terms']); });
  });
  if (s.final.method === 'WEIGHTED') {
    const total = s.terms.reduce((a, t) => a + (t.weight || 0), 0);
    if (Math.abs(total - 100) > 0.001) err(`Term weights must add up to 100 (now ${total})`, ['final', 'method']);
  }
});
export type Structure = z.infer<typeof structureSchema>;

export const scaleSchema = z.object({
  name: name(80), kind: z.enum(['SCHOLASTIC', 'CO_SCHOLASTIC']),
  bands: z.array(z.object({
    grade: z.string().trim().min(1, 'Grade is required').max(10),
    min: z.number().min(0).max(100).nullable().optional(),
    max: z.number().min(0).max(100).nullable().optional(),
    description: z.string().trim().max(80).optional().default(''),
  })).min(1, 'Add at least one grade').max(20),
}).superRefine((s, ctx) => {
  const grades = new Set<string>();
  s.bands.forEach((b, i) => {
    if (grades.has(b.grade.toLowerCase())) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Grade ${b.grade} is added twice`, path: ['bands', i, 'grade'] });
    grades.add(b.grade.toLowerCase());
  });
  if (s.kind !== 'SCHOLASTIC') return;
  const bands = s.bands.map((b, i) => ({ ...b, i }));
  for (const b of bands) {
    if (b.min === null || b.min === undefined || b.max === null || b.max === undefined) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Grade ${b.grade}: give the From and To marks`, path: ['bands', b.i] }); return; }
    if (b.min > b.max) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Grade ${b.grade}: From is more than To`, path: ['bands', b.i] });
  }
  const sorted = [...bands].sort((a, b) => (a.min ?? 0) - (b.min ?? 0));
  for (let i = 1; i < sorted.length; i++) {
    if ((sorted[i].min ?? 0) <= (sorted[i - 1].max ?? 0)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Grades ${sorted[i - 1].grade} and ${sorted[i].grade} overlap`, path: ['bands', sorted[i].i] });
  }
  if ((sorted[0].min ?? 0) > 0 || (sorted[sorted.length - 1].max ?? 0) < 100) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Grades must cover 0 to 100', path: ['bands'] });
});

// ---------------------------------------------------------------------------
// Defaults (CBSE), all editable
// ---------------------------------------------------------------------------
export const DEFAULT_SCALES = [
  {
    name: 'CBSE 8-point (Scholastic)', kind: 'SCHOLASTIC' as const, bands: [
      { grade: 'A1', min: 91, max: 100, description: '' }, { grade: 'A2', min: 81, max: 90.99, description: '' },
      { grade: 'B1', min: 71, max: 80.99, description: '' }, { grade: 'B2', min: 61, max: 70.99, description: '' },
      { grade: 'C1', min: 51, max: 60.99, description: '' }, { grade: 'C2', min: 41, max: 50.99, description: '' },
      { grade: 'D', min: 33, max: 40.99, description: '' }, { grade: 'E', min: 0, max: 32.99, description: 'Needs Improvement' },
    ],
  },
  {
    name: 'CBSE 5-point (Co-Scholastic)', kind: 'CO_SCHOLASTIC' as const, bands: [
      { grade: 'A', description: 'Outstanding' }, { grade: 'B', description: 'Very Good' }, { grade: 'C', description: 'Good' },
      { grade: 'D', description: 'Fair' }, { grade: 'E', description: 'Needs Improvement' },
    ],
  },
];

const k = (p: string) => `${p}_${randomUUID().slice(0, 8)}`;

/** CBSE Classes VI–VIII style: PT (10) + Notebook (5) + Subject Enrichment (5) + Exam (80) per term. */
export function cbseTemplate(subjects: { id: string; name: string }[]): Structure {
  const term = (n: string, pt: string, exam: string, weight: number) => {
    const t = { pt: k('t'), nb: k('t'), se: k('t'), ex: k('t') };
    return {
      key: k('term'), name: n, weight, attendance: { mode: 'MANUAL' as const, from: null, to: null },
      tests: [
        { key: t.pt, name: pt, maxMarks: 10 }, { key: t.nb, name: `Notebook (${n})`, maxMarks: 5 },
        { key: t.se, name: `Subject Enrichment (${n})`, maxMarks: 5 }, { key: t.ex, name: exam, maxMarks: 80 },
      ],
      columns: [
        { key: k('c'), label: 'Periodic Test', outOf: 10, method: 'AS_IS' as const, tests: [t.pt] },
        { key: k('c'), label: 'Note Book', outOf: 5, method: 'AS_IS' as const, tests: [t.nb] },
        { key: k('c'), label: 'Subject Enrichment', outOf: 5, method: 'AS_IS' as const, tests: [t.se] },
        { key: k('c'), label: exam, outOf: 80, method: 'AS_IS' as const, tests: [t.ex] },
      ],
    };
  };
  const t1 = term('Term I', 'PT-I', 'Half Yearly Exam', 50);
  const t2 = term('Term II', 'PT-II', 'Annual Exam', 50);
  const wanted = ['english', 'hindi', 'mathematics', 'science', 'social science', 'computer'];
  const scholastic = wanted
    .map((w) => subjects.find((s) => s.name.trim().toLowerCase() === w || (w === 'mathematics' && /^maths?$/i.test(s.name.trim()))))
    .filter((s): s is { id: string; name: string } => !!s)
    .map((s) => ({ key: k('s'), subjectId: s.id, name: s.name, kind: 'SCHOLASTIC' as const, skipTests: [] as string[] }));
  const co = ['Work Education (or Pre-Vocational Education)', 'Art Education', 'Health & Physical Education', 'Discipline']
    .map((n) => ({ key: k('s'), subjectId: null, name: n, kind: 'CO_SCHOLASTIC' as const, skipTests: [] as string[] }));
  return {
    terms: [t1, t2],
    subjects: [...scholastic, ...co],
    reportTypes: [
      { key: k('r'), title: 'Mid Term Progress Report', terms: [t1.key], showFinal: false },
      { key: k('r'), title: 'Annual Report', terms: [t1.key, t2.key], showFinal: true },
    ],
    final: { method: 'AVERAGE', label: 'Overall' },
  };
}

export function emptyStructure(): Structure {
  const t = k('term');
  return {
    terms: [{ key: t, name: 'Term I', weight: 100, attendance: { mode: 'MANUAL', from: null, to: null }, tests: [], columns: [] }],
    subjects: [], reportTypes: [{ key: k('r'), title: 'Progress Report', terms: [t], showFinal: false }], final: { method: 'AVERAGE', label: 'Overall' },
  };
}
