import {
  INGREDIENT_ALLERGY,
  dateOffset,
  monthSkeleton,
  packForIngredient,
  recipeById,
} from "./data";
import { rebuildPlanFromStock } from "./recommend";
import type {
  ChildProfile,
  CookDeduction,
  CookRecord,
  CoreMealSlot,
  IngredientUse,
  InventoryLot,
  MealSlot,
  PlanDay,
  Recipe,
} from "./types";

export const CORE_MEAL_SLOTS: CoreMealSlot[] = ["breakfast", "lunch", "dinner"];

export const DEFAULT_PLANNED_MEALS: CoreMealSlot[] = ["dinner"];

export function isCoreMealSlot(slot: string): slot is CoreMealSlot {
  return slot === "breakfast" || slot === "lunch" || slot === "dinner";
}

export function normalizePlannedMeals(raw?: readonly string[]): CoreMealSlot[] {
  const wanted = new Set((raw ?? []).filter(isCoreMealSlot));
  const ordered = CORE_MEAL_SLOTS.filter((slot) => wanted.has(slot));
  return ordered.length > 0 ? ordered : [...DEFAULT_PLANNED_MEALS];
}

export function plannedMealSet(plannedMeals?: readonly string[]) {
  return new Set(normalizePlannedMeals(plannedMeals));
}

/** Drop breakfast/lunch/dinner that the user did not set. Snack stays unused in shopping. */
export function alignPlanToMeals(
  planDays: PlanDay[],
  plannedMeals?: readonly string[],
): PlanDay[] {
  const allowed = plannedMealSet(plannedMeals);
  return planDays.map((day) => {
    const meals: PlanDay["meals"] = {};
    for (const slot of CORE_MEAL_SLOTS) {
      if (allowed.has(slot) && day.meals[slot]) meals[slot] = day.meals[slot];
    }
    const locked: PlanDay["locked"] = {};
    for (const slot of CORE_MEAL_SLOTS) {
      if (allowed.has(slot) && day.locked?.[slot]) locked[slot] = true;
    }
    return { date: day.date, meals, locked };
  });
}

export function isWeekendIso(date: string) {
  const day = new Date(date + "T12:00:00").getDay();
  return day === 0 || day === 6;
}

export function lunchIsSchoolMeal(child: ChildProfile, date: string) {
  return child.lunchAtSchool && !isWeekendIso(date);
}

export function planNeedsMealFill(
  planDays: PlanDay[],
  plannedMeals: readonly string[] | undefined,
  child: ChildProfile,
) {
  const allowed = normalizePlannedMeals(plannedMeals);
  return planDays.some((day) =>
    allowed.some((slot) => {
      if (slot === "lunch" && lunchIsSchoolMeal(child, day.date)) return false;
      return !day.meals[slot];
    }),
  );
}

export const BASE_SERVINGS = 3;

export type ShopNeedItem = {
  id: string;
  name: string;
  need: number;
  have: number;
  planNeed: number;
  unit: string;
};

export function roundQty(n: number) {
  return Math.round(n * 10) / 10;
}

export function servingScale(servings?: number) {
  const n = servings && servings > 0 ? servings : BASE_SERVINGS;
  return n / BASE_SERVINGS;
}

export function todayIso() {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return d.toISOString().slice(0, 10);
}

export function cookKey(date: string, slot: MealSlot) {
  return `${date}:${slot}`;
}

export function recipeAllowed(recipe: Recipe, child: ChildProfile) {
  if (recipe.allergyUncertain && child.allergies.length > 0) return false;
  if (recipe.allergyTags.some((t) => child.allergies.includes(t))) return false;
  const blocked = new Set([...child.allergies, ...child.picky]);
  if (recipe.ingredientsText) {
    for (const name of blocked) {
      if (name && recipe.ingredientsText.includes(name)) return false;
    }
  }
  for (const ing of recipe.ingredients) {
    if (blocked.has(ing.name)) return false;
    const tag = INGREDIENT_ALLERGY[ing.ingredientId];
    if (tag && child.allergies.includes(tag)) return false;
  }
  return true;
}

