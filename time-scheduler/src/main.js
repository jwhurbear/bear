import "./styles.css";
import {
  WEEKDAYS,
  WEEKDAYS_SHORT,
  addDays,
  formatItemRange,
  minutesFromTime,
  monthGrid,
  monthLabel,
  pad,
  parseISODate,
  sameDay,
  startOfWeekMonday,
  timeFromMinutes,
  toISODate,
  weekLabel,
  weekdayIndex,
} from "./dates.js";
import { button, el } from "./dom.js";
import { drawSheet, openSheetDialog, sheetName } from "./sheet.js";
import { renderLink, renderLogin, signOut } from "./login.js";
import { api, loadPlan, readLegacyPlan, savePlan, sendLegacyPlan } from "./store.js";
import { attentionCount, createItemPanel, createTogether, describeTime, loadOverview } from "./together.js";
import { TYPES, uid } from "./types.js";

const HOUR_ROWS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0];
const DISPLAY_START = 60; // 01:00, the grid starts at 1

const state = {
  store: { blocks: [], events: [] },
  planTypes: [],
  viewer: null,
  view: "plan",
  cursor: new Date(),
  mobileDay: weekdayIndex(new Date()),
  editor: null,
  status: "loading",
  error: "",
  legacy: null,
  user: null,
  overview: null,
  sharedTypes: [],
  viewing: null,
  detail: null,
};

const app = document.querySelector("#app");

let saveQueue = Promise.resolve();

function allTypes() {
  return [...state.planTypes, ...TYPES];
}

function typeInfo(id) {
  return [...allTypes(), ...state.sharedTypes].find((t) => t.id === id) || TYPES[TYPES.length - 1];
}

function setPlan({ store, types }) {
  state.store = store;
  // Keep types already shown, so one stays selectable after its last block is deleted.
  const known = new Set(types.map((t) => t.id));
  state.planTypes = [...types, ...state.planTypes.filter((t) => !known.has(t.id))];
}

let together = null;

function setOverview(overview) {
  state.overview = overview;
  state.sharedTypes = [...overview.types, ...(state.viewing?.types ?? [])];
  if (state.viewing && !acceptedPlans().some((share) => share.owner.id === state.viewing.owner.id)) state.viewing = null;
  together?.update();
  // Panels keep themselves current. Drawing the page again would take the focus from what is being typed.
  if (state.view === "together") drawTogetherBadge();
  else if (!state.editor && !state.detail) render();
}

function acceptedPlans() {
  return (state.overview?.invites ?? []).filter((share) => share.kind === "plan" && share.status === "yes");
}

async function openPlan(ownerId) {
  try {
    state.viewing = ownerId ? await loadPlan(ownerId) : null;
    state.sharedTypes = [...state.overview.types, ...(state.viewing?.types ?? [])];
    state.error = "";
  } catch (error) {
    state.error = error.message;
  }
  if (state.view === "together") state.view = "plan";
  render();
}

/** An item someone else owns: read it, answer the invitation, and comment. */
function openDetail(item) {
  const panel = createItemPanel({
    ownerId: item.owner.id,
    itemId: item.id,
    own: false,
    share: item.share,
    getOverview: () => state.overview,
    onOverview: setOverview,
  });
  state.detail = { item, panel };
  render();
}

function closeDetail() {
  state.detail = null;
  refreshOverview();
  render();
}

async function refreshOverview() {
  if (!state.user) return;
  try {
    const next = await loadOverview();
    if (JSON.stringify(next) !== JSON.stringify(state.overview)) setOverview(next);
  } catch {
    // The next refresh tries again.
  }
}

function persist() {
  const snapshot = {
    seedRevision: state.store.seedRevision,
    blocks: state.store.blocks,
    events: state.store.events,
  };
  saveQueue = saveQueue
    .then(() => savePlan(snapshot))
    .then((payload) => {
      state.viewer = payload.viewer;
      state.error = "";
    })
    .catch((error) => {
      state.error = error.message || "일정을 저장하지 못했습니다.";
      render();
    });
  return saveQueue;
}

async function reviewLegacy() {
  const plan = readLegacyPlan();
  if (!plan) return;
  try {
    await saveQueue;
    const result = await sendLegacyPlan("review", plan);
    if (result.status === "imported") setPlan(result);
    state.legacy = result.status === "none" ? null : { ...result, plan };
  } catch {
    state.legacy = { status: "failed" };
  }
}

async function answerLegacy(action) {
  const { legacy } = state;
  legacy.busy = true;
  legacy.error = "";
  render();
  try {
    await saveQueue;
    // The merge starts from the server plan, so an edit that failed to save must get there first.
    if (state.error) await persist();
    if (state.error) throw new Error(state.error);
    const result = await sendLegacyPlan(action, legacy.plan);
    if (result.store) setPlan(result);
    state.legacy = result.status === "merged" ? { ...legacy, status: "merged" } : null;
  } catch (error) {
    legacy.error = error.message || "이전 일정을 처리하지 못했습니다.";
  }
  legacy.busy = false;
  render();
}

