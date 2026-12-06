export type Horizon = "weekly" | "monthly";
export type TabId = "home" | "plan" | "fridge" | "shop" | "my";

export type MealSlot = "breakfast" | "lunch" | "dinner" | "snack";

export type Difficulty = "easy" | "normal" | "hard";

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
  /** 조리 차감·추정 기반이면 true. 수동 보정·샀어요 입고는 false */
  estimated?: boolean;
  /** 개봉일 (있으면 개봉 후 관리) */
  openedAt?: string;
};

export type Recipe = {
  id: string;
  name: string;
  slot: MealSlot;
  minutes: number;
  difficulty: Difficulty;
  /** 알레르기 표시용 태그 (ALLERGY_OPTIONS 이름) */
  allergyTags: string[];
  steps: string[];
  ingredients: { ingredientId: string; name: string; qty: number; unit: string }[];
  nutritionNote: string;
  /** Local or CDN image path */
  imageUrl: string;
  /** Attribution for license display */
  imageCredit: string;
  imageLicense: "Unsplash";
};

export type PlanDay = {
  date: string;
  meals: Partial<Record<MealSlot, string>>; // recipe ids
  /** 잠긴 끼니는 재생성 시 유지 */
  locked?: Partial<Record<MealSlot, boolean>>;
};

export type ChildProfile = {
  nickname: string;
  grade: string;
  sex: string;
  lunchAtSchool: boolean;
  allergies: string[];
  picky: string[];
};

export type AppData = {
  onboarded: boolean;
  child: ChildProfile;
  horizon: Horizon;
  inventory: InventoryLot[];
  planDays: PlanDay[];
  shopChecked: string[];
  /** 주간↔한달 전환 시 보관 */
  savedPlans?: Partial<Record<Horizon, PlanDay[]>>;
  /** 로컬 모의 임박 알림 on/off */
  mockAlertsEnabled?: boolean;
};

export type PackTemplate = {
  name: string;
  qty: number;
  unit: string;
  shelfDays: number;
};
