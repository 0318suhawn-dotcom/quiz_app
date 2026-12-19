const $ = (s) => document.querySelector(s);
const compare = (a, b) =>
  a.at - b.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function store(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    $("#storageError").textContent =
      "기기에 저장할 수 없어요. 저장 공간을 확보하고 동기화를 확인하세요.";
    return false;
  }
}

export function connectHistory(user, backend, cached, update) {
  let remote;
  const prefix = "quiz:" + user.uid + ":";
  const outbox = prefix + "pending:";
  const events = new Map(cached.map((e) => [e.key, e]));
  const pending = new Map(),
    sending = new Set();
  let open = true,
    synced = false,
    failed = false,
    unsubscribe;
  let clock = cached.at(-1)?.at || 0;

  function status() {
    if (!open) return;
    $("#retry").hidden = !failed;
    $("#cloudStatus").classList.toggle("bad", failed);
    $("#cloudStatus").textContent = failed
      ? "동기화 실패 · 저장 대기 기록을 다시 시도해 주세요."
      : !navigator.onLine
        ? "오프라인 · 기기에 임시 저장 후 연결되면 동기화해요."
        : pending.size
          ? "저장 대기 중 · " + pending.size + "건"
          : synced
            ? "클라우드와 동기화됨"
            : "클라우드 연결 확인 중…";
  }
  function merge(items) {
    if (!open) return;
    let changed = false;
    for (const e of items) {
      if (events.has(e.key)) continue;
      events.set(e.key, e);
      clock = Math.max(clock, e.at);
      changed = true;
    }
    if (changed) update([...events.values()].sort(compare));
  }
  async function send(event) {
    if (!open || !remote || !navigator.onLine || sending.has(event.key)) return;
    sending.add(event.key);
    try {
      await remote.put(event);
      pending.delete(event.key);
      localStorage.removeItem(outbox + event.key);
    } catch {
      failed = true;
    } finally {
      sending.delete(event.key);
      status();
    }
  }
  function enqueue(items) {
    let durable = true;
    for (const e of items) {
      if (events.has(e.key)) continue;
      if (!store(outbox + e.key, e)) durable = false;
      pending.set(e.key, e);
    }
    merge(items);
    status();
    for (const e of items) if (pending.has(e.key)) send(e);
    return durable;
  }
  function listen() {
    synced = false;
    unsubscribe = remote.watch(
      (items, confirmed) => {
        if (!open) return;
        synced = confirmed;
        merge(items);
        status();
      },
      () => {
        if (open) {
          failed = true;
          unsubscribe = null;
          status();
        }
      },
    );
  }
  function retry() {
    failed = false;
    try {
      remote ??= backend.attempts(user.uid);
      if (!unsubscribe) listen();
    } catch {
      failed = true;
    }
    for (const e of pending.values()) send(e);
    status();
  }
  // Individual outbox keys prevent two tabs from replacing each other's pending writes.
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(outbox)) {
        const e = read(key, null);
        if (e) pending.set(e.key, e);
      }
    }
  } catch {
    failed = true;
  }
  merge(pending.values());
  $("#retry").onclick = retry;
  window.addEventListener("online", retry);
  window.addEventListener("offline", status);
  retry();

  const old = read("hist", []);
  const decision = prefix + "migration";
  const owner = read("quiz:migrationOwner", null);
  if (old.length && !read(decision, false) && (!owner || owner === user.uid)) {
    $("#migration").hidden = false;
    $("#consent").textContent =
      "이 브라우저의 비회원 풀이 " +
      old.length +
      "건과 해당 개인 문제를 " +
      (user.email || "현재 계정") +
      "에 합칠까요? 기존 기록은 유지됩니다.";
    $("#decline").onclick = () => {
      store(decision, "declined");
      $("#migration").hidden = true;
    };
    $("#accept").onclick = () => {
      if (!open) return;
      const claimed = read("quiz:migrationOwner", null);
      if (claimed && claimed !== user.uid) {
        $("#migration").hidden = true;
        return;
      }
      const source = read("quiz:migrationId", null) || crypto.randomUUID();
      if (
        !store("quiz:migrationId", source) ||
        !store("quiz:migrationOwner", user.uid)
      )
        return;
      const guestBank = new Map(read("bank", []).map((q) => [q.id, q]));
      // Legacy history has no dates. Preserve its order before dated cloud attempts.
      const items = old.map(({ id, ok }, i) => {
        const q = guestBank.get(id);
        const e = {
          key: "legacy-" + source + "-" + i,
          id,
          ok,
          at: i,
          subject: q?.subject || "기타",
        };
        if (q && (q.personal || /^[a-f0-9-]{36}$|^\d{13}-\d+$/.test(id)))
          e.question = q;
        return e;
      });
      if (enqueue(items)) store(decision, "merged");
      $("#migration").hidden = true;
    };
  }
  return {
    record(q, ok) {
      const event = {
        key: crypto.randomUUID(),
        id: q.id,
        subject: q.subject,
        ok,
        at: Math.max(Date.now(), clock + 1),
      };
      if (q.personal) event.question = q;
      enqueue([event]);
    },
    close() {
      open = false;
      unsubscribe?.();
      window.removeEventListener("online", retry);
      window.removeEventListener("offline", status);
      $("#retry").onclick = $("#accept").onclick = $("#decline").onclick = null;
    },
  };
}
