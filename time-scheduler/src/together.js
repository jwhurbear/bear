import { WEEKDAYS, formatRangeKo, formatTimeKo, parseISODate } from "./dates.js";
import { button, el } from "./dom.js";
import { api } from "./store.js";

const POLL_MS = 4000;
const STATUS = { pending: "답을 기다리는 중", yes: "참석", maybe: "미정", no: "불참" };

export const loadOverview = () => api("GET", "/api/social");
const act = (action, data) => api("POST", "/api/social", { action, ...data });

export function describeTime(item) {
  const range = item.endUnknown ? `${formatTimeKo(item.start)} – ?` : formatRangeKo(item.start, item.end);
  if (item.kind === "block") return `매주 ${WEEKDAYS[item.weekday]} ${range}`;
  const date = parseISODate(item.date);
  return `${date.getMonth() + 1}월 ${date.getDate()}일 ${range}`;
}

function formatWhen(iso) {
  const date = new Date(iso);
  const today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString("ko-KR", {
    ...(today ? {} : { month: "long", day: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  });
}

/** A list of messages with a box to write one. Keeps itself up to date while it is on the page. */
export function createConversation(thread, { placeholder, empty, onRead }) {
  const list = el("ol", { className: "messages", "aria-live": "polite" });
  const input = el("textarea", { rows: 2, maxLength: 1000, placeholder, "aria-label": placeholder });
  const send = el("button", { type: "submit", className: "btn primary", textContent: "보내기" });
  const form = el("form", { className: "message-form" }, input, send);
  const error = el("p", { className: "error", role: "alert" });
  const root = el("div", { className: "conversation" }, list, form, error);
  let shown = "";

  const show = ({ messages }) => {
    const next = JSON.stringify(messages);
    if (next === shown) return;
    const atEnd = !shown || list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    shown = next;
    list.replaceChildren(
      ...(messages.length
        ? messages.map((message) =>
            el(
              "li",
              { className: message.mine ? "message mine" : "message" },
              el(
                "div",
                { className: "message-head" },
                el("strong", { textContent: message.mine ? "나" : message.author }),
                el("time", { dateTime: message.at, textContent: formatWhen(message.at) }),
                message.removable &&
                  el("button", {
                    type: "button",
                    className: "link",
                    textContent: "지우기",
                    onClick: () => run(async () => {
                      await api("DELETE", "/api/messages", { id: message.id });
                      await refresh();
                    }),
                  }),
              ),
              el("p", { textContent: message.body }),
            ),
          )
        : [el("li", { className: "empty", textContent: empty })]),
    );
    if (atEnd) list.scrollTop = list.scrollHeight;
    onRead?.();
  };
  const refresh = async () => show(await api("GET", `/api/messages?thread=${encodeURIComponent(thread)}`));
  const run = async (work) => {
    try {
      await work();
      error.textContent = "";
    } catch (failure) {
      error.textContent = failure.message;
    }
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!input.value.trim() || send.disabled) return;
    send.disabled = true;
    run(async () => {
      show(await api("POST", "/api/messages", { thread, body: input.value }));
      input.value = "";
      list.scrollTop = list.scrollHeight;
    }).finally(() => {
      send.disabled = false;
    });
  });
  input.addEventListener("keydown", (event) => {
    // isComposing: Enter also finishes a Korean syllable, which must not send.
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  run(refresh);
  const timer = setInterval(() => {
    if (!root.isConnected) clearInterval(timer);
    else if (!document.hidden) run(refresh);
  }, POLL_MS);
  return root;
}

function shareAppButton() {
  const label = "앱 주소 보내기";
  const share = button(label, "ghost", async () => {
    const text = "시간계획표에 초대했어요. 초대받은 구글 메일로 로그인하면 보입니다.";
    try {
      if (navigator.share) await navigator.share({ title: "시간계획표", text, url: location.origin });
      else {
        await navigator.clipboard.writeText(`${text} ${location.origin}`);
        share.textContent = "복사했습니다";
        setTimeout(() => (share.textContent = label), 2000);
      }
    } catch {
      // The person closed the share sheet.
    }
  });
  return share;
}

/** Invites by email and lists who was invited, for one item or the whole plan. */
function createInviter({ kind, itemId = "", getOverview, onOverview }) {
  const input = el("input", { type: "email", required: true, placeholder: "name@gmail.com", autocomplete: "off", "aria-label": "초대할 사람의 구글 메일" });
  const submit = el("button", { type: "submit", className: "btn primary", textContent: "초대" });
  const form = el("form", { className: "invite-form" }, input, submit);
  const error = el("p", { className: "error", role: "alert" });
  const people = el("ul", { className: "people" });
  const share = shareAppButton();

  const run = async (action, data) => {
    submit.disabled = true;
    try {
      onOverview(await act(action, data));
      error.textContent = "";
      if (action === "invite") input.value = "";
    } catch (failure) {
      error.textContent = failure.message;
    }
    submit.disabled = false;
    update();
  };
  const update = () => {
    const sent = getOverview().sent.filter((entry) => entry.kind === kind && entry.itemId === itemId);
    share.hidden = !sent.some((entry) => entry.status === "pending");
    people.replaceChildren(
      ...sent.map((entry) =>
        el(
          "li",
          {},
          el("span", { textContent: entry.name ? `${entry.name} (${entry.email})` : entry.email }),
          el("em", { className: `status ${entry.status}`, textContent: kind === "plan" && entry.status === "yes" ? "함께 보는 중" : STATUS[entry.status] }),
          button("초대 취소", "small ghost", () => run("remove", { id: entry.id })),
        ),
      ),
    );
  };
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    run("invite", { kind, itemId, email: input.value });
  });
  update();
  return { root: el("div", { className: "inviter" }, form, error, people, share), update, input };
}

