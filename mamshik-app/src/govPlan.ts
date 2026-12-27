import type { CoreMealSlot, FoodTypeId, Recipe } from "./types";

export type GovPlanRecipe = {
  id: string;
  seq: string;
  name: string;
  method: string;
  dishType: string;
  weight?: string;
  calories?: string;
  ingredientsText: string;
  steps: { text: string; imageUrl: string }[];
  tip?: string;
  imageUrl: string;
  imageSmallUrl?: string;
  source: string;
  sourceService?: string;
  allergyTags: string[];
  allergyUncertain: boolean;
};

const MAIN_DISH_TYPES = new Set(["밥", "일품", "국&찌개"]);
const SKIP_NAME =
  /칩|강정|경단|쿠키|빙수|식혜|정과|샐러드|장아찌|피클|무침|나물|겉절이|전$|부침|튀김$|미음|이유식/;

const BREAKFAST_NAME = /죽|샌드위치|토스트|주먹밥|오므라이스|리조또|스프|북어국|계란밥|달걀밥/;
const SPICY_NAME = /매운|불닭|청양|얼큰|화끈/;

type ParsedIng = { ingredientId: string; name: string; qty: number; unit: string };

const INGREDIENT_MAP: { test: RegExp; id: string; name: string; unit: string }[] = [
  { test: /쌀밥|현미밥|잡곡밥|^밥$|밥\(/, id: "rice", name: "밥", unit: "g" },
  { test: /쌀|현미|찹쌀/, id: "rice", name: "쌀", unit: "g" },
  { test: /달걀|계란/, id: "egg", name: "계란", unit: "개" },
  { test: /우유|두유/, id: "milk", name: "우유", unit: "ml" },
  { test: /두부|순두부|연두부/, id: "tofu", name: "두부", unit: "g" },
  { test: /닭가슴|닭고기|닭봉/, id: "chicken", name: "닭가슴살", unit: "g" },
  { test: /시금치/, id: "spinach", name: "시금치", unit: "g" },
  { test: /당근/, id: "carrot", name: "당근", unit: "g" },
  { test: /양파/, id: "onion", name: "양파", unit: "g" },
  { test: /감자/, id: "potato", name: "감자", unit: "g" },
  { test: /고구마|단호박/, id: "sweetpotato", name: "고구마", unit: "g" },
  { test: /애호박/, id: "zucchini", name: "애호박", unit: "g" },
  { test: /오이/, id: "cucumber", name: "오이", unit: "g" },
  { test: /김치/, id: "kimchi", name: "김치", unit: "g" },
  { test: /미역/, id: "seaweed", name: "미역", unit: "g" },
  { test: /된장/, id: "doenjang", name: "된장", unit: "g" },
  { test: /브로콜리/, id: "broccoli", name: "브로콜리", unit: "g" },
  { test: /연어/, id: "salmon", name: "연어", unit: "g" },
  { test: /식빵/, id: "bread", name: "식빵", unit: "g" },
  { test: /버터/, id: "butter", name: "버터", unit: "g" },
  { test: /치즈/, id: "cheese", name: "치즈", unit: "g" },
  { test: /바나나/, id: "banana", name: "바나나", unit: "개" },
  { test: /사과/, id: "apple", name: "사과", unit: "개" },
];

let mealRecipes: Recipe[] = [];
let mealById: Record<string, Recipe> = {};

export function govImageSrc(url: string) {
  return url ? `/api/gov-image?src=${encodeURIComponent(url)}` : "";
}

export function isGovMealId(id: string | undefined) {
  return Boolean(id && id.startsWith("gov-"));
}

export function registeredMealRecipes() {
  return mealRecipes;
}

export function lookupMealRecipe(id: string | undefined) {
  if (!id) return undefined;
  return mealById[id];
}

function foodTypeFor(dishType: string, name: string): FoodTypeId {
  if (/죽/.test(name)) return "porridge";
  if (/덮밥|비빔밥/.test(name)) return "ricebowl";
  if (dishType === "국&찌개") return /찌개/.test(name) ? "stew" : "soup";
  if (dishType === "밥") return "rice";
  if (/볶음|면/.test(name)) return "stirfry";
  return "ricebowl";
}

function slotsFor(recipe: GovPlanRecipe): CoreMealSlot[] {
  const name = recipe.name;
  const slots = new Set<CoreMealSlot>();
  const breakfast =
    BREAKFAST_NAME.test(name) ||
    (recipe.dishType === "밥" && !SPICY_NAME.test(name));
  if (breakfast) slots.add("breakfast");
  if (recipe.dishType === "밥" || recipe.dishType === "일품") {
    slots.add("lunch");
    slots.add("dinner");
  }
  if (recipe.dishType === "국&찌개") slots.add("dinner");
  if (slots.size === 0 && MAIN_DISH_TYPES.has(recipe.dishType)) {
    slots.add("dinner");
  }
  return [...slots];
}

function parseQty(chunk: string, fallbackUnit: string): { qty: number; unit: string } | null {
  const gram = chunk.match(/(\d+(?:\.\d+)?)\s*(g|ｇ)/i);
  if (gram) return { qty: Number(gram[1]), unit: "g" };
  const ml = chunk.match(/(\d+(?:\.\d+)?)\s*(ml|㎖)/i);
  if (ml) return { qty: Number(ml[1]), unit: "ml" };
  const count = chunk.match(/(\d+(?:\.\d+)?)\s*(개|알|마리|장)/);
  if (count) return { qty: Number(count[1]), unit: count[2] === "알" ? "개" : count[2] };
  if (fallbackUnit === "개") {
    const loose = chunk.match(/(\d+(?:\.\d+)?)/);
    if (loose) return { qty: Number(loose[1]), unit: "개" };
  }
  return null;
}

export function parseGovIngredients(text: string): ParsedIng[] {
  const found = new Map<string, ParsedIng>();
  const chunks = String(text ?? "")
    .split(/[,，\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
  for (const chunk of chunks) {
    const mapped = INGREDIENT_MAP.find((row) => row.test.test(chunk));
    if (!mapped) continue;
    const parsed = parseQty(chunk, mapped.unit);
    if (!parsed) continue;
    const prev = found.get(mapped.id);
    if (prev) prev.qty += parsed.qty;
    else {
      found.set(mapped.id, {
        ingredientId: mapped.id,
        name: mapped.name,
        qty: parsed.qty,
        unit: parsed.unit,
      });
    }
  }
  return [...found.values()];
}

export function govRecordComplete(recipe: GovPlanRecipe) {
  const photo = Boolean(recipe.imageUrl || recipe.imageSmallUrl);
  const steps = (recipe.steps ?? []).filter((step) => step.text.trim());
  return photo && steps.length >= 3;
}

export function isMainGovDish(recipe: GovPlanRecipe) {
  if (!MAIN_DISH_TYPES.has(recipe.dishType)) return false;
  if (SKIP_NAME.test(recipe.name)) return false;
  return govRecordComplete(recipe);
}

export function toMealRecipe(recipe: GovPlanRecipe): Recipe | null {
  if (!isMainGovDish(recipe)) return null;
  const slots = slotsFor(recipe);
  if (slots.length === 0) return null;
  const photo = recipe.imageUrl || recipe.imageSmallUrl || "";
  const ingredients = parseGovIngredients(recipe.ingredientsText);
  const mainIngredients = ingredients.slice(0, 3).map((ing) => ing.name);
  return {
    id: recipe.id.startsWith("gov-") ? recipe.id : `gov-${recipe.seq}`,
    name: recipe.name,
    slot: slots.includes("dinner") ? "dinner" : slots[0],
    slots,
    minutes: 0,
    difficulty: recipe.steps.length <= 4 ? "easy" : "normal",
    foodType: foodTypeFor(recipe.dishType, recipe.name),
    mainIngredients: mainIngredients.length > 0 ? mainIngredients : [recipe.name],
    servings: 1,
    allergyTags: recipe.allergyTags ?? [],
    allergyUncertain: recipe.allergyUncertain,
    steps: recipe.steps.map((step) => step.text),
    stepDetails: recipe.steps,
    ingredients,
    ingredientsText: recipe.ingredientsText,
    tip: recipe.tip,
    nutritionNote: recipe.calories ? `${recipe.calories}kcal · 식품안전나라` : "식품안전나라",
    imageUrl: govImageSrc(photo),
    imageCredit: "식품안전나라",
    imageLicense: "공공데이터 COOKRCP01",
    govSeq: recipe.seq,
    source: recipe.source || "식품안전나라",
    sourceService: recipe.sourceService || "COOKRCP01",
    method: recipe.method,
    dishType: recipe.dishType,
  };
}

export function registerGovMealRecipes(rows: GovPlanRecipe[]) {
  mealRecipes = rows
    .map(toMealRecipe)
    .filter((recipe): recipe is Recipe => Boolean(recipe));
  mealById = Object.fromEntries(mealRecipes.map((recipe) => [recipe.id, recipe]));
  return mealRecipes;
}

export async function loadGovMealRecipes(allergies: string[] = []) {
  const params = new URLSearchParams({ plan: "1" });
  if (allergies.length > 0) params.set("allergies", allergies.join(","));
  const res = await fetch(`/api/gov-recipes?${params.toString()}`);
  const body = (await res.json()) as {
    error?: string;
    recipes?: GovPlanRecipe[];
    status?: { sampleOnly?: boolean; source?: string; count?: number };
  };
  if (!res.ok) throw new Error(body.error || "식품안전나라 레시피를 불러오지 못했어요");
  const recipes = registerGovMealRecipes(body.recipes ?? []);
  return { recipes, status: body.status };
}
