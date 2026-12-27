import { inferAllergy, recipeConflicts } from "./allergy.mjs";
import { fetchGovImage, getGovCatalog, publicGovStatus } from "./gov.mjs";
import { pickMainDishes } from "./meal-pick.mjs";
import { resolveCaller } from "./meal-pick-limit.mjs";
import { pathToken } from "./path-token.mjs";
import {
  addSharedComment,
  createSharedRecipe,
  getSharedPhoto,
  getSharedRecipe,
  listSharedRecipes,
} from "./share.mjs";

const writeHits = new Map();

function clientIp(request) {
  const forwarded = request.headers.get("x-forwarded-for") ?? "";
  return forwarded.split(",")[0].trim() || "local";
}

function allowWrite(request) {
  const ip = clientIp(request);
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  const hits = (writeHits.get(ip) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= 30) return false;
  hits.push(now);
  writeHits.set(ip, hits);
  return true;
}

function json(status, body, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extra,
    },
  });
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > 600_000) {
    const err = new Error("내용이 너무 커요");
    err.status = 413;
    throw err;
  }
  if (!text) return {};
  return JSON.parse(text);
}

function resolvePath(url) {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path !== "/api/nested") return { path };
  const p1 = pathToken(url.searchParams.get("p1") ?? "");
  const p2Raw = url.searchParams.get("p2");
  const p3Raw = url.searchParams.get("p3");
  const p2 = p2Raw == null || p2Raw === "" ? "" : pathToken(p2Raw);
  const p3 = p3Raw == null || p3Raw === "" ? "" : pathToken(p3Raw);
  if (!p1 || (p2Raw && !p2) || (p3Raw && !p3)) {
    return { error: "요청 경로를 확인해 주세요" };
  }
  return { path: ["/api", p1, p2, p3].filter(Boolean).join("/") };
}

function nestedToken(path, pattern) {
  const match = path.match(pattern);
  if (!match) return null;
  const token = pathToken(match[1]);
  if (!token) return { error: "요청 경로를 확인해 주세요" };
  return { token };
}

