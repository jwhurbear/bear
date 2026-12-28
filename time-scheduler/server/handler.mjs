import { getIdentity } from "../cursor/identity.js";
import { currentUser, googleClientId, login, loginNonce, logout, requireUser, requireViewer } from "./auth.mjs";
import { HttpError, json, readJson, requireSameOrigin } from "./http.mjs";
import { answerLegacy, reviewLegacy } from "./legacy-import.mjs";
import { linkPlan, offerLink } from "./link.mjs";
import { listMessages, postMessage, removeMessage } from "./messages.mjs";
import { loadPlan, parseStore, planTypes, savePlan, viewerFromIdentity } from "./plan.mjs";
import { disconnect, invite, overview, removeShare, respond, sharedPlan } from "./social.mjs";

function withTypes(result) {
  return result.store ? { ...result, types: planTypes(result.store) } : result;
}

/** Offers a plan the browser kept before plans moved to the server. */
async function handleLegacy(viewer, body) {
  // The browser-only version wrote no revision at first, which means revision 1.
  const legacy = parseStore(body.plan && { ...body.plan, seedRevision: body.plan.seedRevision || 1 });
  if (!legacy) throw new HttpError(400, "이전 일정의 형식이 올바르지 않습니다.");
  if (body.action === "review") return withTypes(await reviewLegacy(viewer, legacy));
  if (body.action !== "merge" && body.action !== "decline") throw new HttpError(400, "요청을 읽을 수 없습니다.");
  const result = await answerLegacy(viewer, legacy, body.action);
  if (result.error) throw new HttpError(409, result.error);
  return withTypes(result);
}

async function describeSession(request) {
  const user = await currentUser(request);
  if (user) {
    const account = { id: user.id, name: user.name, email: user.email };
    return json(200, { mode: "google", user: account, link: await offerLink(request, user) });
  }
  const clientId = googleClientId();
  if (clientId) {
    const { nonce, cookie } = loginNonce(request);
    return json(200, { mode: "google", user: null, clientId, nonce }, [cookie]);
  }
  const identity = await getIdentity(request);
  return json(200, { mode: identity.verified ? "host" : "unavailable", user: null });
}

const ROUTES = {
  "GET /api/session": describeSession,
  "POST /api/session": async (request) => {
    const body = await readJson(request);
    if (body.action === "link") {
      await linkPlan(request, await requireUser(request));
      return json(200, {});
    }
    return json(200, {}, await login(request, body.credential));
  },
  "DELETE /api/session": async (request) => json(200, {}, await logout(request)),

  "GET /api/plan": async (request, url) => {
    const ownerId = url.searchParams.get("owner");
    if (ownerId) return json(200, withTypes(await sharedPlan(await requireUser(request), ownerId)));
    const viewer = await requireViewer(request);
    const { store } = await loadPlan(viewer);
    return json(200, withTypes({ viewer: viewerFromIdentity(viewer), store }));
  },
  "PUT /api/plan": async (request) => {
    const viewer = await requireViewer(request);
    const store = parseStore(await readJson(request));
    if (!store) throw new HttpError(400, "일정 형식이 올바르지 않습니다.");
    return json(200, { viewer: viewerFromIdentity(viewer), store: await savePlan(viewer, store) });
  },
  "POST /api/plan": async (request) => {
    const viewer = await requireViewer(request);
    return json(200, await handleLegacy(viewer, await readJson(request)));
  },

  "GET /api/social": async (request) => json(200, await overview(await requireUser(request))),
  "POST /api/social": async (request) => {
    const user = await requireUser(request);
    const body = await readJson(request);
    const actions = { invite, respond, remove: removeShare, disconnect };
    if (!Object.hasOwn(actions, body.action)) throw new HttpError(400, "요청을 읽을 수 없습니다.");
    await actions[body.action](user, body);
    return json(200, await overview(user));
  },

  "GET /api/messages": async (request, url) => {
    const user = await requireUser(request);
    return json(200, { messages: await listMessages(user, url.searchParams.get("thread")) });
  },
  "POST /api/messages": async (request) => {
    const user = await requireUser(request);
    const body = await readJson(request);
    await postMessage(user, body);
    return json(200, { messages: await listMessages(user, body.thread) });
  },
  "DELETE /api/messages": async (request) => {
    await removeMessage(await requireUser(request), await readJson(request));
    return json(200, {});
  },
};

export async function handleApi(request) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  const route = `${request.method} ${path}`;
  try {
    if (!Object.hasOwn(ROUTES, route)) throw new HttpError(404, "없는 경로입니다.");
    if (request.method !== "GET") requireSameOrigin(request);
    return await ROUTES[route](request, url);
  } catch (error) {
    if (error instanceof HttpError) return json(error.status, { error: error.message });
    return json(500, { error: "서버에서 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요." });
  }
}
