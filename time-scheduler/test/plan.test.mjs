import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { createServer } from "node:http";
import { after, test } from "node:test";
import { emptyStore } from "../src/seed.js";
// Loaded before CURSOR_APP_ID is set below, so the database module uses its local in-memory database.
import { sql } from "../server/db.mjs";
import { handleApi } from "../server/handler.mjs";
import { isUntouchedOldSeed, migrateStore } from "../server/seed-migration.mjs";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const issuerServer = createServer((_req, res) => {
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "test", alg: "RS256", use: "sig" }] }));
});
await new Promise((resolve) => issuerServer.listen(0, "127.0.0.1", resolve));
const issuer = `http://127.0.0.1:${issuerServer.address().port}`;
process.env.CURSOR_APP_ID = "app-test";
process.env.CURSOR_APP_IDENTITY_ISSUER = issuer;
after(() => {
  issuerServer.close();
  globalThis.dbPool?.end();
});

let nextUser = Date.now();
function viewer() {
  const id = String((nextUser += 1));
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const head = `${encode({ alg: "RS256", kid: "test" })}.${encode({
    iss: issuer, aud: "app-test", sub: `user:${id}`, iat: now, exp: now + 300, ver: 2, kind: "person",
    email: `${id}@example.com`, email_verified: true, name: id, idp: { provider: "cursor", sub: id }, app_visibility: "private",
  })}`;
  const token = `${head}.${sign("RSA-SHA256", Buffer.from(head), privateKey).toString("base64url")}`;
  const call = async (method, body, headers = { "sec-fetch-site": "same-origin" }) => {
    const response = await handleApi(
      new Request("http://app.test/api/plan", {
        method,
        headers: { "x-cursor-identity-v2": token, ...headers },
        body: body && JSON.stringify(body),
      }),
    );
    return { status: response.status, body: await response.json() };
  };
  return {
    sub: `user:${id}`,
    call,
    plan: async () => (await call("GET")).body.store,
    legacy: async (action, plan) => (await call("POST", { action, plan })).body,
  };
}

const REVIEW_NOTE =
  "사진: 리뷰 5:05 ~ ?. 끝나는 시각은 읽을 수 없습니다. 그린 학원 칸이 5:05 아래로 이어져 그 칸의 아래쪽까지 두었습니다.";
const KIMS_NOTE = "사진: 수업 = 3:05 ~ 5:05. 학원 이름 첫 글자는 킴/김으로 읽힐 수 있습니다.";

/** The starting plan exactly as commit 2a917a6 wrote it to localStorage. */
function oldPlan() {
  let n = 0;
  const b = (weekday, start, end, title, type, notes = "", extra = {}) => ({
    id: `blk-old-${(n += 1)}`, weekday, start, end, title, type, notes, ...extra,
  });
  return {
    version: 1,
    seedRevision: 2,
    blocks: [
      ...[0, 1, 2, 3, 4].map((day) => b(day, "08:00", "09:00", "준비하기", "prep")),
      b(5, "08:35", "09:30", "커피타임", "coffee", "사진: 차 = 8:35. 끝나는 시각은 적혀 있지 않아 수업 시작 전으로 두었습니다."),
      b(5, "09:30", "13:00", "수업", "class", "사진: 수업 = 9:30 ~ 1:00"),
      b(1, "15:05", "17:05", "킴스어학원", "academy", KIMS_NOTE),
      b(1, "17:05", "20:00", "리뷰", "academy", REVIEW_NOTE, { endUnknown: true }),
      b(3, "15:05", "17:05", "킴스어학원", "academy", KIMS_NOTE),
      b(3, "17:05", "20:00", "리뷰", "academy", REVIEW_NOTE, { endUnknown: true }),
      b(2, "15:25", "16:00", "라이팅", "writing", "사진: 라이팅 = 3:25 ~ 4:00"),
      ...[0, 2, 4].map((day) => b(day, "16:48", "19:35", "미탐", "meeting", "셔틀 4:48, 수업 5:15 ~ 7:35")),
    ],
    events: [],
  };
}

