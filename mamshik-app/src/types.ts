export type Horizon = "weekly" | "monthly";
export type TabId = "home" | "plan" | "fridge" | "shop" | "my";

export type MealSlot = "breakfast" | "lunch" | "dinner" | "snack";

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
};

export type Recipe = {
  id: string;
  name: string;
  slot: MealSlot;
  minutes: number;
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
};
