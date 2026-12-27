import { recipeConflicts } from "./allergy.mjs";
import { getGovCatalog } from "./gov.mjs";
import { MODEL_DAY_CAP, takeModelCall } from "./meal-pick-limit.mjs";

const MAIN_DISH_TYPES = new Set(["밥", "일품", "국&찌개"]);
const SKIP_NAME =
  /칩|강정|경단|쿠키|빙수|식혜|정과|샐러드|장아찌|피클|무침|나물|겉절이|전$|부침|튀김$|미음|이유식/;
const BREAKFAST_NAME = /죽|샌드위치|토스트|주먹밥|오므라이스|리조또|스프|북어국|계란밥|달걀밥/;
const SPICY_NAME = /매운|불닭|청양|얼큰|화끈/;
const CORE_SLOTS = ["breakfast", "lunch", "dinner"];
const MODEL = "gpt-4o-mini";
const MODEL_TIMEOUT_MS = 20_000;

function readModelKey() {
  return process.env.OPENAI_API_KEY?.trim() ?? "";
}

function govRecordComplete(recipe) {
  const photo = Boolean(recipe.imageUrl || recipe.imageSmallUrl);
  const steps = (recipe.steps ?? []).filter((step) => String(step?.text ?? "").trim());
  return photo && steps.length >= 3;
}

function isMainGovDish(recipe) {
  if (!MAIN_DISH_TYPES.has(recipe.dishType)) return false;
  if (SKIP_NAME.test(recipe.name)) return false;
  return govRecordComplete(recipe);
}

function slotsFor(recipe) {
  const name = recipe.name;
  const slots = new Set();
  const breakfast =
    BREAKFAST_NAME.test(name) || (recipe.dishType === "밥" && !SPICY_NAME.test(name));
  if (breakfast) slots.add("breakfast");
  if (recipe.dishType === "밥" || recipe.dishType === "일품") {
    slots.add("lunch");
    slots.add("dinner");
  }
  if (recipe.dishType === "국&찌개") slots.add("dinner");
  if (slots.size === 0 && MAIN_DISH_TYPES.has(recipe.dishType)) slots.add("dinner");
  return slots;
}

function pickyHit(recipe, picky) {
  if (!picky.length) return false;
  const text = `${recipe.name} ${recipe.ingredientsText ?? ""}`;
  return picky.some((name) => name && text.includes(name));
}

function allergyHit(recipe, allergies) {
  if (recipeConflicts(recipe, allergies)) return true;
  if (allergies.length > 0 && recipe.allergyUncertain) return true;
  return (recipe.allergyTags ?? []).some((tag) => allergies.includes(tag));
}

function normalizeSlots(raw) {
  const wanted = new Set((raw ?? []).filter((slot) => CORE_SLOTS.includes(slot)));
  const ordered = CORE_SLOTS.filter((slot) => wanted.has(slot));
  return ordered.length > 0 ? ordered : ["dinner"];
}

function uniqueDates(raw) {
  const dates = [];
  const seen = new Set();
  for (const value of raw ?? []) {
    const date = String(value ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || seen.has(date)) continue;
    seen.add(date);
    dates.push(date);
  }
  return dates;
}

function lunchIsSchool(date, lunchAtSchool) {
  if (!lunchAtSchool) return false;
  const day = new Date(`${date}T12:00:00`).getDay();
  return day !== 0 && day !== 6;
}

function slotsNeeded(date, plannedMeals, lunchAtSchool) {
  return plannedMeals.filter((slot) => !(slot === "lunch" && lunchIsSchool(date, lunchAtSchool)));
}

function mealId(recipe) {
  return recipe.id?.startsWith("gov-") ? recipe.id : `gov-${recipe.seq}`;
}

export function eligibleMainDishes(recipes, { allergies = [], picky = [] } = {}) {
  return (recipes ?? []).filter((recipe) => {
    if (!isMainGovDish(recipe)) return false;
    if (allergyHit(recipe, allergies)) return false;
    if (pickyHit(recipe, picky)) return false;
    return slotsFor(recipe).size > 0;
  });
}

function rulesResult(reason, detail) {
  const result = { source: "rules", reason, picks: [] };
  if (detail) result.detail = detail;
  return result;
}

const SAFE_TOKEN = /^[A-Za-z0-9._-]{1,64}$/;

function safeToken(value, key = "") {
  const text = String(value ?? "").trim();
  if (!SAFE_TOKEN.test(text)) return "";
  if (/^sk-/i.test(text)) return "";
  if (key && text.includes(key)) return "";
  return text;
}

function safeStatus(value) {
  const status = Number(value);
  return Number.isInteger(status) && status >= 100 && status <= 599 ? status : 0;
}

function failureDetail({ status, type, code } = {}, key = "") {
  const detail = {};
  const safe = safeStatus(status);
  if (safe) detail.status = safe;
  const safeType = safeToken(type, key);
  if (safeType) detail.type = safeType;
  const safeCode = safeToken(code, key);
  if (safeCode) detail.code = safeCode;
  return Object.keys(detail).length > 0 ? detail : { type: "model-failed" };
}

async function readOpenAiFailure(res, key) {
  const detail = { status: res.status };
  try {
    const text = await res.text();
    const parsed = JSON.parse(text);
    const err = parsed?.error;
    if (err && typeof err === "object") {
      if (err.type) detail.type = err.type;
      if (err.code) detail.code = err.code;
    }
  } catch {
    // Keep status only. Do not return the response body.
  }
  return failureDetail(detail, key);
}

