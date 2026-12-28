import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { after, test } from "node:test";
// Loaded before CURSOR_APP_ID is set below, so the database module uses its local in-memory database.
import { sql } from "../server/db.mjs";
import { handleApi } from "../server/handler.mjs";
import { PLAN_TYPES, seedBlocks } from "../server/seed.mjs";
import { isUntouchedSeed, migrateStore } from "../server/seed-migration.mjs";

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

let browser = 0;
/** The starting plan as commit 2a917a6 wrote it to localStorage; ids differ per browser, as they did there. */
function oldPlan() {
  browser += 1;
  let n = 0;
  const b = (weekday, start, end, title, type, notes = "", extra = {}) => ({
    id: `blk-old${browser}-${(n += 1)}`, weekday, start, end, title, type, notes, ...extra,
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

const saveRow = (sub, revision, plan) =>
  sql(
    "insert into viewer_plans (viewer_sub, stage, seed_revision, blocks, events) values ($1, 'production', $2, $3::jsonb, $4::jsonb)",
    [sub, revision, JSON.stringify(plan.blocks), JSON.stringify(plan.events)],
  );

test("a new viewer starts empty and stays empty after a refresh", async () => {
  const v = viewer();
  for (let visit = 0; visit < 2; visit += 1) {
    const { body } = await v.call("GET");
    assert.deepEqual([body.store.blocks, body.store.events, body.types], [[], [], []]);
  }
  assert.equal(await rowCount(v.sub), 0);
});

test("browser code holds none of the earlier starting plan", async () => {
  const dir = new URL("../src/", import.meta.url);
  const files = await Promise.all((await readdir(dir)).map((name) => readFile(new URL(name, dir), "utf8")));
  const code = files.join("\n") + (await readFile(new URL("../index.html", import.meta.url), "utf8"));
  const titles = new Set([...seedBlocks(), ...oldPlan().blocks].map((item) => item.title));
  titles.delete("수업"); // also the plain name of a type every viewer can pick
  for (const text of [...titles, ...PLAN_TYPES.map((type) => type.label), "server/"]) {
    assert.ok(!code.includes(text), `src/ contains ${text}`);
  }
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

test("a starting plan auto-saved on first open stays, corrected, for its viewer", async () => {
  const v = viewer();
  await saveRow(v.sub, 2, oldPlan());
  const { body } = await v.call("GET");
  assert.deepEqual(shape(body.store.blocks), shape(seedBlocks()));
  assert.deepEqual(body.types.map((type) => type.id), ["prep", "writing", "meeting"]);
  assert.equal((await v.legacy("review", oldPlan())).status, "none");
  assert.deepEqual(shape((await v.plan()).blocks), shape(seedBlocks()));

  assert.equal((await v.legacy("review", usedOldPlan())).status, "imported", "the viewer's own edits still replace it");
  assert.equal((await v.plan()).events.length, 1);
});

test("an unedited old browser plan is imported and corrected", async () => {
  const v = viewer();
  assert.equal((await v.plan()).blocks.length, 0);
  const old = oldPlan();
  const result = await v.legacy("review", old);
  assert.equal(result.status, "imported");
  assert.deepEqual(result.types.map((type) => type.id), ["prep", "writing", "meeting"]);
  assert.deepEqual(shape((await v.plan()).blocks), shape(seedBlocks()));
  assert.equal(await rowCount(v.sub), 1);

  assert.equal((await v.legacy("review", usedOldPlan())).status, "imported", "edits kept in another browser still arrive");
  assert.equal((await v.plan()).events.length, 1);
});

test("a viewer who began empty is still offered their whole old plan", async () => {
  const v = viewer();
  const plan = await v.plan();
  const own = { id: "own", weekday: 6, start: "10:00", end: "11:00", title: "산책", notes: "", type: "other" };
  await v.call("PUT", { ...plan, blocks: [own] });
  const old = oldPlan();
  const offer = await v.legacy("review", old);
  assert.deepEqual([offer.status, offer.blocks], ["offer", seedBlocks().length]);
  await v.legacy("merge", old);
  assert.deepEqual(shape((await v.plan()).blocks), shape([own, ...seedBlocks()]));
});

test("a plan a viewer emptied stays empty", async () => {
  const v = viewer();
  await saveRow(v.sub, 3, { blocks: [], events: [] });
  assert.equal((await v.legacy("review", oldPlan())).status, "none");
  assert.equal((await v.plan()).blocks.length, 0);
});

async function withSavedPlan() {
  const v = viewer();
  const plan = { seedRevision: 3, blocks: seedBlocks().filter((i) => i.title !== "라이팅"), events: [] };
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

test("a second viewer gets nothing from an unedited old plan its owner already met", async () => {
  for (const saved of [false, true]) {
    const first = viewer();
    const second = viewer();
    const old = oldPlan();
    if (saved) await saveRow(first.sub, 2, oldPlan());
    await first.legacy("review", old);
    assert.equal((await first.plan()).blocks.length, seedBlocks().length);
    const offer = await second.legacy("review", old);
    assert.deepEqual([offer.status, offer.seenByOthers, offer.store], ["offer", true, undefined]);
    await second.legacy("decline", old);
    assert.equal((await second.legacy("review", old)).status, "none");
    assert.equal((await second.plan()).blocks.length, 0);
    assert.equal(await rowCount(second.sub), 0);
  }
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
  assert.ok(isUntouchedSeed(oldPlan()));
  assert.deepEqual(shape(migrateStore(oldPlan()).blocks), shape(seedBlocks()));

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
