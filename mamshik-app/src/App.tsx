import { useMemo, useState, type ReactNode } from "react";
import {
  ALLERGY_OPTIONS,
  INITIAL_INVENTORY,
  SLOT_LABEL,
  buildMonthPlan,
  buildWeekPlan,
  daysUntil,
  formatDateLabel,
  recipeById,
} from "./data";
import {
  rankRecipes,
  recommendIngredients,
  rebuildPlanFromStock,
  recipesUsingIngredient,
  withParticle,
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

const STORAGE_KEY = "mamshik-mvp-v1";

function loadData(): AppData | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AppData) : null;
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
      },
  );
  const [tab, setTab] = useState<TabId>("home");
  const [onStep, setOnStep] = useState(0);
  const [selectedDate, setSelectedDate] = useState(todayIso());
  const [stack, setStack] = useState<
    | null
    | { type: "menu"; recipeId: string; slot: MealSlot }
    | { type: "snacks" }
    | { type: "expiring" }
    | { type: "inbound" }
    | { type: "ai" }
    | { type: "tips" }
    | { type: "useLot"; lotId: string }
  >(null);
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
    const range =
      data.horizon === "weekly"
        ? data.planDays.slice(0, 7)
        : data.planDays.slice(0, 7); // default this-week tab aggregation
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
    const items: { id: string; name: string; need: number; have: number; unit: string }[] =
      [];
    for (const [id, n] of need) {
      const have = stock.get(id) ?? 0;
      const deficit = Math.max(0, Math.ceil((n.qty - have) * 10) / 10);
      if (deficit > 0) {
        items.push({ id, name: n.name, need: deficit, have, unit: n.unit });
      }
    }
    return items;
  }, [data]);

  const snackable = useMemo(() => {
    const stock = new Map<string, number>();
    for (const lot of data.inventory) {
      stock.set(lot.ingredientId, (stock.get(lot.ingredientId) ?? 0) + lot.qty);
    }
    const blocked = new Set(data.child.allergies);
    const ready: Recipe[] = [];
    const almost: { recipe: Recipe; missing: string }[] = [];
    for (const r of Object.values(recipeById).filter((x) => x.slot === "snack")) {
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
    showToast("남은 재료 위주로 식단을 다시 짰어요");
  };

  const deductRecipe = (recipe: Recipe) => {
    let inv = [...data.inventory];
    for (const ing of recipe.ingredients) {
      let left = ing.qty;
      inv = inv.map((lot) => {
        if (lot.ingredientId !== ing.ingredientId || left <= 0) return lot;
        const use = Math.min(lot.qty, left);
        left -= use;
        return { ...lot, qty: Math.round((lot.qty - use) * 10) / 10 };
      });
    }
    inv = inv.filter((l) => l.qty > 0);
    persist({ ...data, inventory: inv });
    setCookRecipe(null);
    setStack(null);
    showToast("추정 잔량이 업데이트됐어요");
  };

  const setHorizon = (horizon: Horizon) => {
    const planDays = horizon === "weekly" ? buildWeekPlan() : buildMonthPlan();
    persist({ ...data, horizon, planDays });
    setSelectedDate(todayIso());
    setSwitchConfirm(null);
    showToast(horizon === "weekly" ? "주간 플랜으로 바꿨어요" : "한달 플랜으로 바꿨어요");
  };

  const addSampleInbound = () => {
    const lot: InventoryLot = {
      id: `l${Date.now()}`,
      ingredientId: "apple",
      name: "사과",
      qty: 3,
      unit: "개",
      expiresAt: (() => {
        const d = new Date();
        d.setDate(d.getDate() + 7);
        return d.toISOString().slice(0, 10);
      })(),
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
            onOpenMenu={(recipeId, slot) => setStack({ type: "menu", recipeId, slot })}
            onSnacks={() => setStack({ type: "snacks" })}
            onExpiring={() => setStack({ type: "expiring" })}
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
            onOpenMenu={(recipeId, slot) => setStack({ type: "menu", recipeId, slot })}
            onRequestSwitch={(h) => setSwitchConfirm(h)}
            onRegenerate={() => {
              const planDays =
                data.horizon === "weekly" ? buildWeekPlan() : buildMonthPlan();
              persist({ ...data, planDays });
              showToast("식단을 다시 구성했어요");
            }}
            onLeftoverRebuild={applyLeftoverRebuild}
          />
        )}
        {tab === "fridge" && (
          <FridgeScreen
            inventory={data.inventory}
            onInbound={() => setStack({ type: "inbound" })}
            onUseLot={(lotId) => setStack({ type: "useLot", lotId })}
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
            toggle={(id) => {
              const set = new Set(data.shopChecked);
              if (set.has(id)) set.delete(id);
              else set.add(id);
              persist({ ...data, shopChecked: [...set] });
            }}
            onInbound={() => setStack({ type: "inbound" })}
            onTips={() => setStack({ type: "tips" })}
          />
        )}
        {tab === "my" && (
          <MyScreen
            data={data}
            onReset={() => {
              localStorage.removeItem(STORAGE_KEY);
              window.location.reload();
            }}
            onHorizon={(h) => setSwitchConfirm(h)}
            setChild={(child) => persist({ ...data, child })}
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
              const alts = Object.values(recipeById).filter(
                (r) => r.slot === stack.slot && r.id !== stack.recipeId,
              );
              if (!alts.length) return;
              const next = alts[0];
              const planDays = data.planDays.map((d) =>
                d.date === (selectedPlan?.date ?? todayIso())
                  ? { ...d, meals: { ...d.meals, [stack.slot]: next.id } }
                  : d,
              );
              persist({ ...data, planDays });
              setStack({ type: "menu", recipeId: next.id, slot: stack.slot });
              showToast(`${next.name}(으)로 바꿨어요`);
            }}
          />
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
  onOpenMenu,
  onSnacks,
  onExpiring,
  onShop,
  onFridge,
  onAi,
}: {
  data: AppData;
  todayPlan: AppData["planDays"][0];
  expiring: InventoryLot[];
  onOpenMenu: (id: string, slot: MealSlot) => void;
  onSnacks: () => void;
  onExpiring: () => void;
  onShop: () => void;
  onFridge: () => void;
  onAi: () => void;
}) {
  const order: MealSlot[] = ["dinner", "breakfast", "lunch", "snack"];
  const heroSlot =
    order.find((slot) => {
      if (slot === "lunch" && data.child.lunchAtSchool) return false;
      return Boolean(todayPlan.meals[slot]);
    }) ?? "dinner";
  const heroId = todayPlan.meals[heroSlot];
  const hero = heroId ? recipeById[heroId] : null;
  const soon = expiring[0];

  return (
    <div className="screen">
      <div className="row between" style={{ marginBottom: 6 }}>
        <div className="brand-mark">맘식</div>
        <span className="chip soft">{data.horizon === "weekly" ? "주간" : "한달"}</span>
      </div>
      <p className="lead">
        {data.child.nickname}에게, 지금 이 메뉴면 충분해요
      </p>

      {hero && (
        <button
          type="button"
          className="hero-meal"
          style={{ width: "100%", textAlign: "left", marginTop: 14 }}
          onClick={() => onOpenMenu(hero.id, heroSlot)}
        >
          <img className="hero-photo" src={hero.imageUrl} alt={hero.name} />
          <div className="hero-shade" />
          <div className="hero-body">
            <div className="slot">지금 {SLOT_LABEL[heroSlot]} · {formatDateLabel(todayPlan.date)}</div>
            <div className="title">{hero.name}</div>
            <div className="meta">{hero.minutes}분 · 재료 추정 충분</div>
            <div className="btn btn-on-dark btn-block" style={{ marginTop: 16 }}>
              메뉴 보고 만들기
            </div>
          </div>
        </button>
      )}

      {soon && (
        <button type="button" className="warn-line" style={{ width: "100%" }} onClick={onExpiring}>
          <span>
            {soon.name} · {daysUntil(soon.expiresAt) <= 0 ? "오늘까지" : `D-${daysUntil(soon.expiresAt)}`}
            {expiring.length > 1 ? ` 외 ${expiring.length - 1}` : ""}
          </span>
          <span>보기</span>
        </button>
      )}

      <button
        className="btn btn-primary btn-block"
        type="button"
        style={{ marginTop: 14 }}
        onClick={onAi}
      >
        AI에게 오늘 뭐 해줘 물어보기
      </button>

      <div className="link-row">
        <button className="link-pill" type="button" onClick={onSnacks}>
          지금 간식
        </button>
        <button className="link-pill" type="button" onClick={onShop}>
          장보기
        </button>
        <button className="link-pill" type="button" onClick={onFridge}>
          냉장고
        </button>
      </div>
      <p className="sample-note" style={{ marginTop: 16 }}>
        샘플 프로토타입 · AI는 규칙 기반 추천(추정)
      </p>
    </div>
  );
}

