import { inferAllergy, recipeConflicts } from "./allergy.mjs";
import { fetchGovImage, getGovCatalog, publicGovStatus } from "./gov.mjs";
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
  let path = url.pathname.replace(/\/+$/, "") || "/";
  const p1 = url.searchParams.get("p1");
  const p2 = url.searchParams.get("p2");
  const p3 = url.searchParams.get("p3");
  if (path === "/api/nested" && p1) {
    path = ["/api", p1, p2, p3].filter((part) => part != null && part !== "").join("/");
  }
  return path;
}

export async function handleApi(request) {
  const url = new URL(request.url);
  const path = resolvePath(url);
  try {
    if (request.method === "GET" && path === "/api/gov-recipes" && !url.searchParams.get("seq")) {
      const catalog = await getGovCatalog();
      const allergies = (url.searchParams.get("allergies") ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const recipes = catalog.recipes
        .filter((recipe) => !recipeConflicts(recipe, allergies))
        .map((recipe) => ({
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
        }));
      return json(200, { status: publicGovStatus(catalog), recipes });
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

    const govOne =
      path.match(/^\/api\/gov-recipes\/([^/]+)$/) ||
      (path === "/api/gov-recipes" && url.searchParams.get("seq")
        ? [null, url.searchParams.get("seq")]
        : null);
    if (request.method === "GET" && govOne) {
      const catalog = await getGovCatalog();
      const recipe = catalog.recipes.find(
        (row) => row.id === govOne[1] || row.seq === govOne[1],
      );
      if (!recipe) return json(404, { error: "레시피를 찾지 못했어요" });
      return json(200, { status: publicGovStatus(catalog), recipe });
    }

    if (request.method === "GET" && path === "/api/shared-recipes" && !url.searchParams.get("id")) {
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

    const sharedOne =
      path.match(/^\/api\/shared-recipes\/([^/]+)$/) ||
      (path === "/api/shared-recipes" && url.searchParams.get("id")
        ? [null, url.searchParams.get("id")]
        : null);
    if (request.method === "GET" && sharedOne) {
      const recipe = await getSharedRecipe(sharedOne[1]);
      if (!recipe) return json(404, { error: "레시피를 찾지 못했어요" });
      return json(200, { recipe });
    }

    const sharedPhoto =
      path.match(/^\/api\/shared-recipes\/([^/]+)\/photo$/) ||
      (path === "/api/shared-photo" && url.searchParams.get("id")
        ? [null, url.searchParams.get("id")]
        : null);
    if (request.method === "GET" && sharedPhoto) {
      const photo = await getSharedPhoto(sharedPhoto[1]);
      if (!photo) return json(404, { error: "사진이 없어요" });
      return new Response(photo.bytes, {
        status: 200,
        headers: {
          "content-type": photo.mime,
          "cache-control": "private, max-age=3600",
        },
      });
    }

    const sharedComments =
      path.match(/^\/api\/shared-recipes\/([^/]+)\/comments$/) ||
      (path === "/api/shared-comments" && url.searchParams.get("id")
        ? [null, url.searchParams.get("id")]
        : null);
    if (request.method === "POST" && sharedComments) {
      if (!allowWrite(request)) return json(429, { error: "잠시 뒤에 다시 올려 주세요" });
      const recipe = await addSharedComment(sharedComments[1], await readJson(request));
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
