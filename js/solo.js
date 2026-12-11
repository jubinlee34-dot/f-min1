/* ===== 1인 체험판 ===== */
"use strict";

const Solo = (() => {
  const QUESTIONS = DEFAULT_QUESTIONS;
  const QN = QUESTIONS.length;

  const st = {
    idx: 0, assets: START_ASSETS, streak: 0, correct: 0,
    shield: false, dbl: false, pendingPowerup: null,
    answered: false, char: "fox", topicStats: {},
    timerId: null, phaseId: null, remaining: 0,
    newsPlan: {}, newsShown: {}, invested: {}
  };

  function ids(){ return {
    q: "s-hud-q", assets: "s-hud-assets", title: "s-hud-title", char: "s-hud-char",
    map: "s-map", timer: "s-timer", fill: "s-timer-fill", timerTxt: "s-timer-txt",
    powerTag: "s-powerup-tag",
    qCard: "s-card-question", qTag: "s-q-tag", qText: "s-q-text", opts: "s-q-options",
    shortBox: "s-q-short", shortInput: "s-short-input", shortBtn: "s-short-btn",
    explain: "s-q-explain", count: "s-q-count",
    puCard: "s-card-powerup", puText: "s-powerup-text", puDesc: "s-powerup-desc", puCount: "s-powerup-count",
    invCard: "s-card-invest", invCount: "s-invest-count",
    newsCard: "s-card-news", newsTitle: "s-news-title", newsText: "s-news-text",
    newsImpact: "s-news-impact", newsCount: "s-news-count"
  }; }
  const E = id => document.getElementById(id);
  const charOf = () => charById(st.char);

  function stopTimers(){
    if (st.timerId){ clearInterval(st.timerId); st.timerId = null; }
    if (st.phaseId){ clearInterval(st.phaseId); st.phaseId = null; }
  }

  function setTimer(sec, onEnd){
    stopTimers();
    const I = ids();
    st.remaining = sec;
    const fill = E(I.fill), bar = E(I.timer), txt = E(I.timerTxt);
    const paint = () => {
      if (fill) fill.style.width = (st.remaining / sec * 100) + "%";
      if (bar) bar.classList.toggle("low", st.remaining <= 10);
      if (txt){ txt.textContent = "남은 시간 " + st.remaining + "초"; txt.classList.toggle("low", st.remaining <= 10); }
    };
    paint();
    st.timerId = setInterval(() => {
      st.remaining--;
      if (st.remaining <= 0){ stopTimers(); paint(); if (onEnd) onEnd(); }
      else paint();
    }, 1000);
  }

  function phaseCountdown(sec, labelEl, onEnd){
    if (st.phaseId){ clearInterval(st.phaseId); st.phaseId = null; }
    let left = sec;
    const paint = () => { if (labelEl) labelEl.textContent = "⏱ " + left + "초 뒤 자동으로 넘어가요"; };
    paint();
    st.phaseId = setInterval(() => {
      left--;
      if (left <= 0){ clearInterval(st.phaseId); st.phaseId = null; if (onEnd) onEnd(); }
      else paint();
    }, 1000);
  }
  function stopPhase(){ if (st.phaseId){ clearInterval(st.phaseId); st.phaseId = null; } }

  function updateHUD(){
    const I = ids(), c = charOf();
    if (E(I.q)) E(I.q).textContent = (st.idx + 1) + " / " + QN;
    if (E(I.assets)) E(I.assets).textContent = "💰 " + fmt(st.assets);
    if (E(I.title)) E(I.title).textContent = titleFor(st.assets);
    if (E(I.char)) E(I.char).textContent = c.e + " " + c.n;
    renderMap(E(I.map), st.correct, c.e, QN);
    const parts = [];
    if (st.shield) parts.push("🛡️ 방패 보유 중 (다음 오답 손실 0원)");
    if (st.dbl) parts.push("✨ 더블머니 보유 중 (다음 정답 보상 2배)");
    const tag = E(I.powerTag);
    if (tag){ tag.classList.toggle("hidden", parts.length === 0); tag.textContent = parts.join(" · "); }
  }

  function start(charId){
    st.char = charId || "fox";
    st.idx = 0; st.assets = START_ASSETS; st.streak = 0; st.correct = 0;
    st.shield = false; st.dbl = false; st.pendingPowerup = null; st.answered = false;
    st.topicStats = {};
    st.newsPlan = buildNewsPlan(INVEST_IDX, QN);
    st.newsShown = {}; st.invested = {};
    QUESTIONS.forEach(q => {
      st.topicStats[q.topic] = st.topicStats[q.topic] || { ok: 0, total: 0 };
      st.topicStats[q.topic].total++;
    });
    showScreen("solo");
    renderQuestion();
  }

  function renderQuestion(){
    const I = ids();
    st.answered = false;
    E(I.qCard).classList.remove("hidden");
    E(I.puCard).classList.add("hidden");
    E(I.invCard).classList.add("hidden");
    E(I.newsCard).classList.add("hidden");
    const q = QUESTIONS[st.idx];
    E(I.qTag).textContent = q.topic + " · " + (st.idx + 1) + "번 문제";
    E(I.qText).textContent = q.q;
    E(I.explain).classList.add("hidden");
    E(I.explain).innerHTML = "";
    E(I.count).classList.add("hidden");
    const box = E(I.opts);
    box.innerHTML = "";
    const shortBox = E(I.shortBox);
    if (q.type === "mc"){
      shortBox.classList.add("hidden");
      const nums = ["①","②","③","④"];
      q.opts.forEach((o, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "opt";
        b.textContent = nums[i] + " " + o;
        b.addEventListener("click", () => submitMC(i));
        box.appendChild(b);
      });
    } else {
      shortBox.classList.remove("hidden");
      const inp = E(I.shortInput);
      inp.value = ""; inp.disabled = false;
      E(I.shortBtn).disabled = false;
      setTimeout(() => inp.focus(), 120);
    }
    updateHUD();
    setTimer(QUESTION_SECONDS, () => { if (!st.answered) resolveAnswer(null, 0, true); });
  }

  function resolveAnswer(userAnswer, rem, isTimeout){
    if (st.answered) return;
    st.answered = true;
    stopTimers();
    const I = ids();
    const q = QUESTIONS[st.idx];
    const ok = !isTimeout && isCorrect(q, userAnswer);
    const r = scoreAnswer(q, { ok, rem, idx: st.idx, qCount: QN, shield: st.shield, dbl: st.dbl });

    let msg = "";
    if (ok){
      st.correct++; st.streak++;
      if (r.usedDbl) msg += "✨ 더블머니 적용! ";
      if (r.usedShield) msg += "";
      msg += "정답! " + fmtSigned(r.delta);
      if (r.mult === 2) msg += " (마지막 문제 2배 보너스!)";
      if (st.dbl && r.usedDbl) st.dbl = false;
      if (st.shield && r.usedShield) st.shield = false;
      st.topicStats[q.topic].ok++;
    } else {
      if (r.usedShield){ st.shield = false; msg = "🛡️ 방패가 손실을 막아줬어요! 0원"; }
      else msg = isTimeout ? "⏰ 시간 초과! −2,000원" : "오답! −2,000원";
      st.streak = 0;
    }
    st.assets = Math.max(0, st.assets + r.delta);

    if (q.type === "mc"){
      $$("#s-q-options .opt").forEach((b, i) => {
        b.disabled = true;
        if (i === q.answer) b.classList.add("correct");
        else if (i === userAnswer) b.classList.add("wrong");
      });
    } else {
      E(I.shortInput).disabled = true;
      E(I.shortBtn).disabled = true;
    }

    const exp = E(I.explain);
    exp.className = "explain " + (ok ? "ok" : "no");
    const correctText = q.type === "mc"
      ? ["①","②","③","④"][q.answer] + " " + q.opts[q.answer]
      : (q.accept || [])[0];
    exp.innerHTML = "<b>" + (ok ? "⭕ 정답입니다!" : "❌ 아쉬워요. 정답은 " + esc(correctText) + " 입니다.") + "</b>" +
      esc(q.explain) +
      '<div class="delta ' + (r.delta >= 0 ? "plus" : "minus") + '">' + esc(msg) + "</div>" +
      '<button class="btn btn-gold" id="s-explain-next">다음으로 →</button>';
    exp.classList.remove("hidden");
    const btn = E("s-explain-next");
    if (btn) btn.addEventListener("click", skipExplain);
    updateHUD();

    const cnt = E(I.count);
    cnt.classList.remove("hidden");
    phaseCountdown(EXPLAIN_SECONDS, cnt, afterExplain);
  }

  function submitMC(i){ if (st.answered) return; resolveAnswer(i, st.remaining, false); }
  function submitShort(){ if (st.answered) return; resolveAnswer(E("s-short-input").value, st.remaining, false); }

  function skipExplain(){ stopPhase(); afterExplain(); }

  function afterExplain(){
    if (st.streak === 2 && !st.shield){
      st.pendingPowerup = "shield";
      showPowerup("🛡️ 방패를 받을까요?", "2연속 정답! 다음에 틀려도 손실이 0원이 되는 방패예요.");
      return;
    }
    if (st.streak === 3 && !st.dbl){
      st.pendingPowerup = "double";
      showPowerup("✨ 더블머니를 받을까요?", "3연속 정답! 다음 정답 보상이 2배가 되는 더블머니예요.");
      return;
    }
    afterPowerup();
  }

  function showPowerup(title, desc){
    const I = ids();
    stopPhase();
    E(I.qCard).classList.add("hidden");
    E(I.puCard).classList.remove("hidden");
    E(I.puText).textContent = title;
    E(I.puDesc).textContent = desc;
    phaseCountdown(POWERUP_SECONDS, E(I.puCount), () => choosePowerup(false));
  }

  function choosePowerup(take){
    const I = ids();
    stopPhase();
    if (take && st.pendingPowerup === "shield") st.shield = true;
    if (take && st.pendingPowerup === "double") st.dbl = true;
    st.pendingPowerup = null;
    E(I.puCard).classList.add("hidden");
    updateHUD();
    afterPowerup();
  }

  function afterPowerup(){
    if (pendingNewsSrc() != null){ showNews(); return; }
    afterNews();
  }

  /* ---------- 📰 속보 뉴스 (1인 체험판) ---------- */
  function pendingNewsSrc(){
    const plan = st.newsPlan || {};
    const keys = Object.keys(plan);
    for (const k of keys){
      if (Number(plan[k]) === Number(st.idx) && !st.newsShown[k]) return Number(k);
    }
    return null;
  }

  function showNews(){
    const I = ids();
    const src = pendingNewsSrc();
    stopPhase();
    const kind = st.invested[src] || "skip";
    const assets = ["stock", "deposit", "realestate"];
    const asset = assets.indexOf(kind) >= 0 ? kind : assets[Math.floor(Math.random() * assets.length)];
    const item = newsItem(asset);
    const affected = kind === asset;
    const delta = affected ? (Number(item.d) || 0) : 0;
    st.newsShown[src] = true;
    st.assets = Math.max(0, st.assets + delta);

    E(I.qCard).classList.add("hidden");
    E(I.puCard).classList.add("hidden");
    E(I.invCard).classList.add("hidden");
    E(I.newsCard).classList.remove("hidden");
    E(I.newsTitle).textContent = item.t;
    E(I.newsText).textContent = item.x;
    const impact = E(I.newsImpact);
    let line = "", cls = "news-impact";
    if (affected){
      line = ASSET_NAME[asset] + "에 투자했어요 → 내 자산 " + (delta === 0 ? "변동 없음 (0원)" : fmtSigned(delta));
      cls += delta > 0 ? " plus" : delta < 0 ? " minus" : " zero";
    } else if (kind === "skip"){
      line = "투자를 건너뛰었어요 → 영향 없음 (0원)";
      cls += " zero";
    } else {
      line = ASSET_NAME[kind] + "에 투자했어요 → 이번 뉴스는 영향 없음 (0원)";
      cls += " zero";
    }
    impact.className = cls;
    impact.textContent = line;
    updateHUD();
    phaseCountdown(NEWS_SECONDS, E(I.newsCount), afterNews);
  }

  function afterNews(){
    stopPhase();
    E(ids().newsCard).classList.add("hidden");
    if (INVEST_IDX.includes(st.idx)) showInvest();
    else nextOrEnd();
  }

  function showInvest(){
    const I = ids();
    E(I.qCard).classList.add("hidden");
    E(I.invCard).classList.remove("hidden");
    phaseCountdown(INVEST_SECONDS, E(I.invCount), () => chooseInvest(null));
  }

  function chooseInvest(kind){
    stopPhase();
    E("s-card-invest").classList.add("hidden");
    const picked = (kind && kind !== "skip") ? kind : null;
    const out = investOutcome(picked);
    st.invested[st.idx] = picked || "skip";
    st.assets = Math.max(0, st.assets + out.delta);
    if (!picked){
      /* 건너뛰기 — 이벤트 없이 변동 0원 보장 */
      updateHUD();
      E("event-title").textContent = "🚶 투자를 건너뛰었어요";
      E("event-text").textContent = "이번에는 추가 손익이 없어요. 신중하게 지키는 선택도 좋은 전략이에요. " + out.label;
      const amt0 = E("event-amt");
      amt0.textContent = fmtSigned(0);
      amt0.className = "amt plus";
      E("event-popup").classList.add("show");
      phaseCountdown(EVENT_SECONDS, E("event-count"), closeEvent);
      return;
    }
    const ev2 = randomEvent();
    const total = out.delta + ev2.d;
    E("event-title").textContent = ev2.t;
    E("event-text").textContent = ev2.x + " " + out.label;
    const amt = E("event-amt");
    amt.textContent = fmtSigned(total);
    amt.className = "amt " + (total >= 0 ? "plus" : "minus");
    const popup = E("event-popup");
    popup.classList.add("show");
    st.assets = Math.max(0, st.assets + ev2.d);
    updateHUD();
    phaseCountdown(EVENT_SECONDS, E("event-count"), closeEvent);
  }

  function closeEvent(){
    stopPhase();
    E("event-popup").classList.remove("show");
    nextOrEnd();
  }

  function nextOrEnd(){
    if (st.idx >= QN - 1){ showEnd(); return; }
    st.idx++;
    renderQuestion();
  }

  function showEnd(){
    stopTimers();
    showScreen("solo-end");
    E("so-assets").textContent = fmt(st.assets);
    E("so-title").textContent = titleFor(st.assets);
    renderMap(E("so-map"), st.correct, null, QN);
    E("so-score").textContent = "맞힌 문제 " + st.correct + " / " + QN + " · 지도 " + st.correct + " / " + QN + "칸";
    const box = E("so-topics");
    box.innerHTML = "";
    ["주식","신용","보험","일반"].forEach(t => {
      const s = st.topicStats[t];
      if (!s) return;
      const pct = Math.round(s.ok / s.total * 100);
      const d = document.createElement("div");
      d.className = "stat";
      d.innerHTML = "<span>" + t + "</span><b>" + s.ok + " / " + s.total + " (" + pct + "%)</b>";
      box.appendChild(d);
    });
    E("so-msg").textContent = titleMessage(st.assets);
  }

  function quit(){
    stopTimers();
    stopPhase();
    E("event-popup").classList.remove("show");
    E("s-card-news").classList.add("hidden");
    showScreen("home");
  }

  /* 이벤트 바인딩 */
  function bind(){
    E("s-short-btn").addEventListener("click", submitShort);
    E("s-short-input").addEventListener("keydown", e => { if (e.key === "Enter"){ e.preventDefault(); submitShort(); } });
    E("s-powerup-yes").addEventListener("click", () => choosePowerup(true));
    E("s-powerup-no").addEventListener("click", () => choosePowerup(false));
    $$("#s-card-invest [data-invest]").forEach(b => b.addEventListener("click", () => chooseInvest(b.dataset.invest)));
    E("event-ok").addEventListener("click", closeEvent);
    E("btn-solo-retry").addEventListener("click", () => start(st.char));
    E("btn-solo-home").addEventListener("click", () => showScreen("home"));
    E("btn-solo-quit").addEventListener("click", () => { if (confirm("게임을 그만두고 홈으로 나갈까요?")) quit(); });
  }

  return { start, bind };
})();
