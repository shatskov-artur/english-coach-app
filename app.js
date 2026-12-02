/* English Coach Mini App. A screen for the bot on the user's PC: every action goes to the bot's local API
   (through a Cloudflare tunnel); the bot runs the same engine as in the chat and answers into a feed. */
(() => {
  "use strict";
  const tg = window.Telegram && window.Telegram.WebApp;
  const qs = new URLSearchParams(location.search);
  const API = (qs.get("api") || "").replace(/\/+$/, "");
  const INIT = tg ? tg.initData : "";
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const haptic = (k, v) => { try { tg && tg.HapticFeedback && tg.HapticFeedback[k](v); } catch (e) { /* not in Telegram */ } };

  const S = { tab: "home", rev: 0, items: new Map(), busy: false, active: {}, home: null, pollT: null, lastSeen: 0 };

  if (tg) {
    tg.ready(); tg.expand();
    try { tg.setHeaderColor("#0f1115"); tg.setBackgroundColor("#0f1115"); tg.setBottomBarColor && tg.setBottomBarColor("#181b21"); } catch (e) { /* old client */ }
    try { tg.disableVerticalSwipes && tg.disableVerticalSwipes(); } catch (e) { /* old client */ }
    tg.BackButton.onClick(() => show("home"));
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

  async function act(body, toSession = true) {
    if (S.busy) { toast("Подожди, бот ещё отвечает…"); return false; }
    haptic("impactOccurred", "light");
    try {
      const r = await post("/api/act", body);
      if (r.status === 409) { toast("Подожди, бот ещё отвечает…"); return false; }
      S.busy = true; renderBusy("typing");
      if (toSession) show("session");
      poll(true);
      return true;
    } catch (e) { toast(e.message === "auth" ? "Нет доступа: открой приложение кнопкой «Тренер» в боте" : "Бот недоступен: " + e.message); return false; }
  }
  const cmd = (c, arg) => act({ kind: "cmd", cmd: c, arg: arg || "" });

  // ---------------- navigation ----------------
  function show(tab) {
    S.tab = tab;
    document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === "screen-" + tab));
    document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    if (tg) tab === "home" ? tg.BackButton.hide() : tg.BackButton.show();
    if (tab === "home") loadHome();
    if (tab === "progress") loadProgress();
    if (tab === "session") { $("#live-dot").classList.add("hidden"); scrollFeed(true); }
  }
  document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => { haptic("selectionChanged"); show(b.dataset.tab); }));

  // ---------------- home ----------------
  const fmtGoal = { wpm: (v) => v + " wpm", acc: (v) => v + "%", ef: (v) => v + "%" };
  async function loadHome() {
    let h;
    try { h = await api("/api/home"); } catch (e) { return fatal(e); }
    S.home = h; S.active = h.active || {};
    const scr = $("#screen-home"); scr.innerHTML = "";
    const pct = Math.min(1, (h.minutes_today || 0) / (h.goals.minutes || 45));
    const C = 2 * Math.PI * 40;
    const hero = el("div", "card hero", `
      <div class="ring"><svg width="92" height="92"><circle cx="46" cy="46" r="40" stroke="var(--surface2)" stroke-width="9" fill="none"/>
        <circle cx="46" cy="46" r="40" stroke="var(--accent)" stroke-width="9" fill="none" stroke-linecap="round"
          stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}"/></svg>
        <div class="lbl"><b>${h.minutes_today || 0}</b><small>из ${h.goals.minutes} мин</small></div></div>
      <div class="streak"><div class="n"><span class="fire">🔥</span> ${h.streak}</div>
        <div class="sub">${h.streak ? "дней подряд — не прерывай" : "начни серию сегодня"}</div>
        <div class="sub">🃏 ${h.due} к повтору · завтра ${h.due_tomorrow}</div></div>`);
    scr.append(hero);

    const a = h.active || {};
    const cta = el("button", "cta");
    if (a.mode) { cta.innerHTML = `▶ Продолжить: ${esc(a.label)}`; cta.onclick = () => show("session"); }
    else if (!h.steps.lesson) { cta.innerHTML = `📚 Урок дня <small>45–60 мин</small>`; cta.onclick = () => cmd("/lesson"); }
    else { cta.innerHTML = `⚡ Ещё 3 минуты <small>замер + 3 карточки</small>`; cta.onclick = () => cmd("/quick"); }
    scr.append(cta);

    scr.append(el("h2", null, "Сегодня"));
    const steps = el("div", "steps");
    const step = (ic, title, sub, done, fn) => {
      const b = el("button", "step" + (done ? " done" : ""), `<div class="ic">${ic}</div><div class="tx"><b>${esc(title)}</b><span>${esc(sub)}</span></div><div class="st">${done ? "✅" : "›"}</div>`);
      b.onclick = fn; steps.append(b);
    };
    step("🎤", "Замер речи · 1 мин", h.probe.topic, h.probe.done, () => cmd("/probe"));
    step("🃏", "Карточки", h.due ? `${h.due} к повтору` : "на сегодня всё повторено", h.steps.cards, () => cmd("/cards"));
    step("📚", "Урок с тьютором", h.plan.focus || "говорение, упражнения, письмо", h.steps.lesson, () => cmd("/lesson"));
    if (h.quiz_due || h.steps.quiz) step("🧪", "Мини-тест недели", "темы прошлых ошибок вперемешку", h.steps.quiz, () => cmd("/quiz"));
    scr.append(steps);

    scr.append(el("h2", null, "Быстрый старт"));
    const grid = el("div", "grid");
    [["⚡", "3 минуты", "/quick"], ["🎙", "Говорение", "/speak"], ["🎯", "Интервью", "/interview"], ["🎧", "Аудирование", "/listen"],
     ["✍️", "Письмо", "/write"], ["🃏", "Карточки", "/cards"], ["🧪", "Тест", "/quiz"], ["🎤", "Замер", "/probe"]]
      .forEach(([ic, t, c]) => { const b = el("button", "tile", `<span>${ic}</span>${t}`); b.onclick = () => cmd(c); grid.append(b); });
    scr.append(grid);

    scr.append(el("h2", null, "Цели дня"));
    const goals = el("div", "card goals");
    [["Темп речи", "wpm"], ["Карточки", "acc"], ["Без ошибок", "ef"]].forEach(([k, key]) => {
      const v = h.values[key], g = h.goals[key];
      const w = v == null ? 0 : Math.min(100, 100 * v / g);
      goals.append(el("div", "row", `<div class="k">${k}</div><div class="bar"><i style="width:${w}%"></i></div>
        <div class="v ${v != null && v >= g ? "met" : ""}">${v == null ? "—" : fmtGoal[key](v)} / ${fmtGoal[key](g)}</div>`));
    });
    scr.append(goals);

    scr.append(el("h2", null, "12 недель"));
    const heat = el("div", "card");
    const grid2 = el("div", "heat");
    const first = new Date(h.heat[0].d + "T00:00:00");
    const pad = (first.getDay() + 6) % 7;                    // Monday-first columns
    for (let i = 0; i < pad; i++) grid2.append(el("i", null));
    h.heat.forEach((d) => {
      const lv = d.m >= 45 ? 3 : d.m >= 20 ? 2 : d.m > 0 ? 1 : 0;
      const c = el("i", (lv ? "l" + lv : "") + (d.d === h.today ? " today" : ""));
      c.title = `${d.d}: ${d.m} мин`; grid2.append(c);
    });
    heat.append(grid2, el("div", "heat-legend", "<span>12 недель назад</span><span>сегодня</span>"));
    scr.append(heat);
  }

  // ---------------- session feed ----------------
  const ALLOWED = { B: "b", STRONG: "b", I: "i", EM: "i", U: "u", INS: "u", S: "s", STRIKE: "s", DEL: "s", CODE: "code", PRE: "code", BR: "br" };
  function sanitize(html) {
    const tpl = document.createElement("template");
    tpl.innerHTML = html;
    const walk = (node, out) => {
      node.childNodes.forEach((n) => {
        if (n.nodeType === 3) { out.append(document.createTextNode(n.textContent)); return; }
        if (n.nodeType !== 1) return;
        const t = n.tagName;
        let e;
        if (t === "BLOCKQUOTE") {
          e = el("blockquote", n.hasAttribute("expandable") ? "exp closed" : null);
          if (n.hasAttribute("expandable")) e.addEventListener("click", () => e.classList.remove("closed"));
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

  function player(url, caption) {
    const box = el("div");
    const p = el("div", "player");
    const audio = new Audio(); audio.preload = "metadata"; audio.src = mediaURL(url);
    const pp = el("button", "pp", "▶"), track = el("div", "track", "<i></i>"), t = el("span", "t", "0:00");
    const speeds = [1, 0.85, 0.7]; let si = 0;
    const sp = el("button", "sp", "1×");
    const fmt = (s) => isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00";
    pp.onclick = () => {
      if (audio.paused) { stopOthers(audio); audio.play().catch(() => toast("Не удалось воспроизвести аудио")); }
      else audio.pause();
    };
    sp.onclick = () => { si = (si + 1) % speeds.length; audio.playbackRate = speeds[si]; sp.textContent = speeds[si] + "×"; };
    audio.onplay = () => { pp.textContent = "❚❚"; };
    audio.onpause = audio.onended = () => { pp.textContent = "▶"; };
    audio.ontimeupdate = () => { track.firstChild.style.width = (100 * audio.currentTime / (audio.duration || 1)) + "%"; t.textContent = fmt(audio.currentTime); };
    audio.onloadedmetadata = () => { t.textContent = fmt(audio.duration); };
    track.onclick = (ev) => { const r = track.getBoundingClientRect(); if (audio.duration) audio.currentTime = audio.duration * (ev.clientX - r.left) / r.width; };
    PLAYERS.add(audio);
    p.append(pp, track, t, sp); box.append(p);
    if (caption) box.append(el("div", "cap", esc(caption)));
    return box;
  }
  const PLAYERS = new Set();
  const stopOthers = (a) => PLAYERS.forEach((x) => { if (x !== a) x.pause(); });

  function renderItem(it) {
    let node;
    if (it.kind === "divider") node = el("div", "divider", esc(it.text));
    else if (it.kind === "user") node = el("div", "me", esc(it.text));
    else if (it.kind === "tap") node = el("div", "tap", esc(it.text));
    else if (it.kind === "user_voice") { node = el("div", "me"); node.append(player(it.url)); }
    else if (it.kind === "voice") { node = el("div", "msg"); node.append(player(it.url, it.caption)); }
    else if (it.kind === "photo") { node = el("div", "photo"); const im = el("img"); im.src = mediaURL(it.url); node.append(im); }
    else {
      node = el("div", "wrap");
      node.style.display = "contents";
      const m = el("div", "msg"); m.append(sanitize(it.html || "")); node.append(m);
      if (it.buttons && it.buttons.length) {
        const bs = el("div", "btns");
        it.buttons.forEach((row) => {
          const r = el("div", "r");
          row.forEach((b) => {
            const btn = el("button", /Дальше|Итог|Урок дня/.test(b.text) ? "primary" : null, esc(b.text));
            btn.onclick = async () => {
              bs.querySelectorAll("button").forEach((x) => (x.disabled = true));
              const ok = await act({ kind: "cb", data: b.data, id: it.id, label: b.text }, false);
              if (!ok) bs.querySelectorAll("button").forEach((x) => (x.disabled = false));
            };
            r.append(btn);
          });
          bs.append(r);
        });
        node.append(bs);
      }
    }
    node.dataset.id = it.id;
    return node;
  }

  function scrollFeed(force) {
    const f = $("#feed");
    if (force || f.scrollHeight - f.scrollTop - f.clientHeight < 160) requestAnimationFrame(() => { f.scrollTop = f.scrollHeight; });
  }

  function renderEmpty() {
    const f = $("#feed");
    if (S.items.size) return;
    f.innerHTML = "";
    const e = el("div", "empty", "Здесь идёт занятие: карточки, замер, урок с тьютором.<br>Отвечай текстом или голосом 🎙");
    const b = el("button", "cta", "📚 Начать урок дня"); b.onclick = () => cmd("/lesson");
    e.append(b); f.append(e);
  }

  const ACTION = { typing: "думает…", record_voice: "записывает аудио…", upload_photo: "рисует график…" };
  function renderBusy(action) {
    $("#typing").classList.toggle("hidden", !S.busy);
    $("#typing-label").textContent = ACTION[action] || "думает…";
    $("#mic").disabled = S.busy; $("#send").disabled = S.busy;
  }
  function renderHead() {
    const a = S.active || {};
    $("#sess-title").textContent = a.label ? a.label + (a.pos ? ` · ${Math.min(a.pos[0] + 1, a.pos[1])}/${a.pos[1]}` : "") : "Занятие";
    $("#btn-end").classList.toggle("hidden", !a.mode);
    $("#live-dot").classList.toggle("hidden", !a.mode || S.tab === "session");
  }

  async function poll(soon) {
    clearTimeout(S.pollT);
    try {
      const r = await api("/api/feed?rev=" + S.rev);
      const f = $("#feed");
      if (r.items.length && !S.items.size) f.innerHTML = "";
      let fresh = false;
      r.items.forEach((it) => {
        const old = f.querySelector(`[data-id="${it.id}"]`);
        const node = renderItem(it);
        if (old) old.replaceWith(node); else { f.append(node); fresh = true; }
        if (!S.items.has(it.id) && it.kind === "msg") {
          if (/^✅/.test(it.html || "")) haptic("notificationOccurred", "success");
          else if (/^❌/.test(it.html || "")) haptic("notificationOccurred", "error");
        }
        S.items.set(it.id, it);
      });
      S.rev = r.rev; S.busy = r.busy; S.active = r.active || {};
      renderBusy(r.action); renderHead(); renderEmpty();
      if (fresh) scrollFeed(S.tab === "session");
      if (fresh && S.tab !== "session" && r.items.some((i) => i.kind !== "user" && i.kind !== "tap")) $("#live-dot").classList.remove("hidden");
    } catch (e) {
      if (e.message === "auth") return fatal(e);
    }
    S.pollT = setTimeout(poll, S.busy ? 900 : S.tab === "session" ? 2500 : 6000);
  }

  // composer
  const input = $("#input");
  input.addEventListener("input", () => {
    input.style.height = "auto"; input.style.height = Math.min(120, input.scrollHeight) + "px";
    const has = input.value.trim().length > 0;
    $("#send").classList.toggle("hidden", !has); $("#mic").classList.toggle("hidden", has);
  });
  $("#send").onclick = async () => {
    const text = input.value.trim(); if (!text) return;
    if (await act({ kind: "text", text })) { input.value = ""; input.dispatchEvent(new Event("input")); }
  };
  $("#btn-end").onclick = () => cmd("/end");

  // ---------------- voice recording ----------------
  const R = { rec: null, chunks: [], t0: 0, timer: null, stream: null, ctx: null, cancel: false };
  function pickMime() {
    const c = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    return (window.MediaRecorder && c.find((m) => MediaRecorder.isTypeSupported(m))) || "";
  }
  $("#mic").onclick = async () => {
    if (S.busy) return toast("Подожди, бот ещё отвечает…");
    if (!navigator.mediaDevices || !window.MediaRecorder) return micFallback();
    try { R.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { return micFallback(); }
    stopOthers(null);
    const mime = pickMime();
    R.rec = new MediaRecorder(R.stream, mime ? { mimeType: mime } : undefined);
    R.chunks = []; R.cancel = false;
    R.rec.ondataavailable = (e) => e.data.size && R.chunks.push(e.data);
    R.rec.onstop = uploadVoice;
    R.rec.start(250);
    R.t0 = Date.now();
    $("#write").classList.add("hidden"); $("#rec").classList.remove("hidden");
    haptic("impactOccurred", "medium");
    R.timer = setInterval(() => { const s = Math.floor((Date.now() - R.t0) / 1000); $("#rec-time").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }, 250);
    drawWave();
  };
  function drawWave() {
    try {
      R.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const an = R.ctx.createAnalyser(); an.fftSize = 256;
      R.ctx.createMediaStreamSource(R.stream).connect(an);
      const cv = $("#rec-wave"), g = cv.getContext("2d"), data = new Uint8Array(an.frequencyBinCount), bars = [];
      const tick = () => {
        if (!R.rec || R.rec.state !== "recording") return;
        an.getByteTimeDomainData(data);
        let peak = 0; data.forEach((v) => (peak = Math.max(peak, Math.abs(v - 128))));
        bars.push(peak / 128); if (bars.length > 50) bars.shift();
        g.clearRect(0, 0, cv.width, cv.height); g.fillStyle = "#3987e5";
        bars.forEach((b, i) => { const h = Math.max(2, b * cv.height); g.fillRect(i * 4, (cv.height - h) / 2, 2.5, h); });
        requestAnimationFrame(tick);
      };
      tick();
    } catch (e) { /* no analyser: fine */ }
  }
  function stopRec(cancel) {
    R.cancel = cancel; clearInterval(R.timer);
    if (R.rec && R.rec.state !== "inactive") R.rec.stop();
    if (R.stream) R.stream.getTracks().forEach((t) => t.stop());
    if (R.ctx) R.ctx.close().catch(() => {});
    $("#rec").classList.add("hidden"); $("#write").classList.remove("hidden");
  }
  $("#rec-send").onclick = () => stopRec(false);
  $("#rec-cancel").onclick = () => stopRec(true);
  async function uploadVoice() {
    if (R.cancel || !R.chunks.length) return;
    const type = (R.rec.mimeType || "audio/webm").split(";")[0];
    const blob = new Blob(R.chunks, { type });
    if (Date.now() - R.t0 < 1200) return toast("Слишком коротко — зажми запись подольше");
    try {
      const r = await api("/api/voice", { method: "POST", headers: { "Content-Type": type }, body: blob });
      if (r.status === 409) return toast("Подожди, бот ещё отвечает…");
      S.busy = true; renderBusy("typing"); poll(true);
    } catch (e) { toast("Не удалось отправить запись: " + e.message); }
  }
  function micFallback() {
    toast("Микрофон в приложении недоступен. Запиши голосовое прямо в чате бота — оно попадёт в это же занятие.", 5000);
    if (tg && tg.showConfirm) tg.showConfirm("Открыть чат, чтобы записать голосовое?", (ok) => ok && tg.close());
  }

  // ---------------- progress ----------------
  function lineChart(title, unit, pts, target, opts = {}) {
    const box = el("div", "chart");
    const last = [...pts].reverse().find((p) => p.v != null);
    box.append(el("div", "head", `<b>${title}</b><span>${last ? last.v + unit : "—"}${target != null ? " · цель " + target + unit : ""}</span>`));
    const W = 340, H = 150, L = 30, R = 6, T = 8, Bm = 20;
    const vals = pts.map((p) => p.v).filter((v) => v != null);
    const tip = el("div", "tip", vals.length ? "Нажми на график — значение по дню" : "пока нет данных");
    let lo, hi;
    if (opts.bar || !vals.length) { lo = 0; hi = Math.max(1, ...vals, target || 0) * 1.15; }
    else { const all = vals.concat(target != null ? [target] : []); lo = Math.min(...all); hi = Math.max(...all); const pad = Math.max((hi - lo) * 0.2, 5); lo = Math.max(0, lo - pad); hi += pad; }
    if (opts.max) hi = Math.min(hi, opts.max);
    const x = (i) => L + (W - L - R) * (i + 0.5) / pts.length;
    const y = (v) => T + (H - T - Bm) * (1 - (Math.min(Math.max(v, lo), hi) - lo) / (hi - lo || 1));
    let s = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">`;
    [0, 0.5, 1].forEach((f) => { const yy = T + (H - T - Bm) * (1 - f); s += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="#2a2f38" stroke-width="1"/><text x="${L - 4}" y="${yy + 3}" fill="#8b8d94" font-size="9" text-anchor="end">${Math.round(lo + (hi - lo) * f)}</text>`; });
    if (target != null) s += `<line x1="${L}" x2="${W - R}" y1="${y(target)}" y2="${y(target)}" stroke="#8b8d94" stroke-dasharray="5 4" stroke-width="1.2"/>`;
    if (opts.bar) {
      const bw = (W - L - R) / pts.length * 0.62;
      pts.forEach((p, i) => { if (p.v) s += `<rect x="${x(i) - bw / 2}" y="${y(p.v)}" width="${bw}" height="${H - Bm - y(p.v)}" rx="2" fill="#3987e5"/>`; });
    } else {
      const ps = pts.map((p, i) => (p.v != null ? [x(i), y(p.v)] : null)).filter(Boolean);
      if (ps.length > 1) s += `<polyline points="${ps.map((q) => q.join(",")).join(" ")}" fill="none" stroke="#3987e5" stroke-width="2" stroke-linejoin="round"/>`;
      ps.forEach((q, i) => { s += `<circle cx="${q[0]}" cy="${q[1]}" r="${i === ps.length - 1 ? 4.5 : 3}" fill="#3987e5" stroke="#181b21" stroke-width="2"/>`; });
    }
    [0, Math.floor(pts.length / 2), pts.length - 1].forEach((i) => { s += `<text x="${x(i)}" y="${H - 5}" fill="#c3c2b7" font-size="9" text-anchor="middle">${pts[i].d.slice(8, 10)}.${pts[i].d.slice(5, 7)}</text>`; });
    s += "</svg>";
    const wrap = el("div", null, s);
    wrap.onclick = (ev) => {
      const r = wrap.getBoundingClientRect(); const fx = (ev.clientX - r.left) / r.width * W;
      const i = Math.max(0, Math.min(pts.length - 1, Math.round((fx - L) / ((W - L - R) / pts.length) - 0.5)));
      const p = pts[i]; tip.textContent = `${p.d.slice(8, 10)}.${p.d.slice(5, 7)}: ${p.v == null ? "нет данных" : p.v + unit}`;
    };
    box.append(wrap, tip);
    return box;
  }

  async function loadProgress() {
    let p;
    try { p = await api("/api/progress"); } catch (e) { return fatal(e); }
    const scr = $("#screen-progress"); scr.innerHTML = "";
    const lastOf = (k) => { const v = p.series[k].filter((x) => x.v != null); return v.length ? v[v.length - 1].v : null; };
    const firstOf = (k) => { const v = p.series[k].filter((x) => x.v != null); return v.length ? v[0].v : null; };
    const kpi = (k, label, unit) => {
      const a = firstOf(k), b = lastOf(k);
      const d = a != null && b != null && p.series[k].filter((x) => x.v != null).length > 1 ? b - a : null;
      return `<div class="kpi"><div class="k">${label}</div><div class="v">${b == null ? "—" : b + unit}</div><div class="d">${d == null ? "за 30 дней" : (d > 0 ? "▲ +" : d < 0 ? "▼ " : "= ") + d + unit + " за 30 дней"}</div></div>`;
    };
    scr.append(el("div", "kpis", kpi("wpm", "Темп речи", " wpm") + kpi("ef", "Без ошибок", "%") + kpi("acc", "Карточки", "%") + kpi("lis", "Аудирование", "%")));

    scr.append(el("h2", null, "30 дней · пунктир — цель"));
    scr.append(lineChart("Темп речи (замер)", " wpm", p.series.wpm, p.goals.wpm));
    scr.append(lineChart("Предложения без ошибок", "%", p.series.ef, p.goals.ef, { max: 100 }));
    scr.append(lineChart("Карточки: точность", "%", p.series.acc, p.goals.acc, { max: 100 }));
    scr.append(lineChart("Аудирование", "%", p.series.lis, null, { max: 100 }));
    scr.append(lineChart("Минут в день", " мин", p.series.minutes, p.goals.minutes, { bar: true }));

    if (p.probes.length) {
      scr.append(el("h2", null, "Записи замеров · до и после"));
      const c = el("div", "card");
      p.probes.slice(0, 14).forEach((r) => {
        const row = el("div", "probe", `<div class="ph"><b>${r.date.slice(8, 10)}.${r.date.slice(5, 7)} · ${esc(r.topic)}</b></div>
          <div class="ph"><span>${r.wpm} wpm · ${r.error_free_pct == null ? "—" : r.error_free_pct + "% без ошибок"} · паразиты ${r.fillers}</span></div>`);
        if (r.url) row.append(player(r.url));
        c.append(row);
      });
      scr.append(c);
    }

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
      scr.append(el("h2", null, "Частые ошибки · 10 занятий"));
      const c = el("div", "card list");
      const mx = Math.max(...p.errors.map((e) => e[1]));
      p.errors.forEach(([k, n]) => c.append(el("div", "li", `<div class="nm">${esc(k)}</div><div class="meter"><i style="width:${100 * n / mx}%"></i></div><div class="pc">${n}</div>`)));
      scr.append(c);
    }

    scr.append(el("h2", null, "Повторы на 7 дней"));
    scr.append(lineChart("Карточек к повтору", "", p.forecast.map((f) => ({ d: f.d, v: f.n })), null, { bar: true }));

    scr.append(el("h2", null, "Уровень (placement)"));
    const names = { grammar_vocab: "Грамматика", reading: "Чтение", writing: "Письмо", speaking: "Речь" };
    scr.append(el("div", "bands", Object.keys(names).map((k) => `<div class="band"><div class="k">${names[k]}</div><div class="v">${esc(p.bands[k] || "—")}</div></div>`).join("")));
    scr.append(el("div", "cap", `Для собеседований: ${esc(p.interview_level || "—")} · карточек ${p.cards.total}, выучено ${p.cards.mature}${p.cards.leech ? ", упрямых " + p.cards.leech : ""}`));
  }

  // ---------------- boot ----------------
  function fatal(e) {
    const msg = e && e.message === "auth" ? "Нет доступа. Открой приложение кнопкой «Тренер» в чате бота."
      : "Бот на компьютере сейчас недоступен. Проверь, что ПК включён и бот запущен (иконка EN в трее).";
    document.querySelectorAll(".screen").forEach((s) => (s.innerHTML = ""));
    $("#screen-home").innerHTML = `<div class="err-screen"><b>Не подключено</b>${esc(msg)}</div>`;
    $("#screen-home").classList.add("active");
  }
  if (!API) { fatal(new Error("no api")); return; }
  (async () => {
    await loadHome();
    if (S.active && S.active.mode) show("session");
    poll();
  })();
})();
