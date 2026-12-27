import { WRITTEN_RECIPES, withCatalogMeta } from "./catalog";
import { lookupMealRecipe } from "./govPlan";
import type {
  ChildProfile,
  InventoryLot,
  PackTemplate,
  PlanDay,
  ProductOffer,
  Recipe,
  SchoolLevel,
  StoragePlace,
} from "./types";

export const ALLERGY_OPTIONS = [
  "알류",
  "우유",
  "메밀",
  "땅콩",
  "대두",
  "밀",
  "고등어",
  "게",
  "새우",
  "돼지고기",
  "복숭아",
  "토마토",
  "호두",
  "닭고기",
  "쇠고기",
  "오징어",
  "조개류",
  "잣",
  "키위",
  "사과",
];

export const DIFFICULTY_LABEL = {
  easy: "쉬움",
  normal: "보통",
  hard: "조금 손가요",
} as const;

/** Unsplash License — free to use; credit shown in UI. Photos cached under /recipes. */
const RAW_RECIPES: Omit<Recipe, "foodType" | "mainIngredients" | "servings">[] = [
  {
    id: "r1",
    name: "채소계란말이",
    slot: "breakfast",
    minutes: 15,
    difficulty: "easy",
    allergyTags: ["알류"],
    steps: ["계란 풀고 채소 송송", "팬에 얇게 말아 굽기", "한입 크기로 썰기"],
    ingredients: [
      { ingredientId: "egg", name: "계란", qty: 2, unit: "개" },
      { ingredientId: "carrot", name: "당근", qty: 30, unit: "g" },
      { ingredientId: "spinach", name: "시금치", qty: 40, unit: "g" },
    ],
    nutritionNote: "단백질·철 보완 (추정)",
    imageUrl: "/recipes/r1.jpg",
    imageCredit: "Unsplash · breakfast plate",
    imageLicense: "Unsplash",
  },
  {
    id: "r2",
    name: "고구마죽 모닝",
    slot: "breakfast",
    minutes: 20,
    difficulty: "easy",
    allergyTags: ["우유"],
    steps: ["고구마 찌기", "우유와 으깨 끓이기", "약간 간하기"],
    ingredients: [
      { ingredientId: "sweetpotato", name: "고구마", qty: 150, unit: "g" },
      { ingredientId: "milk", name: "우유", qty: 120, unit: "ml" },
    ],
    nutritionNote: "칼슘·식이섬유 (추정)",
    imageUrl: "/recipes/r2.jpg",
    imageCredit: "Unsplash · healthy bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r3",
    name: "닭가슴살 채소볶음",
    slot: "dinner",
    minutes: 25,
    difficulty: "normal",
    allergyTags: ["닭고기"],
    steps: ["닭 한입 크기", "채소와 함께 볶기", "간장·참기름 마무리"],
    ingredients: [
      { ingredientId: "chicken", name: "닭가슴살", qty: 120, unit: "g" },
      { ingredientId: "broccoli", name: "브로콜리", qty: 80, unit: "g" },
      { ingredientId: "carrot", name: "당근", qty: 40, unit: "g" },
    ],
    nutritionNote: "단백질·비타민 C (추정)",
    imageUrl: "/recipes/r3.jpg",
    imageCredit: "Unsplash · chicken dish",
    imageLicense: "Unsplash",
  },
  {
    id: "r4",
    name: "연어덮밥",
    slot: "dinner",
    minutes: 20,
    difficulty: "normal",
    allergyTags: [],
    steps: ["연어 구워 결따라 찢기", "밥 위에 올리고", "채소 곁들이기"],
    ingredients: [
      { ingredientId: "salmon", name: "연어", qty: 100, unit: "g" },
      { ingredientId: "rice", name: "쌀밥", qty: 150, unit: "g" },
      { ingredientId: "spinach", name: "시금치", qty: 50, unit: "g" },
    ],
    nutritionNote: "오메가3·비타민 D (추정)",
    imageUrl: "/recipes/r4.jpg",
    imageCredit: "Unsplash · salmon dish",
    imageLicense: "Unsplash",
  },
  {
    id: "r5",
    name: "두부김치찌개(순한맛)",
    slot: "dinner",
    minutes: 30,
    difficulty: "normal",
    allergyTags: ["대두"],
    steps: ["채소 볶기", "물·두부 넣고 끓이기", "간 맞춰 마무리"],
    ingredients: [
      { ingredientId: "tofu", name: "두부", qty: 150, unit: "g" },
      { ingredientId: "kimchi", name: "김치", qty: 80, unit: "g" },
      { ingredientId: "onion", name: "양파", qty: 50, unit: "g" },
    ],
    nutritionNote: "칼슘·발효식품 (추정)",
    imageUrl: "/recipes/r5.jpg",
    imageCredit: "Unsplash · soup bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r6",
    name: "바나나 요거트",
    slot: "snack",
    minutes: 5,
    difficulty: "easy",
    allergyTags: ["우유"],
    steps: ["요거트 담기", "바나나 썰어 올리기"],
    ingredients: [
      { ingredientId: "yogurt", name: "요거트", qty: 100, unit: "g" },
      { ingredientId: "banana", name: "바나나", qty: 1, unit: "개" },
    ],
    nutritionNote: "칼슘·간편 간식 (추정)",
    imageUrl: "/recipes/r6.jpg",
    imageCredit: "Unsplash · dessert bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r7",
    name: "사과 치즈 스틱",
    slot: "snack",
    minutes: 5,
    difficulty: "easy",
    allergyTags: ["우유", "사과"],
    steps: ["사과 슬라이스", "치즈와 함께 내기"],
    ingredients: [
      { ingredientId: "apple", name: "사과", qty: 0.5, unit: "개" },
      { ingredientId: "cheese", name: "치즈", qty: 20, unit: "g" },
    ],
    nutritionNote: "칼슘 보완 (추정)",
    imageUrl: "/recipes/r7.jpg",
    imageCredit: "Unsplash · apple",
    imageLicense: "Unsplash",
  },
  {
    id: "r8",
    name: "미역국 + 현미밥",
    slot: "dinner",
    minutes: 35,
    difficulty: "hard",
    allergyTags: ["대두"],
    steps: ["미역 불리기", "국 끓이기", "현미밥과 함께"],
    ingredients: [
      { ingredientId: "seaweed", name: "미역", qty: 15, unit: "g" },
      { ingredientId: "rice", name: "현미밥", qty: 150, unit: "g" },
      { ingredientId: "tofu", name: "두부", qty: 80, unit: "g" },
    ],
    nutritionNote: "요오드·칼슘 (추정)",
    imageUrl: "/recipes/r8.jpg",
    imageCredit: "Unsplash · warm bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r9",
    name: "주말 팬케이크",
    slot: "breakfast",
    minutes: 25,
    difficulty: "normal",
    allergyTags: ["밀", "알류", "우유"],
    steps: ["반죽 섞기", "팬에 굽기", "과일 올리기"],
    ingredients: [
      { ingredientId: "flour", name: "밀가루", qty: 80, unit: "g" },
      { ingredientId: "egg", name: "계란", qty: 1, unit: "개" },
      { ingredientId: "milk", name: "우유", qty: 100, unit: "ml" },
      { ingredientId: "banana", name: "바나나", qty: 0.5, unit: "개" },
    ],
    nutritionNote: "주말 여유 메뉴 (추정)",
    imageUrl: "/recipes/r9.jpg",
    imageCredit: "Unsplash · pancakes",
    imageLicense: "Unsplash",
  },
  {
    id: "r10",
    name: "채소 주먹밥",
    slot: "lunch",
    minutes: 15,
    difficulty: "easy",
    allergyTags: [],
    steps: ["밥에 다진 채소 섞기", "동글게 쥐기"],
    ingredients: [
      { ingredientId: "rice", name: "밥", qty: 120, unit: "g" },
      { ingredientId: "carrot", name: "당근", qty: 20, unit: "g" },
      { ingredientId: "spinach", name: "시금치", qty: 20, unit: "g" },
    ],
    nutritionNote: "주말 점심용 (추정)",
    imageUrl: "/recipes/r10.jpg",
    imageCredit: "Unsplash · rice bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r11",
    name: "계란 토스트",
    slot: "breakfast",
    minutes: 10,
    difficulty: "easy",
    allergyTags: ["알류", "밀", "우유"],
    steps: ["식빵 굽기", "계란 프라이", "함께 담기"],
    ingredients: [
      { ingredientId: "bread", name: "식빵", qty: 2, unit: "장" },
      { ingredientId: "egg", name: "계란", qty: 1, unit: "개" },
      { ingredientId: "butter", name: "버터", qty: 5, unit: "g" },
    ],
    nutritionNote: "바쁜 아침용 (추정)",
    imageUrl: "/recipes/r1.jpg",
    imageCredit: "Unsplash · breakfast plate",
    imageLicense: "Unsplash",
  },
  {
    id: "r12",
    name: "순한 된장국",
    slot: "dinner",
    minutes: 15,
    difficulty: "easy",
    allergyTags: ["대두"],
    steps: ["물 끓이기", "된장·두부·애호박", "약불로 한소끔"],
    ingredients: [
      { ingredientId: "tofu", name: "두부", qty: 100, unit: "g" },
      { ingredientId: "doenjang", name: "된장", qty: 15, unit: "g" },
      { ingredientId: "zucchini", name: "애호박", qty: 80, unit: "g" },
    ],
    nutritionNote: "국물로 수분·나트륨 주의 (추정)",
    imageUrl: "/recipes/r5.jpg",
    imageCredit: "Unsplash · soup bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r13",
    name: "시리얼 우유",
    slot: "snack",
    minutes: 3,
    difficulty: "easy",
    allergyTags: ["우유", "밀"],
    steps: ["볼에 시리얼", "우유 붓기"],
    ingredients: [
      { ingredientId: "cereal", name: "시리얼", qty: 40, unit: "g" },
      { ingredientId: "milk", name: "우유", qty: 150, unit: "ml" },
    ],
    nutritionNote: "초간단 칼슘 간식 (추정)",
    imageUrl: "/recipes/r6.jpg",
    imageCredit: "Unsplash · dessert bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r14",
    name: "순한 김치볶음밥",
    slot: "dinner",
    minutes: 18,
    difficulty: "easy",
    allergyTags: ["알류"],
    steps: ["김치 볶기", "밥 넣고 섞기", "계란 올려 마무리"],
    ingredients: [
      { ingredientId: "rice", name: "밥", qty: 180, unit: "g" },
      { ingredientId: "kimchi", name: "김치", qty: 60, unit: "g" },
      { ingredientId: "egg", name: "계란", qty: 1, unit: "개" },
    ],
    nutritionNote: "남은 밥 활용 (추정)",
    imageUrl: "/recipes/r10.jpg",
    imageCredit: "Unsplash · rice bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r15",
    name: "구운 고구마",
    slot: "breakfast",
    minutes: 25,
    difficulty: "easy",
    allergyTags: [],
    steps: ["고구마 씻기", "오븐이나 에어프라이어에 굽기"],
    ingredients: [{ ingredientId: "sweetpotato", name: "고구마", qty: 150, unit: "g" }],
    nutritionNote: "식이섬유 (추정)",
    imageUrl: "/recipes/r2.jpg",
    imageCredit: "Unsplash · healthy bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r16",
    name: "담백 채소덮밥",
    slot: "dinner",
    minutes: 20,
    difficulty: "easy",
    allergyTags: [],
    steps: ["채소 볶기", "밥 위에 올리기"],
    ingredients: [
      { ingredientId: "rice", name: "밥", qty: 150, unit: "g" },
      { ingredientId: "carrot", name: "당근", qty: 40, unit: "g" },
      { ingredientId: "spinach", name: "시금치", qty: 40, unit: "g" },
      { ingredientId: "onion", name: "양파", qty: 40, unit: "g" },
    ],
    nutritionNote: "알레르기 대체 저녁 (추정)",
    imageUrl: "/recipes/r10.jpg",
    imageCredit: "Unsplash · rice bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r17",
    name: "바나나 한 개",
    slot: "snack",
    minutes: 1,
    difficulty: "easy",
    allergyTags: [],
    steps: ["바나나 껍질 벗기기"],
    ingredients: [{ ingredientId: "banana", name: "바나나", qty: 1, unit: "개" }],
    nutritionNote: "간편 간식 (추정)",
    imageUrl: "/recipes/r6.jpg",
    imageCredit: "Unsplash · dessert bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r18",
    name: "맑은 미역국",
    slot: "dinner",
    minutes: 25,
    difficulty: "easy",
    allergyTags: [],
    steps: ["미역 불리기", "국 끓이기", "밥과 함께"],
    ingredients: [
      { ingredientId: "seaweed", name: "미역", qty: 15, unit: "g" },
      { ingredientId: "rice", name: "밥", qty: 150, unit: "g" },
    ],
    nutritionNote: "대두 없이 국물 (추정)",
    imageUrl: "/recipes/r8.jpg",
    imageCredit: "Unsplash · warm bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r19",
    name: "감자 채소볶음",
    slot: "lunch",
    minutes: 20,
    difficulty: "easy",
    allergyTags: [],
    steps: ["감자·당근 썰기", "팬에 볶기"],
    ingredients: [
      { ingredientId: "potato", name: "감자", qty: 120, unit: "g" },
      { ingredientId: "carrot", name: "당근", qty: 40, unit: "g" },
      { ingredientId: "onion", name: "양파", qty: 40, unit: "g" },
    ],
    nutritionNote: "주말·도시락 점심 (추정)",
    imageUrl: "/recipes/r3.jpg",
    imageCredit: "Unsplash · chicken dish",
    imageLicense: "Unsplash",
  },
];

