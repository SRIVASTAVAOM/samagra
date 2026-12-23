import { capacity, conflictsOf, DutySlot, isSeat, makeDuties, makeSeating, Placed, Room, seatKey, Student } from '../src/modules/exam_sitting/seating';

const room = (id: number, rows: number, lines: number, seats: number, blocked: string[] = []): Room => ({ id, name: `R${id}`, rows, lines, seats, blocked });
const kids = (sizes: Record<string, number>): Student[] => Object.entries(sizes).flatMap(([c, n]) => Array.from({ length: n }, (_, i) => ({ id: `${c}-${i + 1}`, classId: c })));
function valid(rooms: Room[], students: Student[], placed: Placed[]) {
  const seats = new Set<string>(), who = new Set<string>();
  for (const p of placed) {
    expect(isSeat(rooms.find((r) => r.id === p.roomId)!, p)).toBe(true);
    expect(seats.has(seatKey(p))).toBe(false); expect(who.has(p.studentId)).toBe(false);
    seats.add(seatKey(p)); who.add(p.studentId);
  }
  return conflictsOf(rooms, placed, new Map(students.map((s) => [s.id, s.classId]))).size;
}

describe('exam seating', () => {
  test('a full school: everyone gets one seat and nobody has the same class beside, in front or behind', () => {
    const rooms = Array.from({ length: 32 }, (_, i) => room(i + 1, 7, 3, 2, i % 5 === 0 ? ['7-3'] : []));
    const students = kids({ VI: 466, VII: 150, VIII: 140, IX: 120, X: 130, XI: 145, XII: 140 });
    for (const fill of ['FEWEST', 'SPREAD'] as const) {
      const t = Date.now(), r = makeSeating(rooms, students, [], fill);
      expect(r.left).toEqual([]);
      expect(r.placed).toHaveLength(1291);
      expect(valid(rooms, students, r.placed)).toBe(0);
      expect(Date.now() - t).toBeLessThan(3000);
      expect(new Set(r.placed.map((p) => p.roomId)).size).toBe(fill === 'SPREAD' ? 32 : new Set(r.placed.map((p) => p.roomId)).size);
    }
  });

  test('FEWEST leaves rooms empty when they are not needed', () => {
    const rooms = [1, 2, 3, 4].map((i) => room(i, 5, 4, 2)), r = makeSeating(rooms, kids({ A: 30, B: 28 }));
    expect(new Set(r.placed.map((p) => p.roomId)).size).toBe(2);
  });

  test('one class alone is spaced out when there is room, and still seated when there is not', () => {
    const rooms = [room(1, 5, 4, 2)], a = kids({ A: 20 }), b = kids({ A: 36 });
    expect(valid(rooms, a, makeSeating(rooms, a).placed)).toBe(0);
    const r = makeSeating(rooms, b);
    expect(r.left).toEqual([]); expect(valid(rooms, b, r.placed)).toBeGreaterThan(0);
  });

  test('too few seats: the students left over are named', () => {
    const rooms = [room(1, 3, 2, 2, ['1-1'])], r = makeSeating(rooms, kids({ A: 8, B: 8 }));
    expect(capacity(rooms[0])).toBe(10); expect(r.placed).toHaveLength(10); expect(r.left).toHaveLength(6);
  });

  test('kept seats never change, and roll numbers run in order inside a room', () => {
    const rooms = [room(1, 5, 4, 2), room(2, 5, 4, 2)], students = kids({ A: 25, B: 25, C: 20 });
    const keep: Placed[] = [{ studentId: 'A-7', roomId: 1, row: 1, line: 1, seat: 1 }, { studentId: 'B-9', roomId: 2, row: 1, line: 4, seat: 2 }];
    const r = makeSeating(rooms, students, keep);
    for (const k of keep) expect(r.placed).toContainEqual(k);
    expect(valid(rooms, students, r.placed)).toBe(0);
    const c = r.placed.filter((p) => p.studentId.startsWith('C') && p.roomId === 1).map((p) => Number(p.studentId.split('-')[1]));
    expect(c).toEqual([...c].sort((x, y) => x - y));
  });

  test('200 random exams: no lost or doubled student; no touching classes when seats and mix allow it', () => {
    let z = 3; const rnd = (n: number) => (z = (z * 48271) % 2147483647) % n;
    let easy = 0;
    for (let t = 0; t < 200; t++) {
      const rooms = Array.from({ length: 1 + rnd(6) }, (_, i) => room(i + 1, 3 + rnd(6), 2 + rnd(4), 1 + rnd(3), rnd(3) ? [] : ['2-1']));
      const sizes: Record<string, number> = {}; for (let c = 0; c < 1 + rnd(6); c++) sizes[`K${c}`] = 1 + rnd(45);
      const s = kids(sizes), cap = rooms.reduce((n, r) => n + capacity(r), 0), r = makeSeating(rooms, s, [], rnd(2) ? 'FEWEST' : 'SPREAD', t + 1);
      expect(r.placed.length + r.left.length).toBe(s.length);
      expect(r.placed.length).toBe(Math.min(cap, s.length));
      const bad = valid(rooms, s, r.placed);
      if (Math.max(...Object.values(sizes)) <= cap * 0.4 && s.length <= cap * 0.9) { easy++; expect([t, bad]).toEqual([t, 0]); }
    }
    expect(easy).toBeGreaterThan(20);
  });

  test('duties are shared equally, never twice in a shift, never on leave', () => {
    const slots: DutySlot[] = [];
    for (const date of ['2027-02-01', '2027-02-02', '2027-02-03', '2027-02-04']) for (const shift of [1, 2]) for (let r = 1; r <= 5; r++) for (const place of [1, 2]) slots.push({ date, shift, roomId: r, place });
    const staff = Array.from({ length: 26 }, (_, i) => `T${i}`);
    const out = makeDuties(slots, staff, (x, d) => x === 'T0' && d === '2027-02-02');
    expect(out.every((d) => d.staffId)).toBe(true);
    expect(out.some((d) => d.staffId === 'T0' && d.date === '2027-02-02')).toBe(false);
    expect(new Set(out.map((d) => `${d.staffId}|${d.date}|${d.shift}`)).size).toBe(out.length);
    const n = staff.map((s) => out.filter((d) => d.staffId === s).length);
    expect(Math.max(...n) - Math.min(...n)).toBeLessThanOrEqual(1);
    expect(makeDuties(slots.slice(0, 10), ['T1'], () => false).filter((d) => d.staffId)).toHaveLength(1);
  });
});
