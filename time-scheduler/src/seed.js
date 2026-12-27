export const TYPES = [
  { id: "prep", label: "준비", color: "#6b7280", bg: "#eef0f3" },
  { id: "academy", label: "학원", color: "#9a4d3a", bg: "#f6e4dc" },
  { id: "writing", label: "라이팅", color: "#8a5a2b", bg: "#f3e6d4" },
  { id: "meeting", label: "미탐", color: "#2f5f9a", bg: "#dce8f7" },
  { id: "coffee", label: "커피", color: "#6b4f3a", bg: "#efe6dc" },
  { id: "class", label: "수업", color: "#3f6b4a", bg: "#dceadf" },
  { id: "event", label: "일정", color: "#7a3e8a", bg: "#f0e2f5" },
  { id: "other", label: "기타", color: "#4b5563", bg: "#e8eaee" },
];

export function typeInfo(id) {
  return TYPES.find((t) => t.id === id) || TYPES[TYPES.length - 1];
}

let seq = 0;
export function uid(prefix) {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq}`;
}

function block(weekday, start, end, title, type, notes = "", extra = {}) {
  return { id: uid("blk"), weekday, start, end, title, type, notes, ...extra };
}

export function seedBlocks() {
  const items = [];
  for (let weekday = 0; weekday < 5; weekday += 1) {
    items.push(block(weekday, "08:00", "09:00", "준비하기", "prep"));
  }

  items.push(
    block(5, "08:35", "09:30", "커피타임", "coffee", "사진: 차 = 8:35. 끝나는 시각은 적혀 있지 않아 수업 시작 전으로 두었습니다."),
    block(5, "09:30", "13:00", "수업", "class", "사진: 수업 = 9:30 ~ 1:00"),
  );

  items.push(
    block(1, "15:05", "17:05", "킴스어학원", "academy", "사진: 수업 = 3:05 ~ 5:05. 학원 이름 첫 글자는 킴/김으로 읽힐 수 있습니다."),
    block(
      1,
      "17:05",
      "20:00",
      "리뷰",
      "academy",
      "사진: 리뷰 5:05 ~ ?. 끝나는 시각은 읽을 수 없습니다. 그린 학원 칸이 5:05 아래로 이어져 그 칸의 아래쪽까지 두었습니다.",
      { endUnknown: true },
    ),
    block(3, "15:05", "17:05", "킴스어학원", "academy", "사진: 수업 = 3:05 ~ 5:05. 학원 이름 첫 글자는 킴/김으로 읽힐 수 있습니다."),
    block(
      3,
      "17:05",
      "20:00",
      "리뷰",
      "academy",
      "사진: 리뷰 5:05 ~ ?. 끝나는 시각은 읽을 수 없습니다. 그린 학원 칸이 5:05 아래로 이어져 그 칸의 아래쪽까지 두었습니다.",
      { endUnknown: true },
    ),
    block(2, "15:25", "16:00", "라이팅", "writing", "사진: 라이팅 = 3:25 ~ 4:00"),
  );

  for (const weekday of [0, 2, 4]) {
    items.push(
      block(
        weekday,
        "16:48",
        "19:35",
        "미탐",
        "meeting",
        "셔틀 4:48, 수업 5:15 ~ 7:35",
      ),
    );
  }

  return items;
}

export const SEED_REVISION = 2;

export function emptyStore() {
  return {
    version: 1,
    seedRevision: SEED_REVISION,
    blocks: seedBlocks(),
    events: [],
  };
}

export function migrateStore(store) {
  if (store.seedRevision >= SEED_REVISION) return store;
  const blocks = store.blocks.map((item) => {
    if (item.title === "리뷰" && item.start === "17:05" && (item.end === "18:00" || item.end === "18:05")) {
      return {
        ...item,
        end: "20:00",
        endUnknown: true,
        notes: "사진: 리뷰 5:05 ~ ?. 끝나는 시각은 읽을 수 없습니다. 그린 학원 칸이 5:05 아래로 이어져 그 칸의 아래쪽까지 두었습니다.",
      };
    }
    if (item.title === "미탐" && typeof item.notes === "string" && item.notes.includes("미팅")) {
      return { ...item, notes: "셔틀 4:48, 수업 5:15 ~ 7:35" };
    }
    return item;
  });
  return { ...store, seedRevision: SEED_REVISION, blocks };
}
