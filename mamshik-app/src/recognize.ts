import { BarcodeFormat, BrowserMultiFormatReader } from "@zxing/browser";
import { createWorker, type Worker } from "tesseract.js";
import { PACK_TEMPLATES } from "./data";
import { storageForIngredient } from "./loop";
import type { StoragePlace } from "./types";

export type RecognizeStatus = "recognized" | "partial" | "failed";

export type InboundDraft = {
  productName: string;
  brand: string;
  packQty: string;
  packUnit: string;
  count: string;
  purchasedAt: string;
  expiresAt: string;
  storagePlace: StoragePlace;
  ingredientId: string;
  produce: boolean;
  status: RecognizeStatus;
  method: string;
  message: string;
  rawText: string;
  barcode: string;
};

type CatalogItem = {
  id: string;
  name: string;
  unit: string;
  aliases: string[];
  produce: boolean;
  gramsPerEach?: number;
};

const PRODUCE_IDS = new Set([
  "carrot",
  "spinach",
  "broccoli",
  "banana",
  "apple",
  "onion",
  "sweetpotato",
  "zucchini",
  "potato",
]);

const GRAMS_PER_EACH: Record<string, number> = {
  onion: 150,
  potato: 150,
  carrot: 100,
  apple: 200,
  sweetpotato: 150,
  zucchini: 200,
  banana: 120,
};

const ALIASES: Record<string, string[]> = {
  egg: ["계란", "달걀", "특란", "왕란", "egg", "eggs"],
  milk: ["우유", "흰우유", "milk"],
  yogurt: ["요거트", "요구르트", "yogurt", "yoghurt"],
  cheese: ["치즈", "cheese"],
  chicken: ["닭가슴살", "닭고기", "닭", "chicken"],
  salmon: ["연어", "훈제연어", "salmon"],
  tofu: ["두부", "tofu"],
  broccoli: ["브로콜리", "broccoli"],
  carrot: ["당근", "carrot"],
  spinach: ["시금치", "spinach"],
  banana: ["바나나", "banana"],
  apple: ["사과", "apple"],
  rice: ["쌀", "백미", "현미", "rice"],
  flour: ["밀가루", "flour"],
  kimchi: ["맛김치", "포기김치", "배추김치", "김치", "kimchi"],
  onion: ["양파", "onion"],
  seaweed: ["미역", "seaweed"],
  sweetpotato: ["고구마", "sweetpotato"],
  bread: ["식빵", "bread"],
  butter: ["버터", "butter"],
  doenjang: ["된장", "doenjang"],
  zucchini: ["애호박", "zucchini"],
  potato: ["감자", "potato"],
  cereal: ["시리얼", "cereal"],
};

/** Demo EAN-13 values printed on the verification labels. Unknown codes stay unmatched. */
export const BARCODE_CATALOG: Record<
  string,
  { ingredientId: string; productName: string; brand: string; packQty: number; packUnit: string }
> = {
  "8801234500012": {
    ingredientId: "onion",
    productName: "양파",
    brand: "",
    packQty: 450,
    packUnit: "g",
  },
  "8801234500029": {
    ingredientId: "kimchi",
    productName: "맛김치",
    brand: "청정원",
    packQty: 500,
    packUnit: "g",
  },
};

export const INBOUND_CATALOG: CatalogItem[] = Object.entries(PACK_TEMPLATES).map(
  ([id, pack]) => ({
    id,
    name: pack.name,
    unit: pack.unit,
    aliases: ALIASES[id] ?? [pack.name],
    produce: PRODUCE_IDS.has(id),
    gramsPerEach: GRAMS_PER_EACH[id],
  }),
);

const UNIT_ALIASES: Record<string, string> = {
  kg: "kg",
  g: "g",
  ｇ: "g",
  ml: "ml",
  mL: "ml",
  l: "L",
  L: "L",
  개: "개",
  구: "개",
  입: "개",
  장: "장",
  모: "모",
  단: "단",
  병: "병",
  팩: "팩",
  그램: "g",
  그람: "g",
};

let ocrWorker: Promise<Worker> | null = null;
let engWorker: Promise<Worker> | null = null;

