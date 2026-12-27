export type Horizon = "weekly" | "monthly";
/** Doc v1.0 — 하단 4탭 (마이/설정은 시트) */
export type TabId = "today" | "plan" | "shop" | "fridge";

export type MealSlot = "breakfast" | "lunch" | "dinner" | "snack";

/** 식단에서 고르는 끼니. 기본은 저녁. */
export type CoreMealSlot = "breakfast" | "lunch" | "dinner";

export type Difficulty = "easy" | "normal" | "hard";

export type FoodTypeId =
  | "rice"
  | "ricebowl"
  | "soup"
  | "stew"
  | "stirfry"
  | "grilled"
  | "rolled"
  | "porridge"
  | "namul"
  | "pancake"
  | "snack";

/** 초·중·고 구분 (Doc v1) */
export type SchoolLevel = "elementary" | "middle" | "high";

export type StoragePlace = "fridge" | "freezer" | "pantry" | "counter";

export type Ingredient = {
  id: string;
  name: string;
  unit: string;
  allergy?: boolean;
};

export type InventoryLot = {
  id: string;
  ingredientId: string;
  name: string;
  qty: number;
  unit: string;
  expiresAt: string; // YYYY-MM-DD
  /** 조리 차감·추정 기반이면 true. 샀어요·수동 보정·카메라 확인은 false */
  estimated?: boolean;
  openedAt?: string;
  /** 보관 장소 (Doc v1) */
  storagePlace?: StoragePlace;
  brand?: string;
  /** 카메라·수동 입고 구매일 YYYY-MM-DD */
  purchasedAt?: string;
};

export type Recipe = {
  id: string;
  name: string;
  slot: MealSlot;
  minutes: number;
  difficulty: Difficulty;
  /** 음식 유형 카탈로그 id */
  foodType: FoodTypeId;
  /** 주재료 이름 */
  mainIngredients: string[];
  /** 레시피 기준 인분. 재료량은 이 인분 기준 */
  servings: number;
  allergyTags: string[];
  steps: string[];
  ingredients: { ingredientId: string; name: string; qty: number; unit: string }[];
  nutritionNote: string;
  imageUrl: string;
  imageCredit: string;
  imageLicense: string;
  /** COOKRCP01 순번. 식단 기본 메뉴는 이 값이 있는 정부 레시피만 씁니다. */
  govSeq?: string;
  source?: string;
  sourceService?: string;
  ingredientsText?: string;
  stepDetails?: { text: string; imageUrl: string }[];
  tip?: string;
  allergyUncertain?: boolean;
  /** 이 레시피를 넣을 수 있는 끼니. 없으면 slot 하나만 봅니다. */
  slots?: CoreMealSlot[];
  method?: string;
  dishType?: string;
};

export type PlanDay = {
  date: string;
  meals: Partial<Record<MealSlot, string>>;
  locked?: Partial<Record<MealSlot, boolean>>;
};

export type ChildProfile = {
  nickname: string;
  /** 표시용 학년 문자열 (초2, 중1, 고2 …) */
  grade: string;
  schoolLevel: SchoolLevel;
  sex: string;
  lunchAtSchool: boolean;
  allergies: string[];
  picky: string[];
  /** 가족 인분 (레시피 스케일 stub) */
  servings?: number;
};

export type IngredientUse = {
  ingredientId: string;
  name: string;
  qty: number;
  unit: string;
};

/** Lot-level cook deduction so cancel/correct can restore the same lots. */
export type CookDeduction = {
  lotId: string;
  ingredientId: string;
  name: string;
  qty: number;
  unit: string;
  expiresAt: string;
  estimated?: boolean;
  storagePlace?: StoragePlace;
  brand?: string;
  openedAt?: string;
};

export type CookRecord = {
  id: string;
  date: string;
  slot: MealSlot;
  recipeId: string;
  recipeName: string;
  servings: number;
  usage: IngredientUse[];
  deductions: CookDeduction[];
  cookedAt: string;
};

export type AppData = {
  onboarded: boolean;
  child: ChildProfile;
  horizon: Horizon;
  inventory: InventoryLot[];
  planDays: PlanDay[];
  /** 식단에 넣을 끼니. 없으면 저녁만 */
  plannedMeals?: CoreMealSlot[];
  shopChecked: string[];
  savedPlans?: Partial<Record<Horizon, PlanDay[]>>;
  mockAlertsEnabled?: boolean;
  cookedMeals: CookRecord[];
};

export type PackTemplate = {
  name: string;
  qty: number;
  unit: string;
  shelfDays: number;
};

/** 청정원 우선 상품 추천 (Doc v1) */
export type ProductOffer = {
  id: string;
  ingredientId: string;
  name: string;
  brand: "chungjungone" | "other" | "fresh";
  packLabel: string;
  priceHint: string;
  shopUrl: string;
  shopLabel: string;
};
