import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { after, test } from "node:test";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const stranger = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
const keys = JSON.stringify({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "g", alg: "RS256", use: "sig" }] });
const HOST_ISSUER = "https://host.test";
globalThis.fetch = async (url) => {
  assert.ok([`${HOST_ISSUER}/keys`, "https://www.googleapis.com/oauth2/v3/certs"].includes(String(url)));
  return new Response(keys, { headers: { "content-type": "application/json" } });
};

const { sql } = await import("../server/db.mjs");
const { handleApi } = await import("../server/handler.mjs");
const { emailKey } = await import("../server/auth.mjs");
// Set after the imports, so the database module uses its local in-memory database.
Object.assign(process.env, { CURSOR_APP_ID: "app-test", CURSOR_APP_IDENTITY_ISSUER: HOST_ISSUER, GOOGLE_CLIENT_ID: "client-1" });
after(() => globalThis.dbPool?.end());

function jwt(claims, key = privateKey) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const head = `${encode({ alg: "RS256", kid: "g" })}.${encode({ iat: now, exp: now + 300, ...claims })}`;
  return `${head}.${sign("RSA-SHA256", Buffer.from(head), key).toString("base64url")}`;
}

function browser(headers = {}) {
  const jar = new Map();
  return {
    jar,
    async call(method, path, body, extra = {}) {
      const response = await handleApi(
        new Request(`http://app.test${path}`, {
          method,
          headers: {
            "sec-fetch-site": "same-origin",
            cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; "),
            ...headers,
            ...extra,
          },
          body: body && JSON.stringify(body),
        }),
      );
      for (const cookie of response.headers.getSetCookie()) {
        assert.match(cookie, /HttpOnly; SameSite=Lax; .*Secure/);
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie);
        if (value) jar.set(name, value);
        else jar.delete(name);
      }
      return { status: response.status, body: await response.json() };
    },
  };
}

let serial = Date.now();
const google = (nonce, claims = {}) => ({
  iss: "https://accounts.google.com", aud: "client-1", email_verified: true, nonce, ...claims,
});

async function person(name, { email, headers } = {}) {
  serial += 1;
  const address = email ?? `${name.toLowerCase()}${serial}@example.com`;
  const b = browser(headers);
  const { nonce } = (await b.call("GET", "/api/session")).body;
  const signedIn = await b.call("POST", "/api/session", { credential: jwt(google(nonce, { sub: `g${serial}`, email: address, name })) });
  assert.equal(signedIn.status, 200);
  const session = (await b.call("GET", "/api/session")).body;
  const item = { id: `evt-${serial}`, date: "2027-01-05", start: "10:00", end: "11:00", title: `${name} 약속`, notes: "", type: "event" };
  const block = { id: `blk-${serial}`, weekday: 1, start: "08:00", end: "09:00", title: `${name} 비밀 시간`, notes: "", type: "other" };
  return {
    ...b,
    id: session.user.id,
    email: address,
    session,
    item,
    async savePlan() {
      const saved = await b.call("PUT", "/api/plan", { seedRevision: 4, blocks: [block], events: [item] });
      assert.equal(saved.status, 200);
    },
    social: (action, data) => b.call("POST", "/api/social", { action, ...data }),
    overview: async () => (await b.call("GET", "/api/social")).body,
    say: (thread, body) => b.call("POST", "/api/messages", { thread, body }),
    read: (thread) => b.call("GET", `/api/messages?thread=${encodeURIComponent(thread)}`),
  };
}

const dm = (a, b) => `dm:${[a.id, b.id].sort().join(":")}`;

test("nothing is served without signing in", async () => {
  const b = browser();
  for (const path of ["/api/plan", "/api/plan?owner=x", "/api/social", "/api/messages?thread=x"]) {
    assert.equal((await b.call("GET", path)).status, 401, path);
  }
  assert.equal((await b.call("PUT", "/api/plan", { blocks: [], events: [] })).status, 401);
});