function PlanScreen({
  data,
  selectedDate,
  setSelectedDate,
  selectedPlan,
  onOpenMenu,
  onRequestSwitch,
  onRegenerate,
  onLeftoverRebuild,
}: {
  data: AppData;
  selectedDate: string;
  setSelectedDate: (d: string) => void;
  selectedPlan: AppData["planDays"][0];
  onOpenMenu: (id: string, slot: MealSlot) => void;
  onRequestSwitch: (h: Horizon) => void;
  onRegenerate: () => void;
  onLeftoverRebuild: () => void;
}) {
  return (
    <div className="screen">
      <div className="row between">
        <div>
          <div className="brand-mark">식단</div>
          <p className="lead" style={{ marginTop: 4 }}>
            계획 단위를 고르고, 날짜만 훑어요
          </p>
        </div>
        <button className="btn btn-secondary btn-sm" type="button" onClick={onRegenerate}>
          다시
        </button>
      </div>
      <button
        className="btn btn-primary btn-block"
        type="button"
        style={{ marginTop: 12 }}
        onClick={onLeftoverRebuild}
      >
        남은 재료로 남은 기간 다시 짜기
      </button>

      <div className="seg" style={{ margin: "14px 0 12px" }}>
        <button
          type="button"
          className={data.horizon === "weekly" ? "active" : ""}
          onClick={() => data.horizon !== "weekly" && onRequestSwitch("weekly")}
        >
          주간 플랜
        </button>
        <button
          type="button"
          className={data.horizon === "monthly" ? "active" : ""}
          onClick={() => data.horizon !== "monthly" && onRequestSwitch("monthly")}
        >
          한달 플랜
        </button>
      </div>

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
          <span className="sample-note">샘플</span>
        </div>
        {(Object.entries(selectedPlan.meals) as [MealSlot, string][]).map(([slot, rid]) => {
          const recipe = recipeById[rid];
          if (!recipe) return null;
          if (slot === "lunch" && data.child.lunchAtSchool) return null;
          return (
            <button
              key={slot}
              className="meal-row"
              type="button"
              onClick={() => onOpenMenu(rid, slot)}
            >
              <img className="thumb" src={recipe.imageUrl} alt="" />
              <div style={{ flex: 1 }}>
                <div className="muted" style={{ fontSize: "0.78rem" }}>
                  {SLOT_LABEL[slot]}
                </div>
                <strong>{recipe.name}</strong>
              </div>
              <span className="chip">보기</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function FridgeScreen({
  inventory,
  onInbound,
  onUseLot,
  onDiscard,
}: {
  inventory: InventoryLot[];
  onInbound: () => void;
  onUseLot: (lotId: string) => void;
  onDiscard: (id: string) => void;
}) {
  const soon = inventory
    .filter((l) => daysUntil(l.expiresAt) <= 3)
    .sort((a, b) => daysUntil(a.expiresAt) - daysUntil(b.expiresAt));
  const rest = inventory
    .filter((l) => daysUntil(l.expiresAt) > 3)
    .sort((a, b) => a.name.localeCompare(b.name, "ko"));

  const LotRow = ({ lot }: { lot: InventoryLot }) => {
    const d = daysUntil(lot.expiresAt);
    return (
      <button type="button" className="list-item" onClick={() => onUseLot(lot.id)}>
        <div>
          <strong>{lot.name}</strong>
          <div className="muted">
            약 {lot.qty}
            {lot.unit} · {lot.expiresAt}
          </div>
        </div>
        <div className="stack" style={{ alignItems: "flex-end", gap: 6 }}>
          <span className={`chip ${d <= 0 ? "danger" : d <= 3 ? "warn" : "soft"}`}>
            {d <= 0 ? "오늘" : d <= 3 ? `D-${d}` : "여유"}
          </span>
          {d <= 3 && (
            <span
              className="btn btn-ghost btn-sm"
              onClick={(e) => {
                e.stopPropagation();
                onDiscard(lot.id);
              }}
            >
              폐기
            </span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="screen">
      <div className="row between">
        <div>
          <div className="brand-mark">냉장고</div>
          <p className="lead" style={{ marginTop: 4 }}>
            완벽한 재고가 아니라, 쓸 만한 추정이에요
          </p>
        </div>
        <button className="btn btn-primary btn-sm" type="button" onClick={onInbound}>
          입고
        </button>
      </div>

      <div className="est-banner" style={{ marginTop: 14 }}>
        <div>
          <strong>추정 잔량</strong>
          <div>조리·입고를 반영한 참고값이에요. 다르면 바로 조정하세요.</div>
        </div>
      </div>

      {soon.length > 0 && (
        <>
          <div className="section-label">빨리 써야 해요</div>
          <div className="card">{soon.map((lot) => <LotRow key={lot.id} lot={lot} />)}</div>
        </>
      )}

      <div className="section-label">여유 있는 재료</div>
      <div className="card quiet">{rest.map((lot) => <LotRow key={lot.id} lot={lot} />)}</div>
    </div>
  );
}

function ShopScreen({
  items,
  tips,
  checked,
  toggle,
  onInbound,
  onTips,
}: {
  items: { id: string; name: string; need: number; have: number; unit: string }[];
  tips: { name: string; why: string; priority: string }[];
  checked: string[];
  toggle: (id: string) => void;
  onInbound: () => void;
  onTips: () => void;
}) {
  return (
    <div className="screen">
      <div className="brand-mark">장보기</div>
      <p className="lead" style={{ marginTop: 4 }}>
        이번 주 부족분만 모아봤어요
      </p>
      <button className="btn btn-secondary btn-block" type="button" style={{ marginTop: 10 }} onClick={onTips}>
        AI 식재료 추천 보기 ({tips.length})
      </button>
      <div className="row" style={{ margin: "12px 0", gap: 8 }}>
        <span className="chip active">이번 주</span>
        <span className="chip">오늘</span>
        <span className="chip">남은 기간</span>
      </div>
      <div className="card">
        {items.length === 0 && <p className="muted">부족 재료가 없어요.</p>}
        {items.map((item) => {
          const on = checked.includes(item.id);
          return (
            <button
              key={item.id}
              type="button"
              className="list-item"
              style={{ width: "100%", textAlign: "left", opacity: on ? 0.55 : 1 }}
              onClick={() => toggle(item.id)}
            >
              <div className="row gap-12">
                <span className={`check ${on ? "on" : ""}`}>{on ? "✓" : ""}</span>
                <div>
                  <strong style={{ textDecoration: on ? "line-through" : "none" }}>
                    {item.name}
                  </strong>
                  <div className="muted">
                    {item.need}
                    {item.unit} 부족 · 보유 {item.have}
                    {item.unit}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
      {checked.length > 0 && (
        <button className="btn btn-primary btn-block" type="button" style={{ marginTop: 12 }} onClick={onInbound}>
          산 재료 냉장고에 넣기
        </button>
      )}
    </div>
  );
}

function MyScreen({
  data,
  onReset,
  onHorizon,
  setChild,
}: {
  data: AppData;
  onReset: () => void;
  onHorizon: (h: Horizon) => void;
  setChild: (c: ChildProfile) => void;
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
          <p className="lead">{recipe.minutes}분 · {recipe.nutritionNote}</p>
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
          다른 메뉴로 교체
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
