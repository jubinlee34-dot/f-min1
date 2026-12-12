/* ===== 화면 전환 · 공통 UI ===== */
"use strict";

const SCREENS = ["home","teacher-auth","teacher","student-join","student-lobby","student-play","student-end","solo-setup","solo","solo-end"];

function showScreen(name){
  SCREENS.forEach(s => {
    const n = document.getElementById("screen-" + s);
    if (n) n.classList.toggle("hidden", s !== name);
  });
  window.scrollTo({ top: 0, behavior: "auto" });
}

function systemTheme(){
  try { return (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light"; }
  catch(e){ return "light"; }
}
function currentTheme(){ return document.documentElement.getAttribute("data-theme") || systemTheme(); }
function applyTheme(theme){
  if (theme === "light" || theme === "dark") document.documentElement.setAttribute("data-theme", theme);
  else document.documentElement.removeAttribute("data-theme");
  const dark = currentTheme() === "dark";
  $$("[id^='theme-btn']").forEach(b => { b.textContent = dark ? "☀️" : "🌙"; b.title = dark ? "밝은 화면으로" : "어두운 화면으로"; });
}
function initTheme(){
  let t = null;
  try { t = localStorage.getItem("gw_theme"); } catch(e){}
  applyTheme(t || systemTheme());
  $$("[id^='theme-btn']").forEach(b => b.addEventListener("click", () => {
    const next = currentTheme() === "dark" ? "light" : "dark";
    applyTheme(next);
    try { localStorage.setItem("gw_theme", next); } catch(e){}
  }));
}

let toastTimer = null;
function toast(msg, ms){
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), ms || 2200);
}

/* 10칸 지도 */

function renderMap(container, correctCount, charEmoji, total){
  if (!container) return;
  const n = total || 10;
  container.innerHTML = "";
  for (let i = 0; i < n; i++){
    const s = document.createElement("span");
    if (i < correctCount){ s.textContent = "⭐"; s.className = "done"; }
    else if (i === correctCount){ s.className = "now"; s.textContent = charEmoji || "📍"; if (charEmoji) s.innerHTML = '<span class="me">' + charEmoji + "</span>"; }
    else { s.textContent = String(i + 1); }
    container.appendChild(s);
  }
}

/* 리더보드 */
function renderLeaderboard(ol, ranked, opts){
  if (!ol) return;
  opts = opts || {};
  const limit = opts.limit || ranked.length;
  const list = ranked.slice(0, limit);
  ol.innerHTML = "";
  if (!list.length){
    ol.innerHTML = '<div class="empty">아직 참가자가 없습니다.</div>';
    return;
  }
  list.forEach((s, i) => {
    const li = document.createElement("li");
    if (i === 0) li.classList.add("top1");
    if (opts.meSid && s.sid === opts.meSid) li.style.background = "rgba(245,166,35,.10)";
    const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : String(i + 1);
    const c = charById(s.char);
    li.innerHTML =
      '<span class="pos">' + medal + "</span>" +
      '<span class="e">' + c.e + "</span>" +
      '<span class="nm">' + esc(s.nick) + (opts.meSid && s.sid === opts.meSid ? " <span class=\"tag\">(나)</span>" : "") +
        (opts.title ? ' <span class="tt">' + esc(titleFor(s.assets)) + "</span>" : "") +
        (opts.mapTotal ? ' <span class="mp">🗺 ' + (Number(s.correct) || 0) + "/" + Number(opts.mapTotal) + "칸</span>" : "") +
        (opts.correct ? ' <span class="mp">⭕ 정답 ' + (Number(s.correct) || 0) + "개</span>" : "") + "</span>" +
      '<span class="am">' + fmt(s.assets) + "</span>";
    ol.appendChild(li);
  });
}

/* 캐릭터 그리드 */
function buildCharGrid(container, selectedId, onSelect){
  if (!container) return;
  container.innerHTML = "";
  CHARACTERS.forEach(c => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "char" + (c.id === selectedId ? " sel" : "");
    b.dataset.char = c.id;
    b.innerHTML = '<span class="e">' + c.e + '</span><span class="n">' + c.n + "</span>";
    b.addEventListener("click", () => {
      $$(".char", container).forEach(x => x.classList.toggle("sel", x.dataset.char === c.id));
      onSelect(c.id);
    });
    container.appendChild(b);
  });
}

function makeId(len){
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  const rnd = window.crypto && crypto.getRandomValues ? crypto.getRandomValues(new Uint32Array(len)) : null;
  for (let i = 0; i < len; i++) s += chars[(rnd ? rnd[i] : Math.floor(Math.random() * 1e9)) % chars.length];
  return s;
}
function pad(n, len){ return String(n).padStart(len, "0"); }

function readStore(key){
  try { return JSON.parse(localStorage.getItem(key) || "null"); } catch(e){ return null; }
}
function writeStore(key, val){
  try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch(e){ return false; }
}
function clearStore(key){
  try { localStorage.removeItem(key); } catch(e){}
}

function setBusy(btn, busy, label){
  if (!btn) return;
  if (busy){
    btn.dataset.label = btn.textContent;
    btn.disabled = true;
    btn.innerHTML = '<span class="spin"></span> ' + (label || "처리 중…");
  } else {
    btn.disabled = false;
    btn.textContent = btn.dataset.label || label || "확인";
  }
}
