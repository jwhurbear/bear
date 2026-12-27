import { FOOD_TYPE_LABEL, INGREDIENT_ALLERGY, RECIPES, daysUntil, recipeById } from "./data";
import type { ChildProfile, InventoryLot, MealSlot, PlanDay, Recipe } from "./types";

export type ScoredRecipe = {
  recipe: Recipe;
  score: number;
  reasons: string[];
  coverage: number; // 0~1 ingredients covered by stock
  missing: string[];
};

function stockMap(inventory: InventoryLot[]) {
  const m = new Map<string, { qty: number; name: string; soon: boolean }>();
  for (const lot of inventory) {
    const prev = m.get(lot.ingredientId) ?? { qty: 0, name: lot.name, soon: false };
    prev.qty += lot.qty;
    if (daysUntil(lot.expiresAt) <= 3) prev.soon = true;
    m.set(lot.ingredientId, prev);
  }
  return m;
}

function blockedNames(child: ChildProfile) {
  return new Set([...child.allergies, ...child.picky]);
}

/** Rough Korean object/adverbial particle: 으로/로, 과/와, 이/가 */
export function withParticle(word: string, kind: "로" | "와" | "이"): string {
  const last = word[word.length - 1];
  if (!last) return word;
  const code = last.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) {
    return kind === "로" ? `${word}로` : kind === "와" ? `${word}와` : `${word}이`;
  }
  const jong = (code - 0xac00) % 28;
  const hasBatchim = jong !== 0;
  const rieulBatchim = jong === 8; // ㄹ → 로 (쌀로)
  if (kind === "로") return hasBatchim && !rieulBatchim ? `${word}으로` : `${word}로`;
  if (kind === "와") return hasBatchim ? `${word}과` : `${word}와`;
  return hasBatchim ? `${word}이` : `${word}가`;
}

/** Rule-based stand-in for AI ranking: expiry use → stock coverage → slot fit → allergy. */
export function rankRecipes(
  inventory: InventoryLot[],
  child: ChildProfile,
  preferredSlot?: MealSlot,
): ScoredRecipe[] {
  const stock = stockMap(inventory);
  const blocked = blockedNames(child);
  const scored: ScoredRecipe[] = [];

  for (const recipe of RECIPES) {
    if (preferredSlot && recipe.slot !== preferredSlot) continue;
    if (recipe.allergyTags.some((t) => child.allergies.includes(t))) continue;
    if (recipe.ingredients.some((i) => blocked.has(i.name))) continue;
    if (
      recipe.ingredients.some((i) => {
        const tag = INGREDIENT_ALLERGY[i.ingredientId];
        return Boolean(tag && child.allergies.includes(tag));
      })
    ) {
      continue;
    }

    let covered = 0;
    let soonHits = 0;
    const missing: string[] = [];
    for (const ing of recipe.ingredients) {
      const have = stock.get(ing.ingredientId);
      if (have && have.qty >= ing.qty * 0.5) {
        covered += 1;
        if (have.soon) soonHits += 1;
      } else {
        missing.push(ing.name);
      }
    }
    const coverage = covered / recipe.ingredients.length;
    const reasons: string[] = [];
    let score = coverage * 40;
    if (soonHits > 0) {
      score += soonHits * 18;
      reasons.push(`임박 재료 ${soonHits}개 소진`);
    }
    if (coverage >= 1) {
      score += 25;
      reasons.push("지금 있는 재료로 가능");
    } else if (coverage >= 0.6) {
      score += 12;
      reasons.push(`재료 ${Math.round(coverage * 100)}% 보유`);
    }
    if (preferredSlot && recipe.slot === preferredSlot) {
      score += 10;
      reasons.push(
        preferredSlot === "snack"
          ? "간식 맞춤"
          : preferredSlot === "breakfast"
            ? "아침 맞춤"
            : preferredSlot === "lunch"
              ? "점심 맞춤"
              : "저녁 맞춤",
      );
    }
    if (recipe.minutes <= 15) {
      score += 6;
      reasons.push("빠른 조리");
    }
    const familyServings = child.servings ?? 3;
    if (recipe.servings === familyServings) {
      score += 4;
      reasons.push(`${recipe.servings}인분 기준`);
    }
    if (recipe.difficulty === "easy") {
      score += 4;
    }
    if (child.schoolLevel === "elementary" && recipe.difficulty === "easy") {
      score += 8;
      reasons.push("초등 순한 조리");
    }
    if (
      child.schoolLevel === "middle" &&
      recipe.ingredients.some((i) =>
        ["chicken", "salmon", "tofu", "egg"].includes(i.ingredientId),
      )
    ) {
      score += 8;
      reasons.push("중등 단백질");
    }
    if (child.schoolLevel === "high" && recipe.minutes <= 25) {
      score += 8;
      reasons.push("고등 간편 조리");
    }
    if (reasons.length === 0) reasons.push("아이 프로필 기준 후보");
    scored.push({ recipe, score, reasons, coverage, missing });
  }

  return scored.sort((a, b) => b.score - a.score);
}

