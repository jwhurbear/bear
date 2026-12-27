import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CameraInbound } from "./CameraInbound";
import { CatalogOverlay } from "./ShareCatalog";
import {
  ALLERGY_OPTIONS,
  DEFAULT_CHILD,
  DIFFICULTY_LABEL,
  FOOD_TYPE_LABEL,
  FRIDGE_QUICK_SEEDS,
  GRADE_BY_LEVEL,
  INITIAL_INVENTORY,
  monthSkeleton,
  SCHOOL_LEVEL_LABEL,
  SLOT_LABEL,
  STORAGE_LABEL,
  dateOffset,
  daysUntil,
  offersForIngredient,
  packForIngredient,
  recipeById,
  schoolLevelFromGrade,
} from "./data";
import { downloadMonthlyPlanPdf } from "./planPdf";
import { govImageSrc, loadGovMealRecipes, lookupMealRecipe } from "./govPlan";
import {
  formatMealPickFailureDetail,
  generateDefaultPlan,
  lastMealPickFailureDetail,
} from "./mealPick";
import {
  alignPlanToMeals,
  applyCook,
  cancelCook,
  CORE_MEAL_SLOTS,
  DEFAULT_PLANNED_MEALS,
  familyPlanDriversChanged,
  restoreDeductions,
  findCook,
  generateMonthlyPlan,
  inboundLotsFromShopping,
  normalizePlannedMeals,
  planNeedsMealFill,
  restoreAllCooks,
  ingredientReady,
  planCoversToday,
  planHasBlockedRecipe,
  pruneShopChecked,
  scaledIngredients,
  shoppingList,
  stockQtyMap,
  todayIso,
  usageCovered,
  type ShopNeedItem,
} from "./loop";
import {
  recommendFromCatalog,
  swapAlternatives,
  type CatalogRecommendation,
  type SwapMode,
} from "./recommend";
import type {
  AppData,
  ChildProfile,
  CookRecord,
  CoreMealSlot,
  IngredientUse,
  InventoryLot,
  MealSlot,
  Recipe,
  SchoolLevel,
  StoragePlace,
  TabId,
} from "./types";

const STORAGE_KEY = "mamshik-mvp-v4-loop";

function normalizeData(raw: AppData): AppData {
  const grade = raw.child?.grade ?? "초2";
  const child: ChildProfile = {
    ...DEFAULT_CHILD,
    ...raw.child,
    grade,
    schoolLevel: raw.child?.schoolLevel ?? schoolLevelFromGrade(grade),
    servings: raw.child?.servings ?? 3,
    allergies: raw.child?.allergies ?? [],
    picky: raw.child?.picky ?? [],
  };
  const inventory = (raw.inventory ?? INITIAL_INVENTORY).map((l) => ({
    ...l,
    estimated: l.estimated ?? true,
    storagePlace: l.storagePlace ?? "fridge",
  }));
  const plannedMeals = normalizePlannedMeals(raw.plannedMeals);
  let planDays = alignPlanToMeals(raw.planDays ?? [], plannedMeals);
  let cookedMeals = raw.cookedMeals ?? [];
  let nextInventory: InventoryLot[] = inventory;
  const droppedCooks = cookedMeals.filter(
    (c) => c.slot === "snack" || !plannedMeals.includes(c.slot),
  );
  if (droppedCooks.length > 0) {
    nextInventory = restoreAllCooks(nextInventory, droppedCooks);
    cookedMeals = cookedMeals.filter(
      (c) => c.slot !== "snack" && plannedMeals.includes(c.slot),
    );
  }
  if (
    planDays.length < 28 ||
    !planCoversToday(planDays) ||
    planHasBlockedRecipe(planDays, child, plannedMeals) ||
    planNeedsMealFill(planDays, plannedMeals, child)
  ) {
    nextInventory = restoreAllCooks(nextInventory, cookedMeals);
    cookedMeals = [];
    planDays = generateMonthlyPlan(child, nextInventory, todayIso(), plannedMeals);
  }
  const cooked = cookedMeals;
  const shopChecked = pruneShopChecked(
    raw.shopChecked ?? [],
    shoppingList(
      planDays,
      nextInventory,
      child.servings,
      cooked,
      child,
      todayIso(),
      plannedMeals,
    ),
  );
  return {
    ...raw,
    child,
    horizon: "monthly",
    inventory: nextInventory,
    planDays,
    plannedMeals,
    shopChecked,
    savedPlans: raw.savedPlans ?? {},
    mockAlertsEnabled: raw.mockAlertsEnabled ?? true,
    cookedMeals: cooked,
  };
}

function loadData(): AppData | null {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ??
      localStorage.getItem("mamshik-mvp-v3-doc") ??
      localStorage.getItem("mamshik-mvp-v2") ??
      localStorage.getItem("mamshik-mvp-v1");
    return raw ? normalizeData(JSON.parse(raw) as AppData) : null;
  } catch {
    return null;
  }
}

function saveData(data: AppData) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

function freshData(): AppData {
  return {
    onboarded: false,
    child: DEFAULT_CHILD,
    horizon: "monthly",
    inventory: INITIAL_INVENTORY,
    planDays: monthSkeleton(),
    plannedMeals: [...DEFAULT_PLANNED_MEALS],
    shopChecked: [],
    savedPlans: {},
    mockAlertsEnabled: true,
    cookedMeals: [],
  };
}

