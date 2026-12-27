import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { withTransaction } from "./db.mjs";

export const MODEL_DAY_CAP = 31;
export const MODEL_CALLS_PER_HOUR = 12;
export const MODEL_CALLS_PER_DAY = 30;
export const MODEL_CALLS_GLOBAL_PER_HOUR = 60;
export const MODEL_CALLS_GLOBAL_PER_DAY = 200;

const COOKIE = "mamshik_meal_caller";

function hashCaller(value) {
  return createHash("sha256").update(value).digest("hex");
}

function sign(secret, id) {
  return createHmac("sha256", secret).update(id).digest("hex");
}

function readCookie(request, name) {
  const raw = request.headers.get("cookie") ?? "";
  for (const part of raw.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return "";
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && timingSafeEqual(a, b);
}

async function ensureLimitTables(query) {
  await query(`create table if not exists meal_pick_model_hits (
    id bigserial primary key,
    caller_key text not null,
    created_at timestamptz not null default now()
  )`);
  await query(`create index if not exists meal_pick_model_hits_caller_idx
    on meal_pick_model_hits (caller_key, created_at desc)`);
  await query(`create table if not exists meal_pick_caller_secret (
    id integer primary key,
    secret text not null
  )`);
}

async function callerSecret(query) {
  await query("select pg_advisory_xact_lock(hashtext($1))", ["meal-pick-caller-secret"]);
  const existing = await query("select secret from meal_pick_caller_secret where id = 1");
  if (existing[0]?.secret) return existing[0].secret;
  const secret = randomBytes(32).toString("hex");
  await query(
    "insert into meal_pick_caller_secret (id, secret) values (1, $1) on conflict (id) do nothing",
    [secret],
  );
  const saved = await query("select secret from meal_pick_caller_secret where id = 1");
  return saved[0]?.secret || secret;
}

function cookieHeader(value, request) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${value}; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=31536000`;
}

export async function resolveCaller(request) {
  return withTransaction(async (query) => {
    await ensureLimitTables(query);
    const secret = await callerSecret(query);
    const presented = readCookie(request, COOKIE);
    const [id, mac] = presented.split(".");
    if (id && mac && /^[a-f0-9]{32}$/.test(id) && safeEqual(mac, sign(secret, id))) {
      return { key: hashCaller(id), setCookie: "" };
    }
    const nextId = randomBytes(16).toString("hex");
    return {
      key: hashCaller(nextId),
      setCookie: cookieHeader(`${nextId}.${sign(secret, nextId)}`, request),
    };
  });
}

export async function takeModelCall(caller) {
  const key = String(caller ?? "").trim();
  if (!key) return false;
  return withTransaction(async (query) => {
    await ensureLimitTables(query);
    await query("select pg_advisory_xact_lock(hashtext($1))", ["meal-pick-model-limit"]);
    await query("delete from meal_pick_model_hits where created_at < now() - interval '2 days'");
    const rows = await query(
      `select
         count(*) filter (where caller_key = $1 and created_at > now() - interval '1 hour')::int as hour_count,
         count(*) filter (where caller_key = $1 and created_at > now() - interval '24 hours')::int as day_count,
         count(*) filter (where created_at > now() - interval '1 hour')::int as global_hour_count,
         count(*) filter (where created_at > now() - interval '24 hours')::int as global_day_count
       from meal_pick_model_hits`,
      [key],
    );
    const hourCount = Number(rows[0]?.hour_count ?? 0);
    const dayCount = Number(rows[0]?.day_count ?? 0);
    const globalHour = Number(rows[0]?.global_hour_count ?? 0);
    const globalDay = Number(rows[0]?.global_day_count ?? 0);
    if (
      hourCount >= MODEL_CALLS_PER_HOUR ||
      dayCount >= MODEL_CALLS_PER_DAY ||
      globalHour >= MODEL_CALLS_GLOBAL_PER_HOUR ||
      globalDay >= MODEL_CALLS_GLOBAL_PER_DAY
    ) {
      return false;
    }
    await query("insert into meal_pick_model_hits (caller_key) values ($1)", [key]);
    return true;
  });
}