function todayIso() {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return d.toISOString().slice(0, 10);
}

export function emptyDraft(partial?: Partial<InboundDraft>): InboundDraft {
  return {
    productName: "",
    brand: "",
    packQty: "",
    packUnit: "g",
    count: "1",
    purchasedAt: todayIso(),
    expiresAt: "",
    storagePlace: "fridge",
    ingredientId: "",
    produce: false,
    status: "failed",
    method: "직접 입력",
    message: "인식하지 못했어요. 상품을 직접 입력해 주세요.",
    rawText: "",
    barcode: "",
    ...partial,
  };
}

function normalizeText(text: string) {
  return text
    .replace(/[|]/g, "I")
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, " ")
    .trim();
}

function compact(text: string) {
  return normalizeText(text).replace(/\s+/g, "").toLowerCase();
}

export function matchIngredient(name: string): CatalogItem | null {
  const hay = compact(name);
  if (!hay) return null;
  let best: { item: CatalogItem; alias: string } | null = null;
  for (const item of INBOUND_CATALOG) {
    for (const alias of item.aliases) {
      const needle = compact(alias);
      if (!needle) continue;
      if (hay.includes(needle) && (!best || needle.length > best.alias.length)) {
        best = { item, alias: needle };
      }
    }
  }
  return best?.item ?? null;
}

function parsePack(text: string): { qty: number; unit: string } | null {
  const src = normalizeText(text);
  const re =
    /(\d+(?:[.,]\d+)?)\s*(kg|KG|g|G|ｇ|ml|mL|ML|l|L|개|구|입|장|모|단|병|팩|그램|그람)/g;
  let match: RegExpExecArray | null;
  let found: { qty: number; unit: string } | null = null;
  while ((match = re.exec(src))) {
    const qty = Number(match[1].replace(",", "."));
    const rawUnit = match[2];
    const unit = UNIT_ALIASES[rawUnit] ?? UNIT_ALIASES[rawUnit.toLowerCase()] ?? rawUnit.toLowerCase();
    if (!Number.isFinite(qty) || qty <= 0) continue;
    if (!found || unit === "g" || unit === "kg" || unit === "ml" || unit === "L") {
      found = { qty, unit };
    }
  }
  return found;
}

function parseCount(text: string): number | null {
  const m = normalizeText(text).match(/수량\s*(\d+)/);
  if (!m) return null;
  const n = Number(m[1]);
  return n > 0 && n < 100 ? n : null;
}

