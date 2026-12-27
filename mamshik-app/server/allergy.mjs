const RULES = [
  { tag: "알류", words: ["계란", "달걀", "난백", "난황", "메추리알", "마요네즈", "노른자", "흰자"] },
  { tag: "우유", words: ["우유", "생크림", "버터", "치즈", "요거트", "요구르트", "연유", "유크림", "휘핑크림"] },
  { tag: "메밀", words: ["메밀"] },
  { tag: "땅콩", words: ["땅콩"] },
  { tag: "대두", words: ["대두", "두부", "순두부", "연두부", "된장", "간장", "청국장", "콩가루", "두유", "콩나물"] },
  { tag: "밀", words: ["밀가루", "빵가루", "소면", "국수", "우동", "라면", "식빵"] },
  { tag: "고등어", words: ["고등어"] },
  { tag: "게", words: ["게살", "꽃게", "대게"] },
  { tag: "새우", words: ["새우"] },
  { tag: "돼지고기", words: ["돼지고기", "돼지", "삼겹", "베이컨", "햄", "소시지"] },
  { tag: "복숭아", words: ["복숭아"] },
  { tag: "토마토", words: ["토마토"] },
  { tag: "호두", words: ["호두"] },
  { tag: "닭고기", words: ["닭고기", "닭가슴", "닭다리", "닭안심", "치킨"] },
  { tag: "쇠고기", words: ["쇠고기", "소고기", "다짐육", "우둔", "양지"] },
  { tag: "오징어", words: ["오징어"] },
  { tag: "조개류", words: ["조개", "바지락", "홍합", "굴", "전복", "모시조개"] },
  { tag: "잣", words: ["잣"] },
  { tag: "키위", words: ["키위"] },
  { tag: "사과", words: ["사과"] },
];

const UNCERTAIN_HINTS = [
  "소스",
  "양념",
  "육수",
  "액젓",
  "다시다",
  "조미료",
  "맛살",
  "어묵",
  "카레",
  "스프",
  "시판",
  "가공",
];

/** Infer allergy tags from government ingredient text. Unsure recipes are not safe. */
export function inferAllergy(partsText) {
  const text = String(partsText ?? "").replace(/\s+/g, " ").trim();
  if (!text) {
    return { allergyTags: [], allergyUncertain: true };
  }
  const tags = [];
  for (const rule of RULES) {
    if (rule.words.some((word) => text.includes(word))) tags.push(rule.tag);
  }
  // 게 as a lone token is easy to confuse with 게맛살; 꽃게/대게/게살 already covered.
  if (!tags.includes("게") && /(^|[^가-힣])게([^가-힣]|$)/.test(text)) {
    tags.push("게");
  }
  const leftoverUncertain = UNCERTAIN_HINTS.some((hint) => text.includes(hint));
  return {
    allergyTags: tags,
    allergyUncertain: leftoverUncertain,
  };
}

export function recipeConflicts(recipe, allergies) {
  if (!allergies?.length) return false;
  if (recipe.allergyUncertain) return true;
  return (recipe.allergyTags ?? []).some((tag) => allergies.includes(tag));
}