function candidateLine(recipe) {
  return `${recipe.seq}\t${recipe.name}\t${recipe.dishType}`;
}

function parseModelJson(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(raw.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

function seqFrom(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  return text.startsWith("gov-") ? text.slice(4) : text;
}

async function askModel(key, payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS);
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      signal: controller.signal,
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.4,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You choose household main dishes. Reply with JSON only. Use only seq values from the candidate list. Do not invent recipes, photos, or cooking steps.",
          },
          { role: "user", content: payload },
        ],
      }),
    });
    if (!res.ok) return { model: null, detail: await readOpenAiFailure(res, key) };
    let body;
    try {
      body = await res.json();
    } catch {
      return { model: null, detail: failureDetail({ status: res.status, type: "invalid-content" }, key) };
    }
    const model = parseModelJson(body?.choices?.[0]?.message?.content);
    if (!model) {
      return { model: null, detail: failureDetail({ status: res.status, type: "invalid-content" }, key) };
    }
    return { model, detail: null };
  } catch (err) {
    const type = err?.name === "AbortError" ? "timeout" : "network";
    return { model: null, detail: failureDetail({ type }, key) };
  } finally {
    clearTimeout(timer);
  }
}

function buildPrompt({ dates, plannedMeals, lunchAtSchool, schoolLevel, servings, allergies, picky, candidates }) {
  const slotPlan = dates.map((date) => ({
    date,
    slots: slotsNeeded(date, plannedMeals, lunchAtSchool),
  }));
  return [
    "한국 가정이 해당 끼니에 낼 메인 요리를 고르세요.",
    "후보는 식품안전나라 COOKRCP01 기록이며, 사진과 공식 조리 순서가 있는 밥·일품·국&찌개만 있습니다.",
    "레시피를 새로 만들거나 사진·조리 순서를 바꾸지 마세요. 후보 목록의 seq만 고르세요.",
    "아침은 죽·주먹밥처럼 아침에 내기 쉬운 메뉴를 우선하세요.",
    "같은 메뉴를 가까운 날짜에 반복하지 마세요.",
    `아이 학교: ${schoolLevel || "elementary"}, 인분: ${servings || 3}`,
    `알레르기: ${allergies.join(", ") || "없음"}`,
    `안 먹는 음식: ${picky.join(", ") || "없음"}`,
    `끼니: ${JSON.stringify(slotPlan)}`,
    "후보(seq, 이름, 종류):",
    candidates.map(candidateLine).join("\n"),
    'JSON 형식: {"days":[{"date":"YYYY-MM-DD","breakfast":"seq","lunch":"seq","dinner":"seq"}]}',
    "켜지지 않은 끼니와 평일 급식 점심은 넣지 마세요.",
  ].join("\n");
}

function validatePicks(model, { dates, plannedMeals, lunchAtSchool, bySeq }) {
  const days = Array.isArray(model?.days) ? model.days : [];
  const byDate = new Map();
  for (const row of days) {
    const date = String(row?.date ?? "").trim();
    if (date) byDate.set(date, row);
  }
  const picks = [];
  for (const date of dates) {
    const row = byDate.get(date);
    if (!row) return null;
    const meals = {};
    const used = new Set();
    for (const slot of slotsNeeded(date, plannedMeals, lunchAtSchool)) {
      const seq = seqFrom(row[slot]);
      const recipe = bySeq.get(seq);
      if (!recipe) return null;
      if (!slotsFor(recipe).has(slot)) return null;
      const id = mealId(recipe);
      if (used.has(id)) return null;
      used.add(id);
      meals[slot] = id;
    }
    picks.push({ date, meals });
  }
  return picks;
}

export async function pickMainDishes(input = {}, { caller = "" } = {}) {
  const allergies = (input.allergies ?? []).map((s) => String(s).trim()).filter(Boolean);
  const picky = (input.picky ?? []).map((s) => String(s).trim()).filter(Boolean);
  const plannedMeals = normalizeSlots(input.plannedMeals);
  const requestedDates = uniqueDates(input.dates);
  const dates = requestedDates.slice(0, MODEL_DAY_CAP);
  const lunchAtSchool = Boolean(input.lunchAtSchool);
  if (dates.length === 0) return rulesResult("no-dates");
  if (requestedDates.length > MODEL_DAY_CAP) return rulesResult("too-many-days");

  const key = readModelKey();
  if (!key) return rulesResult("missing-key");

  const catalog = await getGovCatalog();
  const candidates = eligibleMainDishes(catalog.recipes, { allergies, picky });
  if (candidates.length === 0) return rulesResult("no-candidates");

  let allowed = false;
  try {
    allowed = await takeModelCall(caller);
  } catch {
    allowed = false;
  }
  if (!allowed) return rulesResult("rate-limited");

  const bySeq = new Map(candidates.map((recipe) => [String(recipe.seq), recipe]));
  const asked = await askModel(
    key,
    buildPrompt({
      dates,
      plannedMeals,
      lunchAtSchool,
      schoolLevel: String(input.schoolLevel ?? ""),
      servings: Number(input.servings) || 3,
      allergies,
      picky,
      candidates,
    }),
  );
  if (!asked.model) return rulesResult("model-failed", asked.detail);
  const picks = validatePicks(asked.model, { dates, plannedMeals, lunchAtSchool, bySeq });
  if (!picks) return rulesResult("invalid-picks");
  return { source: "ai", picks };
}
