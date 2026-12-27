import { sql } from "./db.mjs";
import { inferAllergy } from "./allergy.mjs";

const CACHE_MS = 24 * 60 * 60 * 1000;
const SAMPLE_URL = "https://openapi.foodsafetykorea.go.kr/api/sample/COOKRCP01/json/1/5";
const IMAGE_HOSTS = new Set([
  "www.foodsafetykorea.go.kr",
  "foodsafetykorea.go.kr",
  "openapi.foodsafetykorea.go.kr",
]);

const memory = globalThis;

function readKey() {
  return process.env.FOODSAFETY_API_KEY?.trim() ?? "";
}

function keyedUrl(key, start, end) {
  return `https://openapi.foodsafetykorea.go.kr/api/${encodeURIComponent(key)}/COOKRCP01/json/${start}/${end}`;
}

function allowedImage(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    return IMAGE_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

function httpsImage(url) {
  if (!url || !allowedImage(url)) return "";
  return url.replace(/^http:\/\//, "https://");
}

function manuals(row) {
  const steps = [];
  for (let i = 1; i <= 20; i += 1) {
    const n = String(i).padStart(2, "0");
    const text = String(row[`MANUAL${n}`] ?? "").trim();
    if (!text) continue;
    steps.push({
      text,
      imageUrl: httpsImage(String(row[`MANUAL_IMG${n}`] ?? "").trim()),
    });
  }
  return steps;
}

export function mapGovRow(row) {
  const parts = String(row.RCP_PARTS_DTLS ?? "").trim();
  const inferred = inferAllergy(parts);
  return {
    id: `gov-${row.RCP_SEQ}`,
    seq: String(row.RCP_SEQ ?? ""),
    name: String(row.RCP_NM ?? "").trim(),
    method: String(row.RCP_WAY2 ?? "").trim(),
    dishType: String(row.RCP_PAT2 ?? "").trim(),
    weight: String(row.INFO_WGT ?? "").trim(),
    calories: String(row.INFO_ENG ?? "").trim(),
    carbs: String(row.INFO_CAR ?? "").trim(),
    protein: String(row.INFO_PRO ?? "").trim(),
    fat: String(row.INFO_FAT ?? "").trim(),
    sodium: String(row.INFO_NA ?? "").trim(),
    hashTag: String(row.HASH_TAG ?? "").trim(),
    ingredientsText: parts,
    steps: manuals(row),
    tip: String(row.RCP_NA_TIP ?? "").trim(),
    imageUrl: httpsImage(String(row.ATT_FILE_NO_MK || row.ATT_FILE_NO_MAIN || "").trim()),
    imageSmallUrl: httpsImage(String(row.ATT_FILE_NO_MAIN ?? "").trim()),
    source: "식품안전나라",
    sourceService: "COOKRCP01",
    allergyTags: inferred.allergyTags,
    allergyUncertain: inferred.allergyUncertain,
  };
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("정부 레시피 응답을 읽지 못했습니다");
  }
  const block = json.COOKRCP01 ?? json;
  const code = block?.RESULT?.CODE ?? "";
  const msg = block?.RESULT?.MSG ?? "";
  return { code, msg, rows: Array.isArray(block?.row) ? block.row : [], total: Number(block?.total_count ?? 0) };
}

async function loadCache() {
  const rows = await sql(
    "select payload, fetched_at from gov_recipe_cache order by seq",
  );
  return rows.map((row) => ({
    recipe: typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload,
    fetchedAt: new Date(row.fetched_at).getTime(),
  }));
}

async function saveCache(recipes, source, note) {
  await sql("delete from gov_recipe_cache");
  for (const recipe of recipes) {
    await sql(
      "insert into gov_recipe_cache (seq, payload, fetched_at) values ($1, $2::jsonb, now())",
      [recipe.seq, JSON.stringify(recipe)],
    );
  }
  await sql(
    `insert into gov_fetch_meta (id, source, fetched_at, recipe_count, note)
     values (1, $1, now(), $2, $3)
     on conflict (id) do update set source = excluded.source, fetched_at = excluded.fetched_at,
       recipe_count = excluded.recipe_count, note = excluded.note`,
    [source, recipes.length, note],
  );
}

async function readMeta() {
  const rows = await sql("select source, fetched_at, recipe_count, note from gov_fetch_meta where id = 1");
  return rows[0] ?? null;
}

async function fetchFromApi() {
  const key = readKey();
  if (key) {
    const first = await fetchJson(keyedUrl(key, 1, 1000));
    if (first.code === "INFO-000" && first.rows.length > 0) {
      const recipes = first.rows.map(mapGovRow).filter((r) => r.seq && r.name);
      if (first.total > 1000) {
        const second = await fetchJson(keyedUrl(key, 1001, Math.min(first.total, 2000)));
        if (second.code === "INFO-000") {
          recipes.push(...second.rows.map(mapGovRow).filter((r) => r.seq && r.name));
        }
      }
      return {
        recipes,
        source: "live",
        note: "",
        keyAccepted: true,
      };
    }
    const sample = await fetchJson(SAMPLE_URL);
    if (sample.code === "INFO-000") {
      return {
        recipes: sample.rows.map(mapGovRow).filter((r) => r.seq && r.name),
        source: "sample",
        note: "FOODSAFETY_API_KEY was rejected by COOKRCP01",
        keyAccepted: false,
        rejectCode: first.code || "unknown",
      };
    }
    throw new Error(sample.msg || "샘플 레시피를 불러오지 못했습니다");
  }
  const sample = await fetchJson(SAMPLE_URL);
  if (sample.code !== "INFO-000") {
    throw new Error(sample.msg || "샘플 레시피를 불러오지 못했습니다");
  }
  return {
    recipes: sample.rows.map(mapGovRow).filter((r) => r.seq && r.name),
    source: "sample",
    note: "FOODSAFETY_API_KEY missing; using sample endpoint",
    keyAccepted: false,
  };
}

export async function getGovCatalog({ force = false } = {}) {
  if (memory.govCatalog && !force && Date.now() - memory.govCatalog.loadedAt < CACHE_MS) {
    return memory.govCatalog;
  }
  const cached = await loadCache();
  const meta = await readMeta();
  const fresh =
    cached.length > 0 &&
    meta &&
    Date.now() - new Date(meta.fetched_at).getTime() < CACHE_MS;
  if (fresh && !force) {
    memory.govCatalog = {
      loadedAt: Date.now(),
      recipes: cached.map((row) => row.recipe),
      source: meta.source,
      note: meta.note,
      keyAccepted: meta.source === "live",
    };
    return memory.govCatalog;
  }
  if (memory.govFetch) return memory.govFetch;
  memory.govFetch = (async () => {
    try {
      const fetched = await fetchFromApi();
      if (fetched.recipes.length > 0) {
        await saveCache(fetched.recipes, fetched.source, fetched.note);
      } else if (cached.length > 0) {
        memory.govCatalog = {
          loadedAt: Date.now(),
          recipes: cached.map((row) => row.recipe),
          source: meta?.source ?? "cache",
          note: meta?.note ?? "",
          keyAccepted: meta?.source === "live",
        };
        return memory.govCatalog;
      }
      memory.govCatalog = {
        loadedAt: Date.now(),
        recipes: fetched.recipes,
        source: fetched.source,
        note: fetched.note,
        keyAccepted: fetched.keyAccepted,
      };
      return memory.govCatalog;
    } catch (error) {
      if (cached.length > 0) {
        memory.govCatalog = {
          loadedAt: Date.now(),
          recipes: cached.map((row) => row.recipe),
          source: meta?.source ?? "cache",
          note: "cache fallback",
          keyAccepted: meta?.source === "live",
        };
        return memory.govCatalog;
      }
      throw error;
    } finally {
      memory.govFetch = undefined;
    }
  })();
  return memory.govFetch;
}

export function allowedGovImage(url) {
  return allowedImage(url);
}

export async function fetchGovImage(url) {
  if (!allowedImage(url)) return null;
  const httpsUrl = url.replace(/^http:\/\//, "https://");
  const res = await fetch(httpsUrl, {
    headers: { accept: "image/*", "user-agent": "haejulge-recipe-cache" },
    redirect: "manual",
  });
  if (res.status >= 300 && res.status < 400) return null;
  if (!res.ok) return null;
  if (!allowedImage(res.url || httpsUrl)) return null;
  const mime = res.headers.get("content-type") || "image/png";
  if (!mime.startsWith("image/")) return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length === 0 || bytes.length > 2_000_000) return null;
  return { mime: mime.split(";")[0], bytes };
}

export function publicGovStatus(catalog) {
  return {
    source: catalog.source,
    count: catalog.recipes.length,
    keyName: "FOODSAFETY_API_KEY",
    keyAccepted: Boolean(catalog.keyAccepted),
    neededKey:
      catalog.keyAccepted
        ? ""
        : "식품안전나라 COOKRCP01 OpenAPI 인증키 (서버의 FOODSAFETY_API_KEY)",
    sampleOnly: catalog.source !== "live",
  };
}
