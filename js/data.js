/* ===== 금융왕 키우기 — 공용 데이터와 규칙 ===== */
"use strict";

/* 노션 1인 체험판 원본 문항 그대로 (주식 2 / 신용 2 / 보험 2 / 일반 4) */
const DEFAULT_QUESTIONS = [
  { topic:"주식", type:"mc", q:"한 종목에만 투자하는 것보다 여러 종목에 나누어 투자하는 이유로 가장 적절한 것은?",
    opts:["수익을 무조건 높이기 위해서","위험을 분산하기 위해서","세금을 내지 않기 위해서","주가를 올리기 위해서"], answer:1,
    explain:"한 종목에 몰아 투자하면 그 종목이 떨어질 때 손실이 커집니다. 나누어 투자하면 위험을 줄일 수 있습니다." },
  { topic:"주식", type:"mc", q:"주식을 샀을 때 주주가 얻는 대표적인 권리로 가장 적절한 것은?",
    opts:["은행 이자를 받는 권리","배당과 의결권","보험금을 받는 권리","원금을 보장받는 권리"], answer:1,
    explain:"주주는 회사의 이익이 나면 배당을 받을 수 있고, 주주총회에서 의결권을 행사할 수 있습니다. 원금은 보장되지 않습니다." },
  { topic:"신용", type:"mc", q:"신용점수를 잘 관리하기 위해 가장 중요한 습관은?",
    opts:["대출을 자주 받기","카드 대금을 기한 안에 갚기","여러 카드를 한 번에 만들기","연체를 오래 두기"], answer:1,
    explain:"연체 없이 제때 갚는 기록이 신용점수에 좋은 영향을 줍니다. 연체는 점수를 떨어뜨립니다." },
  { topic:"신용", type:"mc", q:"대출을 받을 때 이자율 외에 함께 확인해야 하는 것으로 가장 적절한 것은?",
    opts:["대출 광고 문구","상환 방식과 중도상환수수료","대출 직원의 이름","은행 건물 크기"], answer:1,
    explain:"같은 금액을 빌려도 갚는 방식과 수수료에 따라 총 부담이 달라집니다. 조건을 꼼꼼히 비교해야 합니다." },
  { topic:"보험", type:"mc", q:"보험의 기본 역할로 가장 적절한 것은?",
    opts:["돈을 불리는 투자 상품","갑작스러운 위험에 대비하는 것","세금을 없애는 방법","원금을 보장하는 저축"], answer:1,
    explain:"보험은 사고나 질병처럼 갑작스러운 위험이 생겼을 때 경제적 부담을 나누어 대비하는 것입니다." },
  { topic:"보험", type:"mc", q:"실손의료보험에 대한 설명으로 가장 적절한 것은?",
    opts:["실제 부담한 의료비를 약관 범위에서 보상한다","낸 보험료를 모두 돌려준다","모든 병원비를 무조건 전액 보상한다","가입하면 질병에 걸리지 않는다"], answer:0,
    explain:"실손의료보험은 실제로 낸 의료비 가운데 약관에서 정한 범위와 한도 안에서 보상합니다." },
  { topic:"일반", type:"mc", q:"물가가 오르면 돈의 가치는 어떻게 되나요?",
    opts:["돈의 가치가 올라간다","돈의 가치가 떨어진다","돈의 가치와 관계가 없다","물건값이 싸진다"], answer:1,
    explain:"물가가 오르면 같은 돈으로 살 수 있는 물건이 줄어들어 돈의 실질 가치가 떨어집니다." },
  { topic:"일반", type:"mc", q:"예금자보호제도에 대한 설명으로 가장 적절한 것은?",
    opts:["모든 금융상품의 손실을 보장한다","금융회사가 문을 닫아도 일정 한도까지 예금을 보호한다","주식 투자 손실을 보장한다","대출금을 대신 갚아준다"], answer:1,
    explain:"예금자보호제도는 금융회사가 영업정지나 파산 등으로 예금을 지급하지 못할 때 일정 한도까지 보호하는 제도입니다." },
  { topic:"일반", type:"short", q:"이자에 이자가 붙어 돈이 불어나는 방식을 두 글자로 쓰세요.",
    accept:["복리"], explain:"원금에 붙은 이자에도 다시 이자가 붙는 방식이 복리입니다." },
  { topic:"일반", type:"short", q:"2025년 9월 1일 이후, 보호대상 예금은 금융회사 한 곳에서 1인당 얼마까지 보호되나요? 숫자와 단위를 함께 쓰세요.",
    accept:["1억 원","일억 원","1억","일억","10000만원","10000만","100000000원"], explain:"금융회사별로 1인당 보호대상 예금의 원금과 소정의 이자를 합해 1억 원까지 보호돼요." }
];

