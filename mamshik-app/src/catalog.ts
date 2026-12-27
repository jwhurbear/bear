import type { FoodTypeId, Recipe } from "./types";

export type FoodType = {
  id: FoodTypeId;
  name: string;
  description: string;
};

/** 앱 안에서 쓰는 음식 유형. 외부 레시피 사이트를 가져오지 않습니다. */
export const FOOD_TYPES: FoodType[] = [
  { id: "rice", name: "밥", description: "밥에 재료를 섞거나 쥐는 한 끼" },
  { id: "ricebowl", name: "덮밥", description: "밥 위에 반찬을 올리는 메뉴" },
  { id: "soup", name: "국", description: "국물과 밥을 함께 내는 메뉴" },
  { id: "stew", name: "찌개", description: "건더기가 많은 국물 요리" },
  { id: "stirfry", name: "볶음", description: "팬에 볶아 내는 반찬·메인" },
  { id: "grilled", name: "구이", description: "굽거나 쪄서 내는 메뉴" },
  { id: "rolled", name: "말이", description: "얇게 말아 써는 반찬" },
  { id: "porridge", name: "죽", description: "부드럽게 끓인 아침·간편식" },
  { id: "namul", name: "나물", description: "채소를 데치거나 무친 반찬" },
  { id: "pancake", name: "전·부침", description: "반죽을 부쳐 내는 메뉴" },
  { id: "snack", name: "간식", description: "끼니 사이 간단한 음식" },
];

export const FOOD_TYPE_LABEL: Record<FoodTypeId, string> = Object.fromEntries(
  FOOD_TYPES.map((t) => [t.id, t.name]),
) as Record<FoodTypeId, string>;

export const foodTypeById = Object.fromEntries(FOOD_TYPES.map((t) => [t.id, t]));

type CatalogMeta = {
  foodType: FoodTypeId;
  mainIngredients: string[];
  servings: number;
};

/** 저장소에 이미 있던 레시피의 카탈로그 메타. 조리 문구는 기존 데이터를 그대로 씁니다. */
export const EXISTING_CATALOG_META: Record<string, CatalogMeta> = {
  r1: { foodType: "rolled", mainIngredients: ["계란", "시금치"], servings: 3 },
  r2: { foodType: "porridge", mainIngredients: ["고구마", "우유"], servings: 3 },
  r3: { foodType: "stirfry", mainIngredients: ["닭가슴살", "브로콜리"], servings: 3 },
  r4: { foodType: "ricebowl", mainIngredients: ["연어", "쌀밥"], servings: 3 },
  r5: { foodType: "stew", mainIngredients: ["두부", "김치"], servings: 3 },
  r6: { foodType: "snack", mainIngredients: ["요거트", "바나나"], servings: 3 },
  r7: { foodType: "snack", mainIngredients: ["사과", "치즈"], servings: 3 },
  r8: { foodType: "soup", mainIngredients: ["미역", "현미밥"], servings: 3 },
  r9: { foodType: "pancake", mainIngredients: ["밀가루", "계란"], servings: 3 },
  r10: { foodType: "rice", mainIngredients: ["밥", "당근"], servings: 3 },
  r11: { foodType: "grilled", mainIngredients: ["식빵", "계란"], servings: 3 },
  r12: { foodType: "soup", mainIngredients: ["된장", "두부"], servings: 3 },
  r13: { foodType: "snack", mainIngredients: ["시리얼", "우유"], servings: 3 },
  r14: { foodType: "rice", mainIngredients: ["밥", "김치"], servings: 3 },
  r15: { foodType: "grilled", mainIngredients: ["고구마"], servings: 3 },
  r16: { foodType: "ricebowl", mainIngredients: ["밥", "시금치"], servings: 3 },
  r17: { foodType: "snack", mainIngredients: ["바나나"], servings: 3 },
  r18: { foodType: "soup", mainIngredients: ["미역", "밥"], servings: 3 },
  r19: { foodType: "stirfry", mainIngredients: ["감자", "당근"], servings: 3 },
};

/**
 * 이 앱을 위해 직접 적은 레시피. 다른 사이트·블로그·SNS 문구를 옮기지 않았습니다.
 * 재료량은 3인 기준입니다.
 */