export function ingredientBlocked(ingredientId: string, name: string, child: ChildProfile) {
  const blocked = new Set([...child.allergies, ...child.picky]);
  if (blocked.has(name)) return true;
  const tag = INGREDIENT_ALLERGY[ingredientId];
  return Boolean(tag && child.allergies.includes(tag));
}

export function scaledIngredients(recipe: Recipe, servings?: number): IngredientUse[] {
  const scale = servingScale(servings);
  return recipe.ingredients.map((ing) => ({
    ingredientId: ing.ingredientId,
    name: ing.name,
    qty: roundQty(ing.qty * scale),
    unit: ing.unit,
  }));
}

export function stockQtyMap(inventory: InventoryLot[]) {
  const m = new Map<string, number>();
  for (const lot of inventory) {
    m.set(lot.ingredientId, roundQty((m.get(lot.ingredientId) ?? 0) + lot.qty));
  }
  return m;
}

const PANTRY_IDS = new Set([
  "rice",
  "flour",
  "potato",
  "sweetpotato",
  "onion",
  "doenjang",
  "cereal",
  "seaweed",
]);

export function storageForIngredient(ingredientId: string) {
  if (ingredientId === "chicken" || ingredientId === "salmon") return "freezer" as const;
  if (PANTRY_IDS.has(ingredientId)) return "pantry" as const;
  if (ingredientId === "banana" || ingredientId === "apple") return "counter" as const;
  return "fridge" as const;
}

export function pruneShopChecked(checked: string[], items: { id: string }[]) {
  const ids = new Set(items.map((i) => i.id));
  return checked.filter((id) => ids.has(id));
}

export function usageCovered(usage: IngredientUse[], stock: Map<string, number>) {
  return usage.every((ing) => (stock.get(ing.ingredientId) ?? 0) + 1e-6 >= ing.qty);
}

export function generateMonthlyPlan(
  child: ChildProfile,
  inventory: InventoryLot[],
  fromDate = todayIso(),
  plannedMeals: readonly string[] = DEFAULT_PLANNED_MEALS,
  current: PlanDay[] = monthSkeleton(),
): PlanDay[] {
  return rebuildPlanFromStock(
    current,
    inventory,
    child,
    fromDate,
    plannedMeals,
  );
}

export function planCoversToday(planDays: PlanDay[], today = todayIso()) {
  return planDays.some((d) => d.date === today);
}

export function planHasBlockedRecipe(
  planDays: PlanDay[],
  child: ChildProfile,
  plannedMeals: readonly string[] = DEFAULT_PLANNED_MEALS,
) {
  const allowed = plannedMealSet(plannedMeals);
  for (const day of planDays) {
    for (const slot of CORE_MEAL_SLOTS) {
      if (!allowed.has(slot)) continue;
      const rid = day.meals[slot];
      if (!rid) continue;
      const recipe = recipeById[rid];
      if (!recipe || !recipe.govSeq || !recipeAllowed(recipe, child)) return true;
    }
  }
  return false;
}

export function familyPlanDriversChanged(a: ChildProfile, b: ChildProfile) {
  return (
    a.schoolLevel !== b.schoolLevel ||
    a.grade !== b.grade ||
    a.lunchAtSchool !== b.lunchAtSchool ||
    a.allergies.join("|") !== b.allergies.join("|") ||
    a.picky.join("|") !== b.picky.join("|")
  );
}

export function cookedSlotSet(cooked: CookRecord[]) {
  return new Set(cooked.map((c) => cookKey(c.date, c.slot)));
}

export function findCook(cooked: CookRecord[], date: string, slot: MealSlot) {
  return cooked.find((c) => c.date === date && c.slot === slot);
}

