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

export type MealPickFailureDetail = {
  status?: number;
  type?: string;
  code?: string;
};

type ServerPickResponse = {
  source?: string;
  reason?: string;
  picks?: ServerPickDay[];
  detail?: MealPickFailureDetail;
};

let lastFailureDetail: MealPickFailureDetail | null = null;

export function lastMealPickFailureDetail(): MealPickFailureDetail | null {
  return lastFailureDetail;
}

export function formatMealPickFailureDetail(
  detail: MealPickFailureDetail | null,
): string {
  if (!detail) return "";
  const parts: string[] = [];
  if (detail.status) parts.push(String(detail.status));
  if (detail.type) parts.push(detail.type);
  if (detail.code) parts.push(detail.code);
  return parts.join(" · ");
}

function rememberFailureDetail(detail: MealPickFailureDetail | undefined) {
  const next: MealPickFailureDetail = {};
  const status = Number(detail?.status);
  if (Number.isInteger(status) && status >= 100 && status <= 599) next.status = status;
  const type = String(detail?.type ?? "").trim();
  if (/^[A-Za-z0-9._-]{1,64}$/.test(type) && !/^sk-/i.test(type)) next.type = type;
  const code = String(detail?.code ?? "").trim();
  if (/^[A-Za-z0-9._-]{1,64}$/.test(code) && !/^sk-/i.test(code)) next.code = code;
  lastFailureDetail = Object.keys(next).length > 0 ? next : null;
}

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
    if (!res.ok) {
      rememberFailureDetail(undefined);
      return fallback();
    }
    const body = (await res.json()) as ServerPickResponse;
    if (body.source !== "ai" || !Array.isArray(body.picks)) {
      rememberFailureDetail(body.reason === "model-failed" ? body.detail : undefined);
      return fallback();
    }
    const plan = planFromServerPicks(body.picks, child, plannedMeals, current);
    if (!plan) {
      rememberFailureDetail(undefined);
      return fallback();
    }
    rememberFailureDetail(undefined);
    return plan;
  } catch {
    rememberFailureDetail(undefined);
    return fallback();
  } finally {
    window.clearTimeout(timer);
  }
}