export type SwapMode = "any" | "similar" | "easier";

/** Alternatives for meal swap UI. */
export function swapAlternatives(
  currentId: string,
  inventory: InventoryLot[],
  child: ChildProfile,
  mode: SwapMode,
): ScoredRecipe[] {
  const current = recipeById[currentId];
  if (!current) return [];
  let pool = rankRecipes(inventory, child, current.slot).filter(
    (s) => s.recipe.id !== currentId,
  );
  if (mode === "easier") {
    const curDiff = difficultyRank(current.difficulty);
    pool = pool
      .filter(
        (s) =>
          difficultyRank(s.recipe.difficulty) < curDiff ||
          (difficultyRank(s.recipe.difficulty) === curDiff &&
            s.recipe.minutes < current.minutes),
      )
      .sort(
        (a, b) =>
          difficultyRank(a.recipe.difficulty) - difficultyRank(b.recipe.difficulty) ||
          a.recipe.minutes - b.recipe.minutes,
      );
  } else if (mode === "similar") {
    const curIds = new Set(current.ingredients.map((i) => i.ingredientId));
    const overlapOf = (r: Recipe) =>
      r.ingredients.filter((i) => curIds.has(i.ingredientId)).length;
    pool = pool
      .map((s) => {
        const overlap = overlapOf(s.recipe);
        return {
          ...s,
          score: s.score + overlap * 20,
          reasons: overlap > 0 ? [...s.reasons, `재료 ${overlap}개 겹침`] : s.reasons,
        };
      })
      .sort((a, b) => overlapOf(b.recipe) - overlapOf(a.recipe) || b.score - a.score);
  }
  return pool.slice(0, 6);
}

function difficultyRank(d: Recipe["difficulty"]) {
  return d === "easy" ? 0 : d === "normal" ? 1 : 2;
}

export type IngredientTip = {
  name: string;
  why: string;
  priority: "expiry" | "plan" | "nutrition";
};

/** Suggest buys: pair with expiring leftovers, fill plan gaps, simple nutrition cue. */
export function recommendIngredients(
  inventory: InventoryLot[],
  shoppingNeed: { id: string; name: string; need: number; unit: string }[],
): IngredientTip[] {
  const tips: IngredientTip[] = [];
  const soon = inventory.filter((l) => daysUntil(l.expiresAt) <= 3);
  const ids = new Set(inventory.map((l) => l.ingredientId));

  for (const lot of soon.slice(0, 3)) {
    tips.push({
      name: `${withParticle(lot.name, "와")} 어울리는 부재료`,
      why: `${withParticle(lot.name, "이")} 임박해요. 함께 쓰면 폐기 없이 한 끼가 완성돼요.`,
      priority: "expiry",
    });
  }

  for (const item of shoppingNeed.slice(0, 5)) {
    tips.push({
      name: `${item.name} ${item.need}${item.unit}`,
      why: "이번 주 식단에 부족해서 장보면 좋아요.",
      priority: "plan",
    });
  }

  const hasDairy = ["milk", "yogurt", "cheese"].some((id) => ids.has(id));
  const hasLeafy = ["spinach", "broccoli"].some((id) => ids.has(id));
  const hasProtein = ["chicken", "salmon", "tofu", "egg"].some((id) => ids.has(id));

  if (!hasDairy) {
    tips.push({
      name: "요거트 또는 우유",
      why: "초등 칼슘 부족이 흔해요. 간식·아침으로 보완 추천(추정).",
      priority: "nutrition",
    });
  } else if (!hasLeafy) {
    tips.push({
      name: "시금치 또는 브로콜리",
      why: "채소 섭취를 늘리기 좋아요. 볶음·계란말이·덮밥에 쓰기 쉽습니다(추정).",
      priority: "nutrition",
    });
  } else if (!hasProtein) {
    tips.push({
      name: "두부 또는 닭가슴살",
      why: "성장기 단백질 보완용으로 저녁 한 끼에 넣기 좋아요(추정).",
      priority: "nutrition",
    });
  } else {
    tips.push({
      name: "과일(사과·바나나)",
      why: "간식 슬롯에 넣으면 당 보충과 포만감에 도움이 돼요(추정).",
      priority: "nutrition",
    });
  }

  const seen = new Set<string>();
  return tips.filter((t) => {
    if (seen.has(t.name)) return false;
    seen.add(t.name);
    return true;
  });
}