export default function App() {
  const [data, setData] = useState<AppData>(() => loadData() ?? freshData());
  const dataRef = useRef(data);
  const [tab, setTab] = useState<TabId>("today");
  const [onStep, setOnStep] = useState(0);
  const [selectedDate, setSelectedDate] = useState(todayIso());
  const [stack, setStack] = useState<
    | null
    | { type: "menu"; recipeId: string; slot: MealSlot; date?: string }
    | { type: "swap"; date: string; slot: MealSlot; recipeId: string }
    | { type: "inbound" }
    | { type: "camera" }
    | { type: "editLot"; lotId: string }
    | { type: "settings" }
    | { type: "catalog"; foodType?: string }
  >(null);
  const [swapMode, setSwapMode] = useState<SwapMode>("any");
  const [cookRecipe, setCookRecipe] = useState<{
    recipe: Recipe;
    slot: MealSlot;
    date: string;
    cookId?: string;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [govReady, setGovReady] = useState(false);
  const [govError, setGovError] = useState("");
  const [mealPickFailure, setMealPickFailure] = useState("");

  const noteMealPickFailure = () => {
    setMealPickFailure(formatMealPickFailureDetail(lastMealPickFailureDetail()));
  };

  const cleanData = (next: AppData): AppData => {
    const shopChecked = pruneShopChecked(
      next.shopChecked,
      shoppingList(
        next.planDays,
        next.inventory,
        next.child.servings,
        next.cookedMeals,
        next.child,
        todayIso(),
        next.plannedMeals,
      ),
    );
    return { ...next, shopChecked };
  };

  const persist = (next: AppData) => {
    const cleaned = cleanData(next);
    dataRef.current = cleaned;
    setData(cleaned);
    saveData(cleaned);
  };

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2200);
  };

  useEffect(() => {
    let cancelled = false;
    setGovError("");
    void loadGovMealRecipes()
      .then(({ recipes }) => {
        if (cancelled) return;
        if (recipes.length === 0) {
          setGovError("식품안전나라 메인 요리 레시피를 찾지 못했어요");
          setGovReady(false);
          return;
        }
        const current = dataRef.current;
        const planned = normalizePlannedMeals(current.plannedMeals);
        const needsGovPlan = current.planDays.some((day) =>
          planned.some((slot) => {
            if (
              slot === "lunch" &&
              current.child.lunchAtSchool &&
              ![0, 6].includes(new Date(day.date + "T12:00:00").getDay())
            ) {
              return false;
            }
            const id = day.meals[slot];
            return !id || !lookupMealRecipe(id);
          }),
        );
        if (needsGovPlan || current.planDays.length < 28) {
          void generateDefaultPlan(
            current.child,
            current.inventory,
            todayIso(),
            planned,
          ).then((planDays) => {
            if (cancelled) return;
            persist({
              ...dataRef.current,
              planDays,
              cookedMeals: [],
              shopChecked: [],
            });
            noteMealPickFailure();
            setGovReady(true);
          });
          return;
        }
        setGovReady(true);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setGovReady(false);
        setGovError(
          error instanceof Error
            ? error.message
            : "식품안전나라 레시피를 불러오지 못했어요",
        );
      });
    return () => {
      cancelled = true;
    };
    // Load the government catalog once on startup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const todayPlan =
    data.planDays.find((d) => d.date === todayIso()) ?? data.planDays[0];
  const selectedPlan =
    data.planDays.find((d) => d.date === selectedDate) ?? todayPlan;
  const stock = useMemo(() => stockQtyMap(data.inventory), [data.inventory]);

  const shopping = useMemo(
    () =>
      shoppingList(
        data.planDays,
        data.inventory,
        data.child.servings,
        data.cookedMeals,
        data.child,
        todayIso(),
        data.plannedMeals,
      ),
    [data.planDays, data.inventory, data.child, data.cookedMeals, data.plannedMeals],
  );

  const plannedMeals = normalizePlannedMeals(data.plannedMeals);
  const focusMeal: CoreMealSlot = plannedMeals.includes("dinner")
    ? "dinner"
    : plannedMeals[0];

  const recommendation = useMemo(
    () =>
      recommendFromCatalog(
        data.inventory,
        data.child,
        data.planDays,
        todayIso(),
        focusMeal,
      ),
    [data.inventory, data.child, data.planDays, focusMeal, govReady],
  );

  const confirmCook = (usage: IngredientUse[], servings: number) => {
    if (!cookRecipe) return;
    const stockNow = cookRecipe.cookId
      ? stockQtyMap(
          restoreDeductions(
            data.inventory,
            data.cookedMeals.find((c) => c.id === cookRecipe.cookId)?.deductions ??
              [],
          ),
        )
      : stock;
    if (!usageCovered(usage, stockNow)) {
      showToast("부족한 재료가 있어 조리 완료할 수 없어요");
      return;
    }
    const next = applyCook({
      inventory: data.inventory,
      cookedMeals: data.cookedMeals,
      date: cookRecipe.date,
      slot: cookRecipe.slot,
      recipe: cookRecipe.recipe,
      servings,
      usage,
    });
    persist({
      ...data,
      child: { ...data.child, servings },
      inventory: next.inventory,
      cookedMeals: next.cookedMeals,
    });
    setCookRecipe(null);
    setStack(null);
    showToast(
      cookRecipe.cookId
        ? "사용량을 고쳐 재고를 다시 맞췄어요"
        : "조리 완료 · 재고를 차감했어요",
    );
  };

  const undoCook = (cookId: string) => {
    const next = cancelCook(data.inventory, data.cookedMeals, cookId);
    persist({ ...data, inventory: next.inventory, cookedMeals: next.cookedMeals });
    setCookRecipe(null);
    showToast("조리를 취소하고 재고를 되돌렸어요");
  };

  const applySwap = (date: string, slot: MealSlot, recipeId: string) => {
    const planDays = data.planDays.map((d) =>
      d.date === date
        ? {
            ...d,
            meals: { ...d.meals, [slot]: recipeId },
            locked: { ...d.locked, [slot]: true },
          }
        : d,
    );
    const existing = findCook(data.cookedMeals, date, slot);
    const inventory = existing
      ? restoreDeductions(data.inventory, existing.deductions)
      : data.inventory;
    const cookedMeals = data.cookedMeals.filter(
      (c) => !(c.date === date && c.slot === slot),
    );
    persist({ ...data, inventory, planDays, cookedMeals, shopChecked: [] });
    setStack(null);
    showToast(`${recipeById[recipeId]?.name ?? "메뉴"}(으)로 바꿨어요`);
  };

  const buyCheckedInbound = () => {
    const lots = inboundLotsFromShopping(shopping, data.shopChecked);
    if (lots.length === 0) {
      showToast("체크한 재료가 없어요");
      return;
    }
    persist({
      ...data,
      inventory: [...data.inventory, ...lots],
      shopChecked: [],
    });
    setTab("fridge");
    showToast(`${lots.length}개 구매분을 냉장고에 넣었어요`);
  };

  const applyChild = (child: ChildProfile) => {
    if (familyPlanDriversChanged(data.child, child)) {
      const inventory = restoreAllCooks(data.inventory, data.cookedMeals);
      void generateDefaultPlan(child, inventory, todayIso(), plannedMeals).then(
        (planDays) => {
          persist({
            ...dataRef.current,
            child,
            inventory,
            planDays,
            shopChecked: [],
            cookedMeals: [],
          });
          noteMealPickFailure();
          showToast("가족 설정에 맞춰 월간 식단을 다시 만들었어요");
        },
      );
      return;
    }
    persist({ ...data, child });
  };

  const applyPlannedMeals = (
    resolve: CoreMealSlot[] | ((current: CoreMealSlot[]) => CoreMealSlot[]),
  ) => {
    const prev = dataRef.current;
    const current = normalizePlannedMeals(prev.plannedMeals);
    const nextMeals = normalizePlannedMeals(
      typeof resolve === "function" ? resolve(current) : resolve,
    );
    if (nextMeals.join("|") === current.join("|")) return;
    const removed = current.filter((slot) => !nextMeals.includes(slot));
    const dropped = prev.cookedMeals.filter(
      (cook) => cook.slot === "snack" || removed.includes(cook.slot as CoreMealSlot),
    );
    const inventory =
      dropped.length > 0 ? restoreAllCooks(prev.inventory, dropped) : prev.inventory;
    const cookedMeals = prev.cookedMeals.filter(
      (cook) => cook.slot !== "snack" && nextMeals.includes(cook.slot as CoreMealSlot),
    );
    void generateDefaultPlan(
      prev.child,
      inventory,
      todayIso(),
      nextMeals,
      prev.planDays,
    ).then((planDays) => {
      persist({
        ...dataRef.current,
        inventory,
        cookedMeals,
        plannedMeals: nextMeals,
        planDays,
      });
      noteMealPickFailure();
      showToast(`${nextMeals.map((slot) => SLOT_LABEL[slot]).join(" · ")} 식단으로 맞췄어요`);
    });
  };

  const updateLot = (lotId: string, patch: Partial<InventoryLot>) => {
    const inventory = data.inventory
      .map((l) => (l.id === lotId ? { ...l, ...patch } : l))
      .filter((l) => l.qty > 0);
    persist({ ...data, inventory });
  };

  const saveInboundLot = (lot: InventoryLot) => {
    persist({ ...data, inventory: [...data.inventory, lot] });
    setStack(null);
    setTab("fridge");
    showToast(`${lot.name}을(를) 냉장고에 넣었어요`);
  };

  if (!govReady) {
    return (
      <div className="app-shell">
        <div className="phone">
          <div className="screen no-tab">
            <h1 className="h1">해줄게</h1>
            <p className="lead">
              {govError || "식품안전나라 레시피로 식단을 준비하고 있어요."}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!data.onboarded) {
    return (
      <div className="app-shell">
        <div className="phone">
          <Onboarding
            step={onStep}
            setStep={setOnStep}
            child={data.child}
            setChild={(child) => persist({ ...data, child })}
            onFinish={() => {
              void generateDefaultPlan(
                data.child,
                data.inventory,
                todayIso(),
                DEFAULT_PLANNED_MEALS,
              ).then((planDays) => {
                persist({
                  ...dataRef.current,
                  onboarded: true,
                  horizon: "monthly",
                  planDays,
                  plannedMeals: [...DEFAULT_PLANNED_MEALS],
                  cookedMeals: [],
                  shopChecked: [],
                });
                noteMealPickFailure();
                setTab("today");
              });
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <div className="phone">
        {tab === "today" && (
          <TodayScreen
            data={data}
            todayPlan={todayPlan}
            stock={stock}
            shopNeedCount={shopping.length}
            onOpenMenu={(recipeId, slot) =>
              setStack({ type: "menu", recipeId, slot, date: todayPlan.date })
            }
            plannedMeals={plannedMeals}
            cookedMeals={data.cookedMeals}
            onCook={(recipe, slot) =>
              setCookRecipe({ recipe, slot, date: todayPlan.date })
            }
            onCorrectCook={(record) => {
              const recipe = recipeById[record.recipeId];
              if (!recipe) return;
              setCookRecipe({
                recipe,
                slot: record.slot,
                date: record.date,
                cookId: record.id,
              });
            }}
            onCancelCook={(record) => undoCook(record.id)}
            onSettings={() => setStack({ type: "settings" })}
            onShop={() => setTab("shop")}
            onCamera={() => setStack({ type: "camera" })}
            onFridge={() => setTab("fridge")}
            recommendation={recommendation}
            onOpenCatalog={() => setStack({ type: "catalog" })}
            onApplyRecommend={(recipeId) =>
              applySwap(todayPlan.date, focusMeal, recipeId)
            }
          />
        )}
        {tab === "plan" && (
          <PlanScreen
            data={data}
            selectedDate={selectedDate}
            setSelectedDate={setSelectedDate}
            selectedPlan={selectedPlan}
            plannedMeals={plannedMeals}
            onChangeMeals={applyPlannedMeals}
            onOpenMenu={(recipeId, slot) =>
              setStack({ type: "menu", recipeId, slot, date: selectedDate })
            }
            onSwapMeal={(recipeId, slot) => {
              setSwapMode("any");
              setStack({ type: "swap", date: selectedDate, slot, recipeId });
            }}
            mealPickFailure={mealPickFailure}
            onRegenerate={() => {
              const inventory = restoreAllCooks(data.inventory, data.cookedMeals);
              void generateDefaultPlan(
                data.child,
                inventory,
                todayIso(),
                plannedMeals,
              ).then((planDays) => {
                persist({
                  ...dataRef.current,
                  inventory,
                  planDays,
                  shopChecked: [],
                  cookedMeals: [],
                });
                noteMealPickFailure();
                showToast("월간 식단을 다시 만들었어요");
              });
            }}
            onPrint={() => {
              void downloadMonthlyPlanPdf(data)
                .then(() => showToast("A4 식단 PDF를 저장했어요"))
                .catch(() => showToast("PDF를 만들지 못했어요"));
            }}
            onSettings={() => setStack({ type: "settings" })}
          />
        )}
        {tab === "shop" && (
          <ShopScreen
            items={shopping}
            checked={data.shopChecked}
            servings={data.child.servings ?? 3}
            toggle={(id) => {
              const set = new Set(data.shopChecked);
              if (set.has(id)) set.delete(id);
              else set.add(id);
              persist({ ...data, shopChecked: [...set] });
            }}
            onBuyChecked={buyCheckedInbound}
            onSettings={() => setStack({ type: "settings" })}
          />
        )}
        {tab === "fridge" && (
          <FridgeScreen
            inventory={data.inventory}
            onCamera={() => setStack({ type: "camera" })}
            onInbound={() => setStack({ type: "inbound" })}
            onEditLot={(lotId) => setStack({ type: "editLot", lotId })}
            onSeedQuick={(seed) => {
              const lot: InventoryLot = {
                id: `l${Date.now()}-${seed.ingredientId}`,
                ingredientId: seed.ingredientId,
                name: seed.name,
                qty: seed.qty,
                unit: seed.unit,
                expiresAt: dateOffset(seed.shelfDays),
                estimated: false,
                storagePlace: "fridge",
              };
              persist({ ...data, inventory: [...data.inventory, lot] });
              showToast(`${seed.name}을(를) 등록했어요`);
            }}
            onDiscard={(id) => {
              persist({
                ...data,
                inventory: data.inventory.filter((l) => l.id !== id),
              });
              showToast("폐기 처리했어요");
            }}
            onSettings={() => setStack({ type: "settings" })}
          />
        )}

        <nav className="tabbar tabbar-4" aria-label="하단 탭">
          {(
            [
              ["today", "오늘", "◉"],
              ["plan", "식단", "▦"],
              ["shop", "장보기", "▤"],
              ["fridge", "냉장고", "▣"],
            ] as const
          ).map(([id, label, icon]) => (
            <button
              key={id}
              className={tab === id ? "active" : ""}
              onClick={() => setTab(id)}
              type="button"
            >
              <span className="icon">{icon}</span>
              {label}
              {id === "shop" &&
                shopping.filter((s) => !data.shopChecked.includes(s.id)).length >
                  0 && (
                  <span className="badge">
                    {
                      shopping.filter((s) => !data.shopChecked.includes(s.id))
                        .length
                    }
                  </span>
                )}
              {id === "fridge" &&
                data.inventory.filter((l) => daysUntil(l.expiresAt) <= 3).length >
                  0 && (
                  <span className="badge">
                    {
                      data.inventory.filter((l) => daysUntil(l.expiresAt) <= 3)
                        .length
                    }
                  </span>
                )}
            </button>
          ))}
        </nav>

        {stack?.type === "menu" && recipeById[stack.recipeId] && (
          <MenuDetail
            recipe={recipeById[stack.recipeId]}
            slot={stack.slot}
            servings={data.child.servings ?? 3}
            onClose={() => setStack(null)}
            cooked={findCook(
              data.cookedMeals,
              stack.date ?? todayPlan.date,
              stack.slot,
            )}
            stock={
              findCook(data.cookedMeals, stack.date ?? todayPlan.date, stack.slot)
                ? stockQtyMap(
                    restoreDeductions(
                      data.inventory,
                      findCook(
                        data.cookedMeals,
                        stack.date ?? todayPlan.date,
                        stack.slot,
                      )!.deductions,
                    ),
                  )
                : stock
            }
            onCook={() => {
              const date = stack.date ?? todayPlan.date;
              const existing = findCook(data.cookedMeals, date, stack.slot);
              setCookRecipe({
                recipe: recipeById[stack.recipeId],
                slot: stack.slot,
                date,
                cookId: existing?.id,
              });
            }}
            onSwap={() => {
              setSwapMode("any");
              setStack({
                type: "swap",
                date: stack.date ?? selectedDate,
                slot: stack.slot,
                recipeId: stack.recipeId,
              });
            }}
          />
        )}

        {stack?.type === "swap" && (
          <Overlay title="메뉴 바꾸기" onClose={() => setStack(null)}>
            <p className="lead">비슷한 · 더 쉬운 · 전체 후보</p>
            <div className="seg seg-3" style={{ margin: "12px 0" }}>
              {(
                [
                  ["any", "전체"],
                  ["similar", "비슷"],
                  ["easier", "더 쉬움"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={swapMode === mode ? "active" : ""}
                  onClick={() => setSwapMode(mode)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="stack gap-8">
              {swapAlternatives(
                stack.recipeId,
                data.inventory,
                data.child,
                swapMode,
              ).map(({ recipe, reasons, coverage }) => (
                <button
                  key={recipe.id}
                  type="button"
                  className="card"
                  style={{ textAlign: "left" }}
                  onClick={() => applySwap(stack.date, stack.slot, recipe.id)}
                >
                  <strong>{recipe.name}</strong>
                  <div className="muted" style={{ fontSize: "0.82rem" }}>
                    {reasons.join(" · ")} · 보유 {Math.round(coverage * 100)}%
                  </div>
                </button>
              ))}
            </div>
          </Overlay>
        )}

        {stack?.type === "camera" && (
          <CameraInbound
            mode="camera"
            onClose={() => setStack(null)}
            onSave={saveInboundLot}
          />
        )}

        {stack?.type === "inbound" && (
          <CameraInbound
            mode="manual"
            onClose={() => setStack(null)}
            onSave={saveInboundLot}
          />
        )}

        {stack?.type === "editLot" && (() => {
          const lot = data.inventory.find((l) => l.id === stack.lotId);
          if (!lot) return null;
          return (
            <Overlay title="재고 수정" onClose={() => setStack(null)}>
              <div className="stack gap-12">
                <div className="field">
                  <label>품목</label>
                  <input
                    value={lot.name}
                    onChange={(e) =>
                      updateLot(lot.id, {
                        name: e.target.value,
                        estimated: false,
                      })
                    }
                  />
                </div>
                <div className="row gap-8">
                  <div className="field" style={{ flex: 1 }}>
                    <label>수량</label>
                    <input
                      type="number"
                      value={lot.qty}
                      onChange={(e) =>
                        updateLot(lot.id, {
                          qty: Number(e.target.value),
                          estimated: false,
                        })
                      }
                    />
                  </div>
                  <div className="field" style={{ flex: 1 }}>
                    <label>소비기한</label>
                    <input
                      type="date"
                      value={lot.expiresAt}
                      onChange={(e) =>
                        updateLot(lot.id, {
                          expiresAt: e.target.value,
                          estimated: false,
                        })
                      }
                    />
                  </div>
                </div>
                <div className="field">
                  <label>보관 장소</label>
                  <select
                    value={lot.storagePlace ?? "fridge"}
                    onChange={(e) =>
                      updateLot(lot.id, {
                        storagePlace: e.target.value as StoragePlace,
                        estimated: false,
                      })
                    }
                  >
                    {(Object.keys(STORAGE_LABEL) as StoragePlace[]).map((k) => (
                      <option key={k} value={k}>
                        {STORAGE_LABEL[k]}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  className="btn btn-primary btn-block"
                  type="button"
                  onClick={() => {
                    setStack(null);
                    showToast("재고를 확인됨으로 맞췄어요");
                  }}
                >
                  저장
                </button>
              </div>
            </Overlay>
          );
        })()}

        {stack?.type === "catalog" && (
          <CatalogOverlay
            child={data.child}
            foodType={stack.foodType}
            onClose={() => setStack(null)}
            onPickType={(foodType) => setStack({ type: "catalog", foodType })}
            onOpenRecipe={(recipeId, slot) =>
              setStack({ type: "menu", recipeId, slot, date: todayPlan.date })
            }
          />
        )}

        {stack?.type === "settings" && (
          <Overlay title="설정 · 가족" onClose={() => setStack(null)}>
            <SettingsBody
              data={data}
              setChild={applyChild}
              onReset={() => {
                localStorage.removeItem(STORAGE_KEY);
                localStorage.removeItem("mamshik-mvp-v3-doc");
                localStorage.removeItem("mamshik-mvp-v2");
                localStorage.removeItem("mamshik-mvp-v1");
                window.location.reload();
              }}
            />
          </Overlay>
        )}

        {cookRecipe && (
          <CookSheet
            recipe={cookRecipe.recipe}
            servings={data.child.servings ?? 3}
            stock={
              cookRecipe.cookId
                ? stockQtyMap(
                    restoreDeductions(
                      data.inventory,
                      data.cookedMeals.find((c) => c.id === cookRecipe.cookId)
                        ?.deductions ?? [],
                    ),
                  )
                : stock
            }
            initialUsage={
              cookRecipe.cookId
                ? data.cookedMeals.find((c) => c.id === cookRecipe.cookId)?.usage
                : undefined
            }
            correcting={Boolean(cookRecipe.cookId)}
            onConfirm={confirmCook}
            onClose={() => setCookRecipe(null)}
          />
        )}

        {toast && <div className="toast">{toast}</div>}
      </div>
    </div>
  );
}

function ScreenHeader({
  title,
  onSettings,
  right,
}: {
  title: string;
  onSettings: () => void;
  right?: ReactNode;
}) {
  return (
    <div className="row between" style={{ marginBottom: 10 }}>
      <div>
        <div className="brand-mark">해줄게</div>
        <div className="muted" style={{ fontSize: "0.75rem" }}>
          {title}
        </div>
      </div>
      <div className="row gap-8">
        {right}
        <button
          className="btn btn-ghost btn-sm"
          type="button"
          onClick={onSettings}
          aria-label="설정"
        >
          설정
        </button>
      </div>
    </div>
  );
}

function CookSheet({
  recipe,
  servings,
  stock,
  initialUsage,
  correcting,
  onConfirm,
  onClose,
}: {
  recipe: Recipe;
  servings: number;
  stock: Map<string, number>;
  initialUsage?: IngredientUse[];
  correcting?: boolean;
  onConfirm: (usage: IngredientUse[], servings: number) => void;
  onClose: () => void;
}) {
  const [localServings, setLocalServings] = useState(servings);
  const [usage, setUsage] = useState<IngredientUse[]>(
    () => initialUsage ?? scaledIngredients(recipe, servings),
  );
  const prep = ingredientReady(usage, stock);
  const canCook = prep.missing.length === 0;

  const setServings = (n: number) => {
    setLocalServings(n);
    setUsage(scaledIngredients(recipe, n));
  };

  return (
    <div className="sheet-backdrop">
      <div className="sheet">
        <div className="sheet-handle" />
        <h2 className="h2">
          {correcting ? "사용량 수정" : "오늘 요리"} · {recipe.name}
        </h2>
        <p className="muted">
          실제 사용량을 확인한 뒤 차감해요. 취소하면 재고가 그대로입니다.
        </p>
        <div className="row between" style={{ marginTop: 10 }}>
          <strong>인원</strong>
          <div className="row gap-8">
            <button
              className="btn btn-secondary btn-sm"
              type="button"
              onClick={() => setServings(Math.max(1, localServings - 1))}
            >
              −
            </button>
            <span>{localServings}인</span>
            <button
              className="btn btn-secondary btn-sm"
              type="button"
              onClick={() => setServings(localServings + 1)}
            >
              +
            </button>
          </div>
        </div>
        <div
          className={`card ${canCook ? "accent" : "quiet"}`}
          style={{ marginTop: 12 }}
        >
          <strong>
            {canCook
              ? "보유 식재료로 조리 가능합니다"
              : `부족: ${prep.missing.join(", ")}`}
          </strong>
        </div>
        <div className="card quiet" style={{ marginTop: 10 }}>
          {usage.map((ing, idx) => {
            const have = stock.get(ing.ingredientId) ?? 0;
            const remain = Math.max(0, Math.round((have - ing.qty) * 10) / 10);
            return (
              <div key={ing.ingredientId} className="list-item dense">
                <span>{ing.name}</span>
                <label className="usage-edit">
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={ing.qty}
                    onChange={(e) => {
                      const qty = Math.max(0, Number(e.target.value) || 0);
                      setUsage((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, qty } : row)),
                      );
                    }}
                  />
                  <span className="muted">
                    {ing.unit} → 잔량 약 {remain}
                    {ing.unit}
                  </span>
                </label>
              </div>
            );
          })}
        </div>
        <button
          className="btn btn-primary btn-block"
          type="button"
          style={{ marginTop: 12 }}
          disabled={!canCook}
          onClick={() => onConfirm(usage, localServings)}
        >
          {correcting ? "사용량 반영 · 재고 다시 맞춤" : "조리 완료 · 재고 차감"}
        </button>
        <button className="btn btn-ghost btn-block" type="button" onClick={onClose}>
          취소
        </button>
      </div>
    </div>
  );
}

function mealRecipe(plan: AppData["planDays"][0], slot: CoreMealSlot) {
  const id = plan.meals[slot];
  return id ? recipeById[id] ?? null : null;
}

function mealHeadline(plannedMeals: CoreMealSlot[]) {
  if (plannedMeals.length === 3) return "우리 가족의 오늘 아침·점심·저녁";
  if (plannedMeals.length === 1) {
    return `우리 가족의 오늘 ${SLOT_LABEL[plannedMeals[0]]}`;
  }
  return `우리 가족의 오늘 ${plannedMeals.map((slot) => SLOT_LABEL[slot]).join("·")}`;
}

function TodayScreen({
  data,
  todayPlan,
  stock,
  shopNeedCount,
  plannedMeals,
  cookedMeals,
  onOpenMenu,
  onCook,
  onCorrectCook,
  onCancelCook,
  onSettings,
  onShop,
  onCamera,
  onFridge,
  recommendation,
  onOpenCatalog,
  onApplyRecommend,
}: {
  data: AppData;
  todayPlan: AppData["planDays"][0];
  stock: Map<string, number>;
  shopNeedCount: number;
  plannedMeals: CoreMealSlot[];
  cookedMeals: CookRecord[];
  onOpenMenu: (id: string, slot: MealSlot) => void;
  onCook: (recipe: Recipe, slot: MealSlot) => void;
  onCorrectCook: (record: CookRecord) => void;
  onCancelCook: (record: CookRecord) => void;
  onSettings: () => void;
  onShop: () => void;
  onCamera: () => void;
  onFridge: () => void;
  recommendation: CatalogRecommendation | null;
  onOpenCatalog: () => void;
  onApplyRecommend: (recipeId: string) => void;
}) {
  const servings = data.child.servings ?? 3;
  const applySlot = plannedMeals.includes("dinner")
    ? "dinner"
    : plannedMeals[0];

  return (
    <div className="screen">
      <ScreenHeader title="식단플랜" onSettings={onSettings} />
      <p className="home-date">{mealHeadline(plannedMeals)}</p>
      <p className="slogan">
        무엇을 먹을지 고민하지 마세요. 식단부터 장보기, 요리까지 준비해 드립니다.
      </p>

      {plannedMeals.map((slot) => {
        const schoolLunch =
          slot === "lunch" &&
          data.child.lunchAtSchool &&
          ![0, 6].includes(new Date(todayPlan.date + "T12:00:00").getDay());
        const recipe = schoolLunch ? null : mealRecipe(todayPlan, slot);
        const cooked = findCook(cookedMeals, todayPlan.date, slot);
        const usage = recipe ? scaledIngredients(recipe, servings) : [];
        const prep = recipe ? ingredientReady(usage, stock) : null;
        const minutes = recipe?.minutes ?? 30;
        const readyLabel = schoolLunch
          ? "평일 학교 급식"
          : cooked
            ? `오늘 ${SLOT_LABEL[slot]} 조리 완료`
            : prep && prep.missing.length === 0
              ? "재료 준비 완료"
              : prep
                ? `재료 부족 ${prep.missing.slice(0, 2).join(", ")}`
                : "메뉴 없음";
        return (
          <div
            key={slot}
            className="card hero-today share-hero"
            style={{ marginTop: 12 }}
          >
            <button
              type="button"
              className="hero-title-btn"
              onClick={() => recipe && onOpenMenu(recipe.id, slot)}
            >
              <div className="eyebrow">오늘 {SLOT_LABEL[slot]}</div>
              <h1 className="hero-today-title">
                오늘은 {schoolLunch ? "학교 급식" : recipe?.name ?? "메뉴를 골라 주세요"}
              </h1>
            </button>
            <div className="meta-row">
              <span className="chip soft">
                {recipe?.method || (minutes > 0 ? `${minutes}분` : "식품안전나라")}
              </span>
              <span className="chip soft">{servings}인 가족</span>
              <span className={`chip ${prep && prep.missing.length ? "warn" : "soft"}`}>
                {readyLabel}
              </span>
            </div>
            {recipe && !cooked && (
              <button
                className="btn btn-primary btn-block"
                type="button"
                style={{ marginTop: 14 }}
                onClick={() => onCook(recipe, slot)}
              >
                오늘 요리 시작하기
              </button>
            )}
            {cooked && (
              <div className="row gap-8" style={{ marginTop: 14 }}>
                <button
                  className="btn btn-secondary"
                  type="button"
                  style={{ flex: 1 }}
                  onClick={() => onCorrectCook(cooked)}
                >
                  사용량 수정
                </button>
                <button
                  className="btn btn-ghost"
                  type="button"
                  style={{ flex: 1 }}
                  onClick={() => onCancelCook(cooked)}
                >
                  조리 취소
                </button>
              </div>
            )}
          </div>
        );
      })}

      {recommendation && (
        <div className="card accent recommend-card" style={{ marginTop: 12 }}>
          <div className="eyebrow">카탈로그 추천</div>
          <button
            type="button"
            className="hero-title-btn"
            onClick={() =>
              onOpenMenu(recommendation.recipe.id, recommendation.recipe.slot)
            }
          >
            <h2 className="h2" style={{ marginTop: 6 }}>
              {recommendation.recipe.name}
            </h2>
          </button>
          <p className="muted" style={{ margin: "0 0 8px", fontSize: "0.84rem" }}>
            {FOOD_TYPE_LABEL[recommendation.recipe.foodType]} · 주재료{" "}
            {recommendation.recipe.mainIngredients.join(", ")} ·{" "}
            {recommendation.recipe.servings}인분
            {recommendation.recipe.minutes > 0
              ? ` · ${recommendation.recipe.minutes}분`
              : recommendation.recipe.method
                ? ` · ${recommendation.recipe.method}`
                : ""}
          </p>
          <div className="chips" style={{ marginBottom: 8 }}>
            {recommendation.recipe.allergyTags.length === 0 ? (
              <span className="chip soft">알레르기 태그 없음</span>
            ) : (
              recommendation.recipe.allergyTags.map((tag) => (
                <span key={tag} className="chip warn">
                  {tag}
                </span>
              ))
            )}
          </div>
          <p className="lead" style={{ margin: 0 }}>
            {recommendation.explanation}
          </p>
          <p className="muted" style={{ margin: "8px 0 0", fontSize: "0.8rem" }}>
            {recommendation.avoidedAllergies.length > 0
              ? `선택한 알레르기 제외: ${recommendation.avoidedAllergies.join(", ")}`
              : "선택한 알레르기 없음"}
            {" · "}
            규칙 기반 추천
          </p>
          <p className="muted" style={{ margin: "6px 0 0", fontSize: "0.8rem" }}>
            {recommendation.reasons.slice(0, 3).join(" · ")}
          </p>
          <div className="row gap-8" style={{ marginTop: 12 }}>
            <button
              className="btn btn-secondary"
              type="button"
              style={{ flex: 1 }}
              onClick={() =>
                onOpenMenu(recommendation.recipe.id, recommendation.recipe.slot)
              }
            >
              레시피 보기
            </button>
            <button
              className="btn btn-primary"
              type="button"
              style={{ flex: 1 }}
              onClick={() => onApplyRecommend(recommendation.recipe.id)}
            >
              오늘 {SLOT_LABEL[applySlot]}으로
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        className="btn btn-ghost btn-block"
        style={{ marginTop: 10 }}
        onClick={onOpenCatalog}
      >
        음식 유형 · 레시피 카탈로그
      </button>

      <div className="summary-chips">
        <button type="button" className="summary-chip" onClick={onShop}>
          이번 주 구매 필요 <strong>{shopNeedCount}</strong>개
        </button>
        <button type="button" className="summary-chip" onClick={onFridge}>
          보유 식재료 <strong>{stock.size}</strong>개
        </button>
      </div>

      <button type="button" className="camera-nudge" onClick={onCamera}>
        <strong>식재료 촬영</strong>
        <span className="muted">구매한 상품을 등록하세요</span>
      </button>

      <p className="sample-note" style={{ marginTop: 14 }}>
        월간 식단 · 주간 장보기 · 입고 · 조리 차감이 같은 재고를 씁니다
      </p>
    </div>
  );
}

function MealPick({
  plannedMeals,
  onChangeMeals,
}: {
  plannedMeals: CoreMealSlot[];
  onChangeMeals: (
    resolve: CoreMealSlot[] | ((current: CoreMealSlot[]) => CoreMealSlot[]),
  ) => void;
}) {
  const toggle = (slot: CoreMealSlot) => {
    onChangeMeals((current) => {
      const on = current.includes(slot);
      if (on && current.length === 1) return current;
      return on ? current.filter((s) => s !== slot) : [...current, slot];
    });
  };
  const allOn = plannedMeals.length === 3;

  return (
    <div className="meal-pick" style={{ marginTop: 12 }}>
      <p className="muted" style={{ margin: "0 0 8px", fontSize: "0.8rem" }}>
        끼니를 고르세요. 기본은 저녁이고, 세 끼를 모두 고르면 함께 보여요.
      </p>
      <div className="seg seg-3" role="group" aria-label="끼니 선택">
        {CORE_MEAL_SLOTS.map((slot) => {
          const on = plannedMeals.includes(slot);
          return (
            <button
              key={slot}
              type="button"
              className={on ? "active" : ""}
              aria-pressed={on}
              onClick={() => toggle(slot)}
            >
              {SLOT_LABEL[slot]}
              {on ? " ✓" : ""}
            </button>
          );
        })}
      </div>
      <button
        className={`btn btn-block ${allOn ? "btn-secondary" : "btn-ghost"}`}
        type="button"
        style={{ marginTop: 8 }}
        aria-pressed={allOn}
        onClick={() => {
          if (!allOn) onChangeMeals([...CORE_MEAL_SLOTS]);
        }}
      >
        {allOn ? "아침·점심·저녁 모두 선택됨" : "아침·점심·저녁 모두 설정"}
      </button>
    </div>
  );
}

function PlanScreen({
  data,
  selectedDate,
  setSelectedDate,
  selectedPlan,
  plannedMeals,
  onChangeMeals,
  onOpenMenu,
  onSwapMeal,
  onRegenerate,
  onPrint,
  onSettings,
  mealPickFailure,
}: {
  data: AppData;
  selectedDate: string;
  setSelectedDate: (d: string) => void;
  selectedPlan: AppData["planDays"][0];
  plannedMeals: CoreMealSlot[];
  onChangeMeals: (
    resolve: CoreMealSlot[] | ((current: CoreMealSlot[]) => CoreMealSlot[]),
  ) => void;
  onOpenMenu: (id: string, slot: MealSlot) => void;
  onSwapMeal: (id: string, slot: MealSlot) => void;
  onRegenerate: () => void;
  onPrint: () => void;
  onSettings: () => void;
  mealPickFailure: string;
}) {
  const anchor = data.planDays[0]?.date ?? todayIso();
  const monthLabel = (() => {
    const d = new Date(anchor + "T12:00:00");
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월`;
  })();
  const detailDate = new Date(selectedPlan.date + "T12:00:00");
  const mealNames = plannedMeals.map((slot) => SLOT_LABEL[slot]).join("·");
  const detailLine = `${SCHOOL_LEVEL_LABEL[data.child.schoolLevel]}학생 · ${detailDate.getMonth() + 1}월 ${detailDate.getDate()}일 ${mealNames}`;

  return (
    <div className="screen">
      <ScreenHeader title="식단" onSettings={onSettings} />
      <div className="row between" style={{ alignItems: "flex-start" }}>
        <div>
          <h1 className="h1" style={{ margin: 0, fontSize: "1.35rem" }}>
            우리 가족 식단표
          </h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            {monthLabel}
          </p>
        </div>
        <button className="btn btn-secondary btn-sm" type="button" onClick={onPrint}>
          PDF
        </button>
      </div>

      <div className="chips" style={{ marginTop: 10 }}>
        {(Object.keys(SCHOOL_LEVEL_LABEL) as SchoolLevel[]).map((k) => (
          <span
            key={k}
            className={`chip ${data.child.schoolLevel === k ? "active" : "soft"}`}
          >
            {SCHOOL_LEVEL_LABEL[k]}
          </span>
        ))}
      </div>

      <MealPick plannedMeals={plannedMeals} onChangeMeals={onChangeMeals} />

      <button
        className="btn btn-primary btn-block"
        type="button"
        style={{ marginTop: 12 }}
        onClick={onRegenerate}
      >
        월간 식단 자동 생성
      </button>
      {mealPickFailure ? (
        <p className="muted" data-meal-pick-failure="" style={{ margin: "8px 0 0" }}>
          모델 호출 실패 · {mealPickFailure}
        </p>
      ) : null}

      <div className="month-grid" style={{ marginTop: 14 }}>
        {data.planDays.map((d) => {
          const day = Number(d.date.slice(8, 10));
          const names = plannedMeals
            .map((slot) => {
              if (
                slot === "lunch" &&
                data.child.lunchAtSchool &&
                ![0, 6].includes(new Date(d.date + "T12:00:00").getDay())
              ) {
                return plannedMeals.length === 1 ? "급식" : "점급식";
              }
              const name = d.meals[slot] ? recipeById[d.meals[slot]!]?.name : "";
              if (!name) return "";
              if (plannedMeals.length === 1) return name.slice(0, 5);
              return `${SLOT_LABEL[slot].slice(0, 1)}${name.slice(0, 2)}`;
            })
            .filter(Boolean);
          return (
            <button
              key={d.date}
              type="button"
              className={`month-cell month-cell-rich ${selectedDate === d.date ? "active" : ""}`}
              onClick={() => setSelectedDate(d.date)}
            >
              <span>{day}</span>
              <em>{names.length ? names.join("·") : "+"}</em>
            </button>
          );
        })}
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <p className="muted" style={{ margin: 0 }}>
          {detailLine}
        </p>
        {plannedMeals.map((slot) => {
          const schoolLunch =
            slot === "lunch" &&
            data.child.lunchAtSchool &&
            ![0, 6].includes(new Date(selectedPlan.date + "T12:00:00").getDay());
          const recipe = schoolLunch ? null : mealRecipe(selectedPlan, slot);
          return (
            <div key={slot} className="plan-meal-block">
              <div className="eyebrow">{SLOT_LABEL[slot]}</div>
              <h2 className="h2" style={{ marginTop: 4 }}>
                {schoolLunch
                  ? "학교 급식"
                  : recipe?.name ?? `${SLOT_LABEL[slot]} 메뉴 없음`}
              </h2>
              {recipe && (
                <>
                  <div className="row" style={{ gap: 8, marginTop: 10 }}>
                    <button
                      className="btn btn-secondary"
                      type="button"
                      style={{ flex: 1 }}
                      onClick={onPrint}
                    >
                      식단표 출력
                    </button>
                    <button
                      className="btn btn-primary"
                      type="button"
                      style={{ flex: 1 }}
                      onClick={() => onOpenMenu(recipe.id, slot)}
                    >
                      레시피 보기
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-block"
                    style={{ marginTop: 8 }}
                    onClick={() => onSwapMeal(recipe.id, slot)}
                  >
                    메뉴 변경
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ShopScreen({
  items,
  checked,
  toggle,
  onBuyChecked,
  onSettings,
  servings,
}: {
  items: ShopNeedItem[];
  checked: string[];
  toggle: (id: string) => void;
  onBuyChecked: () => void;
  onSettings: () => void;
  servings: number;
}) {
  const done = checked.filter((id) => items.some((i) => i.id === id)).length;
  const total = items.length;

  return (
    <div className="screen shop-screen">
      <ScreenHeader title="장보기" onSettings={onSettings} />
      <h1 className="h1" style={{ margin: "0 0 4px", fontSize: "1.35rem" }}>
        이번 주 장보기
      </h1>
      <p className="lead">
        {servings}인 가족 · 보유 식재료는 목록에서 자동 제외
      </p>

      <div className="progress-buy card" style={{ marginTop: 12 }}>
        <div className="row between">
          <strong>
            구매 완료 {done} / {total || 0}
          </strong>
          <span className="muted">
            {total ? Math.round((done / total) * 100) : 0}%
          </span>
        </div>
        <div className="progress-bar">
          <span
            style={{
              width: `${total ? Math.round((done / total) * 100) : 0}%`,
            }}
          />
        </div>
      </div>

      <div className="section-label">구매 목록</div>
      {items.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            부족 재료가 없어요.
          </p>
        </div>
      ) : (
        <div className="card">
          {items.map((item) => {
            const on = checked.includes(item.id);
            const pack = packForIngredient(item.id, {
              name: item.name,
              need: item.need,
              unit: item.unit,
            });
            return (
              <button
                key={item.id}
                type="button"
                className="list-item dense"
                style={{ width: "100%", textAlign: "left", opacity: on ? 0.55 : 1 }}
                onClick={() => toggle(item.id)}
              >
                <div className="row gap-12">
                  <span className={`check ${on ? "on" : ""}`}>{on ? "✓" : ""}</span>
                  <div style={{ flex: 1 }}>
                    <strong
                      style={{ textDecoration: on ? "line-through" : "none" }}
                    >
                      {item.name}
                    </strong>
                    <div className="muted">
                      {item.need}
                      {item.unit} · 권장 {pack.qty}
                      {pack.unit}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <div className="section-label">청정원 우선 추천</div>
      <div className="stack gap-8">
        {(items.length ? items.slice(0, 4) : []).map(
          (item) => {
            const offers = offersForIngredient(item.id);
            const offer = offers[0];
            return (
              <div key={item.id} className="card product-card">
                <div className="row between">
                  <span className="chip soft">
                    {offer?.brand === "chungjungone"
                      ? "1순위 추천"
                      : offer
                        ? "대안"
                        : "일반·신선"}
                  </span>
                  <span className="muted">{offer?.priceHint ?? "시세"}</span>
                </div>
                <strong style={{ display: "block", marginTop: 8 }}>
                  {offer?.name ?? item.name}
                </strong>
                <p className="muted" style={{ margin: "6px 0 10px" }}>
                  {offer?.packLabel ?? `${item.need}${item.unit}`}
                  {item.need
                    ? ` · ${item.name} 부족 ${item.need}${item.unit}`
                    : " · 레시피 연계"}
                </p>
                {offer ? (
                  <a
                    className="btn btn-secondary btn-block"
                    href={offer.shopUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {offer.shopLabel}
                  </a>
                ) : (
                  <p className="muted" style={{ margin: 0 }}>
                    맞는 청정원 상품이 없어 일반 식재료로 안내해요.
                  </p>
                )}
              </div>
            );
          },
        )}
      </div>

      {checked.length > 0 && (
        <div className="shop-sticky">
          <button
            className="btn btn-primary btn-block"
            type="button"
            onClick={onBuyChecked}
          >
            구매 체크 · {checked.length}개 냉장고 등록
          </button>
        </div>
      )}
    </div>
  );
}

function FridgeScreen({
  inventory,
  onCamera,
  onInbound,
  onEditLot,
  onSeedQuick,
  onDiscard,
  onSettings,
}: {
  inventory: InventoryLot[];
  onCamera: () => void;
  onInbound: () => void;
  onEditLot: (id: string) => void;
  onSeedQuick: (seed: (typeof FRIDGE_QUICK_SEEDS)[number]) => void;
  onDiscard: (id: string) => void;
  onSettings: () => void;
}) {
  const [filter, setFilter] = useState<"all" | "soon">("all");
  const rows = inventory
    .filter((l) => (filter === "soon" ? daysUntil(l.expiresAt) <= 3 : true))
    .sort((a, b) => daysUntil(a.expiresAt) - daysUntil(b.expiresAt));

  return (
    <div className="screen">
      <ScreenHeader
        title="냉장고"
        onSettings={onSettings}
        right={
          <button className="btn btn-primary btn-sm" type="button" onClick={onCamera}>
            카메라
          </button>
        }
      />
      <div className="est-banner">
        <div>
          <strong>보유량 · 소비기한 · 보관 장소</strong>를 맞춰 주세요. 카메라로
          찍거나 사진을 올린 뒤 확인 시트에서 저장합니다.
        </div>
      </div>
      <div className="row" style={{ marginTop: 10, gap: 8 }}>
        <button
          className={`chip ${filter === "all" ? "active" : ""}`}
          type="button"
          onClick={() => setFilter("all")}
        >
          전체
        </button>
        <button
          className={`chip ${filter === "soon" ? "active" : ""}`}
          type="button"
          onClick={() => setFilter("soon")}
        >
          임박
        </button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onInbound}>
          + 수동
        </button>
      </div>

      {inventory.length === 0 ? (
        <div className="card" style={{ marginTop: 12 }}>
          <h2 className="h2">자주 쓰는 재료</h2>
          <div className="chips">
            {FRIDGE_QUICK_SEEDS.map((seed) => (
              <button
                key={seed.ingredientId}
                type="button"
                onClick={() => onSeedQuick(seed)}
              >
                {seed.name}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="card" style={{ marginTop: 12 }}>
          {rows.map((lot) => {
            const d = daysUntil(lot.expiresAt);
            return (
              <div key={lot.id} className="list-item lot-row">
                <button
                  type="button"
                  className="lot-main"
                  onClick={() => onEditLot(lot.id)}
                >
                  <div>
                    <strong>
                      {lot.brand && !lot.name.includes(lot.brand)
                        ? `${lot.brand} ${lot.name}`
                        : lot.name}
                    </strong>
                    <div className="muted">
                      {lot.estimated !== false ? "약 " : ""}
                      {lot.qty}
                      {lot.unit} · {STORAGE_LABEL[lot.storagePlace ?? "fridge"]}{" "}
                      · {lot.expiresAt}
                      {lot.purchasedAt ? ` · 구매 ${lot.purchasedAt}` : ""}
                    </div>
                  </div>
                </button>
                <div className="stack" style={{ alignItems: "flex-end", gap: 6 }}>
                  <span
                    className={`chip ${lot.estimated !== false ? "warn" : "soft"}`}
                  >
                    {lot.estimated !== false ? "추정" : "확인"}
                  </span>
                  <span
                    className={`chip ${d <= 0 ? "danger" : d <= 3 ? "warn" : "soft"}`}
                  >
                    {d <= 0 ? "오늘" : d <= 3 ? `D-${d}` : "여유"}
                  </span>
                  {d <= 3 && (
                    <button
                      className="btn btn-ghost btn-sm"
                      type="button"
                      onClick={() => onDiscard(lot.id)}
                    >
                      폐기
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SettingsBody({
  data,
  setChild,
  onReset,
}: {
  data: AppData;
  setChild: (c: ChildProfile) => void;
  onReset: () => void;
}) {
  const level = data.child.schoolLevel;
  return (
    <div className="stack gap-12">
      <div className="card hero-today">
        <strong>
          {data.child.nickname} · {SCHOOL_LEVEL_LABEL[level]} {data.child.grade}
        </strong>
        <p className="muted" style={{ marginBottom: 0 }}>
          {data.child.lunchAtSchool ? "평일 급식" : "도시락"} · 알레르기{" "}
          {data.child.allergies.length || "없음"} · 인분{" "}
          {data.child.servings ?? 3}
        </p>
      </div>
      <div className="field">
        <label>학교 구분</label>
        <div className="seg seg-3">
          {(Object.keys(SCHOOL_LEVEL_LABEL) as SchoolLevel[]).map((k) => (
            <button
              key={k}
              type="button"
              className={level === k ? "active" : ""}
              onClick={() => {
                const grades = GRADE_BY_LEVEL[k];
                setChild({
                  ...data.child,
                  schoolLevel: k,
                  grade: grades.includes(data.child.grade)
                    ? data.child.grade
                    : grades[0],
                });
              }}
            >
              {SCHOOL_LEVEL_LABEL[k]}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>학년</label>
        <select
          value={data.child.grade}
          onChange={(e) =>
            setChild({
              ...data.child,
              grade: e.target.value,
              schoolLevel: schoolLevelFromGrade(e.target.value),
            })
          }
        >
          {GRADE_BY_LEVEL[level].map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </div>
      <label className="row gap-8">
        <input
          type="checkbox"
          checked={data.child.lunchAtSchool}
          onChange={(e) =>
            setChild({ ...data.child, lunchAtSchool: e.target.checked })
          }
        />
        <span>평일 점심 급식</span>
      </label>
      <div>
        <div className="section-label" style={{ marginTop: 0 }}>
          알레르기
        </div>
        <div className="chips">
          {ALLERGY_OPTIONS.map((a) => {
            const on = data.child.allergies.includes(a);
            return (
              <button
                key={a}
                type="button"
                className={on ? "on" : ""}
                onClick={() =>
                  setChild({
                    ...data.child,
                    allergies: on
                      ? data.child.allergies.filter((x) => x !== a)
                      : [...data.child.allergies, a],
                  })
                }
              >
                {a}
              </button>
            );
          })}
        </div>
      </div>
      <p className="muted" style={{ fontSize: "0.8rem" }}>
        영양·면책: 추정 정보이며 의학적 진단이 아닙니다.
      </p>
      <button className="btn btn-secondary btn-block" type="button" onClick={onReset}>
        샘플 데이터 초기화
      </button>
    </div>
  );
}

function Onboarding({
  step,
  setStep,
  child,
  setChild,
  onFinish,
}: {
  step: number;
  setStep: (n: number) => void;
  child: ChildProfile;
  setChild: (c: ChildProfile) => void;
  onFinish: () => void;
}) {
  const total = 5;
  return (
    <div className="screen no-tab">
      <div className="progress">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={i <= step ? "on" : ""} />
        ))}
      </div>
      {step === 0 && (
        <div className="stack gap-16">
          <div className="onboard-hero">
            <div className="eyebrow">DOC V1.0</div>
            <h1 className="brand" style={{ color: "#fffdf8" }}>
              해줄게
            </h1>
            <p style={{ margin: "10px 0 0", opacity: 0.85 }}>
              월간 식단 · 장보기 · 재고 · 조리를
              <br />
              하나로 연결해요.
            </p>
          </div>
          <button
            className="btn btn-primary btn-block"
            type="button"
            onClick={() => setStep(1)}
          >
            시작하기
          </button>
        </div>
      )}
      {step === 1 && (
        <ConsentStep onContinue={() => setStep(2)} />
      )}
      {step === 2 && (
        <div className="stack gap-16">
          <div>
            <div className="eyebrow">가족</div>
            <h1 className="h1">자녀 구분</h1>
            <p className="muted">초·중·고에 맞춰 식단 톤을 맞춰요.</p>
          </div>
          <div className="field">
            <label>별명</label>
            <input
              value={child.nickname}
              onChange={(e) => setChild({ ...child, nickname: e.target.value })}
            />
          </div>
          <div className="seg seg-3">
            {(Object.keys(SCHOOL_LEVEL_LABEL) as SchoolLevel[]).map((k) => (
              <button
                key={k}
                type="button"
                className={child.schoolLevel === k ? "active" : ""}
                onClick={() => {
                  const grades = GRADE_BY_LEVEL[k];
                  setChild({
                    ...child,
                    schoolLevel: k,
                    grade: grades[0],
                  });
                }}
              >
                {SCHOOL_LEVEL_LABEL[k]}
              </button>
            ))}
          </div>
          <div className="field">
            <label>학년</label>
            <select
              value={child.grade}
              onChange={(e) =>
                setChild({
                  ...child,
                  grade: e.target.value,
                  schoolLevel: schoolLevelFromGrade(e.target.value),
                })
              }
            >
              {GRADE_BY_LEVEL[child.schoolLevel].map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </div>
          <label className="row gap-8">
            <input
              type="checkbox"
              checked={child.lunchAtSchool}
              onChange={(e) =>
                setChild({ ...child, lunchAtSchool: e.target.checked })
              }
            />
            <span>평일 점심은 학교급식</span>
          </label>
          <button
            className="btn btn-primary btn-block"
            type="button"
            onClick={() => setStep(3)}
          >
            다음
          </button>
        </div>
      )}
      {step === 3 && (
        <div className="stack gap-16">
          <div>
            <div className="eyebrow">알레르기</div>
            <h1 className="h1">먹으면 안 되는 것</h1>
          </div>
          <div className="chips">
            {ALLERGY_OPTIONS.map((a) => {
              const on = child.allergies.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  className={on ? "on" : ""}
                  onClick={() =>
                    setChild({
                      ...child,
                      allergies: on
                        ? child.allergies.filter((x) => x !== a)
                        : [...child.allergies, a],
                    })
                  }
                >
                  {a}
                </button>
              );
            })}
          </div>
          <button
            className="btn btn-primary btn-block"
            type="button"
            onClick={() => setStep(4)}
          >
            다음
          </button>
        </div>
      )}
      {step === 4 && (
        <div className="stack gap-16">
          <div>
            <div className="eyebrow">식단</div>
            <h1 className="h1">월간 식단으로 시작</h1>
            <p className="muted">
              Doc v1 기준 · 달력에서 확인하고 주간 장보기로 이어져요.
            </p>
          </div>
          <div className="card accent">
            <strong>월간 자동 생성</strong>
            <p className="muted" style={{ marginBottom: 0 }}>
              {SCHOOL_LEVEL_LABEL[child.schoolLevel]} {child.grade} ·{" "}
              {child.lunchAtSchool ? "평일 급식 반영" : "세 끼 중심"}
            </p>
          </div>
          <button className="btn btn-primary btn-block" type="button" onClick={onFinish}>
            식단 만들고 시작
          </button>
        </div>
      )}
    </div>
  );
}

function ConsentStep({ onContinue }: { onContinue: () => void }) {
  const [a, setA] = useState(false);
  const [b, setB] = useState(false);
  const [c, setC] = useState(false);
  const ok = a && b && c;
  return (
    <div className="stack gap-16">
      <div>
        <div className="eyebrow">동의</div>
        <h1 className="h1">이용 전 확인</h1>
      </div>
      <div className="card">
        <label className="row gap-8">
          <input type="checkbox" checked={a} onChange={(e) => setA(e.target.checked)} />
          <span>서비스 이용약관 동의</span>
        </label>
        <label className="row gap-8" style={{ marginTop: 10 }}>
          <input type="checkbox" checked={b} onChange={(e) => setB(e.target.checked)} />
          <span>민감정보(알레르기) 수집 동의</span>
        </label>
        <label className="row gap-8" style={{ marginTop: 10 }}>
          <input type="checkbox" checked={c} onChange={(e) => setC(e.target.checked)} />
          <span>영양 정보는 추정치임을 이해함</span>
        </label>
      </div>
      <button
        className="btn btn-primary btn-block"
        type="button"
        disabled={!ok}
        onClick={onContinue}
        style={{ opacity: ok ? 1 : 0.45 }}
      >
        동의하고 계속
      </button>
    </div>
  );
}

function MenuDetail({
  recipe,
  slot,
  servings,
  stock,
  cooked,
  onClose,
  onCook,
  onSwap,
}: {
  recipe: Recipe;
  slot: MealSlot;
  servings: number;
  stock: Map<string, number>;
  cooked?: CookRecord;
  onClose: () => void;
  onCook: () => void;
  onSwap: () => void;
}) {
  const usage = scaledIngredients(recipe, servings);
  const prep = ingredientReady(usage, stock);
  return (
    <div className="overlay">
      <div className="topbar">
        <button className="btn btn-secondary btn-sm" type="button" onClick={onClose}>
          닫기
        </button>
        <strong>{SLOT_LABEL[slot]}</strong>
      </div>
      <div className="overlay-body stack gap-12">
        <div>
          {recipe.imageUrl ? (
            <img className="detail-photo" src={recipe.imageUrl} alt={recipe.name} />
          ) : null}
          <p className="credit">
            {recipe.source
              ? `출처 · ${recipe.source} · ${recipe.sourceService ?? "COOKRCP01"}`
              : `${recipe.imageCredit} · ${recipe.imageLicense}`}
          </p>
          <h1
            className="h1"
            style={{ fontFamily: "var(--font-brand)", fontSize: "2rem" }}
          >
            {recipe.name}
          </h1>
          <p className="lead">
            {recipe.dishType || FOOD_TYPE_LABEL[recipe.foodType]}
            {recipe.method ? ` · ${recipe.method}` : ""}
            {recipe.minutes > 0 ? ` · ${recipe.minutes}분` : ""} ·{" "}
            {DIFFICULTY_LABEL[recipe.difficulty]} · {recipe.servings}인분
            {prep.total > 0 ? ` · 재료 ${prep.ready}/${prep.total}` : ""}
          </p>
          <p className="muted" style={{ margin: "6px 0 0" }}>
            주재료 {recipe.mainIngredients.join(", ")}
          </p>
          <div className="chips" style={{ marginTop: 8 }}>
            {recipe.allergyTags.length === 0 ? (
              <span className="chip soft">알레르기 태그 없음</span>
            ) : (
              recipe.allergyTags.map((tag) => (
                <span key={tag} className="chip warn">
                  {tag}
                </span>
              ))
            )}
          </div>
        </div>
        <div className="card">
          <h2 className="h2">재료 · 준비 상태</h2>
          {recipe.ingredientsText ? (
            <p className="gov-pre">{recipe.ingredientsText}</p>
          ) : null}
          {usage.map((i) => {
            const have = stock.get(i.ingredientId) ?? 0;
            const ok = have + 1e-6 >= i.qty;
            return (
              <div key={i.ingredientId} className="list-item">
                <span>
                  {i.name}{" "}
                  <span className={`chip ${ok ? "soft" : "warn"}`}>
                    {ok ? "준비됨" : "부족"}
                  </span>
                </span>
                <span className="muted">
                  {i.qty}
                  {i.unit}
                </span>
              </div>
            );
          })}
        </div>
        <div className="card">
          <h2 className="h2">조리</h2>
          {recipe.stepDetails?.length ? (
            <div className="stack gap-8">
              {recipe.stepDetails.map((step) => (
                <div key={step.text}>
                  <p className="gov-pre">{step.text}</p>
                  {step.imageUrl ? (
                    <img
                      className="step-photo"
                      src={govImageSrc(step.imageUrl)}
                      alt=""
                    />
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <ol className="muted">
              {recipe.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          )}
          {recipe.tip ? <p className="gov-pre">{recipe.tip}</p> : null}
        </div>
        <button className="btn btn-primary btn-block" type="button" onClick={onCook}>
          {cooked ? "사용량 수정" : "오늘 요리 시작하기"}
        </button>
        <button className="btn btn-secondary btn-block" type="button" onClick={onSwap}>
          메뉴 변경
        </button>
      </div>
    </div>
  );
}

function Overlay({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="overlay">
      <div className="topbar">
        <button className="btn btn-secondary btn-sm" type="button" onClick={onClose}>
          닫기
        </button>
        <strong>{title}</strong>
      </div>
      <div className="overlay-body">{children}</div>
    </div>
  );
}