/* 이벤트 카드 — 투자를 선택한 학생에게만 열린다. 폭은 ±1,000~2,000원으로 작게(퀴즈가 중심) */
const EVENTS = [
  { t:"🎁 용돈을 받았어요", x:"가족에게 용돈을 받았어요. 알뜰하게 모으면 더 커져요.", d:2000 },
  { t:"📚 책을 샀어요", x:"금융 책을 사서 읽었어요. 지식은 가장 좋은 투자예요.", d:1000 },
  { t:"☕ 간식을 사 먹었어요", x:"친구들과 간식을 사 먹었어요. 작은 지출도 모이면 커져요.", d:-1000 },
  { t:"🎮 게임 아이템을 샀어요", x:"충동적으로 게임 아이템을 샀어요. 다음엔 한 번 더 생각해 봐요.", d:-2000 },
  { t:"💡 절약에 성공했어요", x:"한 달 동안 불필요한 지출을 줄였어요. 절약도 실력이에요.", d:2000 },
  { t:"🚲 자전거를 수리했어요", x:"자전거가 고장 나서 수리비를 냈어요. 예상 못한 지출에 대비해 두는 게 좋아요.", d:-1000 }
];

/* 칭호 — 실제 10문항 자산 분포(시작 1만 · 만점 약 8.7만)에 맞춘 임계값.
   퀴즈를 잘 푼 1등이 투자·속보 운까지 받으면 👑 금융왕(9만원)에 닿는다. */
const TITLES = [[0,"🌱 금융 새내기"],[25000,"💰 저축 실천가"],[50000,"💼 직장인"],[75000,"📈 투자자"],[90000,"👑 금융왕"]];

const CHARACTERS = [
  { id:"fox",   e:"🦊", n:"여우 투자자" },
  { id:"rabbit",e:"🐰", n:"토끼 저축왕" },
  { id:"lion",  e:"🦁", n:"사자 CEO" },
  { id:"panda", e:"🐼", n:"판다 회계사" },
  { id:"frog",  e:"🐸", n:"개구리 분석가" },
  { id:"cat",   e:"🐱", n:"고양이 매니저" },
  { id:"dog",   e:"🐶", n:"강아지 은행원" },
  { id:"owl",   e:"🦉", n:"부엉이 교수" },
  { id:"tiger", e:"🐯", n:"호랑이 펀드매니저" },
  { id:"koala", e:"🐨", n:"코알라 자산가" },
  { id:"bear",  e:"🐻", n:"곰 저축은행장" },
  { id:"chick", e:"🐤", n:"병아리 주식초보" }
];

const START_ASSETS = 10000;
const READY_SECONDS = 3;           // 레이스 시작 직후 첫 문제 전 준비 카운트다운
const QUESTION_SECONDS = 30;
const EXPLAIN_SECONDS = 10;        // 1인 체험판 해설 자동 진행 초
const POWERUP_SECONDS = 10;
const INVEST_SECONDS = 15;
const EVENT_SECONDS = 8;
const NEWS_SECONDS = 12;           // 📰 속보 뉴스 단계 자동 진행 초
const INVEST_IDX = [2,5,8];        // 3·6·9번 문제 뒤 투자
const NEWS_GAP = [2,3];            // 투자 2~3문항 뒤 속보
const MAX_STUDENTS = 30;

/* 자산 이름 — 속보 뉴스·투자 화면에서 공용 */
const ASSET_NAME = { deposit:"🏦 예금", realestate:"🏠 부동산", stock:"📈 주식", skip:"건너뛰기" };

