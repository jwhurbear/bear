import { handleApi } from "./handler.mjs";

export const config = {
  runtime: "nodejs",
  maxDuration: 30,
};

function pathFromHeader(value, origin) {
  if (!value) return "";
  try {
    const parsed = value.startsWith("http") ? new URL(value) : new URL(value, origin);
    return parsed.pathname;
  } catch {
    return value.split("?")[0] || "";
  }
}

function usableApiPath(pathname) {
  return (
    (pathname === "/api" || pathname.startsWith("/api/")) &&
    !pathname.includes("[")
  );
}

export function apiRequest(request) {
  const url = new URL(request.url);
  const headerPaths = [
    request.headers.get("x-invoke-path"),
    request.headers.get("x-forwarded-uri"),
    request.headers.get("x-matched-path"),
    request.headers.get("x-vercel-original-path"),
  ]
    .map((value) => pathFromHeader(value, url.origin))
    .filter(Boolean);

  let pathname = usableApiPath(url.pathname)
    ? url.pathname
    : headerPaths.find(usableApiPath) || url.pathname;

  const seq = url.searchParams.get("seq");
  const id = url.searchParams.get("id");
  const p1 = url.searchParams.get("p1");
  const p2 = url.searchParams.get("p2");
  const p3 = url.searchParams.get("p3");

  if (pathname === "/api/nested" && p1) {
    pathname = ["/api", p1, p2, p3].filter(Boolean).join("/");
  } else if (
    (pathname === "/api/gov-recipes" || pathname.endsWith("/gov-recipes/[seq]")) &&
    seq
  ) {
    pathname = `/api/gov-recipes/${seq}`;
  } else if (pathname === "/api/shared-photo" && id) {
    pathname = `/api/shared-recipes/${id}/photo`;
  } else if (pathname === "/api/shared-comments" && id) {
    pathname = `/api/shared-recipes/${id}/comments`;
  } else if (
    (pathname === "/api/shared-recipes" || pathname.endsWith("/shared-recipes/[id]")) &&
    id
  ) {
    pathname = `/api/shared-recipes/${id}`;
  } else if (pathname.endsWith("/photo") && id && pathname.includes("[")) {
    pathname = `/api/shared-recipes/${id}/photo`;
  } else if (pathname.endsWith("/comments") && id && pathname.includes("[")) {
    pathname = `/api/shared-recipes/${id}/comments`;
  }

  if (pathname === url.pathname) return request;
  const next = new URL(pathname, url.origin);
  next.search = url.search;
  return new Request(next, request);
}

export default {
  fetch(request) {
    return handleApi(apiRequest(request));
  },
};
