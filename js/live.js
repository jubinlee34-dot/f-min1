/* ===== 라이브 레이스 (Firebase Realtime Database) ===== */
"use strict";

const Live = (() => {
  const CMAP_URL = "https://unpkg.com/pdfjs-dist@3.11.174/cmaps/";
  const FONTS_URL = "https://unpkg.com/pdfjs-dist@3.11.174/standard_fonts/";
  const NUM = ["①","②","③","④","⑤","⑥"];
  const TOPICS = ["주식","신용","보험","일반"];

  let db = null;
  let role = null;                 // 'teacher' | 'student'
  let code = null, teacherPin = null;
  let sid = null;
  let myNick = "", myChar = "fox";
  let roomRef = null, refs = {};
  let unsubs = [];
  let state = null;
  let students = {};
  let questions = [];
  let meta = null;

  let driverTimer = null, tickTimer = null;
  let editList = [];
  let editing = false;

  /* ---------- 학생 측 로컬 진행 상태 ---------- */
  const S = {
    idx: -1, resolvedIdx: -1, phase: "",
    assets: START_ASSETS, correct: 0, streak: 0, shield: false, dbl: false,
    pendingPowerup: null, topicStats: {}, invested: {}, eventShown: {}, lastRank: 0, ended: false,
    newsApplied: {}, newsSrc: null, newsInfo: null, eventInfo: null, investMsg: null,
    answeredChoice: null, lastDelta: null, lastOk: null, lastTimeout: false, answeredIdxLocal: -1,
    qRendered: -1, deadline: 0, phaseStartedAt: 0, raceStartedAt: 0,
    finished: false, finishedAt: 0, eventTimer: null
  };

  const E = id => document.getElementById(id);
  const charOf = id => charById(id);
  const myCharObj = () => charById(myChar);

  function dbRef(path){ return db.ref(path); }

  /* ============================ 초기화 ============================ */
  function init(database){
    db = database;
    if (window.pdfjsLib){
      pdfjsLib.GlobalWorkerOptions.workerSrc = "https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
    }
    bindTeacher();
    bindStudent();
    bindEdit();
    bindCommon();
  }

  function attachRoom(roomCode){
    detach();
    code = roomCode;
    roomRef = db.ref("rooms/" + code);
    refs.meta = roomRef.child("meta");
    refs.state = roomRef.child("state");
    refs.questions = roomRef.child("questions");
    refs.students = roomRef.child("students");

    unsubs.push({ r: refs.meta, cb: refs.meta.on("value", s => { meta = s.val(); renderTeacherHeader(); }) });
    unsubs.push({ r: refs.state, cb: refs.state.on("value", s => { state = s.val(); onState(); }) });
    unsubs.push({ r: refs.questions, cb: refs.questions.on("value", s => {
      const v = s.val();
      questions = Array.isArray(v) ? v : (v ? Object.keys(v).sort((a,b)=>a-b).map(k=>v[k]) : []);
      if (role === "teacher" && !editing) renderTeacherMeta();
      if (state && state.status === "playing"){
        if (role === "teacher") renderTeacherLive();
        if (role === "student") ensureStudentRace();
      }
    })});
    unsubs.push({ r: refs.students, cb: refs.students.on("value", s => {
      students = s.val() || {};
      onStudents();
    })});
  }

  function detach(){
    unsubs.forEach(u => { try { u.r.off("value", u.cb); } catch(e){} });
    unsubs = [];
    if (driverTimer){ clearInterval(driverTimer); driverTimer = null; }
  }

  function listStudents(){
    return Object.keys(students || {}).map(k => Object.assign({ sid: k }, students[k]));
  }
  function ranked(){ return rankStudents(listStudents()); }

  /* ============================ 공통 방 생성 ============================ */
  function randomCode(){
    return String(Math.floor(100000 + Math.random() * 900000));
  }
  function randomPin(){
    return String(Math.floor(1000 + Math.random() * 9000));
  }

  async function createRoom(title){
    const pin = randomPin();
    for (let attempt = 0; attempt < 12; attempt++){
      const c = randomCode();
      const r = db.ref("rooms/" + c + "/meta");
      const res = await r.transaction(cur => {
        if (cur) return;            // 이미 있으면 중단
        return { code: c, pin, title: title || "금융왕 라이브 레이스", createdAt: Date.now(), version: 1 };
      });
      if (res.committed && res.snapshot.val() && res.snapshot.val().pin === pin){
        code = c; teacherPin = pin;
        await db.ref("rooms/" + c + "/state").set({
          status: "lobby", phase: "lobby", idx: 0, qCount: DEFAULT_QUESTIONS.length,
          deadline: 0, questionStartedAt: 0, startedAt: 0
        });
        await db.ref("rooms/" + c + "/questions").set(DEFAULT_QUESTIONS.map(q => Object.assign({}, q)));
        writeStore("gw_teacher", { code: c, pin, title: title || "" });
        return { code: c, pin };
      }
    }
    throw new Error("방 코드를 만들지 못했습니다. 다시 시도해 주세요.");
  }

  async function verifyTeacher(c, p){
    const snap = await db.ref("rooms/" + c + "/meta").get();
    const v = snap.val();
    if (!v) return { ok:false, msg:"그 코드의 방이 없습니다. 참여 코드를 확인해 주세요." };
    if (String(v.pin) !== String(p)) return { ok:false, msg:"강사 키가 맞지 않습니다." };
    return { ok:true, meta: v };
  }

  /* ============================ 강사: 콘솔 열기 ============================ */
  async function openTeacher(c, p, opts){
    opts = opts || {};
    const check = await verifyTeacher(c, p);
    if (!check.ok) return check;
    role = "teacher";
    teacherPin = p;
    attachRoom(c);
    writeStore("gw_teacher", { code: c, pin: p, title: check.meta.title || "" });
    showScreen("teacher");
    showTeacherView("lobby");
    editing = false;
    startDriver();
    return { ok: true };
  }

  function showTeacherView(which){
    ["lobby","edit","live","end"].forEach(v => {
      const n = E("t-view-" + v);
      if (n) n.classList.toggle("hidden", v !== which);
    });
    const sec = E("screen-teacher");
    if (sec) sec.classList.toggle("live-mode", which === "live");
    if (which !== "edit") editing = false;
  }

  function renderTeacherHeader(){
    if (!meta) return;
    E("t-code").textContent = meta.code || code;
    E("t-pin").textContent = meta.pin || teacherPin || "••••";
    E("t-room-title").textContent = meta.title || "라이브 세션";
    const url = location.origin + location.pathname;
    E("t-url").textContent = url;
  }

  function renderTeacherMeta(){
    E("t-qcount").textContent = questions.length + "문항";
    if (state) E("t-qcount").textContent = (state.qCount || questions.length) + "문항";
    const n = listStudents().length;
    E("t-stucount").textContent = n + " / " + MAX_STUDENTS + "명";
    E("t-wait-count").textContent = n + "명";
    const startBtn = E("btn-start-race");
    if (startBtn) startBtn.disabled = n === 0 || questions.length === 0;
    E("start-hint").textContent = n === 0
      ? "학생이 1명 이상 입장하면 시작할 수 있어요."
      : questions.length === 0
        ? "문항이 없습니다. 문제 편집에서 문항을 추가해 주세요."
        : n + "명이 준비됐습니다. 레이스를 시작하세요!";
  }

  function onStudents(){
    if (role === "teacher"){
      renderTeacherMeta();
      renderWaitGrid();
      renderTeacherLive();
    } else if (role === "student"){
      renderStudentLobby();
      if (state && state.status === "playing") ensureStudentRace();
      updateHUD();
      renderStudentBoard();
      renderPastNews();
      if (S.finished || (state && state.status === "ended")) renderStudentEnd();
    }
  }

  /* ============================ 대기실 ============================ */
  function renderWaitGrid(){
    const grid = E("t-wait-grid");
    if (!grid) return;
    const list = listStudents().sort((a,b) => (a.joinedAt||0) - (b.joinedAt||0));
    grid.innerHTML = "";
    E("t-wait-empty").classList.toggle("hidden", list.length > 0);
    list.forEach(s => {
      const c = charOf(s.char);
      const d = el("div", "wait-stu");
      d.innerHTML = '<span class="e">' + c.e + "</span>" + esc(s.nick) +
        (s.online === false ? '<div class="meta" style="justify-content:center">오프라인</div>' : "");
      grid.appendChild(d);
    });
  }

  /* ============================ 강사: 진행 제어 (학생 개별 속도) ============================
     단계 전이는 학생 브라우저가 각자 수행하고, 강사는 시작·종료와 현황 모니터링만 맡는다.
     학생별 진행 상태는 students/{sid}/progress 에 저장된다. */
  function startDriver(){
    if (driverTimer) clearInterval(driverTimer);
    driverTimer = setInterval(() => {
      if (role !== "teacher" || !state) return;
      renderTeacherTimer();
      if (state.status !== "playing") return;
      const list = listStudents();
      if (list.length > 0 && list.every(isFinished)) endRace();   // 전원 완료 시 자동 종료
    }, 500);
  }

  function studentProgress(s){ return (s && s.progress) || null; }
  function isFinished(s){ const p = studentProgress(s); return !!(p && p.finished); }
  const PHASE_LABEL = {
    lobby: "대기", ready: "시작 준비 중", question: "문제 풀이 중", explain: "해설 확인 중", powerup: "파워업 선택 중",
    invest: "투자 선택 중", event: "이벤트 카드 확인 중", news: "📰 속보 확인 중", end: "완료"
  };
  function progressLabel(s){
    const p = studentProgress(s);
    if (!p) return "대기 중";
    if (p.finished) return "🏁 완료";
    const qn = Number(state && state.qCount) || questions.length || 10;
    return (Number(p.idx) + 1) + "/" + qn + "번 · " + (PHASE_LABEL[p.phase] || p.phase || "진행 중");
  }
  function progressFraction(s){
    const p = studentProgress(s);
    if (!p) return 0;
    if (p.finished) return 1;
    const qn = Math.max(1, Number(state && state.qCount) || questions.length || 10);
    const done = Number(p.idx) + (p.phase === "question" || p.phase === "ready" ? 0 : 1);
    return Math.min(1, Math.max(0, done / qn));
  }

  function renderTeacherTimer(){
    if (role !== "teacher" || !state) return;
    const bar = E("t-timer"), fill = E("t-timer-fill"), txt = E("t-timer-txt");
    if (!bar || !fill || !txt) return;
    if (state.status !== "playing"){
      bar.classList.add("hidden");
      txt.classList.remove("low");
      txt.textContent = "";
      return;
    }
    const list = listStudents();
    const done = list.filter(isFinished).length;
    const elapsed = Math.max(0, Math.floor((Date.now() - Number(state.startedAt || Date.now())) / 1000));
    const mm = Math.floor(elapsed / 60), ss = pad(elapsed % 60, 2);
    bar.classList.remove("hidden");
    bar.classList.remove("low");
    const avg = list.length ? list.reduce((a, s) => a + progressFraction(s), 0) / list.length : 0;
    fill.style.width = Math.round(avg * 100) + "%";
    txt.classList.remove("low");
    txt.textContent = "학생 개별 속도 진행 중 · 경과 " + mm + ":" + ss + " · 완료 " + done + " / " + list.length + "명";
  }

  function setState(patch){
    return refs.state.update(patch);
  }

  /* 구버전 API 호환 — 단계 넘김은 더 이상 강사가 하지 않는다 */
  function advance(){
    toast("학생들이 각자 속도로 진행 중입니다. 강사는 게임 종료만 제어합니다.");
  }

  function startRace(){
    if (!state || state.status !== "lobby" || editing) return;
    const n = listStudents().length;
    if (n === 0){ toast("학생이 입장해야 시작할 수 있어요"); return; }
    if (!questions.length){ toast("문항을 먼저 준비해 주세요"); return; }
    const now = Date.now();
    refs.state.update({
      status: "playing", phase: "race", idx: 0, qCount: questions.length,
      questionStartedAt: 0, deadline: 0, startedAt: now, endedAt: 0,
      newsPlan: buildNewsPlan(INVEST_IDX, questions.length), news: null
    });
    showTeacherView("live");
  }

  function endRace(){
    if (!state || state.status === "ended") return;
    setState({ status: "ended", phase: "end", deadline: 0, endedAt: Date.now() });
  }

  function resetScores(){
    const upd = {};
    Object.keys(students || {}).forEach(k => {
      upd["students/" + k + "/assets"] = START_ASSETS;
      upd["students/" + k + "/correct"] = 0;
      upd["students/" + k + "/streak"] = 0;
      upd["students/" + k + "/shield"] = false;
      upd["students/" + k + "/dbl"] = false;
      upd["students/" + k + "/answeredIdx"] = -1;
      upd["students/" + k + "/last"] = null;
      upd["students/" + k + "/answers"] = null;
      upd["students/" + k + "/invests"] = null;
      upd["students/" + k + "/events"] = null;
      upd["students/" + k + "/news"] = null;
      upd["students/" + k + "/progress"] = null;
    });
    return upd;
  }

  function backToLobby(){
    setState({ status: "lobby", phase: "lobby", idx: 0, deadline: 0, questionStartedAt: 0, startedAt: 0, endedAt: 0, news: null, newsPlan: null });
    roomRef.update(resetScores());
    showTeacherView("lobby");
  }

  function restartRace(){
    const now = Date.now();
    roomRef.update(Object.assign(resetScores(), {
      "state/status": "playing", "state/phase": "race", "state/idx": 0,
      "state/qCount": questions.length, "state/questionStartedAt": 0,
      "state/deadline": 0, "state/startedAt": now, "state/endedAt": 0,
      "state/newsPlan": buildNewsPlan(INVEST_IDX, questions.length), "state/news": null
    }));
    showTeacherView("live");
  }

  /* ============================ 강사: 대시보드 렌더 (라이브 레이스 현황만) ============================ */
  function renderTeacherLive(){
    if (!role || role !== "teacher" || !state) return;
    const sub = E("t-room-sub");
    if (state.status === "lobby"){
      if (sub) sub.textContent = "학생들이 참여 코드로 입장하기를 기다리는 중입니다.";
      showTeacherView(editing ? "edit" : "lobby"); renderTeacherMeta(); return;
    }
    if (state.status === "ended" || state.phase === "end"){
      if (sub) sub.textContent = "레이스가 종료됐습니다. 최종 결과와 정답률 리포트를 확인하세요.";
      renderFinalBoard();
      showTeacherView("end");
      return;
    }
    if (sub) sub.textContent = "학생들이 각자 속도로 문제를 풀고 있습니다. 아래에서 진행 상황을 확인하세요.";
    showTeacherView("live");
    const s = state;
    const list = listStudents();
    const done = list.filter(isFinished).length;

    E("t-live-head").textContent = "라이브 레이스 진행 중";
    E("t-phase-pill").textContent = "완료 " + done + " / " + list.length + "명";
    E("t-answered").textContent = "진행 중 " + (list.length - done) + "명 · 완료 " + done + "명";
    const prog = E("t-progress");
    if (prog){
      const avg = list.length ? list.reduce((a, x) => a + progressFraction(x), 0) / list.length : 0;
      prog.style.width = Math.round(avg * 100) + "%";
    }
    renderTeacherTimer();
    const nb = E("t-news-banner");
    if (nb) nb.classList.add("hidden");

    /* 문항별 제출 현황 — 학생마다 다른 문항을 풀고 있어 현재 문제 대신 집계를 보여 준다 */
    E("t-q-tag").textContent = "문항별 제출 현황";
    E("t-q-text").textContent = "학생마다 자기 속도로 풀고 있습니다.";
    const box = E("t-q-opts");
    box.innerHTML = "";
    questionStats().forEach(st => {
      const d = el("div", "opt", (st.idx + 1) + "번 · " + st.topic + " — 제출 " + st.submitted + "명 · 정답 " + st.correct + "명");
      d.style.cursor = "default";
      box.appendChild(d);
    });
    E("t-q-explain").classList.add("hidden");

    const btn = E("btn-next-phase"), hint = E("t-next-hint");
    if (btn) btn.classList.add("hidden");
    if (hint) hint.textContent = "전원이 완료하면 자동으로 종료됩니다. 먼저 끝내려면 게임 종료를 누르세요.";

    renderLeaderboard(E("t-leaderboard"), ranked(), { limit: 10, title: true, mapTotal: Number(s.qCount) || 10 });
    E("t-rank-empty").classList.toggle("hidden", list.length > 0);
    E("t-rank-count").textContent = list.length + "명";
    E("t-live-count").textContent = list.length + "명";
    renderStudentCards();
    renderEventList();
    renderTeacherNews();
  }

  /* 강사: 학생 현황 — 순위순 + 현재 문제/진행 상태 + 자산·지도·칭호 */
  function renderStudentCards(){
    const grid = E("t-stu-grid");
    if (!grid) return;
    const rk = ranked();
    grid.innerHTML = "";
    rk.forEach((s, i) => {
      const c = charOf(s.char);
      const p = studentProgress(s);
      const finished = isFinished(s);
      const d = el("div", "stu2" + (s.online === false ? " off" : "") + (finished ? " answered" : ""));
      let mark = "";
      if (finished) mark = "🏁";
      else if (p && Number(s.answeredIdx) === Number(p.idx) && s.last) mark = s.last.ok ? "⭕" : (s.last.timeout ? "⏰" : "❌");
      else if (Number(s.streak) >= 2) mark = "🔥" + s.streak;
      const badges = [];
      if (s.shield) badges.push("🛡️ 방패");
      if (s.dbl) badges.push("✨ 더블머니");
      if (Number(s.streak) >= 2) badges.push("🔥 " + s.streak + "연속");
      const mapCells = Number(s.correct) || 0;
      const mapTotal = Number(state && state.qCount) || 10;
      const title = titleFor(s.assets);
      const prog = progressLabel(s);
      d.title = s.nick + " · " + prog + " · " + fmt(s.assets) + " · 지도 " + mapCells + "/" + mapTotal + "칸 · " + title +
        " · 정답 " + mapCells + (badges.length ? " · " + badges.join(" · ") : "");
      d.innerHTML =
        '<span class="r">' + (i + 1) + "</span>" +
        '<span class="e">' + c.e + "</span>" +
        '<span class="nk">' + esc(s.nick) + "</span>" +
        '<span class="mk">' + mark + "</span>" +
        '<span class="meta"><span class="pg">' + esc(prog) + "</span></span>" +
        '<span class="meta"><span class="as">' + fmt(s.assets) + "</span>" +
        '<span class="mp">🗺 ' + mapCells + "/" + mapTotal + "칸</span>" +
        '<span class="tt">' + esc(title) + "</span></span>";
      grid.appendChild(d);
    });
    const empty = E("t-stu-empty");
    if (empty) empty.classList.toggle("hidden", rk.length > 0);
  }

  /* 강사: 속보 반영 현황 — 속보는 학생별로 발동하므로 반영 기록을 집계해 보여 준다 */
  function renderTeacherNews(){
    const box = E("t-news-body");
    if (!box) return;
    const chip = E("t-news-chip");
    const card = E("t-news-card");
    if (card) card.classList.remove("news-past");
    const groups = {};
    listStudents().forEach(s => {
      Object.keys(s.news || {}).forEach(k => {
        const rec = s.news[k];
        groups[k] = groups[k] || [];
        groups[k].push({ s, rec });
      });
    });
    const srcs = Object.keys(groups).sort((a, b) => Number(a) - Number(b));
    const total = srcs.reduce((a, k) => a + groups[k].length, 0);
    if (chip) chip.textContent = total ? "반영 " + total + "건" : "대기";
    if (!srcs.length){
      box.innerHTML = '<div class="empty">3·6·9번 투자 뒤 2~3문항 뒤에 학생별로 속보 뉴스가 도착합니다.<br>그때 보유 자산에 따라 +/−가 붙습니다.</div>';
      return;
    }
    box.innerHTML = srcs.map(k => {
      const rows = groups[k];
      const sum = rows.reduce((a, r) => a + (Number(r.rec.delta) || 0), 0);
      return '<div class="news-line"><div>' + (Number(k) + 1) + "번 투자 속보 · 반영 " + rows.length + "명 · 합계 " +
        '<b class="' + (sum > 0 ? "plus" : sum < 0 ? "minus" : "zero") + '">' + (sum === 0 ? "0원" : fmtSigned(sum)) + "</b></div>" +
        '<div class="news-list">' + rows.map(r => {
          const dv = Number(r.rec.delta) || 0;
          return '<span class="kv2">' + charOf(r.s.char).e + " " + esc(r.s.nick) + ' <b class="' +
            (dv > 0 ? "plus" : dv < 0 ? "minus" : "zero") + '">' + (dv === 0 ? "0" : fmtSigned(dv)) + "</b></span>";
        }).join("") + "</div></div>";
    }).join("");
  }

  function renderEventList(){
    const box = E("t-event-list");
    if (!box) return;
    const rows = [];
    listStudents().forEach(s => {
      Object.keys(s.events || {}).forEach(k => rows.push({ nick: s.nick, char: s.char, idx: Number(k), ev: s.events[k] }));
    });
    rows.sort((a, b) => (Number(b.ev.at) || 0) - (Number(a.ev.at) || 0));
    E("t-ev-count").textContent = rows.length + "건";
    if (!rows.length){
      box.innerHTML = '<div class="empty">3·6·9번 문제 뒤 투자 단계에서 이벤트 카드가 열립니다.</div>';
      return;
    }
    box.innerHTML = "";
    rows.slice(0, 30).forEach(r => {
      const c = charOf(r.char);
      const d = el("div", "kv");
      d.innerHTML = "<span>" + c.e + " " + esc(r.nick) + " · " + (r.idx + 1) + "번 뒤 · " + esc(r.ev.t || "") + "</span><b style=\"color:" +
        (Number(r.ev.total) >= 0 ? "var(--green)" : "var(--red)") + "\">" + fmtSigned(Number(r.ev.total) || 0) + "</b>";
      box.appendChild(d);
    });
  }


  function renderFinalBoard(){
    const rk = ranked();
    renderLeaderboard(E("t-final-board"), rk, { title: true, mapTotal: Number(state && state.qCount) || 10 });
    const n = rk.length;
    const doneN = rk.filter(isFinished).length;
    E("t-end-sub").textContent = n
      ? (doneN === n ? n + "명 전원 완주했습니다." : "완료 " + doneN + " / " + n + "명 기준으로 집계했습니다.") +
        " 1위 " + rk[0].nick + " · " + fmt(rk[0].assets) + " · " + titleFor(rk[0].assets)
      : "참가자가 없습니다.";
    E("t-end-hint").textContent = "대기실로 돌아가면 같은 학생들이 이어서 다시 달릴 수 있습니다.";
    renderFinalReport();
    renderTitleTable(E("t-title-table"));
  }

  /* 칭호 기준표 — data.js TITLES를 그대로 표시(기준값은 바꾸지 않음) */
  function renderTitleTable(box, myAssets){
    if (!box) return;
    box.innerHTML = "";
    TITLES.forEach(([min, name], i) => {
      const next = TITLES[i + 1];
      const range = next ? fmt(min) + " ~ " + fmt(next[0] - 1) : fmt(min) + " 이상";
      const mine = myAssets != null && myAssets >= min && (!next || myAssets < next[0]);
      const d = el("div", "stat");
      if (mine) d.style.background = "rgba(245,166,35,.12)";
      d.innerHTML = "<span>" + esc(name) + (mine ? " ← 내 칭호" : "") + "</span><b>" + range + "</b>";
      box.appendChild(d);
    });
  }

  /* 문항별 제출 기록 — 학생이 제출할 때 answers/{idx}에 {choice, ok, delta, rem}가 쌓인다.
     시간 초과는 기록이 없으므로 미제출(오답)로 센다. */
  function answerOf(s, idx){
    const a = s && s.answers && s.answers[idx];
    return a || null;
  }
  function questionStats(){
    const list = listStudents();
    return questions.map((q, i) => {
      const submitted = list.filter(s => answerOf(s, i)).length;
      const correct = list.filter(s => { const a = answerOf(s, i); return a && a.ok; }).length;
      return { idx: i, topic: q.topic || "일반", submitted, correct,
               rate: list.length ? Math.round(correct / list.length * 100) : 0 };
    });
  }

  function renderFinalReport(){
    const list = listStudents();
    const chip = E("t-report-count");
    if (chip) chip.textContent = list.length + "명";
    const stats = questionStats();
    const topics = {};
    stats.forEach(st => {
      topics[st.topic] = topics[st.topic] || { correct: 0, total: 0, q: 0 };
      topics[st.topic].correct += st.correct;
      topics[st.topic].total += list.length;
      topics[st.topic].q++;
    });
    const tBox = E("t-report-topics");
    if (tBox){
      tBox.innerHTML = "";
      Object.keys(topics).forEach(t => {
        const v = topics[t];
        const pct = v.total ? Math.round(v.correct / v.total * 100) : 0;
        const d = el("div", "stat");
        d.innerHTML = "<span>" + esc(t) + " (" + v.q + "문항)</span><b>" + pct + "% · 정답 " + v.correct + " / " + v.total + "</b>";
        tBox.appendChild(d);
      });
      if (!Object.keys(topics).length) tBox.innerHTML = '<div class="empty">문항이 없습니다.</div>';
    }
    const qBox = E("t-report-questions");
    if (qBox){
      qBox.innerHTML = "";
      stats.forEach(st => {
        const d = el("div", "stat");
        d.innerHTML = "<span>" + (st.idx + 1) + "번 · " + esc(st.topic) + "</span><b>" + st.rate +
          "% · 정답 " + st.correct + "명 · 제출 " + st.submitted + " / " + list.length + "명</b>";
        qBox.appendChild(d);
      });
      if (!stats.length) qBox.innerHTML = '<div class="empty">문항이 없습니다.</div>';
    }
  }

  function downloadCsv(){
    const rk = ranked();
    const stats = questionStats();
    const cell = v => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const lines = [];
    lines.push(["순위","닉네임","캐릭터","자산","칭호","정답 수","완료 여부"]
      .concat(questions.map((q, i) => (i + 1) + "번(" + (q.topic || "일반") + ")")).map(cell).join(","));
    rk.forEach((s, r) => {
      const row = [r + 1, s.nick, charOf(s.char).n, Math.round(s.assets), titleFor(s.assets), s.correct || 0, isFinished(s) ? "완료" : "미완료"];
      questions.forEach((q, i) => {
        const a = answerOf(s, i);
        row.push(!a ? "미제출" : a.ok ? "O" : "X");
      });
      lines.push(row.map(cell).join(","));
    });
    lines.push("");
    lines.push(["문항","주제","제출","정답","정답률(%)"].map(cell).join(","));
    stats.forEach(st => lines.push([st.idx + 1, st.topic, st.submitted, st.correct, st.rate].map(cell).join(",")));
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "금융왕키우기_결과_" + (code || "") + ".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ============================ 문항 편집 ============================ */
  function openEdit(){
    editing = true;
    editList = questions.map(q => Object.assign({ accept: [], opts: [] }, q, {
      opts: q.opts ? q.opts.slice() : [], accept: q.accept ? q.accept.slice() : []
    }));
    if (!editList.length) editList = DEFAULT_QUESTIONS.map(q => Object.assign({}, q));
    renderEditList();
    showTeacherView("edit");
  }

  function renderEditList(){
    const box = E("q-list");
    box.innerHTML = "";
    E("edit-count").textContent = editList.length + "문항";
    editList.forEach((q, i) => {
      const card = el("div", "qedit");
      card.dataset.qi = i;
      const head = el("div", "qe-head");
      head.innerHTML = '<span class="num">' + (i + 1) + "번</span>";
      if (q._warn) head.innerHTML += '<span class="chip" style="border-color:var(--red);color:var(--red)">정답 확인 필요</span>';
      card.appendChild(head);

      const row = el("div", "row");
      const selTopic = el("select"); selTopic.dataset.field = "topic";
      TOPICS.forEach(t => { const o = el("option", null, t); o.value = t; selTopic.appendChild(o); });
      selTopic.value = TOPICS.includes(q.topic) ? q.topic : "일반";
      const selType = el("select"); selType.dataset.field = "type";
      [["mc","객관식"],["short","단답형"]].forEach(([v,l]) => { const o = el("option", null, l); o.value = v; selType.appendChild(o); });
      selType.value = q.type === "short" ? "short" : "mc";
      row.appendChild(selTopic); row.appendChild(selType);
      card.appendChild(row);

      const qi = el("input"); qi.type = "text"; qi.dataset.field = "q"; qi.value = q.q || ""; qi.placeholder = "문제를 입력하세요";
      card.appendChild(qi);

      if ((q.type === "short")){
        const aw = el("div", "ansrow");
        const ai = el("input"); ai.type = "text"; ai.dataset.field = "accept";
        ai.value = (q.accept || []).join(", "); ai.placeholder = "인정 정답 (쉼표로 구분) 예: 복리, 복리이자";
        aw.appendChild(ai);
        card.appendChild(aw);
      } else {
        (q.opts || []).forEach((o, oi) => {
          const line = el("div", "optline");
          const mark = el("span", "mark", NUM[oi]);
          const inp = el("input"); inp.type = "text"; inp.dataset.field = "opt"; inp.dataset.oi = oi;
          inp.value = o || ""; inp.placeholder = "보기 " + (oi + 1);
          line.appendChild(mark); line.appendChild(inp);
          card.appendChild(line);
        });
        const aw = el("div", "ansrow");
        const lab = el("span", "mark", "정답");
        lab.style.width = "auto";
        const selAns = el("select"); selAns.dataset.field = "answer";
        (q.opts || []).forEach((o, oi) => {
          const opt = el("option", null, NUM[oi] + " " + (o || "").slice(0, 24));
          opt.value = String(oi); selAns.appendChild(opt);
        });
        const emptyAns = el("option", null, "정답 선택"); emptyAns.value = ""; selAns.insertBefore(emptyAns, selAns.firstChild);
        selAns.value = !q._warn && validChoice(q) ? String(q.answer) : "";
        aw.appendChild(lab); aw.appendChild(selAns);
        card.appendChild(aw);
      }

      const ex = el("input"); ex.type = "text"; ex.dataset.field = "explain"; ex.value = q.explain || ""; ex.placeholder = "해설 (선택)";
      card.appendChild(ex);

      const tools = el("div", "tools");
      const btnDel = el("button", "btn btn-xs btn-ghost", "삭제"); btnDel.dataset.act = "del";
      const btnUp = el("button", "btn btn-xs btn-ghost", "↑"); btnUp.dataset.act = "up";
      const btnDown = el("button", "btn btn-xs btn-ghost", "↓"); btnDown.dataset.act = "down";
      tools.appendChild(btnUp); tools.appendChild(btnDown); tools.appendChild(btnDel);
      card.appendChild(tools);

      /* 즉시 반영 */
      card.addEventListener("input", ev => {
        const t = ev.target;
        if (!t.dataset || !t.dataset.field) return;
        const f = t.dataset.field, qq = editList[i];
        if (f === "opt"){ qq.opts[t.dataset.oi] = t.value; }
        else if (f === "answer"){ qq.answer = t.value === "" ? null : Number(t.value); qq._warn = !validChoice(qq); card.querySelector(".qe-head .chip")?.classList.toggle("hidden", !qq._warn); }
        else if (f === "accept"){ qq.accept = splitAccepted(t.value); qq._warn = !qq.accept.length; card.querySelector(".qe-head .chip")?.classList.toggle("hidden", !qq._warn); }
        else if (f === "type"){
          qq.type = t.value;
          if (qq.type === "mc" && (!qq.opts || qq.opts.length < 2)) qq.opts = ["", "", "", ""];
          qq._warn = true; qq.answer = null;
          if (qq.type === "short" && (!qq.accept || !qq.accept.length)) qq.accept = [];
          renderEditList();
        }
        else if (f === "q"){ qq.q = t.value; }
        else if (f === "explain"){ qq.explain = t.value; }
        else if (f === "topic"){ qq.topic = t.value; }
      });
      card.addEventListener("click", ev => {
        const act = ev.target.dataset && ev.target.dataset.act;
        if (!act) return;
        if (act === "del"){ editList.splice(i, 1); renderEditList(); }
        if (act === "up" && i > 0){ const [x] = editList.splice(i, 1); editList.splice(i - 1, 0, x); renderEditList(); }
        if (act === "down" && i < editList.length - 1){ const [x] = editList.splice(i, 1); editList.splice(i + 1, 0, x); renderEditList(); }
      });
      box.appendChild(card);
    });
    E("pdf-chip").textContent = editList.length + "문항 준비";
  }

  function addQuestion(){
    editList.push({ topic:"일반", type:"mc", q:"", opts:["","","",""], answer:null, _warn:true, explain:"" });
    renderEditList();
  }

  async function saveQuestions(){
    if (!state || state.status !== "lobby") { toast("대기실에서만 문항을 저장할 수 있어요."); return; }
    if (!editList.length) { toast("저장할 문항이 없습니다."); return; }
    const bad = editList.flatMap((q,i) => {
      const valid = q.q?.trim() && !q._warn && (q.type === "short"
        ? q.accept?.some(x=>String(x).trim()) : q.opts?.length >= 2 && q.opts.every(x=>String(x).trim()) && validChoice(q));
      return valid ? [] : [i+1];
    });
    if (bad.length) {
      const message = "저장 전 " + bad.slice(0,10).join(", ") + "번" + (bad.length > 10 ? " 등 " + bad.length + "개" : "") + "의 문제·보기·정답을 확인해 주세요.";
      E("pdf-status").textContent = message; toast(message); return;
    }
    const clean = editList.map(q => ({
      topic:q.topic || "일반", type:q.type, q:q.q.trim(), explain:(q.explain || "").trim(),
      ...(q.type === "short" ? {accept:q.accept.map(s=>String(s).trim()).filter(Boolean)}
        : {opts:q.opts.map(s=>String(s).trim()), answer:q.answer})
    }));
    const button = E("btn-edit-save");
    if (button.disabled) return;
    setBusy(button,true,"저장 중…");
    try {
      await roomRef.update({ questions:clean, "meta/questionCount":clean.length, "state/qCount":clean.length });
      editing = false;
      showTeacherView("lobby");
      renderTeacherMeta();
      toast(clean.length + "문항을 저장했습니다. 모든 참가자에게 같은 순서로 출제됩니다.");
    } catch (err) { E("pdf-status").textContent = "저장 실패: 연결을 확인한 뒤 다시 시도해 주세요."; }
    finally { setBusy(button,false,"저장하고 대기실로"); }
  }

  /* ---------- PDF 파싱 ---------- */
  async function pdfToLines(file){
    if (!window.pdfjsLib) throw new Error("PDF 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.");
    const data = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({
      data, isEvalSupported: false, cMapUrl: CMAP_URL, cMapPacked: true, standardFontDataUrl: FONTS_URL, useSystemFonts: true
    }).promise;
    const lines = [];
    for (let p = 1; p <= pdf.numPages; p++){
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const rows = new Map();
      tc.items.forEach(it => {
        if (!it.str || !it.str.trim()) return;
        const y = Math.round(it.transform[5] / 3) * 3;
        if (!rows.has(y)) rows.set(y, []);
        rows.get(y).push({ x: it.transform[4], s: it.str, w: it.width || 0 });
      });
      Array.from(rows.keys()).sort((a,b) => b - a).forEach(y => {
        const items = rows.get(y).sort((a,b) => a.x - b.x);
        let line = "", prevEnd = null;
        items.forEach(it => {
          if (prevEnd != null && it.x - prevEnd > 1.5) line += " ";
          line += it.s;
          prevEnd = it.x + (it.w || 0);
        });
        const t = line.replace(/\s+/g, " ").trim();
        if (t) lines.push(t);
      });
    }
    return lines;
  }

  function validChoice(q) {
    return Number.isInteger(q.answer) && q.answer >= 0 && q.answer < (q.opts || []).length && !!String(q.opts[q.answer] || "").trim();
  }

  function splitAccepted(text) {
    return String(text || "").replace(/(\d),(?=\d{3}(?:\D|$))/g,"$1").split(/[,/·、]/).map(x=>x.trim()).filter(Boolean);
  }

  function shuffled(items, random = Math.random) {
    const xs = items.slice();
    for (let i = xs.length-1; i>0; --i) {
      const j = Math.floor(random() * (i+1));
      [xs[i], xs[j]] = [xs[j], xs[i]];
    }
    return xs;
  }

  function shuffleDeck(input, random = Math.random) {
    return shuffled(input,random).map(q => {
      if (q.type === "short") return {...q, accept:(q.accept || []).slice()};
      const pairs = shuffled((q.opts || []).map((text,id)=>({text,id})),random);
      return {...q, opts:pairs.map(x=>x.text), answer:!q._warn && validChoice(q) ? pairs.findIndex(x=>x.id===q.answer) : null};
    });
  }

  function parseQuestionsFromLines(lines){
    const rows = [], keys = new Map();
    let cur = null, section = "", inKey = false;
    function flush(){
      if (!cur) return;
      if (cur.key) {
        const id=cur.section + "\u0000" + cur.num;
        keys.set(id, keys.has(id) ? null : cur);
      } else rows.push(cur);
      cur=null;
    }
    for (const val of lines) {
      const line = String(val).trim();
      if (!line || /^\s*(?:<PARSED TEXT FOR PAGE|(?:page|페이지)\s*\d+|\d+\s*$)/i.test(line) || /^난이도\s*[상중하]\s*$/.test(line)) continue;
      if (/정답\s*(?:및|과|·|\/)\s*해설|^\s*정답표\s*$/i.test(line)) { flush(); inKey = true; continue; }
      if (/^뱅크타운\s*금융\s*퀴즈\s*$/.test(line)) continue;
      const category=line.match(/^(.+?)\s*\|\s*\d+\s*문항\s*$/);
      if (category) { flush(); section=category[1].replace(/\s+/g,""); continue; }
      const m=line.match(/^(?:문\s*)?(\d{1,3})\s*[.．:：]\s*(\S.*)$/);
      if (m) { flush(); cur={num:Number(m[1]), section, key:inKey, lines:[m[2]]}; }
      else if (cur) cur.lines.push(line);
    }
    flush();
    return rows.map(b=>parseBlock(b,keys.get(b.section+"\u0000"+b.num))).filter(Boolean);
  }

  function parseBlock(b, key){
    const raw=b.lines.join("\n");
    const ans=raw.match(/(?:^|\n)\s*(?:정\s*답|답)\s*[:：]\s*([^\n]*)(?:\n|$)/) || raw.match(/(?:^|\n)\s*정\s*답\s+([①②③④⑤⑥]|[1-6](?:번)?)(?:\s|$)/) || raw.match(/[ \t]+정\s*답\s*[:：]\s*([^\n]+)(?:\n|$)/);
    const exp=raw.match(/(?:^|\n)\s*해\s*설\s*[:：]\s*([\s\S]*)$/);
    const body=raw.slice(0,Math.min(ans?.index ?? raw.length,exp?.index ?? raw.length));
    const choice = /(^|\s)([①②③④⑤⑥]|\([1-6]\)|[1-6]\))\s*(?=\S)/g;
    const all = [...body.matchAll(choice)];
    const markers = [];
    for (const m of all) {
      const value=NUM.includes(m[2]) ? NUM.indexOf(m[2])+1 : Number(m[2].match(/\d/)[0]);
      if (value===markers.length+1) markers.push(m);
    }
    const hasChoices=markers.length >= 2;
    const opts=hasChoices ? markers.map((m,i)=>body.slice(m.index+m[0].length,markers[i+1]?.index ?? body.length).replace(/\s+/g," ").trim()) : [];
    let q=body.slice(0,hasChoices ? markers[0].index : body.length).replace(/\s+/g," ").trim();
    if (!q) return null;
    let topic="일반";
    const tm=q.match(/^[\[\(【]\s*(주식|신용|보험|일반)\s*[\]\)】]\s*/);
    if (tm){ topic=tm[1]; q=q.slice(tm[0].length); }
    const answerText=(ans?.[1] || key?.lines[0] || "").trim();
    const explain=(exp?.[1] || key?.lines.slice(1).join(" ") || "").replace(/\s+/g," ").trim();
    if (!hasChoices) {
      const accept=splitAccepted(answerText);
      return {topic,type:"short",q,explain,accept,_warn:!accept.length};
    }
    const n=normAnswer(answerText);
    const exact=opts.flatMap((o,i)=>n && normAnswer(o)===n ? [i] : []);
    // In text answer keys, O/X may omit the label and long choices may wrap.
    const matched=exact.length ? exact : opts.flatMap((o,i)=>{
      const on=normAnswer(o);
      return (/^[ox]$/i.test(n) && new RegExp("^"+n+"(?:\\s*\\(|$)","i").test(o.trim())) ||
        (n.length>=24 && on.startsWith(n)) ? [i] : [];
    });
    const om=answerText.match(/^\s*([①②③④⑤⑥])/) || answerText.match(/^\s*([1-6])\s*(?:번|[.)：:]|$)/);
    const ix=om ? (NUM.includes(om[1]) ? NUM.indexOf(om[1]) : Number(om[1])-1) : -1;
    const answer=matched.length===1 ? matched[0] : matched.length===0 && ix>=0 && ix<opts.length ? ix : null;
    return {topic,type:"mc",q,explain,opts,answer,_warn:answer===null || opts.some(o=>!o)};
  }

  async function handlePdf(file){
    const status = E("pdf-status"), parseButton=E("btn-pdf-parse"), saveButton=E("btn-edit-save");
    if (parseButton.disabled || saveButton.disabled) return;
    parseButton.disabled=true; saveButton.disabled=true; E("pdf-file").disabled=true;
    status.innerHTML = '<span class="spin"></span> PDF를 읽는 중…';
    try {
      const lines = await pdfToLines(file);
      if (!lines.length) throw new Error("PDF에서 글자를 찾지 못했습니다. 스캔 이미지 PDF일 수 있어요.");
      const parsed = parseQuestionsFromLines(lines);
      if (!parsed.length){
        throw new Error("문항 형식(1. 문제 … ①보기 ②보기 …)을 찾지 못했습니다. 아래에서 직접 추가해 주세요.");
      }
      editList = shuffleDeck(parsed);
      renderEditList();
      const warn = parsed.filter(p => p._warn).length;
      status.textContent = parsed.length + "문항 · 문항과 객관식 보기를 섞었습니다." + (warn ? " 정답 미확인 " + warn + "개는 선택한 뒤 저장해 주세요." : " 확인 후 저장해 주세요.");
      toast(parsed.length + "문항을 불러왔습니다. 저장 전에 확인해 주세요.");
    } catch (err){
      status.textContent = "PDF 읽기 실패: " + (err && err.message ? err.message : err);
      toast("PDF를 읽지 못했습니다.");
    } finally { parseButton.disabled=false; saveButton.disabled=false; E("pdf-file").disabled=false; }
  }

  /* ============================ 학생: 입장 ============================ */
  async function studentJoin(c, nick, charId){
    role = "student";
    code = c;
    myNick = nick;
    myChar = charId;
    roomRef = db.ref("rooms/" + code);

    const metaSnap = await roomRef.child("meta").get();
    if (!metaSnap.val()) return { ok:false, msg:"그 코드의 방이 없습니다. 참여 코드를 다시 확인해 주세요." };
    const stateSnap = await roomRef.child("state").get();
    const st = stateSnap.val() || {};
    const studentsSnap = await roomRef.child("students").get();
    const all = studentsSnap.val() || {};
    const keys = Object.keys(all);

    const saved = readStore("gw_student");
    let reuse = (saved && String(saved.code) === String(c) && saved.sid && all[saved.sid]) ? saved.sid : null;
    if (!reuse && keys.some(k => String(all[k].nick || "").trim() === nick.trim())){
      return { ok:false, msg:"이미 같은 닉네임의 학생이 입장해 있습니다. 다른 닉네임을 써 주세요." };
    }
    if (!reuse && st.status !== "lobby"){
      return { ok:false, msg:"이미 레이스가 시작된 방입니다. 선생님께 새 방 코드를 받아 주세요." };
    }
    if (!reuse && keys.length >= MAX_STUDENTS){
      return { ok:false, msg:"이 방은 정원(30명)이 가득 찼습니다." };
    }

    sid = reuse || makeId(10);
    /* 문항을 먼저 받아 두고 화면을 연다 (빈 문제 표시 방지) */
    const qSnap = await roomRef.child("questions").get();
    const qv = qSnap.val();
    questions = Array.isArray(qv) ? qv : (qv ? Object.keys(qv).sort((a,b)=>a-b).map(k=>qv[k]) : []);
    resetStudentLocal();
    attachRoom(c);

    const me = {
      sid, nick: myNick, char: myChar, joinedAt: Date.now(), online: true,
      assets: START_ASSETS, correct: 0, streak: 0, shield: false, dbl: false, answeredIdx: -1
    };
    if (reuse){
      const prev = all[reuse];
      ["assets","correct","streak","shield","dbl","joinedAt"].forEach(f => { if (prev[f] != null) me[f] = prev[f]; });
      me.answeredIdx = prev.answeredIdx == null ? -1 : prev.answeredIdx;
      me.nick = prev.nick || myNick;
      me.char = prev.char || myChar;
      myNick = me.nick; myChar = me.char;
      /* progress·answers·invests·news는 update에 넣지 않아 기존 기록을 그대로 이어간다 */
    } else {
      me.progress = null;
    }
    await refs.students.child(sid).update(me);
    refs.students.child(sid).onDisconnect().update({ online: false });
    db.ref(".info/connected").on("value", s => {
      if (s.val() === true && role === "student" && sid){
        refs.students.child(sid).update({ online: true });
        refs.students.child(sid).onDisconnect().update({ online: false });
      }
    });

    writeStore("gw_student", { code: c, sid, nick: myNick, char: myChar });
    if (st.status === "lobby"){ showScreen("student-lobby"); renderStudentLobby(); }
    /* playing/ended는 attachRoom의 onState가 화면을 연다 */
    return { ok:true };
  }

  function resetStudentLocal(){
    S.idx = -1; S.resolvedIdx = -1; S.phase = ""; S.qRendered = -1;
    S.assets = START_ASSETS; S.correct = 0; S.streak = 0; S.shield = false; S.dbl = false;
    S.pendingPowerup = null; S.topicStats = {}; S.invested = {}; S.eventShown = {}; S.ended = false; S.lastRank = 0;
    S.newsApplied = {}; S.newsSrc = null; S.newsInfo = null; S.eventInfo = null;
    S.investMsg = null;
    S.answeredChoice = null; S.lastDelta = null; S.lastOk = null; S.lastTimeout = false;
    S.answeredIdxLocal = -1;
    S.deadline = 0; S.phaseStartedAt = 0; S.raceStartedAt = 0;
    S.finished = false; S.finishedAt = 0;
    if (S.eventTimer){ clearInterval(S.eventTimer); S.eventTimer = null; }
  }

  function renderStudentLobby(){
    if (role !== "student" || !code) return;
    const c = charOf(myChar);
    E("sl-char").textContent = c.e;
    E("sl-nick").textContent = myNick;
    E("sl-charname").textContent = c.n;
    E("sl-code").textContent = code;
    const list = listStudents();
    E("sl-count").textContent = list.length + " / " + MAX_STUDENTS + "명";
    E("sl-count2").textContent = list.length + "명";
    const grid = E("sl-grid");
    grid.innerHTML = "";
    list.sort((a,b) => (a.joinedAt||0) - (b.joinedAt||0)).forEach(s => {
      const ch = charOf(s.char);
      const d = el("div", "wait-stu" + (s.sid === sid ? " me" : ""));
      d.innerHTML = '<span class="e">' + ch.e + "</span>" + esc(s.nick);
      grid.appendChild(d);
    });
  }

  /* ============================ 학생: 개별 속도 진행 ============================
     단계 전이는 이 학생 브라우저가 자기 타이머로 수행한다.
     진행 상태는 students/{sid}/progress {idx, phase, deadline, raceStartedAt, finished, ...}에 저장돼
     새로고침·재입장 시 이어서 진행할 수 있다. */
  function qCount(){ return Number(state && state.qCount) || questions.length || 0; }
  function progressObj(){
    return {
      idx: S.idx, phase: S.phase, deadline: S.deadline || 0,
      raceStartedAt: S.raceStartedAt || 0,
      finished: !!S.finished, finishedAt: S.finishedAt || 0,
      newsSrc: S.newsSrc == null ? null : S.newsSrc,
      updatedAt: Date.now()
    };
  }
  function writeProgress(extra){
    return writeStudent(Object.assign({ progress: progressObj() }, extra || {}));
  }
  function setPhase(phase, seconds){
    S.phase = phase;
    S.phaseStartedAt = Date.now();
    S.deadline = seconds != null ? Date.now() + Math.round(seconds * 1000) : 0;
    showPhaseUI();
    writeProgress();
    updateHUD();
    renderPastNews();
    startTickLoop();
  }

  function onState(){
    if (role === "teacher"){ renderTeacherLive(); return; }
    if (role !== "student" || !state) return;

    if (state.status === "lobby"){
      S.ended = false;
      if (S.raceStartedAt){ resetStudentLocal(); }
      showScreen("student-lobby");
      renderStudentLobby();
      return;
    }
    if (state.status === "ended" || state.phase === "end"){
      ensureStudentRecord();
      S.ended = true;
      renderStudentEnd();
      return;
    }
    /* playing */
    S.ended = false;
    showScreen("student-play");
    ensureStudentRace();
    updateHUD();
    renderStudentBoard();
    renderPastNews();
    startTickLoop();
  }

  /* 내 기록에서 로컬 상태를 복원한다(재입장·종료 화면용) */
  function restoreFromRecord(me){
    if (!me) return;
    S.assets = Number(me.assets == null ? START_ASSETS : me.assets);
    S.correct = Number(me.correct) || 0;
    S.streak = Number(me.streak) || 0;
    S.shield = !!me.shield; S.dbl = !!me.dbl;
    S.invested = {};
    Object.keys(me.invests || {}).forEach(k => { S.invested[k] = me.invests[k]; });
    S.newsApplied = {};
    Object.keys(me.news || {}).forEach(k => { S.newsApplied[k] = true; });
    S.topicStats = {};
    Object.keys(me.answers || {}).forEach(k => {
      const q = questions[Number(k)];
      if (!q) return;
      S.topicStats[q.topic] = S.topicStats[q.topic] || { ok: 0, total: 0 };
      if (me.answers[k] && me.answers[k].ok) S.topicStats[q.topic].ok++;
    });
  }
  function ensureStudentRecord(){
    if (S.raceStartedAt && S.idx >= 0) return;
    const me = students[sid];
    if (!me) return;
    restoreFromRecord(me);
    const p = me.progress;
    if (p){
      S.idx = Number(p.idx) || 0;
      S.phase = p.phase || "";
      S.raceStartedAt = Number(p.raceStartedAt) || Number(state && state.startedAt) || 0;
      S.finished = !!p.finished;
      S.finishedAt = Number(p.finishedAt) || 0;
      if (Number(me.answeredIdx) === S.idx) S.resolvedIdx = S.idx;
    }
  }

  function ensureStudentRace(){
    if (role !== "student" || !state || state.status !== "playing") return;
    if (S.raceStartedAt === Number(state.startedAt) && S.idx >= 0) return;
    const me = students[sid];
    if (!me) return;   /* 학생 데이터가 도착하면 onStudents에서 다시 시도 */
    resetStudentLocal();
    restoreFromRecord(me);
    S.raceStartedAt = Number(state.startedAt) || Date.now();
    const p = me.progress;
    if (p && Number(p.raceStartedAt) === S.raceStartedAt && Number(p.idx) >= 0){
      resumeProgress(p, me);
    } else {
      S.assets = START_ASSETS; S.correct = 0; S.streak = 0; S.shield = false; S.dbl = false;
      S.invested = {}; S.newsApplied = {}; S.topicStats = {};
      enterReady();
    }
  }

  /* 시작 직후 준비 카운트다운 — 시작 신호 감지·화면 전환 지연이
     첫 문제 제한 시간을 잡아먹지 않게, 카운트다운 뒤에 1번 타이머를 시작한다. */
  function enterReady(deadlineAbs){
    S.idx = 0;
    S.pendingPowerup = null;
    S.newsSrc = null;
    S.phase = "ready";
    S.phaseStartedAt = Date.now();
    S.deadline = deadlineAbs && deadlineAbs > 0 ? deadlineAbs : Date.now() + READY_SECONDS * 1000;
    showPhaseUI();
    writeProgress();
    updateHUD();
    renderPastNews();
    startTickLoop();
  }

  function resumeProgress(p, me){
    S.idx = Math.min(Number(p.idx) || 0, Math.max(0, qCount() - 1));
    S.finished = !!p.finished;
    S.finishedAt = Number(p.finishedAt) || 0;
    if (S.finished){
      S.phase = "end"; S.deadline = 0;
      renderStudentEnd();
      return;
    }
    const remain = Math.max(0, (Number(p.deadline) || 0) - Date.now()) / 1000;
    const phase = p.phase || "question";
    if (phase === "ready"){
      if (remain > 0) enterReady(Number(p.deadline) || 0);
      else enterQuestion(0);
    } else if (phase === "question"){
      enterQuestion(S.idx, Number(p.deadline) || 0);
    } else if (phase === "explain"){
      beginQuestion(S.idx);
      enterExplain();
    } else if (phase === "powerup"){
      beginQuestion(S.idx);
      enterPowerup(remain);
    } else if (phase === "news"){
      beginQuestion(S.idx);
      const src = p.newsSrc == null ? pendingNewsSrc() : Number(p.newsSrc);
      const rec = src == null ? null : (me.news || {})[src];
      if (src == null){ afterPowerup(); return; }
      S.newsSrc = src;
      S.newsInfo = rec
        ? { srcIdx: src, asset: rec.asset, t: rec.t, x: rec.x || "", d: rec.delta, delta: Number(rec.delta) || 0, kind: rec.kind || "skip" }
        : null;
      if (!S.newsInfo){ enterNews(src); return; }
      S.phase = "news";
      S.phaseStartedAt = Date.now();
      S.deadline = Number(p.deadline) || (Date.now() + NEWS_SECONDS * 1000);
      showPhaseUI();
      updateHUD(); renderPastNews(); startTickLoop();
    } else if (phase === "invest"){
      beginQuestion(S.idx);
      if (S.invested[S.idx] != null) nextOrEnd();
      else enterInvest(remain);
    } else if (phase === "event"){
      beginQuestion(S.idx);
      const ev = (me.events || {})[S.idx];
      const iv = (me.invests || {})[S.idx];
      S.phase = "event";
      S.phaseStartedAt = Date.now();
      S.deadline = Number(p.deadline) || (Date.now() + EVENT_SECONDS * 1000);
      showPhaseUI();
      if (ev){
        showEventPopup({ t: ev.t, x: ev.x || "" },
          { label: iv && iv.kind && iv.kind !== "skip" ? ASSET_NAME[iv.kind] + " 투자 결과 반영" : "변동 없음(0원)" },
          Number(ev.total) || 0);
      } else {
        showEventPopup({ t: "🚶 투자를 건너뛰었어요", x: "이번에는 추가 손익이 없어요." }, { label: "변동 없음(0원)" }, 0);
      }
      writeProgress();
      updateHUD(); startTickLoop();
    } else {
      enterQuestion(S.idx);
    }
  }

  /* ---------- 단계 전이 ---------- */
  function enterQuestion(idx, deadlineAbs){
    S.idx = idx;
    S.pendingPowerup = null;
    S.newsSrc = null;
    const already = beginQuestion(idx);
    if (already){ enterExplain(); return; }
    S.phase = "question";
    S.phaseStartedAt = Date.now();
    S.deadline = deadlineAbs && deadlineAbs > 0 ? deadlineAbs : Date.now() + QUESTION_SECONDS * 1000;
    showPhaseUI();
    writeProgress();
    updateHUD();
    renderPastNews();
    startTickLoop();
  }

  function enterExplain(){
    S.phase = "explain";
    S.phaseStartedAt = Date.now();
    S.deadline = 0;
    showPhaseUI();
    writeProgress();
    updateHUD();
    renderPastNews();
  }

  function flowOpts(){
    return { streak: S.streak, shield: S.shield, dbl: S.dbl, idx: S.idx, qCount: qCount(),
             invested: S.invested, newsPlan: state && state.newsPlan, newsApplied: S.newsApplied };
  }
  function powerupKind(){ return powerupKindFor(S.streak, S.shield, S.dbl); }
  function pendingNewsSrc(){ return pendingNewsSrcFor(state && state.newsPlan, S.idx, S.newsApplied); }
  function afterExplainTarget(){ return phaseAfterExplain(flowOpts()); }
  function nextLabelAfterExplain(){
    const t = afterExplainTarget();
    if (t === "powerup") return "파워업 선택으로 →";
    if (t === "news") return "📰 속보 뉴스로 →";
    if (t === "invest") return "투자 단계로 →";
    if (t === "end") return "결과 보기로 →";
    return "다음 문제로 →";
  }
  function advanceFromExplain(){
    if (S.phase !== "explain" || S.finished) return;
    if (powerupKind()){ enterPowerup(); return; }
    afterPowerup();
  }
  function enterPowerup(remainSec){
    const kind = powerupKind();
    if (!kind){ afterPowerup(); return; }
    S.pendingPowerup = kind;
    setPhase("powerup", remainSec != null ? remainSec : POWERUP_SECONDS);
  }
  function afterPowerup(){
    if (phaseAfterPowerup(flowOpts()) === "news"){ enterNews(pendingNewsSrc()); return; }
    afterNews();
  }
  function enterNews(src){
    S.newsSrc = src;
    S.phase = "news";
    S.phaseStartedAt = Date.now();
    S.deadline = Date.now() + NEWS_SECONDS * 1000;
    /* 속보는 내 투자 보유 기준으로 계산한다. 건너뛰었으면 무작위 자산 뉴스를 보여 주되 영향 0원. */
    const iv = S.invested[src] || (students[sid] && students[sid].invests && students[sid].invests[src]) || null;
    const kind = (iv && iv.kind) ? iv.kind : "skip";
    const assets = ["stock", "deposit", "realestate"];
    const asset = assets.includes(kind) ? kind : assets[Math.floor(Math.random() * assets.length)];
    const item = newsItem(asset);
    const delta = kind === asset ? (Number(item.d) || 0) : 0;
    S.newsApplied[src] = true;
    if (delta) S.assets = Math.max(0, S.assets + delta);
    S.newsInfo = { srcIdx: src, asset, t: item.t, x: item.x, d: Number(item.d) || 0, delta, kind };
    showPhaseUI();
    writeProgress({
      assets: S.assets,
      ["news/" + src]: { asset, t: item.t, x: item.x, delta, kind, turn: S.idx, at: Date.now() }
    });
    updateHUD();
    renderPastNews();
    startTickLoop();
  }
  function proceedFromNews(){
    if (S.phase !== "news" || S.finished) return;
    S.newsSrc = null;
    afterNews();
  }
  function afterNews(){
    if (phaseAfterNews(flowOpts()) === "invest"){ enterInvest(); return; }
    nextOrEnd();
  }
  function enterInvest(remainSec){
    setPhase("invest", remainSec != null ? remainSec : INVEST_SECONDS);
  }
  function nextOrEnd(){
    if (S.idx + 1 >= qCount()){ finishRace(); return; }
    enterQuestion(S.idx + 1);
  }
  function finishRace(){
    if (S.finished) return;
    S.finished = true;
    S.finishedAt = Date.now();
    S.phase = "end";
    S.deadline = 0;
    writeProgress();
    renderStudentEnd();
  }

  function beginQuestion(idx){
    S.idx = idx;
    S.qRendered = idx;
    S.answeredChoice = null; S.lastOk = null; S.lastDelta = null; S.lastTimeout = false;
    const q = questions[idx];
    E("sp-q-tag").textContent = (q ? q.topic : "") + " · " + (idx + 1) + "번 문제";
    E("sp-q-text").textContent = q ? q.q : "";
    const box = E("sp-q-options");
    box.innerHTML = "";
    const shortBox = E("sp-q-short");
    const exp = E("sp-q-explain");
    exp.classList.add("hidden"); exp.innerHTML = "";
    E("sp-q-count").classList.add("hidden");
    const nextBtn = E("sp-next-btn");
    if (nextBtn) nextBtn.classList.add("hidden");

    const meStu = students[sid] || {};
    const already = Number(meStu.answeredIdx) === idx && meStu.last && Number(meStu.last.idx) === idx;
    if (already){
      S.resolvedIdx = idx;
      S.answeredIdxLocal = idx;
      S.assets = Number(meStu.assets);
      S.correct = Number(meStu.correct) || 0;
      S.streak = Number(meStu.streak) || 0;
      S.shield = !!meStu.shield; S.dbl = !!meStu.dbl;
      renderAnswered(q, meStu.last.choice, !!meStu.last.ok, Number(meStu.last.delta) || 0, !!meStu.last.timeout);
      shortBox.classList.add("hidden");
      updateHUDAttrs();
      return true;
    }

    S.resolvedIdx = -1;
    if (q && q.type === "mc"){
      shortBox.classList.add("hidden");
      (q.opts || []).forEach((o, i) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "opt";
        b.textContent = NUM[i] + " " + o;
        b.addEventListener("click", () => submitAnswer(i));
        box.appendChild(b);
      });
    } else if (q){
      shortBox.classList.remove("hidden");
      const inp = E("sp-short-input");
      inp.value = ""; inp.disabled = false;
      E("sp-short-btn").disabled = false;
      setTimeout(() => { try { inp.focus(); } catch(e){} }, 150);
    }
    updateHUDAttrs();
    return false;
  }

  function updateHUDAttrs(){
    const c = myCharObj();
    E("sp-hud-char").textContent = c.e + " " + c.n;
    renderMap(E("sp-map"), S.correct, c.e, qCount() || 10);
  }

  function updateHUD(){
    if (role !== "student") return;
    E("sp-hud-q").textContent = (Math.max(0, S.idx) + 1) + " / " + (qCount() || 10);
    E("sp-hud-assets").textContent = "💰 " + fmt(S.assets);
    E("sp-hud-title").textContent = titleFor(S.assets);
    const rk = ranked();
    const pos = rk.findIndex(x => x.sid === sid) + 1;
    let arrow = "";
    if (pos){
      if (S.lastRank){
        const d = S.lastRank - pos;
        if (d > 0) arrow = " ▲" + d;
        else if (d < 0) arrow = " ▼" + Math.abs(d);
      }
      S.lastRank = pos;
    }
    E("sp-hud-rank").textContent = pos ? "🏅 내 순위 " + pos + " / " + rk.length + arrow : "🏅 내 순위 —";
    updateHUDAttrs();
    const parts = [];
    if (S.shield) parts.push("🛡️ 방패 보유 중 (다음 오답 손실 0원)");
    if (S.dbl) parts.push("✨ 더블머니 보유 중 (다음 정답 보상 2배)");
    const tag = E("sp-powerup-tag");
    tag.classList.toggle("hidden", parts.length === 0);
    tag.textContent = parts.join(" · ");
  }

  function renderStudentBoard(){
    if (role !== "student") return;
    const rk = ranked();
    renderLeaderboard(E("sp-leaderboard"), rk, { limit: 5, meSid: sid });
    E("sp-rank-chip").textContent = "TOP 5 · " + rk.length + "명";
  }

  /* ---------- 단계별 화면 ---------- */
  function showPhaseUI(){
    const phase = S.phase;
    const qCard = E("sp-card-question"), pu = E("sp-card-powerup"), inv = E("sp-card-invest"), wait = E("sp-card-wait");
    const newsCard = E("sp-card-news");
    qCard.classList.remove("hidden"); pu.classList.add("hidden"); inv.classList.add("hidden"); wait.classList.add("hidden");
    if (newsCard) newsCard.classList.add("hidden");
    E("sp-powerup-count").textContent = "";
    E("sp-invest-count").textContent = "";
    const nextBtn = E("sp-next-btn");
    if (nextBtn) nextBtn.classList.add("hidden");

    if (phase === "ready"){
      qCard.classList.add("hidden");
      wait.classList.remove("hidden");
      E("sp-wait-text").textContent = "🏁 곧 시작합니다! 준비하세요…";
      return;
    }
    if (phase === "question"){
      E("sp-timer-txt").classList.remove("low");
      return;
    }
    if (phase === "explain"){
      if (nextBtn){
        nextBtn.textContent = nextLabelAfterExplain();
        nextBtn.classList.remove("hidden");
      }
      return;
    }
    if (phase === "powerup"){
      const kind = S.pendingPowerup === "shield" || S.pendingPowerup === "double" ? S.pendingPowerup : powerupKind();
      if (kind){
        S.pendingPowerup = kind;
        pu.classList.remove("hidden");
        const isShield = kind === "shield";
        E("sp-powerup-text").textContent = isShield ? "🛡️ 방패를 받을까요?" : "✨ 더블머니를 받을까요?";
        E("sp-powerup-desc").textContent = isShield
          ? "2연속 정답! 다음에 틀려도 손실이 0원이 되는 방패예요."
          : "3연속 정답! 다음 정답 보상이 2배가 되는 더블머니예요.";
      } else {
        wait.classList.remove("hidden");
        E("sp-wait-text").textContent = "다음 단계로 이동 중…";
      }
      return;
    }
    if (phase === "news"){
      if (newsCard && S.newsInfo) showNewsPhase(S.newsInfo);
      else wait.classList.remove("hidden");
      return;
    }
    if (phase === "invest"){
      if (S.invested[S.idx] == null) inv.classList.remove("hidden");
      else {
        wait.classList.remove("hidden");
        E("sp-wait-text").textContent = (S.investMsg ? S.investMsg + " · " : "") + "다음 단계로 이동 중…";
      }
      return;
    }
    if (phase === "event"){
      wait.classList.remove("hidden");
      E("sp-wait-text").textContent = (S.investMsg ? S.investMsg + " · " : "") + "이벤트 카드를 확인하세요";
    }
  }

  /* ---------- 📰 속보 뉴스 (학생) ---------- */
  function showNewsPhase(n){
    const card = E("sp-card-news");
    if (!card) return;
    const delta = Number(n.delta) || 0;
    const head = E("sp-news-title"), text = E("sp-news-text"), impact = E("sp-news-impact"), cnt = E("sp-news-count");
    if (head) head.textContent = n.t;
    if (text) text.textContent = n.x;
    if (impact){
      let line = "", cls = "news-impact";
      if (n.kind === n.asset){
        line = ASSET_NAME[n.asset] + "에 투자했어요 → 내 자산 " + (delta === 0 ? "변동 없음 (0원)" : fmtSigned(delta));
        cls += delta > 0 ? " plus" : delta < 0 ? " minus" : " zero";
      } else if (n.kind === "skip"){
        line = "투자를 건너뛰었어요 → 영향 없음 (0원)";
        cls += " zero";
      } else {
        line = ASSET_NAME[n.kind] + "에 투자했어요 → 이번 뉴스는 영향 없음 (0원)";
        cls += " zero";
      }
      impact.className = cls;
      impact.textContent = line;
    }
    if (cnt) cnt.textContent = NEWS_SECONDS + "초 뒤 자동으로 넘어갑니다";
    E("sp-card-question").classList.add("hidden");
    E("sp-card-powerup").classList.add("hidden");
    E("sp-card-invest").classList.add("hidden");
    E("sp-card-wait").classList.add("hidden");
    card.classList.remove("hidden");
  }

  /* 지난 속보 — 내 반영 기록(students/{sid}/news)을 플레이 화면 아래쪽에 작게 남긴다.
     지금 뜨는 속보는 제외하고, 다음 문항부터 여기에 정리돼 보인다. */
  function renderPastNews(){
    const card = E("sp-card-past-news"), list = E("sp-past-news-list");
    if (!card || !list) return;
    const me = students[sid] || {};
    const recs = me.news
      ? Object.keys(me.news).map(k => Object.assign({ src: Number(k) }, me.news[k]))
      : [];
    const curSrc = S.phase === "news" ? S.newsSrc : null;
    const past = recs.filter(r => r.src !== curSrc).sort((a, b) => a.src - b.src);
    card.classList.toggle("hidden", past.length === 0);
    list.innerHTML = past.map(r => {
      const dv = Number(r.delta) || 0;
      return '<div class="kv"><span>📰 ' + esc(r.t || "속보") + '</span><b style="color:' +
        (dv > 0 ? "var(--green)" : dv < 0 ? "var(--red)" : "var(--muted)") + '">' +
        (dv === 0 ? "영향 없음 0원" : fmtSigned(dv)) + "</b></div>";
    }).join("");
  }

  function powerupEligible(){
    if (S.pendingPowerup === "chosen") return false;
    return !!powerupKind();
  }

  /* ---------- 채점 / 전송 ---------- */
  async function writeStudent(patch){
    const upd = {};
    Object.keys(patch).forEach(k => { upd["students/" + sid + "/" + k] = patch[k]; });
    try { await roomRef.update(upd); } catch(e){ console.error(e); }
  }

  async function submitAnswer(answer){
    if (S.phase !== "question" || S.finished) return;
    const idx = S.idx;
    if (S.resolvedIdx === idx) return;
    if (S.deadline && Date.now() >= S.deadline){ resolveTimeout(idx); return; }
    const prev = students[sid];
    if (prev && Number(prev.answeredIdx) === idx && prev.last && Number(prev.last.idx) === idx){
      S.resolvedIdx = idx;
      const q0 = questions[idx];
      if (q0) renderAnswered(q0, prev.last.choice, !!prev.last.ok, Number(prev.last.delta) || 0, !!prev.last.timeout);
      enterExplain();
      return;
    }
    const q = questions[idx];
    if (!q) return;
    const rem = remainingSec();
    const ok = isCorrect(q, answer);
    const r = scoreAnswer(q, { ok, rem, idx, qCount: qCount(), shield: S.shield, dbl: S.dbl });

    S.resolvedIdx = idx;
    S.answeredIdxLocal = idx;
    S.answeredChoice = answer;
    S.lastOk = ok; S.lastDelta = r.delta; S.lastTimeout = false;
    if (ok){ S.correct++; S.streak++; if (r.usedDbl) S.dbl = false; S.topicStats[q.topic] = S.topicStats[q.topic] || { ok:0, total:0 }; S.topicStats[q.topic].ok++; }
    else { if (r.usedShield) S.shield = false; S.streak = 0; }
    S.assets = Math.max(0, S.assets + r.delta);
    S.phase = "explain"; S.phaseStartedAt = Date.now(); S.deadline = 0;

    renderAnswered(q, answer, ok, r.delta, false);
    writeStudent({
      assets: S.assets, correct: S.correct, streak: S.streak,
      shield: S.shield, dbl: S.dbl, answeredIdx: idx,
      last: { idx, choice: (typeof answer === "number" ? answer : String(answer)), ok, delta: r.delta, rem, timeout: false, at: Date.now() },
      ["answers/" + idx]: { choice: typeof answer === "number" ? answer : String(answer), ok, delta: r.delta, rem },
      progress: progressObj()
    });
    showPhaseUI();
    updateHUD();
    renderPastNews();
  }

  function renderAnswered(q, choice, ok, delta, timeout){
    const box = E("sp-q-options"), shortBox = E("sp-q-short"), exp = E("sp-q-explain");
    if (q && q.type === "mc"){
      shortBox.classList.add("hidden");
      box.innerHTML = "";
      (q.opts || []).forEach((o, i) => {
        const d = el("div", "opt", NUM[i] + " " + o);
        d.style.cursor = "default";
        if (i === Number(q.answer)) d.classList.add("correct");
        else if (i === choice) d.classList.add("wrong");
        box.appendChild(d);
      });
    } else {
      shortBox.classList.add("hidden");
      const d = el("div", "note", "내 답: " + (choice != null && choice !== "" ? choice : "(입력 없음)"));
      box.appendChild(d);
    }
    const correctText = q && q.type === "mc"
      ? NUM[q.answer] + " " + (q.opts || [])[q.answer]
      : (q && (q.accept || [])[0]) || "";
    exp.className = "explain " + (ok ? "ok" : "no");
    exp.innerHTML = "<b>" + (ok ? "⭕ 정답입니다!" : (timeout ? "⏰ 시간 초과!" : "❌ 아쉬워요.") + " 정답은 " + esc(correctText) + " 입니다.") + "</b>" +
      esc(q ? q.explain : "") +
      (delta != null ? '<div class="delta ' + (delta >= 0 ? "plus" : "minus") + '">' + (ok ? "정답! " : "") + fmtSigned(delta) + "</div>" : "");
    exp.classList.remove("hidden");
    E("sp-q-count").classList.add("hidden");
  }

  function resolveTimeout(idx){
    if (S.resolvedIdx === idx) return;
    const q = questions[idx];
    if (!q) { S.resolvedIdx = idx; return; }
    S.resolvedIdx = idx;
    S.answeredIdxLocal = idx;
    S.lastOk = false; S.lastDelta = S.shield ? 0 : -2000; S.lastTimeout = true;
    if (S.shield) S.shield = false; else S.assets = Math.max(0, S.assets - 2000);
    S.streak = 0;
    S.phase = "explain"; S.phaseStartedAt = Date.now(); S.deadline = 0;
    renderAnswered(q, null, false, S.lastDelta, true);
    writeStudent({
      assets: S.assets, correct: S.correct, streak: S.streak, shield: S.shield, dbl: S.dbl,
      answeredIdx: idx,
      last: { idx, choice: null, ok: false, delta: S.lastDelta, rem: 0, timeout: true, at: Date.now() },
      progress: progressObj()
    });
    showPhaseUI();
    updateHUD();
    renderPastNews();
  }

  /* ---------- 파워업 ---------- */
  async function choosePowerup(take){
    if (S.phase !== "powerup" || S.pendingPowerup === "chosen") return;
    if (take && S.pendingPowerup === "shield") S.shield = true;
    if (take && S.pendingPowerup === "double") S.dbl = true;
    S.pendingPowerup = "chosen";
    updateHUD();
    writeStudent({ shield: S.shield, dbl: S.dbl });
    afterPowerup();
  }

  /* ---------- 투자 + 이벤트 ----------
     투자를 고르면 이벤트 카드가 함께 열린다. '건너뛰기'는 이벤트 없이 변동 0원 보장. */
  async function chooseInvest(kind){
    if (S.phase !== "invest") return;
    const idx = S.idx;
    if (S.invested[idx] != null) return;
    if (S.deadline && Date.now() >= S.deadline) kind = null;   /* 제한 시간 뒤 선택은 건너뛰기 처리 */
    const picked = (kind && kind !== "skip") ? kind : null;
    const out = investOutcome(picked);
    S.assets = Math.max(0, S.assets + out.delta);
    let ev2 = null, total = out.delta;
    if (picked){
      ev2 = randomEvent();
      S.assets = Math.max(0, S.assets + ev2.d);
      total = out.delta + ev2.d;
    }
    S.invested[idx] = { kind: picked || "skip", delta: out.delta, label: out.label };
    S.eventShown[idx] = !!picked;
    S.investMsg = picked
      ? "✅ " + ASSET_NAME[picked] + " 선택 완료 · 반영됐어요"
      : "🚶 건너뛰기 선택 완료 · 변동 0원";
    S.phase = "event";
    S.phaseStartedAt = Date.now();
    S.deadline = Date.now() + EVENT_SECONDS * 1000;

    const patch = {
      assets: S.assets,
      ["invests/" + idx]: { kind: picked || "skip", delta: out.delta, at: Date.now() },
      progress: progressObj()
    };
    if (ev2) patch["events/" + idx] = { t: ev2.t, x: ev2.x, d: ev2.d, total, kind: picked, at: Date.now() };
    writeStudent(patch);

    E("sp-card-invest").classList.add("hidden");
    showPhaseUI();
    if (ev2) showEventPopup(ev2, out, total);
    else showEventPopup({ t:"🚶 투자를 건너뛰었어요", x:"이번에는 추가 손익이 없어요. 신중하게 지키는 선택도 좋은 전략이에요. " }, out, 0);
    updateHUD();
    startTickLoop();
  }

  function applySkipInvest(idx){
    if (S.invested[idx] != null) return;
    chooseInvest(null);
  }

  function showEventPopup(ev2, out, total){
    E("sp-event-title").textContent = ev2.t;
    E("sp-event-text").textContent = ev2.x + " " + out.label;
    const amt = E("sp-event-amt");
    amt.textContent = fmtSigned(total);
    amt.className = "amt " + (total >= 0 ? "plus" : "minus");
    E("sp-event-count").textContent = "확인을 누르면 닫힙니다 · " + EVENT_SECONDS + "초 뒤 자동";
    const pop = E("sp-event-popup");
    pop.classList.add("show");
    let left = EVENT_SECONDS;
    if (S.eventTimer) clearInterval(S.eventTimer);
    S.eventTimer = setInterval(() => {
      left--;
      E("sp-event-count").textContent = "확인을 누르면 닫힙니다 · " + Math.max(0, left) + "초 뒤 자동";
      if (left <= 0) closeEventPopup();
    }, 1000);
  }
  function closeEventPopup(){
    if (S.eventTimer){ clearInterval(S.eventTimer); S.eventTimer = null; }
    E("sp-event-popup").classList.remove("show");
    if (S.phase === "event" && !S.finished) nextOrEnd();
  }

  /* ---------- 타이머 (학생별) ---------- */
  const PHASE_SECONDS = {
    ready: READY_SECONDS,
    question: QUESTION_SECONDS, powerup: POWERUP_SECONDS,
    invest: INVEST_SECONDS, event: EVENT_SECONDS, news: NEWS_SECONDS
  };
  function remainingSec(){
    if (!S.deadline) return 0;
    return Math.max(0, Math.ceil((S.deadline - Date.now()) / 1000));
  }
  function startTickLoop(){
    if (tickTimer) return;
    tickTimer = setInterval(() => {
      if (role !== "student" || !state || state.status !== "playing" || S.finished) return;
      const phase = S.phase;
      const fill = E("sp-timer-fill"), bar = E("sp-timer"), txt = E("sp-timer-txt");
      if (phase === "explain" || !phase){
        if (bar) bar.classList.add("hidden");
        if (txt){ txt.classList.remove("low"); txt.textContent = "해설 확인 중 · 다 읽으면 다음으로 넘어가세요"; }
        return;
      }
      const total = PHASE_SECONDS[phase] || EVENT_SECONDS;
      const left = remainingSec();
      if (bar) bar.classList.remove("hidden");
      if (fill) fill.style.width = Math.min(100, Math.max(0, left / total * 100)) + "%";
      if (bar) bar.classList.toggle("low", left <= 10);
      const label = phase === "ready" ? "시작까지 " : phase === "question" ? "남은 시간 " : phase === "news" ? "속보 뉴스 " : "다음 단계까지 ";
      if (txt){ txt.textContent = label + left + "초"; txt.classList.toggle("low", left <= 10); }

      if (phase === "ready"){
        const wt = E("sp-wait-text");
        if (wt) wt.textContent = "🏁 곧 시작합니다! 준비하세요… " + left;
        if (S.deadline && Date.now() >= S.deadline) enterQuestion(0);
      } else if (phase === "question"){
        const note = E("sp-q-count");
        if (note){
          if (S.resolvedIdx !== S.idx && left > 0 && left <= 5){
            note.textContent = "⏰ 곧 마감됩니다 · " + left + "초";
            note.classList.remove("hidden");
          } else {
            note.classList.add("hidden");
          }
        }
        if (S.deadline && Date.now() >= S.deadline && S.resolvedIdx !== S.idx) resolveTimeout(S.idx);
      } else if (phase === "powerup"){
        if (S.pendingPowerup && S.pendingPowerup !== "chosen"){
          E("sp-powerup-count").textContent = "⏱ " + left + "초 뒤 자동으로 넘어가요";
        }
        if (S.deadline && Date.now() >= S.deadline) choosePowerup(false);
      } else if (phase === "invest"){
        if (S.invested[S.idx] == null){
          E("sp-invest-count").textContent = "⏱ " + left + "초 뒤 자동으로 건너뛰어요(변동 0원)";
        }
        if (S.deadline && Date.now() >= S.deadline) applySkipInvest(S.idx);
      } else if (phase === "news"){
        E("sp-news-count").textContent = left + "초 뒤 자동으로 넘어갑니다";
        if (S.deadline && Date.now() >= S.deadline) proceedFromNews();
      } else if (phase === "event"){
        if (S.deadline && Date.now() >= S.deadline) closeEventPopup();
      }
    }, 250);
  }

  /* ---------- 결과 ---------- */
  function renderStudentEnd(){
    if (S.eventTimer){ clearInterval(S.eventTimer); S.eventTimer = null; }
    const pop = E("sp-event-popup");
    if (pop) pop.classList.remove("show");
    showScreen("student-end");
    const rk = ranked();
    const pos = rk.findIndex(x => x.sid === sid) + 1;
    E("se-assets").textContent = fmt(S.assets);
    E("se-title").textContent = titleFor(S.assets);
    const c = myCharObj();
    E("se-char").textContent = c.e + " " + c.n;
    renderMap(E("se-map"), S.correct, null, qCount() || 10);
    E("se-score").textContent = "맞힌 문제 " + S.correct + " / " + (qCount() || 10) + " · 지도 " + S.correct + "칸";
    E("se-rank").textContent = pos ? pos + "위 / " + rk.length + "명" : "—";
    E("se-board-count").textContent = rk.length + "명";
    renderLeaderboard(E("se-board"), rk, { meSid: sid, title: true });
    const note = E("se-note");
    if (note){
      const others = rk.filter(x => x.sid !== sid && !(x.progress && x.progress.finished)).length;
      if (state && state.status === "ended") note.textContent = "최종 결과입니다.";
      else if (others > 0) note.textContent = "아직 진행 중인 친구가 " + others + "명 있어 순위가 바뀔 수 있어요.";
      else note.textContent = "전원이 완료했어요. 최종 결과입니다.";
    }
    const box = E("se-topics");
    box.innerHTML = "";
    const stats = {};
    questions.forEach(q => { stats[q.topic] = stats[q.topic] || { ok:0, total:0 }; stats[q.topic].total++; });
    Object.keys(stats).forEach(t => {
      const s = S.topicStats[t] || { ok:0 };
      const pct = Math.round((s.ok || 0) / stats[t].total * 100);
      const d = el("div", "stat");
      d.innerHTML = "<span>" + t + "</span><b>" + (s.ok || 0) + " / " + stats[t].total + " (" + pct + "%)</b>";
      box.appendChild(d);
    });
    E("se-msg").textContent = titleMessage(S.assets);
    renderTitleTable(E("se-title-table"), S.assets);
  }


  /* ============================ 이벤트 바인딩 ============================ */
  function bindCommon(){
    E("btn-student-end-exit").addEventListener("click", () => { showScreen("home"); });
  }

  function bindTeacher(){
    E("tauth-tab-new").addEventListener("click", () => {
      E("tauth-tab-new").classList.add("on"); E("tauth-tab-join").classList.remove("on");
      E("tauth-new").classList.remove("hidden"); E("tauth-join").classList.add("hidden");
    });
    E("tauth-tab-join").addEventListener("click", () => {
      E("tauth-tab-join").classList.add("on"); E("tauth-tab-new").classList.remove("on");
      E("tauth-join").classList.remove("hidden"); E("tauth-new").classList.add("hidden");
    });

    E("btn-create-room").addEventListener("click", async () => {
      const btn = E("btn-create-room");
      const status = E("create-status");
      setBusy(btn, true, "방 만드는 중…");
      status.textContent = "";
      try {
        const r = await createRoom(E("new-title").value.trim());
        status.textContent = "방이 만들어졌습니다. 참여 코드 " + r.code;
        await openTeacher(r.code, r.pin);
        toast("참여 코드 " + r.code + " · 강사 키 " + r.pin);
      } catch (err){
        status.textContent = "실패: " + (err && err.message ? err.message : err);
      } finally {
        setBusy(btn, false, "🏫 라이브 방 만들기");
      }
    });

    E("btn-teacher-join").addEventListener("click", async () => {
      const c = E("join-code").value.trim();
      const p = E("join-pin").value.trim();
      const status = E("join-status");
      if (c.length !== 6 || p.length !== 4){ status.textContent = "참여 코드 6자리와 강사 키 4자리를 입력해 주세요."; return; }
      const btn = E("btn-teacher-join");
      setBusy(btn, true, "확인 중…");
      status.textContent = "";
      try {
        const r = await openTeacher(c, p);
        if (!r.ok) status.textContent = r.msg;
      } catch (err){
        status.textContent = "실패: " + (err && err.message ? err.message : err);
      } finally { setBusy(btn, false, "들어가기"); }
    });

    E("btn-resume-room").addEventListener("click", async () => {
      const saved = readStore("gw_teacher");
      if (!saved){ toast("이 기기에 기억된 방이 없습니다."); return; }
      const r = await openTeacher(saved.code, saved.pin);
      if (!r.ok) toast(r.msg);
    });

    E("btn-start-race").addEventListener("click", startRace);
    E("btn-end-race").addEventListener("click", () => {
      if (confirm("레이스를 지금 끝낼까요? 학생 화면이 결과 화면으로 바뀝니다.")) endRace();
    });
    E("btn-back-lobby").addEventListener("click", () => { if (confirm("대기실로 돌아가면 학생 점수가 초기화됩니다. 계속할까요?")) backToLobby(); });
    const csvBtn = E("btn-download-csv");
    if (csvBtn) csvBtn.addEventListener("click", downloadCsv);
    E("btn-restart-race").addEventListener("click", () => { if (confirm("같은 학생들로 처음부터 다시 시작할까요? 점수가 초기화됩니다.")) restartRace(); });
    E("btn-open-edit").addEventListener("click", openEdit);
    E("btn-edit-cancel").addEventListener("click", () => { editing = false; showTeacherView("lobby"); });
    E("btn-edit-save").addEventListener("click", () => saveQuestions());
    E("btn-add-q").addEventListener("click", addQuestion);
    E("btn-shuffle-q").addEventListener("click", () => { editList=shuffleDeck(editList); renderEditList(); E("pdf-status").textContent="문항과 객관식 보기를 다시 섞었습니다. 확인 후 저장해 주세요."; });
    E("btn-load-default").addEventListener("click", () => {
      editList = DEFAULT_QUESTIONS.map(q => Object.assign({}, q));
      renderEditList();
      toast("기본 10문항을 불러왔습니다.");
    });
    E("pdf-file").addEventListener("change", () => { const f=E("pdf-file").files[0]; if (f) handlePdf(f); });
    E("btn-pdf-parse").addEventListener("click", () => {
      const f = E("pdf-file").files[0];
      if (!f){ toast("PDF 파일을 먼저 선택해 주세요."); return; }
      handlePdf(f);
    });
    E("btn-copy-code").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(code); toast("참여 코드 " + code + " 복사 완료"); }
      catch(e){ toast("참여 코드: " + code); }
    });
    E("btn-teacher-exit").addEventListener("click", () => {
      detach();
      role = null;
      showScreen("home");
    });
  }

  function bindStudent(){
    let selChar = "fox";
    buildCharGrid(E("st-char-grid"), selChar, id => { selChar = id; });
    const saved = readStore("gw_student");
    if (saved){
      if (saved.nick) E("st-nick").value = saved.nick;
      if (saved.char && CHARACTERS.some(c => c.id === saved.char)){
        selChar = saved.char;
        buildCharGrid(E("st-char-grid"), selChar, id => { selChar = id; });
      }
    }

    E("btn-student-join").addEventListener("click", async () => {
      const c = E("st-code").value.trim();
      const nick = E("st-nick").value.trim();
      const status = E("st-join-status");
      if (!/^\d{6}$/.test(c)){ status.textContent = "참여 코드 6자리를 정확히 입력해 주세요."; return; }
      if (nick.length < 1){ status.textContent = "닉네임을 입력해 주세요."; return; }
      const btn = E("btn-student-join");
      setBusy(btn, true, "입장 중…");
      status.textContent = "";
      try {
        const r = await studentJoin(c, nick, selChar);
        if (!r.ok) status.textContent = r.msg;
      } catch (err){
        status.textContent = "입장 실패: " + (err && err.message ? err.message : err);
      } finally { setBusy(btn, false, "🚀 대기실 입장"); }
    });

    E("btn-student-leave").addEventListener("click", async () => {
      if (role === "student" && sid){ try { await refs.students.child(sid).remove(); } catch(e){} }
      clearStore("gw_student");
      detach(); role = null; showScreen("home");
    });
    E("btn-student-quit").addEventListener("click", () => {
      if (!confirm("레이스에서 나갈까요? 점수는 그대로 남습니다.")) return;
      detach(); role = null; showScreen("home");
    });

    E("sp-short-btn").addEventListener("click", () => submitAnswer(E("sp-short-input").value));
    E("sp-short-input").addEventListener("keydown", e => { if (e.key === "Enter"){ e.preventDefault(); submitAnswer(E("sp-short-input").value); } });
    E("sp-powerup-yes").addEventListener("click", () => choosePowerup(true));
    E("sp-powerup-no").addEventListener("click", () => choosePowerup(false));
    $$("#sp-card-invest [data-invest]").forEach(b => b.addEventListener("click", () => chooseInvest(b.dataset.invest)));
    E("sp-event-ok").addEventListener("click", closeEventPopup);
    const nextBtn = E("sp-next-btn");
    if (nextBtn) nextBtn.addEventListener("click", advanceFromExplain);
    const newsNext = E("sp-news-next");
    if (newsNext) newsNext.addEventListener("click", proceedFromNews);
  }

  function bindEdit(){ /* 이벤트는 renderEditList에서 개별 바인딩 */ }

  /* ============================ 외부 API ============================ */
  return {
    init, createRoom, verifyTeacher, openTeacher, studentJoin,
    startRace, endRace, advance,
    _state: () => state, _students: () => students,
    _parse: parseQuestionsFromLines
  };
})();
