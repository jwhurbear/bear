export const WEEKDAYS = ["월요일", "화요일", "수요일", "목요일", "금요일", "토요일", "일요일"];
export const WEEKDAYS_SHORT = ["월", "화", "수", "목", "금", "토", "일"];

export function pad(n) {
  return String(n).padStart(2, "0");
}

export function toISODate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseISODate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function startOfWeekMonday(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

export function weekdayIndex(date) {
  const day = date.getDay();
  return day === 0 ? 6 : day - 1;
}

export function minutesFromTime(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function timeFromMinutes(total) {
  const clamped = Math.max(0, Math.min(24 * 60, total));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  if (h === 24) return "24:00";
  return `${pad(h)}:${pad(m)}`;
}

export function formatTimeKo(hhmm) {
  if (hhmm === "24:00") return "밤 12:00";
  const mins = minutesFromTime(hhmm);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const half = h < 12 ? "오전" : "오후";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${half} ${hour12}:${pad(m)}` : `${half} ${hour12}시`;
}

export function formatRangeKo(start, end) {
  return `${formatTimeKo(start)} – ${formatTimeKo(end)}`;
}

export function formatClock(hhmm) {
  if (hhmm === "24:00") return "12:00";
  const mins = minutesFromTime(hhmm);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${hour12}:${pad(m)}` : `${hour12}:00`;
}

export function formatItemRange(item) {
  const start = formatClock(item.start);
  if (item.endUnknown) return `${start} – ?`;
  return `${start} – ${formatClock(item.end)}`;
}

export function monthLabel(date) {
  return `${date.getFullYear()}년 ${date.getMonth() + 1}월`;
}

export function weekLabel(monday) {
  const sunday = addDays(monday, 6);
  const sameMonth = monday.getMonth() === sunday.getMonth();
  if (sameMonth) {
    return `${monday.getFullYear()}년 ${monday.getMonth() + 1}월 ${monday.getDate()}일 – ${sunday.getDate()}일`;
  }
  return `${monday.getMonth() + 1}월 ${monday.getDate()}일 – ${sunday.getMonth() + 1}월 ${sunday.getDate()}일`;
}

export function sameDay(a, b) {
  return toISODate(a) === toISODate(b);
}

export function monthGrid(year, month) {
  const first = new Date(year, month, 1);
  const start = startOfWeekMonday(first);
  const cells = [];
  for (let i = 0; i < 42; i += 1) {
    cells.push(addDays(start, i));
  }
  return cells;
}
