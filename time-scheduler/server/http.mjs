export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function json(status, body, cookies = []) {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "private, no-store",
  });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

export function requireSameOrigin(request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin" || site === "none") return;
  const origin = request.headers.get("origin");
  if (site || !origin || origin === "null") throw new HttpError(403, "허용되지 않은 요청입니다.");
}

export async function readJson(request) {
  const text = await request.text();
  if (text.length > 2_000_000) throw new HttpError(413, "내용이 너무 큽니다.");
  let body;
  try {
    body = JSON.parse(text || "{}");
  } catch {
    body = null;
  }
  if (!body || typeof body !== "object") throw new HttpError(400, "요청을 읽을 수 없습니다.");
  return body;
}