const fmt = n => Math.round(n).toLocaleString("ko-KR") + "원";
const fmtSigned = n => (n >= 0 ? "+" : "−") + fmt(Math.abs(n));
const titleFor = a => { let t = TITLES[0][1]; for (const [min,name] of TITLES) if (a >= min) t = name; return t; };
const charById = id => CHARACTERS.find(c => c.id === id) || CHARACTERS[0];
const speedBonus = rem => Math.max(0, Math.min(2000, Math.round(2000 * Math.max(0,rem) / QUESTION_SECONDS / 100) * 100));

function normAnswer(s){ return String(s == null ? "" : s).replace(/\s+/g, "").replace(/[()（）]/g, "").replace(/(\d),(?=\d)/g, "$1").toLowerCase(); }
function isCorrect(q, userAnswer){
  if (q.type === "short" || q.type === "sa") {
    const u = normAnswer(userAnswer);
    if (!u) return false;
    return (q.accept || []).some(a => normAnswer(a) === u);
  }
  return Number(userAnswer) === Number(q.answer);
}

/* 한 문항 채점 — 순수 함수. 남은 초(rem)는 제출 시점 기준 */
function scoreAnswer(q, { ok, rem, idx, qCount, shield, dbl }){
  let delta = 0, usedShield = false, usedDbl = false, base = 0, bonus = 0, mult = 1;
  if (ok){
    base = 5000;
    bonus = speedBonus(rem);
    mult = (idx === qCount - 1) ? 2 : 1;     // 마지막 문제 2배
    let reward = (base + bonus) * mult;
    if (dbl){ reward *= 2; usedDbl = true; }
    delta = reward;
  } else {
    if (shield){ usedShield = true; delta = 0; }
    else delta = -2000;
  }
  return { delta, usedShield, usedDbl, base, bonus, mult };
}

/* 투자 결과 — 세 선택의 기댓값은 모두 +2,000원, 위험 폭만 다르다(퀴즈가 기본 중심).
   건너뛰기는 추가 손익 0원이 보장된다. */
function investOutcome(kind){
  if (kind === "deposit")    return { delta: 2000, label: "🏦 예금: 안전하게 +2,000원" };
  if (kind === "realestate"){ const up = Math.random() < 0.5; return { delta: up ? 6000 : -2000, label: "🏠 부동산: " + (up ? "+6,000원" : "−2,000원") }; }
  if (kind === "stock"){      const up = Math.random() < 0.5; return { delta: up ? 8000 : -4000, label: "📈 주식: " + (up ? "+8,000원" : "−4,000원") }; }
  return { delta: 0, label: "투자를 건너뛰었어요. 변동 없음(0원)" };
}
function randomEvent(){ return EVENTS[Math.floor(Math.random() * EVENTS.length)]; }

/* ===== 📰 속보 뉴스 — 투자 2~3문항 뒤에 도착하는 거시경제·금융 리스크 뉴스 =====
   해당 자산에 투자한 학생에게만 손익이 붙고, 다른 자산·건너뛰기 학생은 0원. */