let unique = 0;
/** An old plan with an edited block, a deleted one and an added event; each call is different data. */
function usedOldPlan() {
  unique += 1;
  const plan = oldPlan();
  plan.blocks = plan.blocks.filter((item) => !(item.title === "준비하기" && item.weekday === 1));
  const edited = plan.blocks.find((item) => item.title === "미탐" && item.weekday === 0);
  Object.assign(edited, { start: "16:30", notes: `직접 고침 ${unique}` });
  plan.events.push({ id: "evt-old-1", date: "2026-12-30", start: "10:00", end: "11:00", title: "치과", notes: "", type: "event" });
  return plan;
}

const shape = (items) =>
  items.map((i) => `${i.weekday ?? i.date} ${i.start}-${i.end} ${i.title}`).sort();
const find = (plan, title, weekday) => plan.blocks.filter((i) => i.title === title && i.weekday === weekday);
const rowCount = async (sub) =>
  Number((await sql("select count(*) as n from viewer_plans where viewer_sub = $1", [sub]))[0].n);

test("a fresh viewer gets the corrected seed, and opening the app saves nothing", async () => {
  const v = viewer();
  const plan = await v.plan();
  assert.deepEqual(shape(plan.blocks), shape(emptyStore().blocks));
  assert.equal(find(plan, "준비", 0).length, 1);
  assert.equal(find(plan, "줄넘기", 4).length, 1);
  assert.deepEqual(shape(plan.blocks.filter((i) => i.weekday === 5)), ["5 08:35-13:00 기파랑"]);
  assert.equal(find(plan, "리뷰", 1)[0].endUnknown, true);
  assert.ok(!plan.blocks.some((i) => i.type === "coffee" || i.title === "커피타임"));
  assert.equal(await rowCount(v.sub), 0);
});

test("the old plan is imported once and its edits survive", async () => {
  const v = viewer();
  const old = usedOldPlan();
  await v.plan();
  assert.equal((await v.legacy("review", old)).status, "imported");
  const plan = await v.plan();
  assert.equal(find(plan, "미탐", 0)[0].start, "16:30");
  assert.match(find(plan, "미탐", 0)[0].notes, /직접 고침/);
  assert.deepEqual(shape(plan.events), ["2026-12-30 10:00-11:00 치과"]);
  assert.equal(find(plan, "기파랑", 5).length, 1);
  assert.equal(find(plan, "준비", 0).length, 1);
  assert.equal(find(plan, "준비", 1).length + find(plan, "줄넘기", 1).length, 0, "deleted block stays deleted");

  await v.call("PUT", { ...plan, events: [] });
  assert.equal((await v.legacy("review", old)).status, "none");
  assert.equal((await v.plan()).events.length, 0);
});

test("a starting plan saved by the previous version's first open does not block the import", async () => {
  const v = viewer();
  const auto = oldPlan();
  await sql(
    "insert into viewer_plans (viewer_sub, stage, seed_revision, blocks, events) values ($1, 'production', 2, $2::jsonb, '[]'::jsonb)",
    [v.sub, JSON.stringify(auto.blocks)],
  );
  assert.deepEqual(shape((await v.plan()).blocks), shape(emptyStore().blocks));
  assert.equal((await v.legacy("review", usedOldPlan())).status, "imported");
  assert.equal((await v.plan()).events.length, 1);
});

test("an untouched old plan is not imported, so another browser's edits still can be", async () => {
  const v = viewer();
  assert.equal((await v.legacy("review", oldPlan())).status, "none");
  assert.equal(await rowCount(v.sub), 0);
  assert.equal((await v.legacy("review", usedOldPlan())).status, "imported");
});

async function withSavedPlan() {
  const v = viewer();
  const plan = await v.plan();
  plan.blocks = plan.blocks.filter((i) => i.title !== "라이팅");
  plan.events.push({ id: "evt-old-1", date: "2027-01-02", start: "09:00", end: "10:00", title: "서버 일정", notes: "", type: "event" });
  await v.call("PUT", plan);
  return { v, before: await v.plan() };
}