function pickDiverse(
  pool: ScoredRecipe[],
  cursor: number,
  usedToday: Set<string>,
  usedRecent: string[],
): Recipe | undefined {
  if (pool.length === 0) return undefined;
  const n = pool.length;
  for (let offset = 0; offset < n; offset++) {
    const candidate = pool[(cursor + offset) % n]?.recipe;
    if (!candidate) continue;
    if (usedToday.has(candidate.id)) continue;
    if (usedRecent.includes(candidate.id) && offset < n - 1) continue;
    return candidate;
  }
  return pool[cursor % n]?.recipe;
}

/** Rebuild upcoming plan days preferring high-coverage recipes (simulated AI). Locked slots kept. */
export function rebuildPlanFromStock(
  current: PlanDay[],
  inventory: InventoryLot[],
  child: ChildProfile,
  fromDate: string,
): PlanDay[] {
  const dinnerPool = rankRecipes(inventory, child, "dinner");
  const breakfastPool = rankRecipes(inventory, child, "breakfast");
  const snackPool = rankRecipes(inventory, child, "snack");
  const lunchPool = rankRecipes(inventory, child, "lunch");

  let di = 0;
  let bi = 0;
  let si = 0;
  let li = 0;
  const recentDinner: string[] = [];
  const recentBreakfast: string[] = [];
  const recentSnack: string[] = [];
  const recentLunch: string[] = [];

  return current.map((day) => {
    if (day.date < fromDate) return day;
    const locked = day.locked ?? {};
    const usedToday = new Set<string>();
    for (const [slot, on] of Object.entries(locked)) {
      if (on && day.meals[slot as MealSlot]) usedToday.add(day.meals[slot as MealSlot]!);
    }

    const meals: PlanDay["meals"] = { ...day.meals };

    if (!locked.breakfast) {
      const breakfast = pickDiverse(breakfastPool, bi++, usedToday, recentBreakfast);
      if (breakfast) {
        meals.breakfast = breakfast.id;
        usedToday.add(breakfast.id);
        recentBreakfast.push(breakfast.id);
        if (recentBreakfast.length > 3) recentBreakfast.shift();
      } else {
        delete meals.breakfast;
      }
    } else {
      bi++;
    }

    const weekend = [0, 6].includes(new Date(day.date + "T12:00:00").getDay());
    if (!child.lunchAtSchool || weekend) {
      if (!locked.lunch) {
        const lunch = pickDiverse(lunchPool, li++, usedToday, recentLunch);
        if (lunch) {
          meals.lunch = lunch.id;
          usedToday.add(lunch.id);
          recentLunch.push(lunch.id);
          if (recentLunch.length > 3) recentLunch.shift();
        } else {
          delete meals.lunch;
        }
      } else {
        li++;
      }
    } else {
      delete meals.lunch;
    }

    if (!locked.dinner) {
      const dinner = pickDiverse(dinnerPool, di++, usedToday, recentDinner);
      if (dinner) {
        meals.dinner = dinner.id;
        usedToday.add(dinner.id);
        recentDinner.push(dinner.id);
        if (recentDinner.length > 3) recentDinner.shift();
      } else {
        delete meals.dinner;
      }
    } else {
      di++;
    }

    if (!locked.snack) {
      const snack = pickDiverse(snackPool, si++, usedToday, recentSnack);
      if (snack) {
        meals.snack = snack.id;
        usedToday.add(snack.id);
        recentSnack.push(snack.id);
        if (recentSnack.length > 3) recentSnack.shift();
      } else {
        delete meals.snack;
      }
    } else {
      si++;
    }

    return { date: day.date, meals, locked: day.locked };
  });
}

