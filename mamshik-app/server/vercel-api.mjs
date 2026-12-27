import { handleApi } from "./handler.mjs";
import { pathToken } from "./path-token.mjs";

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

function rewrittenPath(pathname, url) {
  const seq = pathToken(url.searchParams.get("seq") ?? "");
  const id = pathToken(url.searchParams.get("id") ?? "");
  const p1 = pathToken(url.searchParams.get("p1") ?? "");
  const p2Raw = url.searchParams.get("p2");
  const p3Raw = url.searchParams.get("p3");
  const p2 = p2Raw ? pathToken(p2Raw) : "";
  const p3 = p3Raw ? pathToken(p3Raw) : "";

  if (pathname === "/api/nested") {
    if (!p1 || (p2Raw && !p2) || (p3Raw && !p3)) return pathname;
    return ["/api", p1, p2, p3].filter(Boolean).join("/");
  }
  if (
    (pathname === "/api/gov-recipe" || pathname.endsWith("/gov-recipes/[seq]")) &&
    seq
  ) {
    return `/api/gov-recipes/${seq}`;
  }
  if (pathname === "/api/shared-photo" && id) {
    return `/api/shared-recipes/${id}/photo`;
  }
  if (pathname === "/api/shared-comments" && id) {
    return `/api/shared-recipes/${id}/comments`;
  }
  if (
    (pathname === "/api/shared-recipe" || pathname.endsWith("/shared-recipes/[id]")) &&
    id
  ) {
    return `/api/shared-recipes/${id}`;
  }
  if (pathname.endsWith("/photo") && id && pathname.includes("[")) {
    return `/api/shared-recipes/${id}/photo`;
  }
  if (pathname.endsWith("/comments") && id && pathname.includes("[")) {
    return `/api/shared-recipes/${id}/comments`;
  }
  return pathname;
}

function safeHeaderPath(pathname) {
  if (!usableApiPath(pathname)) return "";
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] !== "api") return "";
  if (parts.slice(1).some((part) => !pathToken(part) && !part.includes("["))) return "";
  return pathname;
}

export function apiRequest(request) {
  const url = new URL(request.url);
  // A usable request URL is the route. Client path headers must not replace it.
  const pathname = usableApiPath(url.pathname)
    ? url.pathname
    : [
        request.headers.get("x-invoke-path"),
        request.headers.get("x-forwarded-uri"),
        request.headers.get("x-matched-path"),
        request.headers.get("x-vercel-original-path"),
      ]
        .map((value) => safeHeaderPath(pathFromHeader(value, url.origin)))
        .find(Boolean) || url.pathname;
  const nextPath = rewrittenPath(pathname, url);
  if (nextPath === url.pathname) return request;
  const next = new URL(nextPath, url.origin);
  next.search = url.search;
  return new Request(next, request);
}

export default {
  fetch(request) {
    return handleApi(apiRequest(request));
  },
};
