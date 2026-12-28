import { WEEKDAYS, WEEKDAYS_SHORT, formatItemRange, formatTimeKo, minutesFromTime, sameDay, toISODate, weekdayIndex } from "./dates.js";
import { button, el } from "./dom.js";

const PAPER = { width: 1754, height: 1240, margin: 56 }; // A4 landscape at 150 dpi
const HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0];
const NOON_GAP = 12; // minutes of extra space for the 오후 divider
const FONT = '"IBM Plex Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const INK = "#2c261f", MUTED = "#6d645a", LINE = "#b9ad9b", PAPER_BG = "#fffdf8", TODAY = "#efe2c8";
const HEAD_H = 44, DAY_H = 34;

/** Minutes past 1:00, so a sheet runs from the morning to midnight the way the planner does. */
function offset(hhmm, end) {
  const mins = minutesFromTime(hhmm === "24:00" ? "00:00" : hhmm);
  const shifted = mins >= 60 ? mins - 60 : mins + 1380;
  return end && shifted === 0 ? 1440 : shifted;
}

const hourText = (hour) => (hour === 0 ? "12" : String(hour <= 12 ? hour : hour - 12));

/** Each item's place in its day, side by side where items overlap. */
function placeDay(items) {
  const sorted = [...items].sort((a, b) => offset(a.start) - offset(b.start));
  const placed = [];
  let group = [], groupEnd = -1;
  const settle = () => {
    const ends = [];
    for (const item of group) {
      let lane = ends.findIndex((end) => end <= item.top);
      if (lane === -1) ends.push(0), (lane = ends.length - 1);
      ends[lane] = item.bottom;
      placed.push({ ...item, lane });
    }
    for (const item of placed.slice(-group.length)) item.lanes = ends.length;
    group = [];
  };
  for (const source of sorted) {
    const top = offset(source.start);
    const bottom = Math.max(offset(source.end, true), top + 15);
    if (group.length && top >= groupEnd) settle(), (groupEnd = -1);
    group.push({ item: source, top, bottom });
    groupEnd = Math.max(groupEnd, bottom);
  }
  if (group.length) settle();
  return placed;
}

