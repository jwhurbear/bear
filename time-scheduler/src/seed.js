export const TYPES = [
  { id: "prep", label: "준비", color: "#6b7280", bg: "#eef0f3" },
  { id: "academy", label: "학원", color: "#9a4d3a", bg: "#f6e4dc" },
  { id: "writing", label: "라이팅", color: "#8a5a2b", bg: "#f3e6d4" },
  { id: "meeting", label: "미탐", color: "#2f5f9a", bg: "#dce8f7" },
  { id: "class", label: "수업", color: "#3f6b4a", bg: "#dceadf" },
  { id: "event", label: "일정", color: "#7a3e8a", bg: "#f0e2f5" },
  { id: "other", label: "기타", color: "#4b5563", bg: "#e8eaee" },
];

// No longer offered for new items, but saved blocks of these types must keep rendering.
export const LEGACY_TYPES = [{ id: "coffee", label: "커피", color: "#6b4f3a", bg: "#efe6dc" }];

export function typeInfo(id) {
  return [...TYPES, ...LEGACY_TYPES].find((t) => t.id === id) || TYPES[TYPES.length - 1];
}

let seq = 0;
export function uid(prefix) {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq}`;
}

function block(weekday, start, end, title, type, notes = "", extra = {}) {
  return { id: uid("blk"), weekday, start, end, title, type, notes, ...extra };
}

export function morningBlocks(weekday) {
  return [
    block(weekday, "08:30", "09:00", "준비", "prep", "추정 시각: 사진에 시각이 없어 8시 줄의 아래쪽 절반에 맞췄습니다."),
    block(weekday, "09:00", "09:30", "줄넘기", "other", "추정 시각: 사진에 시각이 없어 9시 줄의 위쪽 절반에 맞췄습니다."),
  ];
}

export function saturdayBlock() {
  return block(5, "08:35", "13:00", "기파랑", "class", "차 8:35, 수업 9:30 ~ 1:00");
}

export function reviewBlock(weekday) {
  return block(
    weekday,
    "17:05",
    "20:00",
    "리뷰",
    "academy",
    "사진: 리뷰 5:05 ~ ?. 끝나는 시각은 적혀 있지 않습니다. 추정 시각: 학원 칸의 아래쪽 선이 7시 줄 끝에 닿아 8:00까지 그렸습니다.",
    { endUnknown: true },
  );
}

export function seedBlocks() {
  const items = [];
  for (let weekday = 0; weekday < 5; weekday += 1) items.push(...morningBlocks(weekday));
  for (const weekday of [1, 3]) {
    items.push(
      block(weekday, "15:05", "17:05", "킴스어학원", "academy", "사진: 수업 = 3:05 ~ 5:05"),
      reviewBlock(weekday),
    );
  }
  items.push(block(2, "15:25", "16:00", "라이팅", "writing", "사진: 라이팅 = 3:25 ~ 4:00"));
  for (const weekday of [0, 2, 4]) {
    items.push(block(weekday, "16:48", "19:35", "미탐", "meeting", "셔틀 4:48, 수업 5:15 ~ 7:35"));
  }
  items.push(saturdayBlock());
  return items;
}

export const SEED_REVISION = 3;

export function emptyStore() {
  return {
    version: 1,
    seedRevision: SEED_REVISION,
    blocks: seedBlocks(),
    events: [],
  };
}
