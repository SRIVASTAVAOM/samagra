/**
 * Reads a timetable made in aSc Timetables so its workload can be used in Timetable Generation.
 *
 *   .roz  aSc's own file (versions that start with "ASCTT", about 2010 onward). The layout is not
 *         published, so every file is checked after reading and refused when it does not add up.
 *   .xml  aSc menu File > Export > aSc Timetables XML. Documented, so it is the safe choice.
 *
 * Nothing is uploaded: the file is read in the browser. No imports, so it can be tested alone.
 */
export interface AscSlot { day: number; period: number }
export interface AscLesson {
  classes: number[];
  parts: Array<{ subject: number; teacher: number | null; room: number | null }>;
  perWeek: number;
  doubles: number;
  slots: Array<AscSlot & { size: 1 | 2 }>;
}
export interface AscData {
  classes: string[]; teachers: string[]; subjects: string[]; rooms: string[];
  /** Class number -> teacher number (XML only) */
  classTeachers: Record<number, number>;
  periods: number; days: number;
  lessons: AscLesson[];
  warnings: string[];
}
interface RawLesson { subject: number; teachers: number[]; rooms: number[]; groups: Array<{ cls: number; part: string }>; perCard: number; count: number; slots: Array<{ day: number; period: number }> }

const NOT_READABLE = 'This .roz file could not be read safely. In aSc choose File > Export > aSc Timetables XML and import that file.';

/** Lessons of half classes that run at the same time become one lesson with several parts. */
function finish(raw: RawLesson[], d: Omit<AscData, 'lessons' | 'warnings'>): AscData {
  const warnings: string[] = [], lessons: AscLesson[] = [];
  const joined = new Map<string, { l: AscLesson; used: Set<string> }>();
  let noTeacher = 0, loose = 0;
  for (const r of raw) {
    const classes = [...new Set(r.groups.map((g) => g.cls))].sort((a, b) => a - b);
    const total = r.count || r.slots.length * r.perCard;
    if (!classes.length || !total) continue;
    const size: 1 | 2 = r.perCard >= 2 ? 2 : 1;
    const slots = r.slots.map((s) => ({ ...s, size })).sort((a, b) => a.day - b.day || a.period - b.period);
    const teachers: Array<number | null> = r.teachers.length ? [...new Set(r.teachers)] : [null];
    if (!r.teachers.length) noTeacher++;
    const parts = teachers.map((teacher, i) => ({ subject: r.subject, teacher, room: r.rooms[i] ?? r.rooms[0] ?? null }));
    const lesson: AscLesson = { classes, parts, perWeek: total, doubles: size === 2 ? Math.floor(total / 2) : 0, slots };
    if (r.groups.every((g) => g.part === '')) { lessons.push(lesson); continue; }
    const key = `${classes.join()}|${total}|${size}|${slots.map((s) => `${s.day}-${s.period}`).join()}`;
    const mine = r.groups.map((g) => `${g.cls}:${g.part}`);
    const same = slots.length ? joined.get(key) : undefined;
    if (same && !mine.some((g) => same.used.has(g))) { same.l.parts.push(...parts); mine.forEach((g) => same.used.add(g)); continue; }
    if (!slots.length) loose++;
    lessons.push(lesson);
    joined.set(key, { l: lesson, used: new Set(mine) });
  }
  if (noTeacher) warnings.push(`${noTeacher} lessons have no teacher in aSc. Choose one in Workload.`);
  if (loose) warnings.push(`${loose} half-class lessons are not placed in aSc, so subjects that run together could not be joined. Join them in Workload.`);
  return { ...d, lessons, warnings };
}

