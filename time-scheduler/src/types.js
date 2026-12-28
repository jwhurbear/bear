export const TYPES = [
  { id: "academy", label: "학원", color: "#9a4d3a", bg: "#f6e4dc" },
  { id: "class", label: "수업", color: "#3f6b4a", bg: "#dceadf" },
  { id: "event", label: "일정", color: "#7a3e8a", bg: "#f0e2f5" },
  { id: "other", label: "기타", color: "#4b5563", bg: "#e8eaee" },
];

let seq = 0;
export function uid(prefix) {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq}`;
}