function viewerCaption(viewer) {
  if (!viewer) return "";
  if (viewer.preview) {
    return viewer.name ? `미리보기 사용자 · ${viewer.name}` : "미리보기 사용자";
  }
  if (viewer.kind === "key") {
    return viewer.name ? `호출 키 · ${viewer.name}` : "호출 키";
  }
  return state.user ? `${viewer.name} · ${state.user.email}` : viewer.name || "";
}

function planHint(viewer) {
  if (state.viewing) return `${state.viewing.owner.name}님의 계획표입니다. 일정을 눌러 댓글을 달 수 있고, 고칠 수는 없습니다.`;
  if (viewer?.preview) {
    return "로컬 미리보기의 가상 사용자입니다. 실제 로그인이 아닙니다. 블록과 일정은 이 미리보기 사용자 계획으로 저장됩니다.";
  }
  if (viewer?.kind === "key") {
    return "이 호출 키의 계획입니다. 블록과 일정은 눌러서 고칠 수 있습니다.";
  }
  return "로그인한 사용자의 계획입니다. 블록과 일정은 눌러서 고칠 수 있습니다.";
}

function mondayOfCursor() {
  return startOfWeekMonday(state.cursor);
}

function weekDates() {
  const monday = mondayOfCursor();
  return WEEKDAYS.map((_, i) => addDays(monday, i));
}

function displayOffset(hhmm) {
  let mins = minutesFromTime(hhmm === "24:00" ? "00:00" : hhmm);
  if (hhmm === "24:00") mins = 24 * 60;
  if (mins >= DISPLAY_START) return mins - DISPLAY_START;
  return 24 * 60 - DISPLAY_START + mins;
}

function hourLabel(hour) {
  if (hour === 0) return "12";
  if (hour <= 12) return String(hour);
  return String(hour - 12);
}

function itemsForDay(date) {
  const iso = toISODate(date);
  const weekday = weekdayIndex(date);
  const { store, owner } = state.viewing ?? state;
  const other = owner ? { owner } : {};
  const blocks = store.blocks
    .filter((b) => b.weekday === weekday)
    .map((b) => ({ ...b, ...other, kind: "block", date: iso }));
  const events = store.events
    .filter((e) => e.date === iso)
    .map((e) => ({ ...e, ...other, kind: "event", weekday }));
  const invited = (state.viewing ? [] : (state.overview?.invites ?? []))
    .filter((share) => share.item && (share.status === "yes" || share.status === "maybe"))
    .filter(({ item }) => (item.kind === "block" ? item.weekday === weekday : item.date === iso))
    .map((share) => ({ ...share.item, weekday, date: iso, owner: share.owner, share }));
  return [...blocks, ...events, ...invited].sort((a, b) => minutesFromTime(a.start) - minutesFromTime(b.start));
}

function openItem(item) {
  if (item.owner) openDetail(item);
  else openEditor(item);
}

