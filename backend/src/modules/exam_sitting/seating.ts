/**
 * Exam Sitting Arrangement: who sits where, and who is on duty. No database here, so it can be tested alone.
 *
 * A room is a grid: rows from the front to the back, lines of desks from left to right, 1 to 3 seats on a desk.
 * Two seats are neighbours when they are side by side in a row, or one behind the other.
 */
export interface Room { id: number; name: string; rows: number; lines: number; seats: number; blocked: string[] /* "row-line" */ }
export interface Seat { roomId: number; row: number; line: number; seat: number }
export interface Student { id: string; classId: string }
export interface Placed extends Seat { studentId: string }
export type Fill = 'FEWEST' | 'SPREAD';

export const seatKey = (s: Seat) => `${s.roomId}|${s.row}|${s.line}|${s.seat}`;
export const isSeat = (r: Room, s: Seat) => s.row >= 1 && s.row <= r.rows && s.line >= 1 && s.line <= r.lines && s.seat >= 1 && s.seat <= r.seats && !r.blocked.includes(`${s.row}-${s.line}`);

/** Every usable seat, line by line from the front, so roll numbers run down a line. */
export function seatsOf(r: Room): Seat[] {
  const out: Seat[] = [], off = new Set(r.blocked);
  for (let line = 1; line <= r.lines; line++) for (let seat = 1; seat <= r.seats; seat++) for (let row = 1; row <= r.rows; row++)
    if (!off.has(`${row}-${line}`)) out.push({ roomId: r.id, row, line, seat });
  return out;
}
export const capacity = (r: Room) => seatsOf(r).length;

/** For every seat of seatsOf(r), the places of its neighbours in the same list. */
export function neighboursOf(r: Room): number[][] {
  const list = seatsOf(r), at = new Map<string, number>(), x = (s: Seat) => (s.line - 1) * r.seats + s.seat;
  list.forEach((s, i) => at.set(`${s.row}|${x(s)}`, i));
  return list.map((s) => [[0, 1], [0, -1], [1, 0], [-1, 0]].map(([dr, dx]) => at.get(`${s.row + dr}|${x(s) + dx}`)).filter((i): i is number => i !== undefined));
}

/** Students who sit next to someone of their own class. */
export function conflictsOf(rooms: Room[], placed: Placed[], classOf: Map<string, string>): Set<string> {
  const bad = new Set<string>(), who = new Map(placed.map((p) => [seatKey(p), p.studentId]));
  for (const r of rooms) {
    const list = seatsOf(r), near = neighboursOf(r);
    list.forEach((s, i) => {
      const a = who.get(seatKey(s));
      if (a) for (const j of near[i]) { const b = who.get(seatKey(list[j])); if (b && classOf.get(a) === classOf.get(b)) bad.add(a); }
    });
  }
  return bad;
}

/**
 * Seats all students (they must come in roll number order within a class).
 * `kept` are seats that must not change. Throws nothing: students without a seat come back in `left`.
 */