/** Regenerate only unlocked slots for a single day. */
export function regenerateDayKeepingLocks(
  day: PlanDay,
  inventory: InventoryLot[],
  child: ChildProfile,
): PlanDay {
  return rebuildPlanFromStock([day], inventory, child, day.date)[0] ?? day;
}

export function recipesUsingIngredient(ingredientId: string): Recipe[] {
  return RECIPES.filter((r) => r.ingredients.some((i) => i.ingredientId === ingredientId));
}

export type CatalogRecommendation = ScoredRecipe & {
  explanation: string;
  avoidedAllergies: string[];
  source: "rules" | "model";
};

function plannedRecipeIds(planDays: PlanDay[], fromDate: string, days = 7) {
  const end = new Date(fromDate + "T12:00:00");
  end.setDate(end.getDate() + days - 1);
  const endIso = end.toISOString().slice(0, 10);
  const ids: string[] = [];
  for (const day of planDays) {
    if (day.date < fromDate || day.date > endIso) continue;
    for (const rid of Object.values(day.meals)) {
      if (rid) ids.push(rid);
    }
  }
  return ids;
}

function objectParticle(word: string) {
  const last = word[word.length - 1];
  if (!last) return `${word}를`;
  const code = last.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return `${word}를`;
  const jong = (code - 0xac00) % 28;
  return jong === 0 ? `${word}를` : `${word}을`;
}

function ruleExplain(
  scored: ScoredRecipe,
  child: ChildProfile,
  todayDinnerName: string | undefined,
): string {
  const allergyBit =
    child.allergies.length > 0
      ? `알레르기 ${child.allergies.join(", ")}는 빼고`
      : "등록된 알레르기가 없어";
  const fridgeBit =
    scored.coverage >= 1
      ? "냉장고 재료로 바로 만들 수 있고"
      : `냉장고에 재료가 ${Math.round(scored.coverage * 100)}% 있고`;
  const planBit = todayDinnerName
    ? `오늘 식단의 ${withParticle(todayDinnerName, "와")} 겹치지 않게`
    : "이번 주 식단과 맞춰";
  return `${allergyBit} ${fridgeBit} ${planBit} 카탈로그에서 ${objectParticle(scored.recipe.name)} 골랐어요.`;
}

/**
 * 카탈로그 + 현재 식단 + 냉장고 + 알레르기로 한 끼를 고릅니다.
 * 모델 키가 없으면 규칙만 씁니다.
 */
export function recommendFromCatalog(
  inventory: InventoryLot[],
  child: ChildProfile,
  planDays: PlanDay[],
  today: string,
): CatalogRecommendation | null {
  const dinnerRanked = rankRecipes(inventory, child, "dinner");
  const ranked = dinnerRanked.length > 0 ? dinnerRanked : rankRecipes(inventory, child);
  if (ranked.length === 0) return null;

  const todayPlan = planDays.find((d) => d.date === today);
  const todayIds = new Set(
    Object.values(todayPlan?.meals ?? {}).filter(Boolean) as string[],
  );
  const weekIds = plannedRecipeIds(planDays, today);
  const weekCount = new Map<string, number>();
  for (const id of weekIds) weekCount.set(id, (weekCount.get(id) ?? 0) + 1);
  const todayDinner = todayPlan?.meals.dinner
    ? recipeById[todayPlan.meals.dinner]
    : undefined;

  const rescored = ranked.map((row) => {
    let score = row.score;
    const reasons = [...row.reasons];
    if (todayIds.has(row.recipe.id)) {
      score -= 16;
      reasons.push("오늘 식단에 이미 있음");
    } else {
      score += 8;
      reasons.push("오늘 식단과 다른 메뉴");
    }
    const repeats = weekCount.get(row.recipe.id) ?? 0;
    if (repeats >= 2) {
      score -= repeats * 6;
      reasons.push("이번 주 반복을 줄임");
    }
    if (todayDinner && row.recipe.foodType !== todayDinner.foodType) {
      score += 6;
      reasons.push(`${FOOD_TYPE_LABEL[row.recipe.foodType]}로 식단 다양화`);
    }
    const stockedMains = row.recipe.mainIngredients.filter((name) =>
      row.recipe.ingredients.some(
        (ing) =>
          ing.name === name &&
          inventory.some((lot) => lot.ingredientId === ing.ingredientId && lot.qty > 0),
      ),
    );
    if (stockedMains.length > 0) {
      score += stockedMains.length * 7;
      reasons.push(`주재료 ${stockedMains.join(", ")} 보유`);
    }
    if (row.recipe.slot === "dinner") {
      score += 12;
      reasons.push("저녁 카탈로그");
    }
    return { ...row, score, reasons };
  });

  rescored.sort((a, b) => b.score - a.score);
  const top = rescored[0];
  if (!top) return null;
  if (child.allergies.some((a) => top.recipe.allergyTags.includes(a))) {
    return null;
  }
  return {
    ...top,
    avoidedAllergies: [...child.allergies],
    source: "rules",
    explanation: ruleExplain(top, child, todayDinner?.name),
  };
}

