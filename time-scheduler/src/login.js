import { button, el } from "./dom.js";
import { api } from "./store.js";

const GOOGLE_SCRIPT = "https://accounts.google.com/gsi/client";

function loadGoogle() {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve(window.google.accounts.id);
    const script = el("script", { src: GOOGLE_SCRIPT, async: true });
    script.addEventListener("load", () => resolve(window.google.accounts.id));
    script.addEventListener("error", () => {
      script.remove();
      reject(new Error("구글 로그인을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요."));
    });
    document.head.append(script);
  });
}

/** Google refuses to sign people in inside the browsers built into chat apps. */
function inAppBrowserNotice() {
  const agent = navigator.userAgent;
  if (!/KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|\bLine\//i.test(agent)) return null;
  const isKakao = /KAKAOTALK/i.test(agent);
  return el(
    "div",
    { className: "login-notice" },
    el("p", { textContent: "앱 안의 브라우저에서는 구글 로그인이 막힐 수 있습니다. 크롬이나 사파리에서 열어 주세요." }),
    isKakao &&
      button("다른 브라우저로 열기", "ghost", () => {
        location.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(location.href)}`;
      }),
  );
}

export function renderLogin(root, session) {
  const error = el("p", { className: "error", id: "login-error", role: "alert" });
  const slot = el("div", { className: "google-button", id: "google-button" });
  root.replaceChildren(
    el(
      "main",
      { className: "login" },
      el("h1", { textContent: "시간계획표" }),
      el("p", { textContent: "내 주간 계획을 만들고, 일정에 초대한 사람과 이야기하세요." }),
      inAppBrowserNotice(),
      slot,
      error,
      el("p", {
        className: "hint",
        textContent: "처음 로그인하면 계정이 만들어집니다. 이름과 메일 주소만 받으며, 초대를 주고받은 사람에게 보입니다.",
      }),
    ),
  );

  const start = async () => {
    error.textContent = "";
    try {
      const google = await loadGoogle();
      google.initialize({
        client_id: session.clientId,
        nonce: session.nonce,
        callback: async ({ credential }) => {
          try {
            await api("POST", "/api/session", { credential });
            location.reload();
          } catch (failure) {
            error.textContent = failure.message;
          }
        },
      });
      google.renderButton(slot, { type: "standard", theme: "outline", size: "large", text: "continue_with", locale: "ko", width: 280 });
    } catch (failure) {
      error.textContent = failure.message;
      slot.replaceChildren(button("다시 시도", "ghost", start));
    }
  };
  start();
}

/** Asks whether the plan saved before Google sign-in belongs to this account. */
export function renderLink(root, session, onDone) {
  const { blocks, events } = session.link;
  const count = [blocks && `시간 블록 ${blocks}개`, events && `일정 ${events}개`].filter(Boolean).join(", ");
  const error = el("p", { className: "error", role: "alert" });
  const run = (work) => async (event) => {
    event.currentTarget.disabled = true;
    try {
      await work();
    } catch (failure) {
      error.textContent = failure.message;
      event.target.disabled = false;
    }
  };
  root.replaceChildren(
    el(
      "main",
      { className: "login" },
      el("h1", { textContent: "기존 계획 옮기기" }),
      el("p", { textContent: `구글 로그인 전에 쓰던 계획이 있습니다 (${count}). 이 계정으로 옮길까요?` }),
      el("p", { className: "account", textContent: session.user.email }),
      button("이 계정으로 옮기기", "primary", run(async () => {
        await api("POST", "/api/session", { action: "link" });
        onDone();
      }), { id: "link-plan" }),
      button("다른 구글 계정으로 로그인", "ghost", run(signOut)),
      button("나중에", "ghost", onDone, { id: "link-later" }),
      error,
    ),
  );
}

export async function signOut() {
  await api("DELETE", "/api/session");
  location.reload();
}
