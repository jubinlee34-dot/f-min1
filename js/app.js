/* ===== 앱 진입점 ===== */
"use strict";

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyB7-a1vOB4n1DK97BpY7Sh6bJiWN1w39wY",
  authDomain: "live-race-quiz.firebaseapp.com",
  databaseURL: "https://live-race-quiz-default-rtdb.firebaseio.com",
  projectId: "live-race-quiz",
  storageBucket: "live-race-quiz.firebasestorage.app",
  messagingSenderId: "430654594827",
  appId: "1:430654594827:web:693caa2de3cefa2db94c0e"
};

let soloChar = "fox";

function boot(){
  initTheme();
  showScreen("home");

  /* 모드 이동 */
  $$("[data-go]").forEach(b => b.addEventListener("click", () => {
    const go = b.dataset.go;
    if (go === "teacher"){
      showScreen("teacher-auth");
      const saved = readStore("gw_teacher");
      const resume = document.getElementById("btn-resume-room");
      if (saved && resume){
        resume.textContent = "최근 방(" + saved.code + ")으로 들어가기";
        resume.classList.remove("hidden");
      } else if (resume){
        resume.classList.add("hidden");
      }
    } else if (go === "student"){
      showScreen("student-join");
      const saved = readStore("gw_student");
      if (saved && saved.code) document.getElementById("st-code").value = String(saved.code);
    } else if (go === "solo"){
      showScreen("solo-setup");
      buildCharGrid(document.getElementById("solo-char-grid"), soloChar, id => { soloChar = id; });
    } else if (go === "home"){
      showScreen("home");
    }
  }));

  /* 1인 체험판 */
  Solo.bind();
  document.getElementById("btn-solo-start").addEventListener("click", () => Solo.start(soloChar));

  /* Firebase */
  try {
    if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
    const db = firebase.database();
    Live.init(db);
  } catch (err){
    console.error("Firebase 초기화 실패", err);
    toast("실시간 서버 연결에 실패했습니다. 1인 체험판은 그대로 사용할 수 있어요.", 4000);
  }
}

document.addEventListener("DOMContentLoaded", boot);
