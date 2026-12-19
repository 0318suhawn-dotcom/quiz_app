"""Browser integration tests with an in-memory substitute for firebase.js only."""
import json
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
url = "https://quiz.test/"
bank = json.loads((root / "questions.json").read_text())[:3]
mock = """
let observer;
export function observe(cb) {
  observer=cb;
  if(localStorage.mockUid) login(); else cb(null);
  return ()=>observer=null;
}
export async function login() {
  const uid=window.nextUid || localStorage.mockUid || "a";
  localStorage.mockUid=uid;
  observer({uid,email:uid+"@example.org"});
}
export async function logout() {
  localStorage.removeItem("mockUid");
  observer(null);
}
export function attempts(uid) {
  return {
    watch(cb) {
      window.deliver=items=>cb(items,true);
      window.deliver([]);
      return ()=>window.deliver=null;
    },
    async put(e) {
      if(window.deny)throw Error("permission-denied");
      await window.writeAttempt(uid,e);
    }
  };
}
"""
records = {"a": {}, "b": {}}


def write(uid, event):
    previous = records[uid].setdefault(event["key"], event)
    assert previous == event


def serve(route):
    path = route.request.url.removeprefix(url)
    if path == "firebase.js":
        route.fulfill(body=mock, content_type="text/javascript")
    elif path == "questions.json":
        route.fulfill(json=bank)
    elif path in ("", "account.js", "app.js", "history.js", "style.css"):
        route.fulfill(path=root / (path or "index.html"))
    else:
        route.abort()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    errors = []

    def device():
        page = browser.new_page(viewport={"width": 375, "height": 812}, is_mobile=True)
        page.set_default_timeout(4000)
        page.on("pageerror", lambda error: errors.append(error))
        page.expose_function("writeAttempt", write)
        page.route("**/*", serve)
        page.goto(url)
        return page

    def click(page, label):
        page.get_by_text(label, exact=True).first.click()

    def deliver(page, uid="a"):
        page.evaluate("items=>window.deliver(items)", list(records[uid].values()))

    def answer(page, question, ok):
        page.get_by_text(question["q"], exact=True).wait_for()
        choice = question["c"] if ok else (question["c"] + 1) % len(question["a"])
        page.locator(".choice").nth(choice).click()
        click(page, "정답 확인")
        page.locator("#feedback").wait_for()

    def login(page):
        click(page, "Google 계정으로 로그인")
        page.locator("#identity").wait_for()

    def synced(page):
        page.get_by_text("클라우드와 동기화됨", exact=True).wait_for()

    a = device()
    previous = [{"id": bank[0]["id"], "ok": False}]
    a.evaluate("h=>localStorage.hist=JSON.stringify(h)", previous)
    login(a)
    a.locator("#migration").wait_for()
    assert not records["a"]
    existing = dict(id=bank[0]["id"], key="older-cloud", ok=True, at=100, subject="화학")
    write("a", existing)
    deliver(a)
    click(a, "기록 합치기")
    synced(a)
    assert len(records["a"]) == 2 and records["a"]["older-cloud"] == existing
    assert a.evaluate("JSON.parse(localStorage.hist)") == previous
    a.reload(wait_until="networkidle")
    assert a.inner_text("#identity") == "a@example.org" and a.is_hidden("#migration")
    assert a.evaluate("JSON.parse(localStorage['quiz:a:wrongIds'])") == []

    # Both devices answer before either receives the other device's event.
    other = device()
    login(other)
    deliver(other)
    for page in (a, other):
        click(page, "문제 풀기")
        answer(page, bank[1], True)
        synced(page)
    assert len(records["a"]) == 4
    for page in (a, other):
        deliver(page)
        deliver(page)
        click(page, "학습 통계")
        page.get_by_text("4회 풀이 · 3회 정답").wait_for()
        page.get_by_text("2 / 3문제").wait_for()

    a.context.set_offline(True)
    click(a, "문제 풀기")
    answer(a, bank[2], False)
    assert len(records["a"]) == 4 and "오프라인" in a.inner_text("#cloudStatus")
    a.add_init_script("window.deny=true")
    a.reload(wait_until="networkidle")
    assert "오프라인" in a.inner_text("#cloudStatus")
    a.context.set_offline(False)
    a.locator("#retry").wait_for()
    assert "실패" in a.inner_text("#cloudStatus")
    click(a, "a@example.org")
    click(a, "계정 전환")
    a.evaluate("window.nextUid='b'")
    login(a)
    click(a, "홈")
    a.get_by_text("0 / 3문제").wait_for()
    assert a.is_hidden("#migration") and not records["b"]
    click(a, "b@example.org")
    click(a, "로그아웃")
    a.evaluate("window.nextUid='a'")
    login(a)
    a.locator("#retry").wait_for()
    a.evaluate("window.deny=false")
    click(a, "동기화 다시 시도")
    synced(a)
    assert len(records["a"]) == 5 and not records["b"]
    deliver(other)
    click(other, "오답노트")
    click(other, "오답 1문제 다시 풀기")
    answer(other, bank[2], True)
    synced(other)
    deliver(a)
    click(a, "홈")
    a.get_by_text("3 / 3문제").wait_for()
    assert a.evaluate("JSON.parse(localStorage['quiz:a:wrongIds'])") == []
    assert len(records["a"]) == 6
    refused = device()
    refused.evaluate("h=>localStorage.hist=JSON.stringify(h)", previous)
    login(refused)
    click(refused, "가져오지 않기")
    refused.reload(wait_until="networkidle")
    assert refused.is_hidden("#migration") and len(records["a"]) == 6
    assert not errors, errors
    browser.close()
    print("Cloud workflow checks passed (mock Firebase transport)")