test("only a Google token made for this app and this browser signs in", async () => {
  const b = browser();
  const { nonce, clientId } = (await b.call("GET", "/api/session")).body;
  assert.equal(clientId, "client-1");
  const good = { sub: "x", email: "x@example.com", name: "X" };
  const bad = [
    jwt(google(nonce, good), stranger),
    jwt(google(nonce, { ...good, aud: "another-app" })),
    jwt(google(nonce, { ...good, iss: "https://evil.test" })),
    jwt(google(nonce, { ...good, exp: 1000 })),
    jwt(google("another-browser", good)),
    "nonsense",
    undefined,
  ];
  for (const credential of bad) assert.equal((await b.call("POST", "/api/session", { credential })).status, 401);
  const unverified = jwt(google(nonce, { ...good, email_verified: false }));
  assert.equal((await b.call("POST", "/api/session", { credential: unverified })).status, 403);
  const credential = jwt(google(nonce, good));
  assert.equal((await b.call("POST", "/api/session", { credential }, { "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await b.call("POST", "/api/session", { credential })).status, 200);
  assert.equal((await b.call("GET", "/api/social")).status, 200);
  const kept = new Map(b.jar);
  await b.call("DELETE", "/api/session");
  assert.equal(b.jar.has("ts_session"), false);
  b.jar.set("ts_session", kept.get("ts_session"));
  assert.equal((await b.call("GET", "/api/social")).status, 401, "a signed-out session cannot be reused");
});

test("each account has its own plan", async () => {
  const a = await person("Ann");
  const b = await person("Bob");
  await a.savePlan();
  assert.deepEqual((await b.call("GET", "/api/plan")).body.store.events, []);
  assert.equal((await b.call("GET", `/api/plan?owner=${a.id}`)).status, 404);
});

test("an item invitation shows that item only, and both sides can comment", async () => {
  const a = await person("Ann");
  const b = await person("Bob");
  const c = await person("Cat");
  await a.savePlan();
  const thread = `item:${a.id}:${a.item.id}`;
  assert.equal((await b.read(thread)).status, 404);

  assert.equal((await a.social("invite", { kind: "item", itemId: a.item.id, email: b.email.toUpperCase() })).status, 200);
  assert.equal((await a.social("invite", { kind: "item", itemId: a.item.id, email: b.email })).status, 409);
  assert.equal((await a.social("invite", { kind: "item", itemId: "none", email: c.email })).status, 404);
  assert.equal((await a.social("invite", { kind: "item", itemId: a.item.id, email: a.email })).status, 400);
  assert.equal((await a.social("invite", { kind: "item", itemId: a.item.id, email: "not mail" })).status, 400);

  const seen = await b.overview();
  assert.equal(seen.invites.length, 1);
  assert.equal(seen.invites[0].item.title, "Ann 약속");
  assert.ok(!JSON.stringify(seen).includes("비밀"));
  assert.equal((await b.call("GET", `/api/plan?owner=${a.id}`)).status, 404);
  assert.deepEqual((await c.overview()).invites, []);

  const answered = await b.social("respond", { id: seen.invites[0].id, status: "yes" });
  assert.equal(answered.body.invites[0].status, "yes");
  assert.deepEqual((await a.overview()).sent.map((share) => [share.name, share.status]), [["Bob", "yes"]]);
  assert.equal((await c.social("respond", { id: seen.invites[0].id, status: "no" })).status, 404);
  assert.equal((await c.social("remove", { id: seen.invites[0].id })).status, 404);

  assert.equal((await b.say(thread, "<b>몇 시에 볼까요?</b>")).status, 200);
  assert.equal((await c.say(thread, "나도")).status, 404);
  assert.deepEqual((await a.overview()).counts[thread], { total: 1, unread: 1 });
  const { messages } = (await a.read(thread)).body;
  assert.deepEqual([messages[0].author, messages[0].body, messages[0].removable], ["Bob", "<b>몇 시에 볼까요?</b>", true]);
  assert.equal((await a.overview()).counts[thread].unread, 0);

  assert.equal((await c.call("DELETE", "/api/messages", { id: messages[0].id })).status, 404);
  await a.say(thread, "10시요");
  const mine = (await a.read(thread)).body.messages[1];
  assert.equal((await b.call("DELETE", "/api/messages", { id: mine.id })).status, 403);
  assert.equal((await a.call("DELETE", "/api/messages", { id: messages[0].id })).status, 200);

  await a.social("remove", { id: seen.invites[0].id });
  assert.equal((await b.read(thread)).status, 404, "access ends with the invitation");
  assert.deepEqual((await b.overview()).invites, []);
});

test("a plan invitation opens the whole plan only after it is accepted, read-only", async () => {
  const a = await person("Ann");
  const b = await person("Bob");
  await a.savePlan();
  await a.social("invite", { kind: "plan", email: b.email });
  const [share] = (await b.overview()).invites;
  assert.equal((await b.call("GET", `/api/plan?owner=${a.id}`)).status, 404);
  assert.equal((await b.social("respond", { id: share.id, status: "maybe" })).status, 404);
  await b.social("respond", { id: share.id, status: "yes" });
  const shared = await b.call("GET", `/api/plan?owner=${a.id}`);
  assert.equal(shared.body.store.blocks[0].title, "Ann 비밀 시간");
  assert.equal((await b.say(`item:${a.id}:${a.item.id}`, "좋아요")).status, 200);

  await b.call("PUT", `/api/plan?owner=${a.id}`, { seedRevision: 4, blocks: [], events: [] });
  assert.equal((await a.call("GET", "/api/plan")).body.store.blocks.length, 1, "a save only ever changes one's own plan");
  await b.social("remove", { id: share.id });
  assert.equal((await b.call("GET", `/api/plan?owner=${a.id}`)).status, 404);
});

test("chat rooms open to their members only", async () => {
  const [a, b, c] = [await person("Ann"), await person("Bob"), await person("Cat")];
  await a.savePlan();
  assert.equal((await a.say(dm(a, b), "안녕")).status, 404, "no chat with someone who has not answered");
  for (const other of [b, c]) {
    await a.social("invite", { kind: "plan", email: other.email });
    await other.social("respond", { id: (await other.overview()).invites[0].id, status: "yes" });
  }
  assert.deepEqual((await b.overview()).rooms.map((room) => room.kind), ["plan", "dm"]);
  assert.equal((await b.say(`plan:${a.id}`, "모두 안녕")).status, 200);
  assert.equal((await c.read(`plan:${a.id}`)).body.messages[0].body, "모두 안녕");
  assert.equal((await a.say(dm(a, b), "둘만")).status, 200);
  assert.equal((await b.read(dm(a, b))).body.messages[0].body, "둘만");
  assert.equal((await c.read(dm(a, b))).status, 404);
  assert.equal((await c.read(dm(b, c))).status, 404, "guests of the same plan are not connected to each other");
  await b.social("disconnect", { personId: a.id });
  assert.equal((await a.read(dm(a, b))).status, 404);
  assert.equal((await b.read(`plan:${a.id}`)).status, 404);
  assert.equal((await c.read(`plan:${a.id}`)).status, 200);
});

test("messages are limited in length and pace", async () => {
  const a = await person("Ann");
  await a.savePlan();
  const thread = `item:${a.id}:${a.item.id}`;
  assert.equal((await a.say(thread, " ")).status, 400);
  assert.equal((await a.say(thread, "가".repeat(1001))).status, 400);
  for (let i = 0; i < 20; i += 1) assert.equal((await a.say(thread, `${i}`)).status, 200);
  assert.equal((await a.say(thread, "one more")).status, 429);
});

test("one mailbox is one address, however Gmail spells it", async () => {
  assert.equal(emailKey("Some.One+plan@GoogleMail.com"), "someone@gmail.com");
  assert.equal(emailKey("Some.One@example.com"), "some.one@example.com");
  const a = await person("Ann");
  await a.savePlan();
  const tag = serial;
  const b = await person("Bob", { email: `bo.b${tag}@gmail.com` });
  await a.social("invite", { kind: "plan", email: `bob${tag}@gmail.com` });
  assert.equal((await b.overview()).invites.length, 1);
});

function hostHeaders(id) {
  return {
    "x-cursor-identity-v2": jwt({
      iss: HOST_ISSUER, aud: "app-test", sub: `user:${id}`, ver: 2, kind: "person", email: "o@example.com",
      email_verified: true, name: "Owner", idp: { provider: "cursor", sub: String(id) }, app_visibility: "private",
    }),
  };
}

test("the plan saved before Google sign-in moves to the first account that claims it", async () => {
  const headers = hostHeaders((serial += 1));
  const host = browser(headers);
  const plan = { seedRevision: 4, blocks: [], events: [{ id: "e1", date: "2027-02-01", start: "09:00", end: "10:00", title: "예전 일정", notes: "", type: "event" }] };
  delete process.env.GOOGLE_CLIENT_ID;
  assert.equal((await host.call("GET", "/api/session")).body.mode, "host");
  assert.equal((await host.call("PUT", "/api/plan", plan)).status, 200, "works as before until Google sign-in is set up");
  assert.equal((await browser().call("GET", "/api/session")).body.mode, "unavailable");
  process.env.GOOGLE_CLIENT_ID = "client-1";
  assert.equal((await host.call("GET", "/api/plan")).status, 401);

  const a = await person("Ann", { headers });
  assert.deepEqual(a.session.link, { blocks: 0, events: 1 });
  await a.savePlan();
  assert.equal((await a.call("POST", "/api/session", { action: "link" })).status, 200);
  const moved = (await a.call("GET", "/api/plan")).body.store.events.map((item) => item.title);
  assert.deepEqual(moved, ["Ann 약속", "예전 일정"], "what the account already had stays");
  assert.equal((await a.call("GET", "/api/session")).body.link, null);

  const b = await person("Bob", { headers });
  assert.equal(b.session.link, null);
  assert.equal((await b.call("POST", "/api/session", { action: "link" })).status, 409);
  assert.equal((await person("Cat")).session.link, null, "no offer once the app is public");
  assert.equal((await sql("select 1 from viewer_plans where viewer_sub = $1", [`user:${serial - 3}`])).length, 1, "the original stays");
});
