import { emptyStore, migrateStore } from "./seed.js";

const KEY = "time-scheduler-v1";

function isBlock(item) {
  return (
    item &&
    typeof item.id === "string" &&
    Number.isInteger(item.weekday) &&
    item.weekday >= 0 &&
    item.weekday <= 6 &&
    typeof item.start === "string" &&
    typeof item.end === "string" &&
    typeof item.title === "string"
  );
}

function isEvent(item) {
  return (
    item &&
    typeof item.id === "string" &&
    typeof item.date === "string" &&
    typeof item.start === "string" &&
    typeof item.end === "string" &&
    typeof item.title === "string"
  );
}

export function loadStore() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) {
      const seeded = emptyStore();
      saveStore(seeded);
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.blocks) || !Array.isArray(parsed.events)) {
      const seeded = emptyStore();
      saveStore(seeded);
      return seeded;
    }
    const migrated = migrateStore({
      version: 1,
      seedRevision: parsed.seedRevision || 1,
      blocks: parsed.blocks.filter(isBlock),
      events: parsed.events.filter(isEvent),
    });
    if (migrated.seedRevision !== parsed.seedRevision) saveStore(migrated);
    return migrated;
  } catch {
    const seeded = emptyStore();
    saveStore(seeded);
    return seeded;
  }
}

export function saveStore(store) {
  localStorage.setItem(
    KEY,
    JSON.stringify({
      version: 1,
      seedRevision: store.seedRevision || 2,
      blocks: store.blocks,
      events: store.events,
    }),
  );
}
