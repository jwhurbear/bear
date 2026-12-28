import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { getIdentity } from "../cursor/identity.js";
import { sql } from "./db.mjs";
import { HttpError } from "./http.mjs";

const GOOGLE_KEYS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const SESSION = "ts_session";
const NONCE = "ts_nonce";
const SESSION_DAYS = 60;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function googleClientId() {
  return process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
}

function readCookie(request, name) {
  const pair = (request.headers.get("cookie") ?? "").split(/;\s*/).find((part) => part.startsWith(`${name}=`));
  const value = pair?.slice(name.length + 1) ?? "";
  return TOKEN.test(value) ? value : "";
}

function cookie(name, value, maxAge) {
  // The local server is plain http, where a Secure cookie would not be kept.
  const secure = process.env.CURSOR_APP_ID || process.env.VERCEL ? "; Secure" : "";
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

const hash = (token) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");

/** One key per mailbox: Gmail ignores dots and anything after a plus sign. */
export function emailKey(email) {
  const [local, domain] = email.trim().toLowerCase().split("@");
  if (domain !== "gmail.com" && domain !== "googlemail.com") return `${local}@${domain}`;
  return `${local.split("+")[0].replaceAll(".", "")}@gmail.com`;
}

/** The nonce ties a Google sign-in to the browser that asked for it. Reused so that two open tabs both work. */
export function loginNonce(request) {
  const nonce = readCookie(request, NONCE) || newToken();
  return { nonce, cookie: cookie(NONCE, nonce, 3600) };
}

export async function login(request, credential) {
  const audience = googleClientId();
  const nonce = readCookie(request, NONCE);
  let claims;
  try {
    if (!audience || !nonce || typeof credential !== "string") throw new Error("not ready");
    const options = { audience, issuer: GOOGLE_ISSUERS, algorithms: ["RS256"], requiredClaims: ["exp", "sub"] };
    claims = (await jwtVerify(credential, GOOGLE_KEYS, options)).payload;
    if (claims.nonce !== nonce) throw new Error("nonce");
  } catch {
    throw new HttpError(401, "구글 로그인을 확인하지 못했습니다. 다시 시도해 주세요.");
  }
  if (claims.email_verified !== true || typeof claims.email !== "string") {
    throw new HttpError(403, "메일 주소가 확인된 구글 계정으로 로그인해 주세요.");
  }
  const identity = await getIdentity(request);
  const stage = identity.verified && identity.stage === "preview" ? "preview" : "production";
  const name = typeof claims.name === "string" ? claims.name.trim().slice(0, 80) : "";
  const [user] = await sql(
    `insert into users (id, stage, google_sub, email, email_key, name) values ($1, $2, $3, $4, $5, $6)
     on conflict (stage, google_sub) do update set
       email = excluded.email, email_key = excluded.email_key, name = excluded.name
     returning id`,
    [randomUUID(), stage, claims.sub, claims.email, emailKey(claims.email), name || claims.email.split("@")[0]],
  );
  const token = newToken();
  await sql("delete from sessions where user_id = $1 and expires_at < now()", [user.id]);
  await sql(
    "insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(days => $3))",
    [hash(token), user.id, SESSION_DAYS],
  );
  return [cookie(SESSION, token, SESSION_DAYS * 86400), cookie(NONCE, "", 0)];
}

export async function logout(request) {
  const token = readCookie(request, SESSION);
  if (token) await sql("delete from sessions where token_hash = $1", [hash(token)]);
  return [cookie(SESSION, "", 0)];
}

export async function currentUser(request) {
  const token = readCookie(request, SESSION);
  if (!token) return null;
  const [user] = await sql(
    `select u.id, u.stage, u.email, u.email_key, u.name from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > now()`,
    [hash(token)],
  );
  return user ?? null;
}

export async function requireUser(request) {
  const user = await currentUser(request);
  if (!user) throw new HttpError(401, "로그인이 필요합니다.");
  return user;
}

/** The key a signed-in user's plan is stored under. */
export function planOwner(user) {
  return { sub: `google:${user.id}`, stage: user.stage, name: user.name, kind: "person" };
}

/** Whose plan a request is about. Until Google sign-in is set up, the app keeps using the host's sign-in. */
export async function requireViewer(request) {
  const user = await currentUser(request);
  if (user) return planOwner(user);
  const identity = googleClientId() ? null : await getIdentity(request);
  if (!identity?.verified) throw new HttpError(401, "로그인이 필요합니다.");
  return identity;
}
