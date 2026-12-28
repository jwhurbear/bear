import { uid } from "../src/types.js";
import { SEED_REVISION, morningBlocks, reviewBlock, saturdayBlock, seedBlocks } from "./seed.mjs";

const REVIEW_NOTE_2 =
  "사진: 리뷰 5:05 ~ ?. 끝나는 시각은 읽을 수 없습니다. 그린 학원 칸이 5:05 아래로 이어져 그 칸의 아래쪽까지 두었습니다.";
const KIMS_NOTE_2 = "사진: 수업 = 3:05 ~ 5:05. 학원 이름 첫 글자는 킴/김으로 읽힐 수 있습니다.";

function old(weekday, start, end, title, type, notes = "", endUnknown = false) {
  return { weekday, start, end, title, type, notes, endUnknown };
}

const COFFEE = old(5, "08:35", "09:30", "커피타임", "coffee", "사진: 차 = 8:35. 끝나는 시각은 적혀 있지 않아 수업 시작 전으로 두었습니다.");
const SATURDAY_CLASS = old(5, "09:30", "13:00", "수업", "class", "사진: 수업 = 9:30 ~ 1:00");
const PREP = [0, 1, 2, 3, 4].map((day) => old(day, "08:00", "09:00", "준비하기", "prep"));
const KIMS = [1, 3].map((day) => old(day, "15:05", "17:05", "킴스어학원", "academy", KIMS_NOTE_2));
const REVIEW_1 = [1, 3].map((day) =>
  old(day, "17:05", "18:00", "리뷰", "academy", "사진: 리뷰 5:05 ~ ?. 끝나는 시각이 없어 1시간으로 두었습니다."),
);
const REVIEW_2 = [1, 3].map((day) => old(day, "17:05", "20:00", "리뷰", "academy", REVIEW_NOTE_2, true));
const WRITING = old(2, "15:25", "16:00", "라이팅", "writing", "사진: 라이팅 = 3:25 ~ 4:00");
const MITAM_1 = [0, 2, 4].map((day) =>
  old(day, "16:48", "19:35", "미탐", "meeting", "사진: 셔틀 = 4:48, 수업 = 5:15 ~ 7:35. 제목은 미탐으로 읽히며 미팅일 수도 있습니다."),
);
const MITAM_2 = [0, 2, 4].map((day) => old(day, "16:48", "19:35", "미탐", "meeting", "셔틀 4:48, 수업 5:15 ~ 7:35"));

const COMMON = [...PREP, COFFEE, SATURDAY_CLASS, ...KIMS, WRITING];
const OLD_SEEDS = [
  [...COMMON, ...REVIEW_1, ...MITAM_1],
  [...COMMON, ...REVIEW_2, ...MITAM_2],
];

export function blockKey(item) {
  return JSON.stringify([
    item.weekday,
    item.start,
    item.end,
    item.title,
    item.type,
    item.notes || "",
    Boolean(item.endUnknown),
  ]);
}

const keys = (items) => new Set(items.map(blockKey));
const PREP_KEYS = keys(PREP);
const KIMS_KEYS = keys(KIMS);
const REVIEW_KEYS = keys([...REVIEW_1, ...REVIEW_2]);
const MITAM_KEYS = keys(MITAM_1);
const COFFEE_KEY = blockKey(COFFEE);
const CLASS_KEY = blockKey(SATURDAY_CLASS);
const SEED_KEYS = [...OLD_SEEDS, seedBlocks()].map((items) => items.map(blockKey).sort().join("\n"));
const SEED_BLOCK_KEYS = keys([...OLD_SEEDS.flat(), ...seedBlocks()]);

export function isSeedBlock(item) {
  return SEED_BLOCK_KEYS.has(blockKey(item));
}

/** True for a plan that is exactly a starting plan, so it holds nothing a person entered. */
export function isUntouchedSeed(plan) {
  return plan.events.length === 0 && SEED_KEYS.includes(plan.blocks.map(blockKey).sort().join("\n"));
}

/**
 * Corrects only blocks still identical to an earlier starting plan. A block that was edited is
 * left alone, and one that was deleted has nothing to match, so it does not come back.
 */
export function migrateStore(store) {
  if (store.seedRevision >= SEED_REVISION) return store;
  const hasCoffee = store.blocks.some((item) => blockKey(item) === COFFEE_KEY);
  const hasClass = store.blocks.some((item) => blockKey(item) === CLASS_KEY);
  const blocks = store.blocks.flatMap((item) => {
    const key = blockKey(item);
    if (PREP_KEYS.has(key)) return morningBlocks(item.weekday);
    if (REVIEW_KEYS.has(key)) return [{ ...reviewBlock(item.weekday), id: item.id }];
    if (KIMS_KEYS.has(key)) return [{ ...item, notes: "사진: 수업 = 3:05 ~ 5:05" }];
    if (MITAM_KEYS.has(key)) return [{ ...item, notes: MITAM_2[0].notes }];
    if (key === COFFEE_KEY) {
      // With the class block edited or deleted, keep to this block's own hours.
      return hasClass
        ? [{ ...saturdayBlock(), id: item.id }]
        : [{ ...item, title: "기파랑", type: "class", notes: "차 8:35" }];
    }
    if (key === CLASS_KEY) {
      return hasCoffee ? [] : [{ ...item, title: "기파랑", notes: "수업 9:30 ~ 1:00" }];
    }
    return [item];
  });
  const used = new Set();
  return {
    ...store,
    seedRevision: SEED_REVISION,
    blocks: blocks.map((item) => {
      const next = used.has(item.id) ? { ...item, id: uid("blk") } : item;
      used.add(next.id);
      return next;
    }),
  };
}