export function parseAscRoz(b: Uint8Array): AscData {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u = (o: number) => (o >= 0 && o + 4 <= b.length ? v.getUint32(o, true) : -1);
  const head = Array.from(b.subarray(0, 16), (c) => String.fromCharCode(c)).join('');
  if (!head.includes('ASCTT')) throw new Error(NOT_READABLE);
  const text = new TextDecoder('windows-1252');
  const str = (o: number): string | null => {
    const n = b[o];
    if (!n || n > 120 || o + 1 + n > b.length) return null;
    const x = b.subarray(o + 1, o + 1 + n);
    return x.some((c) => c < 32) ? null : text.decode(x);
  };

  // Named things (teacher 1, subject 2, room 3, class = marked CLASSTT) are saved one after the other, in id order
  const subjects: string[] = [], teachers: string[] = [], rooms: string[] = [], classes: string[] = [];
  const groupOf = new Map<number, { cls: number; part: string }>();
  for (let q = 40; q < b.length - 60; q++) {
    if (b[q] !== 2 || b[q + 9] !== 0 || b[q + 10] !== 1 || b[q + 11] !== 0 || u(q + 20) !== 0) continue;
    const name = str(q + 24);
    if (!name) continue;
    if (name === 'CLASSTT') {
      const cn = str(q + 32);
      if (!cn) continue;
      let o = q + 33 + b[q + 32];
      o += 1 + b[o]; // short name
      o += 1 + b[o]; // one more text, mostly empty
      const n = u(o + 4);
      if (n < 1 || n > 200) throw new Error(NOT_READABLE);
      for (let k = 0; k < n; k++) groupOf.set(u(o + 8 + k * 4), { cls: classes.length, part: k === 0 ? '' : String(k) });
      classes.push(cn);
      continue;
    }
    const coloured = b[q - 10] === 5 && b[q - 9] === 35;
    const id = coloured ? u(q - 27) : u(q - 20), one = coloured ? u(q - 22) : u(q - 15), type = coloured ? u(q - 18) : u(q - 11);
    const list = one === 1 ? (type === 1 ? teachers : type === 2 ? subjects : type === 3 ? rooms : null) : null;
    if (list && (id === list.length || (coloured && list.length === 0))) list.push(name);
  }
  if (!subjects.length || !teachers.length || !classes.length) throw new Error(NOT_READABLE);

  const heads: number[] = [];
  for (let i = 0; i < b.length - 60; i++) if (b[i + 20] === 2 && b[i + 4] === 0 && u(i + 5) === 1 && u(i + 9) === 7 && u(i + 13) === 0 && u(i) === heads.length) heads.push(i);
  const raw: RawLesson[] = [];
  for (let k = 0; k < heads.length; k++) {
    const i = heads[k], end = Math.min(heads[k + 1] ?? i + 400, i + 400);
    let found: RawLesson | null = null;
    for (let o = Math.min(end - 20, i + 100); o > i + 44 && !found; o--) {
      const s = u(o), ng = u(o + 4);
      if (s < 0 || s >= subjects.length || ng < 1 || ng > 60) continue;
      let q = o + 8;
      const groups: number[] = [], tea: number[] = [], rm: number[] = [];
      for (let g = 0; g < ng; g++, q += 4) groups.push(u(q));
      if (groups.some((g) => !groupOf.has(g))) continue;
      const nt = u(q); q += 4;
      if (nt < 0 || nt > 30) continue;
      for (let t = 0; t < nt; t++, q += 4) tea.push(u(q));
      if (tea.some((t) => t < 0 || t >= teachers.length)) continue;
      const nr = u(q); q += 4;
      if (nr < 1 || nr > 40) continue;
      for (let r = 0; r < nr; r++, q += 4) rm.push(u(q));
      if (q > end || rm.some((r) => r < 0 || (r >= rooms.length && (r < 10000 || r > 10010)))) continue;
      found = { subject: s, teachers: tea, rooms: nr === 1 ? rm.filter((r) => r < rooms.length) : [], groups: groups.map((g) => groupOf.get(g)!), perCard: 1, count: 0, slots: [] };
    }
    if (!found) throw new Error(NOT_READABLE);
    raw.push(found);
  }
  if (!raw.length) throw new Error(NOT_READABLE);

  let cards = 0, maxP = 0, maxD = 0;
  for (let o = heads[heads.length - 1] + 60; o < b.length - 40; o++) {
    if (u(o + 8) !== 0xffffffff || u(o) >= raw.length || u(o + 16) !== 0 || u(o + 20) !== 0 || b[o + 32] !== 0 || u(o + 33) !== 0xffffffff) continue;
    const period = u(o + 12), mask = u(o + 24), day = Math.log2(mask) + 1;
    if (period < 1 || period > 20 || !Number.isInteger(day) || day > 7) continue;
    raw[u(o)].slots.push({ day, period });
    cards++; maxP = Math.max(maxP, period); maxD = Math.max(maxD, day);
    o += 59;
  }
  // Does it add up? A teacher in two places would mean the file was misread.
  const seen = new Map<string, number>();
  let clash = 0;
  raw.forEach((r, i) => { for (const s of r.slots) for (const t of new Set(r.teachers)) { const k = `${t}@${s.day}-${s.period}`; if (seen.has(k) && seen.get(k) !== i) clash++; seen.set(k, i); } });
  if (!cards || clash > cards * 0.02) throw new Error(NOT_READABLE);
  const out = finish(raw, { classes, teachers, subjects, rooms, classTeachers: {}, periods: maxP, days: maxD });
  const without = raw.filter((r) => !r.slots.length).length;
  if (without) out.warnings.push(`${without} lessons are not placed in the aSc timetable, so their periods are unknown and they were left out.`);
  return out;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? m);

