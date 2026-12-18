/**
 * Student Report definitions. Each report declares its filters and a run()
 * that returns columns + rows; the same result is shown on screen and
 * exported to Excel / PDF / print. Read-only: no report changes data.
 */
import { Db, many, one, badRequest, notFound, today } from '../fees/fee.lib';
import {
  BASE_CTE, ORDER_CLASS, STUDENT_COLUMNS, GROUP_BY, CHECKABLE, DOC_TYPES, STATUS_FILTER, statusWhere,
  ReportResult, FilterDef, Column,
} from './report.base';

export interface RunCtx { db: Db; schoolId: string; p: Record<string, string> }
export interface ReportDef { id: string; group: string; name: string; description: string; filters: FilterDef[]; run: (c: RunCtx) => Promise<ReportResult> }

const uuidRe = /^[0-9a-f-]{36}$/i;
const isoRe = /^\d{4}-\d{2}-\d{2}$/;
const fmt = (d: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d); return m ? `${m[3]}-${m[2]}-${m[1]}` : d; };

// ---------------------------------------------------------------------------
// Parameter helpers (validated against the school)
// ---------------------------------------------------------------------------
async function session(c: RunCtx, key = 'sessionId') {
  const id = c.p[key];
  const y = id && uuidRe.test(id)
    ? await one(c.db, 'SELECT id, label, start_date, end_date, is_current FROM academic_years WHERE id = $1 AND school_id = $2', [id, c.schoolId])
    : await one(c.db, 'SELECT id, label, start_date, end_date, is_current FROM academic_years WHERE school_id = $1 ORDER BY is_current DESC, start_date DESC LIMIT 1', [c.schoolId]);
  if (!y) throw badRequest('NO_SESSION', 'Add a session in Masters → Session first');
  return y as { id: string; label: string; start_date: string; end_date: string; is_current: boolean };
}
async function classSec(c: RunCtx, required = false) {
  const classId = uuidRe.test(c.p.classId ?? '') ? c.p.classId : null;
  const sectionId = classId && uuidRe.test(c.p.sectionId ?? '') ? c.p.sectionId : null;
  if (required && !classId) throw badRequest('CLASS_REQUIRED', 'Choose a class');
  let label = 'All classes';
  if (classId) {
    const r = await one(c.db, `SELECT c.name, s.name AS section FROM classes c LEFT JOIN sections s ON s.id = $2 AND s.class_id = c.id WHERE c.id = $1 AND c.school_id = $3`, [classId, sectionId, c.schoolId]);
    if (!r) throw notFound('Class');
    label = `${r.name}${r.section ? ' ' + r.section : ''}`;
  }
  return { classId, sectionId, label };
}
const date = (c: RunCtx, key: string, def: string) => (isoRe.test(c.p[key] ?? '') ? c.p[key] : def);
const statusLabel = (s?: string) => STATUS_FILTER.options!.find(([k]) => k === (s || 'STUDYING'))![1];

/** Students of the session (CTE bc) with class/section/status/gender filters applied. Params $1..$4 used. */
function baseQuery(where: string[] = []) {
  return `WITH ${BASE_CTE}, f AS (
    SELECT * FROM bc
     WHERE ($3::uuid IS NULL OR class_id = $3) AND ($4::uuid IS NULL OR section_id = $4)
       ${where.length ? 'AND ' + where.join(' AND ') : ''})`;
}

const MASTER_DEFAULT = 'adm_no,name,class_name,section,roll_no,gender,dob,father_name,mother_name,mobile,address';
const SESSION: FilterDef = { key: 'sessionId', label: 'Session', type: 'session' };
const CLASS: FilterDef = { key: 'classId', label: 'Class', type: 'class' };
const SECTION: FilterDef = { key: 'sectionId', label: 'Section', type: 'section' };