/** This week's remaining (not yet cooked) plan ingredients, scaled by servings. */
export function weekIngredientNeed(
  planDays: PlanDay[],
  servings: number | undefined,
  cooked: CookRecord[],
  fromDate = todayIso(),
  days = 7,
  plannedMeals: readonly string[] = DEFAULT_PLANNED_MEALS,
) {
  const cookedSlots = cookedSlotSet(cooked);
  const allowed = plannedMealSet(plannedMeals);
  const end = new Date(fromDate + "T12:00:00");
  end.setDate(end.getDate() + days - 1);
  const endIso = end.toISOString().slice(0, 10);
  const need = new Map<string, IngredientUse>();

  for (const day of planDays) {
    if (day.date < fromDate || day.date > endIso) continue;
    for (const slot of CORE_MEAL_SLOTS) {
      if (!allowed.has(slot)) continue;
      const rid = day.meals[slot];
      if (!rid) continue;
      if (cookedSlots.has(cookKey(day.date, slot))) continue;
      const recipe = recipeById[rid];
      if (!recipe) continue;
      for (const ing of scaledIngredients(recipe, servings)) {
        const prev = need.get(ing.ingredientId) ?? {
          ingredientId: ing.ingredientId,
          name: ing.name,
          qty: 0,
          unit: ing.unit,
        };
        prev.qty = roundQty(prev.qty + ing.qty);
        need.set(ing.ingredientId, prev);
      }
    }
  }
  return need;
}

export function shoppingList(
  planDays: PlanDay[],
  inventory: InventoryLot[],
  servings: number | undefined,
  cooked: CookRecord[],
  child: ChildProfile,
  fromDate = todayIso(),
  plannedMeals: readonly string[] = DEFAULT_PLANNED_MEALS,
): ShopNeedItem[] {
  const need = weekIngredientNeed(
    planDays,
    servings,
    cooked,
    fromDate,
    7,
    plannedMeals,
  );
  const stock = stockQtyMap(inventory);
  const items: ShopNeedItem[] = [];
  for (const [id, n] of need) {
    if (ingredientBlocked(id, n.name, child)) continue;
    const have = stock.get(id) ?? 0;
    const deficit = Math.max(0, roundQty(n.qty - have));
    if (deficit > 0) {
      items.push({
        id,
        name: n.name,
        need: deficit,
        have,
        planNeed: n.qty,
        unit: n.unit,
      });
    }
  }
  return items.sort((a, b) => a.name.localeCompare(b.name, "ko"));
}

export function inboundLotsFromShopping(
  items: ShopNeedItem[],
  checkedIds: string[],
  now = Date.now(),
): InventoryLot[] {
  const lots: InventoryLot[] = [];
  for (const id of checkedIds) {
    const item = items.find((s) => s.id === id);
    if (!item) continue;
    const pack = packForIngredient(id, {
      name: item.name,
      need: item.need,
      unit: item.unit,
    });
    const qty = roundQty(Math.max(pack.qty, item.need));
    lots.push({
      id: `l${now}-${id}`,
      ingredientId: id,
      name: pack.name,
      qty,
      unit: item.unit,
      expiresAt: dateOffset(pack.shelfDays),
      estimated: false,
      storagePlace: storageForIngredient(id),
    });
  }
  return lots;
}

export function deductUsage(
  inventory: InventoryLot[],
  usage: IngredientUse[],
): { inventory: InventoryLot[]; deductions: CookDeduction[] } {
  let inv = inventory.map((lot) => ({ ...lot }));
  const deductions: CookDeduction[] = [];

  for (const ing of usage) {
    let left = ing.qty;
    const order = inv
      .map((lot, index) => ({ lot, index }))
      .filter(({ lot }) => lot.ingredientId === ing.ingredientId && lot.qty > 0)
      .sort((a, b) => a.lot.expiresAt.localeCompare(b.lot.expiresAt));

    for (const { index } of order) {
      if (left <= 0) break;
      const lot = inv[index];
      const use = Math.min(lot.qty, left);
      left = roundQty(left - use);
      deductions.push({
        lotId: lot.id,
        ingredientId: lot.ingredientId,
        name: lot.name,
        qty: roundQty(use),
        unit: lot.unit,
        expiresAt: lot.expiresAt,
        estimated: lot.estimated,
        storagePlace: lot.storagePlace,
        brand: lot.brand,
        openedAt: lot.openedAt,
      });
      inv[index] = {
        ...lot,
        qty: roundQty(lot.qty - use),
        estimated: true,
      };
    }
  }

  return {
    inventory: inv.filter((l) => l.qty > 0),
    deductions,
  };
}