export const RECIPES: Recipe[] = [
  ...RAW_RECIPES.map(withCatalogMeta),
  ...WRITTEN_RECIPES,
];

const APP_RECIPE_BY_ID: Record<string, Recipe> = Object.fromEntries(
  RECIPES.map((r) => [r.id, r]),
);

export const recipeById: Record<string, Recipe> = new Proxy(APP_RECIPE_BY_ID, {
  get(target, prop, receiver) {
    if (typeof prop === "string") {
      const gov = lookupMealRecipe(prop);
      if (gov) return gov;
    }
    return Reflect.get(target, prop, receiver);
  },
});

export {
  FOOD_TYPES,
  FOOD_TYPE_LABEL,
  foodTypeById,
} from "./catalog";

/** 샀어요 일괄 입고 시 용량·유통기한 기본 템플릿 */
export const PACK_TEMPLATES: Record<string, PackTemplate> = {
  egg: { name: "계란", qty: 10, unit: "개", shelfDays: 14 },
  milk: { name: "우유", qty: 1000, unit: "ml", shelfDays: 7 },
  yogurt: { name: "요거트", qty: 400, unit: "g", shelfDays: 10 },
  cheese: { name: "치즈", qty: 100, unit: "g", shelfDays: 21 },
  chicken: { name: "닭가슴살", qty: 500, unit: "g", shelfDays: 3 },
  salmon: { name: "연어", qty: 200, unit: "g", shelfDays: 2 },
  tofu: { name: "두부", qty: 300, unit: "g", shelfDays: 5 },
  broccoli: { name: "브로콜리", qty: 300, unit: "g", shelfDays: 5 },
  carrot: { name: "당근", qty: 300, unit: "g", shelfDays: 10 },
  spinach: { name: "시금치", qty: 200, unit: "g", shelfDays: 3 },
  banana: { name: "바나나", qty: 6, unit: "개", shelfDays: 5 },
  apple: { name: "사과", qty: 6, unit: "개", shelfDays: 14 },
  rice: { name: "쌀", qty: 2000, unit: "g", shelfDays: 180 },
  flour: { name: "밀가루", qty: 500, unit: "g", shelfDays: 90 },
  kimchi: { name: "김치", qty: 500, unit: "g", shelfDays: 30 },
  onion: { name: "양파", qty: 450, unit: "g", shelfDays: 14 },
  seaweed: { name: "미역", qty: 50, unit: "g", shelfDays: 365 },
  sweetpotato: { name: "고구마", qty: 500, unit: "g", shelfDays: 14 },
  bread: { name: "식빵", qty: 6, unit: "장", shelfDays: 5 },
  butter: { name: "버터", qty: 100, unit: "g", shelfDays: 30 },
  doenjang: { name: "된장", qty: 250, unit: "g", shelfDays: 180 },
  zucchini: { name: "애호박", qty: 400, unit: "g", shelfDays: 7 },
  potato: { name: "감자", qty: 500, unit: "g", shelfDays: 14 },
  cereal: { name: "시리얼", qty: 300, unit: "g", shelfDays: 90 },
  cucumber: { name: "오이", qty: 3, unit: "개", shelfDays: 7 },
};