function sumRow(rows: Record<string, unknown>[], keys: string[], label: Record<string, string>) {
  const t: Record<string, unknown> = { ...label };
  for (const k of keys) t[k] = rows.reduce((a, r) => a + Number(r[k] ?? 0), 0);
  return t;
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------
export const REPORTS: ReportDef[] = [
  // ===== Strength =====
  {
    id: 'class-strength', group: 'Strength', name: 'Class / Section-wise Strength',
    description: 'Boys, girls and total in every class and section.',
    filters: [SESSION, STATUS_FILTER],
    async run(c) {
      const y = await session(c);
      const rows = await many(c.db, `${baseQuery([statusWhere(c.p.status)])}
        SELECT class_name, COALESCE(section, '-') AS section,
               count(*) FILTER (WHERE gender = 'Male')::int AS boys,
               count(*) FILTER (WHERE gender = 'Female')::int AS girls,
               count(*) FILTER (WHERE gender IS NULL OR gender NOT IN ('Male', 'Female'))::int AS other,
               count(*)::int AS total
          FROM f GROUP BY class_name, section, class_sort, class_num ORDER BY ${ORDER_CLASS}`, [c.schoolId, y.id, null, null]);
      return {
        title: 'Class / Section-wise Strength', subtitle: [`Session ${y.label}`, statusLabel(c.p.status)],
        columns: [{ key: 'class_name', label: 'Class' }, { key: 'section', label: 'Section' }, { key: 'boys', label: 'Boys', type: 'number' },
          { key: 'girls', label: 'Girls', type: 'number' }, { key: 'other', label: 'Other / not given', type: 'number' }, { key: 'total', label: 'Total', type: 'number' }],
        rows, totals: sumRow(rows, ['boys', 'girls', 'other', 'total'], { class_name: 'Total', section: '' }),
      };
    },
  },
  {
    id: 'strength-by', group: 'Strength', name: 'Category / Religion-wise Strength',
    description: 'Class-wise count by category, religion, mother tongue, nationality, blood group, RTE or transport.',
    filters: [SESSION, { key: 'groupBy', label: 'Count by', type: 'select', default: 'category', options: Object.entries(GROUP_BY).map(([k, v]) => [k, v.label]) }, CLASS, STATUS_FILTER],
    async run(c) {
      const y = await session(c); const cs = await classSec(c);
      const g = GROUP_BY[c.p.groupBy] ?? GROUP_BY.category;
      const raw = await many(c.db, `${baseQuery([statusWhere(c.p.status)])}
        SELECT class_name, class_sort, class_num, ${g.sql} AS grp, count(*)::int AS n
          FROM f GROUP BY class_name, class_sort, class_num, grp ORDER BY class_sort NULLS LAST, class_num NULLS FIRST, class_name`, [c.schoolId, y.id, cs.classId, null]);
      const groups = [...new Set(raw.map((r) => String(r.grp)))].sort((a, b) => (a === 'Not given') ? 1 : (b === 'Not given') ? -1 : a.localeCompare(b));
      const keyOf = (gv: string) => `g_${groups.indexOf(gv)}`;
      const byClass = new Map<string, Record<string, unknown>>();
      for (const r of raw) {
        const row: Record<string, unknown> = byClass.get(r.class_name) ?? { class_name: r.class_name, total: 0 };
        row[keyOf(String(r.grp))] = r.n; row.total = Number(row.total) + r.n;
        byClass.set(r.class_name, row);
      }
      const rows = [...byClass.values()].map((r) => { for (const gv of groups) r[keyOf(gv)] ??= 0; return r; });
      const cols: Column[] = [{ key: 'class_name', label: 'Class' }, ...groups.map((gv) => ({ key: keyOf(gv), label: gv, type: 'number' as const })), { key: 'total', label: 'Total', type: 'number' }];
      return {
        title: `${g.label}-wise Strength`, subtitle: [`Session ${y.label}`, cs.label, statusLabel(c.p.status)],
        columns: cols, rows, totals: sumRow(rows, [...groups.map(keyOf), 'total'], { class_name: 'Total' }), landscape: groups.length > 6,
      };
    },
  },
  {
    id: 'age-wise', group: 'Strength', name: 'Age-wise Strength',
    description: 'Class-wise count of students by age on a chosen date.',
    filters: [SESSION, { key: 'asOn', label: 'Age as on', type: 'date' }, CLASS, STATUS_FILTER],
    async run(c) {
      const y = await session(c); const cs = await classSec(c);
      const asOn = date(c, 'asOn', today());
      const raw = await many(c.db, `${baseQuery([statusWhere(c.p.status)])}
        SELECT class_name, class_sort, class_num, CASE WHEN dob IS NULL THEN NULL ELSE EXTRACT(YEAR FROM age($5::date, dob))::int END AS age, count(*)::int AS n
          FROM f GROUP BY class_name, class_sort, class_num, age`, [c.schoolId, y.id, cs.classId, null, asOn]);
      const ages = [...new Set(raw.filter((r) => r.age !== null).map((r) => Number(r.age)))].sort((a, b) => a - b);
      const classes = [...new Map(raw.map((r) => [r.class_name, r])).values()]
        .sort((a, b) => (a.class_sort ?? 1e9) - (b.class_sort ?? 1e9) || (a.class_num ?? -1) - (b.class_num ?? -1) || String(a.class_name).localeCompare(String(b.class_name)));
      const rows = classes.map((cl) => {
        const row: Record<string, unknown> = { class_name: cl.class_name, total: 0, unknown: 0 };
        for (const a of ages) row[`a_${a}`] = 0;
        for (const r of raw.filter((x) => x.class_name === cl.class_name)) {
          if (r.age === null) row.unknown = r.n; else row[`a_${r.age}`] = r.n;
          row.total = Number(row.total) + r.n;
        }
        return row;
      });
      const cols: Column[] = [{ key: 'class_name', label: 'Class' }, ...ages.map((a) => ({ key: `a_${a}`, label: `${a} yrs`, type: 'number' as const })),
        { key: 'unknown', label: 'DOB not given', type: 'number' }, { key: 'total', label: 'Total', type: 'number' }];
      return {
        title: 'Age-wise Strength', subtitle: [`Session ${y.label}`, `Age as on ${fmt(asOn)}`, cs.label, statusLabel(c.p.status)],
        columns: cols, rows, totals: sumRow(rows, [...ages.map((a) => `a_${a}`), 'unknown', 'total'], { class_name: 'Total' }), landscape: ages.length > 8,
      };
    },
  },
  {
    id: 'rte', group: 'Strength', name: 'RTE Students',
    description: 'Students admitted under RTE.',
    filters: [SESSION, CLASS, SECTION, STATUS_FILTER],
    async run(c) {
      const y = await session(c); const cs = await classSec(c);
      const rows = await many(c.db, `${baseQuery([statusWhere(c.p.status), "lower(rte) = 'yes'"])}
        SELECT adm_no, name, class_name, section, gender, dob, father_name, mobile, admission_date FROM f ORDER BY ${ORDER_CLASS}, name`,
      [c.schoolId, y.id, cs.classId, cs.sectionId]);
      return {
        title: 'RTE Students', subtitle: [`Session ${y.label}`, cs.label, statusLabel(c.p.status), `${rows.length} students`],
        columns: [{ key: 'adm_no', label: 'Adm. No.' }, { key: 'name', label: 'Student' }, { key: 'class_name', label: 'Class' }, { key: 'section', label: 'Sec.' },
          { key: 'gender', label: 'Gender' }, { key: 'dob', label: 'DOB', type: 'date' }, { key: 'father_name', label: 'Father' }, { key: 'mobile', label: 'Mobile' },
          { key: 'admission_date', label: 'Admitted', type: 'date' }], rows,
      };
    },
  },

  // ===== Lists =====
  {
    id: 'master-list', group: 'Student lists', name: 'Student Master List',
    description: 'All student details; choose the columns you need.',
    filters: [SESSION, CLASS, SECTION, { key: 'gender', label: 'Gender', type: 'select', default: '', options: [['', 'All'], ['Male', 'Male'], ['Female', 'Female']] }, STATUS_FILTER,
      { key: 'columns', label: 'Columns', type: 'columns', default: MASTER_DEFAULT }],
    async run(c) {
      const y = await session(c); const cs = await classSec(c);
      const want = (c.p.columns || MASTER_DEFAULT).split(',');
      const cols = STUDENT_COLUMNS.filter((x) => want.includes(x.key));
      if (!cols.length) throw badRequest('NO_COLUMNS', 'Choose at least one column');
      const g = ['Male', 'Female'].includes(c.p.gender) ? c.p.gender : null;
      const rows = await many(c.db, `${baseQuery([statusWhere(c.p.status), '($5::text IS NULL OR gender = $5)'])}
        SELECT ${cols.map((x) => `${x.sql} AS ${x.key}`).join(', ')} FROM f ORDER BY ${ORDER_CLASS}, roll_no NULLS LAST, name`,
      [c.schoolId, y.id, cs.classId, cs.sectionId, g]);
      return {
        title: 'Student Master List', subtitle: [`Session ${y.label}`, cs.label, ...(g ? [g] : []), statusLabel(c.p.status), `${rows.length} students`],
        columns: [{ key: '_n', label: 'S.No.', type: 'number' }, ...cols.map(({ key, label, type }) => ({ key, label, type }))],
        rows: rows.map((r, i) => ({ _n: i + 1, ...r })), landscape: cols.length > 6,
      };
    },
  },
  {
    id: 'contact-list', group: 'Student lists', name: 'Contact List',
    description: 'Parents\' names and mobile numbers, class-wise.',
    filters: [SESSION, CLASS, SECTION, STATUS_FILTER],
    async run(c) {
      const y = await session(c); const cs = await classSec(c);
      const rows = await many(c.db, `${baseQuery([statusWhere(c.p.status)])}
        SELECT adm_no, name, class_name, section, roll_no, father_name, father_mobile, mother_name, mother_mobile,
               CASE WHEN father_mobile IS NULL AND mother_mobile IS NULL THEN mobile END AS other_mobile, address
          FROM f ORDER BY ${ORDER_CLASS}, roll_no NULLS LAST, name`, [c.schoolId, y.id, cs.classId, cs.sectionId]);
      return {
        title: 'Contact List', subtitle: [`Session ${y.label}`, cs.label, statusLabel(c.p.status), `${rows.length} students`], landscape: true,
        columns: [{ key: 'adm_no', label: 'Adm. No.' }, { key: 'name', label: 'Student' }, { key: 'class_name', label: 'Class' }, { key: 'section', label: 'Sec.' },
          { key: 'roll_no', label: 'Roll' }, { key: 'father_name', label: 'Father' }, { key: 'father_mobile', label: 'Father Mobile' },
          { key: 'mother_name', label: 'Mother' }, { key: 'mother_mobile', label: 'Mother Mobile' }, { key: 'other_mobile', label: 'Other Mobile' }, { key: 'address', label: 'Address' }],
        rows,
      };
    },
  },
  {
    id: 'birthdays', group: 'Student lists', name: 'Birthday List',
    description: 'Birthdays today, this week, this month or between two dates.',
    filters: [SESSION, { key: 'period', label: 'Birthdays', type: 'select', default: 'TODAY', options: [['TODAY', 'Today'], ['WEEK', 'Next 7 days'], ['MONTH', 'This month'], ['CUSTOM', 'Between dates']] },
      { key: 'from', label: 'From', type: 'date', hint: 'For "Between dates"' }, { key: 'to', label: 'To', type: 'date' }, CLASS, STATUS_FILTER],
    async run(c) {
      const y = await session(c); const cs = await classSec(c);
      const t = today();
      let from = t, to = t;
      if (c.p.period === 'WEEK') to = new Date(Date.parse(t) + 6 * 864e5).toISOString().slice(0, 10);
      if (c.p.period === 'MONTH') { from = `${t.slice(0, 7)}-01`; const d = new Date(Date.UTC(+t.slice(0, 4), +t.slice(5, 7), 0)); to = d.toISOString().slice(0, 10); }
      if (c.p.period === 'CUSTOM') { from = date(c, 'from', t); to = date(c, 'to', from); }
      if (to < from) throw badRequest('BAD_DATES', 'To date must be after From date');
      if (Date.parse(to) - Date.parse(from) > 366 * 864e5) throw badRequest('BAD_DATES', 'Choose up to one year');
      const rows = await many(c.db, `${baseQuery([statusWhere(c.p.status), 'dob IS NOT NULL'])},
        days AS (SELECT d::date AS day FROM generate_series($5::date, $6::date, interval '1 day') d)
        SELECT to_char(days.day, 'YYYY-MM-DD') AS birthday, f.adm_no, f.name, f.class_name, f.section, f.dob,
               EXTRACT(YEAR FROM age(days.day, f.dob))::int AS turns, f.father_name, f.mobile
          FROM f JOIN days ON to_char(days.day, 'MM-DD') = to_char(f.dob, 'MM-DD')
         ORDER BY days.day, ${ORDER_CLASS.split(', ').map((x) => 'f.' + x).join(', ')}, f.name`, [c.schoolId, y.id, cs.classId, null, from, to]);
      return {
        title: 'Birthday List', subtitle: [from === to ? `On ${fmt(from)}` : `${fmt(from)} to ${fmt(to)}`, cs.label, statusLabel(c.p.status), `${rows.length} birthdays`],
        columns: [{ key: 'birthday', label: 'Birthday', type: 'date' }, { key: 'name', label: 'Student' }, { key: 'adm_no', label: 'Adm. No.' }, { key: 'class_name', label: 'Class' },
          { key: 'section', label: 'Sec.' }, { key: 'dob', label: 'Date of Birth', type: 'date' }, { key: 'turns', label: 'Turns', type: 'number' },
          { key: 'father_name', label: 'Father' }, { key: 'mobile', label: 'Mobile' }], rows,
      };
    },
  },
  {
    id: 'new-admissions', group: 'Student lists', name: 'New Admissions',
    description: 'Students admitted between two dates.',
    filters: [SESSION, { key: 'from', label: 'Admitted from', type: 'date' }, { key: 'to', label: 'To', type: 'date' }, CLASS, STATUS_FILTER],
    async run(c) {
      const y = await session(c); const cs = await classSec(c);
      const from = date(c, 'from', String(y.start_date).slice(0, 10)); const to = date(c, 'to', today());
      const rows = await many(c.db, `${baseQuery([statusWhere(c.p.status), 'admission_date BETWEEN $5 AND $6'])}
        SELECT admission_date, adm_no, name, class_name, section, gender, dob, father_name, mobile, previous_school FROM f
         ORDER BY admission_date, ${ORDER_CLASS}, name`, [c.schoolId, y.id, cs.classId, null, from, to]);
      return {
        title: 'New Admissions', subtitle: [`${fmt(from)} to ${fmt(to)}`, `Session ${y.label}`, cs.label, statusLabel(c.p.status), `${rows.length} admissions`],
        columns: [{ key: 'admission_date', label: 'Admitted', type: 'date' }, { key: 'adm_no', label: 'Adm. No.' }, { key: 'name', label: 'Student' }, { key: 'class_name', label: 'Class' },
          { key: 'section', label: 'Sec.' }, { key: 'gender', label: 'Gender' }, { key: 'dob', label: 'DOB', type: 'date' }, { key: 'father_name', label: 'Father' },
          { key: 'mobile', label: 'Mobile' }, { key: 'previous_school', label: 'Previous School' }], rows, landscape: true,
      };
    },
  },
  {
    id: 'missing-data', group: 'Student lists', name: 'Missing Data',
    description: 'Students whose DOB, Aadhaar, PEN, APAAR, mobile, photo or other details are empty.',
    filters: [SESSION, CLASS, SECTION, STATUS_FILTER, { key: 'fields', label: 'Check', type: 'columns', default: 'dob,father_name,mother_name,mobile,aadhaar,pen_no,apaar_id,category,photo_url' }],
    async run(c) {
      const y = await session(c); const cs = await classSec(c);
      const want = (c.p.fields || 'dob,father_name,mother_name,mobile,aadhaar,pen_no,apaar_id,category,photo_url').split(',').filter((k) => CHECKABLE[k]);
      if (!want.length) throw badRequest('NO_FIELDS', 'Choose at least one detail to check');
      const parts = want.map((k) => `CASE WHEN NULLIF(TRIM(${k}::text), '') IS NULL THEN '${CHECKABLE[k]}' END`);
      const rows = await many(c.db, `${baseQuery([statusWhere(c.p.status)])}
        SELECT adm_no, name, class_name, section, mobile, concat_ws(', ', ${parts.join(', ')}) AS missing,
               cardinality(array_remove(ARRAY[${parts.join(', ')}], NULL)) AS n
          FROM f WHERE cardinality(array_remove(ARRAY[${parts.join(', ')}], NULL)) > 0
         ORDER BY ${ORDER_CLASS}, name`, [c.schoolId, y.id, cs.classId, cs.sectionId]);
      const counts = want.map((k) => `${CHECKABLE[k]}: ${rows.filter((r) => String(r.missing).split(', ').includes(CHECKABLE[k])).length}`);
      return {
        title: 'Missing Data', subtitle: [`Session ${y.label}`, cs.label, statusLabel(c.p.status), `${rows.length} students with missing details`],
        note: `Missing count — ${counts.join(' · ')}`,
        columns: [{ key: 'adm_no', label: 'Adm. No.' }, { key: 'name', label: 'Student' }, { key: 'class_name', label: 'Class' }, { key: 'section', label: 'Sec.' },
          { key: 'mobile', label: 'Mobile' }, { key: 'n', label: 'Missing', type: 'number' }, { key: 'missing', label: 'Missing details' }], rows,
      };
    },
  },
  {
    id: 'documents', group: 'Student lists', name: 'Documents Submitted',
    description: 'Which documents each student has submitted.',
    filters: [SESSION, CLASS, SECTION, STATUS_FILTER, { key: 'show', label: 'Show', type: 'select', default: 'ALL', options: [['ALL', 'All students'], ['PENDING', 'Only with a document pending']] }],
    async run(c) {
      const y = await session(c); const cs = await classSec(c);
      const rows = await many(c.db, `${baseQuery([statusWhere(c.p.status)])}
        SELECT f.adm_no, f.name, f.class_name, f.section,
               ${DOC_TYPES.map((t, i) => `CASE WHEN EXISTS (SELECT 1 FROM student_documents d WHERE d.student_id = f.student_id AND d.doc_type = '${t.replace(/'/g, "''")}') THEN 'Yes' ELSE '' END AS d${i}`).join(',\n               ')},
               (SELECT count(*)::int FROM student_documents d WHERE d.student_id = f.student_id) AS total
          FROM f ORDER BY ${ORDER_CLASS.split(', ').map((x) => 'f.' + x).join(', ')}, f.name`, [c.schoolId, y.id, cs.classId, cs.sectionId]);
      const list = c.p.show === 'PENDING' ? rows.filter((r) => DOC_TYPES.some((_, i) => !r[`d${i}`])) : rows;
      const summary = DOC_TYPES.map((t, i) => `${t}: ${rows.filter((r) => r[`d${i}`]).length}/${rows.length}`);
      return {
        title: 'Documents Submitted', subtitle: [`Session ${y.label}`, cs.label, statusLabel(c.p.status)], note: summary.join(' · '), landscape: true,
        columns: [{ key: 'adm_no', label: 'Adm. No.' }, { key: 'name', label: 'Student' }, { key: 'class_name', label: 'Class' }, { key: 'section', label: 'Sec.' },
          ...DOC_TYPES.map((t, i) => ({ key: `d${i}`, label: t.replace(' (TC)', '') })), { key: 'total', label: 'Files', type: 'number' as const }], rows: list,
      };
    },
  },

  // ===== Movement =====
  {
    id: 'promotion', group: 'Promotion & exits', name: 'Promotion Report',
    description: 'Who was promoted from one session to the next, and to which class.',
    filters: [{ key: 'fromSessionId', label: 'From session', type: 'session' }, { key: 'toSessionId', label: 'To session', type: 'session2' }, CLASS],
    async run(c) {
      const from = await session(c, 'fromSessionId'); const to = await session(c, 'toSessionId');
      const cs = await classSec(c);
      const rows = await many(c.db, `
        SELECT st.adm_no, st.name, oc.name AS from_class, os.name AS from_section, nc.name AS to_class, ns.name AS to_section, cat.name AS category,
               CASE ne.last_year_balance_in WHEN 'NEW' THEN 'New session' WHEN 'OLD' THEN 'Old session' END AS balance_in,
               ne.promoted_at::date AS promoted_on, oc.sort_order AS cs, NULLIF(regexp_replace(oc.name, '\\D', '', 'g'), '')::int AS cn
          FROM fee_enrollments ne JOIN fee_enrollments oe ON oe.id = ne.promoted_from_enrollment_id
          JOIN v_fee_students st ON st.id = ne.student_id
          JOIN classes oc ON oc.id = oe.class_id LEFT JOIN sections os ON os.id = oe.section_id
          JOIN classes nc ON nc.id = ne.class_id LEFT JOIN sections ns ON ns.id = ne.section_id
          LEFT JOIN fee_categories cat ON cat.id = ne.fee_category_id
         WHERE ne.school_id = $1 AND oe.session_id = $2 AND ne.session_id = $3 AND ($4::uuid IS NULL OR oe.class_id = $4)
         ORDER BY cs NULLS LAST, cn NULLS FIRST, oc.name, os.name, st.name`, [c.schoolId, from.id, to.id, cs.classId]);
      return {
        title: 'Promotion Report', subtitle: [`${from.label} → ${to.label}`, cs.label, `${rows.length} promoted`],
        columns: [{ key: 'adm_no', label: 'Adm. No.' }, { key: 'name', label: 'Student' }, { key: 'from_class', label: 'From class' }, { key: 'from_section', label: 'Sec.' },
          { key: 'to_class', label: 'To class' }, { key: 'to_section', label: 'Sec.' }, { key: 'category', label: 'Fee category' },
          { key: 'balance_in', label: 'Last year balance in' }, { key: 'promoted_on', label: 'Promoted on', type: 'date' }],
        rows: rows.map(({ cs: _a, cn: _b, ...r }) => r), landscape: true,
      };
    },
  },
  {
    id: 'not-promoted', group: 'Promotion & exits', name: 'Not Promoted',
    description: 'Students of a session who are not in the next session.',
    filters: [{ key: 'fromSessionId', label: 'From session', type: 'session' }, { key: 'toSessionId', label: 'To session', type: 'session2' }, CLASS],
    async run(c) {
      const from = await session(c, 'fromSessionId'); const to = await session(c, 'toSessionId');
      const cs = await classSec(c);
      const rows = await many(c.db, `
        SELECT st.adm_no, st.name, cl.name AS class_name, s.name AS section, st.father_name, st.phone AS mobile,
               COALESCE(CASE e.exit_status WHEN 'TC' THEN 'TC' WHEN 'LEFT' THEN 'Left' WHEN 'PASSED_OUT' THEN 'Passed Out' END, 'Not promoted') AS status,
               cl.sort_order AS cs, NULLIF(regexp_replace(cl.name, '\\D', '', 'g'), '')::int AS cn
          FROM fee_enrollments e JOIN v_fee_students st ON st.id = e.student_id JOIN classes cl ON cl.id = e.class_id LEFT JOIN sections s ON s.id = e.section_id
         WHERE e.school_id = $1 AND e.session_id = $2 AND ($4::uuid IS NULL OR e.class_id = $4)
           AND NOT EXISTS (SELECT 1 FROM fee_enrollments t WHERE t.student_id = e.student_id AND t.session_id = $3)
         ORDER BY cs NULLS LAST, cn NULLS FIRST, cl.name, s.name, st.name`, [c.schoolId, from.id, to.id, cs.classId]);
      return {
        title: 'Not Promoted', subtitle: [`${from.label} → ${to.label}`, cs.label, `${rows.length} students`],
        columns: [{ key: 'adm_no', label: 'Adm. No.' }, { key: 'name', label: 'Student' }, { key: 'class_name', label: 'Class' }, { key: 'section', label: 'Sec.' },
          { key: 'father_name', label: 'Father' }, { key: 'mobile', label: 'Mobile' }, { key: 'status', label: 'Status' }],
        rows: rows.map(({ cs: _a, cn: _b, ...r }) => r),
      };
    },
  },
  {
    id: 'exits', group: 'Promotion & exits', name: 'TC / Left / Passed Out',
    description: 'Students who left in a session, or active/inactive status list.',
    filters: [SESSION, { key: 'type', label: 'Type', type: 'select', default: '', options: [['', 'All'], ['TC', 'TC'], ['LEFT', 'Left'], ['PASSED_OUT', 'Passed Out'], ['ACTIVE', 'Active'], ['INACTIVE', 'Inactive']] }, CLASS],
    async run(c) {
      const y = await session(c); const cs = await classSec(c);
      const rawType = String(c.p.type || '').trim().toUpperCase();
      if (rawType === 'ACTIVE' || rawType === 'INACTIVE') {
        const wantActive = rawType === 'ACTIVE';
        const rows = await many(c.db, `
          SELECT sp.id, sp.user_id, sp.admission_number AS adm_no,
                 TRIM(CONCAT(sp.first_name, ' ', COALESCE(sp.last_name, ''))) AS name,
                 cl.name AS class_name, s.name AS section, sp.father_name,
                 (u.is_active AND sp.is_active) AS is_active,
                 CASE WHEN (u.is_active AND sp.is_active) THEN 'Active' ELSE 'Inactive' END AS type,
                 cl.sort_order AS cs, NULLIF(regexp_replace(cl.name, '\\D', '', 'g'), '')::int AS cn
            FROM fee_enrollments e
            JOIN student_profiles sp ON sp.id = e.student_id
            JOIN users u ON u.id = sp.user_id
            JOIN classes cl ON cl.id = e.class_id
            LEFT JOIN sections s ON s.id = e.section_id
           WHERE e.school_id = $1 AND e.session_id = $2
             AND ($3::uuid IS NULL OR e.class_id = $3)
             AND ${wantActive ? '(u.is_active = TRUE AND sp.is_active = TRUE)' : '(u.is_active = FALSE OR sp.is_active = FALSE)'}
           ORDER BY cs NULLS LAST, cn NULLS FIRST, sp.first_name ASC, sp.last_name ASC`, [c.schoolId, y.id, cs.classId]);
        return {
          title: 'TC / Left / Passed Out',
          subtitle: [`Session ${y.label}`, cs.label, wantActive ? 'Active' : 'Inactive', `${rows.length} students`],
          columns: [
            { key: 'adm_no', label: 'Adm. No.' },
            { key: 'name', label: 'Student' },
            { key: 'class_name', label: 'Class' },
            { key: 'section', label: 'Sec.' },
            { key: 'father_name', label: 'Father' },
            { key: 'type', label: 'Status' },
          ],
          rows: rows.map(({ cs: _a, cn: _b, ...r }) => r),
          landscape: true,
        };
      }
      const type = ['TC', 'LEFT', 'PASSED_OUT'].includes(rawType) ? rawType : null;
      const rows = await many(c.db, `
        SELECT st.adm_no, st.name, cl.name AS class_name, s.name AS section, st.father_name,
               CASE e.exit_status WHEN 'TC' THEN 'TC' WHEN 'LEFT' THEN 'Left' ELSE 'Passed Out' END AS type,
               e.exit_date, d.doc_no AS tc_no, d.issue_date AS tc_date, p.name AS fees_zero_from,
               cl.sort_order AS cs, NULLIF(regexp_replace(cl.name, '\\D', '', 'g'), '')::int AS cn
          FROM fee_enrollments e JOIN v_fee_students st ON st.id = e.student_id JOIN classes cl ON cl.id = e.class_id
          LEFT JOIN sections s ON s.id = e.section_id LEFT JOIN fee_periods p ON p.id = e.exit_period_id
          LEFT JOIN issued_documents d ON d.enrollment_id = e.id AND d.doc_type = 'TC' AND d.status = 'ISSUED'
         WHERE e.school_id = $1 AND e.session_id = $2 AND e.exit_status IS NOT NULL
           AND ($3::uuid IS NULL OR e.class_id = $3) AND ($4::text IS NULL OR e.exit_status = $4)
         ORDER BY e.exit_date NULLS LAST, cs NULLS LAST, cn NULLS FIRST, st.name`, [c.schoolId, y.id, cs.classId, type]);
      return {
        title: 'TC / Left / Passed Out', subtitle: [`Session ${y.label}`, cs.label, ...(type ? [type === 'PASSED_OUT' ? 'Passed Out' : type === 'LEFT' ? 'Left' : 'TC'] : []), `${rows.length} students`],
        columns: [{ key: 'adm_no', label: 'Adm. No.' }, { key: 'name', label: 'Student' }, { key: 'class_name', label: 'Class' }, { key: 'section', label: 'Sec.' },
          { key: 'father_name', label: 'Father' }, { key: 'type', label: 'Type' }, { key: 'exit_date', label: 'Left on', type: 'date' }, { key: 'tc_no', label: 'TC No.' },
          { key: 'tc_date', label: 'TC Date', type: 'date' }, { key: 'fees_zero_from', label: 'Fees zero from' }],
        rows: rows.map(({ cs: _a, cn: _b, ...r }) => r), landscape: true,
      };
    },
  },
  {
    id: 'enquiry-conversion', group: 'Promotion & exits', name: 'Admission Enquiry Conversion',
    description: 'Enquiries received and how many became admissions, class-wise.',
    filters: [{ key: 'from', label: 'Enquiries from', type: 'date' }, { key: 'to', label: 'To', type: 'date' }],
    async run(c) {
      const to = date(c, 'to', today());
      const from = date(c, 'from', `${Number(to.slice(0, 4)) - (Number(to.slice(5, 7)) < 4 ? 1 : 0)}-04-01`);
      const rows = await many(c.db, `
        SELECT class_sought AS class_name, count(*)::int AS enquiries,
               count(*) FILTER (WHERE status = 'ADMITTED')::int AS admitted,
               count(*) FILTER (WHERE status IN ('NEW', 'FOLLOW_UP', 'VISITED'))::int AS open,
               count(*) FILTER (WHERE status = 'CLOSED')::int AS closed
          FROM admission_enquiries WHERE school_id = $1 AND enquiry_date BETWEEN $2 AND $3
         GROUP BY class_sought ORDER BY NULLIF(regexp_replace(class_sought, '\\D', '', 'g'), '')::int NULLS FIRST, class_sought`, [c.schoolId, from, to]);
      const withPct = rows.map((r) => ({ ...r, conversion: r.enquiries ? Math.round((1000 * r.admitted) / r.enquiries) / 10 : 0 }));
      const t = sumRow(rows, ['enquiries', 'admitted', 'open', 'closed'], { class_name: 'Total' });
      t.conversion = Number(t.enquiries) ? Math.round((1000 * Number(t.admitted)) / Number(t.enquiries)) / 10 : 0;
      return {
        title: 'Admission Enquiry Conversion', subtitle: [`${fmt(from)} to ${fmt(to)}`],
        columns: [{ key: 'class_name', label: 'Class sought' }, { key: 'enquiries', label: 'Enquiries', type: 'number' }, { key: 'admitted', label: 'Admitted', type: 'number' },
          { key: 'open', label: 'Still open', type: 'number' }, { key: 'closed', label: 'Closed', type: 'number' }, { key: 'conversion', label: 'Conversion', type: 'percent' }],
        rows: withPct, totals: t,
      };
    },
  },

  // ===== Attendance =====
  {
    id: 'attendance-register', group: 'Attendance', name: 'Monthly Attendance Register',
    description: 'Day-wise P / A of a class for one month, with totals.',
    filters: [SESSION, { ...CLASS, required: true }, SECTION, { key: 'month', label: 'Month', type: 'month', required: true }],
    async run(c) {
      const y = await session(c); const cs = await classSec(c, true);
      const month = /^\d{4}-\d{2}$/.test(c.p.month ?? '') ? c.p.month : today().slice(0, 7);
      const first = `${month}-01`;
      const days = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
      const students = await many(c.db, `${baseQuery(["status = 'Studying' OR status <> 'Studying'"])}
        SELECT student_id, adm_no, name, roll_no, section FROM f ORDER BY section NULLS FIRST, NULLIF(regexp_replace(COALESCE(roll_no, ''), '\\D', '', 'g'), '')::int NULLS LAST, name`,
      [c.schoolId, y.id, cs.classId, cs.sectionId]);
      const recs = await many(c.db, `
        SELECT student_id, EXTRACT(DAY FROM attendance_date)::int AS d, status FROM student_attendance_records
         WHERE school_id = $1 AND attendance_date >= $2::date AND attendance_date < ($2::date + interval '1 month') AND student_id = ANY($3::uuid[])`,
      [c.schoolId, first, students.map((s) => s.student_id)]);
      const map = new Map<string, Map<number, string>>();
      for (const r of recs) { if (!map.has(r.student_id)) map.set(r.student_id, new Map()); map.get(r.student_id)!.set(r.d, r.status === 'PRESENT' ? 'P' : 'A'); }
      const rows = students.map((s) => {
        const m = map.get(s.student_id) ?? new Map();
        const row: Record<string, unknown> = { roll_no: s.roll_no, name: s.name, section: s.section };
        let p = 0, a = 0;
        for (let d = 1; d <= days; d++) { const v = m.get(d) ?? ''; row[`d${d}`] = v; if (v === 'P') p++; if (v === 'A') a++; }
        row.present = p; row.absent = a; row.pct = p + a ? Math.round((1000 * p) / (p + a)) / 10 : null;
        return row;
      });
      const monthName = new Date(`${first}T00:00:00Z`).toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
      return {
        title: 'Monthly Attendance Register', subtitle: [cs.label, monthName, `Session ${y.label}`, `${rows.length} students`], landscape: true,
        columns: [{ key: 'roll_no', label: 'Roll' }, { key: 'name', label: 'Student' }, ...(cs.sectionId ? [] : [{ key: 'section', label: 'Sec.' }]),
          ...Array.from({ length: days }, (_, i) => ({ key: `d${i + 1}`, label: String(i + 1) })),
          { key: 'present', label: 'P', type: 'number' as const }, { key: 'absent', label: 'A', type: 'number' as const }, { key: 'pct', label: '%', type: 'percent' as const }],
        rows,
      };
    },
  },
  {
    id: 'attendance-summary', group: 'Attendance', name: 'Attendance Summary',
    description: 'Working days, present, absent and percentage of each student for a period.',
    filters: [SESSION, CLASS, SECTION, { key: 'from', label: 'From', type: 'date' }, { key: 'to', label: 'To', type: 'date' }, { key: 'below', label: 'Only below % (optional)', type: 'number', hint: 'e.g. 75 for low attendance' }],
    async run(c) {
      const y = await session(c); const cs = await classSec(c);
      const from = date(c, 'from', String(y.start_date).slice(0, 10)); const to = date(c, 'to', today());
      const below = c.p.below && Number.isFinite(Number(c.p.below)) ? Math.min(100, Math.max(0, Number(c.p.below))) : null;
      const rows = (await many(c.db, `${baseQuery(["status = 'Studying'"])}
        SELECT f.adm_no, f.name, f.class_name, f.section, f.roll_no,
               count(r.id)::int AS working, count(r.id) FILTER (WHERE r.status = 'PRESENT')::int AS present,
               count(r.id) FILTER (WHERE r.status = 'ABSENT')::int AS absent
          FROM f LEFT JOIN student_attendance_records r ON r.student_id = f.student_id AND r.attendance_date BETWEEN $5 AND $6
         GROUP BY f.student_id, f.adm_no, f.name, f.class_name, f.section, f.roll_no, f.class_sort, f.class_num
         ORDER BY f.class_sort NULLS LAST, f.class_num NULLS FIRST, f.class_name, f.section NULLS FIRST, f.name`, [c.schoolId, y.id, cs.classId, cs.sectionId, from, to]))
        .map((r) => ({ ...r, pct: r.working ? Math.round((1000 * r.present) / r.working) / 10 : null }))
        .filter((r) => below === null || (r.pct !== null && r.pct < below));
      return {
        title: below !== null ? `Low Attendance (below ${below}%)` : 'Attendance Summary',
        subtitle: [`${fmt(from)} to ${fmt(to)}`, cs.label, `Session ${y.label}`, `${rows.length} students`],
        columns: [{ key: 'adm_no', label: 'Adm. No.' }, { key: 'name', label: 'Student' }, { key: 'class_name', label: 'Class' }, { key: 'section', label: 'Sec.' },
          { key: 'roll_no', label: 'Roll' }, { key: 'working', label: 'Working days', type: 'number' }, { key: 'present', label: 'Present', type: 'number' },
          { key: 'absent', label: 'Absent', type: 'number' }, { key: 'pct', label: 'Attendance', type: 'percent' }], rows,
      };
    },
  },
];

// Low attendance: the summary with a threshold (default 75%)
{
  const summary = REPORTS.find((r) => r.id === 'attendance-summary')!;
  REPORTS.push({
    ...summary, id: 'low-attendance', name: 'Low Attendance',
    description: 'Students whose attendance is below a percentage for a period.',
    filters: summary.filters.map((f) => (f.key === 'below' ? { ...f, label: 'Below %', default: '75', hint: undefined } : f)),
    run: (c) => summary.run({ ...c, p: { ...c.p, below: c.p.below || '75' } }),
  });
}

export const REPORT_MAP = new Map(REPORTS.map((r) => [r.id, r]));