export async function handleApi(request) {
  const url = new URL(request.url);
  const resolved = resolvePath(url);
  if (resolved.error) return json(400, { error: resolved.error });
  const path = resolved.path;
  try {
    if (request.method === "GET" && path === "/api/gov-recipes") {
      const catalog = await getGovCatalog();
      const allergies = (url.searchParams.get("allergies") ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const full = url.searchParams.get("plan") === "1";
      const recipes = catalog.recipes
        .filter((recipe) => !recipeConflicts(recipe, allergies))
        .map((recipe) =>
          full
            ? recipe
            : {
                id: recipe.id,
                seq: recipe.seq,
                name: recipe.name,
                method: recipe.method,
                dishType: recipe.dishType,
                calories: recipe.calories,
                imageUrl: recipe.imageSmallUrl || recipe.imageUrl,
                source: recipe.source,
                allergyTags: recipe.allergyTags,
                allergyUncertain: recipe.allergyUncertain,
              },
        );
      return json(200, { status: publicGovStatus(catalog), recipes });
    }

    if (request.method === "POST" && path === "/api/meal-picks") {
      const body = await readJson(request);
      const identity = await resolveCaller(request);
      const picked = await pickMainDishes(body, { caller: identity.key });
      return json(200, picked, identity.setCookie ? { "set-cookie": identity.setCookie } : {});
    }

    if (request.method === "GET" && path === "/api/gov-image") {
      const src = url.searchParams.get("src") ?? "";
      const image = await fetchGovImage(src);
      if (!image) return json(404, { error: "이미지를 불러오지 못했어요" });
      return new Response(image.bytes, {
        status: 200,
        headers: {
          "content-type": image.mime,
          "cache-control": "public, max-age=86400",
        },
      });
    }

    const govNested = nestedToken(path, /^\/api\/gov-recipes\/([^/]+)$/);
    if (govNested?.error) return json(400, { error: govNested.error });
    const govQuery =
      path === "/api/gov-recipe" ? pathToken(url.searchParams.get("seq") ?? "") : "";
    if (path === "/api/gov-recipe" && !govQuery) {
      return json(400, { error: "요청 경로를 확인해 주세요" });
    }
    const govSeq = govNested?.token || govQuery;
    if (request.method === "GET" && govSeq) {
      const catalog = await getGovCatalog();
      const recipe = catalog.recipes.find(
        (row) => row.id === govSeq || row.seq === govSeq,
      );
      if (!recipe) return json(404, { error: "레시피를 찾지 못했어요" });
      return json(200, { status: publicGovStatus(catalog), recipe });
    }

    if (request.method === "GET" && path === "/api/shared-recipes") {
      const allergies = (url.searchParams.get("allergies") ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const recipes = (await listSharedRecipes()).filter((recipe) => {
        if (allergies.length === 0) return true;
        const inferred = inferAllergy(
          `${recipe.title} ${recipe.ingredients} ${recipe.allergyNotes}`,
        );
        return !recipeConflicts(
          { allergyTags: inferred.allergyTags, allergyUncertain: inferred.allergyUncertain },
          allergies,
        );
      });
      return json(200, { recipes });
    }

    if (request.method === "POST" && path === "/api/shared-recipes") {
      if (!allowWrite(request)) return json(429, { error: "잠시 뒤에 다시 올려 주세요" });
      const created = await createSharedRecipe(await readJson(request));
      return json(201, { recipe: created });
    }

    const sharedNested = nestedToken(path, /^\/api\/shared-recipes\/([^/]+)$/);
    if (sharedNested?.error) return json(400, { error: sharedNested.error });
    const sharedQuery =
      path === "/api/shared-recipe" ? pathToken(url.searchParams.get("id") ?? "") : "";
    if (path === "/api/shared-recipe" && !sharedQuery) {
      return json(400, { error: "요청 경로를 확인해 주세요" });
    }
    const sharedId = sharedNested?.token || sharedQuery;
    if (request.method === "GET" && sharedId) {
      const recipe = await getSharedRecipe(sharedId);
      if (!recipe) return json(404, { error: "레시피를 찾지 못했어요" });
      return json(200, { recipe });
    }

    const photoNested = nestedToken(path, /^\/api\/shared-recipes\/([^/]+)\/photo$/);
    if (photoNested?.error) return json(400, { error: photoNested.error });
    const photoQuery =
      path === "/api/shared-photo" ? pathToken(url.searchParams.get("id") ?? "") : "";
    if (path === "/api/shared-photo" && !photoQuery) {
      return json(400, { error: "요청 경로를 확인해 주세요" });
    }
    const photoId = photoNested?.token || photoQuery;
    if (request.method === "GET" && photoId) {
      const photo = await getSharedPhoto(photoId);
      if (!photo) return json(404, { error: "사진이 없어요" });
      return new Response(photo.bytes, {
        status: 200,
        headers: {
          "content-type": photo.mime,
          "cache-control": "private, max-age=3600",
        },
      });
    }

    const commentNested = nestedToken(path, /^\/api\/shared-recipes\/([^/]+)\/comments$/);
    if (commentNested?.error) return json(400, { error: commentNested.error });
    const commentQuery =
      path === "/api/shared-comments" ? pathToken(url.searchParams.get("id") ?? "") : "";
    if (path === "/api/shared-comments" && !commentQuery) {
      return json(400, { error: "요청 경로를 확인해 주세요" });
    }
    const commentId = commentNested?.token || commentQuery;
    if (request.method === "POST" && commentId) {
      if (!allowWrite(request)) return json(429, { error: "잠시 뒤에 다시 올려 주세요" });
      const recipe = await addSharedComment(commentId, await readJson(request));
      return json(201, { recipe });
    }

    return json(404, { error: "없는 요청이에요" });
  } catch (error) {
    const status = error?.status ?? 500;
    const message =
      status >= 500 ? "서버에서 처리하지 못했어요" : error.message || "요청을 처리하지 못했어요";
    return json(status, { error: message });
  }
}
