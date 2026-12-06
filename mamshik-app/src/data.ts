import type { InventoryLot, PlanDay, Recipe } from "./types";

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

/** Unsplash License — free to use; credit shown in UI. Photos cached under /recipes. */
export const RECIPES: Recipe[] = [
  {
    id: "r1",
    name: "채소계란말이",
    slot: "breakfast",
    minutes: 15,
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
];

export const recipeById = Object.fromEntries(RECIPES.map((r) => [r.id, r]));

function iso(offset: number) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
}

export function buildWeekPlan(): PlanDay[] {
  const breakfasts = ["r1", "r2", "r1", "r2", "r1", "r9", "r2"];
  const dinners = ["r3", "r4", "r5", "r8", "r3", "r4", "r5"];
  const snacks = ["r6", "r7", "r6", "r7", "r6", "r7", "r6"];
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
    };
  });
}

export function buildMonthPlan(): PlanDay[] {
  const dinners = ["r3", "r4", "r5", "r8"];
  const snacks = ["r6", "r7"];
  const out: PlanDay[] = [];
  for (let i = 0; i < 30; i++) {
    const date = iso(i);
    const day = new Date(date + "T12:00:00").getDay();
    const weekend = day === 0 || day === 6;
    out.push({
      date,
      meals: {
        breakfast: i % 2 === 0 ? "r1" : "r2",
        ...(weekend ? { lunch: "r10" } : {}),
        dinner: dinners[i % dinners.length],
        snack: snacks[i % snacks.length],
      },
    });
  }
  return out;
}

export const INITIAL_INVENTORY: InventoryLot[] = [
  { id: "l1", ingredientId: "egg", name: "계란", qty: 6, unit: "개", expiresAt: iso(2) },
  { id: "l2", ingredientId: "milk", name: "우유", qty: 800, unit: "ml", expiresAt: iso(1) },
  { id: "l3", ingredientId: "carrot", name: "당근", qty: 200, unit: "g", expiresAt: iso(5) },
  { id: "l4", ingredientId: "spinach", name: "시금치", qty: 100, unit: "g", expiresAt: iso(0) },
  { id: "l5", ingredientId: "chicken", name: "닭가슴살", qty: 300, unit: "g", expiresAt: iso(3) },
  { id: "l6", ingredientId: "tofu", name: "두부", qty: 200, unit: "g", expiresAt: iso(4) },
  { id: "l7", ingredientId: "yogurt", name: "요거트", qty: 250, unit: "g", expiresAt: iso(6) },
  { id: "l8", ingredientId: "banana", name: "바나나", qty: 3, unit: "개", expiresAt: iso(2) },
  { id: "l9", ingredientId: "rice", name: "쌀", qty: 2000, unit: "g", expiresAt: iso(90) },
  { id: "l10", ingredientId: "broccoli", name: "브로콜리", qty: 150, unit: "g", expiresAt: iso(3) },
];

export const SLOT_LABEL: Record<string, string> = {
  breakfast: "아침",
  lunch: "점심",
  dinner: "저녁",
  snack: "간식",
};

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