export function packForIngredient(
  ingredientId: string,
  fallback: { name: string; need: number; unit: string },
): PackTemplate {
  return (
    PACK_TEMPLATES[ingredientId] ?? {
      name: fallback.name,
      qty: Math.max(fallback.need, 1),
      unit: fallback.unit,
      shelfDays: 7,
    }
  );
}

/** 냉장고 빈 상태 · 자주 쓰는 재료 퀵칩 (와이어 v2) */
export const FRIDGE_QUICK_SEEDS: {
  ingredientId: string;
  name: string;
  qty: number;
  unit: string;
  shelfDays: number;
  category: "veg" | "protein" | "other";
}[] = [
  { ingredientId: "onion", name: "양파", qty: 450, unit: "g", shelfDays: 14, category: "veg" },
  { ingredientId: "carrot", name: "당근", qty: 300, unit: "g", shelfDays: 10, category: "veg" },
  { ingredientId: "potato", name: "감자", qty: 500, unit: "g", shelfDays: 14, category: "veg" },
  { ingredientId: "tofu", name: "두부", qty: 300, unit: "g", shelfDays: 5, category: "protein" },
  { ingredientId: "chicken", name: "닭고기", qty: 500, unit: "g", shelfDays: 3, category: "protein" },
  { ingredientId: "egg", name: "계란", qty: 10, unit: "개", shelfDays: 14, category: "protein" },
  { ingredientId: "spinach", name: "시금치", qty: 200, unit: "g", shelfDays: 3, category: "veg" },
  { ingredientId: "kimchi", name: "김치", qty: 500, unit: "g", shelfDays: 30, category: "other" },
];

