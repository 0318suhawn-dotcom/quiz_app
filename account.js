import { mount } from "./app.js";

const $ = (s) => document.querySelector(s);
let backend,
  dispose,
  stopAuth,
  user,
  generation = 0;
function preference(key, value) {
  try {
    if (value !== undefined) localStorage.setItem(key, JSON.stringify(value));
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}
function theme(dark) {
  document.documentElement.classList.toggle("dark", dark);
  $("#theme").textContent = dark ? "☀ 라이트 모드" : "☾ 다크 모드";
  $("#theme").onclick = () => {
    preference("dark", !dark);
    theme(!dark);
  };
}
theme(preference("dark") ?? matchMedia("(prefers-color-scheme: dark)").matches);

function clear() {
  dispose?.();
  dispose = null;
  user = null;
  $("#workspace").hidden = $("nav").hidden = true;
  $("#account").open = false;
  $("#migration").hidden = $("#retry").hidden = true;
  for (const id of [
    "identity",
    "storageError",
    "cloudStatus",
    "authStatus",
    "consent",
    "pageTitle",
  ])
    $("#" + id).textContent = "";
}
function show(next) {
  clear();
  user = next;
  $("#welcome").hidden = true;
  $("#workspace").hidden = $("nav").hidden = false;
  $("#identity").textContent = next
    ? next.email || next.displayName || "Google 계정"
    : "이 기기에만 저장 중";
  $("#change").textContent = next ? "계정 전환" : "Google 로그인 화면";
  $("#logout").hidden = !next;
  dispose = mount(next, backend);
}
function guest() {
  generation++;
  stopAuth?.();
  preference("guestMode", true);
  show(null);
}
$("#guest").onclick = guest;

function message(error) {
  const messages = {
    "auth/popup-blocked":
      "Safari에서 이 사이트의 팝업을 허용하고 다시 시도하세요.",
    "auth/popup-closed-by-user":
      "로그인 창이 닫혔어요. 홈 화면 앱에서 열리지 않으면 Safari에서 접속하세요.",
    "auth/unauthorized-domain":
      "Firebase 인증 설정에 이 사이트의 도메인을 추가하세요.",
    "auth/operation-not-allowed": "Firebase에서 Google 로그인을 활성화하세요.",
    "auth/network-request-failed": "네트워크 연결을 확인하고 다시 시도하세요.",
  };
  $("#authStatus").textContent =
    messages[error.code] ||
    "계정에 연결하지 못했어요. 연결과 브라우저 저장 설정을 확인하세요.";
}
async function welcome() {
  const ticket = ++generation;
  clear();
  $("#welcome").hidden = false;
  $("#google").disabled = true;
  $("#authStatus").textContent = "로그인 상태 확인 중…";
  try {
    backend = await import("./firebase.js");
    if (ticket !== generation) return;
    stopAuth = backend.observe((next) => {
      if (ticket !== generation) return;
      if (next) {
        preference("guestMode", false);
        show(next);
      } else {
        clear();
        $("#welcome").hidden = false;
        $("#google").disabled = false;
      }
    });
  } catch (error) {
    if (ticket !== generation) return;
    message(error);
    $("#google").disabled = false;
    $("#google").textContent = "다시 연결";
    $("#google").onclick = () => location.reload();
  }
}
// Keep the popup directly inside the tap handler for Safari.
$("#google").onclick = () => {
  $("#google").disabled = true;
  backend
    .login()
    .catch(message)
    .finally(() => ($("#google").disabled = false));
};
$("#logout").onclick = $("#change").onclick = async () => {
  if (!user) {
    preference("guestMode", false);
    return welcome();
  }
  try {
    await backend.logout();
  } catch (error) {
    message(error);
  }
};
if (preference("guestMode")) guest();
else welcome();