test("a saved server plan is kept; accepting adds only what is missing", async () => {
  const { v, before } = await withSavedPlan();
  const old = usedOldPlan();
  const offer = await v.legacy("review", old);
  assert.deepEqual([offer.status, offer.blocks, offer.events, offer.seenByOthers], ["offer", 1, 1, false]);
  assert.deepEqual(await v.plan(), before, "the offer changes nothing");
  assert.equal((await v.legacy("review", old)).status, "offer", "an unanswered offer comes back");

  assert.equal((await v.legacy("merge", old)).status, "merged");
  const merged = await v.plan();
  assert.deepEqual(merged.blocks.slice(0, before.blocks.length), before.blocks);
  assert.deepEqual(merged.events[0], before.events[0]);
  assert.equal(merged.blocks.length, before.blocks.length + 1);
  assert.deepEqual(shape(merged.events), ["2026-12-30 10:00-11:00 치과", "2027-01-02 09:00-10:00 서버 일정"]);
  assert.equal(find(merged, "라이팅", 2).length, 0, "a deleted starting block is not re-added");
  assert.equal(new Set([...merged.blocks, ...merged.events].map((i) => i.id)).size, merged.blocks.length + merged.events.length);
  assert.equal((await v.legacy("review", old)).status, "none");
  await v.legacy("merge", old);
  assert.deepEqual(await v.plan(), merged, "merging twice adds nothing");
});

test("declining changes nothing and is remembered for that viewer only", async () => {
  const { v, before } = await withSavedPlan();
  const old = usedOldPlan();
  assert.equal((await v.legacy("review", old)).status, "offer");
  assert.equal((await v.legacy("decline", old)).status, "declined");
  assert.equal((await v.legacy("review", old)).status, "none");
  assert.deepEqual(await v.plan(), before);
  const other = await withSavedPlan();
  assert.equal((await other.v.legacy("review", old)).status, "offer");
});

test("a second viewer on the same browser is asked, never auto-imported", async () => {
  const first = viewer();
  const second = viewer();
  const old = usedOldPlan();
  assert.equal((await first.legacy("review", old)).status, "imported");
  const offer = await second.legacy("review", old);
  assert.equal(offer.status, "offer");
  assert.equal(offer.seenByOthers, true);
  assert.equal(await rowCount(second.sub), 0);
  assert.equal((await second.plan()).events.length, 0);
});

test("viewers do not see or change each other's plan", async () => {
  const a = viewer();
  const b = viewer();
  const plan = await a.plan();
  plan.events.push({ id: "evt-a", date: "2026-12-29", start: "09:00", end: "10:00", title: "A만", notes: "", type: "event" });
  await a.call("PUT", plan);
  assert.equal((await b.plan()).events.length, 0);
  await b.call("PUT", { ...(await b.plan()), blocks: [] });
  assert.deepEqual(shape((await a.plan()).events), ["2026-12-29 09:00-10:00 A만"]);
});

test("imported data is validated like any other save", async () => {
  const v = viewer();
  const bad = usedOldPlan();
  bad.events[0].start = "25:99";
  assert.equal((await v.call("POST", { action: "review", plan: bad })).status, 400);
  assert.equal((await v.call("POST", { action: "review" })).status, 400);
  assert.equal((await v.call("POST", { action: "review", plan: usedOldPlan() }, { "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal(await rowCount(v.sub), 0);
});

test("only blocks identical to the old seed are corrected", () => {
  assert.ok(isUntouchedOldSeed(oldPlan()));
  assert.deepEqual(shape(migrateStore(oldPlan()).blocks), shape(emptyStore().blocks));

  const edited = oldPlan();
  const coffee = edited.blocks.find((i) => i.type === "coffee");
  coffee.title = "카페";
  const migrated = migrateStore(edited);
  assert.deepEqual(migrated.blocks.find((i) => i.id === coffee.id), coffee);
  assert.deepEqual(shape(migrated.blocks.filter((i) => i.weekday === 5)), ["5 08:35-09:30 카페", "5 09:30-13:00 기파랑"]);

  const again = { ...oldPlan(), seedRevision: 3 };
  assert.equal(migrateStore(again), again, "a corrected plan is not touched again");
});

test("a saved coffee block keeps its type", async () => {
  const v = viewer();
  const plan = await v.plan();
  plan.blocks.push({ id: "c1", weekday: 6, start: "10:00", end: "11:00", title: "커피", notes: "", type: "coffee" });
  await v.call("PUT", plan);
  assert.equal(find(await v.plan(), "커피", 6)[0].type, "coffee");
});