function iso(offset: number) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
}

export { iso as dateOffset };

export function buildWeekPlan(): PlanDay[] {
  const breakfasts = ["r1", "r11", "r2", "r1", "r11", "r9", "r2"];
  const dinners = ["r3", "r4", "r12", "r14", "r5", "r8", "r3"];
  const snacks = ["r6", "r7", "r13", "r6", "r7", "r13", "r6"];
  return Array.from({ length: 7 }, (_, i) => {
    const date = iso(i);
    const day = new Date(date + "T12:00:00").getDay();
    const weekend = day === 0 || day === 6;
    return {
      date,
      meals: {
        breakfast: breakfasts[i],
        ...(weekend ? { lunch: "r10" } : {}),
        dinner: dinners[i],
        snack: snacks[i],
      },
      locked: {},
    };
  });
}

export function monthSkeleton(days = 30): PlanDay[] {
  return Array.from({ length: days }, (_, i) => ({
    date: iso(i),
    meals: {},
    locked: {},
  }));
}

export function buildMonthPlan(): PlanDay[] {
  const breakfasts = ["r1", "r11", "r2", "r15"];
  const dinners = ["r3", "r4", "r12", "r14", "r5", "r8", "r16", "r18"];
  const snacks = ["r6", "r7", "r13", "r17"];
  const out: PlanDay[] = [];
  for (let i = 0; i < 30; i++) {
    const date = iso(i);
    const day = new Date(date + "T12:00:00").getDay();
    const weekend = day === 0 || day === 6;
    out.push({
      date,
      meals: {
        breakfast: breakfasts[i % breakfasts.length],
        ...(weekend ? { lunch: i % 2 === 0 ? "r10" : "r19" } : {}),
        dinner: dinners[i % dinners.length],
        snack: snacks[i % snacks.length],
      },
      locked: {},
    });
  }
  return out;
}