/** Draws the week on a sheet and returns it. `days` gives each day's items; `typeInfo` gives colors. */
export function drawSheet({ title, subtitle, monday, addDays, days, typeInfo }) {
  const sheet = document.createElement("canvas");
  sheet.width = PAPER.width;
  sheet.height = PAPER.height;
  const ctx = sheet.getContext("2d");
  ctx.fillStyle = PAPER_BG;
  ctx.fillRect(0, 0, sheet.width, sheet.height);

  const top = PAPER.margin;
  ctx.fillStyle = INK;
  ctx.font = `600 36px ${FONT}`;
  ctx.fillText(title, PAPER.margin, top + 34);
  ctx.font = `400 22px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.textAlign = "right";
  ctx.fillText(subtitle, sheet.width - PAPER.margin, top + 32);
  ctx.textAlign = "left";

  const gridTop = top + HEAD_H + 16;
  const bottom = sheet.height - PAPER.margin;
  const perMinute = (bottom - gridTop - DAY_H - NOON_GAP * 2) / 1440;
  const y = (minutes) => gridTop + DAY_H + (minutes + (minutes >= 720 ? NOON_GAP * 2 : 0)) * perMinute;
  const gutter = 52;
  const colW = (sheet.width - PAPER.margin * 2 - gutter) / 7;

  for (let i = 0; i < 7; i += 1) {
    const date = addDays(monday, i);
    const x = PAPER.margin + gutter + i * colW;
    if (sameDay(date, new Date())) {
      ctx.fillStyle = TODAY;
      ctx.fillRect(x, gridTop, colW, DAY_H);
    }
    ctx.fillStyle = i >= 5 ? "#b5523f" : INK;
    ctx.font = `600 18px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillText(`${WEEKDAYS_SHORT[i]} ${date.getMonth() + 1}/${date.getDate()}`, x + colW / 2, gridTop + 23);
  }
  ctx.textAlign = "left";

  // Hour rows, the noon divider and the column lines.
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAPER.margin, gridTop);
  ctx.lineTo(sheet.width - PAPER.margin, gridTop);
  ctx.moveTo(PAPER.margin, gridTop + DAY_H);
  ctx.lineTo(sheet.width - PAPER.margin, gridTop + DAY_H);
  ctx.stroke();
  HOURS.forEach((hour) => {
    const rowTop = y((hour === 0 ? 1440 : hour * 60) - 60);
    ctx.strokeStyle = "#e3d9c9";
    ctx.beginPath();
    ctx.moveTo(PAPER.margin, rowTop);
    ctx.lineTo(sheet.width - PAPER.margin, rowTop);
    ctx.stroke();
    ctx.fillStyle = MUTED;
    ctx.font = `400 15px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillText(hourText(hour), PAPER.margin + gutter / 2, rowTop + 17);
  });
  const noonTop = y(720);
  ctx.fillStyle = "#f3d2cb";
  ctx.fillRect(PAPER.margin, noonTop, sheet.width - PAPER.margin * 2, NOON_GAP * 2);
  ctx.fillStyle = "#8f3d30";
  ctx.font = `600 14px ${FONT}`;
  ctx.textAlign = "center";
  ctx.fillText("오후", PAPER.margin + gutter / 2, noonTop + 17);
  ctx.textAlign = "left";
  ctx.strokeStyle = LINE;
  for (let i = 0; i <= 7; i += 1) {
    const x = PAPER.margin + gutter + i * colW;
    ctx.beginPath();
    ctx.moveTo(x, gridTop);
    ctx.lineTo(x, bottom);
    ctx.stroke();
  }
  ctx.strokeRect(PAPER.margin, gridTop, sheet.width - PAPER.margin * 2, bottom - gridTop);

  for (let i = 0; i < 7; i += 1) {
    const x = PAPER.margin + gutter + i * colW;
    for (const { item, top: start, bottom: end, lane, lanes } of placeDay(days(addDays(monday, i)))) {
      const info = typeInfo(item.type);
      const w = (colW - 8) / lanes;
      const box = { x: x + 4 + lane * w, y: y(start) + 1, w: w - 2, h: (end - start) * perMinute - 2 };
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(box.x, box.y, box.w, box.h, 6);
      ctx.clip();
      ctx.fillStyle = info.bg;
      ctx.fill();
      if (item.owner || item.kind === "event") {
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 2;
      }
      ctx.strokeStyle = info.color;
      ctx.stroke();
      ctx.setLineDash([]);
      const titleSize = box.h < 16 ? 10 : lanes > 1 || box.h < 28 ? 12 : 16;
      const timeSize = lanes > 1 || box.h < 40 ? 11 : 13;
      const showTime = box.h >= titleSize + timeSize + 8;
      const title = fit(ctx, item.owner ? `${item.owner.name} · ${item.title}` : item.title, box.w - 10);
      ctx.fillStyle = info.color;
      ctx.font = `600 ${titleSize}px ${FONT}`;
      const titleY = showTime ? box.y + titleSize + 3 : box.y + Math.min(box.h - 3, (box.h + titleSize) / 2 - 1);
      ctx.fillText(title, box.x + 5, titleY);
      if (showTime) {
        ctx.font = `400 ${timeSize}px ${FONT}`;
        const range = item.endUnknown ? `${formatTimeKo(item.start).replace(/^오[전후] /, "")} – ?` : formatItemRange(item);
        ctx.fillText(fit(ctx, item.kind === "event" ? `${range} · 일정` : range, box.w - 10), box.x + 5, titleY + timeSize + 3);
      }
      ctx.restore();
    }
  }
  return sheet;
}

function fit(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  let cut = text;
  while (cut && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
  return `${cut}…`;
}

/** Downloads the sheet as a PNG, or opens it in a new tab if the browser blocks the download. */
export async function saveSheet(sheet, name) {
  const blob = await new Promise((resolve) => sheet.toBlob(resolve, "image/png"));
  const url = URL.createObjectURL(blob);
  if (/iPad|iPhone|iPod/.test(navigator.userAgent)) {
    window.open(url, "_blank", "noopener");
    return;
  }
  const link = el("a", { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Puts the sheet on the page for printing, sized to one A4 landscape page, then prints. */
export async function printSheet(sheet, name) {
  await document.fonts.ready;
  document.getElementById("print-area")?.remove();
  const image = el("img", { id: "print-sheet", src: sheet.toDataURL("image/png"), alt: name });
  const style = document.getElementById("print-page") ?? el("style", { id: "print-page" });
  style.textContent = "@page { size: A4 landscape; margin: 8mm; }";
  document.head.append(style);
  document.body.append(el("div", { id: "print-area" }, image));
  await image.decode();
  const cleanup = () => document.getElementById("print-area")?.remove();
  window.addEventListener("afterprint", cleanup, { once: true });
  window.print();
}

/** Preview of the sheet, with print and download. */
export function openSheetDialog({ sheet, name, onClose }) {
  const overlay = el("div", { className: "overlay" });
  overlay.addEventListener("click", (ev) => {
    if (ev.target === overlay) onClose();
  });
  const box = el(
    "div",
    { className: "dialog sheet-dialog", role: "dialog", "aria-modal": "true", "aria-label": name },
    el("h2", { textContent: "주간계획표" }),
    el("img", { className: "sheet-preview", src: sheet.toDataURL("image/png"), alt: name }),
    el("p", { className: "hint", textContent: "A4 가로 한 장에 맞춰 인쇄됩니다. 아이폰에서는 다운로드 대신 새 창에서 열리는 그림을 길게 눌러 저장하세요." }),
    el(
      "div",
      { className: "dialog-actions" },
      button("닫기", "ghost", onClose),
      button("다운로드", "ghost", () => saveSheet(sheet, `${name}.png`), { id: "btn-download" }),
      button("인쇄", "primary", () => printSheet(sheet, name), { id: "btn-print" }),
    ),
  );
  overlay.append(box);
  return overlay;
}

/** The label drawn beside a week: the date range and whose plan it is. */
export function sheetName(monday, addDays, who) {
  const sunday = addDays(monday, 6);
  const range = `${toISODate(monday)}~${toISODate(sunday).slice(5)}`;
  return `주간계획표_${range}${who ? `_${who}` : ""}`.replace(/[\\/:*?"<>|]/g, "");
}

