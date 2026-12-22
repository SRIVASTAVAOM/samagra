export { btnPrimary, btnSecondary, card, errText, fmtDateTime, inputCls, Notice, NumberBox, td, th, time12 } from '../../timetable-generation/_components/shared';
export type { Msg } from '../../timetable-generation/_components/shared';

export type Room = { id: number; name: string; rows: number; lines: number; seats: number; blocked: string[] };
export type ClassRow = { id: string; name: string; students: number; sections: Array<{ id: string; name: string; students: number; noRoll: number }> };
export type Staff = { id: string; name: string; designation: string | null; teaches: boolean };
export type School = { year: { id: string; label: string }; today: string; classes: ClassRow[]; rooms: Room[]; staff: Staff[]; subjects: string[] };
export type Paper = { date: string; shift: number; class_id: string; section_id: string | null; subject: string };
export type Exam = {
  id: number; name: string; seat_mode: 'FIXED' | 'DAILY'; fill_mode: 'FEWEST' | 'SPREAD'; shifts: Array<{ name: string; start: string; end: string }>;
  room_ids: number[]; duty_per_room: number; duty_staff: string[]; papers: Paper[]; plans: Array<{ id: number; date: string | null; shift: number; made_at: string; seated: number }>;
};
export type SeatAt = { roomId: number; row: number; line: number; seat: number };
export type Sitter = { id: string; classId: string; sectionId: string | null; className: string; sectionName: string; roll: string | null; adm: string; name: string; father: string | null; seat: SeatAt | null; touching: boolean; fixed: boolean; dues: boolean };
export type Plan = { id: number; exam_id: number; date: string | null; shift: number; rooms: Room[]; students: Sitter[] };
export type Duties = { rooms: Array<{ date: string; shift: number; roomId: number; students: number }>; duties: Array<{ date: string; shift: number; room_id: number; place: number; staff_id: string | null }>; leaves: Array<{ staff_id: string; start_date: string; end_date: string }> };

export const capacity = (r: Pick<Room, 'rows' | 'lines' | 'seats' | 'blocked'>) => (r.rows * r.lines - r.blocked.length) * r.seats;
export const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' });
export const lineName = (line: number) => String.fromCharCode(64 + line);
const SIDE: Record<number, string[]> = { 1: [''], 2: ['-L', '-R'], 3: ['-L', '-M', '-R'] };
/** Line B, 3rd desk from the front, left seat = B3-L */
export const seatName = (room: Pick<Room, 'seats'> | undefined, s: SeatAt) => `${lineName(s.line)}${s.row}${SIDE[room?.seats ?? 1][s.seat - 1] ?? ''}`;
export const classLabel = (s: Pick<Sitter, 'className' | 'sectionName'>) => (s.sectionName ? `${s.className}-${s.sectionName}` : s.className);
export const hasPaper = (p: Paper, s: Pick<Sitter, 'classId' | 'sectionId'>) => p.class_id === s.classId && (!p.section_id || p.section_id === s.sectionId);
export const linkBtn = 'text-sm font-semibold text-[#0060e0] hover:underline cursor-pointer';
/** Light colours to tell classes apart on the room map */
export const TINTS = ['bg-sky-50 border-sky-200', 'bg-amber-50 border-amber-200', 'bg-emerald-50 border-emerald-200', 'bg-violet-50 border-violet-200', 'bg-orange-50 border-orange-200', 'bg-teal-50 border-teal-200', 'bg-pink-50 border-pink-200', 'bg-lime-50 border-lime-200'];