export function makeSeating(rooms: Room[], students: Student[], kept: Placed[] = [], fill: Fill = 'FEWEST', seed = 11): { placed: Placed[]; left: string[] } {
  let z = seed;
  const rnd = (n: number) => (z = (z * 48271) % 2147483647) % n;
  const byRoom = new Map(rooms.map((r) => [r.id, r]));
  const known = new Map(students.map((s) => [s.id, s.classId]));
  const taken = new Map<string, string>();
  const keep = kept.filter((k) => { const r = byRoom.get(k.roomId); if (!known.has(k.studentId) || !r || !isSeat(r, k) || taken.has(seatKey(k))) return false; taken.set(seatKey(k), k.studentId); return true; });
  const fixed = new Set(keep.map((k) => k.studentId));
  const queue = new Map<string, string[]>();
  for (const s of students) if (!fixed.has(s.id)) { if (!queue.has(s.classId)) queue.set(s.classId, []); queue.get(s.classId)!.push(s.id); }
  let todo = [...queue.values()].reduce((n, q) => n + q.length, 0);

  // How many of each class go to each room: at most half the room per class, largest remaining class first
  const plan = rooms.map((room) => {
    const seats = seatsOf(room), counts = new Map<string, number>();
    let used = 0;
    for (const s of seats) { const id = taken.get(seatKey(s)); if (id) { used++; const c = known.get(id)!; counts.set(c, (counts.get(c) ?? 0) + 1); } }
    return { room, seats, counts, free: seats.length - used, give: new Map<string, number>() };
  });
  const remaining = new Map([...queue].map(([c, q]) => [c, q.length]));
  const totalFree = plan.reduce((n, p) => n + p.free, 0);
  const deal = (p: (typeof plan)[number], want: number, cap: number) => {
    let n = Math.min(want, p.free);
    // Two or three large classes share a room, so that each keeps long runs of roll numbers
    while (n > 0) {
      const open = [...remaining].filter(([c, k]) => k > 0 && cap - (p.counts.get(c) ?? 0) > 0).sort((a, b) => b[1] - a[1]);
      if (!open.length) break;
      const [c, k] = open[0];
      const fair = open.length > 1 ? Math.ceil(Math.min(want, p.free + 0) / Math.min(open.length, 3)) : n;
      const x = Math.max(1, Math.min(n, k, cap - (p.counts.get(c) ?? 0), Math.max(fair, open.length === 2 ? Math.ceil(n / 2) : 0)));
      remaining.set(c, k - x); p.counts.set(c, (p.counts.get(c) ?? 0) + x); p.give.set(c, (p.give.get(c) ?? 0) + x);
      p.free -= x; n -= x; todo -= x;
    }
  };
  const target = fill === 'SPREAD' && totalFree ? Math.min(1, todo / totalFree) : 1;
  for (const p of plan) deal(p, Math.ceil(p.free * target), Math.ceil(p.seats.length / 2));
  for (const p of plan) if (todo > 0) deal(p, p.free, Math.ceil(p.seats.length / 2));
  for (const p of plan) if (todo > 0) deal(p, p.free, p.seats.length); // no other way: same classes will touch

  const placed: Placed[] = [...keep];
  for (const p of plan) {
    if (!p.give.size) continue;
    const { seats, room } = p, near = neighboursOf(room);
    const cls: string[] = seats.map((s) => { const id = taken.get(seatKey(s)); return id ? known.get(id)! : ''; });
    const locked = cls.map((c) => c !== '');
    // Start from a chess board: the largest class on one colour, the others follow
    const colour = (s: Seat) => (s.row + (s.line - 1) * room.seats + s.seat) % 2;
    const order = seats.map((_, i) => i).filter((i) => !locked[i]).sort((a, b) => colour(seats[a]) - colour(seats[b]) || a - b);
    const labels = [...p.give].sort((a, b) => b[1] - a[1]).flatMap(([c, n]) => Array<string>(n).fill(c));
    labels.forEach((c, k) => { cls[order[k]] = c; });
    const cost = (i: number) => (cls[i] ? near[i].reduce((n, j) => n + (cls[j] === cls[i] ? 1 : 0), 0) : 0);
    // Then exchange seats while that lowers the number of same-class neighbours
    const open = seats.map((_, i) => i).filter((i) => !locked[i]);
    for (let round = 0; round < 60; round++) {
      const bad = seats.map((_, i) => i).filter((i) => cost(i) > 0);
      if (!bad.length) break;
      for (const b of bad) {
        const i = locked[b] ? near[b].find((j) => !locked[j] && cls[j] === cls[b]) ?? -1 : b;
        if (i < 0 || !cost(i)) continue;
        let best = -1, gain = rnd(4) === 0 ? -1 : 0; // now and then a sideways step
        const from = rnd(open.length);
        for (let q = 0; q < open.length; q++) {
          const j = open[(from + q) % open.length];
          if (cls[j] === cls[i]) continue;
          const local = () => { const set = new Set([i, j, ...near[i], ...near[j]]); let n = 0; for (const k of set) n += cost(k); return n; };
          const before = local(); [cls[i], cls[j]] = [cls[j], cls[i]];
          const g = before - local(); [cls[i], cls[j]] = [cls[j], cls[i]];
          if (g > gain) { gain = g; best = j; }
        }
        if (best >= 0) [cls[i], cls[best]] = [cls[best], cls[i]];
      }
    }
    seats.forEach((s, i) => { if (!locked[i] && cls[i]) placed.push({ ...s, studentId: queue.get(cls[i])!.shift()! }); });
  }
  return { placed, left: [...queue.values()].flat() };
}

export interface DutySlot { date: string; shift: number; roomId: number; place: number }
/** Shares the duties equally; nobody twice in one shift, two shifts on one day only when needed. */
export function makeDuties(slots: DutySlot[], staff: string[], away: (staffId: string, date: string) => boolean): Array<DutySlot & { staffId: string | null }> {
  const total = new Map(staff.map((s) => [s, 0])), day = new Map<string, number>(), inShift = new Set<string>(), room = new Map<string, number>();
  const rank = new Map(staff.map((s, i) => [s, i]));
  return [...slots].sort((a, b) => a.date.localeCompare(b.date) || a.shift - b.shift || a.place - b.place || a.roomId - b.roomId).map((s) => {
    const free = staff.filter((x) => !away(x, s.date) && !inShift.has(`${x}|${s.date}|${s.shift}`));
    free.sort((a, b) => (day.get(`${a}|${s.date}`) ?? 0) - (day.get(`${b}|${s.date}`) ?? 0) || total.get(a)! - total.get(b)!
      || (room.get(`${a}|${s.roomId}`) ?? 0) - (room.get(`${b}|${s.roomId}`) ?? 0) || rank.get(a)! - rank.get(b)!);
    const x = free[0] ?? null;
    if (x) {
      total.set(x, total.get(x)! + 1); inShift.add(`${x}|${s.date}|${s.shift}`);
      day.set(`${x}|${s.date}`, (day.get(`${x}|${s.date}`) ?? 0) + 1); room.set(`${x}|${s.roomId}`, (room.get(`${x}|${s.roomId}`) ?? 0) + 1);
    }
    return { ...s, staffId: x };
  });
}