export const WRITTEN_RECIPES: Recipe[] = [
  {
    id: "r20",
    name: "애호박나물",
    slot: "dinner",
    minutes: 15,
    difficulty: "easy",
    foodType: "namul",
    mainIngredients: ["애호박", "양파"],
    servings: 3,
    allergyTags: [],
    steps: [
      "애호박과 양파를 가늘게 썹니다",
      "팬에 기름을 조금 두르고 양파를 먼저 볶습니다",
      "애호박을 넣고 숨이 죽을 때까지 볶아 소금으로 간합니다",
    ],
    ingredients: [
      { ingredientId: "zucchini", name: "애호박", qty: 200, unit: "g" },
      { ingredientId: "onion", name: "양파", qty: 40, unit: "g" },
    ],
    nutritionNote: "채소 반찬 (추정)",
    imageUrl: "/recipes/r3.jpg",
    imageCredit: "Unsplash · chicken dish",
    imageLicense: "Unsplash",
  },
  {
    id: "r21",
    name: "감자국",
    slot: "dinner",
    minutes: 25,
    difficulty: "easy",
    foodType: "soup",
    mainIngredients: ["감자", "양파"],
    servings: 3,
    allergyTags: [],
    steps: [
      "감자와 양파를 한입 크기로 썹니다",
      "냄비에 물을 붓고 감자를 넣어 끓입니다",
      "양파를 넣고 감자가 익으면 소금으로 간합니다",
    ],
    ingredients: [
      { ingredientId: "potato", name: "감자", qty: 180, unit: "g" },
      { ingredientId: "onion", name: "양파", qty: 50, unit: "g" },
      { ingredientId: "rice", name: "밥", qty: 150, unit: "g" },
    ],
    nutritionNote: "대두·계란 없이 국물 (추정)",
    imageUrl: "/recipes/r8.jpg",
    imageCredit: "Unsplash · warm bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r22",
    name: "시금치나물",
    slot: "dinner",
    minutes: 12,
    difficulty: "easy",
    foodType: "namul",
    mainIngredients: ["시금치"],
    servings: 3,
    allergyTags: [],
    steps: [
      "시금치를 씻어 끓는 물에 짧게 데칩니다",
      "찬물에 헹군 뒤 물기를 짭니다",
      "소금과 참기름으로 가볍게 무칩니다",
    ],
    ingredients: [{ ingredientId: "spinach", name: "시금치", qty: 150, unit: "g" }],
    nutritionNote: "잎채소 반찬 (추정)",
    imageUrl: "/recipes/r10.jpg",
    imageCredit: "Unsplash · rice bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r23",
    name: "당근오이 스틱",
    slot: "snack",
    minutes: 8,
    difficulty: "easy",
    foodType: "snack",
    mainIngredients: ["당근", "오이"],
    servings: 3,
    allergyTags: [],
    steps: [
      "당근과 오이를 막대 모양으로 썹니다",
      "접시에 담고 바로 냅니다",
    ],
    ingredients: [
      { ingredientId: "carrot", name: "당근", qty: 80, unit: "g" },
      { ingredientId: "cucumber", name: "오이", qty: 80, unit: "g" },
    ],
    nutritionNote: "생채소 간식 (추정)",
    imageUrl: "/recipes/r7.jpg",
    imageCredit: "Unsplash · apple",
    imageLicense: "Unsplash",
  },
  {
    id: "r24",
    name: "두부구이",
    slot: "dinner",
    minutes: 18,
    difficulty: "easy",
    foodType: "grilled",
    mainIngredients: ["두부"],
    servings: 3,
    allergyTags: ["대두"],
    steps: [
      "두부를 도톰하게 썰어 물기를 닦습니다",
      "팬에 앞뒤로 노릇하게 굽습니다",
      "간장 한 방울로 간해 담습니다",
    ],
    ingredients: [{ ingredientId: "tofu", name: "두부", qty: 200, unit: "g" }],
    nutritionNote: "식물성 단백질 (추정)",
    imageUrl: "/recipes/r5.jpg",
    imageCredit: "Unsplash · soup bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r25",
    name: "으깬 고구마",
    slot: "breakfast",
    minutes: 20,
    difficulty: "easy",
    foodType: "porridge",
    mainIngredients: ["고구마"],
    servings: 3,
    allergyTags: [],
    steps: [
      "고구마를 쪄서 껍질을 벗깁니다",
      "따뜻할 때 포크로 으깹니다",
      "한입 크기로 담아 냅니다",
    ],
    ingredients: [
      { ingredientId: "sweetpotato", name: "고구마", qty: 200, unit: "g" },
    ],
    nutritionNote: "우유 없이 아침 (추정)",
    imageUrl: "/recipes/r2.jpg",
    imageCredit: "Unsplash · healthy bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r26",
    name: "당근볶음",
    slot: "lunch",
    minutes: 12,
    difficulty: "easy",
    foodType: "stirfry",
    mainIngredients: ["당근", "양파"],
    servings: 3,
    allergyTags: [],
    steps: [
      "당근과 양파를 채 썹니다",
      "팬에 양파를 먼저 볶고 당근을 넣습니다",
      "당근이 부드러워지면 소금으로 간합니다",
    ],
    ingredients: [
      { ingredientId: "carrot", name: "당근", qty: 120, unit: "g" },
      { ingredientId: "onion", name: "양파", qty: 40, unit: "g" },
    ],
    nutritionNote: "주말 점심 반찬 (추정)",
    imageUrl: "/recipes/r3.jpg",
    imageCredit: "Unsplash · chicken dish",
    imageLicense: "Unsplash",
  },
  {
    id: "r27",
    name: "양파감자볶음",
    slot: "dinner",
    minutes: 18,
    difficulty: "easy",
    foodType: "stirfry",
    mainIngredients: ["감자", "양파"],
    servings: 3,
    allergyTags: [],
    steps: [
      "감자는 얇게, 양파는 굵게 썹니다",
      "감자를 먼저 볶아 반쯤 익힙니다",
      "양파를 넣고 숨이 죽으면 불을 끕니다",
    ],
    ingredients: [
      { ingredientId: "potato", name: "감자", qty: 150, unit: "g" },
      { ingredientId: "onion", name: "양파", qty: 60, unit: "g" },
    ],
    nutritionNote: "알레르기 대체 저녁 반찬 (추정)",
    imageUrl: "/recipes/r3.jpg",
    imageCredit: "Unsplash · chicken dish",
    imageLicense: "Unsplash",
  },
  {
    id: "r28",
    name: "찐 고구마 간식",
    slot: "snack",
    minutes: 20,
    difficulty: "easy",
    foodType: "snack",
    mainIngredients: ["고구마"],
    servings: 3,
    allergyTags: [],
    steps: ["고구마를 씻습니다", "찜기에 올려 속이 익을 때까지 찝니다", "한김 식혀 냅니다"],
    ingredients: [
      { ingredientId: "sweetpotato", name: "고구마", qty: 180, unit: "g" },
    ],
    nutritionNote: "우유 없는 간식 (추정)",
    imageUrl: "/recipes/r2.jpg",
    imageCredit: "Unsplash · healthy bowl",
    imageLicense: "Unsplash",
  },
  {
    id: "r29",
    name: "오이무침",
    slot: "dinner",
    minutes: 10,
    difficulty: "easy",
    foodType: "namul",
    mainIngredients: ["오이"],
    servings: 3,
    allergyTags: [],
    steps: [
      "오이를 얇게 썰어 소금을 살짝 뿌립니다",
      "물기를 짠 뒤 식초와 소금으로 무칩니다",
    ],
    ingredients: [{ ingredientId: "cucumber", name: "오이", qty: 150, unit: "g" }],
    nutritionNote: "아삭한 반찬 (추정)",
    imageUrl: "/recipes/r10.jpg",
    imageCredit: "Unsplash · rice bowl",
    imageLicense: "Unsplash",
  },
];

export function withCatalogMeta(
  recipe: Omit<Recipe, "foodType" | "mainIngredients" | "servings">,
): Recipe {
  const meta = EXISTING_CATALOG_META[recipe.id];
  if (!meta) {
    throw new Error(`카탈로그 메타가 없는 레시피: ${recipe.id}`);
  }
  return { ...recipe, ...meta };
}
