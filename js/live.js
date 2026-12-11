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
    pendingPowerup: null, topicStats: {}, invested: {}, eventShown: {}, lastRank: 0, ended: false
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
        if (role === "student" && S.qRendered !== Number(state.idx)) onState();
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
      updateHUD();
      renderStudentBoard();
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

  /* ============================ 강사: 진행 제어 ============================ */
  function startDriver(){
    if (driverTimer) clearInterval(driverTimer);
    driverTimer = setInterval(() => {
      if (role !== "teacher" || !state) return;
      if (state.status !== "playing") return;
      const now = Date.now();
      const dl = Number(state.deadline || 0);
      if (state.phase === "question"){
        const elapsed = now - Number(state.questionStartedAt || 0);
        const list = listStudents();
        const allAnswered = list.length > 0 && list.every(s => Number(s.answeredIdx) === Number(state.idx));
        if (now >= dl || (allAnswered && elapsed >= MIN_QUESTION_SECONDS * 1000)) advance("auto");
      } else if (dl && now >= dl){
        advance("auto");
      }
    }, 400);
  }

  function setState(patch){
    return refs.state.update(patch);
  }

  function anyPowerupEligible(){
    return listStudents().some(s => (Number(s.streak) === 2 && !s.shield) || (Number(s.streak) === 3 && !s.dbl));
  }

  function nextQuestion(){
    const s = state;
    const next = Number(s.idx) + 1;
    if (next >= Number(s.qCount)){
      setState({ status: "ended", phase: "end", deadline: Date.now(), endedAt: Date.now() });
      return;
    }
    const now = Date.now();
    setState({ idx: next, phase: "question", questionStartedAt: now, deadline: now + QUESTION_SECONDS * 1000 });
  }

  function advance(reason){
    if (!state || state.status !== "playing") return;
    const s = state, now = Date.now();
    if (s.phase === "question"){
      const elapsed = now - Number(s.questionStartedAt || 0);
      if (elapsed < MIN_QUESTION_SECONDS * 1000){
        if (reason !== "auto"){
          toast("문제 단계는 최소 20초 진행합니다");
          setState({ deadline: Number(s.questionStartedAt) + MIN_QUESTION_SECONDS * 1000 });
        }
        return;
      }
      setState({ phase: "explain", deadline: now + EXPLAIN_SECONDS * 1000 });
    } else if (s.phase === "explain"){
      if (anyPowerupEligible()) setState({ phase: "powerup", deadline: now + POWERUP_SECONDS * 1000 });
      else if (INVEST_IDX.includes(Number(s.idx))) setState({ phase: "invest", deadline: now + INVEST_SECONDS * 1000 });
      else nextQuestion();
    } else if (s.phase === "powerup"){
      if (INVEST_IDX.includes(Number(s.idx))) setState({ phase: "invest", deadline: now + INVEST_SECONDS * 1000 });
      else nextQuestion();
    } else if (s.phase === "invest"){
      setState({ phase: "event", deadline: now + EVENT_SECONDS * 1000 });
    } else if (s.phase === "event"){
      nextQuestion();
    }
  }

  function startRace(){
    if (!state) return;
    const n = listStudents().length;
    if (n === 0){ toast("학생이 입장해야 시작할 수 있어요"); return; }
    if (!questions.length){ toast("문항을 먼저 준비해 주세요"); return; }
    const now = Date.now();
    refs.state.update({
      status: "playing", phase: "question", idx: 0, qCount: questions.length,
      questionStartedAt: now, deadline: now + QUESTION_SECONDS * 1000, startedAt: now, endedAt: 0
    });
    showTeacherView("live");
  }

  function endRace(){
    if (!state) return;
    setState({ status: "ended", phase: "end", deadline: Date.now(), endedAt: Date.now() });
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
    });
    return upd;
  }

  function backToLobby(){
    const now = Date.now();
    setState({ status: "lobby", phase: "lobby", idx: 0, deadline: 0, questionStartedAt: 0, startedAt: 0, endedAt: 0 });
    roomRef.update(resetScores());
    showTeacherView("lobby");
  }

  function restartRace(){
    const now = Date.now();
    roomRef.update(Object.assign(resetScores(), {
      "state/status": "playing", "state/phase": "question", "state/idx": 0,
      "state/qCount": questions.length, "state/questionStartedAt": now,
      "state/deadline": now + QUESTION_SECONDS * 1000, "state/startedAt": now, "state/endedAt": 0
    }));
    showTeacherView("live");
  }

  /* ============================ 강사: 진행 화면 렌더 ============================ */
  const PHASE_LABEL = {
    lobby: "대기", question: "문제 진행", explain: "해설 공개", powerup: "파워업 선택",
    invest: "투자 선택", event: "이벤트 카드", end: "종료"
  };

  function renderTeacherLive(){
    if (!role || role !== "teacher" || !state) return;
    if (state.status === "lobby"){ showTeacherView(editing ? "edit" : "lobby"); renderTeacherMeta(); return; }
    if (state.status === "ended" || state.phase === "end"){
      renderFinalBoard();
      showTeacherView("end");
      return;
    }
    showTeacherView("live");
    const s = state, q = questions[Number(s.idx)];
    const list = listStudents();
    const answered = list.filter(x => Number(x.answeredIdx) === Number(s.idx));
    const correct = answered.filter(x => x.last && x.last.ok).length;

    E("t-live-head").textContent = (Number(s.idx) + 1) + " / " + s.qCount + "번 문제";
    E("t-phase-pill").textContent = PHASE_LABEL[s.phase] || s.phase;
    E("t-answered").textContent = "제출 " + answered.length + " / " + list.length + "명" + (answered.length ? " · 정답 " + correct + "명" : "");
    const prog = E("t-progress");
    if (prog) prog.style.width = Math.round((Number(s.idx) + (s.phase === "question" ? 0 : 1)) / Math.max(1, Number(s.qCount)) * 100) + "%";

    if (q){
      E("t-q-tag").textContent = q.topic + " · " + (q.type === "short" ? "단답" : "객관식");
      E("t-q-text").textContent = q.q;
      const box = E("t-q-opts");
      box.innerHTML = "";
      if (q.type === "mc" && Array.isArray(q.opts)){
        q.opts.forEach((o, i) => {
          const d = el("div", "opt", NUM[i] + " " + o);
          d.style.cursor = "default";
          if (s.phase !== "question"){
            if (i === Number(q.answer)) d.classList.add("correct");
          }
          box.appendChild(d);
        });
      } else if (q.type === "short"){
        const d = el("div", "note", "단답형 · 정답: " + ((q.accept || [])[0] || "-"));
        d.classList.remove("hidden");
        box.appendChild(d);
      }
      const ex = E("t-q-explain");
      if (s.phase === "question"){ ex.classList.add("hidden"); }
      else if (q.explain){
        ex.classList.remove("hidden");
        ex.textContent = "💡 " + q.explain;
      }
    }

    /* 다음 버튼 상태 */
    const btn = E("btn-next-phase"), hint = E("t-next-hint");
    btn.disabled = false;
    if (s.phase === "question"){
      const elapsed = (Date.now() - Number(s.questionStartedAt || 0)) / 1000;
      const left = Math.max(0, Math.ceil(MIN_QUESTION_SECONDS - elapsed));
      if (left > 0){
        btn.disabled = true;
        btn.textContent = "다음으로 →";
        hint.textContent = "최소 " + left + "초 후에 넘길 수 있어요";
      } else {
        btn.textContent = "해설 공개로 →";
        hint.textContent = answered.length === list.length && list.length
          ? "전원 제출! 넘기면 해설이 열립니다."
          : "30초 타이머가 끝나면 자동으로 넘어갑니다.";
      }
    } else if (s.phase === "explain"){
      btn.textContent = INVEST_IDX.includes(Number(s.idx)) ? "투자 단계로 →" : "다음 문제로 →";
      hint.textContent = "해설 " + EXPLAIN_SECONDS + "초 후 자동 진행";
    } else if (s.phase === "powerup"){
      btn.textContent = INVEST_IDX.includes(Number(s.idx)) ? "투자 단계로 →" : "다음 문제로 →";
      hint.textContent = "파워업 선택 " + POWERUP_SECONDS + "초 후 자동 진행";
    } else if (s.phase === "invest"){
      btn.textContent = "이벤트 카드로 →";
      hint.textContent = "투자 선택 " + INVEST_SECONDS + "초 후 자동 진행";
    } else {
      btn.textContent = "다음 문제로 →";
      hint.textContent = "이벤트 카드 " + EVENT_SECONDS + "초 후 자동 진행";
    }

    renderLeaderboard(E("t-leaderboard"), ranked(), { limit: 10 });
    E("t-rank-empty").classList.toggle("hidden", list.length > 0);
    E("t-rank-count").textContent = list.length + "명";
    E("t-live-count").textContent = list.length + "명";
    renderStudentCards(answered);
    renderEventList();
  }

  function renderStudentCards(answered){
    const grid = E("t-stu-grid");
    if (!grid) return;
    const rk = ranked();
    const posOf = {};
    rk.forEach((s, i) => posOf[s.sid] = i + 1);
    grid.innerHTML = "";
    Object.keys(students || {}).forEach(k => {
      const s = Object.assign({ sid: k }, students[k]);
      const c = charOf(s.char);
      const d = el("div", "stu" + (s.online === false ? " off" : "") + (Number(s.answeredIdx) === Number(state.idx) ? " answered" : ""));
      const badges = [];
      if (s.shield) badges.push("🛡️");
      if (s.dbl) badges.push("✨");
      if (Number(s.streak) >= 2) badges.push("🔥" + s.streak);
      if (Number(s.answeredIdx) === Number(state.idx)) badges.push(s.last && s.last.ok ? "⭕" : "❌");
      d.innerHTML =
        '<span class="rankbadge">' + (posOf[s.sid] || "-") + "</span>" +
        '<div class="top"><span class="e">' + c.e + '</span><span class="nick">' + esc(s.nick) + "</span></div>" +
        '<div class="money">' + fmt(s.assets) + "</div>" +
        '<div class="meta"><span>정답 ' + (s.correct || 0) + "</span>" + (badges.length ? "<span>" + badges.join(" ") + "</span>" : "") + "</div>";
      grid.appendChild(d);
    });
  }

  function renderEventList(){
    const box = E("t-event-list");
    if (!box) return;
    const idx = Number(state.idx);
    const rows = Object.keys(students || {}).map(k => {
      const s = students[k];
      const ev = s.events && s.events[idx];
      return ev ? { nick: s.nick, char: s.char, ev } : null;
    }).filter(Boolean);
    E("t-ev-count").textContent = rows.length + "명";
    if (!rows.length){
      box.innerHTML = '<div class="empty">' + (INVEST_IDX.includes(idx)
        ? "이번 단계에서 이벤트 카드가 열립니다. 투자 선택 후 표시됩니다."
        : "3·6·9번 문제 뒤 투자 단계에서 이벤트 카드가 열립니다.") + "</div>";
      return;
    }
    box.innerHTML = "";
    rows.forEach(r => {
      const c = charOf(r.char);
      const d = el("div", "kv");
      d.innerHTML = "<span>" + c.e + " " + esc(r.nick) + " · " + esc(r.ev.t || "") + "</span><b style=\"color:" +
        (Number(r.ev.total) >= 0 ? "var(--green)" : "var(--red)") + "\">" + fmtSigned(Number(r.ev.total) || 0) + "</b>";
      box.appendChild(d);
    });
  }

  function renderFinalBoard(){
    const rk = ranked();
    renderLeaderboard(E("t-final-board"), rk, {});
    const n = rk.length;
    E("t-end-sub").textContent = n ? n + "명이 완주했습니다. 1위 " + rk[0].nick + " · " + fmt(rk[0].assets) : "참가자가 없습니다.";
    E("t-end-hint").textContent = "대기실로 돌아가면 같은 학생들이 이어서 다시 달릴 수 있습니다.";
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
        selAns.value = String(Math.min(Number(q.answer) || 0, Math.max(0, (q.opts || []).length - 1)));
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
        else if (f === "answer"){ qq.answer = Number(t.value); }
        else if (f === "accept"){ qq.accept = t.value.split(",").map(x => x.trim()).filter(Boolean); }
        else if (f === "type"){
          qq.type = t.value;
          if (qq.type === "mc" && (!qq.opts || qq.opts.length < 2)) qq.opts = ["", "", "", ""];
          if (qq.type === "mc" && !qq.answer) qq.answer = 0;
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
    editList.push({ topic:"일반", type:"mc", q:"", opts:["","","",""], answer:0, explain:"" });
    renderEditList();
  }

  async function saveQuestions(){
    const clean = editList.map(q => {
      const o = {
        topic: q.topic || "일반",
        type: q.type === "short" ? "short" : "mc",
        q: (q.q || "").trim(),
        explain: (q.explain || "").trim()
      };
      if (o.type === "short"){ o.accept = (q.accept || []).map(s => String(s).trim()).filter(Boolean); }
      else { o.opts = (q.opts || []).map(s => String(s).trim()); o.answer = Number(q.answer) || 0; }
      return o;
    }).filter(q => q.q && (q.type === "short" ? (q.accept || []).length : (q.opts || []).filter(Boolean).length >= 2));

    if (!clean.length){ toast("저장할 문항이 없습니다. 문제와 보기를 채워 주세요."); return; }
    if (clean.length !== editList.length) toast("내용이 비어 있는 문항 " + (editList.length - clean.length) + "개는 제외했습니다.");
    await refs.questions.set(clean);
    await roomRef.update({ "meta/questionCount": clean.length, "state/qCount": clean.length });
    editing = false;
    showTeacherView("lobby");
    renderTeacherMeta();
    toast(clean.length + "문항을 저장했습니다.");
  }

  /* ---------- PDF 파싱 ---------- */
  async function pdfToLines(file){
    if (!window.pdfjsLib) throw new Error("PDF 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.");
    const data = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({
      data, cMapUrl: CMAP_URL, cMapPacked: true, standardFontDataUrl: FONTS_URL, useSystemFonts: true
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

  function parseQuestionsFromLines(lines){
    const out = [];
    let cur = null;
    const qStart = /^\s*(?:문\s*)?(\d{1,2})\s*[\.\)\:]\s*(.*)$/;
    lines.forEach(line => {
      const m = line.match(qStart);
      const looksOption = /^\s*(?:[①②③④⑤⑥]|\(?[1-4]\))\s*\S/.test(line);
      if (m && !looksOption && m[2] && m[2].length > 3){
        if (cur) out.push(cur);
        cur = { num: m[1], lines: [m[2]] };
      } else if (cur){
        if (/^\s*(?:페이지|page)\s*\d+/i.test(line)) return;
        cur.lines.push(line);
      }
    });
    if (cur) out.push(cur);

    return out.map(b => parseBlock(b)).filter(Boolean);
  }

  function parseBlock(b){
    let text = b.lines.join("\n");
    let answerText = "";
    /* 정답 줄 또는 문장 끝의 정답 표기 */
    text = text.replace(/(?:^|\n)\s*(?:정\s*답|답)\s*[:：]?\s*([^\n]*)/g, (m, a) => {
      if (!answerText) answerText = (a || "").trim();
      return "\n";
    });
    if (!answerText){
      const inline = text.match(/정\s*답\s*[:：]\s*([^\n]*)/);
      if (inline) answerText = inline[1].trim();
    }

    const present = NUM.filter(m => text.includes(m));
    let qtext = text, opts = [];
    if (present.length >= 2){
      const parts = text.split(/(?=[①②③④⑤⑥])/);
      qtext = parts[0];
      opts = parts.slice(1).map(p => p.replace(/^[①②③④⑤⑥]\s*/, "").replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 6);
    } else {
      const ls = text.split("\n").map(s => s.trim()).filter(Boolean);
      const found = [];
      ls.forEach((l, i) => {
        const m = l.match(/^(?:\(?([1-4])\)|[1-4]\))\s*(.+)$/);
        if (m && m[2] && m[2].length > 0) found.push({ i, t: m[2] });
      });
      if (found.length >= 2){
        qtext = ls.slice(0, found[0].i).join(" ");
        opts = found.map(x => x.t).slice(0, 4);
      } else {
        qtext = ls.join(" ");
      }
    }
    qtext = qtext.replace(/\s+/g, " ").replace(/^\s*(?:문\s*)?\d{1,2}\s*[\.\)\:]\s*/, "").trim();
    if (!qtext) return null;

    let topic = "일반";
    const tm = qtext.match(/^[\[\(【]?\s*(주식|신용|보험|일반)\s*[\]\)】]?\s*/);
    if (tm){ topic = tm[1]; qtext = qtext.slice(tm[0].length).trim(); }

    const isMc = opts.length >= 2;
    let q = {
      topic, type: isMc ? "mc" : "short", q: qtext,
      explain: "", _warn: !answerText
    };
    if (isMc){
      q.opts = opts;
      q.answer = 0;
      if (answerText){
        const ci = NUM.findIndex(m => answerText.includes(m));
        if (ci >= 0) q.answer = Math.min(ci, opts.length - 1);
        else {
          const n = answerText.match(/[1-6]/);
          if (n) q.answer = Math.min(parseInt(n[0], 10) - 1, opts.length - 1);
          else {
            const norm = normAnswer(answerText);
            const ai = opts.findIndex(o => normAnswer(o) === norm || (norm.length > 1 && normAnswer(o).includes(norm)));
            if (ai >= 0) q.answer = ai;
            else q._warn = true;
          }
        }
      }
    } else {
      q.accept = answerText ? answerText.split(/[,/·、]/).map(s => s.trim()).filter(Boolean) : [];
      if (!q.accept.length) q.accept = [];
    }
    return q;
  }

  async function handlePdf(file){
    const status = E("pdf-status");
    status.innerHTML = '<span class="spin"></span> PDF를 읽는 중…';
    try {
      const lines = await pdfToLines(file);
      if (!lines.length) throw new Error("PDF에서 글자를 찾지 못했습니다. 스캔 이미지 PDF일 수 있어요.");
      const parsed = parseQuestionsFromLines(lines);
      if (!parsed.length){
        throw new Error("문항 형식(1. 문제 … ①보기 ②보기 …)을 찾지 못했습니다. 아래에서 직접 추가해 주세요.");
      }
      editList = parsed;
      renderEditList();
      const warn = parsed.filter(p => p._warn).length;
      status.textContent = parsed.length + "문항을 찾았습니다" + (warn ? " · 정답 미확인 " + warn + "개(직접 확인해 주세요)" : "") + ".";
      toast(parsed.length + "문항을 불러왔습니다. 저장 전에 확인해 주세요.");
    } catch (err){
      status.textContent = "PDF 읽기 실패: " + (err && err.message ? err.message : err);
      toast("PDF를 읽지 못했습니다.");
    }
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
    else if (st.status === "ended"){ showScreen("student-lobby"); }
    return { ok:true };
  }

  function resetStudentLocal(){
    S.idx = -1; S.resolvedIdx = -1; S.phase = ""; S.qRendered = -1;
    S.assets = START_ASSETS; S.correct = 0; S.streak = 0; S.shield = false; S.dbl = false;
    S.pendingPowerup = null; S.topicStats = {}; S.invested = {}; S.eventShown = {}; S.ended = false; S.lastRank = 0;
    S.answeredChoice = null; S.lastDelta = null; S.lastOk = null; S.lastTimeout = false;
    S.answeredIdxLocal = -1;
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

  /* ============================ 학생: 상태 반응 ============================ */
  function onState(){
    if (role === "teacher"){ renderTeacherLive(); return; }
    if (role !== "student" || !state) return;

    if (state.status === "lobby"){
      S.ended = false;
      showScreen("student-lobby");
      renderStudentLobby();
      return;
    }
    if (state.status === "ended" || state.phase === "end"){
      if (!S.ended){ S.ended = true; renderStudentEnd(); }
      else renderStudentBoard();
      return;
    }
    showScreen("student-play");
    const idx = Number(state.idx);
    const phase = state.phase;

    if (phase === "question"){
      if (S.idx !== idx) beginQuestion(idx);
      else if (!S.qRendered) beginQuestion(idx);
      showPhaseUI("question");
    } else {
      if (S.idx !== idx){ beginQuestion(idx); }
      /* 문제 단계를 놓친 경우 시간 초과 처리 */
      if (S.resolvedIdx !== idx) resolveTimeoutIfNeeded(idx);
      showPhaseUI(phase);
    }
    S.phase = phase;
    updateHUD();
    renderStudentBoard();
    startTickLoop();
  }

  function beginQuestion(idx){
    S.idx = idx;
    S.qRendered = idx;
    S.phase = "question";
    S.pendingPowerup = null;
    S.answeredChoice = null; S.lastOk = null; S.lastDelta = null; S.lastTimeout = false;
    const q = questions[idx];
    const c = myCharObj();
    E("sp-q-tag").textContent = (q ? q.topic : "") + " · " + (idx + 1) + "번 문제";
    E("sp-q-text").textContent = q ? q.q : "";
    const box = E("sp-q-options");
    box.innerHTML = "";
    const shortBox = E("sp-q-short");
    const exp = E("sp-q-explain");
    exp.classList.add("hidden"); exp.innerHTML = "";
    E("sp-q-count").classList.add("hidden");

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
      return;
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
  }

  function updateHUDAttrs(){
    const c = myCharObj();
    E("sp-hud-char").textContent = c.e + " " + c.n;
    renderMap(E("sp-map"), S.correct, c.e, (state && state.qCount) || questions.length || 10);
  }

  function updateHUD(){
    if (role !== "student") return;
    E("sp-hud-q").textContent = (S.idx + 1) + " / " + ((state && state.qCount) || questions.length || 10);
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
  function showPhaseUI(phase){
    const qCard = E("sp-card-question"), pu = E("sp-card-powerup"), inv = E("sp-card-invest"), wait = E("sp-card-wait");
    qCard.classList.remove("hidden"); pu.classList.add("hidden"); inv.classList.add("hidden"); wait.classList.add("hidden");
    E("sp-powerup-count").textContent = "";
    E("sp-invest-count").textContent = "";

    if (phase === "question"){
      E("sp-timer-txt").classList.remove("low");
      return;
    }
    if (phase === "explain"){
      wait.classList.remove("hidden");
      E("sp-wait-text").textContent = "친구들이 푸는 중… 해설을 읽고 기다려 주세요";
      return;
    }
    if (phase === "powerup"){
      if (powerupEligible()){
        pu.classList.remove("hidden");
        const isShield = Number(S.streak) === 2 && !S.shield;
        S.pendingPowerup = isShield ? "shield" : "double";
        E("sp-powerup-text").textContent = isShield ? "🛡️ 방패를 받을까요?" : "✨ 더블머니를 받을까요?";
        E("sp-powerup-desc").textContent = isShield
          ? "2연속 정답! 다음에 틀려도 손실이 0원이 되는 방패예요."
          : "3연속 정답! 다음 정답 보상이 2배가 되는 더블머니예요.";
      } else {
        wait.classList.remove("hidden");
        E("sp-wait-text").textContent = "친구들이 파워업을 고르는 중…";
      }
      return;
    }
    if (phase === "invest"){
      if (S.invested[Number(state.idx)] == null){
        inv.classList.remove("hidden");
      } else {
        wait.classList.remove("hidden");
        E("sp-wait-text").textContent = "친구들이 투자하는 중…";
      }
      return;
    }
    if (phase === "event"){
      if (S.invested[Number(state.idx)] == null) applySkipInvest(Number(state.idx));
      wait.classList.remove("hidden");
      E("sp-wait-text").textContent = "이벤트 카드를 확인하세요";
    }
  }

  function powerupEligible(){
    if (S.pendingPowerup === "chosen") return false;
    return (S.streak === 2 && !S.shield) || (S.streak === 3 && !S.dbl);
  }

  /* ---------- 채점 / 전송 ---------- */
  function buildUpdates(patch){ return patch; }

  async function writeStudent(patch){
    const upd = {};
    Object.keys(patch).forEach(k => { upd["students/" + sid + "/" + k] = patch[k]; });
    try { await roomRef.update(upd); } catch(e){ console.error(e); }
  }

  async function submitAnswer(answer){
    const idx0 = Number(state.idx);
    if (S.resolvedIdx === idx0) return;
    const prev = students[sid];
    if (prev && Number(prev.answeredIdx) === idx0 && prev.last && Number(prev.last.idx) === idx0){
      /* 이미 제출한 기록이 있으면 다시 채점하지 않는다 */
      S.resolvedIdx = idx0;
      const q0 = questions[idx0];
      if (q0) renderAnswered(q0, prev.last.choice, !!prev.last.ok, Number(prev.last.delta) || 0, !!prev.last.timeout);
      return;
    }
    const idx = idx0;
    const q = questions[idx];
    if (!q) return;
    const rem = remainingSec();
    const ok = isCorrect(q, answer);
    const r = scoreAnswer(q, { ok, rem, idx, qCount: Number(state.qCount), shield: S.shield, dbl: S.dbl });

    S.resolvedIdx = idx;
    S.answeredIdxLocal = idx;
    S.answeredChoice = answer;
    S.lastOk = ok; S.lastDelta = r.delta; S.lastTimeout = false;
    if (ok){ S.correct++; S.streak++; if (r.usedDbl) S.dbl = false; S.topicStats[q.topic] = S.topicStats[q.topic] || { ok:0, total:0 }; S.topicStats[q.topic].ok++; }
    else { if (r.usedShield) S.shield = false; S.streak = 0; }
    S.assets = Math.max(0, S.assets + r.delta);

    renderAnswered(q, answer, ok, r.delta, false);
    writeStudent({
      assets: S.assets, correct: S.correct, streak: S.streak,
      shield: S.shield, dbl: S.dbl, answeredIdx: idx,
      last: { idx, choice: (typeof answer === "number" ? answer : String(answer)), ok, delta: r.delta, rem, timeout: false, at: Date.now() },
      ["answers/" + idx]: { choice: typeof answer === "number" ? answer : String(answer), ok, delta: r.delta, rem }
    });
    updateHUD();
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

  function resolveTimeoutIfNeeded(idx){
    const q = questions[idx];
    if (!q) { S.resolvedIdx = idx; return; }
    S.resolvedIdx = idx;
    S.lastOk = false; S.lastDelta = S.shield ? 0 : -2000; S.lastTimeout = true;
    if (S.shield) S.shield = false; else S.assets = Math.max(0, S.assets - 2000);
    S.streak = 0;
    renderAnswered(q, null, false, S.lastDelta, true);
    writeStudent({
      assets: S.assets, correct: S.correct, streak: S.streak, shield: S.shield, dbl: S.dbl,
      answeredIdx: idx,
      last: { idx, choice: null, ok: false, delta: S.lastDelta, rem: 0, timeout: true, at: Date.now() }
    });
    updateHUD();
  }

  /* ---------- 파워업 ---------- */
  async function choosePowerup(take){
    const idx = Number(state.idx);
    if (take && S.pendingPowerup === "shield") S.shield = true;
    if (take && S.pendingPowerup === "double") S.dbl = true;
    S.pendingPowerup = "chosen";
    E("sp-card-powerup").classList.add("hidden");
    E("sp-card-wait").classList.remove("hidden");
    E("sp-wait-text").textContent = take ? "파워업을 받았어요! 다음 문제를 기다리는 중…" : "이번 파워업은 건너뛰었어요.";
    updateHUD();
    writeStudent({ shield: S.shield, dbl: S.dbl });
  }

  /* ---------- 투자 + 이벤트 ---------- */
  async function chooseInvest(kind){
    const idx = Number(state.idx);
    if (S.invested[idx] != null) return;
    const out = investOutcome(kind);
    S.assets = Math.max(0, S.assets + out.delta);
    const ev2 = randomEvent();
    S.assets = Math.max(0, S.assets + ev2.d);
    const total = out.delta + ev2.d;
    S.invested[idx] = { kind, delta: out.delta, label: out.label };
    S.eventShown[idx] = true;

    writeStudent({
      assets: S.assets,
      ["invests/" + idx]: { kind: kind || "skip", delta: out.delta, at: Date.now() },
      ["events/" + idx]: { t: ev2.t, x: ev2.x, d: ev2.d, total, kind: kind || "skip", at: Date.now() }
    });

    E("sp-card-invest").classList.add("hidden");
    showEventPopup(ev2, out, total);
    updateHUD();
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
    E("sp-card-wait").classList.remove("hidden");
    E("sp-wait-text").textContent = "다음 문제를 기다리는 중…";
  }

  /* ---------- 타이머 표시 ---------- */
  function remainingSec(){
    if (!state || !state.deadline) return 0;
    return Math.max(0, Math.ceil((Number(state.deadline) - Date.now()) / 1000));
  }
  function startTickLoop(){
    if (tickTimer) return;
    tickTimer = setInterval(() => {
      if (role !== "student" || !state || state.status !== "playing") return;
      const total = state.phase === "question" ? QUESTION_SECONDS
        : state.phase === "explain" ? EXPLAIN_SECONDS
        : state.phase === "powerup" ? POWERUP_SECONDS
        : state.phase === "invest" ? INVEST_SECONDS : EVENT_SECONDS;
      const left = remainingSec();
      const fill = E("sp-timer-fill"), bar = E("sp-timer"), txt = E("sp-timer-txt");
      if (fill) fill.style.width = Math.min(100, Math.max(0, left / total * 100)) + "%";
      if (bar) bar.classList.toggle("low", left <= 10);
      const label = state.phase === "question" ? "남은 시간 " : state.phase === "explain" ? "해설 " : "다음 단계까지 ";
      if (txt){ txt.textContent = label + left + "초"; txt.classList.toggle("low", left <= 10); }
      if (state.phase === "powerup" && S.pendingPowerup && S.pendingPowerup !== "chosen"){
        E("sp-powerup-count").textContent = "⏱ " + left + "초 뒤 자동으로 넘어가요";
      }
      if (state.phase === "invest" && S.invested[Number(state.idx)] == null){
        E("sp-invest-count").textContent = "⏱ " + left + "초 뒤 자동으로 건너뛰어요";
      }
    }, 250);
  }

  /* ---------- 결과 ---------- */
  function renderStudentEnd(){
    showScreen("student-end");
    const rk = ranked();
    const pos = rk.findIndex(x => x.sid === sid) + 1;
    E("se-assets").textContent = fmt(S.assets);
    E("se-title").textContent = titleFor(S.assets);
    const c = myCharObj();
    E("se-char").textContent = c.e + " " + c.n;
    renderMap(E("se-map"), S.correct, null, (state && state.qCount) || 10);
    E("se-score").textContent = "맞힌 문제 " + S.correct + " / " + ((state && state.qCount) || 10) + " · 지도 " + S.correct + "칸";
    E("se-rank").textContent = pos ? pos + "위 / " + rk.length + "명" : "—";
    E("se-board-count").textContent = rk.length + "명";
    renderLeaderboard(E("se-board"), rk, { meSid: sid });
    const box = E("se-topics");
    box.innerHTML = "";
    const tq = questions;
    const stats = {};
    tq.forEach(q => { stats[q.topic] = stats[q.topic] || { ok:0, total:0 }; stats[q.topic].total++; });
    Object.keys(stats).forEach(t => {
      const s = S.topicStats[t] || { ok:0 };
      const pct = Math.round((s.ok || 0) / stats[t].total * 100);
      const d = el("div", "stat");
      d.innerHTML = "<span>" + t + "</span><b>" + (s.ok || 0) + " / " + stats[t].total + " (" + pct + "%)</b>";
      box.appendChild(d);
    });
    E("se-msg").textContent =
      S.assets >= 250000 ? "👑 금융왕 등극! 훌륭해요." :
      S.assets >= 150000 ? "📈 투자자까지 성장했어요!" :
      S.assets >= 80000  ? "💼 직장인 단계예요. 꾸준히 모으면 더 커져요." :
      S.assets >= 30000  ? "💰 저축 실천가예요. 좋은 습관이 쌓이고 있어요." :
                            "🌱 금융 새내기에서 시작했어요. 다시 도전하면 분명 더 커질 거예요!";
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
    E("btn-next-phase").addEventListener("click", () => advance("manual"));
    E("btn-end-race").addEventListener("click", () => {
      if (confirm("레이스를 지금 끝낼까요? 학생 화면이 결과 화면으로 바뀝니다.")) endRace();
    });
    E("btn-back-lobby").addEventListener("click", () => { if (confirm("대기실로 돌아가면 학생 점수가 초기화됩니다. 계속할까요?")) backToLobby(); });
    E("btn-restart-race").addEventListener("click", () => { if (confirm("같은 학생들로 처음부터 다시 시작할까요? 점수가 초기화됩니다.")) restartRace(); });
    E("btn-open-edit").addEventListener("click", openEdit);
    E("btn-edit-cancel").addEventListener("click", () => { editing = false; showTeacherView("lobby"); });
    E("btn-edit-save").addEventListener("click", () => saveQuestions());
    E("btn-add-q").addEventListener("click", addQuestion);
    E("btn-load-default").addEventListener("click", () => {
      editList = DEFAULT_QUESTIONS.map(q => Object.assign({}, q));
      renderEditList();
      toast("기본 10문항을 불러왔습니다.");
    });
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
