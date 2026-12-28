import { getIdentity } from "../cursor/identity.js";
import { planOwner } from "./auth.mjs";
import { sql } from "./db.mjs";
import { HttpError } from "./http.mjs";
import { addMissing } from "./legacy-import.mjs";
import { loadPlan, replacePlan, stageOf } from "./plan.mjs";

/** The plan saved under the host's sign-in, while the app is still private and no one has moved it yet. */
async function earlierPlan(request, user) {
  const identity = await getIdentity(request);
  if (!identity.verified || identity.kind !== "person" || stageOf(identity) !== user.stage) return null;
  const { saved, store } = await loadPlan(identity);
  if (!saved || store.blocks.length + store.events.length === 0) return null;
  const linked = await sql("select 1 from plan_links where stage = $1 and viewer_sub = $2", [user.stage, identity.sub]);
  return linked.length ? null : { identity, store };
}

export async function offerLink(request, user) {
  const earlier = await earlierPlan(request, user);
  return earlier && { blocks: earlier.store.blocks.length, events: earlier.store.events.length };
}

/** Copies the earlier plan to the user. The original row stays as a backup. */
export async function linkPlan(request, user) {
  const earlier = await earlierPlan(request, user);
  if (!earlier) throw new HttpError(409, "옮길 계획이 없습니다.");
  const owner = planOwner(user);
  const current = await loadPlan(owner);
  if (current.saved || !(await replacePlan(owner, null, earlier.store))) {
    const result = await addMissing(owner, earlier.store);
    if (result.error) throw new HttpError(409, result.error);
  }
  await sql(
    `insert into legacy_import_answers (stage, data_hash, viewer_sub, answer)
     select stage, data_hash, $3, answer from legacy_import_answers where stage = $1 and viewer_sub = $2
     on conflict do nothing`,
    [user.stage, earlier.identity.sub, owner.sub],
  );
  await sql("insert into plan_links (stage, viewer_sub, user_id) values ($1, $2, $3) on conflict do nothing", [
    user.stage,
    earlier.identity.sub,
    user.id,
  ]);
}
