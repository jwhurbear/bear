const LEGACY_KEY = "time-scheduler-v1";

/** Calls the app's API. A lost session reloads the page, which shows the sign-in screen. */
export async function api(method, path, body) {
  const response = await fetch(path, {
    method,
    cache: "no-store",
    headers: { accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
    body: body && JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (response.ok) return result;
  if (response.status === 401 && path !== "/api/session") location.reload();
  const error = new Error(result.error || "서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
  error.status = response.status;
  throw error;
}

export function loadPlan(ownerId) {
  return api("GET", ownerId ? `/api/plan?owner=${encodeURIComponent(ownerId)}` : "/api/plan");
}

export function savePlan(store) {
  return api("PUT", "/api/plan", {
    version: 1,
    seedRevision: store.seedRevision,
    blocks: store.blocks,
    events: store.events,
  });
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
export function sendLegacyPlan(action, plan) {
  return api("POST", "/api/plan", { action, plan });
}
