import { SEED_REVISION } from "./seed.js";

const LEGACY_KEY = "time-scheduler-v1";

async function readResponse(response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || "일정을 불러오거나 저장하지 못했습니다.");
    error.status = response.status;
    throw error;
  }
  return body;
}

export async function loadPlan() {
  const response = await fetch("/api/plan", {
    method: "GET",
    cache: "no-store",
    headers: { accept: "application/json" },
  });
  return readResponse(response);
}

export async function savePlan(store) {
  const response = await fetch("/api/plan", {
    method: "PUT",
    cache: "no-store",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      version: 1,
      seedRevision: store.seedRevision || SEED_REVISION,
      blocks: store.blocks,
      events: store.events,
    }),
  });
  return readResponse(response);
}

function isLegacyItem(item) {
  return (
    item &&
    typeof item.id === "string" &&
    typeof item.start === "string" &&
    typeof item.end === "string" &&
    typeof item.title === "string"
  );
}

/**
 * The plan this browser kept before plans moved to the server, or null. Read only: the stored copy
 * stays as a backup. Items the old version already ignored as malformed are ignored here too.
 */
export function readLegacyPlan() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LEGACY_KEY));
    if (!parsed || !Array.isArray(parsed.blocks) || !Array.isArray(parsed.events)) return null;
    return {
      seedRevision: parsed.seedRevision || 1,
      blocks: parsed.blocks.filter(
        (item) => isLegacyItem(item) && Number.isInteger(item.weekday) && item.weekday >= 0 && item.weekday <= 6,
      ),
      events: parsed.events.filter((item) => isLegacyItem(item) && typeof item.date === "string"),
    };
  } catch {
    return null;
  }
}

/** action: "review" imports or returns an offer; "merge" and "decline" answer the offer. */
export async function sendLegacyPlan(action, plan) {
  const response = await fetch("/api/plan", {
    method: "POST",
    cache: "no-store",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ action, plan }),
  });
  return readResponse(response);
}
