import { handleApi } from "../server/handler.mjs";

export const config = {
  runtime: "nodejs",
  maxDuration: 30,
};

function apiRequest(request) {
  const url = new URL(request.url);
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    return request;
  }
  const invoked =
    request.headers.get("x-invoke-path") ||
    request.headers.get("x-forwarded-uri") ||
    "";
  if (!invoked.startsWith("/api")) return request;
  const next = new URL(invoked, url.origin);
  next.search = url.search;
  return new Request(next, request);
}

export default {
  fetch(request) {
    return handleApi(apiRequest(request));
  },
};