/** Invitations and comments shown under an item. Pass share for an item someone else owns. */
export function createItemPanel({ ownerId, itemId, own, share, getOverview, onOverview }) {
  const root = el("section", { className: "item-panel", "aria-label": "초대와 댓글" });
  if (own) {
    const inviter = createInviter({ kind: "item", itemId, getOverview, onOverview });
    root.append(
      el("h3", { textContent: "이 일정에 초대" }),
      el("p", { className: "hint", textContent: "초대한 사람은 이 일정의 제목, 시간, 메모를 봅니다. 메일은 보내지 않으니 앱 주소를 알려 주세요." }),
      inviter.root,
    );
    root.focusInvite = () => inviter.input.focus();
  }
  if (share) root.append(createReply(share, { getOverview, onOverview }));
  root.append(
    el("h3", { textContent: "댓글" }),
    createConversation(`item:${ownerId}:${itemId}`, {
      placeholder: "댓글 쓰기",
      empty: "아직 댓글이 없습니다. 이 일정을 볼 수 있는 사람 모두에게 보입니다.",
    }),
  );
  return root;
}

/** The answer buttons of an invitation the signed-in person received. */
function createReply(share, { getOverview, onOverview }) {
  const root = el("div", { className: "reply" });
  const error = el("p", { className: "error", role: "alert" });
  const run = async (action, data) => {
    try {
      onOverview(await act(action, { id: share.id, ...data }));
    } catch (failure) {
      error.textContent = failure.message;
    }
    update();
  };
  const update = () => {
    const current = getOverview().invites.find((invite) => invite.id === share.id);
    if (!current) {
      root.replaceChildren(el("p", { className: "hint", textContent: "초대에서 나갔습니다." }));
      return;
    }
    const answers = current.kind === "plan" ? [["yes", "수락"]] : [["yes", "참석"], ["maybe", "미정"], ["no", "불참"]];
    const accepted = current.kind === "plan" && current.status === "yes";
    root.replaceChildren(
      ...(accepted
        ? []
        : answers.map(([status, label]) =>
            button(label, current.status === status ? "small primary" : "small ghost", () => run("respond", { status }), {
              "aria-pressed": String(current.status === status),
            }),
          )),
      ...(current.kind === "item" && current.status === "pending"
        ? []
        : [button(current.status === "pending" ? "거절" : "초대에서 나가기", "small ghost", () => run("remove", {}))]),
      error,
    );
  };
  update();
  return root;
}