export const INITIAL_INVENTORY: InventoryLot[] = [
  {
    id: "l1",
    ingredientId: "egg",
    name: "계란",
    qty: 6,
    unit: "개",
    expiresAt: iso(2),
    estimated: true,
    storagePlace: "fridge",
  },
  {
    id: "l2",
    ingredientId: "milk",
    name: "우유",
    qty: 800,
    unit: "ml",
    expiresAt: iso(1),
    estimated: true,
    openedAt: iso(-1),
    storagePlace: "fridge",
  },
  {
    id: "l3",
    ingredientId: "carrot",
    name: "당근",
    qty: 200,
    unit: "g",
    expiresAt: iso(5),
    estimated: true,
    storagePlace: "fridge",
  },
  {
    id: "l4",
    ingredientId: "spinach",
    name: "시금치",
    qty: 100,
    unit: "g",
    expiresAt: iso(0),
    estimated: true,
    storagePlace: "fridge",
  },
  {
    id: "l5",
    ingredientId: "chicken",
    name: "닭가슴살",
    qty: 300,
    unit: "g",
    expiresAt: iso(3),
    estimated: true,
    storagePlace: "freezer",
    brand: "청정원",
  },
  {
    id: "l6",
    ingredientId: "tofu",
    name: "두부",
    qty: 200,
    unit: "g",
    expiresAt: iso(4),
    estimated: true,
    storagePlace: "fridge",
  },
  {
    id: "l7",
    ingredientId: "yogurt",
    name: "요거트",
    qty: 250,
    unit: "g",
    expiresAt: iso(6),
    estimated: true,
    storagePlace: "fridge",
  },
  {
    id: "l8",
    ingredientId: "banana",
    name: "바나나",
    qty: 3,
    unit: "개",
    expiresAt: iso(2),
    estimated: true,
    storagePlace: "counter",
  },
  {
    id: "l9",
    ingredientId: "rice",
    name: "쌀",
    qty: 2000,
    unit: "g",
    expiresAt: iso(90),
    estimated: false,
    storagePlace: "pantry",
  },
  {
    id: "l10",
    ingredientId: "broccoli",
    name: "브로콜리",
    qty: 150,
    unit: "g",
    expiresAt: iso(3),
    estimated: true,
    storagePlace: "fridge",
  },
];

