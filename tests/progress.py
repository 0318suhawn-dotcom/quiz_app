"""Run with python tests/progress.py using Playwright and Chromium."""
import json
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
questions = json.loads((root / "questions.json").read_text())
bank = questions[:2]
first, second = bank
url = "https://quiz.test/"


def serve(route):
    path = route.request.url.removeprefix(url)
    if path == "questions.json":
        route.fulfill(json=bank)
    elif path in ("", "app.js", "account.js", "history.js", "style.css"):
        route.fulfill(path=root / (path or "index.html"))
    else:
        route.abort()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    context = browser.new_context(viewport={"width": 375, "height": 812}, is_mobile=True)
    context.set_default_timeout(4000)
    context.route(url + "**", serve)
    errors = []

    def open_tab():
        tab = context.new_page()
        tab.on("pageerror", lambda error: errors.append(error))
        tab.goto(url, wait_until="networkidle")
        return tab

    def click(text):
        page.get_by_text(text, exact=True).first.click()

    def expect(text):
        page.get_by_text(text, exact=True).first.wait_for()

    def stored(key):
        return page.evaluate("key => JSON.parse(localStorage.getItem(key))", key)

    def answer(q, correct):
        expect(q["q"])
        choice = q["c"] if correct else (q["c"] + 1) % len(q["a"])
        page.locator(".choice").nth(choice).click()
        click("정답 확인")
        expect("정답이에요!" if correct else "오답이에요")
        expect(q["e"])
        expect(q["k"])

    page = open_tab()
    click("이 기기에서만 학습")
    click("문제 풀기")
    expect("2문제")
    answer(first, True)
    expect("1문제")
    page.reload(wait_until="networkidle")
    expect(first["e"])
    click("다음 문제")
    answer(second, False)
    expect("0문제")
    click("학습 완료")
    expect("학습 완료")
    click("홈")
    expect("2 / 2문제")
    click("문제 풀기")
    expect("학습 완료")
    assert not page.locator(".choice").count()
    assert stored("wrongIds") == [second["id"]]

    for correct in (False, True):
        page.locator("nav").get_by_text("오답노트").click()
        click("오답 1문제 다시 풀기")
        answer(second, correct)
        page.close()
        page = open_tab()
        expect(second["e"])
        click("오답노트로 돌아가기")
        assert stored("wrongIds") == ([] if correct else [second["id"]])
        assert stored("completedIds") == [first["id"], second["id"]]
    expect("복습할 오답이 없어요.")
    click("학습 통계")
    expect("2 / 2문제")
    expect("정답률 50%")
    history = stored("hist")
    assert [item["ok"] for item in history] == [True, False, False, True]
    click("문제 풀기")
    bank.insert(0, questions[2])
    page.reload(wait_until="networkidle")
    expect("1문제")
    expect(questions[2]["q"])
    assert stored("hist") == history

    # Simulate legacy history without derived ID lists.
    page.evaluate("""items => {
        localStorage.removeItem('completedIds')
        localStorage.removeItem('wrongIds')
        localStorage.hist = JSON.stringify(items.slice(0, 3))
    }""", history)
    page.reload(wait_until="networkidle")
    assert stored("wrongIds") == [second["id"]]
    assert len(stored("completedIds")) == 2
    answer(questions[2], True)
    click("학습 완료")
    expect("학습 완료")
    assert not errors, errors
    browser.close()
    print("Progress checks passed")
