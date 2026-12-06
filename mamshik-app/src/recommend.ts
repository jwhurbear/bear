import { RECIPES, daysUntil, recipeById } from "./data";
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
    if (recipe.ingredients.some((i) => blocked.has(i.name))) continue;
    if (preferredSlot && recipe.slot !== preferredSlot && preferredSlot !== "snack") {
      // allow nearby slots lightly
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
      reasons.push(`${preferredSlot === "snack" ? "간식" : "끼니"} 맞춤`);
    }
    if (recipe.minutes <= 15) {
      score += 6;
      reasons.push("빠른 조리");
    }
    if (reasons.length === 0) reasons.push("아이 프로필 기준 후보");
    scored.push({ recipe, score, reasons, coverage, missing });
  }

  return scored.sort((a, b) => b.score - a.score);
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

  for (const lot of soon.slice(0, 3)) {
    tips.push({
      name: `${lot.name}와 어울리는 부재료`,
      why: `${lot.name}이(가) 임박해요. 함께 쓰면 폐기 없이 한 끼가 완성돼요.`,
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

  const hasDairy = inventory.some((l) => ["milk", "yogurt", "cheese"].includes(l.ingredientId));
  if (!hasDairy) {
    tips.push({
      name: "요거트 또는 우유",
      why: "초등 칼슘 부족이 흔해요. 간식·아침으로 보완 추천(추정).",
      priority: "nutrition",
    });
  }

  // de-dupe by name
  const seen = new Set<string>();
  return tips.filter((t) => {
    if (seen.has(t.name)) return false;
    seen.add(t.name);
    return true;
  });
}

/** Rebuild upcoming plan days preferring high-coverage recipes (simulated AI). */
export function rebuildPlanFromStock(
  current: PlanDay[],
  inventory: InventoryLot[],
  child: ChildProfile,
  fromDate: string,
): PlanDay[] {
  const dinnerPool = rankRecipes(inventory, child, "dinner");
  const breakfastPool = rankRecipes(inventory, child, "breakfast");
  const snackPool = rankRecipes(inventory, child, "snack");

  let di = 0;
  let bi = 0;
  let si = 0;

  return current.map((day) => {
    if (day.date < fromDate) return day;
    const dinner = dinnerPool[di++ % Math.max(dinnerPool.length, 1)]?.recipe;
    const breakfast = breakfastPool[bi++ % Math.max(breakfastPool.length, 1)]?.recipe;
    const snack = snackPool[si++ % Math.max(snackPool.length, 1)]?.recipe;
    const weekend = [0, 6].includes(new Date(day.date + "T12:00:00").getDay());
    return {
      date: day.date,
      meals: {
        breakfast: breakfast?.id ?? day.meals.breakfast,
        ...(weekend && !child.lunchAtSchool
          ? { lunch: day.meals.lunch ?? "r10" }
          : child.lunchAtSchool
            ? {}
            : { lunch: day.meals.lunch }),
        dinner: dinner?.id ?? day.meals.dinner,
        snack: snack?.id ?? day.meals.snack,
      },
    };
  });
}

export function recipesUsingIngredient(ingredientId: string): Recipe[] {
  return RECIPES.filter((r) => r.ingredients.some((i) => i.ingredientId === ingredientId));
}

export function explainSwap(fromId: string, toId: string, inventory: InventoryLot[]): string[] {
  const from = recipeById[fromId];
  const to = recipeById[toId];
  if (!from || !to) return ["대체 메뉴로 바꿨어요"];
  const ranked = rankRecipes(inventory, {
    nickname: "",
    grade: "",
    sex: "",
    lunchAtSchool: true,
    allergies: [],
    picky: [],
  }).find((s) => s.recipe.id === toId);
  return ranked?.reasons ?? [`${from.name} 대신 ${to.name}`];
}