export const SLOT_LABEL: Record<string, string> = {
  breakfast: "아침",
  lunch: "점심",
  dinner: "저녁",
  snack: "간식",
};

export const STORAGE_LABEL: Record<StoragePlace, string> = {
  fridge: "냉장",
  freezer: "냉동",
  pantry: "실온/팬트리",
  counter: "주방 선반",
};

export const SCHOOL_LEVEL_LABEL: Record<SchoolLevel, string> = {
  elementary: "초등",
  middle: "중등",
  high: "고등",
};

export const GRADE_BY_LEVEL: Record<SchoolLevel, string[]> = {
  elementary: ["초1", "초2", "초3", "초4", "초5", "초6"],
  middle: ["중1", "중2", "중3"],
  high: ["고1", "고2", "고3"],
};

export function schoolLevelFromGrade(grade: string): SchoolLevel {
  if (grade.startsWith("중")) return "middle";
  if (grade.startsWith("고")) return "high";
  return "elementary";
}

/** 청정원 우선 → 타 브랜드 → 신선 (Doc v1 §3.5 · ChatGPT 공유 카피) */
export const PRODUCT_OFFERS: ProductOffer[] = [
  {
    id: "p-bulgogi",
    ingredientId: "chicken",
    name: "청정원 소불고기양념",
    brand: "chungjungone",
    packLabel: "500G",
    priceHint: "1순위 추천",
    shopUrl: "https://www.chungjungone.com/",
    shopLabel: "공식몰 바로가기",
  },
  {
    id: "p-doenjang",
    ingredientId: "doenjang",
    name: "청정원 순창 태양초 된장",
    brand: "chungjungone",
    packLabel: "500g",
    priceHint: "1순위 추천",
    shopUrl: "https://www.chungjungone.com/",
    shopLabel: "공식몰 바로가기",
  },
  {
    id: "p-kimchi",
    ingredientId: "kimchi",
    name: "청정원 맛김치",
    brand: "chungjungone",
    packLabel: "1kg",
    priceHint: "1순위 추천",
    shopUrl: "https://www.chungjungone.com/",
    shopLabel: "공식몰 바로가기",
  },
  {
    id: "p-chicken",
    ingredientId: "chicken",
    name: "청정원 닭가슴살 슬라이스",
    brand: "chungjungone",
    packLabel: "500g",
    priceHint: "레시피 연계",
    shopUrl: "https://www.chungjungone.com/",
    shopLabel: "공식몰 바로가기",
  },
  {
    id: "p-tofu",
    ingredientId: "tofu",
    name: "청정원 찌개용 두부",
    brand: "chungjungone",
    packLabel: "300g",
    priceHint: "레시피 연계",
    shopUrl: "https://www.chungjungone.com/",
    shopLabel: "공식몰 바로가기",
  },
  {
    id: "p-egg",
    ingredientId: "egg",
    name: "신선 계란",
    brand: "fresh",
    packLabel: "10구",
    priceHint: "시세",
    shopUrl: "https://www.chungjungone.com/",
    shopLabel: "공식몰 바로가기",
  },
  {
    id: "p-spinach",
    ingredientId: "spinach",
    name: "시금치 단",
    brand: "fresh",
    packLabel: "200g",
    priceHint: "시세",
    shopUrl: "https://www.chungjungone.com/",
    shopLabel: "공식몰 바로가기",
  },
  {
    id: "p-onion",
    ingredientId: "onion",
    name: "양파",
    brand: "fresh",
    packLabel: "3개입",
    priceHint: "시세",
    shopUrl: "https://www.chungjungone.com/",
    shopLabel: "공식몰 바로가기",
  },
  {
    id: "p-broccoli",
    ingredientId: "broccoli",
    name: "브로콜리",
    brand: "other",
    packLabel: "1송이",
    priceHint: "시세",
    shopUrl: "https://www.chungjungone.com/",
    shopLabel: "공식몰 바로가기",
  },
];

