import { createHash } from "node:crypto";
import { uid } from "../src/types.js";
import { sql } from "./db.mjs";
import { loadPlan, MAX_BLOCKS, MAX_EVENTS, replacePlan, stageOf } from "./plan.mjs";
import { EMPTY_START_REVISION } from "./seed.mjs";
import { blockKey, isSeedBlock, isUntouchedSeed, migrateStore } from "./seed-migration.mjs";

function hashOf(legacy) {
  return createHash("sha256").update(JSON.stringify([legacy.blocks, legacy.events])).digest("hex");
}

function eventKey(item) {
  return JSON.stringify([item.date, item.start, item.end, item.title, item.type, item.notes || ""]);
}

/**
 * What the old plan has that the current plan lacks. If the current plan began as the starting plan,
 * a starting block it lacks was deleted, so those are left out. A plan that began empty never had them.
 */
function findMissing({ store }, legacy) {
  const blocks = new Set(store.blocks.map(blockKey));
  const events = new Set(store.events.map(eventKey));
  const candidates =
    store.seedRevision < EMPTY_START_REVISION
      ? legacy.blocks.filter((item) => !isSeedBlock(item))
      : migrateStore(legacy).blocks;
  return {
    blocks: candidates.filter((item) => !blocks.has(blockKey(item))),
    events: legacy.events.filter((item) => !events.has(eventKey(item))),
  };
}

async function answersFor(identity, hash) {
  const rows = await sql(
    "select viewer_sub, answer from legacy_import_answers where stage = $1 and data_hash = $2",
    [stageOf(identity), hash],
  );
  return {
    mine: rows.find((row) => row.viewer_sub === identity.sub)?.answer,
    others: rows.some((row) => row.viewer_sub !== identity.sub),
  };
}

async function recordAnswer(identity, hash, answer) {
  await sql(
    `insert into legacy_import_answers (stage, data_hash, viewer_sub, answer) values ($1, $2, $3, $4)
     on conflict (stage, data_hash, viewer_sub) do update set answer = excluded.answer, updated_at = now()`,
    [stageOf(identity), hash, identity.sub, answer],
  );
}

/**
 * Imports the old plan for a viewer who has none, or whose saved plan is a starting plan they never
 * edited. Asks first when they have a plan of their own, or when another viewer already met the same
 * data, since on a shared browser it may not be theirs.
 */
export async function reviewLegacy(identity, legacy) {
  if (legacy.blocks.length + legacy.events.length === 0) return { status: "none" };
  const hash = hashOf(legacy);
  const { mine, others } = await answersFor(identity, hash);
  if (mine && mine !== "offered") return { status: "none" };

  let plan = await loadPlan(identity);
  const replaceable = !plan.saved || (plan.untouched && !isUntouchedSeed(legacy));
  if (replaceable && !others && !mine) {
    const store = migrateStore(legacy);
    if (await replacePlan(identity, plan.row, store)) {
      await recordAnswer(identity, hash, "imported");
      return { status: "imported", store };
    }
    plan = await loadPlan(identity);
  }

  const missing = findMissing(plan, legacy);
  if (missing.blocks.length + missing.events.length === 0) {
    // Recorded so that the next viewer on this browser is not handed this viewer's data.
    await recordAnswer(identity, hash, "covered");
    return { status: "none" };
  }
  await recordAnswer(identity, hash, "offered");
  return { status: "offer", blocks: missing.blocks.length, events: missing.events.length, seenByOthers: others };
}

/** Adds what the plan lacks from another one, keeping everything it has. */
export async function addMissing(identity, other) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const plan = await loadPlan(identity);
    const { row, store } = plan;
    const missing = findMissing(plan, other);
    const ids = new Set([...store.blocks, ...store.events].map((item) => item.id));
    const withFreeId = (prefix) => (item) => (ids.has(item.id) ? { ...item, id: uid(prefix) } : item);
    const merged = {
      ...store,
      blocks: [...store.blocks, ...missing.blocks.map(withFreeId("blk"))],
      events: [...store.events, ...missing.events.map(withFreeId("evt"))],
    };
    if (merged.blocks.length > MAX_BLOCKS || merged.events.length > MAX_EVENTS) {
      return { error: "합친 일정이 너무 많아 가져오지 못했습니다." };
    }
    if (await replacePlan(identity, row, merged)) return { store: merged };
  }
  return { error: "일정이 다른 곳에서 바뀌고 있습니다. 잠시 뒤 다시 시도해 주세요." };
}

export async function answerLegacy(identity, legacy, action) {
  const hash = hashOf(legacy);
  if (action === "decline") {
    await recordAnswer(identity, hash, "declined");
    return { status: "declined" };
  }
  const result = await addMissing(identity, legacy);
  if (result.error) return result;
  await recordAnswer(identity, hash, "merged");
  return { status: "merged", store: result.store };
}
