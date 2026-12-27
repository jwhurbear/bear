import { monthSkeleton } from "./data";
import { lookupMealRecipe } from "./govPlan";
import {
  CORE_MEAL_SLOTS,
  generateMonthlyPlan,
  lunchIsSchoolMeal,
  normalizePlannedMeals,
  recipeAllowed,
  todayIso,
} from "./loop";
import type { ChildProfile, CoreMealSlot, InventoryLot, PlanDay } from "./types";

type ServerPickDay = {
  date?: string;
  meals?: Partial<Record<CoreMealSlot, string>>;
};

type ServerPickResponse = {
  source?: string;
  picks?: ServerPickDay[];
};

function neededSlots(
  date: string,
  child: ChildProfile,
  plannedMeals: readonly string[],
): CoreMealSlot[] {
  return normalizePlannedMeals(plannedMeals).filter(
    (slot) => !(slot === "lunch" && lunchIsSchoolMeal(child, date)),
  );
}

export function planFromServerPicks(
  picks: ServerPickDay[],
  child: ChildProfile,
  plannedMeals: readonly string[],
  current: PlanDay[] = monthSkeleton(),
): PlanDay[] | null {
  const byDate = new Map(
    picks
      .filter((row) => row?.date)
      .map((row) => [String(row.date), row.meals ?? {}]),
  );
  const next: PlanDay[] = [];
  for (const day of current) {
    const locked = day.locked ?? {};
    const meals: PlanDay["meals"] = {};
    const picked = byDate.get(day.date) ?? {};
    for (const slot of CORE_MEAL_SLOTS) {
      if (!normalizePlannedMeals(plannedMeals).includes(slot)) continue;
      if (slot === "lunch" && lunchIsSchoolMeal(child, day.date)) continue;
      if (locked[slot] && day.meals[slot]) {
        meals[slot] = day.meals[slot];
        continue;
      }
      const id = picked[slot];
      const recipe = lookupMealRecipe(id);
      if (!id || !recipe || !recipeAllowed(recipe, child)) return null;
      const slots = recipe.slots?.length ? recipe.slots : [recipe.slot];
      if (!slots.includes(slot)) return null;
      meals[slot] = id;
    }
    if (neededSlots(day.date, child, plannedMeals).some((slot) => !meals[slot])) {
      return null;
    }
    next.push({ date: day.date, meals, locked: day.locked });
  }
  return next;
}

export async function generateDefaultPlan(
  child: ChildProfile,
  inventory: InventoryLot[],
  fromDate = todayIso(),
  plannedMeals: readonly string[] = ["dinner"],
  current: PlanDay[] = monthSkeleton(),
): Promise<PlanDay[]> {
  const fallback = () =>
    generateMonthlyPlan(child, inventory, fromDate, plannedMeals, current);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 25_000);
  try {
    const res = await fetch("/api/meal-picks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        allergies: child.allergies,
        picky: child.picky,
        plannedMeals: normalizePlannedMeals(plannedMeals),
        lunchAtSchool: child.lunchAtSchool,
        schoolLevel: child.schoolLevel,
        servings: child.servings ?? 3,
        dates: current.map((day) => day.date),
      }),
    });
    if (!res.ok) return fallback();
    const body = (await res.json()) as ServerPickResponse;
    if (body.source !== "ai" || !Array.isArray(body.picks)) return fallback();
    return planFromServerPicks(body.picks, child, plannedMeals, current) ?? fallback();
  } catch {
    return fallback();
  } finally {
    window.clearTimeout(timer);
  }
}