/** The tab with received invitations, plan sharing, and chat rooms. */
export function createTogether({ getOverview, onOverview, openPlan }) {
  const inviter = createInviter({ kind: "plan", getOverview, onOverview });
  const invites = el("div", { className: "cards" });
  const rooms = el("ul", { className: "rooms" });
  const chat = el("div", { className: "chat" });
  let openThread = "";
  let shownInvites = "";

  const openRoom = (room) => {
    openThread = room.thread;
    const head = el("div", { className: "chat-head" }, el("h3", { textContent: room.title }));
    if (room.kind === "dm") {
      const leave = button("연결 끊기", "small ghost", async () => {
        if (!leave.dataset.sure) {
          leave.dataset.sure = "1";
          leave.textContent = "서로의 초대가 모두 취소됩니다. 한 번 더 누르세요";
          return;
        }
        try {
          onOverview(await act("disconnect", { personId: room.personId }));
        } catch (failure) {
          leave.textContent = failure.message;
        }
      });
      head.append(leave);
    }
    chat.replaceChildren(
      head,
      createConversation(room.thread, {
        placeholder: "메시지 쓰기",
        empty: "아직 메시지가 없습니다. 먼저 인사해 보세요.",
        onRead: () => {
          const count = getOverview().counts[room.thread];
          if (count?.unread) {
            count.unread = 0;
            onOverview(getOverview());
          }
        },
      }),
    );
    update();
  };

  const update = () => {
    const data = getOverview();
    inviter.update();
    const nextInvites = JSON.stringify(data.invites);
    if (nextInvites !== shownInvites) {
      shownInvites = nextInvites;
      const ordered = [...data.invites].sort((a, b) => (b.status === "pending") - (a.status === "pending"));
      invites.replaceChildren(
        ...(ordered.length
          ? ordered.map((share) =>
              el(
                "article",
                { className: share.status === "pending" ? "card new" : "card" },
                el("strong", { textContent: share.item ? share.item.title : `${share.owner.name}님의 계획표 전체` }),
                share.item && el("span", { textContent: describeTime(share.item) }),
                el("span", { className: "hint", textContent: `${share.owner.name} (${share.owner.email})님의 초대` }),
                share.kind === "plan" &&
                  share.status === "yes" &&
                  button("계획표 보기", "small primary", () => openPlan(share.owner.id)),
                createReply(share, { getOverview, onOverview }),
              ),
            )
          : [el("p", { className: "empty", textContent: "받은 초대가 없습니다." })]),
      );
    }
    rooms.replaceChildren(
      ...(data.rooms.length
        ? data.rooms.map((room) => {
            const unread = data.counts[room.thread]?.unread;
            return el(
              "li",
              {},
              el(
                "button",
                {
                  type: "button",
                  className: room.thread === openThread ? "room active" : "room",
                  "aria-pressed": String(room.thread === openThread),
                  onClick: () => openRoom(room),
                },
                el("span", { textContent: room.title }),
                unread ? el("b", { className: "badge", textContent: String(unread), "aria-label": `새 메시지 ${unread}개` }) : null,
              ),
            );
          })
        : [el("li", { className: "empty", textContent: "초대에 서로 답하면 여기에 채팅방이 생깁니다." })]),
    );
    if (openThread && !data.rooms.some((room) => room.thread === openThread)) {
      openThread = "";
      chat.replaceChildren();
    }
  };
  update();

  const root = el(
    "div",
    { className: "together" },
    el("section", {}, el("h2", { textContent: "받은 초대" }), invites),
    el(
      "section",
      {},
      el("h2", { textContent: "내 계획표 전체에 초대" }),
      el("p", { className: "hint", textContent: "초대한 사람은 매주 반복되는 시간과 일정을 모두 보고 댓글을 달 수 있습니다. 고칠 수는 없습니다." }),
      inviter.root,
    ),
    el("section", { className: "chat-section" }, el("h2", { textContent: "채팅방" }), el("div", { className: "chat-grid" }, rooms, chat)),
  );
  return { root, update };
}

/** What needs the person's attention: unanswered invitations and unread messages. */
export function attentionCount(data) {
  const unread = Object.values(data.counts).reduce((sum, count) => sum + count.unread, 0);
  return unread + data.invites.filter((share) => share.status === "pending").length;
}
