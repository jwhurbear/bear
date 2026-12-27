import { createHash } from "node:crypto";
import { withTransaction } from "./db.mjs";

export const MODEL_DAY_CAP = 31;
export const MODEL_CALLS_PER_HOUR = 12;
export const MODEL_CALLS_PER_DAY = 30;

export function callerKey(request) {
  const forwarded = request.headers.get("x-forwarded-for") ?? "";
  const realIp = request.headers.get("x-real-ip") ?? "";
  const caller = forwarded.split(",")[0].trim() || realIp.trim() || "local";
  return createHash("sha256").update(caller).digest("hex");
}

export async function takeModelCall(caller) {
  const key = String(caller ?? "").trim();
  if (!key) return false;
  return withTransaction(async (query) => {
    await query("select pg_advisory_xact_lock(hashtext($1))", [key]);
    await query("delete from meal_pick_model_hits where created_at < now() - interval '2 days'");
    const rows = await query(
      `select
         count(*) filter (where created_at > now() - interval '1 hour')::int as hour_count,
         count(*) filter (where created_at > now() - interval '24 hours')::int as day_count
       from meal_pick_model_hits
       where caller_key = $1`,
      [key],
    );
    const hourCount = Number(rows[0]?.hour_count ?? 0);
    const dayCount = Number(rows[0]?.day_count ?? 0);
    if (hourCount >= MODEL_CALLS_PER_HOUR || dayCount >= MODEL_CALLS_PER_DAY) return false;
    await query("insert into meal_pick_model_hits (caller_key) values ($1)", [key]);
    return true;
  });
}
