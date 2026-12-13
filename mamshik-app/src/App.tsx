import { useMemo, useState, type ReactNode } from "react";
import {
  ALLERGY_OPTIONS,
  DIFFICULTY_LABEL,
  FRIDGE_QUICK_SEEDS,
  INITIAL_INVENTORY,
  SLOT_LABEL,
  buildMonthPlan,
  buildWeekPlan,
  dateOffset,
  daysUntil,
  formatDateLabel,
  packForIngredient,
  recipeById,
} from "./data";
import {
  rankRecipes,
  recommendIngredients,
  rebuildPlanFromStock,
  recipesUsingIngredient,
  regenerateDayKeepingLocks,
  swapAlternatives,
  withParticle,
  type ScoredRecipe,
  type SwapMode,
} from "./recommend";
import type {
  AppData,
  ChildProfile,
  Horizon,
  InventoryLot,
  MealSlot,
  Recipe,
  TabId,
} from "./types";

const STORAGE_KEY = "mamshik-mvp-v2";

function normalizeData(raw: AppData): AppData {
  return {
    ...raw,
    inventory: (raw.inventory ?? []).map((l) => ({
      ...l,
      estimated: l.estimated ?? true,
    })),
    planDays: (raw.planDays ?? []).map((d) => ({
      ...d,
      locked: d.locked ?? {},
    })),
    shopChecked: raw.shopChecked ?? [],
    savedPlans: raw.savedPlans ?? {},
    mockAlertsEnabled: raw.mockAlertsEnabled ?? true,
  };
}

function loadData(): AppData | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem("mamshik-mvp-v1");
    return raw ? normalizeData(JSON.parse(raw) as AppData) : null;
  } catch {
    return null;
  }
}

function saveData(data: AppData) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

const defaultChild: ChildProfile = {
  nickname: "민준",
  grade: "초2",
  sex: "남",
  lunchAtSchool: true,
  allergies: [],
  picky: ["브로콜리"],
};

function todayIso() {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return d.toISOString().slice(0, 10);
}

