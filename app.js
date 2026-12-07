/* English Coach Mini App. A screen for the bot on the user's PC: every action goes to the bot's local API
   (through a Cloudflare tunnel); the bot runs the same engine as in the chat and answers into a feed.
   Lesson messages carry a structured "view" (card / verdict / summary / probe) that is drawn as native
   components here; anything else falls back to the bot's Telegram-HTML. */
(() => {
  "use strict";
  const tg = window.Telegram && window.Telegram.WebApp;
  const ver = (v) => !!(tg && tg.isVersionAtLeast && tg.isVersionAtLeast(v));
  const qs = new URLSearchParams(location.search);
  const rawApi = (qs.get("api") || "").replace(/\/+$/, "");
  const API = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(rawApi) || /^http:\/\/127\.0\.0\.1:\d+$/.test(rawApi) ? rawApi : "";
  const INIT = tg ? tg.initData : "";
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const haptic = (k, v) => { try { tg && tg.HapticFeedback && tg.HapticFeedback[k](v); } catch (e) { /* outside Telegram */ } };
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };

  // ---------------- icons (inline line icons, currentColor) ----------------
  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    chart: '<path d="M4 20V11M10 20V5M16 20v-6M2 20h20"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    send: '<path d="M4 12 20 4l-6 16-3-7z"/>',
    stop: '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>',
    more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    play: '<path d="M8 5v14l11-7z" fill="currentColor"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    cards: '<rect x="3" y="7" width="13" height="14" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v12"/>',
    test: '<path d="M9 3h6M10 3v6L4.5 18.5A2 2 0 0 0 6.2 21.5h11.6a2 2 0 0 0 1.7-3L14 9V3"/>',
    phones: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><rect x="3" y="14" width="4" height="7" rx="1.5"/><rect x="17" y="14" width="4" height="7" rx="1.5"/>',
    pen: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    talk: '<path d="M14 9a5 5 0 0 1-7.2 4.5L3 14.5l1-3.4A5 5 0 1 1 14 9z"/><path d="M10.5 16.5a5 5 0 0 0 6.7 1L21 18.5l-1-3.4a5 5 0 0 0-4-6.9"/>',
    wave: '<path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 11v2"/>',
    puzzle: '<path d="M4 7h4a2 2 0 1 1 4 0h4v4a2 2 0 1 1 0 4v4H4z"/>',
    check: '<path d="M5 12l5 5L20 7"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/>',
  };
  const icon = (n, size) => `<svg class="ic" viewBox="0 0 24 24"${size ? ` style="width:${size}px;height:${size}px"` : ""}>${ICONS[n] || ""}</svg>`;
  document.querySelectorAll("[data-ic]").forEach((e) => { e.outerHTML = icon(e.dataset.ic); });
  $("#mic").innerHTML = icon("mic"); $("#send").innerHTML = icon("send"); $("#rev-send").innerHTML = icon("send");
  $("#rec-stop").innerHTML = icon("stop"); $("#btn-more").innerHTML = icon("more");

  const S = { tab: "home", rev: 0, epoch: "", items: new Map(), nodes: new Map(), busy: false, since: null, queued: 0,
              active: {}, home: null, polling: false, pollAgain: false, pollT: null, fails: 0, mainFn: null,
              showHistory: false, quiet: "off", seen: new Set() };

  // ---------------- Telegram shell ----------------
  const MB = tg && tg.MainButton && ver("6.1") ? tg.MainButton : null;
  if (tg) {
    tg.ready(); tg.expand();
    try { tg.setHeaderColor("#0f1115"); tg.setBackgroundColor("#0f1115"); } catch (e) { /* old client */ }
    if (ver("7.10") && tg.setBottomBarColor) tg.setBottomBarColor("#0f1115");
    if (ver("7.7") && tg.disableVerticalSwipes) tg.disableVerticalSwipes();
    const vp = () => document.documentElement.style.setProperty("--vh", (tg.viewportStableHeight || window.innerHeight) + "px");
    vp(); tg.onEvent("viewportChanged", vp);
    const safe = () => {
      const a = (tg.safeAreaInset && tg.safeAreaInset.top) || 0, c = (tg.contentSafeAreaInset && tg.contentSafeAreaInset.top) || 0;
      document.documentElement.style.setProperty("--safe-t", (a + c) + "px");
    };
    if (ver("8.0")) { safe(); tg.onEvent("safeAreaChanged", safe); tg.onEvent("contentSafeAreaChanged", safe); }
    tg.onEvent("themeChanged", () => { try { tg.setHeaderColor("#0f1115"); } catch (e) { /* ignore */ } });
    if (MB) MB.onClick(() => { haptic("impactOccurred", "medium"); if (S.mainFn) S.mainFn(); });
  }
  function setMain(text, fn, opts = {}) {
    S.mainFn = text ? fn : null;
    if (MB) {
      if (!text) { MB.hide(); return; }
      MB.setParams({ text, color: "#2f74d0", text_color: "#ffffff", is_active: !opts.disabled, is_visible: true });
      opts.progress ? MB.showProgress(false) : MB.hideProgress();
      return;
    }
    const box = $("#fallback-main"), b = $("#fb-main");
    box.classList.toggle("hidden", !text);
    if (text) { b.textContent = opts.progress ? "…" : text; b.disabled = !!opts.disabled || !!opts.progress; }
  }
  $("#fb-main").onclick = () => { haptic("impactOccurred", "medium"); if (S.mainFn) S.mainFn(); };
  function popup(params, cb) {
    if (tg && tg.showPopup && ver("6.2")) tg.showPopup(params, cb);
    else {   // outside Telegram: a plain confirm means the main (destructive first) action
      const b = params.buttons.find((x) => x.type === "destructive") || params.buttons.find((x) => x.type !== "cancel");
      cb(window.confirm((b ? b.text + "? " : "") + params.message) ? b && b.id : null);
    }
  }

  // ---------------- API ----------------
  async function api(path, opts = {}) {
    const r = await fetch(API + path, { ...opts, headers: { "X-Init-Data": INIT, ...(opts.headers || {}) } });
    if (r.status === 401) throw new Error("auth");
    const j = await r.json().catch(() => ({}));
    if (!r.ok && r.status !== 409) throw new Error(j.error || "HTTP " + r.status);
    return { status: r.status, ...j };
  }
  const post = (path, body) => api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const mediaURL = (u) => (u && u.startsWith("/") ? API + u : u);

  function toast(t, ms = 3200) {
    const e = $("#toast"); e.textContent = t; e.classList.remove("hidden");
    clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.add("hidden"), ms);
  }
  function banner(on, text) {
    $("#banner").classList.toggle("hidden", !on);
    if (text) $("#banner-text").textContent = text;
  }
  $("#banner-retry").onclick = () => { poll(); if (S.tab === "home") loadHome(); if (S.tab === "progress") loadProgress(); };

  async function act(body, toSession = true) {
    if (S.busy) { toast("Подожди, бот ещё отвечает…"); return false; }
    haptic("impactOccurred", "light");
    try {
      const r = await post("/api/act", body);
      if (r.status === 409) { toast("Подожди, бот ещё отвечает…"); return false; }
      S.busy = true; S.since = Date.now() / 1000; renderBusy("typing"); renderActions();
      if (toSession) { S.showHistory = true; show("session"); }
      poll();
      return true;
    } catch (e) { toast(e.message === "auth" ? "Нет доступа: открой приложение кнопкой «Тренер» в боте" : "Бот на ПК недоступен — проверь, что он запущен"); return false; }
  }
  const cmd = (c, arg, toSession = true) => act({ kind: "cmd", cmd: c, arg: arg || "" }, toSession);

  // ---------------- navigation ----------------
  function show(tab) {
    S.tab = tab; store.set("tab", tab);
    document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === "screen-" + tab));
    document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    if (tg && tg.BackButton) tg.BackButton.hide();
    if (tab === "home") loadHome();
    if (tab === "progress") { setMain(null); loadProgress(); }
    if (tab === "session") { $("#live-dot").classList.add("hidden"); renderSession(); scrollFeed(true); }
  }
  document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => { haptic("selectionChanged"); show(b.dataset.tab); }));

  // ---------------- home ----------------
  const QUIET = { off: ["Вслух", "Говоришь и слушаешь"], listen: ["Наушники", "Слушаешь, отвечаешь текстом"], mute: ["Тихо", "Без звука: всё текстом и чтением"] };
  function homeSkeleton() {
    const scr = $("#screen-home");
    if (scr.children.length) return;
    scr.innerHTML = '<div class="skel" style="height:36px"></div><div class="skel" style="height:44px;margin-top:12px"></div><div class="skel" style="height:220px;margin-top:22px"></div><div class="skel" style="height:90px;margin-top:22px"></div>';
  }
  function lessonChooser() {
    popup({ title: "Урок дня", message: "Сколько у тебя сейчас времени?",
            buttons: [{ id: "10", type: "default", text: "10 мин" }, { id: "20", type: "default", text: "20 мин" }, { id: "45", type: "default", text: "45 мин" }] },
          (id) => { if (id) cmd("/lesson", id); });
  }
  async function loadHome() {
    homeSkeleton();
    let h;
    try { h = await api("/api/home"); S.fails = 0; banner(false); }
    catch (e) {
      if (e.message === "auth") return fatal("auth");
      banner(true, "Нет связи с ботом на ПК · повторяю…");
      if (!S.home) { $("#screen-home").innerHTML = `<div class="err-box"><b>Не подключено</b>Проверь, что компьютер включён и бот запущен (иконка EN в трее). Если бот перезапускался — закрой и снова открой «Тренер».<br><button class="btn ghost" id="retry-home">Повторить</button></div>`; $("#retry-home").onclick = loadHome; }
      return;
    }
    S.home = h; S.active = h.active || {}; S.quiet = h.quiet;
    renderHome(h);
    renderHead();
  }
  function renderHome(h) {
    const scr = $("#screen-home"); scr.innerHTML = "";
    const top = el("div", "topbar", `<span class="pill"><span class="fire">🔥</span><b>${h.streak}</b> ${h.streak === 1 ? "день" : (h.streak >= 2 && h.streak <= 4 ? "дня" : "дней")}</span>
      <span class="pill"><b>${h.minutes_today || 0}</b>/${h.goals.minutes} мин</span><span class="sp"></span>`);
    scr.append(top);

    const seg = el("div", "seg-ctl");
    Object.entries(QUIET).forEach(([k, [t]]) => {
      const b = el("button", h.quiet === k ? "on" : null, t);
      b.onclick = async () => { if (h.quiet === k) return; haptic("selectionChanged"); if (await cmd("/quiet", k, false)) setTimeout(loadHome, 1500); };
      seg.append(b);
    });
    scr.append(seg);
    let note = QUIET[h.quiet][1];
    if (h.quiet !== "off" && h.quiet_until) note += " · до " + new Date(h.quiet_until * 1000).toTimeString().slice(0, 5);
    if (h.quiet === "off" && h.voice_later) note += ` · 🎙 готово сказать вслух: ${h.voice_later}`;
    scr.append(el("div", "seg-note", esc(note)));

    const a = h.active || {};
    if (a.mode) {
      const c = el("div", "card", `<div class="muted" style="font-size:12.5px">Идёт занятие</div><div style="font-size:17px;font-weight:700;margin-top:2px">${esc(a.label)}</div>`);
      const b = el("button", "btn", "▶ Продолжить"); b.style.marginTop = "12px";
      b.onclick = continueSession; c.append(b);
      c.style.marginTop = "16px"; scr.append(c);
    }

    scr.append(el("h2", null, "Сегодня"));
    const silent = h.quiet !== "off";
    const steps = [];
    steps.push({ title: silent ? "Письменный замер · 3 мин" : "Замер речи · 1 мин", sub: silent ? h.wprobe.topic : h.probe.topic,
                 done: h.steps.probe, fn: () => cmd("/probe"), cta: silent ? "Начать письменный замер" : "Начать замер речи" });
    steps.push({ title: "Карточки", sub: h.due ? `${h.due} к повтору · ~${Math.max(2, Math.round(h.due * 0.7))} мин` : `Повторено · завтра ${h.due_tomorrow}`,
                 done: h.steps.cards, fn: () => cmd("/cards"), cta: `Повторить ${h.due} карточ${h.due === 1 ? "ку" : h.due < 5 ? "ки" : "ек"}` });
    steps.push({ title: "Урок с тьютором", sub: h.plan.focus || "говорение, упражнения, письмо", done: h.steps.lesson, fn: lessonChooser, cta: "Начать урок" });
    if (h.quiz_due || h.steps.quiz) steps.push({ title: "Мини-тест недели", sub: "темы прошлых ошибок вперемешку", done: h.steps.quiz, fn: () => cmd("/quiz"), cta: "Пройти тест" });
    const path = el("div", "path");
    const nextIdx = steps.findIndex((s) => !s.done);
    steps.forEach((s, i) => {
      const cls = s.done ? "done" : i === nextIdx ? "next" : "";
      const n = el("div", "node " + cls, `<div class="dot">${s.done ? icon("check", 18) : i + 1}</div><div class="body"><b>${esc(s.title)}</b><span>${esc(s.sub || "")}</span></div>`);
      if (!s.done) n.onclick = s.fn;                 // the big action is the bottom main button (one per screen)
      path.append(n);
    });
    scr.append(path);
    if (a.mode) setMain("▶ Продолжить: " + a.label, continueSession);
    else if (nextIdx >= 0) setMain(steps[nextIdx].cta, steps[nextIdx].fn);
    else setMain("💬 Поболтать 10 минут", () => cmd("/chat"));

    scr.append(el("h2", null, "Другие режимы"));
    const modes = el("div", "modes");
    [["talk", "Поболтать", "/chat"], ["mic", "Говорение", "/speak"], ["target", "Интервью", "/interview"], ["phones", "Аудирование", "/listen"],
     ["pen", "Письмо", "/write"], ["book", "Новое слово", "/learn"], ["cards", "Карточки", "/cards"], ["test", "Тест", "/quiz"], ["wave", "Замер", "/probe"], ["puzzle", "Упражнения", "/drill"]]
      .forEach(([ic, t, c]) => { const b = el("button", "mode", `${icon(ic)}${t}`); b.onclick = () => cmd(c); modes.append(b); });
    scr.append(modes);

    scr.append(el("h2", null, "Эта неделя"));
    const wk = el("div", "card");
    const strip = el("div", "weekstrip");
    const names = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
    h.week.forEach((d, i) => {
      const cls = ["c", d.met ? "met" : d.active ? "act" : "", d.d === h.today ? "today" : "", d.future ? "future" : ""].join(" ");
      strip.append(el("div", "d", `<div class="${cls}">${d.met ? icon("check", 16) : d.active ? d.m : ""}</div>${names[i]}`));
    });
    wk.append(strip);
    const ws = h.week_stats || {};
    wk.append(el("div", "stats3", `<div class="stat"><b>${ws.words || 0}</b><span>слов сказано</span></div>
      <div class="stat"><b>${ws.voice_days || 0}/7</b><span>дней с голосом</span></div>
      <div class="stat"><b>${ws.longest_turn_s ? ws.longest_turn_s + " с" : "—"}</b><span>самая длинная реплика</span></div>`));
    scr.append(wk);
  }
  function continueSession() {
    S.showHistory = true;
    show("session");
    if (S.active.surface === "chat") cmd("/resume");
  }

  // ---------------- session: rendering ----------------
  const ALLOWED = { B: "b", STRONG: "b", I: "i", EM: "i", U: "u", INS: "u", S: "s", STRIKE: "s", DEL: "s", CODE: "code", PRE: "code", BR: "br" };
  function sanitize(html) {
    const tpl = document.createElement("template");
    tpl.innerHTML = String(html || "").replace(/\n{3,}/g, "\n\n").replace(/\n+(<blockquote)/g, "\n$1").replace(/(<\/blockquote>)\n+/g, "$1").trim();
    const walk = (node, out) => {
      node.childNodes.forEach((n) => {
        if (n.nodeType === 3) { out.append(document.createTextNode(n.textContent)); return; }
        if (n.nodeType !== 1) return;
        const t = n.tagName;
        let e;
        if (t === "BLOCKQUOTE") {
          e = el("blockquote", n.hasAttribute("expandable") ? "exp closed" : null);
          if (n.hasAttribute("expandable")) {
            const inner = el("div", "inner"); walk(n, inner); e.append(inner);
            const more = el("span", "more-row", "Показать полностью"); e.append(more);
            e.addEventListener("click", () => { e.classList.remove("closed"); more.remove(); });
            out.append(e); return;
          }
        } else if (t === "TG-SPOILER" || (t === "SPAN" && n.classList.contains("tg-spoiler"))) {
          e = el("span", "spoiler"); e.addEventListener("click", () => e.classList.add("open"));
        } else if (t === "A" && /^https?:/.test(n.getAttribute("href") || "")) {
          e = el("a"); e.href = n.getAttribute("href"); e.target = "_blank"; e.rel = "noopener";
        } else if (ALLOWED[t]) { e = document.createElement(ALLOWED[t]); }
        else { walk(n, out); return; }
        walk(n, e); out.append(e);
      });
    };
    const frag = document.createDocumentFragment();
    walk(tpl.content, frag);
    return frag;
  }

  const PLAYERS = new Set();
  const stopOthers = (a) => PLAYERS.forEach((x) => { if (x !== a) x.pause(); });
  function player(url, caption) {
    const box = el("div");
    const p = el("div", "player");
    const audio = new Audio(); audio.preload = "metadata"; audio.src = mediaURL(url);
    const pp = el("button", "pp", icon("play", 18)), track = el("div", "track", "<i></i>"), t = el("span", "t", "0:00");
    const speeds = [1, 0.85, 0.7]; let si = 0;
    const sp = el("button", "sp", "1×");
    const fmt = (s) => (isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00");
    pp.onclick = () => { if (audio.paused) { stopOthers(audio); audio.play().catch(() => toast("Не удалось воспроизвести аудио")); } else audio.pause(); };
    sp.onclick = () => { si = (si + 1) % speeds.length; audio.playbackRate = speeds[si]; sp.textContent = speeds[si] + "×"; };
    audio.onplay = () => { pp.innerHTML = icon("pause", 18); };
    audio.onpause = audio.onended = () => { pp.innerHTML = icon("play", 18); };
    audio.ontimeupdate = () => { track.firstChild.style.width = (100 * audio.currentTime / (audio.duration || 1)) + "%"; t.textContent = fmt(audio.currentTime); };
    audio.onloadedmetadata = () => { t.textContent = fmt(audio.duration); };
    track.onclick = (ev) => { const r = track.getBoundingClientRect(); if (audio.duration) audio.currentTime = audio.duration * (ev.clientX - r.left) / r.width; };
    PLAYERS.add(audio);
    p.append(pp, track, t, sp); box.append(p);
    if (caption) box.append(el("div", "cap", esc(caption)));
    return box;
  }

  const KIND_RU = { fix: "найди и исправь ошибку", cloze: "вставь пропущенное", translate: "переведи на английский" };
  const VERDICT = { correct: "Верно", almost: "Почти", wrong: "Не совсем", dontknow: "Запоминаем", unchecked: "Не проверено" };
  const segs = (v, curIdx) => {
    const marks = v.marks || [];
    let s = '<div class="segs">';
    for (let i = 0; i < v.n; i++) {
      const m = marks[i];
      const c = m === "correct" ? "ok" : m === "almost" ? "al" : m === "wrong" || m === "dontknow" ? "wr" : i === curIdx ? "cur" : "";
      s += `<i class="${c}"></i>`;
    }
    return s + "</div>";
  };
  const score = (sc) => `<div class="score"><span class="o">${sc[0]}</span><span class="a">${sc[1]}</span><span class="w">${sc[2]}</span></div>`;
  function promptHTML(p) { return esc(p).replace(/_{2,}/g, '<span class="gap">&nbsp;</span>'); }

  function viewCard(v) {
    const n = el("div", "lc");
    n.innerHTML = segs(v, v.i) +
      `<div class="lhead"><span class="tpill">${esc(v.topic)}</span><span class="kind">${esc(KIND_RU[v.kind] || v.kind_ru)}</span>` +
      (v.retry ? '<span class="retry-tag">· ещё раз на это правило</span>' : "") + score(v.score) + "</div>" +
      `<div class="prompt">${promptHTML(v.prompt)}</div>` +
      (v.hint ? `<div class="hintbox"><small>Подсказка (это не ответ)</small>${esc(v.hint)}</div>` : "") +
      (v.answered == null ? `<div class="instr">${esc(v.instruction)} — ${S.quiet === "off" ? "текстом или голосом" : "текстом"}</div>`
        : `<div class="answered">${v.answered ? "Твой ответ: <b>" + esc(v.answered) + "</b>" : "Ты выбрал «Не знаю»"}</div>`);
    return n;
  }
  function diffHTML(d) { return (d || []).map((x) => (x[0] === "=" ? esc(x[1]) : x[0] === "-" ? `<del>${esc(x[1])}</del>` : `<ins>${esc(x[1])}</ins>`)).join(" "); }
  function viewVerdict(v, fresh) {
    const n = el("div", `lc v-${v.verdict}${fresh && v.verdict === "correct" ? " celebrate" : ""}`);
    const extra = v.verdict === "correct" ? [v.quick ? `⚡ ${v.quick} с` : "", v.streak >= 3 ? `🔥 ${v.streak} подряд` : "", v.hint_used ? "с подсказкой" : ""].filter(Boolean).join(" · ") : "";
    let h = `<div class="vbanner">${icon(v.verdict === "correct" ? "check" : "book", 20)}${VERDICT[v.verdict] || ""}${extra ? `<small>${extra}</small>` : ""}</div>`;
    if (v.diff) h += `<div class="vrow"><span class="k">Твой ответ</span><div class="user">${diffHTML(v.diff)}</div></div>`;
    else if (v.user && v.verdict !== "correct") h += `<div class="vrow"><span class="k">Твой ответ</span><div class="user">${esc(v.user)}</div></div>`;
    if (v.answer) h += `<div class="vrow"><span class="k">Правильно</span><div class="right">${esc(v.answer)}</div></div>`;
    if (v.comment) h += `<div class="vcomment">${esc(v.comment)}</div>`;
    if (v.rule) h += `<details class="rule"${v.verdict !== "correct" ? " open" : ""}><summary>Правило</summary><p>${esc(v.rule)}</p></details>`;
    const foot = [v.retry_soon ? "Повтор: через 2 карточки" : "", v.next ? v.next.replace(/^🔁\s*/, "") : ""].filter(Boolean).join(" · ");
    if (foot) h += `<div class="vfoot">${esc(foot)}</div>`;
    n.innerHTML = h;
    return n;
  }
  function ring(pct, size, label, sub) {
    const r = size / 2 - 6, C = 2 * Math.PI * r;
    return `<div class="ring"><svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="var(--surface3)" stroke-width="7" fill="none"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="var(--accent)" stroke-width="7" fill="none" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - Math.max(0, Math.min(1, pct)))}"/></svg>
      <div class="lbl"><b>${label}</b>${sub ? `<small>${sub}</small>` : ""}</div></div>`;
  }
  function viewSummary(v) {
    const n = el("div", "lc");
    const total = v.ok + v.al + v.wr;
    const good = [total ? `Ты прошёл ${total} ${v.quiz ? "вопрос" + (total === 1 ? "" : total < 5 ? "а" : "ов") : "карточ" + (total === 1 ? "ку" : total < 5 ? "ки" : "ек")}` : "",
                  v.retry && v.retry[1] ? `исправил после ошибки: ${v.retry[0]}/${v.retry[1]}` : "", v.best >= 3 ? `серия ${v.best} подряд` : ""].filter(Boolean).join(" · ");
    const trend = v.prev != null && total >= 3 ? (v.acc > v.prev ? `▲ +${v.acc - v.prev} к прошлому разу` : v.acc < v.prev ? `▼ ${v.acc - v.prev} к прошлому разу` : "как в прошлый раз") : "";
    let h = `<div class="sum-top">${total >= 3 ? ring(v.acc / 100, 72, v.acc + "%", "точность") : ring(1, 72, total, "правил")}
      <div><div class="sum-title">${v.quiz ? "Мини-тест готов" : "Карточки готовы"}</div><div class="sum-sub">${esc(good || "Начало положено")}</div>${trend ? `<div class="sum-sub">${trend}</div>` : ""}</div></div>`;
    h += `<div class="chips"><span>✓ ${v.ok}</span><span>~ ${v.al}</span><span>✗ ${v.wr}</span><span>⏱ ${v.mins} мин</span></div>`;
    if (v.topics && v.topics.length && v.quiz) {
      h += '<div class="lines">' + v.topics.map(([t, p, was]) => `<div class="li"><span class="t">${esc(t)}</span><span class="p">${p}%${was != null ? (p > was ? " ▲" : p < was ? " ▼" : " =") : ""}</span></div>`).join("") + "</div>";
    }
    const next = [];
    if (v.weak && v.weak.length) next.push(`Вернутся завтра: ${v.weak.join(", ")}`);
    if (v.leeched && v.leeched.length) next.push(`Упрямые (${v.leeched.join(", ")}) — разберём на уроке`);
    next.push(`Завтра к повтору: ${v.tomorrow}`);
    h += `<div class="vfoot">${esc(next.join(" · "))}</div>`;
    n.innerHTML = h;
    return n;
  }
  function delta(cur, old, unit, lowerBetter) {
    if (cur == null || old == null || cur === old) return "";
    const d = cur - old, good = lowerBetter ? d < 0 : d > 0;
    return `<i class="${good ? "up" : "down"}">${d > 0 ? "▲ +" : "▼ "}${d}${unit || ""}</i>`;
  }
  function viewProbe(v) {
    const n = el("div", "lc");
    const p = v.prev || {};
    let h = `<div class="sum-title">${v.written ? "Письменный замер" : "Замер дня"}</div><div class="sum-sub">${esc(v.topic || "")}</div><div class="metrics">`;
    if (v.written) {
      h += `<div class="metric"><span>Слов</span><b>${v.words}</b>${delta(v.words, p.words)}</div>`;
      h += `<div class="metric"><span>Без ошибок</span><b>${v.ef == null ? "—" : v.ef + "%"}</b>${delta(v.ef, p.error_free_pct, "%")}</div>`;
    } else {
      h += `<div class="metric"><span>Темп</span><b>${v.wpm}</b> wpm${delta(v.wpm, p.wpm)}</div>`;
      h += `<div class="metric"><span>Без ошибок</span><b>${v.ef == null ? "—" : v.ef + "%"}</b>${delta(v.ef, p.error_free_pct, "%")}</div>`;
      h += `<div class="metric"><span>Слова-паразиты</span><b>${v.fillers}</b>${delta(v.fillers, p.fillers, "", true)}</div>`;
      h += `<div class="metric"><span>Паузы > 1 с</span><b>${v.pauses}</b>${delta(v.pauses, p.long_pauses, "", true)}</div>`;
    }
    h += "</div>";
    if (v.good) h += `<div class="vrow"><span class="k">Получилось</span>${esc(v.good)}</div>`;
    if (v.fix) h += `<div class="vrow"><span class="k">Главное исправить</span>${esc(v.fix)}</div>`;
    if (v.errors && v.errors.length) h += '<div class="vrow"><span class="k">Ошибки</span>' + v.errors.map(([w, r]) => `<div class="user"><del>${esc(w)}</del> → <ins>${esc(r)}</ins></div>`).join("") + "</div>";
    if (v.suspects && v.suspects.length) h += `<div class="vrow"><span class="k">Проверь произношение</span><div class="chips" style="margin-top:2px">${v.suspects.map((s) => `<span>${esc(s)}</span>`).join("")}</div></div>`;
    if (v.better) h += `<details class="rule better"><summary>${v.written ? "Как можно написать" : "Как можно сказать"}</summary><p>${esc(v.better)}</p></details>`;
    if (!v.checked) h += '<div class="vfoot">Проверка ошибок сейчас недоступна — записал главные цифры.</div>';
    else if (v.new_cards) h += `<div class="vfoot">+${v.new_cards} в карточки</div>`;
    n.innerHTML = h;
    return n;
  }
  function viewExplain(v) {
    const n = el("div", "lc");
    let h = `<div class="kind">📘 Разбор правила</div><div class="ask-topic" style="font-size:17px">${esc(v.title)}</div><div class="vcomment" style="color:var(--text)">${esc(v.core_ru)}</div>`;
    if (v.when_ru && v.when_ru.length) h += '<div class="lines">' + v.when_ru.map((w) => `<div class="li"><span>•</span><span class="t">${esc(w)}</span></div>`).join("") + "</div>";
    (v.examples || []).forEach((e) => { h += `<div class="hintbox" style="margin-top:8px">${esc(e.en)}<small style="margin:4px 0 0">${esc(e.ru)}</small></div>`; });
    if (v.contrast_ru) h += `<div class="vrow"><span class="k">Не перепутай</span>${esc(v.contrast_ru)}</div>`;
    if (v.check_ru) h += `<div class="vrow"><span class="k">Как проверить себя</span>${esc(v.check_ru)}</div>`;
    n.innerHTML = h;
    return n;
  }
  function viewLearn(v) {
    const n = el("div", "lc");
    let h = `<div class="kind">📌 Новая конструкция${v.dup ? " · уже в словаре" : ""}</div><div class="ask-topic">${esc(v.phrase)}</div>
      <div class="sum-sub" style="font-size:15px">${esc(v.meaning)}</div>`;
    if (v.use) h += `<div class="vrow"><span class="k">Когда использовать</span>${esc(v.use)}</div>`;
    (v.examples || []).forEach((e, i) => { h += `<div class="hintbox" style="margin-top:8px">${esc(e)}${v.examples_ru && v.examples_ru[i] ? `<small style="margin:4px 0 0">${esc(v.examples_ru[i])}</small>` : ""}</div>`; });
    if (v.memory) h += `<div class="vrow"><span class="k">Как запомнить</span>${esc(v.memory)}</div>`;
    h += `<div class="vfoot">${v.dup ? "Вернётся в карточках сегодня." : "В словаре: сегодня и дальше по расписанию — сказать или написать самому."}</div>`;
    n.innerHTML = h;
    return n;
  }
  function viewProbeAsk(v) {
    const n = el("div", "lc");
    n.innerHTML = `<div class="kind">${v.written ? "Письменный замер · 40–80 слов" : "Замер дня · 45–90 секунд голосом"}</div>
      <div class="ask-topic">${esc(v.topic)}</div>
      <div class="ask-note">${v.written ? "Пиши как пишется — без переводчика и бесконечных правок." : "Нажми на микрофон и говори, не останавливаясь, чтобы исправиться. Тема вернётся через неделю — услышишь себя «до» и «после»."}</div>`;
    return n;
  }

  function renderItem(it, fresh) {
    let node;
    const v = it.view;
    if (it.kind === "divider") node = el("div", "divider", esc(it.text));
    else if (it.kind === "user") node = el("div", "me", esc(it.text));
    else if (it.kind === "tap") node = el("div", "tap", "→ " + esc(it.text.replace(/^[^\p{L}\d]+/u, "")));
    else if (it.kind === "user_voice") { node = el("div", "me"); node.append(player(it.url)); }
    else if (it.kind === "voice") { node = el("div", "msg"); node.append(player(it.url, it.caption)); }
    else if (it.kind === "photo") { node = el("div", "photo"); const im = el("img"); im.src = mediaURL(it.url); im.alt = "График прогресса"; node.append(im); }
    else if (v && v.type === "card") node = viewCard(v);
    else if (v && v.type === "verdict") node = viewVerdict(v, fresh);
    else if (v && v.type === "summary") node = viewSummary(v);
    else if (v && v.type === "probe") node = viewProbe(v);
    else if (v && v.type === "probe_ask") node = viewProbeAsk(v);
    else if (v && v.type === "learn") node = viewLearn(v);
    else if (v && v.type === "explain") node = viewExplain(v);
    else if (v && v.type === "learn_ask") { node = el("div", "lc", `<div class="kind">📌 Новое слово</div><div class="ask-topic">Какое слово или фразу хочешь выучить?</div><div class="ask-note">По-английски или по-русски: «look forward to», «с нетерпением жду ответа», «deadline».</div>`); }
    else { node = el("div", "msg"); node.append(sanitize(it.html)); }
    node.dataset.id = it.id;
    return node;
  }

  const isPreparing = (it) => it.kind === "msg" && !it.view && /⏳ Готовлю/.test(it.html || "");
  function renderFeed() {
    const f = $("#feed");
    const items = [...S.items.values()].sort((a, b) => a.id - b.id);
    const lastId = items.length ? items[items.length - 1].id : 0;
    const want = [];
    items.forEach((it) => {
      if (isPreparing(it) && it.id !== lastId) return;        // "⏳ Готовлю…" disappears once the card is there
      const key = it.id + ":" + it.rev;
      let node = S.nodes.get(it.id);
      if (!node || node._key !== key) {
        const fresh = !S.seen.has(it.id);
        node = renderItem(it, fresh); node._key = key; S.nodes.set(it.id, node);
        if (fresh) {
          S.seen.add(it.id);
          if (it.view && ["card", "verdict", "summary", "probe", "probe_ask", "learn", "explain"].includes(it.view.type)) S.focusNode = node;
          if (it.view && it.view.type === "verdict") haptic("notificationOccurred", it.view.verdict === "correct" ? "success" : it.view.verdict === "almost" ? "warning" : "error");
        }
      }
      want.push(node);
    });
    let changed = f.children.length !== want.length || want.some((n, i) => f.children[i] !== n);
    if (changed) { f.replaceChildren(...want); }
    return changed;
  }

  // actions of the latest message: forward → main button, the rest → chips above the composer
  function latestButtons() {
    const items = [...S.items.values()].sort((a, b) => b.id - a.id);
    const it = items.find((x) => x.buttons && x.buttons.length);
    if (!it) return null;
    const newer = items.filter((x) => x.id > it.id && (x.kind === "msg" || x.kind === "voice"));
    if (newer.some((x) => x.view && ["card", "verdict", "summary", "probe_ask", "probe"].includes(x.view.type))) return null;
    return it;
  }
  const actionOf = (data) => { const p = String(data).split(":"); return p[0] === "c" ? p[2] : p[0]; };
  function renderActions() {
    const bar = $("#actions");
    bar.innerHTML = "";
    const it = S.tab === "session" ? latestButtons() : null;
    let main = null;
    const chips = [];
    if (it) {
      it.buttons.flat().forEach((b) => {
        const a = actionOf(b.data);
        if (a === "stop") return;                                 // ending lives in the header menu (with a confirm)
        if (a === "next" || b.data.startsWith("old:") || (!main && a === "go" && it.buttons.flat().length === 1)) main = main || b;
        else chips.push(b);
      });
    }
    const send = (b) => act({ kind: "cb", data: b.data, id: it.id, label: b.text }, false);
    chips.forEach((b) => {
      const c = el("button", "chip", esc(b.text.replace(/^[^\p{L}\d]+/u, "").trim() || b.text));
      c.disabled = S.busy;
      c.onclick = () => { haptic("selectionChanged"); send(b); };
      bar.append(c);
    });
    bar.classList.toggle("hidden", !chips.length);
    if (S.tab === "session") {
      if (main) setMain(main.text.replace(/^[^\p{L}\d]+/u, "").trim(), () => send(main), { progress: S.busy });
      else if (!S.active.mode && S.home) setMain(null);
      else setMain(null);
    }
  }

  const ACTION = { typing: "думает", record_voice: "готовит аудио", upload_photo: "рисует график" };
  function renderBusy(action) {
    const t = $("#typing");
    t.classList.toggle("hidden", !S.busy);
    if (S.busy) {
      const secs = S.since ? Math.max(0, Math.round(Date.now() / 1000 - S.since)) : 0;
      $("#typing-label").textContent = `${ACTION[action] || "думает"}…${secs >= 5 ? " " + secs + " с" : ""}${S.queued ? " · запись в очереди" : ""}`;
    }
    $("#mic").disabled = S.busy; $("#send").disabled = S.busy;
  }
  const BLOCK_RU = { speaking_a: "Речь", drill: "Упражнение", speaking_b: "Разговор", listening: "Аудирование", writing: "Письмо", wrap: "Итог" };
  function renderHead() {
    const a = S.active || {};
    $("#sess-title").textContent = a.label || "Занятие";
    let meta = "";
    if (a.mode === "cards" && a.pos) meta = `${Math.min(a.pos[0] + 1, a.pos[1])} из ${a.pos[1]}`;
    if (a.mode === "tutor") meta = [a.block && BLOCK_RU[a.block], a.budget ? `${a.minutes || 0}/${a.budget} мин` : a.minutes ? `${a.minutes} мин` : ""].filter(Boolean).join(" · ");
    $("#sess-meta").textContent = meta;
    $("#btn-more").classList.toggle("hidden", !a.mode);
    const st = $("#stepper");
    if (a.blocks && a.block) {
      const ci = a.blocks.indexOf(a.block);
      st.innerHTML = a.blocks.map((b, i) => `<i class="${i < ci ? "done" : i === ci ? "cur" : ""}"></i>`).join("");
      st.classList.remove("hidden");
    } else st.classList.add("hidden");
    $("#live-dot").classList.toggle("hidden", !a.mode || S.tab === "session");
  }
  const PLACEHOLDER = { fix: "Исправленное предложение…", cloze: "Слово или всё предложение…", translate: "Перевод на английский…" };
  function renderComposer() {
    const a = S.active || {};
    const voiceOK = S.quiet === "off" && a.mode !== "probe_w" && a.mode !== "learn";
    $("#composer").classList.toggle("hidden", !a.mode);
    const mic = $("#mic");
    mic.classList.toggle("hidden", !voiceOK || $("#input").value.trim().length > 0);
    mic.classList.toggle("big", a.mode === "probe");
    $("#send").classList.toggle("hidden", !voiceOK ? false : $("#input").value.trim().length === 0);
    const lastCard = [...S.items.values()].sort((x, y) => y.id - x.id).find((x) => x.view && x.view.type === "card");
    $("#input").placeholder = a.mode === "probe" ? "Или напиши, если сейчас неудобно говорить…"
      : a.mode === "probe_w" ? "Твой текст, 40–80 слов…"
      : a.mode === "learn" ? "Слово или фраза…"
      : a.mode === "cards" && lastCard ? (PLACEHOLDER[lastCard.view.kind] || "Ответ…") : "Ответ текстом…";
  }
  function renderSession() {
    const a = S.active || {};
    const f = $("#feed");
    const idle = !a.mode && !S.busy && !S.showHistory;
    let idleBox = $("#idle");
    if (idle) {
      f.classList.add("hidden");
      if (!idleBox) {
        idleBox = el("div", "idle"); idleBox.id = "idle";
        f.parentNode.insertBefore(idleBox, f);
      }
      idleBox.innerHTML = `<b>Сейчас нет занятия</b>Выбери, с чего начать — или вернись на главную.`;
      const b = el("button", "btn", "📚 Урок дня"); b.onclick = lessonChooser;
      const b2 = el("button", "btn ghost", "⚡ 3 минуты"); b2.style.marginTop = "8px"; b2.onclick = () => cmd("/quick");
      idleBox.append(b, b2);
      if (S.items.size) { const hb = el("button", "hist", "Показать историю"); hb.onclick = () => { S.showHistory = true; renderSession(); scrollFeed(true); }; idleBox.append(hb); }
      setMain(null);
    } else {
      if (idleBox) idleBox.remove();
      f.classList.remove("hidden");
    }
    renderFeed(); renderHead(); renderComposer(); renderActions(); renderBusy(S.action);
  }

  function scrollFeed(force) {
    const f = $("#feed");
    if (force || f.scrollHeight - f.scrollTop - f.clientHeight < 200) requestAnimationFrame(() => { f.scrollTop = f.scrollHeight; });
  }

  // ---------------- polling (one loop, no overlap) ----------------
  async function poll() {
    if (!API) return;
    if (S.polling) { S.pollAgain = true; return; }
    S.polling = true; clearTimeout(S.pollT);
    try {
      const r = await api(`/api/feed?rev=${S.rev}&epoch=${encodeURIComponent(S.epoch)}`);
      S.fails = 0; banner(false);
      if (r.reset) { S.items.clear(); S.nodes.clear(); }
      let fresh = false;
      r.items.forEach((it) => { if (!S.items.has(it.id)) fresh = true; S.items.set(it.id, it); });
      const wasActive = S.active && S.active.mode;
      S.rev = r.rev; S.epoch = r.epoch; S.busy = r.busy; S.since = r.since; S.queued = r.queued; S.action = r.action;
      S.active = r.active || {}; S.quiet = (r.active && r.active.quiet) || S.quiet;
      if (S.active.mode && !wasActive) S.showHistory = true;
      if (S.tab === "session") {
        S.focusNode = null;
        renderSession();
        if (S.focusNode) { const n = S.focusNode; requestAnimationFrame(() => n.scrollIntoView({ block: "start", behavior: "smooth" })); }
        else if (fresh) scrollFeed();
      }
      else { renderHead(); if (fresh && r.items.some((i) => !["user", "tap", "user_voice"].includes(i.kind))) $("#live-dot").classList.remove("hidden"); }
      if (wasActive && !S.active.mode && S.tab === "home") loadHome();
    } catch (e) {
      if (e.message === "auth") { S.polling = false; return fatal("auth"); }
      S.fails += 1;
      if (S.fails >= 3) banner(true, "Нет связи с ботом на ПК. Если бот перезапускался — закрой и снова открой «Тренер».");
    } finally {
      S.polling = false;
      const again = S.pollAgain; S.pollAgain = false;
      S.pollT = setTimeout(poll, again ? 50 : S.busy ? 900 : S.tab === "session" ? 2500 : 6000);
    }
  }

  // ---------------- composer ----------------
  const input = $("#input");
  input.value = store.get("draft") || "";
  input.addEventListener("input", () => {
    input.style.height = "auto"; input.style.height = Math.min(120, input.scrollHeight) + "px";
    store.set("draft", input.value); renderComposer();
  });
  input.addEventListener("focus", () => { document.body.classList.add("typing-kb"); setTimeout(() => scrollFeed(true), 250); });
  // the tab bar hides while typing; when it comes back the composer moves, so a tap on "send" must not blur first
  input.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== input) document.body.classList.remove("typing-kb"); }, 200));
  ["#send", "#mic"].forEach((s) => $(s).addEventListener("pointerdown", (e) => { if (document.activeElement === input) e.preventDefault(); }));
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#send").click(); } });
  $("#send").onclick = async () => {
    const text = input.value.trim(); if (!text) return;
    if (await act({ kind: "text", text }, false)) { input.value = ""; store.set("draft", ""); input.dispatchEvent(new Event("input")); }
  };
  $("#btn-more").onclick = () => popup({ title: S.active.label || "Занятие", message: "Что сделать?",
    buttons: [{ id: "resume", type: "default", text: "Показать задание ещё раз" }, { id: "end", type: "destructive", text: "Закончить занятие" }, { type: "cancel" }] },
    (id) => { if (id === "end") cmd("/end", "", false); if (id === "resume") cmd("/resume", "", false); });

  // ---------------- voice: record → review → send ----------------
  const R = { rec: null, chunks: [], t0: 0, timer: null, stream: null, ctx: null, blob: null, limit: 90 };
  function pickMime() {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const c = ios ? ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"] : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    return (window.MediaRecorder && c.find((m) => MediaRecorder.isTypeSupported(m))) || "";
  }
  function composerMode(m) { $("#write").classList.toggle("hidden", m !== "write"); $("#rec").classList.toggle("hidden", m !== "rec"); $("#review").classList.toggle("hidden", m !== "review"); }
  $("#mic").onclick = async () => {
    if (S.busy) return toast("Подожди, бот ещё отвечает…");
    if (!navigator.mediaDevices || !window.MediaRecorder) return micFallback();
    try { R.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { return micFallback(); }
    stopOthers(null);
    try {
      const mime = pickMime();
      R.rec = new MediaRecorder(R.stream, mime ? { mimeType: mime } : undefined);
    } catch (e) { R.stream.getTracks().forEach((t) => t.stop()); return micFallback(); }
    R.chunks = []; R.blob = null;
    R.rec.ondataavailable = (e) => e.data.size && R.chunks.push(e.data);
    R.rec.onstop = onRecStop;
    R.rec.start();
    R.t0 = Date.now(); R.limit = S.active.mode === "probe" ? 180 : 90;
    composerMode("rec");
    if (tg && tg.enableClosingConfirmation) tg.enableClosingConfirmation();
    haptic("impactOccurred", "medium");
    R.timer = setInterval(() => {
      const s = Math.floor((Date.now() - R.t0) / 1000);
      $("#rec-time").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      if (s === R.limit - 10) haptic("notificationOccurred", "warning");
      if (s >= R.limit) stopRec();
    }, 250);
    drawWave();
  };
  function drawWave() {
    try {
      R.ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (R.ctx.state === "suspended") R.ctx.resume();
      const an = R.ctx.createAnalyser(); an.fftSize = 256;
      R.ctx.createMediaStreamSource(R.stream).connect(an);
      const cv = $("#rec-wave"), g = cv.getContext("2d"), data = new Uint8Array(an.frequencyBinCount), bars = [];
      const col = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#4f97f0";
      const tick = () => {
        if (!R.rec || R.rec.state !== "recording") return;
        an.getByteTimeDomainData(data);
        let peak = 0; data.forEach((x) => (peak = Math.max(peak, Math.abs(x - 128))));
        bars.push(peak / 128); if (bars.length > 60) bars.shift();
        g.clearRect(0, 0, cv.width, cv.height); g.fillStyle = col;
        bars.forEach((b, i) => { const hh = Math.max(2, b * cv.height); g.fillRect(i * 4, (cv.height - hh) / 2, 2.5, hh); });
        requestAnimationFrame(tick);
      };
      tick();
    } catch (e) { /* no analyser: fine */ }
  }
  function releaseMic() {
    clearInterval(R.timer);
    if (R.stream) R.stream.getTracks().forEach((t) => t.stop());
    if (R.ctx) R.ctx.close().catch(() => {});
    R.stream = null; R.ctx = null;
  }
  function stopRec() { if (R.rec && R.rec.state !== "inactive") R.rec.stop(); releaseMic(); }
  function onRecStop() {
    if (R.discard) { R.discard = false; composerMode("write"); if (tg && tg.disableClosingConfirmation) tg.disableClosingConfirmation(); return; }
    const type = ((R.rec && R.rec.mimeType) || "audio/webm").split(";")[0];
    R.blob = new Blob(R.chunks, { type });
    if (Date.now() - R.t0 < 1500 || R.blob.size < 2000) { toast("Слишком коротко — скажи хотя бы одну фразу"); composerMode("write"); return; }
    const box = $("#rev-player"); box.innerHTML = ""; box.append(player(URL.createObjectURL(R.blob)));
    composerMode("review");
  }
  $("#rec-stop").onclick = () => stopRec();
  $("#rec-cancel").onclick = () => { R.discard = true; stopRec(); };
  $("#rev-redo").onclick = () => { R.blob = null; composerMode("write"); $("#mic").click(); };
  $("#rev-send").onclick = async () => {
    if (!R.blob) return;
    const blob = R.blob; R.blob = null;
    composerMode("write");
    if (tg && tg.disableClosingConfirmation) tg.disableClosingConfirmation();
    try {
      const r = await api("/api/voice", { method: "POST", headers: { "Content-Type": blob.type || "audio/webm" }, body: blob });
      if (r.queued) toast("Бот ещё отвечает — запись в очереди, обработаю следом");
      S.busy = true; S.since = Date.now() / 1000; renderBusy("typing"); poll();
    } catch (e) { R.blob = blob; composerMode("review"); toast("Не удалось отправить — попробуй ещё раз"); }
  };
  document.addEventListener("visibilitychange", () => { if (document.hidden && R.rec && R.rec.state === "recording") stopRec(); });
  function micFallback() {
    toast("Микрофон в приложении недоступен. Запиши голосовое в чате бота — оно попадёт в это же занятие.", 5000);
    popup({ title: "Микрофон недоступен", message: "Открыть чат, чтобы записать голосовое?", buttons: [{ id: "chat", type: "default", text: "Открыть чат" }, { type: "cancel" }] },
      (id) => { if (id === "chat" && tg) tg.close(); });
  }

  // ---------------- progress ----------------
  const CAT_RU = { articles: "Артикли", tense: "Времена", preposition: "Предлоги", collocation: "Сочетания слов", word_order: "Порядок слов",
    word_form: "Форма слова", word_choice: "Выбор слова", agreement: "Согласование", conditional: "Условные", passive: "Пассив",
    gerund_infinitive: "Герундий / инфинитив", phrasal_verb: "Фразовые глаголы", linking: "Связки", register: "Стиль", coherence: "Связность",
    numbers: "Числа", spelling: "Орфография", punctuation: "Пунктуация", pronunciation_suspect: "Произношение", fluency: "Беглость", other: "Другое" };
  function niceRange(vals, target, pct) {
    if (pct) return [0, 100, 25];
    const all = vals.concat(target != null ? [target] : []);
    let lo = Math.min(...all), hi = Math.max(...all);
    const raw = Math.max((hi - lo) / 3, 1);
    const step = [1, 2, 5, 10, 20, 25, 50, 100].find((s) => s >= raw) || 100;
    lo = Math.max(0, Math.floor((lo - step * 0.5) / step) * step); hi = Math.ceil((hi + step * 0.5) / step) * step;
    return [lo, hi, step];
  }
  function emptyCard(title, sub, btnText, fn) {
    const c = el("div", "empty-card", `<div class="ic-wrap">${icon("chart")}</div><div><b>${esc(title)}</b><span>${esc(sub)}</span></div>`);
    if (btnText) { const b = el("button", "chip", esc(btnText)); b.onclick = fn; c.append(b); }
    return c;
  }
  function chart(title, unit, pts, target, opts = {}) {
    const vals = pts.map((p) => p.v).filter((v) => v != null);
    if (!opts.bar && vals.length < 3) return emptyCard(title, vals.length ? `Пока ${vals.length} ${vals.length === 1 ? "точка" : "точки"} — график появится после 3` : "Пока нет данных", opts.cta, opts.ctaFn);
    const box = el("div", "chart");
    const last = [...pts].reverse().find((p) => p.v != null);
    box.append(el("div", "head", `<b>${title}</b><span>${last ? last.v + unit : "—"}${target != null ? " · цель " + target + unit : ""}</span>`));
    const W = 340, H = 170, L = 34, R = 8, T = 10, Bm = 24;
    let lo, hi, step;
    if (opts.bar) { lo = 0; const mx = Math.max(1, ...vals, ...(opts.stack || []).map((p) => p.v || 0), target || 0); step = [1, 2, 5, 10, 15, 20, 30, 60].find((s) => s * 3 >= mx) || 60; hi = step * 3; }
    else [lo, hi, step] = niceRange(vals, target, opts.pct);
    const x = (i) => L + (W - L - R) * (i + 0.5) / pts.length;
    const y = (v) => T + (H - T - Bm) * (1 - (Math.min(Math.max(v, lo), hi) - lo) / (hi - lo || 1));
    let s = `<svg viewBox="0 0 ${W} ${H}">`;
    for (let v = lo; v <= hi + 1e-9; v += step) s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#2a2f38" stroke-width="1"/><text x="${L - 6}" y="${y(v) + 4}" fill="#8f9198" font-size="11" text-anchor="end">${Math.round(v)}</text>`;
    if (target != null) s += `<line x1="${L}" x2="${W - R}" y1="${y(target)}" y2="${y(target)}" stroke="#c3c2b7" stroke-dasharray="5 4" stroke-width="1.2" opacity=".7"/>`;
    if (opts.bar) {
      const bw = (W - L - R) / pts.length * 0.62;
      pts.forEach((p, i) => {
        if (p.v) s += `<rect x="${x(i) - bw / 2}" y="${y(p.v)}" width="${bw}" height="${H - Bm - y(p.v)}" rx="2" fill="${opts.stack ? "#3a4250" : "#4f97f0"}"/>`;
        const sv = opts.stack && opts.stack[i] && opts.stack[i].v;
        if (sv) s += `<rect x="${x(i) - bw / 2}" y="${y(sv)}" width="${bw}" height="${H - Bm - y(sv)}" rx="2" fill="#4f97f0"/>`;
      });
    } else {
      let seg = [];
      const flush = () => { if (seg.length > 1) s += `<polyline points="${seg.map((q) => q.join(",")).join(" ")}" fill="none" stroke="#4f97f0" stroke-width="2.2" stroke-linejoin="round"/>`; seg = []; };
      pts.forEach((p, i) => { if (p.v != null) seg.push([x(i), y(p.v)]); else if (!opts.joinGaps) flush(); });
      flush();
      if (opts.joinGaps) { const all = pts.map((p, i) => (p.v != null ? [x(i), y(p.v)] : null)).filter(Boolean); if (all.length > 1) s += `<polyline points="${all.map((q) => q.join(",")).join(" ")}" fill="none" stroke="#4f97f0" stroke-width="2.2" stroke-linejoin="round" opacity=".9"/>`; }
      const ps = pts.map((p, i) => (p.v != null ? [x(i), y(p.v)] : null)).filter(Boolean);
      ps.forEach((q, i) => { s += `<circle cx="${q[0]}" cy="${q[1]}" r="${i === ps.length - 1 ? 5 : 3.5}" fill="#4f97f0" stroke="#181b21" stroke-width="2"/>`; });
    }
    [0, Math.floor((pts.length - 1) / 2), pts.length - 1].forEach((i) => { s += `<text x="${x(i)}" y="${H - 6}" fill="#c3c2b7" font-size="11" text-anchor="middle">${pts[i].d.slice(8, 10)}.${pts[i].d.slice(5, 7)}</text>`; });
    s += "</svg>";
    const wrap = el("div", null, s);
    const tip = el("div", "tip hidden");
    wrap.onclick = (ev) => {
      const r = wrap.getBoundingClientRect(); const fx = (ev.clientX - r.left) / r.width * W;
      const i = Math.max(0, Math.min(pts.length - 1, Math.round((fx - L) / ((W - L - R) / pts.length) - 0.5)));
      const p = pts[i];
      tip.textContent = `${p.d.slice(8, 10)}.${p.d.slice(5, 7)}: ${p.v == null ? "нет данных" : p.v + unit}${opts.stack && opts.stack[i] && opts.stack[i].v ? ` (голосом ${opts.stack[i].v})` : ""}`;
      tip.classList.remove("hidden");
      tip.style.left = Math.max(4, Math.min(r.width - 150, (x(i) / W) * r.width - 40)) + "px";
    };
    box.append(wrap, tip);
    if (opts.legend) box.append(el("div", "legend", opts.legend));
    return box;
  }
  function kpi(label, unit, pts, target) {
    const v = pts.filter((p) => p.v != null);
    const b = v.length ? v[v.length - 1].v : null, a = v.length > 1 ? v[0].v : null;
    const w = b == null || !target ? 0 : Math.min(100, 100 * b / target);
    const d = a != null && b != null ? b - a : null;
    return `<div class="kpi"><div class="k">${label}</div><div class="v">${b == null ? "—" : b}<small>${b == null ? "" : unit}${target ? " / " + target + unit : ""}</small></div>
      <div class="bar"><i class="${b != null && b >= target ? "met" : ""}" style="width:${w}%"></i></div>
      <div class="d">${b == null ? "ещё не было" : d == null ? "первое значение " + v[0].d.slice(8, 10) + "." + v[0].d.slice(5, 7) : (d > 0 ? "▲ +" : d < 0 ? "▼ " : "= ") + d + unit + " за 30 дней"}</div></div>`;
  }
  async function loadProgress() {
    const scr = $("#screen-progress");
    if (!scr.children.length) scr.innerHTML = '<div class="skel" style="height:150px"></div><div class="skel" style="height:190px;margin-top:12px"></div>';
    let p;
    try { p = await api("/api/progress"); banner(false); }
    catch (e) { if (e.message === "auth") return fatal("auth"); banner(true, "Нет связи с ботом на ПК · повторяю…"); return; }
    scr.innerHTML = "";

    scr.append(el("h2", null, "Ты сейчас"));
    const latest = p.probes[0], first = p.first_probe;
    if (latest && first && latest.date !== first.date) {
      const ba = el("div", "card");
      const cols = el("div", "ba");
      const col = (lbl, r) => { const c = el("div", "col", `<span>${lbl} · ${r.date.slice(8, 10)}.${r.date.slice(5, 7)}</span><b>${r.wpm} wpm · ${r.error_free_pct == null ? "—" : r.error_free_pct + "%"}</b>`); if (r.url) c.append(player(r.url)); return c; };
      cols.append(col("Было", first), col("Сейчас", latest));
      ba.append(el("div", "muted", "Послушай себя: первый замер и последний"), cols);
      cols.style.marginTop = "8px";
      scr.append(ba);
    } else scr.append(emptyCard("Сравнение «до / после»", latest ? "Нужен ещё один замер в другой день" : "Сделай первый замер речи — 1 минута", "Замер", () => cmd("/probe")));

    const ws = p.week_stats || {};
    scr.append(el("div", "kpis", kpi("Темп речи", " wpm", p.series.wpm, p.goals.wpm) + kpi("Устная точность", "%", p.series.ef, p.goals.ef) +
      kpi("Письменная точность", "%", p.series.efw, p.goals.efw) + kpi("Карточки", "%", p.series.acc, p.goals.acc)));
    const st3 = el("div", "stats3", `<div class="stat"><b>${ws.words || 0}</b><span>слов за неделю</span></div><div class="stat"><b>${ws.voice_days || 0}/7</b><span>дней с голосом</span></div><div class="stat"><b>${ws.longest_turn_s ? ws.longest_turn_s + " с" : "—"}</b><span>длинная реплика</span></div>`);
    scr.append(st3);

    scr.append(el("h2", null, "30 дней · пунктир — цель"));
    scr.append(chart("Темп речи (замер)", " wpm", p.series.wpm, p.goals.wpm, { joinGaps: true, cta: "Замер", ctaFn: () => cmd("/probe") }));
    scr.append(chart("Устная точность", "%", p.series.ef, p.goals.ef, { pct: true, joinGaps: true }));
    scr.append(chart("Письменная точность", "%", p.series.efw, p.goals.efw, { pct: true, joinGaps: true }));
    scr.append(chart("Карточки: точность", "%", p.series.acc, p.goals.acc, { pct: true, joinGaps: true, cta: "Карточки", ctaFn: () => cmd("/cards") }));
    scr.append(chart("Аудирование", "%", p.series.lis, null, { pct: true, joinGaps: true, cta: "Аудирование", ctaFn: () => cmd("/listen") }));
    scr.append(chart("Минут в день", " мин", p.series.minutes, p.goals.minutes, { bar: true, stack: p.series.voice_minutes,
      legend: '<span><i style="background:#4f97f0"></i>голосом</span><span><i style="background:#3a4250"></i>всего</span>' }));

    scr.append(el("h2", null, "Готовность к собеседованию"));
    const board = el("div", "card list");
    const SL = { new: "не начат", once: "был 1 раз", practised: "отработан", fluent: "уверенно" };
    p.board.forEach((q) => { const r = el("div", "li", `<div class="nm">${esc(q.title)}</div><div class="pc st-${q.status}">${SL[q.status]}</div>`); r.onclick = () => cmd("/interview"); board.append(r); });
    scr.append(board);

    if (p.topics.length) {
      scr.append(el("h2", null, "Темы · последний мини-тест"));
      const c = el("div", "card list");
      p.topics.forEach((t) => {
        const d = t.prev == null ? "" : t.pct > t.prev ? " ▲" : t.pct < t.prev ? " ▼" : " =";
        c.append(el("div", "li", `<div class="nm">${esc(t.topic)}</div><div class="meter"><i style="width:${t.pct}%"></i></div><div class="pc">${t.pct}%${d}</div>`));
      });
      scr.append(c);
    }
    if (p.errors.length) {
      scr.append(el("h2", null, "Частые ошибки · нажми, чтобы потренировать"));
      const c = el("div", "card list");
      p.errors.forEach(([k, n]) => { const r = el("div", "li", `<div class="nm">${esc(CAT_RU[k] || k)}</div><div class="pc">${n}×</div><div class="go">Тренировать ›</div>`); r.onclick = () => cmd("/drill", k); c.append(r); });
      scr.append(c);
    }
    scr.append(el("h2", null, `Мой словарь · ${p.phrases.length}`));
    if (p.phrases.length) {
      const c = el("div", "card list");
      const LV = { new: ["новая", "st-new"], hard: ["трудно", "st-once"], learning: ["учу", "st-practised"], fluent: ["знаю", "st-fluent"] };
      p.phrases.slice(0, 30).forEach((x) => c.append(el("div", "li", `<div class="nm"><b style="font-weight:600">${esc(x.phrase)}</b><br><span class="muted" style="font-size:12.5px">${esc(x.meaning)}</span></div><div class="pc ${LV[x.level][1]}">${LV[x.level][0]}</div>`)));
      scr.append(c);
    }
    const addb = el("button", "btn ghost", "📌 Добавить слово или фразу"); addb.style.marginTop = "8px"; addb.onclick = () => cmd("/learn"); scr.append(addb);
    scr.append(el("h2", null, "Повторы на 7 дней"));
    scr.append(chart("Карточек к повтору", "", p.forecast, null, { bar: true }));
    if (p.probes.length > 1) {
      scr.append(el("h2", null, "Все замеры"));
      const c = el("div", "card");
      p.probes.slice(0, 14).forEach((r) => {
        const row = el("div", "probe", `<div class="ph"><b>${r.date.slice(8, 10)}.${r.date.slice(5, 7)}</b><span>${r.wpm} wpm · ${r.error_free_pct == null ? "—" : r.error_free_pct + "%"}</span></div><div class="ph"><span>${esc(r.topic)}</span></div>`);
        if (r.url) row.append(player(r.url));
        c.append(row);
      });
      scr.append(c);
    }
    scr.append(el("h2", null, "Уровень (placement)"));
    const names = { grammar_vocab: "Грамматика", reading: "Чтение", writing: "Письмо", speaking: "Речь" };
    scr.append(el("div", "bands", Object.keys(names).map((k) => `<div class="band"><div class="k">${names[k]}</div><div class="v">${esc(p.bands[k] || "—")}</div></div>`).join("")));
    scr.append(el("div", "cap", `Для собеседований: ${esc(p.interview_level || "—")} · карточек ${p.cards.total}, выучено ${p.cards.mature}, полезных фраз ${p.cards.chunks}${p.cards.leech ? ", упрямых " + p.cards.leech : ""}`));
  }

  // ---------------- boot ----------------
  function fatal(kind) {
    const msg = kind === "auth" ? "Нет доступа. Открой приложение кнопкой «Тренер» в чате бота."
      : "Приложение открыто не из бота. Открой его кнопкой «Тренер» в чате бота.";
    document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === "screen-home"));
    $("#screen-home").innerHTML = `<div class="err-box"><b>Не подключено</b>${esc(msg)}</div>`;
    setMain(null);
  }
  if (!API) { fatal("noapi"); return; }
  (async () => {
    await loadHome();
    await poll();
    if (S.active && S.active.mode) { S.showHistory = true; show("session"); }
    else if (store.get("tab") === "progress") show("progress");
  })();
})();
