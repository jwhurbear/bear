import { jsPDF } from "jspdf";
import { recipeById, SCHOOL_LEVEL_LABEL, SLOT_LABEL } from "./data";
import { normalizePlannedMeals } from "./loop";
import { lunchIsSchoolMeal } from "./loop";
import type { AppData, ChildProfile, CoreMealSlot, PlanDay } from "./types";

const FONT_FILE = "NanumGothic-Regular.ttf";
const FONT_NAME = "NanumGothic";
const FONT_URL = `/fonts/${FONT_FILE}`;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN_X = 10;
const MARGIN_TOP = 12;
const MARGIN_BOTTOM = 12;

let fontBase64Cache: string | null = null;

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, Math.min(i + chunk, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function loadKoreanFontBase64(): Promise<string> {
  if (fontBase64Cache) return fontBase64Cache;
  const res = await fetch(FONT_URL);
  if (!res.ok) {
    throw new Error("한글 글꼴을 불러오지 못했어요");
  }
  fontBase64Cache = arrayBufferToBase64(await res.arrayBuffer());
  return fontBase64Cache;
}

function parseIso(date: string) {
  return new Date(`${date}T12:00:00`);
}

function isoFromParts(year: number, monthIndex: number, day: number) {
  const m = String(monthIndex + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

function mealLines(
  day: PlanDay | undefined,
  plannedMeals: CoreMealSlot[],
  child: ChildProfile,
) {
  if (!day) return [];
  return plannedMeals.map((slot) => {
    const label = SLOT_LABEL[slot];
    if (slot === "lunch" && lunchIsSchoolMeal(child, day.date)) {
      return `${label} 급식`;
    }
    const id = day.meals[slot];
    const name = id ? recipeById[id]?.name : "";
    return name ? `${label} ${name}` : `${label} 없음`;
  });
}

function monthsInPlan(planDays: PlanDay[]) {
  const seen = new Map<string, { year: number; monthIndex: number }>();
  for (const day of planDays) {
    const d = parseIso(day.date);
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    if (!seen.has(key)) {
      seen.set(key, { year: d.getFullYear(), monthIndex: d.getMonth() });
    }
  }
  return [...seen.values()];
}

export function familyPlanLabel(data: AppData) {
  return `우리 가족 식단표 · ${data.child.nickname}`;
}

export function planMonthLabel(planDays: PlanDay[]) {
  const months = monthsInPlan(planDays);
  if (months.length === 0) {
    const now = new Date();
    return `${now.getFullYear()}년 ${now.getMonth() + 1}월`;
  }
  return months
    .map((m) => `${m.year}년 ${m.monthIndex + 1}월`)
    .join(" · ");
}

function daysInMonth(year: number, monthIndex: number) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function drawWrapped(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number,
) {
  const lines = doc.splitTextToSize(text, maxWidth) as string[];
  const shown = lines.slice(0, maxLines);
  shown.forEach((line, i) => {
    doc.text(line, x, y + i * lineHeight);
  });
}

export async function buildMonthlyPlanPdf(data: AppData): Promise<Blob> {
  const font = await loadKoreanFontBase64();
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  doc.addFileToVFS(FONT_FILE, font);
  doc.addFont(FONT_FILE, FONT_NAME, "normal");
  doc.setFont(FONT_NAME, "normal");

  const plannedMeals = normalizePlannedMeals(data.plannedMeals);
  const mealLabel = plannedMeals.map((slot) => SLOT_LABEL[slot]).join("·");
  const planByDate = new Map(data.planDays.map((d) => [d.date, d]));
  const months = monthsInPlan(data.planDays);
  const family = familyPlanLabel(data);
  const monthLabel = planMonthLabel(data.planDays);
  const school = `${SCHOOL_LEVEL_LABEL[data.child.schoolLevel]} ${data.child.grade}`;
  const lunch = data.child.lunchAtSchool ? "평일 급식" : "도시락";
  const servings = data.child.servings ?? 3;

  const drawHeader = () => {
    doc.setTextColor(26, 23, 20);
    doc.setFontSize(16);
    doc.text(family, MARGIN_X, MARGIN_TOP + 6);
    doc.setFontSize(12);
    doc.text(monthLabel, MARGIN_X, MARGIN_TOP + 13);
    doc.setFontSize(9);
    doc.setTextColor(90, 82, 74);
    doc.text(
      `${school} · ${lunch} · ${servings}인 · ${mealLabel} 메뉴`,
      MARGIN_X,
      MARGIN_TOP + 19,
    );
    doc.setDrawColor(47, 107, 79);
    doc.setLineWidth(0.4);
    doc.line(MARGIN_X, MARGIN_TOP + 22, PAGE_W - MARGIN_X, MARGIN_TOP + 22);
  };

  drawHeader();
  let y = MARGIN_TOP + 28;
  const gridW = PAGE_W - MARGIN_X * 2;
  const colW = gridW / 7;
  const footerReserve = 10;

  type MonthBlock = {
    year: number;
    monthIndex: number;
    firstWeekday: number;
    dim: number;
    startWeek: number;
    endWeek: number;
  };

  const blocks: MonthBlock[] = months.map((month) => {
    const firstWeekday = new Date(month.year, month.monthIndex, 1).getDay();
    const dim = daysInMonth(month.year, month.monthIndex);
    const planDaysInMonth = data.planDays
      .map((d) => parseIso(d.date))
      .filter((d) => d.getFullYear() === month.year && d.getMonth() === month.monthIndex)
      .map((d) => d.getDate());
    const minDay = planDaysInMonth.length ? Math.min(...planDaysInMonth) : 1;
    const maxDay = planDaysInMonth.length ? Math.max(...planDaysInMonth) : dim;
    const startWeek = Math.floor((firstWeekday + minDay - 1) / 7);
    const endWeek = Math.floor((firstWeekday + maxDay - 1) / 7);
    return { ...month, firstWeekday, dim, startWeek, endWeek };
  });

  const titleH = 8;
  const weekH = 6;
  const gapH = 5;
  const weekCount = blocks.reduce((n, b) => n + (b.endWeek - b.startWeek + 1), 0);
  const chrome = blocks.length * (titleH + weekH + gapH);
  const available = PAGE_H - MARGIN_BOTTOM - footerReserve - y - chrome;
  const minCell = plannedMeals.length === 1 ? 14 : plannedMeals.length === 2 ? 18 : 22;
  const maxCell = plannedMeals.length === 1 ? 24 : plannedMeals.length === 2 ? 28 : 32;
  const cellH = Math.max(minCell, Math.min(maxCell, available / Math.max(weekCount, 1)));
  const lineH = plannedMeals.length === 1 ? 3.3 : 2.8;
  const menuSize = plannedMeals.length === 1 ? 7 : 5.6;

  for (const month of blocks) {
    if (y + titleH + weekH + cellH > PAGE_H - MARGIN_BOTTOM - footerReserve) {
      doc.addPage();
      drawHeader();
      y = MARGIN_TOP + 28;
    }

    doc.setTextColor(26, 23, 20);
    doc.setFontSize(11);
    doc.text(`${month.year}년 ${month.monthIndex + 1}월`, MARGIN_X, y + 5);
    y += titleH;

    WEEKDAYS.forEach((label, i) => {
      const x = MARGIN_X + i * colW;
      if (i === 0) doc.setTextColor(163, 59, 43);
      else if (i === 6) doc.setTextColor(47, 80, 140);
      else doc.setTextColor(90, 82, 74);
      doc.setFontSize(8);
      doc.text(label, x + colW / 2, y + 4, { align: "center" });
    });
    y += weekH;

    for (let week = month.startWeek; week <= month.endWeek; week++) {
      if (y + cellH > PAGE_H - MARGIN_BOTTOM - footerReserve) {
        doc.addPage();
        drawHeader();
        y = MARGIN_TOP + 28;
      }
      for (let col = 0; col < 7; col++) {
        const dayNum = week * 7 + col - month.firstWeekday + 1;
        const x = MARGIN_X + col * colW;
        doc.setDrawColor(210, 204, 194);
        doc.setLineWidth(0.2);
        doc.setFillColor(255, 253, 248);
        doc.rect(x, y, colW, cellH, "FD");
        if (dayNum < 1 || dayNum > month.dim) continue;

        const iso = isoFromParts(month.year, month.monthIndex, dayNum);
        const planDay = planByDate.get(iso);
        const inPlan = Boolean(planDay);
        if (!inPlan) {
          doc.setFillColor(246, 241, 232);
          doc.rect(x, y, colW, cellH, "FD");
        }

        doc.setFontSize(8);
        if (col === 0) doc.setTextColor(163, 59, 43);
        else if (col === 6) doc.setTextColor(47, 80, 140);
        else doc.setTextColor(26, 23, 20);
        doc.text(String(dayNum), x + 1.6, y + 4.4);

        const lines = mealLines(planDay, plannedMeals, data.child);
        if (lines.length > 0) {
          doc.setTextColor(26, 23, 20);
          doc.setFontSize(menuSize);
          lines.forEach((line, i) => {
            drawWrapped(
              doc,
              line,
              x + 1.4,
              y + 8.2 + i * (plannedMeals.length === 1 ? 6.6 : 4.4),
              colW - 2.8,
              lineH,
              plannedMeals.length === 1 ? 3 : 1,
            );
          });
        }
      }
      y += cellH;
    }
    y += gapH;
  }

  doc.setFontSize(8);
  doc.setTextColor(110, 101, 92);
  doc.text(
    `식단 화면과 같은 월간 계획의 ${mealLabel} 메뉴입니다.`,
    MARGIN_X,
    Math.min(PAGE_H - 8, y + 2),
  );

  return doc.output("blob");
}

export function monthlyPlanPdfFilename(data: AppData) {
  const first = data.planDays[0]?.date ?? new Date().toISOString().slice(0, 10);
  return `mamshik-plan-${first.slice(0, 7)}.pdf`;
}

export async function downloadMonthlyPlanPdf(data: AppData) {
  const blob = await buildMonthlyPlanPdf(data);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = monthlyPlanPdfFilename(data);
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return blob;
}
