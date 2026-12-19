import { connectHistory } from "./history.js";
export function mount(user, backend) {
  const prefix = user ? "quiz:" + user.uid + ":" : "";
  let active = true;
  const $ = (s) => document.querySelector(s);
  const panel = $("#panel"),
    subject = $("#subject"),
    nav = $("nav");
  function el(tag, text = "", cls = "") {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = cls;
    return node;
  }
  function button(text, action, cls = "") {
    const b = el("button", text, cls);
    b.onclick = action;
    return b;
  }
  function read(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(prefix + key)) ?? fallback;
    } catch {
      return fallback;
    }
  }
  function save(key, value) {
    try {
      localStorage.setItem(prefix + key, JSON.stringify(value));
    } catch {
      $("#storageError").textContent =
        "기기에 저장할 수 없어요. 저장 공간을 확인하세요.";
    }
  }
  function normalize(q) {
    return {
      ...q,
      subject:
        /^(?:[1-4]|chem02-0(?:0[1-9]|1[0-9]|20))$/.test(q.id) &&
        (!q.subject || q.subject === "통합과학")
          ? "화학"
          : q.subject?.trim() || "통합과학",
      unit: q.unit?.trim() || "기타",
    };
  }
  let bank = read("bank", []).map(normalize);
  let hist = read("hist", []);
  // Replay existing attempts so older installations and interrupted writes recover.
  const completedIds = new Set();
  const wrongIds = new Set();
  function applyAttempt({ id, ok }) {
    completedIds.add(id);
    if (ok) wrongIds.delete(id);
    else wrongIds.add(id);
  }
  function saveProgress() {
    save("completedIds", [...completedIds]);
    save("wrongIds", [...wrongIds]);
  }
  hist.forEach(applyAttempt);
  saveProgress();
  const pages = ["홈", "문제 풀기", "오답노트", "학습 통계"];
  const paths = [
    "M3 10L12 3L21 10V21H15V14H9V21H3Z",
    "M4 5H12V21H4ZM12 5H20V21H12Z",
    "M6 3H20V21H6ZM3 8H8M3 16H8M11 9H16M11 13H15",
    "M5 20V12M12 20V4M19 20V8",
  ];
  let page = 0,
    queue = [],
    index = 0,
    selected = -1,
    graded = false,
    review = false;
  pages.forEach((name, i) => {
    const b = button(name, () => (i === 1 ? start() : go(i)));
    b.insertAdjacentHTML(
      "afterbegin",
      `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[i]}"/></svg>`,
    );
    nav.append(b);
  });
  const sciences = ["물리학", "화학", "지구과학", "생명과학"];
  const unit = $("#unit");
  const session = read("studySession", {});
  const positions = session.positions || {};
  const inSubject = (q) => !subject.value || subject.value === q.subject;
  const filtered = () =>
    bank.filter((q) => inSubject(q) && (!unit.value || q.unit === unit.value));
  const wrong = (q) => wrongIds.has(q.id);
  const completed = (list) => list.filter((q) => completedIds.has(q.id)).length;

  function options(select, label, values, current) {
    select.replaceChildren(new Option(label, ""));
    for (const name of new Set(values)) select.add(new Option(name, name));
    select.value = current;
    if (select.selectedIndex < 0) select.value = "";
  }
  function filters(current = subject.value, chapter = unit.value) {
    options(
      subject,
      "전체 과목",
      [...sciences, ...bank.map((q) => q.subject)],
      current,
    );
    options(
      unit,
      "전체 단원",
      bank.filter(inSubject).map((q) => q.unit),
      chapter,
    );
  }
  subject.onchange = () => {
    filters(subject.value, "");
    unit.onchange();
  };
  unit.onchange = () => (page === 1 ? start(review) : render());

  function positionKey() {
    return JSON.stringify([subject.value, unit.value, review]);
  }
  function remember() {
    if (page === 1) {
      const key = positionKey();
      if (queue[index]) {
        positions[key] = {
          id: queue[index].id,
          order: queue.slice(index).map((q) => q.id),
          selected,
          graded,
        };
      } else delete positions[key];
    }
    save("studySession", {
      subject: subject.value,
      unit: unit.value,
      page,
      review,
      positions,
    });
  }
  function go(i) {
    page = i;
    render();
    window.scrollTo(0, 0);
  }
  function start(retry = false, restoreScreen = false) {
    review = retry;
    const list = filtered();
    const saved = positions[positionKey()];
    const current = list.find((q) => q.id === saved?.id);
    const pending = list.filter(retry ? wrong : (q) => !completedIds.has(q.id));
    // Only a reload or background sync may restore an already graded explanation.
    const feedback = restoreScreen && current && saved.graded;
    const resume =
      current &&
      (feedback ||
        (!saved.graded &&
          pending.includes(current) &&
          (!retry || restoreScreen)));
    queue = pending;
    if (resume) {
      if (retry) {
        // A missed retry stays in the notebook, but only appears once per round.
        const remaining = saved.order.slice(
          saved.order.indexOf(current.id) + 1,
        );
        const byId = new Map(pending.map((q) => [q.id, q]));
        queue = remaining.map((id) => byId.get(id)).filter(Boolean);
      } else queue = pending.filter((q) => q.id !== current.id);
      queue.unshift(current);
      index = 0;
      selected = saved.selected;
      graded = saved.graded;
      go(1);
      return;
    }
    show(0);
  }
  function show(i) {
    index = i;
    selected = -1;
    graded = false;
    go(1);
  }
  function row(left, right) {
    const r = el("div", "", "row");
    r.append(el("span", left), el("strong", right));
    return r;
  }
  function bar(n, total) {
    const p = el("progress");
    p.max = total || 1;
    p.value = n;
    p.setAttribute("aria-label", "학습 진도");
    return p;
  }
  const percent = (n, total) =>
    total ? Math.round((n * 100) / total) + "%" : "—";
  function stats(name, list, hero = false) {
    const ids = new Set(list.map((q) => q.id));
    const attempts = hist.filter((h) => ids.has(h.id));
    const correct = attempts.filter((h) => h.ok).length;
    const done = completed(list);
    const card = el("section", "", hero ? "hero" : "");
    card.append(
      el("small", name),
      row("학습 진도", percent(done, list.length)),
      bar(done, list.length),
      row(
        done + " / " + list.length + "문제",
        "정답률 " + percent(correct, attempts.length),
      ),
    );
    if (hero) card.append(button("문제 풀기 →", () => start(), "primary"));
    else
      card.append(
        el("small", attempts.length + "회 풀이 · " + correct + "회 정답"),
      );
    panel.append(card);
  }
  function render() {
    remember();
    panel.replaceChildren();
    $("#pageTitle").textContent =
      page === 1 && review ? "오답 복습" : pages[page];
    Array.from(nav.children).forEach((b, i) =>
      i === page
        ? b.setAttribute("aria-current", "page")
        : b.removeAttribute("aria-current"),
    );
    const list = filtered();
    if (!list.length) {
      panel.append(
        el("p", "아직 문제가 없어요."),
        importForm(),
        button("새 문제 받기", () => sync(true), "wide"),
      );
      return;
    }
    if (page === 1) return quiz(list);
    const missed = list.filter(wrong);
    if (page === 2) {
      if (!missed.length)
        panel.append(
          el("p", "복습할 오답이 없어요."),
          button("문제 풀기", () => start(), "primary"),
        );
      else
        panel.append(
          button(
            "오답 " + missed.length + "문제 다시 풀기",
            () => start(true),
            "primary",
          ),
        );
      for (const q of missed) {
        const d = el("details");
        d.append(el("summary", q.q), el("small", q.subject + " · " + q.unit));
        explain(d, q);
        panel.append(d);
      }
      return;
    }
    if (page === 3) {
      for (const name of new Set(list.map((q) => q.subject)))
        stats(
          name,
          list.filter((q) => q.subject === name),
        );
      panel.append(
        el(
          "small",
          "진도는 한 번 이상 푼 문제의 비율이며, 정답률은 복습을 포함한 모든 풀이를 기준으로 계산해요.",
        ),
      );
      return;
    }
    stats(subject.value || "전체 과목", list, true);
    panel.append(
      button("오답노트  ·  " + missed.length + "문제  ›", () => go(2), "wide"),
      button("↓  새 문제 받기", () => sync(true), "wide"),
      importForm(),
      el(
        "footer",
        user ? "한 문제 · 계정별 동기화" : "한 문제 · 이 기기에만 저장돼요",
      ),
    );
  }
  function explain(card, q) {
    card.append(
      el("h3", "정답 · " + (q.c + 1) + "번 " + q.a[q.c], "good"),
      el("h3", "해설"),
      el("p", q.e),
      el("h3", "핵심 개념"),
      el("p", q.k),
    );
  }
  function quiz(list) {
    const done = completed(list);
    const q = queue[index];
    const remaining = review ? list.filter(wrong).length : list.length - done;
    const counter = row(review ? "남은 오답" : "남은 문제", remaining + "문제");
    if (!q) {
      panel.append(
        el("h2", review ? "오답 복습 완료" : "학습 완료"),
        counter,
        row("완료", done + " / " + list.length + "문제"),
        button("학습 통계", () => go(3), "primary"),
        button("오답노트", () => go(2), "wide"),
      );
      return;
    }
    const card = el("section");
    card.append(
      el("small", q.subject + " · " + q.unit),
      counter,
      row("완료", done + " / " + list.length + "문제"),
      bar(done, list.length),
      el("h2", q.q),
    );
    q.a.forEach((a, i) => {
      const b = button(
        i + 1 + ". " + a,
        () => {
          selected = i;
          render();
        },
        "choice",
      );
      b.setAttribute("aria-pressed", selected === i);
      b.disabled = graded;
      if (graded && i === q.c) b.classList.add("good");
      else if (graded && selected === i) b.classList.add("bad");
      card.append(b);
    });
    panel.append(card);
    if (!graded) {
      const check = button(
        "정답 확인",
        () => {
          if (graded || selected < 0) return;
          graded = true;
          const ok = selected === q.c;
          if (cloud) cloud.record(q, ok);
          else {
            const attempt = { id: q.id, ok };
            hist.push(attempt);
            save("hist", hist);
            applyAttempt(attempt);
            saveProgress();
            render();
          }
          $("#feedback").scrollIntoView({ block: "nearest" });
        },
        "primary",
      );
      check.disabled = selected < 0;
      card.append(check);
    } else {
      const feedback = el("section");
      feedback.id = "feedback";
      feedback.append(
        selected === q.c
          ? el("h2", "정답이에요!", "good")
          : el("h2", "오답이에요", "bad"),
      );
      explain(feedback, q);
      feedback.append(
        button(
          index + 1 === queue.length
            ? review
              ? "오답노트로 돌아가기"
              : "학습 완료"
            : "다음 문제",
          () => {
            if (review && index + 1 === queue.length) go(2);
            else show(index + 1);
          },
          "primary",
        ),
      );
      panel.append(feedback);
    }
  }
  const validText = (s) => typeof s === "string" && s.trim().length > 0;
  function merge(data, local = false) {
    if (
      !Array.isArray(data) ||
      !data.length ||
      !data.every(
        (q) =>
          q &&
          (local || validText(q.id)) &&
          [q.q, q.e, q.k].every(validText) &&
          [q.subject, q.unit].every((s) => s === undefined || validText(s)) &&
          Array.isArray(q.a) &&
          q.a.length >= 2 &&
          q.a.every(validText) &&
          Number.isInteger(q.c) &&
          q.c >= 0 &&
          q.c < q.a.length,
      )
    )
      throw Error("문제 형식을 확인하세요.");
    let added = 0;
    for (const item of data) {
      const q = normalize(item);
      const pos = local ? -1 : bank.findIndex((b) => b.id === q.id);
      if (pos >= 0) bank[pos] = q;
      else if (
        !local ||
        !bank.some((b) => b.q === q.q && b.subject === q.subject)
      ) {
        if (local) {
          q.id = crypto.randomUUID?.() || Date.now() + "-" + added;
          q.personal = true;
        }
        bank.push(q);
        added++;
      }
    }
    $("#notice").textContent = added + "개 추가 · 전체 " + bank.length + "문제";
    save("bank", bank);
    filters();
    if (page === 1) start(review, true);
    else render();
  }
  function importForm() {
    const form = el("details"),
      input = el("textarea"),
      msg = el("p");
    input.placeholder = JSON.stringify(
      [
        {
          subject: "수학",
          unit: "덧셈",
          q: "1+1은?",
          a: ["1", "2"],
          c: 1,
          e: "하나씩 더하면 둘입니다.",
          k: "덧셈",
        },
      ],
      null,
      2,
    );
    input.setAttribute("aria-label", "문제 JSON");
    form.append(
      el("summary", "직접 문제 등록"),
      el("p", "JSON 배열을 붙여넣으세요. c는 0부터 시작하는 정답 번호입니다."),
      input,
      button(
        "등록",
        () => {
          try {
            merge(JSON.parse(input.value), true);
          } catch (e) {
            msg.textContent = e.message;
          }
        },
        "primary",
      ),
      msg,
    );
    return form;
  }
  async function sync(manual = false) {
    $("#notice").textContent = "문제를 확인하고 있어요…";
    try {
      const response = await fetch("./questions.json", { cache: "no-store" });
      if (!response.ok) throw Error("문제 파일을 찾을 수 없어요.");
      const data = await response.json();
      if (!active) return;
      merge(data);
      if (!manual && $("#notice").textContent.includes("개 추가"))
        $("#notice").textContent = "";
    } catch (e) {
      if (!active) return;
      $("#notice").textContent = "새 문제 받기 실패 · " + e.message;
    }
  }
  let cloud;
  function updateHistory(events) {
    if (!active) return;
    hist = events;
    save("hist", hist);
    completedIds.clear();
    wrongIds.clear();
    hist.forEach(applyAttempt);
    saveProgress();
    const previousSize = bank.length;
    const known = new Set(bank.map((q) => q.id));
    for (const event of events) {
      if (event.question && !known.has(event.id)) {
        bank.push(event.question);
        known.add(event.id);
      }
    }
    if (bank.length !== previousSize) save("bank", bank);
    filters();
    if (page === 1) {
      remember();
      start(review, true);
    } else if (!$("#panel textarea")?.value) render();
  }
  filters(session.subject, session.unit);
  if (session.page === 1) start(session.review, true);
  else go(session.page || 0);
  sync();
  if (user) {
    cloud = connectHistory(user, backend, hist, updateHistory);
  }
  return () => {
    active = false;
    cloud?.close();
    nav.replaceChildren();
    panel.replaceChildren();
    subject.onchange = unit.onchange = null;
    subject.replaceChildren();
    unit.replaceChildren();
    $("#notice").textContent = "";
  };
}