function modelKey() {
  const key = import.meta.env.VITE_RECIPE_RANK_KEY;
  return typeof key === "string" && key.trim() ? key.trim() : "";
}

/**
 * 모델 키가 있으면 카탈로그 후보만 다시 고르거나 설명을 다듬습니다.
 * 외부 레시피 페이지는 요청하지 않습니다.
 */
export async function recommendFromCatalogMaybeModel(
  inventory: InventoryLot[],
  child: ChildProfile,
  planDays: PlanDay[],
  today: string,
): Promise<CatalogRecommendation | null> {
  const fallback = recommendFromCatalog(inventory, child, planDays, today);
  const key = modelKey();
  if (!fallback || !key) return fallback;

  const pool = rankRecipes(inventory, child)
    .filter((row) => !child.allergies.some((a) => row.recipe.allergyTags.includes(a)))
    .slice(0, 8)
    .map((row) => ({
      id: row.recipe.id,
      name: row.recipe.name,
      foodType: FOOD_TYPE_LABEL[row.recipe.foodType],
      mainIngredients: row.recipe.mainIngredients,
      allergyTags: row.recipe.allergyTags,
      servings: row.recipe.servings,
      coverage: row.coverage,
    }));

  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0,
        messages: [
          {
            role: "system",
            content:
              "You rank only the given catalog recipes. Reply with JSON {\"id\":\"...\",\"explanation\":\"...\"}. Never invent recipes or URLs.",
          },
          {
            role: "user",
            content: JSON.stringify({
              allergies: child.allergies,
              servings: child.servings ?? 3,
              todayPlan: planDays.find((d) => d.date === today)?.meals ?? {},
              fridge: inventory.map((l) => ({
                name: l.name,
                qty: l.qty,
                unit: l.unit,
              })),
              catalog: pool,
              fallbackId: fallback.recipe.id,
            }),
          },
        ],
      }),
    });
    if (!res.ok) return fallback;
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = json.choices?.[0]?.message?.content ?? "";
    const parsed = JSON.parse(content) as { id?: string; explanation?: string };
    const picked = pool.find((p) => p.id === parsed.id);
    const scored = rankRecipes(inventory, child).find((s) => s.recipe.id === picked?.id);
    if (!picked || !scored) return fallback;
    if (child.allergies.some((a) => scored.recipe.allergyTags.includes(a))) {
      return fallback;
    }
    return {
      ...scored,
      reasons: [...scored.reasons, "모델이 카탈로그 안에서 순위를 다시 봄"],
      avoidedAllergies: [...child.allergies],
      source: "model",
      explanation:
        typeof parsed.explanation === "string" && parsed.explanation.trim()
          ? parsed.explanation.trim()
          : fallback.explanation,
    };
  } catch {
    return fallback;
  }
}

export function explainSwap(fromId: string, toId: string, inventory: InventoryLot[]): string[] {
  const from = recipeById[fromId];
  const to = recipeById[toId];
  if (!from || !to) return ["대체 메뉴로 바꿨어요"];
  const ranked = rankRecipes(inventory, {
    nickname: "",
    grade: "",
    schoolLevel: "elementary",
    sex: "",
    lunchAtSchool: true,
    allergies: [],
    picky: [],
  }).find((s) => s.recipe.id === toId);
  return ranked?.reasons ?? [`${from.name} 대신 ${to.name}`];
}