export default function App() {
  const [data, setData] = useState<AppData>(
    () =>
      loadData() ?? {
        onboarded: false,
        child: defaultChild,
        horizon: "weekly",
        inventory: INITIAL_INVENTORY,
        planDays: buildWeekPlan(),
        shopChecked: [],
        savedPlans: {},
        mockAlertsEnabled: true,
      },
  );
  const [tab, setTab] = useState<TabId>("home");
  const [onStep, setOnStep] = useState(0);
  const [selectedDate, setSelectedDate] = useState(todayIso());
  const [shopRange, setShopRange] = useState<"today" | "week" | "rest">("week");
  const [shopTick, setShopTick] = useState(0);
  const [stack, setStack] = useState<
    | null
    | { type: "menu"; recipeId: string; slot: MealSlot; date?: string }
    | { type: "snacks" }
    | { type: "expiring" }
    | { type: "inbound" }
    | { type: "ai" }
    | { type: "tips" }
    | { type: "useLot"; lotId: string }
    | { type: "swap"; date: string; slot: MealSlot; recipeId: string }
    | { type: "editLot"; lotId: string }
    | { type: "alerts" }
  >(null);
  const [swapMode, setSwapMode] = useState<SwapMode>("any");
  const [cookRecipe, setCookRecipe] = useState<Recipe | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [switchConfirm, setSwitchConfirm] = useState<Horizon | null>(null);

  const persist = (next: AppData) => {
    setData(next);
    saveData(next);
  };

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2200);
  };

  const expiring = useMemo(
    () =>
      data.inventory
        .filter((l) => daysUntil(l.expiresAt) <= 3)
        .sort((a, b) => daysUntil(a.expiresAt) - daysUntil(b.expiresAt)),
    [data.inventory],
  );

  const todayPlan = data.planDays.find((d) => d.date === todayIso()) ?? data.planDays[0];
  const selectedPlan =
    data.planDays.find((d) => d.date === selectedDate) ?? todayPlan;

  const shopping = useMemo(() => {
    const need = new Map<string, { name: string; qty: number; unit: string }>();
    const today = todayIso();
    const range =
      shopRange === "today"
        ? data.planDays.filter((d) => d.date === today)
        : shopRange === "week"
          ? data.planDays.slice(0, 7)
          : data.planDays;
    for (const day of range) {
      for (const rid of Object.values(day.meals)) {
        if (!rid) continue;
        const recipe = recipeById[rid];
        if (!recipe) continue;
        for (const ing of recipe.ingredients) {
          const prev = need.get(ing.ingredientId) ?? {
            name: ing.name,
            qty: 0,
            unit: ing.unit,
          };
          prev.qty += ing.qty;
          need.set(ing.ingredientId, prev);
        }
      }
    }
    const stock = new Map<string, number>();
    for (const lot of data.inventory) {
      stock.set(lot.ingredientId, (stock.get(lot.ingredientId) ?? 0) + lot.qty);
    }
    const items: { id: string; name: string; need: number; have: number; unit: string; category: string }[] =
      [];
    for (const [id, n] of need) {
      const have = stock.get(id) ?? 0;
      const deficit = Math.max(0, Math.ceil((n.qty - have) * 10) / 10);
      if (deficit > 0) {
        const seed = FRIDGE_QUICK_SEEDS.find((s) => s.ingredientId === id);
        const category =
          seed?.category === "veg"
            ? "채소"
            : seed?.category === "protein"
              ? "단백질"
              : id.includes("milk") || id.includes("cheese") || id.includes("yogurt")
                ? "유제품"
                : "기타";
        items.push({ id, name: n.name, need: deficit, have, unit: n.unit, category });
      }
    }
    return items;
    // shopTick forces refresh after「식단에서 다시 계산」
  }, [data, shopRange, shopTick]);

  const snackable = useMemo(() => {
    const stock = new Map<string, number>();
    for (const lot of data.inventory) {
      stock.set(lot.ingredientId, (stock.get(lot.ingredientId) ?? 0) + lot.qty);
    }
    const blocked = new Set(data.child.allergies);
    const ready: Recipe[] = [];
    const almost: { recipe: Recipe; missing: string }[] = [];
    for (const r of Object.values(recipeById).filter((x) => x.slot === "snack")) {
      if (r.allergyTags.some((t) => data.child.allergies.includes(t))) continue;
      if (r.ingredients.some((i) => blocked.has(i.name))) continue;
      const missing = r.ingredients.filter(
        (i) => (stock.get(i.ingredientId) ?? 0) < i.qty,
      );
      if (missing.length === 0) ready.push(r);
      else if (missing.length === 1) almost.push({ recipe: r, missing: missing[0].name });
    }
    return { ready, almost };
  }, [data.inventory, data.child.allergies]);

  const aiDinner = useMemo(
    () => rankRecipes(data.inventory, data.child, "dinner").slice(0, 4),
    [data.inventory, data.child],
  );
  const aiSnack = useMemo(
    () => rankRecipes(data.inventory, data.child, "snack").slice(0, 3),
    [data.inventory, data.child],
  );
  const ingredientTips = useMemo(
    () => recommendIngredients(data.inventory, shopping),
    [data.inventory, shopping],
  );

  const applyLeftoverRebuild = () => {
    const planDays = rebuildPlanFromStock(
      data.planDays,
      data.inventory,
      data.child,
      todayIso(),
    );
    persist({ ...data, planDays });
    setStack(null);
    setTab("plan");
    showToast("잠긴 끼니 빼고 남은 재료로 다시 짰어요");
  };

  const deductRecipe = (recipe: Recipe) => {
    let inv = [...data.inventory];
    for (const ing of recipe.ingredients) {
      let left = ing.qty;
      inv = inv.map((lot) => {
        if (lot.ingredientId !== ing.ingredientId || left <= 0) return lot;
        const use = Math.min(lot.qty, left);
        left -= use;
        return {
          ...lot,
          qty: Math.round((lot.qty - use) * 10) / 10,
          estimated: true,
        };
      });
    }
    inv = inv.filter((l) => l.qty > 0);
    persist({ ...data, inventory: inv });
    setCookRecipe(null);
    setStack(null);
    showToast("추정 잔량이 업데이트됐어요");
  };

  const setHorizon = (horizon: Horizon) => {
    const savedPlans = {
      ...(data.savedPlans ?? {}),
      [data.horizon]: data.planDays,
    };
    const planDays =
      savedPlans[horizon] ??
      (horizon === "weekly" ? buildWeekPlan() : buildMonthPlan());
    persist({ ...data, horizon, planDays, savedPlans });
    setSelectedDate(todayIso());
    setSwitchConfirm(null);
    showToast(
      horizon === "weekly"
        ? "주간 플랜으로 바꿨어요 (이전 식단 보관)"
        : "한달 플랜으로 바꿨어요 (이전 식단 보관)",
    );
  };

  const toggleLock = (date: string, slot: MealSlot) => {
    const planDays = data.planDays.map((d) => {
      if (d.date !== date) return d;
      const locked = { ...(d.locked ?? {}) };
      locked[slot] = !locked[slot];
      return { ...d, locked };
    });
    persist({ ...data, planDays });
  };

  const applySwap = (date: string, slot: MealSlot, recipeId: string) => {
    const planDays = data.planDays.map((d) =>
      d.date === date ? { ...d, meals: { ...d.meals, [slot]: recipeId } } : d,
    );
    persist({ ...data, planDays });
    setStack(null);
    showToast(`${recipeById[recipeId]?.name ?? "메뉴"}(으)로 바꿨어요`);
  };

  const regenerateSelectedDay = () => {
    const planDays = data.planDays.map((d) =>
      d.date === selectedDate
        ? regenerateDayKeepingLocks(d, data.inventory, data.child)
        : d,
    );
    persist({ ...data, planDays });
    showToast("잠긴 끼니만 남기고 이날을 다시 짰어요");
  };

  const buyCheckedInbound = () => {
    const now = Date.now();
    const lots: InventoryLot[] = [];
    for (const id of data.shopChecked) {
      const item = shopping.find((s) => s.id === id);
      if (!item) continue;
      const pack = packForIngredient(id, {
        name: item.name,
        need: item.need,
        unit: item.unit,
      });
      lots.push({
        id: `l${now}-${id}`,
        ingredientId: id,
        name: pack.name,
        qty: Math.max(pack.qty, item.need),
        unit: pack.unit,
        expiresAt: dateOffset(pack.shelfDays),
        estimated: false,
      });
    }
    if (lots.length === 0) {
      showToast("체크한 재료가 없어요");
      return;
    }
    persist({
      ...data,
      inventory: [...data.inventory, ...lots],
      shopChecked: [],
    });
    setStack(null);
    setTab("fridge");
    showToast(`${lots.length}개 재료를 냉장고에 넣었어요`);
  };

  const updateLot = (lotId: string, patch: Partial<InventoryLot>) => {
    const inventory = data.inventory
      .map((l) => (l.id === lotId ? { ...l, ...patch } : l))
      .filter((l) => l.qty > 0);
    persist({ ...data, inventory });
  };

  const mockAlerts = useMemo(() => {
    const rows: { title: string; body: string; level: "d3" | "d1" | "today" }[] = [];
    for (const lot of data.inventory) {
      const d = daysUntil(lot.expiresAt);
      if (d === 3)
        rows.push({
          title: `D-3 · ${lot.name}`,
          body: `${lot.qty}${lot.unit} · 이번 주 안에 쓰면 좋아요`,
          level: "d3",
        });
      if (d === 1)
        rows.push({
          title: `D-1 · ${lot.name}`,
          body: `내일까지 · ${lot.openedAt ? "개봉됨" : "미개봉"}`,
          level: "d1",
        });
      if (d <= 0)
        rows.push({
          title: `오늘 · ${lot.name}`,
          body: "오늘 안에 쓰거나 폐기해 주세요 (모의 알림)",
          level: "today",
        });
    }
    return rows;
  }, [data.inventory]);

  const addSampleInbound = () => {
    const lot: InventoryLot = {
      id: `l${Date.now()}`,
      ingredientId: "apple",
      name: "사과",
      qty: 3,
      unit: "개",
      expiresAt: dateOffset(7),
      estimated: false,
    };
    persist({ ...data, inventory: [...data.inventory, lot] });
    setStack(null);
    showToast("사과 3개가 냉장고에 들어왔어요");
    setTab("fridge");
  };

  if (!data.onboarded) {
    return (
      <div className="app-shell">
        <div className="phone">
          <Onboarding
            step={onStep}
            setStep={setOnStep}
            child={data.child}
            setChild={(child) => persist({ ...data, child })}
            horizon={data.horizon}
            setHorizonDraft={(horizon) => persist({ ...data, horizon })}
            onFinish={() => {
              const planDays =
                data.horizon === "weekly" ? buildWeekPlan() : buildMonthPlan();
              persist({ ...data, onboarded: true, planDays });
              setTab("home");
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <div className="phone">
        {tab === "home" && (
          <HomeScreen
            data={data}
            todayPlan={todayPlan}
            expiring={expiring}
            snackCount={snackable.ready.length}
            almostSnackCount={snackable.almost.length}
            onOpenMenu={(recipeId, slot) => setStack({ type: "menu", recipeId, slot })}
            onCook={(recipeId) => setCookRecipe(recipeById[recipeId])}
            onSwap={(recipeId, slot) => {
              setSwapMode("any");
              setStack({
                type: "swap",
                date: todayPlan.date,
                slot,
                recipeId,
              });
            }}
            onSnacks={() => setStack({ type: "snacks" })}
            onExpiring={() => setStack({ type: "expiring" })}
            onPlan={(date) => {
              if (date) setSelectedDate(date);
              setTab("plan");
            }}
            onShop={() => setTab("shop")}
            onFridge={() => setTab("fridge")}
            onAi={() => setStack({ type: "ai" })}
          />
        )}
        {tab === "plan" && (
          <PlanScreen
            data={data}
            selectedDate={selectedDate}
            setSelectedDate={setSelectedDate}
            selectedPlan={selectedPlan}
            aiDinner={aiDinner}
            aiSnack={aiSnack}
            onOpenMenu={(recipeId, slot) =>
              setStack({ type: "menu", recipeId, slot, date: selectedDate })
            }
            onSwapMeal={(recipeId, slot) => {
              setSwapMode("any");
              setStack({ type: "swap", date: selectedDate, slot, recipeId });
            }}
            onToggleLock={(slot) => toggleLock(selectedDate, slot)}
            onRequestSwitch={(h) => setSwitchConfirm(h)}
            onRegenerate={() => {
              const planDays =
                data.horizon === "weekly" ? buildWeekPlan() : buildMonthPlan();
              persist({ ...data, planDays });
              showToast("식단을 다시 구성했어요");
            }}
            onRegenerateDay={regenerateSelectedDay}
            onLeftoverRebuild={applyLeftoverRebuild}
            onOpenAiToday={() => setStack({ type: "ai" })}
            onApplyAiMeal={(recipeId, slot) => applySwap(selectedDate, slot, recipeId)}
            onShop={() => setTab("shop")}
          />
        )}
        {tab === "fridge" && (
          <FridgeScreen
            inventory={data.inventory}
            alertsCount={data.mockAlertsEnabled ? mockAlerts.length : 0}
            onInbound={() => setStack({ type: "inbound" })}
            onAlerts={() => setStack({ type: "alerts" })}
            onEditLot={(lotId) => setStack({ type: "editLot", lotId })}
            onUseLot={(lotId) => setStack({ type: "useLot", lotId })}
            onSeedQuick={(seed) => {
              const lot: InventoryLot = {
                id: `l${Date.now()}-${seed.ingredientId}`,
                ingredientId: seed.ingredientId,
                name: seed.name,
                qty: seed.qty,
                unit: seed.unit,
                expiresAt: dateOffset(seed.shelfDays),
                estimated: false,
              };
              persist({ ...data, inventory: [...data.inventory, lot] });
              showToast(`${seed.name}을(를) 냉장고에 넣었어요`);
            }}
            onDiscard={(id) => {
              persist({
                ...data,
                inventory: data.inventory.filter((l) => l.id !== id),
              });
              showToast("폐기 처리했어요");
            }}
          />
        )}
        {tab === "shop" && (
          <ShopScreen
            items={shopping}
            tips={ingredientTips}
            checked={data.shopChecked}
            shopRange={shopRange}
            setShopRange={setShopRange}
            toggle={(id) => {
              const set = new Set(data.shopChecked);
              if (set.has(id)) set.delete(id);
              else set.add(id);
              persist({ ...data, shopChecked: [...set] });
            }}
            onRecalc={() => {
              persist({ ...data, shopChecked: [] });
              setShopTick((t) => t + 1);
              showToast("식단 − 재고로 다시 계산했어요");
            }}
            onBuyChecked={buyCheckedInbound}
            onTips={() => setStack({ type: "tips" })}
          />
        )}
        {tab === "my" && (
          <MyScreen
            data={data}
            alertsCount={mockAlerts.length}
            onReset={() => {
              localStorage.removeItem(STORAGE_KEY);
              localStorage.removeItem("mamshik-mvp-v1");
              window.location.reload();
            }}
            onHorizon={(h) => setSwitchConfirm(h)}
            setChild={(child) => persist({ ...data, child })}
            onToggleAlerts={() =>
              persist({ ...data, mockAlertsEnabled: !data.mockAlertsEnabled })
            }
            onOpenAlerts={() => setStack({ type: "alerts" })}
          />
        )}

        <nav className="tabbar" aria-label="하단 탭">
          {(
            [
              ["home", "홈", "⌂"],
              ["plan", "식단", "☰"],
              ["fridge", "냉장고", "❄"],
              ["shop", "장보기", "🛒"],
              ["my", "마이", "☺"],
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
              {id === "fridge" && expiring.length > 0 && (
                <span className="badge">{expiring.length}</span>
              )}
              {id === "shop" && shopping.filter((s) => !data.shopChecked.includes(s.id)).length > 0 && (
                <span className="badge">
                  {shopping.filter((s) => !data.shopChecked.includes(s.id)).length}
                </span>
              )}
            </button>
          ))}
        </nav>

        {stack?.type === "menu" && recipeById[stack.recipeId] && (
          <MenuDetail
            recipe={recipeById[stack.recipeId]}
            slot={stack.slot}
            onClose={() => setStack(null)}
            onCook={() => setCookRecipe(recipeById[stack.recipeId])}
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
            <p className="lead">비슷한 · 더 쉬운 · 전체 후보 중에서 골라요.</p>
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
                  <div className="row gap-12">
                    <img className="thumb" src={recipe.imageUrl} alt="" />
                    <div style={{ flex: 1 }}>
                      <strong>{recipe.name}</strong>
                      <div className="muted" style={{ fontSize: "0.8rem" }}>
                        {DIFFICULTY_LABEL[recipe.difficulty]} · {recipe.minutes}분 · 보유{" "}
                        {Math.round(coverage * 100)}%
                      </div>
                      <div className="muted" style={{ fontSize: "0.78rem" }}>
                        {reasons.slice(0, 2).join(" · ")}
                      </div>
                    </div>
                  </div>
                </button>
              ))}
              {swapAlternatives(stack.recipeId, data.inventory, data.child, swapMode)
                .length === 0 && <p className="muted">바꿀 메뉴가 없어요.</p>}
            </div>
          </Overlay>
        )}

        {stack?.type === "editLot" && (() => {
          const lot = data.inventory.find((l) => l.id === stack.lotId);
          if (!lot) return null;
          return (
            <Overlay title={`${lot.name} 재고 수정`} onClose={() => setStack(null)}>
              <p className="lead">수량·유통기한·개봉일을 손으로 맞춰요.</p>
              <div className="stack gap-12" style={{ marginTop: 12 }}>
                <div className="field">
                  <label>수량 ({lot.unit})</label>
                  <input
                    type="number"
                    min={0}
                    step={lot.unit === "개" || lot.unit === "장" ? 1 : 10}
                    value={lot.qty}
                    onChange={(e) =>
                      updateLot(lot.id, {
                        qty: Number(e.target.value),
                        estimated: false,
                      })
                    }
                  />
                </div>
                <div className="field">
                  <label>유통기한</label>
                  <input
                    type="date"
                    value={lot.expiresAt}
                    onChange={(e) => updateLot(lot.id, { expiresAt: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>개봉일 (선택)</label>
                  <input
                    type="date"
                    value={lot.openedAt ?? ""}
                    onChange={(e) =>
                      updateLot(lot.id, {
                        openedAt: e.target.value || undefined,
                      })
                    }
                  />
                </div>
                <div className="row gap-8">
                  <span className={`chip ${lot.estimated !== false ? "warn" : "soft"}`}>
                    {lot.estimated !== false ? "추정" : "확인됨"}
                  </span>
                  <button
                    className="btn btn-secondary btn-sm"
                    type="button"
                    onClick={() => updateLot(lot.id, { estimated: false })}
                  >
                    확인 완료
                  </button>
                </div>
                <button
                  className="btn btn-secondary btn-block"
                  type="button"
                  onClick={() => {
                    const half = Math.round((lot.qty / 2) * 10) / 10;
                    updateLot(lot.id, { qty: half, estimated: false });
                    showToast("절반만 남기고 부분 폐기했어요");
                  }}
                >
                  절반 폐기 (부분)
                </button>
                <button
                  className="btn btn-ghost btn-block"
                  type="button"
                  onClick={() => {
                    persist({
                      ...data,
                      inventory: data.inventory.filter((l) => l.id !== lot.id),
                    });
                    setStack(null);
                    showToast("전부 폐기했어요");
                  }}
                >
                  전부 폐기
                </button>
                <button
                  className="btn btn-primary btn-block"
                  type="button"
                  onClick={() => setStack({ type: "useLot", lotId: lot.id })}
                >
                  이 재료로 만들기
                </button>
              </div>
            </Overlay>
          );
        })()}

        {stack?.type === "alerts" && (
          <Overlay title="임박 알림 (모의)" onClose={() => setStack(null)}>
            <p className="lead">
              로컬 미리보기예요. 실제 푸시·서버 알림은 아직 없어요.
            </p>
            <label className="row gap-8" style={{ margin: "12px 0" }}>
              <input
                type="checkbox"
                checked={data.mockAlertsEnabled !== false}
                onChange={() =>
                  persist({ ...data, mockAlertsEnabled: !data.mockAlertsEnabled })
                }
              />
              <span>모의 알림 켜두기</span>
            </label>
            <div className="stack gap-8">
              {mockAlerts.length === 0 && (
                <p className="muted">지금은 D-3/D-1/당일 대상이 없어요.</p>
              )}
              {mockAlerts.map((a) => (
                <div key={a.title + a.body} className="card warn">
                  <strong>{a.title}</strong>
                  <p className="muted" style={{ marginBottom: 0 }}>
                    {a.body}
                  </p>
                </div>
              ))}
            </div>
          </Overlay>
        )}

        {stack?.type === "snacks" && (
          <Overlay title="지금 해줄게" onClose={() => setStack(null)}>
            <p className="muted">냉장고 추정 잔량으로 바로 만들 수 있는 간식이에요.</p>
            <div className="stack gap-12" style={{ marginTop: 12 }}>
              <h2 className="h2">가능</h2>
              {snackable.ready.length === 0 && <p className="muted">지금 바로 가능한 간식이 없어요.</p>}
              {snackable.ready.map((r) => (
                <button
                  key={r.id}
                  className="card"
                  type="button"
                  style={{ textAlign: "left" }}
                  onClick={() => setStack({ type: "menu", recipeId: r.id, slot: "snack" })}
                >
                  <div className="row gap-12">
                    <img className="thumb" src={r.imageUrl} alt="" />
                    <div>
                      <strong>{r.name}</strong>
                      <div className="muted">{r.minutes}분 · 재료 충분</div>
                    </div>
                  </div>
                </button>
              ))}
              <h2 className="h2">거의 가능</h2>
              {snackable.almost.map(({ recipe, missing }) => (
                <div key={recipe.id} className="card">
                  <strong>{recipe.name}</strong>
                  <div className="muted">{missing}만 있으면 돼요</div>
                  <button className="btn btn-secondary btn-sm" type="button" style={{ marginTop: 8 }} onClick={() => { setStack(null); setTab("shop"); }}>
                    장보기로
                  </button>
                </div>
              ))}
            </div>
          </Overlay>
        )}

        {stack?.type === "expiring" && (
          <Overlay title="임박 재료" onClose={() => setStack(null)}>
            <p className="muted">유통기한 임박 · 추정 잔량 기준</p>
            <div className="stack" style={{ marginTop: 12 }}>
              {expiring.map((lot) => {
                const d = daysUntil(lot.expiresAt);
                return (
                  <div key={lot.id} className="card warn">
                    <div className="row between">
                      <strong>{lot.name}</strong>
                      <span className={`chip ${d <= 0 ? "danger" : "warn"}`}>
                        {d <= 0 ? "오늘까지" : `D-${d}`}
                      </span>
                    </div>
                    <div className="muted">
                      {lot.qty}
                      {lot.unit} · {lot.expiresAt}
                    </div>
                    <button
                      className="btn btn-primary btn-sm"
                      type="button"
                      style={{ marginTop: 10 }}
                      onClick={() => setStack({ type: "useLot", lotId: lot.id })}
                    >
                      이 재료로 만들기
                    </button>
                  </div>
                );
              })}
            </div>
          </Overlay>
        )}

        {stack?.type === "inbound" && (
          <Overlay title="식재료 입고" onClose={() => setStack(null)}>
            <p className="muted">샘플 프로토타입 · 카메라 인식 대신 확인 입고 플로우를 체험해요.</p>
            <div className="stack gap-12" style={{ marginTop: 16 }}>
              <button className="card accent" type="button" onClick={addSampleInbound}>
                <strong>카메라·바코드 (샘플)</strong>
                <div className="muted">사과 3개 인식 → 확인 후 입고</div>
              </button>
              <button className="card" type="button" onClick={addSampleInbound}>
                <strong>검색으로 등록</strong>
                <div className="muted">품목·수량·유통기한 입력 (샘플은 사과)</div>
              </button>
            </div>
          </Overlay>
        )}

        {stack?.type === "ai" && (
          <Overlay title="AI 추천" onClose={() => setStack(null)}>
            <p className="lead">
              냉장고·임박·알레르기를 보고 오늘 메뉴를 골랐어요. (규칙 기반 데모)
            </p>
            <div className="section-label">저녁 추천</div>
            <div className="stack gap-8">
              {aiDinner.map(({ recipe, reasons, coverage, missing }) => (
                <button
                  key={recipe.id}
                  type="button"
                  className="card"
                  style={{ textAlign: "left" }}
                  onClick={() => setStack({ type: "menu", recipeId: recipe.id, slot: recipe.slot })}
                >
                  <div className="row gap-12">
                    <img className="thumb" src={recipe.imageUrl} alt="" />
                    <div style={{ flex: 1 }}>
                      <strong>{recipe.name}</strong>
                      <div className="muted" style={{ fontSize: "0.82rem", marginTop: 4 }}>
                        {reasons.join(" · ")}
                      </div>
                      <div className="muted" style={{ fontSize: "0.78rem" }}>
                        보유 {Math.round(coverage * 100)}%
                        {missing.length ? ` · 부족 ${missing.join(", ")}` : ""}
                      </div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
            <div className="section-label">간식 추천</div>
            <div className="stack gap-8">
              {aiSnack.map(({ recipe, reasons }) => (
                <button
                  key={recipe.id}
                  type="button"
                  className="card"
                  style={{ textAlign: "left" }}
                  onClick={() => setStack({ type: "menu", recipeId: recipe.id, slot: "snack" })}
                >
                  <div className="row gap-12">
                    <img className="thumb" src={recipe.imageUrl} alt="" />
                    <div>
                      <strong>{recipe.name}</strong>
                      <div className="muted" style={{ fontSize: "0.82rem" }}>
                        {reasons.join(" · ")}
                      </div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
            <button
              className="btn btn-secondary btn-block"
              type="button"
              style={{ marginTop: 16 }}
              onClick={applyLeftoverRebuild}
            >
              이 기준으로 남은 기간 식단 재구성
            </button>
          </Overlay>
        )}

        {stack?.type === "tips" && (
          <Overlay title="식재료 추천" onClose={() => setStack(null)}>
            <p className="lead">임박 소진 · 식단 부족 · 영양 보완 순으로 골랐어요.</p>
            <div className="stack gap-8" style={{ marginTop: 12 }}>
              {ingredientTips.map((tip) => (
                <div key={tip.name + tip.why} className="card">
                  <div className="row between">
                    <strong>{tip.name}</strong>
                    <span className="chip soft">
                      {tip.priority === "expiry"
                        ? "임박"
                        : tip.priority === "plan"
                          ? "식단"
                          : "영양"}
                    </span>
                  </div>
                  <p className="muted" style={{ marginBottom: 0 }}>
                    {tip.why}
                  </p>
                </div>
              ))}
            </div>
          </Overlay>
        )}

        {stack?.type === "useLot" && (() => {
          const lot = data.inventory.find((l) => l.id === stack.lotId);
          if (!lot) return null;
          const uses = recipesUsingIngredient(lot.ingredientId);
          return (
            <Overlay title={`${withParticle(lot.name, "로")} 만들기`} onClose={() => setStack(null)}>
              <p className="lead">이 재료가 들어가는 레시피예요. 임박이면 우선 써보세요.</p>
              <div className="stack gap-8" style={{ marginTop: 12 }}>
                {uses.length === 0 && <p className="muted">아직 매핑된 레시피가 없어요.</p>}
                {uses.map((recipe) => (
                  <button
                    key={recipe.id}
                    type="button"
                    className="card"
                    style={{ textAlign: "left" }}
                    onClick={() =>
                      setStack({ type: "menu", recipeId: recipe.id, slot: recipe.slot })
                    }
                  >
                    <div className="row gap-12">
                      <img className="thumb" src={recipe.imageUrl} alt="" />
                      <div>
                        <strong>{recipe.name}</strong>
                        <div className="muted">
                          {SLOT_LABEL[recipe.slot]} · {recipe.minutes}분
                        </div>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </Overlay>
          );
        })()}

        {cookRecipe && (
          <div className="sheet-backdrop" onClick={() => setCookRecipe(null)}>
            <div className="sheet" onClick={(e) => e.stopPropagation()}>
              <div className="sheet-handle" />
              <h2 className="h2">만들었어요</h2>
              <p className="muted">{cookRecipe.name} 재료만큼 추정 잔량에서 차감해요.</p>
              <ul className="muted">
                {cookRecipe.ingredients.map((i) => (
                  <li key={i.ingredientId}>
                    {i.name} {i.qty}
                    {i.unit}
                  </li>
                ))}
              </ul>
              <div className="stack gap-8" style={{ marginTop: 12 }}>
                <button className="btn btn-primary btn-block" type="button" onClick={() => deductRecipe(cookRecipe)}>
                  정량 차감
                </button>
                <button className="btn btn-ghost btn-block" type="button" onClick={() => setCookRecipe(null)}>
                  취소
                </button>
              </div>
            </div>
          </div>
        )}

        {switchConfirm && (
          <div className="sheet-backdrop" onClick={() => setSwitchConfirm(null)}>
            <div className="sheet" onClick={(e) => e.stopPropagation()}>
              <div className="sheet-handle" />
              <h2 className="h2">
                {switchConfirm === "weekly" ? "주간 플랜" : "한달 플랜"}으로 바꿀까요?
              </h2>
              <p className="muted">
                식단이 다시 생성되고 장보기 리스트가 재집계돼요. 샘플 데이터 기준 전환입니다.
              </p>
              <div className="stack gap-8" style={{ marginTop: 12 }}>
                <button className="btn btn-primary btn-block" type="button" onClick={() => setHorizon(switchConfirm)}>
                  전환하기
                </button>
                <button className="btn btn-ghost btn-block" type="button" onClick={() => setSwitchConfirm(null)}>
                  취소
                </button>
              </div>
            </div>
          </div>
        )}

        {toast && <div className="toast">{toast}</div>}
      </div>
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
        <p className="muted">아동 개인정보·건강정보 처리 및 영양 추정 면책에 동의해 주세요.</p>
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
          <span>영양 정보는 추정치이며 의학적 진단이 아님을 이해함</span>
        </label>
      </div>
      <button className="btn btn-primary btn-block" type="button" disabled={!ok} onClick={onContinue} style={{ opacity: ok ? 1 : 0.45 }}>
        동의하고 계속
      </button>
    </div>
  );
}

function Onboarding({
  step,
  setStep,
  child,
  setChild,
  horizon,
  setHorizonDraft,
  onFinish,
}: {
  step: number;
  setStep: (n: number) => void;
  child: ChildProfile;
  setChild: (c: ChildProfile) => void;
  horizon: Horizon;
  setHorizonDraft: (h: Horizon) => void;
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
            <div className="eyebrow">FOR MOM</div>
            <h1 className="brand" style={{ color: "#fffdf8" }}>
              맘식
            </h1>
            <p style={{ margin: "10px 0 0", opacity: 0.85 }}>
              오늘 뭐 해줘, 그만 고민하세요.
              <br />
              메뉴부터 집 재료까지 한곳에서.
            </p>
          </div>
          <p className="lead">보호자 계정으로 이용해요. 아이 실명은 받지 않아요.</p>
          <button className="btn btn-primary btn-block" type="button" onClick={() => setStep(1)}>
            시작하기
          </button>
        </div>
      )}

      {step === 1 && <ConsentStep onContinue={() => setStep(2)} />}

      {step === 2 && (
        <div className="stack gap-16">
          <div>
            <div className="eyebrow">아이 프로필</div>
            <h1 className="h1">우리 아이 소개</h1>
          </div>
          <div className="field">
            <label>별명</label>
            <input
              value={child.nickname}
              onChange={(e) => setChild({ ...child, nickname: e.target.value })}
            />
          </div>
          <div className="field">
            <label>학년</label>
            <select
              value={child.grade}
              onChange={(e) => setChild({ ...child, grade: e.target.value })}
            >
              {["초1", "초2", "초3", "초4", "초5", "초6"].map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </div>
          <label className="row gap-8">
            <input
              type="checkbox"
              checked={child.lunchAtSchool}
              onChange={(e) => setChild({ ...child, lunchAtSchool: e.target.checked })}
            />
            <span>평일 점심은 학교급식</span>
          </label>
          <button className="btn btn-primary btn-block" type="button" onClick={() => setStep(3)}>
            다음
          </button>
        </div>
      )}

      {step === 3 && (
        <div className="stack gap-16">
          <div>
            <div className="eyebrow">알레르기 · 특성</div>
            <h1 className="h1">먹으면 안 되는 것</h1>
            <p className="muted">선택하면 식단에서 하드 제외해요.</p>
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
          <button className="btn btn-primary btn-block" type="button" onClick={() => setStep(4)}>
            다음
          </button>
          <button className="btn btn-ghost btn-block" type="button" onClick={() => setStep(4)}>
            해당 없음
          </button>
        </div>
      )}

      {step === 4 && (
        <div className="stack gap-16">
          <div>
            <div className="eyebrow">식단 단위</div>
            <h1 className="h1">주간 vs 한달</h1>
            <p className="muted">언제든 바꿀 수 있어요. 실행은 항상 오늘 메뉴예요.</p>
          </div>
          <div className="seg">
            <button
              type="button"
              className={horizon === "weekly" ? "active" : ""}
              onClick={() => setHorizonDraft("weekly")}
            >
              주간 플랜
            </button>
            <button
              type="button"
              className={horizon === "monthly" ? "active" : ""}
              onClick={() => setHorizonDraft("monthly")}
            >
              한달 플랜
            </button>
          </div>
          <div className="card accent">
            <strong>{horizon === "weekly" ? "주간 플랜" : "한달 플랜"}</strong>
            <p className="muted" style={{ marginBottom: 0 }}>
              {horizon === "weekly"
                ? "매주 장보고 메뉴를 자주 바꾸는 엄마에게 잘 맞아요."
                : "한 번에 크게 짜 두고, 장보기는 주 단위로 나눠 볼 수 있어요."}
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

function HomeScreen({
  data,
  todayPlan,
  expiring,
  snackCount,
  almostSnackCount,
  onOpenMenu,
  onCook,
  onSwap,
  onSnacks,
  onExpiring,
  onPlan,
  onShop,
  onFridge,
  onAi,
}: {
  data: AppData;
  todayPlan: AppData["planDays"][0];
  expiring: InventoryLot[];
  snackCount: number;
  almostSnackCount: number;
  onOpenMenu: (id: string, slot: MealSlot) => void;
  onCook: (id: string) => void;
  onSwap: (id: string, slot: MealSlot) => void;
  onSnacks: () => void;
  onExpiring: () => void;
  onPlan: (date?: string) => void;
  onShop: () => void;
  onFridge: () => void;
  onAi: () => void;
}) {
  const dinnerId = todayPlan.meals.dinner;
  const dinner = dinnerId ? recipeById[dinnerId] : null;
  const breakfast = todayPlan.meals.breakfast
    ? recipeById[todayPlan.meals.breakfast]
    : null;
  const snack = todayPlan.meals.snack ? recipeById[todayPlan.meals.snack] : null;
  const isWeekend = (() => {
    const day = new Date(todayPlan.date + "T12:00:00").getDay();
    return day === 0 || day === 6;
  })();
  const lunchLabel =
    data.child.lunchAtSchool && !isWeekend
      ? "급식"
      : todayPlan.meals.lunch
        ? recipeById[todayPlan.meals.lunch]?.name
        : null;
  const today = todayIso();

  return (
    <div className="screen">
      <p className="home-date">
        {formatDateLabel(todayPlan.date)} · {data.child.grade} {data.child.nickname}
      </p>
      <p className="lead" style={{ marginTop: 4 }}>
        오늘 저녁만 정해져도 하루가 편해져요
      </p>

      <div className="card hero-today" style={{ marginTop: 14 }}>
        <div className="eyebrow">오늘 메뉴</div>
        <div className="today-slots">
          <div className="today-slot">
            <span className="muted">아침</span>
            <strong>{breakfast?.name ?? "—"}</strong>
          </div>
          <div className="today-slot">
            <span className="muted">점심</span>
            <strong>{lunchLabel ?? "—"}</strong>
          </div>
          <div className="today-slot focus">
            <span className="muted">저녁</span>
            <button
              type="button"
              className="today-dinner-btn"
              onClick={() => dinnerId && onOpenMenu(dinnerId, "dinner")}
            >
              <strong>{dinner?.name ?? "비어 있음"}</strong>
              {dinner && (
                <span className="muted">
                  {dinner.minutes}분 · {DIFFICULTY_LABEL[dinner.difficulty]}
                </span>
              )}
            </button>
          </div>
          <div className="today-slot">
            <span className="muted">간식</span>
            <strong>{snack?.name ?? "비어 있음"}</strong>
          </div>
        </div>
        {dinnerId && dinner && (
          <div className="row" style={{ marginTop: 12, gap: 8 }}>
            <button
              className="btn btn-secondary"
              type="button"
              style={{ flex: 1 }}
              onClick={() => onSwap(dinnerId, "dinner")}
            >
              바꿀래요
            </button>
            <button
              className="btn btn-primary"
              type="button"
              style={{ flex: 1 }}
              onClick={() => onCook(dinnerId)}
            >
              만들었어요
            </button>
          </div>
        )}
      </div>

      <div className="quick-tiles">
        <button type="button" className="quick-tile" onClick={() => onPlan()}>
          <span className="quick-ico" aria-hidden>
            ☰
          </span>
          식단
        </button>
        <button type="button" className="quick-tile" onClick={onShop}>
          <span className="quick-ico" aria-hidden>
            🛒
          </span>
          장보기
        </button>
        <button type="button" className="quick-tile" onClick={onFridge}>
          <span className="quick-ico" aria-hidden>
            ❄
          </span>
          냉장고
        </button>
        <button type="button" className="quick-tile" onClick={onExpiring}>
          <span className="quick-ico" aria-hidden>
            !
          </span>
          임박
          {expiring.length > 0 && <span className="chip warn">{expiring.length}</span>}
        </button>
      </div>

      {expiring.length > 0 && (
        <button type="button" className="warn-line" style={{ width: "100%" }} onClick={onExpiring}>
          <span>
            <span className="chip warn" style={{ marginRight: 6 }}>
              임박
            </span>
            {expiring
              .slice(0, 2)
              .map((l) => `${l.name} D-${Math.max(0, daysUntil(l.expiresAt))}`)
              .join(" · ")}
          </span>
          <span>이 재료로 →</span>
        </button>
      )}

      <div className="card" style={{ marginTop: 12 }}>
        <div className="row between">
          <h2 className="h2" style={{ margin: 0 }}>
            이번 주
          </h2>
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => onPlan()}>
            식단 보기
          </button>
        </div>
        <div className="week-strip" style={{ marginTop: 10 }}>
          {data.planDays.slice(0, 7).map((d) => {
            const dinnerName = d.meals.dinner
              ? recipeById[d.meals.dinner]?.name
              : null;
            return (
              <button
                key={d.date}
                type="button"
                className={`week-day ${d.date === today ? "on" : ""}`}
                onClick={() => onPlan(d.date)}
              >
                <span>{formatDateLabel(d.date).match(/\((.)\)/)?.[1] ?? ""}</span>
                <strong>{Number(d.date.slice(8, 10))}</strong>
                <em>{dinnerName ? dinnerName.slice(0, 3) : "+"}</em>
              </button>
            );
          })}
        </div>
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <h2 className="h2">지금 해줄게 · 간식</h2>
        <p className="muted" style={{ margin: "0 0 10px" }}>
          재고로 가능한 간식 {snackCount} · 거의 가능 {almostSnackCount}
        </p>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-secondary" type="button" style={{ flex: 1 }} onClick={onSnacks}>
            목록 보기
          </button>
          <button className="btn btn-primary" type="button" style={{ flex: 1 }} onClick={onAi}>
            오늘 뭐 해줘
          </button>
        </div>
      </div>
      <p className="sample-note" style={{ marginTop: 16 }}>
        와이어 v2 · AI는 규칙 기반 추천(추정)
      </p>
    </div>
  );
}

function PlanScreen({
  data,
  selectedDate,
  setSelectedDate,
  selectedPlan,
  aiDinner,
  aiSnack,
  onOpenMenu,
  onSwapMeal,
  onToggleLock,
  onRequestSwitch,
  onRegenerate,
  onRegenerateDay,
  onLeftoverRebuild,
  onOpenAiToday,
  onApplyAiMeal,
  onShop,
}: {
  data: AppData;
  selectedDate: string;
  setSelectedDate: (d: string) => void;
  selectedPlan: AppData["planDays"][0];
  aiDinner: ScoredRecipe[];
  aiSnack: ScoredRecipe[];
  onOpenMenu: (id: string, slot: MealSlot) => void;
  onSwapMeal: (id: string, slot: MealSlot) => void;
  onToggleLock: (slot: MealSlot) => void;
  onRequestSwitch: (h: Horizon) => void;
  onRegenerate: () => void;
  onRegenerateDay: () => void;
  onLeftoverRebuild: () => void;
  onOpenAiToday: () => void;
  onApplyAiMeal: (recipeId: string, slot: MealSlot) => void;
  onShop: () => void;
}) {
  const [subTab, setSubTab] = useState<"plan" | "ai">("plan");
  const [mealCount, setMealCount] = useState<"auto" | "1" | "2" | "3">("auto");
  const [useLeftover, setUseLeftover] = useState(true);
  const [accepted, setAccepted] = useState<string[]>([]);

  return (
    <div className="screen">
      <div className="row between">
        <div className="brand-mark">식단</div>
        <button className="btn btn-secondary btn-sm" type="button" onClick={onRegenerate}>
          재생성
        </button>
      </div>

      <div className="seg" style={{ margin: "12px 0 8px" }}>
        <button
          type="button"
          className={data.horizon === "weekly" ? "active" : ""}
          onClick={() => data.horizon !== "weekly" && onRequestSwitch("weekly")}
        >
          주간
        </button>
        <button
          type="button"
          className={data.horizon === "monthly" ? "active" : ""}
          onClick={() => data.horizon !== "monthly" && onRequestSwitch("monthly")}
        >
          한달
        </button>
      </div>

      <div className="subtabs" role="tablist" aria-label="식단 서브탭">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "plan"}
          className={subTab === "plan" ? "on" : ""}
          onClick={() => setSubTab("plan")}
        >
          식단
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "ai"}
          className={subTab === "ai" ? "on" : ""}
          onClick={() => setSubTab("ai")}
        >
          AI 추천
        </button>
      </div>

      {subTab === "plan" ? (
        <>
          <p className="muted" style={{ margin: "0 0 10px", fontSize: "0.85rem" }}>
            {data.horizon === "weekly"
              ? `${formatDateLabel(data.planDays[0]?.date ?? "")} — ${formatDateLabel(data.planDays[6]?.date ?? "")}`
              : "한달 그리드 · 날짜를 눌러 편집"}
          </p>

          {data.horizon === "weekly" ? (
            <div className="day-strip">
              {data.planDays.slice(0, 7).map((d) => (
                <button
                  key={d.date}
                  type="button"
                  className={`day-pill ${selectedDate === d.date ? "active" : ""}`}
                  onClick={() => setSelectedDate(d.date)}
                >
                  {formatDateLabel(d.date).split("(")[0]}
                  <div style={{ fontWeight: 500, opacity: 0.85 }}>
                    {formatDateLabel(d.date).match(/\((.)\)/)?.[1]}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="month-grid" style={{ marginBottom: 12 }}>
              {data.planDays.map((d) => {
                const day = Number(d.date.slice(8, 10));
                return (
                  <button
                    key={d.date}
                    type="button"
                    className={`month-cell ${selectedDate === d.date ? "active" : ""}`}
                    onClick={() => setSelectedDate(d.date)}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          )}

          <div className="card" style={{ marginTop: 12 }}>
            <div className="row between">
              <h2 className="h2" style={{ margin: 0 }}>
                {formatDateLabel(selectedPlan.date)}
              </h2>
              <span className="sample-note">잠금 유지</span>
            </div>
            {(Object.entries(selectedPlan.meals) as [MealSlot, string][]).map(([slot, rid]) => {
              const recipe = recipeById[rid];
              if (!recipe) return null;
              if (slot === "lunch" && data.child.lunchAtSchool) {
                const weekend = [0, 6].includes(
                  new Date(selectedPlan.date + "T12:00:00").getDay(),
                );
                if (!weekend) return null;
              }
              const locked = Boolean(selectedPlan.locked?.[slot]);
              return (
                <div key={slot} className="meal-row meal-row-edit">
                  <button
                    type="button"
                    className="meal-row-main"
                    onClick={() => onOpenMenu(rid, slot)}
                  >
                    <img className="thumb" src={recipe.imageUrl} alt="" />
                    <div style={{ flex: 1, textAlign: "left" }}>
                      <div className="muted" style={{ fontSize: "0.78rem" }}>
                        {SLOT_LABEL[slot]} · {DIFFICULTY_LABEL[recipe.difficulty]} · {recipe.minutes}
                        분
                        {recipe.allergyTags.some((t) => data.child.allergies.includes(t))
                          ? " · 알레르기 주의"
                          : ""}
                      </div>
                      <strong>{recipe.name}</strong>
                    </div>
                  </button>
                  <div className="meal-actions">
                    <button
                      type="button"
                      className={`chip ${locked ? "warn" : "soft"}`}
                      onClick={() => onToggleLock(slot)}
                    >
                      {locked ? "잠김" : "잠금"}
                    </button>
                    <button type="button" className="chip" onClick={() => onSwapMeal(rid, slot)}>
                      바꾸기
                    </button>
                  </div>
                </div>
              );
            })}
            {/* empty snack slot affordance */}
            {!selectedPlan.meals.snack && (
              <button
                type="button"
                className="meal-slot-add"
                onClick={() => setSubTab("ai")}
              >
                <span>간식</span>
                <span className="muted">+ 추가 / AI</span>
              </button>
            )}
          </div>

          <button
            className="btn btn-secondary btn-block"
            type="button"
            style={{ marginTop: 12 }}
            onClick={onRegenerateDay}
          >
            이날만 · 잠긴 끼니 유지하고 재생성
          </button>
          <button
            className="btn btn-ghost btn-block"
            type="button"
            style={{ marginTop: 8 }}
            onClick={onShop}
          >
            장보기 바로가기
          </button>
        </>
      ) : (
        <>
          <div className="card accent" style={{ marginTop: 4 }}>
            <h2 className="h2">초등맘용 추천</h2>
            <p className="muted" style={{ margin: 0 }}>
              알레르기 제외 · 급식과 겹치지 않는 저녁 · 보유 재료 우선
            </p>
          </div>
          <button
            className="btn btn-primary btn-block"
            type="button"
            style={{ marginTop: 10 }}
            onClick={onRegenerate}
          >
            주간 식단 추천
          </button>
          <button
            className="btn btn-secondary btn-block"
            type="button"
            style={{ marginTop: 8 }}
            onClick={onOpenAiToday}
          >
            오늘 뭐 해줘?
          </button>

          <div className="card" style={{ marginTop: 12 }}>
            <h2 className="h2">하루 끼니</h2>
            <div className="chips">
              {(["auto", "1", "2", "3"] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  className={mealCount === n ? "on" : ""}
                  onClick={() => setMealCount(n)}
                >
                  {n === "auto" ? "자동" : n}
                </button>
              ))}
            </div>
            <label className="check-line" style={{ marginTop: 10 }}>
              <input
                type="checkbox"
                checked={useLeftover}
                onChange={(e) => setUseLeftover(e.target.checked)}
              />
              남은 재료로 남은 기간 재구성
            </label>
            {useLeftover && (
              <button
                className="btn btn-secondary btn-block"
                type="button"
                style={{ marginTop: 8 }}
                onClick={onLeftoverRebuild}
              >
                지금 재구성 적용
              </button>
            )}
          </div>

          <div className="card quiet" style={{ marginTop: 12 }}>
            <h2 className="h2">미리보기 (수락 전)</h2>
            <p className="muted" style={{ marginTop: 0 }}>저녁 후보 · 탭해서 선택 후 반영</p>
            <div className="stack gap-8">
              {aiDinner.slice(0, 3).map(({ recipe, reasons, coverage }) => {
                const on = accepted.includes(recipe.id);
                return (
                  <button
                    key={recipe.id}
                    type="button"
                    className={`list-item ${on ? "selected-row" : ""}`}
                    style={{ width: "100%", textAlign: "left" }}
                    onClick={() =>
                      setAccepted((prev) =>
                        prev.includes(recipe.id)
                          ? prev.filter((id) => id !== recipe.id)
                          : [...prev, recipe.id],
                      )
                    }
                  >
                    <div className="row gap-12">
                      <span className={`check ${on ? "on" : ""}`}>{on ? "✓" : ""}</span>
                      <div>
                        <strong>{recipe.name}</strong>
                        <div className="muted" style={{ fontSize: "0.8rem" }}>
                          {reasons.join(" · ")} · 보유 {Math.round(coverage * 100)}%
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
              {aiSnack.slice(0, 1).map(({ recipe, reasons }) => (
                <button
                  key={recipe.id}
                  type="button"
                  className="list-item"
                  style={{ width: "100%", textAlign: "left" }}
                  onClick={() => onApplyAiMeal(recipe.id, "snack")}
                >
                  <div>
                    <strong>간식 · {recipe.name}</strong>
                    <div className="muted" style={{ fontSize: "0.8rem" }}>
                      {reasons.join(" · ")}
                    </div>
                  </div>
                </button>
              ))}
            </div>
            <button
              className="btn btn-primary btn-block"
              type="button"
              style={{ marginTop: 12 }}
              disabled={accepted.length === 0}
              onClick={() => {
                const first = accepted[0];
                if (first) onApplyAiMeal(first, "dinner");
                setAccepted([]);
              }}
            >
              선택한 끼니만 반영
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function FridgeScreen({
  inventory,
  alertsCount,
  onInbound,
  onAlerts,
  onEditLot,
  onUseLot,
  onSeedQuick,
  onDiscard,
}: {
  inventory: InventoryLot[];
  alertsCount: number;
  onInbound: () => void;
  onAlerts: () => void;
  onEditLot: (lotId: string) => void;
  onUseLot: (lotId: string) => void;
  onSeedQuick: (seed: (typeof FRIDGE_QUICK_SEEDS)[number]) => void;
  onDiscard: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "soon" | "veg" | "protein">("all");

  const vegIds = new Set(
    FRIDGE_QUICK_SEEDS.filter((s) => s.category === "veg").map((s) => s.ingredientId),
  );
  const proteinIds = new Set(
    FRIDGE_QUICK_SEEDS.filter((s) => s.category === "protein").map((s) => s.ingredientId),
  );

  const filtered = inventory
    .filter((l) => {
      if (query && !l.name.includes(query)) return false;
      const d = daysUntil(l.expiresAt);
      if (filter === "soon") return d <= 3;
      if (filter === "veg") return vegIds.has(l.ingredientId);
      if (filter === "protein") return proteinIds.has(l.ingredientId);
      return true;
    })
    .sort((a, b) => daysUntil(a.expiresAt) - daysUntil(b.expiresAt));

  const LotRow = ({ lot }: { lot: InventoryLot }) => {
    const d = daysUntil(lot.expiresAt);
    return (
      <div className="list-item lot-row">
        <button type="button" className="lot-main" onClick={() => onEditLot(lot.id)}>
          <div>
            <strong>{lot.name}</strong>
            <div className="muted">
              {lot.estimated !== false ? "약 " : ""}
              {lot.qty}
              {lot.unit} · {lot.expiresAt}
              {lot.openedAt ? ` · 개봉 ${lot.openedAt}` : ""}
            </div>
          </div>
        </button>
        <div className="stack" style={{ alignItems: "flex-end", gap: 6 }}>
          <span className={`chip ${lot.estimated !== false ? "warn" : "soft"}`}>
            {lot.estimated !== false ? "추정" : "확인"}
          </span>
          <span className={`chip ${d <= 0 ? "danger" : d <= 3 ? "warn" : "soft"}`}>
            {d <= 0 ? "오늘" : d <= 3 ? `D-${d}` : "여유"}
          </span>
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => onUseLot(lot.id)}>
            레시피
          </button>
          {d <= 3 && (
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => onDiscard(lot.id)}>
              폐기
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="screen">
      <div className="row between">
        <div className="brand-mark">냉장고</div>
        <button className="btn btn-primary btn-sm" type="button" onClick={onInbound}>
          + 입고
        </button>
      </div>

      <div className="est-banner" style={{ marginTop: 12 }}>
        <div>
          <strong>추정 잔량</strong>으로 보여 줘요. 다르면 눌러서 맞추세요.
        </div>
      </div>

      <label className="field" style={{ marginTop: 12 }}>
        <span className="sr-only">검색</span>
        <input
          type="search"
          placeholder="재료 검색"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>

      <div className="chips" style={{ marginTop: 10 }}>
        {(
          [
            ["all", "전체"],
            ["soon", "임박"],
            ["veg", "채소"],
            ["protein", "단백질"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={filter === id ? "on" : ""}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {alertsCount > 0 && (
        <button
          className="btn btn-secondary btn-block"
          type="button"
          style={{ marginTop: 10 }}
          onClick={onAlerts}
        >
          임박 알림 미리보기 ({alertsCount})
        </button>
      )}

      {inventory.length === 0 ? (
        <div className="card" style={{ marginTop: 14 }}>
          <h2 className="h2">자주 쓰는 재료</h2>
          <p className="muted">탭하면 바로 입고돼요 (빈 상태 시드)</p>
          <div className="chips" style={{ marginTop: 8 }}>
            {FRIDGE_QUICK_SEEDS.map((seed) => (
              <button key={seed.ingredientId} type="button" onClick={() => onSeedQuick(seed)}>
                {seed.name}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="section-label">재고 {filtered.length}</div>
          <div className="card">
            {filtered.length === 0 && <p className="muted">조건에 맞는 재료가 없어요.</p>}
            {filtered.map((lot) => (
              <LotRow key={lot.id} lot={lot} />
            ))}
          </div>
          {inventory.length > 0 && inventory.length < 3 && (
            <div className="card quiet" style={{ marginTop: 12 }}>
              <h2 className="h2">자주 쓰는 재료</h2>
              <div className="chips">
                {FRIDGE_QUICK_SEEDS.filter(
                  (s) => !inventory.some((l) => l.ingredientId === s.ingredientId),
                )
                  .slice(0, 5)
                  .map((seed) => (
                    <button key={seed.ingredientId} type="button" onClick={() => onSeedQuick(seed)}>
                      {seed.name}
                    </button>
                  ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ShopScreen({
  items,
  tips,
  checked,
  shopRange,
  setShopRange,
  toggle,
  onRecalc,
  onBuyChecked,
  onTips,
}: {
  items: {
    id: string;
    name: string;
    need: number;
    have: number;
    unit: string;
    category: string;
  }[];
  tips: { name: string; why: string; priority: string }[];
  checked: string[];
  shopRange: "today" | "week" | "rest";
  setShopRange: (r: "today" | "week" | "rest") => void;
  toggle: (id: string) => void;
  onRecalc: () => void;
  onBuyChecked: () => void;
  onTips: () => void;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, typeof items>();
    for (const item of items) {
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return [...map.entries()];
  }, [items]);

  return (
    <div className="screen shop-screen">
      <div className="brand-mark">장보기</div>
      <p className="lead" style={{ marginTop: 4 }}>
        식단 필요 − 재고(추정) · 샀어요면 냉장고로
      </p>

      <div className="seg seg-3" style={{ margin: "12px 0" }}>
        {(
          [
            ["today", "오늘"],
            ["week", "이번 주"],
            ["rest", "남은 기간"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={shopRange === id ? "active" : ""}
            onClick={() => setShopRange(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <button className="btn btn-secondary btn-block" type="button" onClick={onRecalc}>
        식단에서 다시 계산 (필요 − 재고)
      </button>
      <button
        className="btn btn-ghost btn-block"
        type="button"
        style={{ marginTop: 8 }}
        onClick={onTips}
      >
        AI 식재료 추천 ({tips.length})
      </button>

      {items.length === 0 ? (
        <div className="card" style={{ marginTop: 14 }}>
          <p className="muted" style={{ margin: 0 }}>
            부족 재료가 없어요. 식단을 바꾸면 다시 계산해 보세요.
          </p>
        </div>
      ) : (
        groups.map(([cat, rows]) => (
          <div key={cat} className="card" style={{ marginTop: 12 }}>
            <h2 className="h2">{cat}</h2>
            {rows.map((item) => {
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
                      <strong style={{ textDecoration: on ? "line-through" : "none" }}>
                        {item.name}
                      </strong>
                      <div className="muted">
                        {item.need}
                        {item.unit} 부족 · 입고 {pack.qty}
                        {pack.unit}
                      </div>
                    </div>
                    <span className="chip soft">부족</span>
                  </div>
                </button>
              );
            })}
          </div>
        ))
      )}

      {checked.length > 0 && (
        <div className="shop-sticky">
          <button className="btn btn-primary btn-block" type="button" onClick={onBuyChecked}>
            선택 항목 냉장고에 넣기 · {checked.length}
          </button>
        </div>
      )}
    </div>
  );
}

function MyScreen({
  data,
  alertsCount,
  onReset,
  onHorizon,
  setChild,
  onToggleAlerts,
  onOpenAlerts,
}: {
  data: AppData;
  alertsCount: number;
  onReset: () => void;
  onHorizon: (h: Horizon) => void;
  setChild: (c: ChildProfile) => void;
  onToggleAlerts: () => void;
  onOpenAlerts: () => void;
}) {
  return (
    <div className="screen">
      <div className="brand-mark">마이</div>
      <p className="lead" style={{ marginTop: 4 }}>
        아이 정보와 기본 설정을 관리해요
      </p>
      <div className="card accent" style={{ marginTop: 14 }}>
        <strong style={{ fontSize: "1.1rem" }}>{data.child.nickname}</strong>
        <div className="muted">
          {data.child.grade} · {data.child.lunchAtSchool ? "급식" : "도시락"} · 알레르기{" "}
          {data.child.allergies.length || "없음"}
        </div>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <h2 className="h2">기본 식단 단위</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          전환해도 이전 플랜은 보관했다가 복원해요.
        </p>
        <div className="seg">
          <button
            type="button"
            className={data.horizon === "weekly" ? "active" : ""}
            onClick={() => data.horizon !== "weekly" && onHorizon("weekly")}
          >
            주간
          </button>
          <button
            type="button"
            className={data.horizon === "monthly" ? "active" : ""}
            onClick={() => data.horizon !== "monthly" && onHorizon("monthly")}
          >
            한달
          </button>
        </div>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <h2 className="h2">임박 알림 (모의)</h2>
        <label className="row gap-8">
          <input
            type="checkbox"
            checked={data.mockAlertsEnabled !== false}
            onChange={onToggleAlerts}
          />
          <span>D-3 / D-1 / 당일 미리보기 켜기</span>
        </label>
        <button
          className="btn btn-secondary btn-block"
          type="button"
          style={{ marginTop: 10 }}
          onClick={onOpenAlerts}
        >
          알림 목록 보기 ({alertsCount})
        </button>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <h2 className="h2">알레르기 빠른 편집</h2>
        <div className="chips">
          {["우유", "알류", "땅콩", "밀"].map((a) => {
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
      <div className="card" style={{ marginTop: 12 }}>
        <p className="muted" style={{ marginTop: 0 }}>
          영양 수치는 추정치이며 의학적 진단이 아닙니다. 유통기한 알람은 참고용이에요.
        </p>
        <button className="btn btn-secondary btn-block" type="button" onClick={onReset}>
          온보딩부터 다시 체험
        </button>
      </div>
    </div>
  );
}

function MenuDetail({
  recipe,
  slot,
  onClose,
  onCook,
  onSwap,
}: {
  recipe: Recipe;
  slot: MealSlot;
  onClose: () => void;
  onCook: () => void;
  onSwap: () => void;
}) {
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
          <img className="detail-photo" src={recipe.imageUrl} alt={recipe.name} />
          <p className="credit">
            {recipe.imageCredit} · {recipe.imageLicense} License
          </p>
          <div className="eyebrow" style={{ marginTop: 12 }}>
            {SLOT_LABEL[slot]}
          </div>
          <h1 className="h1" style={{ fontFamily: "var(--font-brand)", fontSize: "2rem" }}>
            {recipe.name}
          </h1>
          <p className="lead">
            {recipe.minutes}분 · {DIFFICULTY_LABEL[recipe.difficulty]} · {recipe.nutritionNote}
          </p>
          {recipe.allergyTags.length > 0 && (
            <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 8 }}>
              {recipe.allergyTags.map((t) => (
                <span key={t} className="chip warn">
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="card">
          <h2 className="h2">재료 · 정량</h2>
          {recipe.ingredients.map((i) => (
            <div key={i.ingredientId} className="list-item">
              <span>{i.name}</span>
              <span className="muted">
                {i.qty}
                {i.unit}
              </span>
            </div>
          ))}
        </div>
        <div className="card">
          <h2 className="h2">조리</h2>
          <ol className="muted">
            {recipe.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
        <p className="muted" style={{ fontSize: "0.8rem" }}>
          추정치이며 의학적 진단이 아닙니다. 가공식품은 라벨을 다시 확인해 주세요.
        </p>
        <button className="btn btn-primary btn-block" type="button" onClick={onCook}>
          만들었어요
        </button>
        <button className="btn btn-secondary btn-block" type="button" onClick={onSwap}>
          비슷한 · 더 쉬운 메뉴로 바꾸기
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