const NEWS = {
  stock: [
    { t:"🚨 AI 금융 사이트 해킹 발생!", x:"금융 리스크가 확산되며 주식 투자자들의 손실 우려가 커졌어요.", d:-4000 },
    { t:"📈 반도체 수출 호조, 증시 상승", x:"대기업 실적이 예상보다 좋게 나오며 주식 시장이 들썩였어요.", d:6000 },
    { t:"🏛️ 기준금리 인하 발표", x:"금리가 내리면 기업의 이자 부담이 줄어 주식에 좋다는 평가가 나옵니다.", d:4000 },
    { t:"📉 미국 금리 인상 신호", x:"해외 금리 불안으로 국내 주식 시장이 흔들렸어요.", d:-3000 }
  ],
  deposit: [
    { t:"🏦 예금 금리 0.2%p 인상", x:"은행들이 예금 금리를 올려 예금에 둔 돈이 조금 더 불었어요.", d:1500 },
    { t:"💵 안전자산 선호 확대", x:"불안한 시장에서 예금으로 돈이 몰려 이자가 더 붙었어요.", d:1000 },
    { t:"💡 예금 금리 동결", x:"금리가 그대로여서 예금에 둔 돈은 변동이 없어요. 안전하지만 크게 늘지도 않아요.", d:0 }
  ],
  realestate: [
    { t:"🏗️ 부동산 규제 완화 발표", x:"거래 규제가 풀리며 집값이 오를 것이라는 기대가 커졌어요.", d:5000 },
    { t:"📉 집값 하락, 거래 급감", x:"금리 부담으로 집을 사려는 사람이 줄어 부동산 가격이 내렸어요.", d:-3000 },
    { t:"🚇 신도시 개발 계획 확정", x:"새 교통망 발표로 인근 부동산이 주목받았어요.", d:4000 },
    { t:"🏚️ 상가 공실 증가", x:"빈 상가가 늘어 임대 수익이 줄었다는 소식이 전해졌어요.", d:-2000 }
  ]
};
function newsItem(asset, rnd){
  const pool = NEWS[asset] || NEWS.stock;
  const i = Math.floor((rnd ? rnd() : Math.random()) * pool.length) % pool.length;
  return pool[i];
}
/* 투자 시점(INVEST_IDX) → 속보 발동 문항 인덱스. 2~3문항 뒤, 마지막 문항을 넘지 않는다. */
function buildNewsPlan(investIdx, qCount, rnd){
  const r = rnd || Math.random;
  const plan = {};
  (investIdx || INVEST_IDX).forEach(i => {
    let turn = i + (r() < 0.5 ? NEWS_GAP[0] : NEWS_GAP[1]);
    if (turn > qCount - 1) turn = qCount - 1;
    if (turn <= i) turn = i + 1;
    plan[i] = turn;
  });
  return plan;
}
function newsSourceAt(plan, idx){
  const keys = Object.keys(plan || {});
  for (const k of keys) if (Number(plan[k]) === Number(idx)) return Number(k);
  return null;
}
/* 칭호 안내 문구 — 결과 화면 공용 */
function titleMessage(a){
  const t = titleFor(a);
  if (t.indexOf("👑") >= 0) return "👑 금융왕 등극! 퀴즈 실력에 투자·속보 판단까지 더해 9만원을 넘었어요.";
  if (t.indexOf("📈") >= 0) return "📈 투자자까지 성장했어요! 조금만 더 모으면 금융왕이에요.";
  if (t.indexOf("💼") >= 0) return "💼 직장인 단계예요. 꾸준히 모으면 더 커져요.";
  if (t.indexOf("💰") >= 0) return "💰 저축 실천가예요. 좋은 습관이 쌓이고 있어요.";
  return "🌱 금융 새내기에서 시작했어요. 다시 도전하면 분명 더 커질 거예요!";
}


/* ===== 학생 개별 속도 단계 전이 판정 (순수 함수) =====
   순서: 해설 → [파워업] → [속보] → [투자] → 다음 문제/종료 */
function powerupKindFor(streak, shield, dbl){
  if (streak === 2 && !shield) return "shield";
  if (streak === 3 && !dbl) return "double";
  return null;
}
function pendingNewsSrcFor(plan, idx, applied){
  const src = newsSourceAt(plan, idx);
  if (src == null || (applied && applied[src])) return null;
  return src;
}
function phaseAfterNews(o){
  if (INVEST_IDX.includes(o.idx) && !(o.invested && o.invested[o.idx] != null)) return "invest";
  return o.idx + 1 >= o.qCount ? "end" : "next";
}
function phaseAfterPowerup(o){
  return pendingNewsSrcFor(o.newsPlan, o.idx, o.newsApplied) != null ? "news" : phaseAfterNews(o);
}
function phaseAfterExplain(o){
  if (powerupKindFor(o.streak, o.shield, o.dbl)) return "powerup";
  return phaseAfterPowerup(o);
}

/* 순위: 자산 → 정답 수 → 먼저 입장 */
function rankStudents(list){
  return [...list].sort((a,b) =>
    (b.assets - a.assets) || (b.correct - a.correct) || ((a.joinedAt || 0) - (b.joinedAt || 0)) || String(a.nick).localeCompare(String(b.nick))
  );
}

const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
function el(tag, cls, text){ const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
function esc(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c])); }