export function restoreDeductions(
  inventory: InventoryLot[],
  deductions: CookDeduction[],
): InventoryLot[] {
  const inv = inventory.map((lot) => ({ ...lot }));
  for (const d of deductions) {
    const idx = inv.findIndex((l) => l.id === d.lotId);
    if (idx >= 0) {
      inv[idx] = {
        ...inv[idx],
        qty: roundQty(inv[idx].qty + d.qty),
        estimated: d.estimated,
      };
    } else {
      inv.push({
        id: d.lotId,
        ingredientId: d.ingredientId,
        name: d.name,
        qty: d.qty,
        unit: d.unit,
        expiresAt: d.expiresAt,
        estimated: d.estimated,
        storagePlace: d.storagePlace ?? "fridge",
        brand: d.brand,
        openedAt: d.openedAt,
      });
    }
  }
  return inv.filter((l) => l.qty > 0);
}

export function applyCook(args: {
  inventory: InventoryLot[];
  cookedMeals: CookRecord[];
  date: string;
  slot: MealSlot;
  recipe: Recipe;
  servings: number;
  usage: IngredientUse[];
}): { inventory: InventoryLot[]; cookedMeals: CookRecord[] } {
  const existing = findCook(args.cookedMeals, args.date, args.slot);
  let inventory = args.inventory;
  let cookedMeals = args.cookedMeals;
  if (existing) {
    inventory = restoreDeductions(inventory, existing.deductions);
    cookedMeals = cookedMeals.filter((c) => c.id !== existing.id);
  }
  const { inventory: nextInv, deductions } = deductUsage(inventory, args.usage);
  const record: CookRecord = {
    id: `cook-${args.date}-${args.slot}-${Date.now()}`,
    date: args.date,
    slot: args.slot,
    recipeId: args.recipe.id,
    recipeName: args.recipe.name,
    servings: args.servings,
    usage: args.usage.map((u) => ({ ...u })),
    deductions,
    cookedAt: new Date().toISOString(),
  };
  return { inventory: nextInv, cookedMeals: [...cookedMeals, record] };
}

export function cancelCook(
  inventory: InventoryLot[],
  cookedMeals: CookRecord[],
  cookId: string,
): { inventory: InventoryLot[]; cookedMeals: CookRecord[] } {
  const existing = cookedMeals.find((c) => c.id === cookId);
  if (!existing) return { inventory, cookedMeals };
  return {
    inventory: restoreDeductions(inventory, existing.deductions),
    cookedMeals: cookedMeals.filter((c) => c.id !== cookId),
  };
}

export function restoreAllCooks(
  inventory: InventoryLot[],
  cookedMeals: CookRecord[],
): InventoryLot[] {
  return cookedMeals.reduce(
    (inv, cook) => restoreDeductions(inv, cook.deductions),
    inventory,
  );
}

export function ingredientReady(
  usage: IngredientUse[],
  stock: Map<string, number>,
): { ready: number; total: number; missing: string[] } {
  const missing: string[] = [];
  let ready = 0;
  for (const ing of usage) {
    if ((stock.get(ing.ingredientId) ?? 0) + 1e-6 >= ing.qty) ready += 1;
    else missing.push(ing.name);
  }
  return { ready, total: usage.length, missing };
}