export const INGREDIENT_ALLERGY: Record<string, string> = {
  egg: "알류",
  milk: "우유",
  yogurt: "우유",
  cheese: "우유",
  butter: "우유",
  flour: "밀",
  bread: "밀",
  cereal: "밀",
  tofu: "대두",
  doenjang: "대두",
  chicken: "닭고기",
  apple: "사과",
};

export const DEFAULT_CHILD: ChildProfile = {
  nickname: "민준",
  grade: "초2",
  schoolLevel: "elementary",
  sex: "남",
  lunchAtSchool: true,
  allergies: [],
  picky: ["브로콜리"],
  servings: 3,
};

export function offersForIngredient(ingredientId: string): ProductOffer[] {
  const hits = PRODUCT_OFFERS.filter((p) => p.ingredientId === ingredientId);
  return hits.sort((a, b) => {
    const rank = (x: ProductOffer["brand"]) =>
      x === "chungjungone" ? 0 : x === "other" ? 1 : 2;
    return rank(a.brand) - rank(b.brand);
  });
}

export function daysUntil(date: string) {
  const today = new Date(iso(0) + "T12:00:00").getTime();
  const t = new Date(date + "T12:00:00").getTime();
  return Math.round((t - today) / 86400000);
}

export function formatDateLabel(date: string) {
  const d = new Date(date + "T12:00:00");
  const week = ["일", "월", "화", "수", "목", "금", "토"];
  return `${d.getMonth() + 1}/${d.getDate()}(${week[d.getDay()]})`;
}
