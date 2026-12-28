import { requireIdentity } from "../cursor/identity.js";
import { answerLegacy, reviewLegacy } from "./legacy-import.mjs";
import { loadPlan, parseStore, planTypes, savePlan, viewerFromIdentity } from "./plan.mjs";

const PRIVATE = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "private, no-store",
};

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: PRIVATE });
}

function sameOriginWrite(request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin" || site === "none") return true;
  if (site) return false;
  const origin = request.headers.get("origin");
  return origin !== null && origin !== "" && origin !== "null";
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > 2_000_000) {
    const error = new Error("내용이 너무 큽니다.");
    error.status = 413;
    throw error;
  }
  if (!text) return {};
  return JSON.parse(text);
}

function withTypes(result) {
  return result.store ? { ...result, types: planTypes(result.store) } : result;
}

/** Offers a plan the browser kept before plans moved to the server. */
async function handleLegacy(identity, body) {
  // The browser-only version wrote no revision at first, which means revision 1.
  const legacy = parseStore(body?.plan && { ...body.plan, seedRevision: body.plan.seedRevision || 1 });
  if (!legacy) return json(400, { error: "이전 일정의 형식이 올바르지 않습니다." });
  if (body.action === "review") return json(200, withTypes(await reviewLegacy(identity, legacy)));
  if (body.action === "merge" || body.action === "decline") {
    const result = await answerLegacy(identity, legacy, body.action);
    return result.error ? json(409, result) : json(200, withTypes(result));
  }
  return json(400, { error: "요청을 읽을 수 없습니다." });
}

export async function handleApi(request) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path !== "/api/plan") return json(404, { error: "없는 경로입니다." });

  const identity = await requireIdentity(request);
  if (identity instanceof Response) {
    return new Response(identity.body, {
      status: identity.status,
      headers: { ...PRIVATE, "content-type": "application/json; charset=utf-8" },
    });
  }

  try {
    if (request.method === "GET") {
      const { store } = await loadPlan(identity);
      return json(200, withTypes({ viewer: viewerFromIdentity(identity), store }));
    }

    if (request.method === "PUT" || request.method === "POST") {
      if (!sameOriginWrite(request)) return json(403, { error: "허용되지 않은 요청입니다." });
      let body;
      try {
        body = await readJson(request);
      } catch (error) {
        return json(error.status || 400, { error: error.status === 413 ? error.message : "요청을 읽을 수 없습니다." });
      }
      if (request.method === "POST") return await handleLegacy(identity, body);
      const store = parseStore(body);
      if (!store) return json(400, { error: "일정 형식이 올바르지 않습니다." });
      const saved = await savePlan(identity, store);
      return json(200, { viewer: viewerFromIdentity(identity), store: saved });
    }

    return json(405, { error: "허용되지 않은 요청입니다." });
  } catch {
    return json(500, { error: "일정을 불러오거나 저장하지 못했습니다." });
  }
}
