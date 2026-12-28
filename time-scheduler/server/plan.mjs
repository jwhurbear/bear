import { emptyStore, migrateStore, SEED_REVISION, TYPES } from "../src/seed.js";
import { sql } from "./db.mjs";

const TYPE_IDS = new Set(TYPES.map((item) => item.id));
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_BLOCKS = 200;
const MAX_EVENTS = 400;
const MAX_TITLE = 120;
const MAX_NOTES = 2000;
const MAX_ID = 80;

function asText(value, max) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (text.length > max) return null;
  return text;
}

function isTime(value) {
  return typeof value === "string" && (TIME.test(value) || value === "24:00");
}

function parseBlock(item) {
  if (!item || typeof item !== "object") return null;
  const id = asText(item.id, MAX_ID);
  const title = asText(item.title, MAX_TITLE);
  const notes = typeof item.notes === "string" ? item.notes : "";
  if (!id || !title) return null;
  if (notes.length > MAX_NOTES) return null;
  if (!Number.isInteger(item.weekday) || item.weekday < 0 || item.weekday > 6) return null;
  if (!isTime(item.start) || !isTime(item.end)) return null;
  const type = typeof item.type === "string" && TYPE_IDS.has(item.type) ? item.type : "other";
  return {
    id,
    weekday: item.weekday,
    start: item.start,
    end: item.end,
    title,
    notes,
    type,
    endUnknown: Boolean(item.endUnknown),
  };
}

function parseEvent(item) {
  if (!item || typeof item !== "object") return null;
  const id = asText(item.id, MAX_ID);
  const title = asText(item.title, MAX_TITLE);
  const notes = typeof item.notes === "string" ? item.notes : "";
  if (!id || !title) return null;
  if (notes.length > MAX_NOTES) return null;
  if (typeof item.date !== "string" || !DATE.test(item.date)) return null;
  if (!isTime(item.start) || !isTime(item.end)) return null;
  const type = typeof item.type === "string" && TYPE_IDS.has(item.type) ? item.type : "event";
  return {
    id,
    date: item.date,
    start: item.start,
    end: item.end,
    title,
    notes,
    type,
  };
}

export function parseStore(body) {
  if (!body || typeof body !== "object") return null;
  if (!Array.isArray(body.blocks) || !Array.isArray(body.events)) return null;
  if (body.blocks.length > MAX_BLOCKS || body.events.length > MAX_EVENTS) return null;
  const blocks = [];
  const events = [];
  const ids = new Set();
  for (const item of body.blocks) {
    const block = parseBlock(item);
    if (!block || ids.has(block.id)) return null;
    ids.add(block.id);
    blocks.push(block);
  }
  for (const item of body.events) {
    const event = parseEvent(item);
    if (!event || ids.has(event.id)) return null;
    ids.add(event.id);
    events.push(event);
  }
  return {
    version: 1,
    seedRevision: Number.isInteger(body.seedRevision) ? body.seedRevision : SEED_REVISION,
    blocks,
    events,
  };
}

function rowToStore(row) {
  const blocks = Array.isArray(row.blocks) ? row.blocks : [];
  const events = Array.isArray(row.events) ? row.events : [];
  return migrateStore({
    version: 1,
    seedRevision: Number(row.seed_revision) || 1,
    blocks: blocks.map(parseBlock).filter(Boolean),
    events: events.map(parseEvent).filter(Boolean),
  });
}

export function viewerFromIdentity(identity) {
  const kind = identity.kind === "key" ? "key" : "person";
  const name = typeof identity.name === "string" ? identity.name.trim() : "";
  return {
    kind,
    name,
    preview: identity.simulated === true,
  };
}

export async function loadOrSeedPlan(identity) {
  const stage = identity.stage === "preview" ? "preview" : "production";
  const existing = await sql(
    "select seed_revision, blocks, events from viewer_plans where viewer_sub = $1 and stage = $2",
    [identity.sub, stage],
  );
  if (existing[0]) return rowToStore(existing[0]);

  const seeded = emptyStore();
  await sql(
    `insert into viewer_plans (viewer_sub, stage, seed_revision, blocks, events)
     values ($1, $2, $3, $4::jsonb, $5::jsonb)
     on conflict (viewer_sub, stage) do nothing`,
    [identity.sub, stage, seeded.seedRevision, JSON.stringify(seeded.blocks), JSON.stringify(seeded.events)],
  );
  const created = await sql(
    "select seed_revision, blocks, events from viewer_plans where viewer_sub = $1 and stage = $2",
    [identity.sub, stage],
  );
  return created[0] ? rowToStore(created[0]) : seeded;
}

export async function savePlan(identity, store) {
  const stage = identity.stage === "preview" ? "preview" : "production";
  const saved = await sql(
    `insert into viewer_plans (viewer_sub, stage, seed_revision, blocks, events, updated_at)
     values ($1, $2, $3, $4::jsonb, $5::jsonb, now())
     on conflict (viewer_sub, stage) do update set
       seed_revision = excluded.seed_revision,
       blocks = excluded.blocks,
       events = excluded.events,
       updated_at = now()
     returning seed_revision, blocks, events`,
    [identity.sub, stage, store.seedRevision, JSON.stringify(store.blocks), JSON.stringify(store.events)],
  );
  return saved[0] ? rowToStore(saved[0]) : store;
}