/** A note on an item: whose it is, and new comments. */
function itemNote(item) {
  const count = state.overview?.counts[`item:${item.owner?.id ?? state.user?.id}:${item.id}`];
  return [
    item.owner && !state.viewing && `${item.owner.name}님`,
    count?.unread ? `새 댓글 ${count.unread}` : count?.total && `댓글 ${count.total}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function openEditor(partial) {
  if (state.viewing) return;
  state.editor = {
    mode: partial.id ? "edit" : "create",
    kind: partial.kind || "block",
    id: partial.id || null,
    title: partial.title || "",
    notes: partial.notes || "",
    type: partial.type || (partial.kind === "event" ? "event" : "other"),
    weekday: partial.weekday ?? weekdayIndex(state.cursor),
    date: partial.date || toISODate(state.cursor),
    start: partial.start || "09:00",
    end: partial.end || "10:00",
    endUnknown: Boolean(partial.endUnknown),
    error: "",
    confirmDelete: false,
  };
  render();
  const title = document.querySelector("#field-title");
  if (title) title.focus();
}

function closeEditor() {
  if (state.editor?.panel) refreshOverview();
  state.editor = null;
  render();
}

async function saveEditor(form, thenInvite) {
  const editor = state.editor;
  if (!editor) return;
  const title = form.title.value.trim();
  const notes = form.notes.value.trim();
  const type = form.type.value;
  const start = form.start.value;
  const end = form.end.value === "00:00" && start !== "00:00" ? "24:00" : form.end.value;
  const kind = form.kind.value;
  const weekday = Number(form.weekday.value);
  const date = form.date.value;

  if (!title) {
    editor.error = "제목을 입력해 주세요.";
    render();
    return;
  }
  if (!start || !end) {
    editor.error = "시작과 종료 시각을 입력해 주세요.";
    render();
    return;
  }
  const startMin = minutesFromTime(start);
  const endMin = end === "24:00" ? 24 * 60 : minutesFromTime(end);
  if (endMin <= startMin) {
    editor.error = "종료 시각은 시작 시각보다 뒤여야 합니다.";
    render();
    return;
  }

  if (kind === "block") {
    const endUnknown = Boolean(editor.endUnknown) && start === editor.start && end === editor.end;
    const payload = { weekday, start, end: end === "24:00" ? "24:00" : end, title, notes, type, endUnknown };
    if (editor.id && editor.kind === "block") {
      state.store.blocks = state.store.blocks.map((b) => (b.id === editor.id ? { ...b, ...payload } : b));
    } else {
      if (editor.id && editor.kind === "event") {
        state.store.events = state.store.events.filter((e) => e.id !== editor.id);
      }
      // The id stays when an event becomes a weekly block, so its invitations and comments stay too.
      editor.id ||= uid("blk");
      state.store.blocks.push({ id: editor.id, ...payload });
    }
  } else {
    if (!date) {
      editor.error = "날짜를 선택해 주세요.";
      render();
      return;
    }
    const payload = { date, start, end: end === "24:00" ? "24:00" : end, title, notes, type };
    if (editor.id && editor.kind === "event") {
      state.store.events = state.store.events.map((e) => (e.id === editor.id ? { ...e, ...payload } : e));
    } else {
      if (editor.id && editor.kind === "block") {
        state.store.blocks = state.store.blocks.filter((b) => b.id !== editor.id);
      }
      editor.id ||= uid("evt");
      state.store.events.push({ id: editor.id, ...payload });
    }
  }

  const { id } = editor;
  await persist();
  state.editor = null;
  if (kind === "event") state.cursor = parseISODate(date);
  if (thenInvite && !state.error) {
    const saved = [...state.store.blocks, ...state.store.events].find((item) => item.id === id);
    openEditor({ ...saved, kind });
    state.editor.panel.focusInvite();
    return;
  }
  render();
}

async function deleteCurrent() {
  const editor = state.editor;
  if (!editor?.id) return;
  if (!editor.confirmDelete) {
    editor.confirmDelete = true;
    render();
    return;
  }
  if (editor.kind === "block") {
    state.store.blocks = state.store.blocks.filter((b) => b.id !== editor.id);
  } else {
    state.store.events = state.store.events.filter((e) => e.id !== editor.id);
  }
  await persist();
  state.editor = null;
  render();
}

async function openSheet() {
  await document.fonts.ready;
  const monday = mondayOfCursor();
  const who = state.viewing ? state.viewing.owner.name : state.user?.name;
  const sheet = drawSheet({
    title: who ? `${who}님의 주간계획표` : "주간계획표",
    subtitle: weekLabel(monday),
    monday,
    addDays,
    days: itemsForDay,
    typeInfo,
  });
  state.sheet = { sheet, name: sheetName(monday, addDays, who) };
  render();
}

function closeSheet() {
  state.sheet = null;
  render();
}

function shiftCursor(dir) {
  if (state.view === "month") {
    state.cursor = new Date(state.cursor.getFullYear(), state.cursor.getMonth() + dir, 1);
  } else {
    state.cursor = addDays(mondayOfCursor(), dir * 7);
  }
  render();
}

function goToday() {
  state.cursor = new Date();
  state.mobileDay = weekdayIndex(state.cursor);
  render();
}

function renderHourGutter() {
  const gutter = document.createElement("div");
  gutter.className = "gutter";
  HOUR_ROWS.forEach((hour, index) => {
    if (hour === 13) {
      const divider = document.createElement("div");
      divider.className = "noon-gap";
      divider.textContent = "오후";
      gutter.append(divider);
    }
    const cell = document.createElement("div");
    cell.className = "hour-label";
    cell.textContent = hourLabel(hour);
    if (hour === 12 && index === 11) cell.classList.add("noon-hour");
    gutter.append(cell);
  });
  return gutter;
}

function placeItem(item, hourPx) {
  const startOff = displayOffset(item.start);
  let endOff = displayOffset(item.end === "24:00" ? "24:00" : item.end);
  if (endOff <= startOff) endOff = 24 * 60;
  const top = (startOff / 60) * hourPx;
  const height = Math.max(((endOff - startOff) / 60) * hourPx - 2, 18);
  return { top, height };
}

function renderDayColumn(date, hourPx, compact) {
  const col = document.createElement("div");
  col.className = "day-col";
  col.dataset.date = toISODate(date);
  col.dataset.weekday = String(weekdayIndex(date));

  HOUR_ROWS.forEach((hour) => {
    if (hour === 13) {
      const gap = document.createElement("div");
      gap.className = "noon-gap in-col";
      col.append(gap);
    }
    const slot = document.createElement("button");
    slot.type = "button";
    slot.className = "hour-slot";
    slot.dataset.hour = String(hour);
    const start = hour === 0 ? "00:00" : `${pad(hour)}:00`;
    slot.setAttribute("aria-label", `${WEEKDAYS[weekdayIndex(date)]} ${start}에 추가`);
    slot.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const endHour = hour === 23 ? "24:00" : hour === 0 ? "01:00" : `${pad(hour + 1)}:00`;
      openEditor({
        kind: state.view === "plan" ? "block" : "event",
        weekday: weekdayIndex(date),
        date: toISODate(date),
        start: start === "24:00" ? "00:00" : start,
        end: endHour === "24:00" ? "00:00" : endHour,
        type: state.view === "plan" ? "other" : "event",
      });
    });
    col.append(slot);
  });

  const layer = document.createElement("div");
  layer.className = "item-layer";
  itemsForDay(date).forEach((item) => {
    const info = typeInfo(item.type);
    const { top, height } = placeItem(item, hourPx);
    const noonShift = displayOffset(item.start) >= 12 * 60 ? 22 : 0;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `time-item ${item.kind}${item.share ? " shared" : ""}`;
    btn.dataset.id = item.id;
    btn.dataset.kind = item.kind;
    btn.style.top = `${top + noonShift}px`;
    btn.style.height = `${height}px`;
    btn.style.background = info.bg;
    btn.style.borderColor = info.color;
    btn.style.color = info.color;
    const title = document.createElement("strong");
    title.textContent = item.title;
    const meta = document.createElement("span");
    meta.textContent = formatItemRange(item);
    btn.append(title, meta);
    const note = [item.kind === "event" && "일정", itemNote(item)].filter(Boolean).join(" · ");
    if (note) {
      const tag = document.createElement("em");
      tag.textContent = note;
      btn.append(tag);
    }
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openItem(item);
    });
    layer.append(btn);
  });
  col.append(layer);
  return col;
}

function renderWeekBoard(kind) {
  const hourPx = window.matchMedia("(max-width: 800px)").matches ? 36 : 44;
  const board = document.createElement("div");
  board.className = `week-board ${kind}`;
  board.style.setProperty("--hour", `${hourPx}px`);

  const head = document.createElement("div");
  head.className = "week-head";
  const corner = document.createElement("div");
  corner.className = "corner";
  head.append(corner);
  weekDates().forEach((date, i) => {
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "day-head";
    if (sameDay(date, new Date())) cell.classList.add("today");
    if (i >= 5) cell.classList.add("weekend");
    cell.innerHTML = "";
    const name = document.createElement("span");
    name.textContent = WEEKDAYS[i];
    const num = document.createElement("strong");
    num.textContent = `${date.getMonth() + 1}/${date.getDate()}`;
    cell.append(name, num);
    cell.addEventListener("click", () => {
      state.mobileDay = i;
      state.cursor = date;
      render();
    });
    head.append(cell);
  });
  board.append(head);

  const body = document.createElement("div");
  body.className = "week-body";
  body.append(renderHourGutter());
  weekDates().forEach((date) => body.append(renderDayColumn(date, hourPx, window.innerWidth < 800)));
  board.append(body);
  return board;
}

function renderMobileDay() {
  const hourPx = 42;
  const date = weekDates()[state.mobileDay];
  const wrap = document.createElement("div");
  wrap.className = "mobile-day";

  const chips = document.createElement("div");
  chips.className = "day-chips";
  weekDates().forEach((d, i) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    if (i === state.mobileDay) chip.classList.add("active");
    if (sameDay(d, new Date())) chip.classList.add("today");
    chip.textContent = `${WEEKDAYS_SHORT[i]} ${d.getDate()}`;
    chip.addEventListener("click", () => {
      state.mobileDay = i;
      state.cursor = d;
      render();
    });
    chips.append(chip);
  });
  wrap.append(chips);

  const board = document.createElement("div");
  board.className = "week-board mobile";
  board.style.setProperty("--hour", `${hourPx}px`);
  const body = document.createElement("div");
  body.className = "week-body single";
  body.append(renderHourGutter());
  body.append(renderDayColumn(date, hourPx, false));
  board.append(body);
  wrap.append(board);

  const list = document.createElement("div");
  list.className = "day-list";
  const items = itemsForDay(date);
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = state.viewing ? "이 날은 비어 있습니다." : "이 날은 비어 있습니다. 빈 칸을 눌러 추가하세요.";
    list.append(empty);
  } else {
    items.forEach((item) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "list-row";
      const info = typeInfo(item.type);
      row.style.borderColor = info.color;
      const t = document.createElement("strong");
      t.textContent = item.title;
      const m = document.createElement("span");
      m.textContent = `${[item.kind === "block" ? "매주" : "일정", formatItemRange(item), itemNote(item)].filter(Boolean).join(" · ")}`;
      row.append(t, m);
      row.addEventListener("click", () => openItem(item));
      list.append(row);
    });
  }
  wrap.append(list);
  return wrap;
}

function renderMonth() {
  const wrap = document.createElement("div");
  wrap.className = "month";
  const grid = document.createElement("div");
  grid.className = "month-grid";
  WEEKDAYS_SHORT.forEach((d, i) => {
    const h = document.createElement("div");
    h.className = "month-dow";
    if (i >= 5) h.classList.add("weekend");
    h.textContent = d;
    grid.append(h);
  });
  const year = state.cursor.getFullYear();
  const month = state.cursor.getMonth();
  monthGrid(year, month).forEach((date) => {
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "month-cell";
    if (date.getMonth() !== month) cell.classList.add("muted");
    if (sameDay(date, new Date())) cell.classList.add("today");
    const num = document.createElement("strong");
    num.textContent = String(date.getDate());
    cell.append(num);
    const items = itemsForDay(date).slice(0, 3);
    items.forEach((item) => {
      const pill = document.createElement("span");
      pill.className = "month-pill";
      const info = typeInfo(item.type);
      pill.style.background = info.bg;
      pill.style.color = info.color;
      pill.textContent = item.title;
      cell.append(pill);
    });
    const extra = itemsForDay(date).length - items.length;
    if (extra > 0) {
      const more = document.createElement("span");
      more.className = "more";
      more.textContent = `+${extra}`;
      cell.append(more);
    }
    cell.addEventListener("click", () => {
      state.cursor = date;
      state.mobileDay = weekdayIndex(date);
      state.view = "week";
      render();
    });
    grid.append(cell);
  });
  wrap.append(grid);
  return wrap;
}

function renderWeekAgenda() {
  const wrap = document.createElement("div");
  wrap.className = "agenda";
  weekDates().forEach((date, i) => {
    const section = document.createElement("section");
    section.className = "agenda-day";
    const h = document.createElement("h3");
    h.textContent = `${WEEKDAYS[i]} ${date.getMonth() + 1}/${date.getDate()}`;
    section.append(h);
    const items = itemsForDay(date);
    if (!items.length) {
      const p = document.createElement("p");
      p.className = "empty";
      p.textContent = "일정 없음";
      section.append(p);
    } else {
      items.forEach((item) => {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "list-row";
        row.style.borderColor = typeInfo(item.type).color;
        const t = document.createElement("strong");
        t.textContent = item.title;
        const m = document.createElement("span");
        m.textContent = `${[item.kind === "block" ? "매주 반복" : "이번만", formatItemRange(item), item.notes, itemNote(item)].filter(Boolean).join(" · ")}`;
        row.append(t, m);
        row.addEventListener("click", () => openItem(item));
        section.append(row);
      });
    }
    wrap.append(section);
  });
  return wrap;
}

function renderLegend() {
  const legend = document.createElement("div");
  legend.className = "legend";
  allTypes().forEach((t) => {
    const item = document.createElement("span");
    item.className = "legend-item";
    const swatch = document.createElement("i");
    swatch.style.background = t.bg;
    swatch.style.borderColor = t.color;
    item.append(swatch, document.createTextNode(t.label));
    legend.append(item);
  });
  return legend;
}

function renderEditor() {
  const editor = state.editor;
  if (!editor) return null;
  const overlay = document.createElement("div");
  overlay.className = "overlay";
  overlay.addEventListener("click", (ev) => {
    if (ev.target === overlay) closeEditor();
  });

  const box = el("div", { className: "dialog", role: "dialog", "aria-modal": "true" });
  const dialog = document.createElement("form");
  dialog.className = "dialog-form";

  const h = document.createElement("h2");
  h.textContent = editor.mode === "edit" ? "수정하기" : "추가하기";
  dialog.append(h);

  const kindField = fieldSelect("반복", "kind", [
    ["block", "매주 반복 (시간계획)"],
    ["event", "이 날짜만 (캘린더 일정)"],
  ], editor.kind);
  dialog.append(kindField);

  dialog.append(fieldText("제목", "title", editor.title, "예: 운동"));
  dialog.append(fieldSelect("종류", "type", allTypes().map((t) => [t.id, t.label]), editor.type));

  const weekdayField = fieldSelect(
    "요일",
    "weekday",
    WEEKDAYS.map((d, i) => [String(i), d]),
    String(editor.weekday),
  );
  weekdayField.dataset.forKind = "block";
  dialog.append(weekdayField);

  const dateField = fieldInput("날짜", "date", "date", editor.date);
  dateField.dataset.forKind = "event";
  dialog.append(dateField);

  const times = document.createElement("div");
  times.className = "time-row";
  times.append(fieldInput("시작", "start", "time", editor.start === "24:00" ? "00:00" : editor.start));
  times.append(fieldInput("종료", "end", "time", editor.end === "24:00" ? "00:00" : editor.end));
  dialog.append(times);

  if (editor.endUnknown) {
    const unknown = document.createElement("p");
    unknown.className = "hint";
    unknown.textContent = "끝나는 시각이 정해지지 않은 블록입니다. 아래 종료 시각은 표에 그리는 위치입니다.";
    dialog.append(unknown);
  }

  dialog.append(fieldArea("메모", "notes", editor.notes));

  if (editor.error) {
    const err = document.createElement("p");
    err.className = "error";
    err.textContent = editor.error;
    dialog.append(err);
  }

  if (editor.confirmDelete) {
    const warn = document.createElement("p");
    warn.className = "error";
    warn.id = "delete-confirm";
    warn.textContent = editor.kind === "block" ? "이 시간 블록을 삭제할까요? 한 번 더 누르면 삭제됩니다." : "이 일정을 삭제할까요? 한 번 더 누르면 삭제됩니다.";
    dialog.append(warn);
  }

  const actions = document.createElement("div");
  actions.className = "dialog-actions";
  if (editor.mode === "edit") {
    const del = document.createElement("button");
    del.type = "button";
    del.className = "btn danger";
    del.id = "btn-delete";
    del.textContent = editor.confirmDelete ? "삭제 확인" : "삭제";
    del.addEventListener("click", deleteCurrent);
    actions.append(del);
  }
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "btn ghost";
  cancel.textContent = "취소";
  cancel.addEventListener("click", closeEditor);
  const save = document.createElement("button");
  save.type = "submit";
  save.className = "btn primary";
  save.id = "btn-save";
  save.textContent = "저장";
  actions.append(cancel);
  if (state.user && editor.mode === "create") {
    actions.append(
      button("저장하고 초대", "ghost", () => {
        if (dialog.reportValidity()) saveEditor(dialog, true);
      }, { id: "btn-save-invite" }),
    );
  }
  actions.append(save);
  dialog.append(actions);

  const syncKind = () => {
    const kind = dialog.kind.value;
    weekdayField.hidden = kind !== "block";
    dateField.hidden = kind !== "event";
  };
  dialog.kind.addEventListener("change", syncKind);
  syncKind();

  dialog.addEventListener("submit", (ev) => {
    ev.preventDefault();
    saveEditor(dialog);
  });

  box.append(dialog);
  if (state.user && editor.mode === "edit") {
    editor.panel ??= createItemPanel({
      ownerId: state.user.id,
      itemId: editor.id,
      own: true,
      getOverview: () => state.overview,
      onOverview: setOverview,
    });
    box.append(editor.panel);
  }
  overlay.append(box);
  return overlay;
}

function renderDetail() {
  if (!state.detail) return null;
  const { item, panel } = state.detail;
  const overlay = el("div", { className: "overlay" });
  overlay.addEventListener("click", (ev) => {
    if (ev.target === overlay) closeDetail();
  });
  overlay.append(
    el(
      "div",
      { className: "dialog", role: "dialog", "aria-modal": "true", id: "item-detail" },
      el("h2", { textContent: item.title }),
      el("p", { textContent: describeTime(item) }),
      el("p", { className: "hint", textContent: `${item.owner.name}님의 일정` }),
      item.notes && el("p", { className: "notes", textContent: item.notes }),
      panel,
      el("div", { className: "dialog-actions" }, button("닫기", "ghost", closeDetail)),
    ),
  );
  return overlay;
}

function drawTogetherBadge() {
  const tab = document.querySelector('.tab[data-view="together"]');
  if (!tab) return;
  const count = attentionCount(state.overview);
  tab.replaceChildren("함께", ...(count ? [el("b", { className: "badge", textContent: String(count), "aria-label": `새 소식 ${count}개` })] : []));
}

function fieldText(label, name, value, placeholder) {
  const wrap = document.createElement("label");
  wrap.className = "field";
  wrap.append(document.createTextNode(label));
  const input = document.createElement("input");
  input.id = `field-${name}`;
  input.name = name;
  input.value = value;
  input.placeholder = placeholder || "";
  input.required = name === "title";
  wrap.append(input);
  return wrap;
}

function fieldInput(label, name, type, value) {
  const wrap = document.createElement("label");
  wrap.className = "field";
  wrap.append(document.createTextNode(label));
  const input = document.createElement("input");
  input.id = `field-${name}`;
  input.name = name;
  input.type = type;
  input.value = value;
  wrap.append(input);
  return wrap;
}

function fieldArea(label, name, value) {
  const wrap = document.createElement("label");
  wrap.className = "field";
  wrap.append(document.createTextNode(label));
  const input = document.createElement("textarea");
  input.id = `field-${name}`;
  input.name = name;
  input.rows = 3;
  input.value = value;
  wrap.append(input);
  return wrap;
}

function fieldSelect(label, name, options, value) {
  const wrap = document.createElement("label");
  wrap.className = "field";
  wrap.append(document.createTextNode(label));
  const select = document.createElement("select");
  select.id = `field-${name}`;
  select.name = name;
  options.forEach(([v, t]) => {
    const opt = document.createElement("option");
    opt.value = v;
    opt.textContent = t;
    if (v === value) opt.selected = true;
    select.append(opt);
  });
  wrap.append(select);
  return wrap;
}

function countLabel({ blocks, events }) {
  return [blocks && `시간 블록 ${blocks}개`, events && `일정 ${events}개`].filter(Boolean).join(", ");
}

function renderLegacyNotice() {
  const { legacy } = state;
  if (!legacy) return null;
  const box = document.createElement("section");
  box.className = "legacy-notice";
  box.id = "legacy-notice";
  box.setAttribute("aria-label", "이전 브라우저 일정");
  const text = document.createElement("p");
  const actions = document.createElement("div");
  actions.className = "legacy-actions";
  const addButton = (id, label, className, onClick) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = id;
    btn.className = `btn ${className}`;
    btn.textContent = label;
    btn.disabled = Boolean(legacy.busy);
    btn.addEventListener("click", onClick);
    actions.append(btn);
  };
  const close = () => {
    state.legacy = null;
    render();
  };

  if (legacy.status === "offer") {
    const owner = legacy.seenByOthers ? " 이 브라우저를 쓴 다른 사람의 일정일 수 있으니, 내 일정일 때만 가져오세요." : "";
    text.textContent = `이 브라우저에 지금 계획에 없는 이전 일정이 있습니다 (${countLabel(legacy)}). 지금 계획은 그대로 두고 없는 것만 더할까요?${owner}`;
    addButton("legacy-decline", "가져오지 않기", "ghost", () => answerLegacy("decline"));
    addButton("legacy-merge", "가져오기", "primary", () => answerLegacy("merge"));
  } else if (legacy.status === "failed") {
    text.textContent = "이 브라우저의 이전 일정을 확인하지 못했습니다. 원본은 이 브라우저에 그대로 있습니다.";
    addButton("legacy-retry", "다시 시도", "ghost", async () => {
      legacy.busy = true;
      render();
      await reviewLegacy();
      render();
    });
  } else {
    text.textContent =
      legacy.status === "merged"
        ? `이전 일정을 더했습니다 (${countLabel(legacy)}).`
        : "이 브라우저에 있던 이전 일정을 내 계획으로 가져왔습니다.";
    addButton("legacy-close", "닫기", "ghost", close);
  }
  box.append(text, actions);
  if (legacy.error) {
    const err = document.createElement("p");
    err.className = "error";
    err.textContent = legacy.error;
    box.append(err);
  }
  return box;
}

function renderEmptyStart() {
  if (state.viewing || state.view === "together") return null;
  if (state.store.blocks.length + state.store.events.length > 0) return null;
  const box = document.createElement("section");
  box.className = "empty-start";
  box.id = "empty-start";
  const title = document.createElement("h2");
  title.textContent = "아직 비어 있는 계획입니다";
  const text = document.createElement("p");
  text.textContent = "매주 반복되는 시간을 하나 추가해 보세요. 아래 표에서 빈 칸을 눌러도 됩니다.";
  const add = document.createElement("button");
  add.type = "button";
  add.className = "btn primary";
  add.id = "btn-first-block";
  add.textContent = "첫 블록 추가";
  add.addEventListener("click", () => openEditor({ kind: "block" }));
  box.append(title, text, add);
  return box;
}

function renderStatus(message) {
  app.replaceChildren();
  const shell = document.createElement("div");
  shell.className = "shell";
  const title = document.createElement("h1");
  title.textContent = "시간계획표";
  const note = document.createElement("p");
  note.className = "hint";
  note.textContent = message;
  shell.append(title, note);
  app.append(shell);
}

function render() {
  if (state.status === "loading") {
    renderStatus("계획을 불러오는 중입니다.");
    return;
  }
  if (state.status === "error") {
    renderStatus(state.error || "계획을 불러오지 못했습니다.");
    return;
  }

  app.replaceChildren();
  const shell = document.createElement("div");
  shell.className = "shell";

  const header = document.createElement("header");
  header.className = "top";
  const brand = document.createElement("div");
  brand.className = "brand";
  const kicker = document.createElement("p");
  kicker.textContent = "주간 계획과 캘린더";
  const title = document.createElement("h1");
  title.textContent = "시간계획표";
  brand.append(kicker, title);
  const caption = viewerCaption(state.viewer);
  if (caption) {
    const who = document.createElement("p");
    who.className = "viewer";
    who.id = "viewer-name";
    who.textContent = caption;
    if (state.user) {
      who.append(
        " ",
        el("button", {
          type: "button",
          className: "link",
          id: "btn-sign-out",
          textContent: "로그아웃",
          onClick: async () => {
            await saveQueue;
            signOut().catch((error) => {
              state.error = error.message;
              render();
            });
          },
        }),
      );
    }
    brand.append(who);
  }

  const tabs = document.createElement("nav");
  tabs.className = "tabs";
  [
    ["plan", "주간 계획"],
    ["week", "주간 캘린더"],
    ["month", "월간 캘린더"],
    ...(state.user ? [["together", "함께"]] : []),
  ].forEach(([id, label]) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tab";
    btn.dataset.view = id;
    if (state.view === id) btn.classList.add("active");
    btn.textContent = label;
    btn.addEventListener("click", () => {
      state.view = id;
      render();
      if (id === "together") refreshOverview();
    });
    tabs.append(btn);
  });
  header.append(brand, tabs);
  shell.append(header);

  if (state.view === "together") {
    together ??= createTogether({ getOverview: () => state.overview, onOverview: setOverview, openPlan });
    shell.append(together.root);
    app.append(shell);
    drawTogetherBadge();
    return;
  }

  const toolbar = document.createElement("div");
  toolbar.className = "toolbar";
  const prev = document.createElement("button");
  prev.type = "button";
  prev.className = "btn ghost";
  prev.id = "btn-prev";
  prev.textContent = "이전";
  prev.addEventListener("click", () => shiftCursor(-1));
  const next = document.createElement("button");
  next.type = "button";
  next.className = "btn ghost";
  next.id = "btn-next";
  next.textContent = "다음";
  next.addEventListener("click", () => shiftCursor(1));
  const today = document.createElement("button");
  today.type = "button";
  today.className = "btn ghost";
  today.id = "btn-today";
  today.textContent = "오늘";
  today.addEventListener("click", goToday);
  const range = document.createElement("h2");
  range.id = "range-label";
  range.textContent = state.view === "month" ? monthLabel(state.cursor) : weekLabel(mondayOfCursor());
  const sheet = state.view !== "together" && button("인쇄·다운로드", "ghost", openSheet, { id: "btn-sheet" });
  const add = document.createElement("button");
  add.type = "button";
  add.className = "btn primary";
  add.id = "btn-add";
  add.textContent = state.view === "plan" ? "시간 블록 추가" : "일정 추가";
  add.addEventListener("click", () => {
    const date = state.view === "month" ? state.cursor : weekDates()[state.mobileDay] || state.cursor;
    openEditor({
      kind: state.view === "plan" ? "block" : "event",
      weekday: weekdayIndex(date),
      date: toISODate(date),
      start: "09:00",
      end: "10:00",
      type: state.view === "plan" ? "other" : "event",
    });
  });
  add.hidden = Boolean(state.viewing);
  toolbar.append(prev, today, next, range);
  if (sheet) toolbar.append(sheet);
  if (acceptedPlans().length) {
    const choose = el("select", { id: "plan-owner", className: "plan-owner", "aria-label": "볼 계획표" });
    choose.append(
      new Option("내 계획표", ""),
      ...acceptedPlans().map(({ owner }) => new Option(`${owner.name}님의 계획표`, owner.id)),
    );
    choose.value = state.viewing?.owner.id ?? "";
    choose.addEventListener("change", () => openPlan(choose.value));
    toolbar.append(choose);
  }
  toolbar.append(add);
  shell.append(toolbar);

  const hint = document.createElement("p");
  hint.className = "hint";
  hint.textContent = planHint(state.viewer);
  shell.append(hint);
  if (state.error) {
    const err = document.createElement("p");
    err.className = "error";
    err.id = "save-error";
    err.textContent = state.error;
    shell.append(err);
  }
  const notice = renderLegacyNotice();
  if (notice) shell.append(notice);
  const emptyStart = renderEmptyStart();
  if (emptyStart) shell.append(emptyStart);
  shell.append(renderLegend());

  const main = document.createElement("main");
  const mobile = window.matchMedia("(max-width: 800px)").matches;
  if (state.view === "month") {
    main.append(renderMonth());
  } else if (mobile) {
    main.append(renderMobileDay());
    if (state.view === "week") main.append(renderWeekAgenda());
  } else if (state.view === "week") {
    main.append(renderWeekBoard("calendar"));
    main.append(renderWeekAgenda());
  } else {
    main.append(renderWeekBoard("plan"));
  }
  shell.append(main);
  app.append(shell);

  if (state.user) drawTogetherBadge();

  const dialog = renderEditor() ?? renderDetail() ?? (state.sheet && openSheetDialog({ ...state.sheet, onClose: closeSheet }));
  if (dialog) app.append(dialog);
}

window.addEventListener("resize", () => {
  if (!state.editor && !state.detail && state.view !== "together") render();
});

document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape") return;
  if (state.editor) closeEditor();
  else if (state.detail) closeDetail();
  else if (state.sheet) closeSheet();
});

async function openPlanner(user) {
  state.user = user;
  try {
    const [payload, overview] = await Promise.all([loadPlan(), user && loadOverview()]);
    setPlan(payload);
    state.viewer = payload.viewer;
    if (overview) {
      state.overview = overview;
      state.sharedTypes = overview.types;
      setInterval(() => {
        if (!document.hidden) refreshOverview();
      }, 30_000);
    }
    await reviewLegacy();
    state.status = "ready";
    state.error = "";
  } catch (error) {
    state.status = "error";
    state.error = error.message || "계획을 불러오지 못했습니다.";
  }
  render();
}

async function boot() {
  render();
  let session;
  try {
    session = await api("GET", "/api/session");
  } catch (error) {
    renderStatus(error.message);
    return;
  }
  if (session.mode === "unavailable") renderStatus("구글 로그인이 아직 설정되지 않았습니다. 앱 주인에게 알려 주세요.");
  else if (session.mode === "google" && !session.user) renderLogin(app, session);
  else if (session.link) renderLink(app, session, () => openPlanner(session.user));
  else openPlanner(session.user);
}

boot();
