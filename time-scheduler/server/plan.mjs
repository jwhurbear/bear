import { TYPES } from "../src/types.js";
import { sql } from "./db.mjs";
import { EMPTY_START_REVISION, PLAN_TYPES } from "./seed.mjs";
import { isUntouchedSeed, migrateStore } from "./seed-migration.mjs";

const TYPE_IDS = new Set([...TYPES, ...PLAN_TYPES].map((item) => item.id));
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// The browser-only version had no limits, so these leave room for a plan imported from it.
export const MAX_BLOCKS = 500;
export const MAX_EVENTS = 3000;
const MAX_TITLE = 500;
const MAX_NOTES = 5000;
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
    seedRevision: Number.isInteger(body.seedRevision) ? body.seedRevision : EMPTY_START_REVISION,
    blocks,
    events,
  };
}

function rowToStore(row) {
  const blocks = Array.isArray(row.blocks) ? row.blocks : [];
  const events = Array.isArray(row.events) ? row.events : [];
  return {
    version: 1,
    seedRevision: Number(row.seed_revision) || 1,
    blocks: blocks.map(parseBlock).filter(Boolean),
    events: events.map(parseEvent).filter(Boolean),
  };
}

export function stageOf(identity) {
  return identity.stage === "preview" ? "preview" : "production";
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

/** The types this plan uses beyond the ones every browser knows. */
export function planTypes(store) {
  const used = new Set([...store.blocks, ...store.events].map((item) => item.type));
  return PLAN_TYPES.filter((type) => used.has(type.id));
}

/**
 * The viewer's plan, or an empty one with saved: false. The empty plan is not written, so opening
 * the app does not stand in the way of an import. untouched: the saved plan is an unedited starting plan.
 */
export async function loadPlan(identity) {
  const rows = await sql(
    "select seed_revision, blocks, events from viewer_plans where viewer_sub = $1 and stage = $2",
    [identity.sub, stageOf(identity)],
  );
  const row = rows[0] ?? null;
  if (!row) {
    const store = { version: 1, seedRevision: EMPTY_START_REVISION, blocks: [], events: [] };
    return { row, saved: false, untouched: false, store };
  }
  const plan = rowToStore(row);
  return { row, saved: true, untouched: isUntouchedSeed(plan), store: migrateStore(plan) };
}

export async function savePlan(identity, plan) {
  // Stored already corrected, so item ids stay the same and invitations keep pointing at them.
  const store = migrateStore(plan);
  await sql(
    `insert into viewer_plans (viewer_sub, stage, seed_revision, blocks, events, updated_at)
     values ($1, $2, $3, $4::jsonb, $5::jsonb, now())
     on conflict (viewer_sub, stage) do update set
       seed_revision = excluded.seed_revision,
       blocks = excluded.blocks,
       events = excluded.events,
       updated_at = now()`,
    [identity.sub, stageOf(identity), store.seedRevision, JSON.stringify(store.blocks), JSON.stringify(store.events)],
  );
  return store;
}

/** Writes only if the stored row is still the one that was read; false when another save got there first. */
export async function replacePlan(identity, row, store) {
  const params = [
    identity.sub,
    stageOf(identity),
    store.seedRevision,
    JSON.stringify(store.blocks),
    JSON.stringify(store.events),
  ];
  const written = row
    ? await sql(
        `update viewer_plans set seed_revision = $3, blocks = $4::jsonb, events = $5::jsonb, updated_at = now()
         where viewer_sub = $1 and stage = $2 and blocks = $6::jsonb and events = $7::jsonb
         returning viewer_sub`,
        [...params, JSON.stringify(row.blocks), JSON.stringify(row.events)],
      )
    : await sql(
        `insert into viewer_plans (viewer_sub, stage, seed_revision, blocks, events)
         values ($1, $2, $3, $4::jsonb, $5::jsonb)
         on conflict (viewer_sub, stage) do nothing
         returning viewer_sub`,
        params,
      );
  return written.length > 0;
}