function parseDate(text: string): string | null {
  const src = normalizeText(text);
  const iso = src.match(/(20\d{2})[.\-/년]\s*(\d{1,2})[.\-/월]\s*(\d{1,2})/);
  if (iso) {
    const y = iso[1];
    const m = iso[2].padStart(2, "0");
    const d = iso[3].padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const short = src.match(/(?:소비기한|유통기한|까지)?\s*(\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
  if (short) {
    return `20${short[1]}-${short[2].padStart(2, "0")}-${short[3].padStart(2, "0")}`;
  }
  return null;
}

function parseBrand(text: string): string {
  const src = compact(text);
  if (src.includes("청정원") || src.includes("chungjungone")) return "청정원";
  return "";
}

function catalogById(id: string) {
  return INBOUND_CATALOG.find((item) => item.id === id) ?? null;
}

export function draftFromBarcode(code: string): InboundDraft | null {
  const hit = BARCODE_CATALOG[code.replace(/\s+/g, "")];
  if (!hit) return null;
  const item = catalogById(hit.ingredientId);
  return emptyDraft({
    productName: hit.productName,
    brand: hit.brand,
    packQty: String(hit.packQty),
    packUnit: hit.packUnit,
    count: "1",
    purchasedAt: todayIso(),
    expiresAt: "",
    storagePlace: storageForIngredient(hit.ingredientId),
    ingredientId: hit.ingredientId,
    produce: Boolean(item?.produce),
    status: item?.produce ? "partial" : "recognized",
    method: "바코드",
    message: item?.produce
      ? "바코드로 종류를 확인했어요. 무게와 날짜를 확인해 주세요."
      : "바코드로 상품을 확인했어요. 날짜가 비어 있으면 입력해 주세요.",
    barcode: code,
  });
}

export function draftFromOcrText(text: string, barcode = ""): InboundDraft {
  const raw = normalizeText(text);
  const item = matchIngredient(raw);
  const pack = parsePack(raw);
  const brand = parseBrand(raw);
  const expiresAt = parseDate(raw) ?? "";
  const count = parseCount(raw);

  if (!item) {
    return emptyDraft({
      rawText: raw,
      barcode,
      method: raw ? "포장지 OCR" : "직접 입력",
      message: raw
        ? "글자는 읽었지만 등록된 식재료와 맞지 않아요. 상품을 직접 입력해 주세요."
        : "인식하지 못했어요. 상품을 직접 입력해 주세요.",
    });
  }

  const produce = item.produce;
  const packQty = produce ? "" : pack ? String(pack.qty) : "";
  const packUnit = produce
    ? item.unit
    : pack
      ? pack.unit
      : item.unit;
  const status: RecognizeStatus = produce
    ? "partial"
    : packQty
      ? "recognized"
      : "partial";

  return emptyDraft({
    productName: item.name,
    brand,
    packQty,
    packUnit,
    count: count ? String(count) : "1",
    purchasedAt: todayIso(),
    expiresAt: produce ? expiresAt : expiresAt,
    storagePlace: storageForIngredient(item.id),
    ingredientId: item.id,
    produce,
    status,
    method: barcode ? "바코드 · 포장지 OCR" : "포장지 OCR",
    message: produce
      ? "사진에서 종류를 읽었어요. 무게와 날짜는 직접 입력해 주세요."
      : packQty
        ? "사진에서 읽은 값을 확인해 주세요. 틀린 칸은 고칠 수 있어요."
        : "상품명은 읽었어요. 용량과 날짜를 확인해 주세요.",
    rawText: raw,
    barcode,
  });
}

function mergeDrafts(barcodeDraft: InboundDraft | null, ocrDraft: InboundDraft): InboundDraft {
  if (!barcodeDraft) return ocrDraft;
  if (ocrDraft.status === "failed") return { ...barcodeDraft, rawText: ocrDraft.rawText };
  return {
    ...barcodeDraft,
    productName: ocrDraft.productName || barcodeDraft.productName,
    brand: ocrDraft.brand || barcodeDraft.brand,
    packQty: ocrDraft.produce ? barcodeDraft.packQty : ocrDraft.packQty || barcodeDraft.packQty,
    packUnit: ocrDraft.packUnit || barcodeDraft.packUnit,
    expiresAt: ocrDraft.expiresAt || barcodeDraft.expiresAt,
    ingredientId: ocrDraft.ingredientId || barcodeDraft.ingredientId,
    produce: ocrDraft.produce || barcodeDraft.produce,
    status: ocrDraft.produce ? "partial" : ocrDraft.status === "recognized" ? "recognized" : barcodeDraft.status,
    method: "바코드 · 포장지 OCR",
    message: ocrDraft.message,
    rawText: ocrDraft.rawText,
    barcode: barcodeDraft.barcode,
  };
}

async function blobToCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  const max = 1400;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

function contrastCanvas(source: HTMLCanvasElement) {
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return source;
  ctx.drawImage(source, 0, 0);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const gray = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
    const next = gray > 150 ? 255 : gray < 90 ? 0 : gray;
    data[i] = data[i + 1] = data[i + 2] = next;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

async function readBarcode(canvas: HTMLCanvasElement): Promise<string> {
  try {
    const detectorCtor = (
      window as Window & {
        BarcodeDetector?: new (opts?: { formats?: string[] }) => {
          detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]>;
        };
      }
    ).BarcodeDetector;
    if (detectorCtor) {
      const detector = new detectorCtor({
        formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "qr_code"],
      });
      const hits = await detector.detect(canvas);
      if (hits[0]?.rawValue) return hits[0].rawValue;
    }
  } catch {
    /* native detector is optional */
  }
  try {
    const reader = new BrowserMultiFormatReader();
    reader.possibleFormats = [
      BarcodeFormat.EAN_13,
      BarcodeFormat.EAN_8,
      BarcodeFormat.UPC_A,
      BarcodeFormat.UPC_E,
      BarcodeFormat.CODE_128,
      BarcodeFormat.QR_CODE,
    ];
    const result = reader.decodeFromCanvas(canvas);
    return result.getText();
  } catch {
    return "";
  }
}

async function getOcrWorker() {
  if (!ocrWorker) {
    ocrWorker = createWorker(["kor", "eng"], 1, {
      logger: () => undefined,
    });
  }
  return ocrWorker;
}

async function getEngWorker() {
  if (!engWorker) {
    engWorker = createWorker("eng", 1, {
      logger: () => undefined,
    });
  }
  return engWorker;
}

async function readOcr(canvas: HTMLCanvasElement): Promise<string> {
  const worker = await getOcrWorker();
  const first = await worker.recognize(canvas);
  let text = first.data.text ?? "";
  if (!matchIngredient(text) && !parsePack(text)) {
    const retry = await worker.recognize(contrastCanvas(canvas));
    text = `${text}\n${retry.data.text ?? ""}`;
  }
  if (!parsePack(text)) {
    try {
      const eng = await getEngWorker();
      const latin = await eng.recognize(canvas);
      text = `${text}\n${latin.data.text ?? ""}`;
    } catch {
      /* English pass is only for pack numbers OCR missed */
    }
  }
  return text;
}

export async function recognizePhoto(blob: Blob): Promise<InboundDraft> {
  try {
    const canvas = await blobToCanvas(blob);
    const barcode = await readBarcode(canvas);
    const barcodeDraft = barcode ? draftFromBarcode(barcode) : null;
    let ocrText = "";
    try {
      ocrText = await readOcr(canvas);
    } catch {
      ocrText = "";
    }
    const ocrDraft = draftFromOcrText(ocrText, barcode);
    const merged = mergeDrafts(barcodeDraft, ocrDraft);
    if (barcode && !barcodeDraft && merged.status === "failed") {
      return {
        ...merged,
        barcode,
        method: "바코드",
        message:
          "바코드는 읽었지만 등록된 상품이 아니에요. 상품을 직접 입력해 주세요.",
      };
    }
    return merged;
  } catch {
    return emptyDraft({
      message: "사진을 읽지 못했어요. 상품을 직접 입력해 주세요.",
    });
  }
}

export function applyProductName(draft: InboundDraft, productName: string): InboundDraft {
  const item = matchIngredient(productName);
  return {
    ...draft,
    productName,
    ingredientId: item?.id ?? "",
    produce: Boolean(item?.produce),
    packUnit: item?.unit ?? draft.packUnit ?? "g",
    storagePlace: item ? storageForIngredient(item.id) : draft.storagePlace,
  };
}

export function stockFromDraft(draft: InboundDraft): {
  qty: number;
  unit: string;
  ingredientId: string;
  name: string;
} | null {
  const packQty = Number(draft.packQty);
  const count = Number(draft.count);
  if (!draft.productName.trim() || !Number.isFinite(packQty) || packQty <= 0) return null;
  if (!Number.isFinite(count) || count <= 0) return null;
  const item = catalogById(draft.ingredientId) ?? matchIngredient(draft.productName);
  const name = item?.name ?? draft.productName.trim();
  const ingredientId = item?.id ?? `custom-${compact(draft.productName) || "item"}`;
  let qty = packQty * count;
  let unit = draft.packUnit || item?.unit || "g";
  if (item) {
    if (unit === "kg" && item.unit === "g") {
      qty *= 1000;
      unit = "g";
    } else if (unit === "L" && item.unit === "ml") {
      qty *= 1000;
      unit = "ml";
    } else if (unit === "개" && item.unit === "g" && item.gramsPerEach) {
      qty *= item.gramsPerEach;
      unit = "g";
    } else if (["병", "팩", "모", "단"].includes(unit) && item.unit !== unit) {
      const pack = PACK_TEMPLATES[item.id];
      qty *= pack?.qty ?? 1;
      unit = item.unit;
    } else if (unit !== item.unit) {
      unit = item.unit;
    }
  }
  return { qty: Math.round(qty * 10) / 10, unit, ingredientId, name };
}