export function parseAscXml(xml: string): AscData {
  const rows = (tag: string) => [...xml.matchAll(new RegExp(`<${tag}\\s([^>]*?)/?>`, 'gi'))].map((m) => {
    const a: Record<string, string> = {};
    for (const x of m[1].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[x[1].toLowerCase()] = decode(x[2] ?? x[3] ?? '');
    return a;
  });
  const subs = rows('subject'), teas = rows('teacher'), clss = rows('class'), rms = rows('classroom'), grps = rows('group'), less = rows('lesson'), cards = rows('card');
  if (!less.length || !clss.length || !subs.length) throw new Error('This is not an aSc Timetables XML file with classes, subjects and lessons.');
  const idx = (list: Array<Record<string, string>>) => new Map(list.map((x, i) => [x.id, i]));
  const si = idx(subs), ti = idx(teas), ci = idx(clss), ri = idx(rms);
  const ids = (s?: string) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const group = new Map(grps.map((g) => [g.id, { cls: ci.get(g.classid) ?? -1, part: g.entireclass === '1' ? '' : g.id }]));
  const slotsOf = new Map<string, Array<{ day: number; period: number }>>();
  let maxP = 0, maxD = 0;
  for (const c of cards) {
    const period = Number(c.period), day = (c.days ?? '').indexOf('1') + 1 || Number(c.day ?? 0) + 1;
    if (!(period > 0) || day < 1) continue;
    if (!slotsOf.has(c.lessonid)) slotsOf.set(c.lessonid, []);
    slotsOf.get(c.lessonid)!.push({ day, period });
    maxP = Math.max(maxP, period); maxD = Math.max(maxD, day);
  }
  const raw: RawLesson[] = [];
  let skipped = 0;
  for (const l of less) {
    const subject = si.get(l.subjectid);
    const g = ids(l.groupids).map((x) => group.get(x)).filter((x): x is { cls: number; part: string } => !!x && x.cls >= 0);
    const groups = g.length ? g : ids(l.classids).map((x) => ci.get(x)).filter((x): x is number => x !== undefined).map((cls) => ({ cls, part: '' }));
    if (subject === undefined || !groups.length) { skipped++; continue; }
    const perCard = Math.max(1, Math.round(Number(l.periodspercard) || 1));
    raw.push({
      subject, groups, perCard: Math.min(2, perCard), count: Math.round(Number(l.periodsperweek) || 0),
      teachers: ids(l.teacherids).map((x) => ti.get(x)).filter((x): x is number => x !== undefined),
      rooms: ids(l.classroomids).length === 1 ? ids(l.classroomids).map((x) => ri.get(x)).filter((x): x is number => x !== undefined) : [],
      slots: slotsOf.get(l.id) ?? [],
    });
  }
  const nm = (x: Record<string, string>) => x.name || [x.firstname, x.lastname].filter(Boolean).join(' ') || x.short || '';
  const classTeachers: Record<number, number> = {};
  clss.forEach((c, i) => { const t = ti.get(ids(c.teacherid ?? c.teacherids)[0] ?? ''); if (t !== undefined) classTeachers[i] = t; });
  const out = finish(raw, { classes: clss.map(nm), teachers: teas.map(nm), subjects: subs.map(nm), rooms: rms.map(nm), classTeachers, periods: Math.max(maxP, rows('period').length), days: maxD || 6 });
  if (skipped) out.warnings.push(`${skipped} lessons without a subject or class were left out.`);
  return out;
}

export async function readAscFile(file: File): Promise<AscData> {
  const b = new Uint8Array(await file.arrayBuffer());
  if (b[0] === 0x50 && b[1] === 0x4b) throw new Error('This is a zip file. Unzip it first and choose the .roz or .xml file inside.');
  if (/\.xml$/i.test(file.name) || b[0] === 0x3c || (b[0] === 0xef && b[3] === 0x3c)) {
    const first = new TextDecoder('latin1').decode(b.subarray(0, 200));
    const enc = /encoding=["']([\w-]+)/i.exec(first)?.[1] ?? 'utf-8';
    let dec: TextDecoder;
    try { dec = new TextDecoder(enc); } catch { dec = new TextDecoder('utf-8'); }
    return parseAscXml(dec.decode(b));
  }
  return parseAscRoz(b);
}

/** 'Ms. Neetu  Tyagi' and 'neetu tyagi' are the same name; 'VI - A' and 'VI-A' the same class. */
export const sameKey = (s: string) => s.toLowerCase().replace(/\b(mr|mrs|ms|miss|dr|sir|madam|mam)\b\.?/g, '').replace(/[^a-z0-9\u0900-\u097f]+/g, '');
