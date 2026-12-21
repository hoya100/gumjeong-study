// © 2026 새벽반. All rights reserved.
// 허락 없이 복제·재배포·상업적 이용·AI 학습용 수집을 금지합니다.
// =============================================================
// 새벽반 - 동작 코드
// 흐름: 설정 불러오기 → 홈(과목) → 과목(단원·약점) → 퀴즈 → 결과
// 문제 종류: 4지선다(기본), 흐름(사건 순서 배열, type: "order")
// =============================================================

// 버전: index.html에 적은 app.js?v=숫자를 그대로 읽어와요.
// 데이터 파일(config.json, history.json)을 받을 때도 이 숫자를 붙여서,
// 사이트를 고친 뒤 옛날 데이터가 섞여 나오는 걸 막아요. 숫자는 index.html 한 곳에서만 바꾸면 돼요.
const APP_VERSION = (() => {
  try {
    return new URL(document.currentScript.src).searchParams.get("v") || "dev";
  } catch (e) {
    return "dev";
  }
})();
const withVersion = (url) => url + (url.includes("?") ? "&" : "?") + "v=" + APP_VERSION;

// 어디서든 예상 못 한 오류가 나면 빈 화면 대신 안내를 보여줘요.
// 사용자는 왜 멈췄는지 모르면 그냥 떠나요. 무엇을 하면 되는지 알려주는 게 중요해요.
function showError() {
  const banner = document.getElementById("error-banner");
  if (banner) banner.hidden = false;
}
window.addEventListener("error", showError);
window.addEventListener("unhandledrejection", showError);

// 한 번 퀴즈를 시작했을 때 풀 문제 수.
// 너무 많으면 지쳐서 중간에 나가요. 10문제면 5분 안쪽이라 부담이 적어요.
const QUESTIONS_PER_ROUND = 10;

// 복습은 밀린 게 많아도 한 번에 20문제까지만. 너무 많으면 시작할 엄두가 안 나요.
const REVIEW_PER_ROUND = 20;

// 약점이라고 판단하려면 그 단원에서 최소 몇 문제는 풀어봐야 해요.
// 2~3문제로 "약점"이라고 하면 우연히 틀린 걸 약점으로 오해하게 돼요. 5문제는 풀어야 믿을 만해요.
const MIN_SEEN_FOR_WEAK = 5;

// 간격 반복: 틀린 문제를 1일 → 3일 → 7일 뒤에 다시 내줘요.
// 사람은 잊어버리기 직전에 다시 볼 때 가장 오래 기억해요.
// 세 번 연속으로 제때 맞히면 "이제 안다"고 보고 복습 목록에서 빼요.
const REVIEW_GAPS = [1, 3, 7];

// 프로그램이 "지금 어떤 상태인지" 기억하는 곳이에요.
// 화면을 그릴 때 항상 여기 값을 보고 그려요.
const state = {
  config: null,      // config.json 내용 (과목 목록, 링크들)
  cache: {},         // 과목별로 불러온 문제 (한 번 불러오면 다시 안 불러와요)
  subject: null,     // 지금 보고 있는 과목
  questions: [],     // 이번 판에 풀 문제들
  index: 0,          // 몇 번째 문제를 보고 있는지 (0부터 셈)
  correctCount: 0,   // 맞힌 개수
  roundWrong: [],    // 이번 판에서 틀린 문제들 (결과 화면에 보여줄 용도)
  answered: false,   // 지금 문제에 답을 했는지
  picked: [],        // 흐름 문제에서 지금까지 누른 사건들 (순서대로)
  mode: "all",       // "all" 전체 | "unit" 단원 | "wrong" 오답노트 | "review" 복습 | "flow" 흐름
  unit: null,        // 단원 모드일 때 고른 단원 이름
};

const MODE_LABEL = {
  all: "전체 범위", unit: "", wrong: "오답노트", review: "오늘의 복습", flow: "흐름 문제",
  today: "오늘의 학습", again: "틀린 문제 다시", reviewAll: "오늘의 복습", wrongAll: "오답노트",
};
// 여러 과목 문제가 한 판에 섞이는 모드. 문제마다 과목 이름을 붙이고, 끝나면 홈으로 돌아가요.
const MIXED_MODES = ["today", "again", "reviewAll", "wrongAll"];
const isMixed = (mode) => MIXED_MODES.includes(mode);

// 하루 목표로 고를 수 있는 문제 수. 기본은 20문제(약 10분).
const DAILY_GOALS = [10, 20, 30, 50];
const DEFAULT_GOAL = 20;

// -------------------------------------------------------------
// 브라우저 저장소(localStorage) 도우미
// 서버 없이 사용자 기기 안에 기록을 저장해요.
// 사생활 보호 모드 등에서는 저장소가 막힐 수 있어서
// try/catch로 감싸 두었어요. 막혀도 퀴즈 자체는 돌아가게요.
// -------------------------------------------------------------
function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}
function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    /* 저장이 안 돼도 조용히 넘어가요 */
  }
}

// 오답노트: 틀린 문제 id 목록
const getWrongIds = (subjectId) => load("wrong:" + subjectId, []);
const setWrongIds = (subjectId, ids) => save("wrong:" + subjectId, ids);

// 풀이 기록: { 문제id: 1(맞힘) 또는 0(틀림) } — 각 문제의 "가장 최근" 결과만 기억해요.
// 누적 점수가 아니라 최근 결과를 쓰는 이유: 예전에 틀렸어도 지금 맞히면
// 이제 아는 거니까, 약점 지도가 "지금의 실력"을 보여줘야 해요.
const getSeen = (subjectId) => load("seen:" + subjectId, {});
const setSeen = (subjectId, seen) => save("seen:" + subjectId, seen);

// 복습 일정: { 문제id: { step: 몇 번째 간격인지(0,1,2), due: "다시 볼 날짜" } }
const getReview = (subjectId) => load("review:" + subjectId, {});
const setReview = (subjectId, review) => save("review:" + subjectId, review);

// -------------------------------------------------------------
// 날짜 도우미
// 날짜를 "2026-11-17" 같은 글자로 저장하면, 글자끼리 크기 비교만으로
// 어느 날이 먼저인지 알 수 있어요("2026-11-09" < "2026-11-17").
// -------------------------------------------------------------
function dateKey(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
const todayKey = () => dateKey(new Date());
function addDays(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return dateKey(d);
}
// 1970년 1월 1일부터 오늘이 며칠째인지. '오늘의 한마디'를 고를 때 써요.
function dayNumber() {
  const d = new Date();
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
}

// 오늘 푼 문제 수 (과목 상관없이). 날짜가 바뀌면 새 칸에 세서 자동으로 0부터 시작해요.
const getDoneToday = () => load("done:" + todayKey(), 0);
const getGoal = () => load("dailyGoal", DEFAULT_GOAL);

// 지정한 날짜(포함)까지 복습할 문제
function dueIdsBy(subjectId, day) {
  const review = getReview(subjectId);
  return Object.keys(review).filter((id) => review[id].due <= day);
}

function dueIds(subjectId) {
  const review = getReview(subjectId);
  const today = todayKey();
  return Object.keys(review).filter((id) => review[id].due <= today);
}

// -------------------------------------------------------------
// 작은 도구들
// -------------------------------------------------------------
const $ = (id) => document.getElementById(id);

// 사용자에게 보여줄 글자를 HTML에 넣을 때 쓰는 안전장치.
// 문제 글에 < 같은 기호가 있어도 태그로 오해받지 않게 바꿔요.
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

// 배열 섞기 (피셔-예이츠 셔플).
// 문제 순서와 보기 순서를 매번 섞어서, "3번이 정답이었지" 하고
// 위치로 외우는 걸 막아요.
function shuffle(list) {
  const arr = list.slice(); // 원본을 건드리지 않도록 복사
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// 흐름 문제를 섞을 때는 "이미 정답 순서인" 경우를 피해요. 그대로 누르면 맞는 건 문제가 아니니까요.
function shuffleNotSorted(list) {
  let arr = shuffle(list);
  for (let tries = 0; tries < 10 && arr.every((x, i) => x === list[i]); tries++) arr = shuffle(list);
  return arr;
}

// 날짜로 정해지는 섞기: 같은 날엔 누가 열어도 같은 순서예요('오늘의 순서 문제' 미리보기용).
function dayShuffle(list, seed) {
  const arr = list.slice();
  let s = (seed % 2147483646) + 1;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (arr.every((x, i) => x === list[i])) arr.push(arr.shift()); // 정답 순서 그대로면 한 칸 밀기
  return arr;
}

const percent = (a, b) => (b === 0 ? 0 : Math.round((a / b) * 100));
const isOrder = (q) => q.type === "order";
const answerText = (q) => (isOrder(q) ? q.items.join(" → ") : q.choices[q.answer]);

// 화면 전환: 보여줄 화면 하나만 켜고 나머지는 숨겨요.
function showScreen(name) {
  if (tour) endTour(); // 둘러보기 중에 밝게 남긴 버튼을 눌러 화면이 바뀌면 둘러보기도 끝내요.
  ["home", "subject", "quiz", "result"].forEach((s) => {
    $("screen-" + s).hidden = s !== name;
  });
  window.scrollTo(0, 0);
}

// -------------------------------------------------------------
// 첫 방문 둘러보기
// 화면마다 처음 한 번 떠요. 두 가지 방식을 섞어 써요.
//   spot: 핵심 칸 하나를 통째로 밝히고 말풍선으로 설명 (하나씩 넘김)
//   map : 부속 기능 여러 개를 한 장에, 칸마다 짧은 지시선과 설명 글로 한꺼번에 소개
// 둘러보는 동안은 화면을 눌러도 아무 일도 안 일어나요. 설명하던 칸을 눌러 다른 화면으로 가 버리면
// 설명이 끊기기 때문이에요. 다시 보려면 홈 위쪽 ? 버튼을 눌러요.
// -------------------------------------------------------------
const TOURS = {
  home: [
    { kind: "spot", els: ["today-card"], title: "오늘의 학습",
      body: "오늘 풀 문제를 과목별로 골고루 짜 둔 계획이에요. 칸 아래 '오늘 계획대로 시작'을 누르면 10문제씩 풀어요." },
    { kind: "spot", els: ["flow-today"], title: "오늘의 순서 문제",
      body: "한국사 사건 4개를 일어난 순서대로 맞혀요. 날마다 새 문제가 나와요." },
    { kind: "spot", els: ["tools-title", "tools"], title: "복습과 약점",
      body: "틀린 문제는 오답노트에 모였다가 1·3·7일 뒤에 복습으로 다시 나와요. 약점 지도는 단원별 정답률을 보여줘요." },
    { kind: "spot", els: ["ready-title", "ready-list"], title: "과목별로 풀기",
      body: "과목을 고르면 단원별로 골라 풀거나, 그 과목 오답만 다시 풀 수 있어요." },
    { kind: "map", title: "그 밖의 기능", body: "이 설명은 위쪽 ? 버튼으로 언제든 다시 볼 수 있어요.", top: true, marks: [
      { el: "help-btn", text: "사용법 다시 보기", side: "left", drop: 30 },
      { el: "theme-btn", text: "밝은 화면 / 어두운 화면", side: "left", drop: 66 },
      { el: "dday-btn", text: "시험일을 넣으면 D-day가 떠요", side: "left", drop: 102 },
      { el: "goal-toggle", text: "하루 목표 문제 수와 과목 바꾸기", side: "left", drop: 34, up: true },
    ] },
  ],
  subject: [
    { kind: "map", title: "과목 화면", top: true, marks: [
      { el: "subject-overview", text: "이 과목에서 푼 문제, 정답률, 오답 수", side: "right", drop: 30 },
      { el: "unit-list", first: "button.unit-row", text: "단원을 누르면 그 단원만 풀어요. 점 색이 정답률이에요", side: "right", drop: 30 },
      { el: "subject-wrong-btn", text: "이 과목 오답만 다시", side: "right", drop: 64, up: true },
      { el: "subject-all-btn", text: "이 과목 아무 단원이나 10문제", side: "left", drop: 30, up: true },
    ] },
  ],
  quiz: [
    { kind: "map", title: "문제 화면", top: true, marks: [
      { el: "quit-btn", text: "그만 풀고 나가기", side: "right", drop: 30 },
      { el: "quiz-progress", text: "지금 몇 번째 문제인지", side: "left", drop: 30 },
      { el: "dont-know", text: "모르면 찍지 말고 눌러요. 복습에 넣어 줘요", side: "right", drop: 30, up: true },
    ] },
  ],
};
let tour = null;

function isShown(el) {
  return el && el.getClientRects().length > 0 && el.offsetHeight > 0;
}
// 여러 칸(제목+목록 등)을 하나로 묶은 사각형. first면 목록의 첫 줄만.
function tourRect(ids, first) {
  let box = null;
  ids.forEach((id) => {
    let el = $(id);
    if (el && first) el = el.querySelector(first);
    if (!isShown(el)) return;
    const r = el.getBoundingClientRect();
    box = box
      ? { left: Math.min(box.left, r.left), top: Math.min(box.top, r.top), right: Math.max(box.right, r.right), bottom: Math.max(box.bottom, r.bottom) }
      : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  });
  return box && { x: box.left, y: box.top, w: box.right - box.left, h: box.bottom - box.top };
}
function roundRectPath(x, y, w, h, rad) {
  rad = Math.min(rad, h / 2, w / 2);
  return "M" + (x + rad) + " " + y + "H" + (x + w - rad) + "Q" + (x + w) + " " + y + " " + (x + w) + " " + (y + rad) +
    "V" + (y + h - rad) + "Q" + (x + w) + " " + (y + h) + " " + (x + w - rad) + " " + (y + h) +
    "H" + (x + rad) + "Q" + x + " " + (y + h) + " " + x + " " + (y + h - rad) +
    "V" + (y + rad) + "Q" + x + " " + y + " " + (x + rad) + " " + y + "Z";
}

// 처음 온 사람에게만, 화면마다 한 번.
function maybeTour(name) {
  if (state.veteran || load("tour." + name, false)) return;
  requestAnimationFrame(() => startTour(name));
}

function startTour(name) {
  if (tour) return;
  // 안 보이는 칸(예: 순서 문제가 없는 날)은 건너뛰어요.
  const steps = TOURS[name].filter((s) =>
    s.kind === "spot" ? Boolean(tourRect(s.els)) : s.marks.some((m) => isShown($(m.el))));
  if (!steps.length) return;

  const layer = document.createElement("div");
  layer.className = "tour";
  layer.innerHTML =
    '<div class="tour-shade"></div><div class="tour-block"></div><div class="tour-marks"></div>' +
    '<div class="tour-tip" role="dialog" aria-labelledby="tour-title" tabindex="-1">' +
    '<p class="tour-count"></p><p class="tour-title" id="tour-title"></p><p class="tour-body"></p>' +
    '<div class="tour-actions"><button class="tour-skip">건너뛰기</button><button class="tour-next">다음</button></div></div>';
  document.body.appendChild(layer);
  // 뒤 화면은 눌리지도, Tab으로 가지도 않게 잠가요(설명하던 버튼을 눌러 기능으로 넘어가 버리지 않게).
  document.querySelectorAll(".screen").forEach((el) => { el.inert = true; });

  const onKey = (e) => { if (e.key === "Escape") endTour(); };
  tour = { name, steps, i: 0, layer, onKey, last: "" };
  layer.querySelector(".tour-skip").addEventListener("click", endTour);
  layer.querySelector(".tour-next").addEventListener("click", () => {
    if (tour.i < tour.steps.length - 1) { tour.i++; showTourStep(); } else endTour();
  });
  document.addEventListener("keydown", onKey);
  // 글꼴이 늦게 뜨거나, 스크롤하거나, 화면 크기가 바뀌면 위치를 다시 맞춰요.
  const follow = () => {
    if (!tour) return;
    if (tourKey() !== tour.last) placeTour();
    requestAnimationFrame(follow);
  };
  showTourStep();
  requestAnimationFrame(follow);
}

function tourKey() {
  const s = tour.steps[tour.i];
  const rects = s.kind === "spot" ? [tourRect(s.els)] : s.marks.map((m) => tourRect([m.el], m.first));
  return JSON.stringify(rects) + window.innerWidth + "x" + window.innerHeight;
}

function showTourStep() {
  const s = tour.steps[tour.i];
  const tip = tour.layer.querySelector(".tour-tip");
  const last = tour.i === tour.steps.length - 1;
  tip.classList.toggle("map", s.kind === "map");
  tip.querySelector(".tour-count").textContent = tour.steps.length > 1 ? (tour.i + 1) + " / " + tour.steps.length : "";
  tip.querySelector(".tour-title").textContent = s.title;
  tip.querySelector(".tour-body").textContent = s.body || "";
  tip.querySelector(".tour-body").hidden = !s.body;
  tip.querySelector(".tour-next").textContent = last ? "알겠어요" : "다음";
  tip.querySelector(".tour-skip").hidden = last;

  if (s.kind === "spot") {
    // 칸과 말풍선이 한 화면에 같이 들어오게 스크롤해요. 말풍선은 칸 위에.
    tip.style.width = Math.min(window.innerWidth - 40, Math.max(tourRect(s.els).w, 320)) + "px";
    const r = tourRect(s.els), th = tip.offsetHeight, H = window.innerHeight, gap = 14, pad = 8;
    const total = th + gap + r.h + pad * 2;
    const want = total <= H - 24 ? (H - total) / 2 + th + gap + pad : 12 + pad;
    window.scrollTo(0, window.scrollY + r.y - want);
  } else if (s.top) {
    window.scrollTo(0, 0);
  }
  tour.layer.querySelector(".tour-marks").innerHTML = "";
  tour.last = "";
  placeTour();
  tip.focus({ preventScroll: true });
}

function placeTour() {
  const s = tour.steps[tour.i];
  tour.last = tourKey();
  const W = window.innerWidth, H = window.innerHeight;
  const tip = tour.layer.querySelector(".tour-tip");
  const marks = tour.layer.querySelector(".tour-marks");
  const pad = s.kind === "spot" ? 8 : 5;
  const holes = (s.kind === "spot" ? [{ r: tourRect(s.els) }] : s.marks.map((m) => ({ m, r: tourRect([m.el], m.first) })))
    .filter((h) => h.r)
    .map((h) => Object.assign(h, { x: h.r.x - pad, y: h.r.y - pad, w: h.r.w + pad * 2, h: h.r.h + pad * 2 }));

  // 화면 전체에서 설명하는 칸만 빼서(evenodd) 그 자리만 덮지 않아요.
  tour.layer.querySelector(".tour-shade").style.clipPath =
    "path(evenodd, 'M0 0H" + W + "V" + H + "H0Z" + holes.map((h) => roundRectPath(h.x, h.y, h.w, h.h, 14)).join("") + "')";

  let html = holes.map((h) =>
    '<div class="tour-ring' + (s.kind === "map" ? " dashed" : "") + '" style="left:' + h.x + "px;top:" + h.y + "px;width:" + h.w + "px;height:" + h.h + 'px"></div>').join("");
  if (s.kind === "map") {
    // 지시선: 칸 가장자리의 작은 점에서 세로로 뻗었다가 짧게 꺾여 설명 글로 이어져요.
    // 화살촉 없이 가는 선 하나라 계획표의 줄 긋기와 어울려요.
    let svg = "";
    holes.forEach((h) => {
      const m = h.m, dir = m.side === "right" ? 1 : -1;
      const ax = Math.round(Math.max(24, Math.min(W - 24, m.side === "right" ? h.x + Math.min(28, h.w / 2) : h.x + h.w / 2))) + 0.5;
      const y0 = Math.round(m.up ? h.y - 4 : h.y + h.h + 4) + 0.5;
      const y1 = m.up ? y0 - m.drop : y0 + m.drop;
      svg += '<circle cx="' + ax + '" cy="' + y0 + '" r="2.5"/>' +
        '<path d="M' + ax + " " + y0 + "V" + y1 + "H" + (ax + dir * 12) + '"/>';
      const lx = ax + dir * 18;
      const pos = dir > 0
        ? "left:" + lx + "px;max-width:" + (W - lx - 12) + "px"
        : "right:" + (W - lx) + "px;max-width:" + (lx - 12) + "px";
      html += '<p class="tour-label ' + m.side + '" style="' + pos + ";top:" + y1 + 'px">' + escapeHtml(m.text) + "</p>";
    });
    html += '<svg class="tour-lines" width="' + W + '" height="' + H + '">' + svg + "</svg>";
  }
  marks.innerHTML = html;

  // 말풍선 자리
  const gap = 14, th = tip.offsetHeight;
  if (s.kind === "spot") {
    const h = holes[0];
    const tw = tip.offsetWidth;
    tip.style.left = Math.max(20, Math.min(h.x, W - tw - 20)) + "px";
    let top;
    if (h.y - gap - th >= 12) top = h.y - gap - th;
    else if (h.y + h.h + gap + th <= H - 12) top = h.y + h.h + gap;
    else top = H - th - 12;
    tip.style.top = top + "px";
  } else {
    tip.style.width = Math.min(W - 40, 360) + "px";
    tip.style.left = (W - tip.offsetWidth) / 2 + "px";
    // 설명 상자는 밝힌 칸이나 화살표 설명을 가리지 않는 자리에 둬요. 아래 → 가운데 → 위에서부터 빈 곳 순서.
    const busy = holes.map((h) => ({ top: h.y, bottom: h.y + h.h }))
      .concat(Array.from(marks.querySelectorAll(".tour-label")).map((l) => l.getBoundingClientRect()));
    const free = (t) => busy.every((b) => t + th + 8 < b.top || t - 8 > b.bottom);
    const tries = [H - th - 20, (H - th) / 2];
    for (let t = 12; t < H - th; t += 16) tries.push(t);
    tip.style.top = (tries.find(free) ?? H - th - 20) + "px";
  }
}

function endTour() {
  if (!tour) return;
  save("tour." + tour.name, true);
  tour.layer.remove();
  document.querySelectorAll(".screen").forEach((el) => { el.inert = false; });
  document.removeEventListener("keydown", tour.onKey);
  tour = null;
}

// 과목의 문제 파일 불러오기. 한 번 불러온 건 cache에 보관해요.
// 같은 파일을 화면 바뀔 때마다 다시 받으면 느리고 데이터도 낭비돼요.
async function loadQuestions(subject) {
  if (!state.cache[subject.id]) {
    const res = await fetch(withVersion(subject.file));
    if (!res.ok) throw new Error("문제 파일 없음: " + subject.file);
    state.cache[subject.id] = await res.json();
  }
  return state.cache[subject.id];
}

// -------------------------------------------------------------
// 통계 계산: 단원별로 몇 문제 풀고 몇 개 맞혔는지
// -------------------------------------------------------------
function computeStats(subject, questions) {
  const seen = getSeen(subject.id);
  const units = (subject.units || []).map((u) => {
    const qs = questions.filter((q) => q.unit === u.name);
    const tried = qs.filter((q) => q.id in seen);
    const correct = tried.filter((q) => seen[q.id] === 1).length;
    return {
      name: u.name,
      range: u.range,
      total: qs.length,
      seen: tried.length,
      correct,
      rate: percent(correct, tried.length),
    };
  });

  // 약점 단원: 충분히 풀어본 단원 중 정답률이 가장 낮은 곳 (80% 미만일 때만)
  const candidates = units.filter((u) => u.seen >= MIN_SEEN_FOR_WEAK && u.rate < 80);
  candidates.sort((a, b) => a.rate - b.rate);

  const seenTotal = units.reduce((s, u) => s + u.seen, 0);
  const correctTotal = units.reduce((s, u) => s + u.correct, 0);
  return {
    units,
    weak: candidates[0] || null,
    seenTotal,
    total: questions.length,
    rate: percent(correctTotal, seenTotal),
    flowCount: questions.filter(isOrder).length,
  };
}

// -------------------------------------------------------------
// D-day
// -------------------------------------------------------------
function renderDday() {
  const date = load("examDate", "");
  const el = $("dday");
  $("exam-date-input").value = date;
  if (!date) {
    // 아주 좁은 폰에서는 CSS가 " 설정"을 숨겨 머리줄 자리를 아껴요.
    el.innerHTML = '시험일<span class="dday-more"> 설정</span>';
    el.classList.add("empty");
    return;
  }
  // 날짜끼리 빼면 밀리초 차이가 나와요. 하루 = 86,400,000 밀리초.
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exam = new Date(date + "T00:00:00");
  const days = Math.round((exam - today) / 86400000);
  el.classList.remove("empty");
  el.textContent = days > 0 ? "D-" + days : days === 0 ? "오늘이 시험일" : "시험이 끝났어요";
}

// 오늘 복습 카드: 홈과 과목 화면에서 같은 모양으로 써요.
function reviewCardHtml(subjectName, count) {
  return (
    '<div class="review-text"><strong>오늘 복습할 문제 ' + count + "개</strong>" +
    "<small>" + escapeHtml(subjectName) + " · 잊기 전에 다시 보면 오래 기억해요</small></div>" +
    '<span class="primary go-btn">복습하기</span>'
  );
}

// 화면 밝기 버튼: 지금이 어두우면 해(밝게), 밝으면 달(어둡게) 아이콘
const SUN = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';
function renderThemeBtn() {
  const light = document.documentElement.dataset.theme === "light";
  const btn = $("theme-btn");
  btn.innerHTML = light ? MOON : SUN;
  btn.setAttribute("aria-label", light ? "어두운 화면으로" : "밝은 화면으로");
}

// -------------------------------------------------------------
// 오늘의 한마디
// 날짜 번호를 명언 개수로 나눈 나머지 번째 문장을 보여줘요.
// 서버 없이도 같은 날엔 모두 같은 문장, 자정이 지나면 다음 문장이 나와요.
// -------------------------------------------------------------
function renderQuote() {
  const quotes = state.quotes || [];
  if (!quotes.length) return;
  const q = quotes[dayNumber() % quotes.length];
  const now = new Date();
  $("quote-date").textContent = (now.getMonth() + 1) + "월 " + now.getDate() + "일 " +
    "일월화수목금토"[now.getDay()] + "요일의 한마디";
  $("quote-text").textContent = q.text;
  // 지은이가 있으면 "— 공자, 『논어』" 처럼, 없으면(직접 쓴 문장) 비워둬요.
  $("quote-author").textContent = q.author
    ? "— " + q.author + (q.source ? ", " + q.source : "")
    : "";
  $("quote-card").hidden = false;
}

// -------------------------------------------------------------
// 오늘의 학습 계획 세우기
// 목표 문제 수(사용자가 정함) 안을 무엇으로 채울지 사이트가 추천해요.
//   1순위: 오늘 복습할 문제 (잊어버리기 직전이라 가장 효과가 커요)
//   2순위: 추천 단원의 새 문제 (약점 단원 → 없으면 가장 덜 푼 단원)
// -------------------------------------------------------------
function pickUnit(st, except) {
  const open = st.units.filter((u) => u.seen < u.total && u.name !== except);
  if (!open.length) return null;
  if (st.weak && st.weak.name !== except && st.weak.seen < st.weak.total) return st.weak;
  // 진도 비율이 가장 낮은 단원. 같으면 앞 단원(시대순)부터.
  return open.slice().sort((a, b) => a.seen / a.total - b.seen / b.total)[0];
}

// 한 과목 안에서 새 문제 count개를 어느 단원에서 낼지 정해요.
// 추천 단원(약점 → 덜 푼 단원)부터 채우고, 그 단원에 남은 문제가 모자라면 다음 단원으로 넘겨요.
// (예전엔 30문제짜리 단원에 '새 문제 50개'라고 나오는 버그가 있었어요.)
function fillUnits(st, count) {
  const parts = [];
  let need = count;
  const used = new Set();
  let u = pickUnit(st);
  while (need > 0 && u) {
    const take = Math.min(u.total - u.seen, need);
    if (take > 0) parts.push({ unit: u, count: take });
    need -= take;
    used.add(u.name);
    u = st.units
      .filter((x) => !used.has(x.name) && x.seen < x.total)
      .sort((a, b) => a.seen / a.total - b.seen / b.total)[0];
  }
  return parts;
}

// -------------------------------------------------------------
// 내 시험 과목: 오늘의 학습에 섞어 넣을 과목들.
// 처음엔 필수 과목만. 고졸 검고는 선택 과목(도덕·기술·가정 등) 중 하나만 보니까
// 둘 다 넣으면 계획이 길어지고 안 볼 과목까지 섞여요. 선택 과목은 직접 하나 골라요(최소 1과목).
// -------------------------------------------------------------
function readySubjects() {
  return state.config.subjects.filter((s) => s.file);
}
function getMySubjects() {
  const ready = readySubjects();
  const saved = load("mySubjects", null);
  const mine = Array.isArray(saved) ? ready.filter((s) => saved.includes(s.id)) : [];
  if (mine.length) return mine;
  const required = ready.filter((s) => !s.elective);
  return required.length ? required : ready;
}

// -------------------------------------------------------------
// 여러 과목 계획 세우기
//   1순위: 모든 과목의 오늘 복습할 문제
//   2순위: 남은 목표를 과목들에 고르게 나눈 새 문제
// 고르게 나누는 방법: 한 문제씩 과목을 돌아가며 배정해요(카드 나눠주듯이).
// 시작 과목은 날짜마다 바뀌어서, 매일 같은 과목만 먼저 나오지 않아요.
// -------------------------------------------------------------
function makePlan(entries) {
  const goal = getGoal();
  const done = getDoneToday();
  const remaining = Math.max(goal - done, 0);

  let left = remaining;
  const reviewParts = [];
  entries.forEach((e) => {
    const due = dueIds(e.subject.id).length;
    const take = Math.min(due, left);
    if (take > 0) reviewParts.push({ subject: e.subject, count: take });
    left -= take;
  });

  // 과목별 '아직 안 푼 문제 수'까지만 배정할 수 있어요.
  const share = entries.map(() => 0);
  const cap = entries.map((e) => e.st.total - e.st.seenTotal);
  const n = entries.length;
  let i = n ? dayNumber() % n : 0;
  let idle = 0;
  while (left > 0 && n && idle < n) {
    if (share[i] < cap[i]) { share[i]++; left--; idle = 0; } else idle++;
    i = (i + 1) % n;
  }
  const newParts = [];
  entries.forEach((e, k) => {
    fillUnits(e.st, share[k]).forEach((p) => newParts.push({ subject: e.subject, st: e.st, unit: p.unit, count: p.count }));
  });

  const reviewPart = reviewParts.reduce((sum, p) => sum + p.count, 0);
  const newPart = newParts.reduce((sum, p) => sum + p.count, 0);
  return { goal, done, remaining, reviewParts, reviewPart, newParts, newPart };
}

// 오늘 계획을 '왜' 이렇게 짰는지 한 문장으로. 추천 이유가 보여야 믿고 눌러요.
function todayReason(plan, info) {
  if (plan.remaining === 0) {
    return info.wrong > 0
      ? "목표를 채웠어요. 남은 시간엔 오답노트를 정리해 보세요."
      : "목표를 채웠어요. 더 풀면 내일이 가벼워져요.";
  }
  if (plan.reviewPart > 0) {
    return "틀렸던 문제를 다시 볼 날이라 복습을 먼저 넣었어요.";
  }
  const weakPart = plan.newParts.find((p) => p.st.weak && p.unit.name === p.st.weak.name);
  if (weakPart) {
    // 몇 문제만 푼 단원에 '0%'를 들이밀면 기가 죽어요. 충분히 풀었을 때만 숫자를 보여줘요.
    const w = weakPart.st.weak;
    const name = weakPart.subject.name + " " + weakPart.unit.name;
    return w.seen < 10
      ? name + "은 아직 덜 익힌 단원이라 넣었어요."
      : name + " 정답률이 " + w.rate + "%라서 이 단원을 넣었어요.";
  }
  if (info.seen === 0) return "내 시험 과목을 골고루 섞어서 내줘요.";
  return "덜 푼 단원부터 골고루 채웠어요.";
}

function renderToday(entries) {
  const plan = makePlan(entries);
  const info = state.homeInfo || { wrong: 0, seen: 0 };
  state.todayPlan = plan;
  const multi = entries.length > 1;

  $("today-count").textContent = Math.min(plan.done, plan.goal) + " / " + plan.goal + "문제";
  const bar = $("today-bar");
  bar.style.width = Math.min(100, percent(plan.done, plan.goal)) + "%";
  bar.classList.toggle("done", plan.remaining === 0);

  // 오늘 할 일 목록. 과목이 여러 개면 줄마다 과목 이름을 앞에 붙여요.
  const items = [];
  if (plan.remaining === 0) {
    items.push('<li class="done-msg">오늘 목표를 채웠어요.</li>');
  } else {
    // 종류(복습/약점/새 문제)마다 한 줄. 과목이 많아도 최대 세 줄이라 카드가 길어지지 않아요.
    const row = (kind, cls, parts) => {
      if (!parts.length) return;
      const total = parts.reduce((sum, p) => sum + p.count, 0);
      // 과목(단원)은 줄마다 하나씩: 한 줄에 몰아 쓰면 줄바꿈이 빽빽해져요.
      items.push('<li><span class="kind' + cls + '">' + kind + '</span><span class="plan-body"><strong>' + total + "문제</strong>" +
        parts.map((p) => '<span class="plan-detail">' + escapeHtml(p.label) + "</span>").join("") + "</span></li>");
    };
    const isWeak = (p) => p.st.weak && p.unit.name === p.st.weak.name;
    const unitLabel = (p) => (multi ? p.subject.name + " " : "") + p.unit.name;
    row("복습", " review", plan.reviewParts.map((p) => ({ count: p.count, label: p.subject.name + " " + p.count + "문제" })));
    const withCount = (p) => ({ count: p.count, label: unitLabel(p) + " " + p.count + "문제" });
    row("약점", " weak", plan.newParts.filter(isWeak).map(withCount));
    row("새 문제", "", plan.newParts.filter((p) => !isWeak(p)).map(withCount));
    if (!items.length) items.push("<li>고른 과목의 문제를 모두 한 번씩 풀었어요. 과목을 눌러 전체 범위로 다시 다져보세요.</li>");
  }
  $("today-plan").innerHTML = items.join("");
  $("today-why").textContent = todayReason(plan, info);

  const start = $("today-start");
  const nothing = plan.reviewPart + plan.newPart === 0;
  start.hidden = plan.remaining > 0 && nothing;
  const doneGoWrong = plan.remaining === 0 && info.wrong > 0;
  start.textContent = doneGoWrong ? "오답노트 " + info.wrong + "개 풀기"
    : plan.remaining === 0 ? "한 판 더 풀기" : plan.done === 0 ? "오늘 계획대로 시작" : "이어서 하기";
  start.onclick = () => {
    if (doneGoWrong) startQuiz("wrongAll");
    else if (plan.remaining === 0) {
      // 목표를 채웠으면 계획 대신, 고른 과목 중 하나(날마다 바뀜)에서 한 판 더.
      state.subject = entries[dayNumber() % entries.length].subject;
      startQuiz("all");
    } else startQuiz("today");
  };

  // 내일 미리보기: 내일까지 쌓일 복습 문제 수 (모든 고른 과목 합계)
  // 오늘 밀린 복습은 빼고, '내일 새로 생기는' 복습만 세요. 오늘 것과 겹쳐 세면 숫자가 헷갈려요.
  const tomorrowDue = entries.reduce((sum, e) =>
    sum + dueIdsBy(e.subject.id, addDays(1)).length - dueIds(e.subject.id).length, 0);
  $("tomorrow-text").textContent = tomorrowDue > 0
    ? "내일은 복습 " + tomorrowDue + "문제가 새로 생겨요."
    : ""; // 복습 설명은 아래 '복습과 약점' 목록에 있으니 여기선 비워요.

  // 설정 열기/닫기: 평소엔 "하루 20문제 · 4과목 · 변경" 한 줄만 보여요.
  const toggle = $("goal-toggle");
  toggle.textContent = "하루 " + plan.goal + "문제 · " + entries.length + "과목 · " + (state.goalOpen ? "닫기" : "변경");
  toggle.setAttribute("aria-expanded", String(Boolean(state.goalOpen)));
  toggle.onclick = () => {
    state.goalOpen = !state.goalOpen;
    renderToday(entries);
  };
  $("goal-row").hidden = !state.goalOpen;

  // 목표 고르기 칩
  const chips = $("goal-chips");
  chips.innerHTML = "";
  DAILY_GOALS.forEach((g) => {
    const chip = document.createElement("button");
    chip.className = "goal-chip" + (g === plan.goal ? " on" : "");
    chip.textContent = g + "문제";
    chip.setAttribute("aria-label", "하루 " + g + "문제");
    chip.addEventListener("click", () => {
      save("dailyGoal", g);
      renderToday(entries);
    });
    chips.appendChild(chip);
  });

  // 내 시험 과목 칩: 눌러서 켜고 끄기. 마지막 한 과목은 끌 수 없어요(계획이 비면 안 되니까요).
  const mine = getMySubjects().map((s) => s.id);
  const sChips = $("subject-chips");
  sChips.innerHTML = "";
  readySubjects().forEach((s) => {
    const on = mine.includes(s.id);
    const chip = document.createElement("button");
    chip.className = "goal-chip" + (on ? " on" : "");
    chip.textContent = s.name;
    chip.setAttribute("aria-pressed", String(on));
    chip.addEventListener("click", () => {
      // 선택 과목은 하나만: 새로 켜면 다른 선택 과목은 꺼져요.
      const others = s.elective ? mine.filter((id) => !readySubjects().some((r) => r.id === id && r.elective)) : mine;
      const next = on ? mine.filter((id) => id !== s.id) : others.concat(s.id);
      if (!next.length) return;
      save("mySubjects", next);
      renderHome();
    });
    sChips.appendChild(chip);
  });

  $("today-card").hidden = false;
}

// -------------------------------------------------------------
// 1. 홈 화면
// -------------------------------------------------------------
async function renderHome() {
  state.fromHome = false;
  const ready = readySubjects();
  const soon = state.config.subjects.filter((s) => !s.file);

  showScreen("home");
  renderDday();

  // 준비 중인 과목: 누를 수 없으니 버튼이 아니라 작은 글자 칩으로.
  $("soon-list").textContent = soon.length
    ? "다른 과목도 준비 중이에요."
    : "";

  renderQuote();

  // 풀 수 있는 과목: 카드 전체가 버튼이에요. 어디를 눌러도 과목 화면으로 가요.
  const readyList = $("ready-list");
  readyList.innerHTML = "";
  let questionCount = 0;
  // 오늘의 학습은 '내 시험 과목' 전체를 보고 계획해요.
  const mineIds = getMySubjects().map((s) => s.id);
  const entries = [];
  for (const subject of ready) {
    let summary = "";
    try {
      const qs = await loadQuestions(subject);
      questionCount += qs.length;
      const st = computeStats(subject, qs);
      summary = st.seenTotal
        ? st.seenTotal + "/" + st.total + "문제 풀이 · 정답률 " + st.rate + "%"
        : st.total + "문제" + (st.flowCount ? " · 흐름 문제 " + st.flowCount + "개" : "");

      if (mineIds.includes(subject.id)) entries.push({ subject, st });
    } catch (e) {
      summary = "문제를 불러오지 못했어요";
    }

    const card = document.createElement("button");
    card.className = "tool";
    // 과목 줄에는 아이콘을 두지 않아요. 과목 이름 첫 글자 칸은 이름을 한 번 더 말할 뿐이라서요.
    card.innerHTML =
      '<span class="tool-main"><span class="tool-name">' + escapeHtml(subject.name) + "</span>" +
      '<span class="tool-desc">' + escapeHtml(summary) + "</span></span>" + arrowHtml;
    card.addEventListener("click", () => openSubject(subject));
    readyList.appendChild(card);
  }

  // 모든 과목을 합친 현황: 공부 도구 칸과 '추천 이유'에 써요.
  const info = { due: 0, wrong: 0, seen: 0, soon: 0, weakest: null, flow: null };
  const tomorrow = addDays(1);
  for (const subject of ready) {
    const qs = state.cache[subject.id];
    if (!qs) continue;
    const st = computeStats(subject, qs);
    const dueNow = dueIds(subject.id).length;
    info.due += dueNow;
    info.soon += dueIdsBy(subject.id, tomorrow).length - dueNow;
    info.wrong += getWrongIds(subject.id).length;
    info.seen += st.seenTotal;
    if (st.weak && (!info.weakest || st.weak.rate < info.weakest.unit.rate)) info.weakest = { subject, unit: st.weak };
    if (st.flowCount && !info.flow) {
      const seen = getSeen(subject.id);
      const flows = qs.filter(isOrder);
      info.flow = { subject, total: flows.length, solved: flows.filter((q) => seen[q.id] === 1).length };
    }
  }
  state.homeInfo = info;

  if (entries.length) renderToday(entries);
  renderTools(info, entries);
  await renderFlowToday(info);

  // 처음 온 사람 둘러보기: 예전 안내 카드를 닫았거나 10문제 넘게 푼 사람은 이미 아는 사람이라 안 띄워요.
  if (state.veteran === undefined) state.veteran = load("guideClosed", false) === true || info.seen >= 10;
  maybeTour("home");

  // 신뢰 카드
  $("about-text").textContent = state.config.about || "";
  $("about-short").textContent = state.config.aboutShort || "";
  $("about-meta").textContent = questionCount
    ? "AI 교차 검증을 통과한 연습 문제 " + questionCount + "개"
    : "";
  $("about-disclaimer").textContent = state.config.disclaimer || "";
  const officialUrl = state.config.officialPastExamsUrl;
  $("official-link").innerHTML = officialUrl
    ? '실제 기출문제는 <a href="' + escapeHtml(officialUrl) + '" target="_blank" rel="noopener">공식 게시판</a>에서 볼 수 있어요.'
    : "";
}

// 선 아이콘 한 세트(lucide 모양). 크기·굵기·색은 CSS의 .ico 한 곳에서 정해요.
const ICONS = {
  review: '<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M8 16H3v5"/>',
  wrong: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M9 13h6M9 17h6"/>',
  weak: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  flow: '<path d="M10 6h11M10 12h11M10 18h11"/><path d="M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
};
const svgIcon = (key) => '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[key] + "</svg>";
const iconHtml = (key) => '<span class="row-icon" aria-hidden="true">' + svgIcon(key) + "</span>";
const arrowHtml = '<span class="tool-arrow" aria-hidden="true">' + svgIcon("chevron") + "</span>";

// -------------------------------------------------------------
// 오늘의 순서 문제: 날마다 흐름 문제 하나를 골라, 사건을 섞은 채로 미리 보여줘요.
// 누르면 그 문제부터 순서 맞히기를 시작해요.
// -------------------------------------------------------------
async function renderFlowToday(info) {
  const card = $("flow-today");
  if (!info.flow) { card.hidden = true; return; }
  const subject = info.flow.subject;
  let flows;
  try { flows = (await loadQuestions(subject)).filter(isOrder); } catch (e) { card.hidden = true; return; }
  if (!flows.length) { card.hidden = true; return; }
  const q = flows[dayNumber() % flows.length];
  $("flow-today-count").textContent = info.flow.solved + "/" + info.flow.total + " 풀이";
  $("flow-today-unit").textContent = subject.name + " · " + q.unit;
  $("flow-today-items").innerHTML = dayShuffle(q.items, dayNumber())
    .map((it) => '<li><span class="flow-today-slot" aria-hidden="true">?</span>' + escapeHtml(it) + "</li>")
    .join("");
  $("flow-today-btn").onclick = () => {
    state.subject = subject;
    state.flowFirst = q.id;
    state.fromHome = true;
    startQuiz("flow");
  };
  card.hidden = false;
}

// -------------------------------------------------------------
// 공부 도구 4칸: 복습 · 오답노트 · 약점 지도 · 흐름 문제
// 칸마다 '지금 상태'를 숫자로, '무슨 기능인지'를 한 줄로 보여줘요.
// 지금 가장 해볼 만한 칸 하나에 '추천' 표시를 붙여요.
// -------------------------------------------------------------
function renderTools(info, entries) {
  const tools = [];
  tools.push({
    key: "review", name: "1·3·7일 복습",
    stat: info.due ? "오늘 " + info.due + "문제" : info.soon ? "내일 " + info.soon + "문제" : "없음",
    desc: "잊기 전에 다시 내줘요",
    ready: info.due > 0,
    go: () => startQuiz("reviewAll"),
  });
  tools.push({
    key: "wrong", name: "오답노트",
    stat: info.wrong ? info.wrong + "문제" : "비어 있음",
    desc: "맞히면 자동으로 빠져요",
    ready: info.wrong > 0,
    go: () => startQuiz("wrongAll"),
  });
  const weak = info.weakest;
  tools.push({
    key: "weak", name: "약점 지도",
    stat: weak ? weak.unit.rate + "%" : "기록 없음",
    quiet: !weak,
    desc: weak ? "가장 약한 단원: " + weak.subject.name + " " + weak.unit.name : "단원별 정답률을 보여줘요",
    ready: true,
    go: () => {
      if (weak) { state.subject = weak.subject; startQuiz("unit", weak.unit.name); }
      else openSubject((entries[0] || {}).subject || readySubjects()[0]);
    },
  });

  // 추천 순서: 밀린 복습 → 오답노트 → 약점 단원 → 흐름 문제. 처음 온 사람에겐 붙이지 않아요(오늘의 학습이 먼저).
  let pick = null;
  if (info.seen > 0) {
    pick = info.due ? "review" : info.wrong ? "wrong" : weak ? "weak" : null;
  }

  const box = $("tools");
  box.innerHTML = "";
  tools.forEach((t) => {
    const btn = document.createElement("button");
    btn.className = "tool" + (t.ready ? "" : " empty") + (t.key === pick ? " pick" : "");
    btn.disabled = !t.ready;
    btn.innerHTML = iconHtml(t.key) +
      '<span class="tool-main"><span class="tool-name">' + escapeHtml(t.name) +
      (t.key === pick ? '<span class="tool-pick">추천</span>' : "") + "</span>" +
      '<span class="tool-desc">' + escapeHtml(t.desc) + "</span></span>" +
      '<span class="tool-stat' + (t.quiet ? " quiet" : "") + '">' + escapeHtml(t.stat) + "</span>" + arrowHtml;
    btn.addEventListener("click", t.go);
    box.appendChild(btn);
  });
}

// -------------------------------------------------------------
// 2. 과목 화면: 오늘 복습 + 흐름 문제 + 단원 선택 + 약점 지도
// -------------------------------------------------------------
async function openSubject(subject) {
  state.fromHome = false;
  state.subject = subject;
  let questions;
  try {
    questions = await loadQuestions(subject);
  } catch (e) {
    return;
  }
  const st = computeStats(subject, questions);

  $("subject-title").textContent = subject.name;
  $("ov-seen").textContent = st.seenTotal + "/" + st.total;
  $("ov-rate").textContent = st.seenTotal ? st.rate + "%" : "-";
  const wrongCount = getWrongIds(subject.id).length;
  $("ov-wrong").textContent = wrongCount + "개";

  // 오늘 복습 카드 (있을 때만)
  const due = dueIds(subject.id).length;
  const reviewBox = $("subject-review");
  reviewBox.innerHTML = "";
  if (due > 0) {
    const card = document.createElement("button");
    card.className = "review-card";
    card.innerHTML = reviewCardHtml(subject.name, due);
    card.addEventListener("click", () => startQuiz("review"));
    reviewBox.appendChild(card);
  }

  // 약점 안내 문장. 상황에 따라 세 가지로 말해요.
  const weakBox = $("weak-box");
  weakBox.classList.toggle("has-weak", Boolean(st.weak));
  // 약한 단원은 단원 카드의 '가장 약함' 표시로 충분해요. 상자는 아직 약점을 못 찾았을 때만 안내로 보여요.
  weakBox.hidden = st.seenTotal === 0 || Boolean(st.weak);
  if (st.weak) {
    weakBox.innerHTML =
      "지금 가장 약한 단원은 <strong>" + escapeHtml(st.weak.name) + "</strong>이에요. " +
      "정답률 " + st.weak.rate + "%. 이 단원부터 다시 풀어보세요.";
  } else if (st.seenTotal === 0) {
    weakBox.textContent = "";
  } else {
    weakBox.textContent =
      "단원마다 " + MIN_SEEN_FOR_WEAK + "문제 이상 풀면 약점 단원을 찾아드려요. 정답률 80% 미만인 단원이 없다면 잘하고 있는 거예요.";
  }

  // 흐름 문제 카드: 이 사이트만의 특징이라 단원 목록보다 위에 따로 보여줘요.
  const flowBtn = $("flow-card");
  flowBtn.hidden = st.flowCount === 0;
  $("flow-count").textContent = st.flowCount + "문제";

  // 단원 목록: 계획표처럼 머리 줄을 두고 칸을 맞춰요. 줄 전체가 버튼이에요.
  const list = $("unit-list");
  list.innerHTML =
    '<div class="unit-row unit-row-head" aria-hidden="true"><span>단원</span><span>정답률</span><span>풀이</span><span></span></div>';
  st.units.forEach((u) => {
    const level = u.seen === 0 ? "" : u.rate < 60 ? "low" : u.rate < 80 ? "mid" : "high";
    const isWeak = Boolean(st.weak && st.weak.name === u.name);
    const row = document.createElement("button");
    row.className = "unit-row" + (isWeak ? " weak" : "");
    row.innerHTML =
      '<span class="unit-main"><span class="unit-name">' + escapeHtml(u.name) + "</span>" +
      '<span class="unit-range">' + (isWeak ? '<span class="weak-tag">가장 약함</span> · ' : "") +
      escapeHtml(u.range || "") + "</span></span>" +
      '<span class="unit-score">' +
      (u.seen
        ? '<span class="unit-rate">' + u.rate + '%</span><span class="unit-meter"><i class="' + level +
          '" style="width:' + Math.max(u.rate, 4) + '%"></i></span>'
        : '<span class="unit-rate empty">시작 전</span>') +
      "</span>" +
      '<span class="unit-count">' + u.seen + "/" + u.total + "</span>" + arrowHtml;
    row.setAttribute("aria-label", u.name + ", " + (u.seen ? "정답률 " + u.rate + "%" : "시작 전") + ", " + u.seen + "/" + u.total + "문제 풀이");
    row.addEventListener("click", () => startQuiz("unit", u.name));
    list.appendChild(row);
  });

  // 오답노트 버튼: 틀린 문제가 없으면 잠가요. 눌러도 아무 일 없는 버튼은 헷갈리니까요.
  const wrongBtn = $("subject-wrong-btn");
  wrongBtn.disabled = wrongCount === 0;
  wrongBtn.textContent = wrongCount ? "오답노트 " + wrongCount : "오답 없음";

  showScreen("subject");
  maybeTour("subject");
}

// -------------------------------------------------------------
// 퀴즈 시작
// -------------------------------------------------------------
async function startQuiz(mode, unit) {
  if (mode === "today") return startToday();
  if (mode === "again") return startRound("again", null, shuffle(state.lastWrong || []), QUESTIONS_PER_ROUND);
  if (mode === "reviewAll" || mode === "wrongAll") return startMixed(mode);
  const subject = state.subject;
  let all;
  try {
    all = await loadQuestions(subject);
  } catch (e) {
    return;
  }

  const seen = getSeen(subject.id);
  // 안 푼 문제를 먼저 내요. 같은 문제만 반복되지 않게요.
  const freshFirst = (qs) =>
    shuffle(qs.filter((q) => !(q.id in seen))).concat(shuffle(qs.filter((q) => q.id in seen)));

  let pool;
  let limit = QUESTIONS_PER_ROUND;
  if (mode === "unit") {
    pool = freshFirst(all.filter((q) => q.unit === unit));
  } else if (mode === "flow") {
    pool = freshFirst(all.filter(isOrder));
    // 홈의 '오늘의 순서 문제'에서 왔으면 그 문제를 맨 앞에.
    if (state.flowFirst) {
      const first = pool.find((q) => q.id === state.flowFirst);
      if (first) pool = [first].concat(pool.filter((q) => q !== first));
      state.flowFirst = null;
    }
  } else if (mode === "wrong") {
    const wrongIds = getWrongIds(subject.id);
    pool = shuffle(all.filter((q) => wrongIds.includes(q.id)));
  } else if (mode === "review") {
    const ids = dueIds(subject.id);
    pool = shuffle(all.filter((q) => ids.includes(q.id)));
    limit = REVIEW_PER_ROUND;
  } else {
    pool = freshFirst(all);
  }
  if (pool.length === 0) {
    openSubject(subject);
    return;
  }

  startRound(mode, unit, pool.map((q) => tagQuestion(q, subject)), limit);
}

// 모든 과목의 복습 / 오답노트를 한 판으로. 홈의 공부 도구 칸에서 눌러요.
async function startMixed(mode) {
  const pool = [];
  try {
    for (const s of readySubjects()) {
      const ids = mode === "reviewAll" ? dueIds(s.id) : getWrongIds(s.id);
      if (!ids.length) continue;
      (await loadQuestions(s)).filter((q) => ids.includes(q.id)).forEach((q) => pool.push(tagQuestion(q, s)));
    }
  } catch (e) {
    return renderHome();
  }
  startRound(mode, null, shuffle(pool), mode === "reviewAll" ? REVIEW_PER_ROUND : QUESTIONS_PER_ROUND);
}

// 문제에 '어느 과목 문제인지' 표시를 붙여요(원본은 건드리지 않고 복사본에).
// 오늘의 학습처럼 여러 과목이 한 판에 섞이면, 기록을 어느 과목 칸에 저장할지 알아야 하거든요.
function tagQuestion(q, subject) {
  return Object.assign({}, q, { _sid: subject.id, _sname: subject.name });
}

function startRound(mode, unit, pool, limit) {
  if (!pool.length) return renderHome();
  state.mode = mode;
  state.unit = unit || null;
  state.questions = pool.slice(0, limit);
  state.index = 0;
  state.correctCount = 0;
  state.roundWrong = [];
  renderQuestion();
  showScreen("quiz");
  maybeTour("quiz");
}

// 오늘의 학습: 계획표 순서 그대로 문제를 모아요.
//   복습(모든 과목) → 과목별·단원별 새 문제 → 모자라면 고른 과목의 다른 새 문제
// 한 판은 10문제까지. 목표가 20이면 두 판으로 나눠 풀어요(한 번에 너무 길면 지쳐요).
async function startToday() {
  const plan = state.todayPlan;
  if (!plan) return renderHome();
  const pool = [];
  const used = new Set();
  const add = (q, subject) => {
    const key = subject.id + ":" + q.id;
    if (used.has(key)) return;
    used.add(key);
    pool.push(tagQuestion(q, subject));
  };
  try {
    for (const p of plan.reviewParts) {
      const ids = dueIds(p.subject.id);
      const qs = await loadQuestions(p.subject);
      shuffle(qs.filter((q) => ids.includes(q.id))).slice(0, p.count).forEach((q) => add(q, p.subject));
    }
    for (const p of plan.newParts) {
      const seen = getSeen(p.subject.id);
      const qs = await loadQuestions(p.subject);
      shuffle(qs.filter((q) => q.unit === p.unit.name && !(q.id in seen))).slice(0, p.count).forEach((q) => add(q, p.subject));
    }
    if (!pool.length) {
      for (const s of getMySubjects()) {
        const seen = getSeen(s.id);
        (await loadQuestions(s)).filter((q) => !(q.id in seen)).forEach((q) => add(q, s));
      }
    }
  } catch (e) {
    return renderHome();
  }
  const remaining = Math.max(getGoal() - getDoneToday(), 1);
  startRound("today", null, pool, Math.min(QUESTIONS_PER_ROUND, remaining));
}

// -------------------------------------------------------------
// 3. 문제 하나 그리기
// -------------------------------------------------------------
function renderQuestion() {
  const q = state.questions[state.index];
  const total = state.questions.length;
  state.answered = false;
  state.picked = [];

  $("quiz-progress").textContent = state.index + 1 + "/" + total;
  // 진행 바: '얼마나 남았는지' 보이면 끝까지 풀 확률이 올라가요.
  $("progress-bar").style.width = (state.index / total) * 100 + "%";
  const label = MODE_LABEL[state.mode];
  const subjectTag = isMixed(state.mode) ? q._sname + " · " : "";
  $("quiz-unit").textContent = (label && state.mode !== "all" ? label + " · " : "") + subjectTag + q.unit;
  $("quiz-question").textContent = q.question;
  $("quiz-feedback").hidden = true;

  // 오류 제보 링크: 주소 안의 {subject}, {id} 자리에 과목과 문제 번호를 끼워 넣어요.
  // 구글폼 '미리 채워진 링크'와 함께 쓰면 두 칸이 자동으로 채워져요.
  const reportUrl = state.config.reportUrl;
  const report = $("report-link");
  report.hidden = !reportUrl;
  if (reportUrl) {
    report.href = reportUrl
      .replace("{subject}", encodeURIComponent(q._sname))
      .replace("{id}", encodeURIComponent(q.id));
  }
  // 개념 정리 링크: guide/<과목>-<단원 번호>.html#<문제 번호> (tool/build_guide.py가 만드는 주소)
  const guide = $("guide-link");
  const gSubject = state.config.subjects.find((s) => s.id === q._sid);
  const gUnit = gSubject ? (gSubject.units || []).findIndex((u) => u.name === q.unit) : -1;
  guide.hidden = gUnit < 0;
  if (gUnit >= 0) guide.href = "guide/" + q._sid + "-" + (gUnit + 1) + ".html#" + encodeURIComponent(q.id);
  // 문제 번호 표시: 제보할 때 이 번호를 보고 적으면 돼요.
  $("report-id").textContent = q._sname + " · 문제 번호 " + q.id;

  const nextBtn = $("next-btn");
  nextBtn.disabled = true;
  $("dont-know").hidden = false;

  if (isOrder(q)) renderOrder(q);
  else renderChoice(q);
}

// 4지선다 그리기
function renderChoice(q) {
  $("order-box").hidden = true;
  $("quiz-choices").hidden = false;
  // 답을 고르기 전에는 '다음' 버튼을 회색으로 잠가요.
  // 버튼이 사라졌다 나타나면 손가락 위치가 흔들리니까, 자리는 그대로 두고 상태만 바꿔요.
  $("next-btn").textContent = "정답을 골라주세요";

  // 보기 섞기: 보기마다 "원래 몇 번이었는지"를 같이 들고 다녀야
  // 섞은 뒤에도 정답을 알아볼 수 있어요.
  const choices = shuffle(q.choices.map((text, originalIndex) => ({ text, originalIndex })));

  const box = $("quiz-choices");
  box.innerHTML = "";
  choices.forEach((choice, i) => {
    const btn = document.createElement("button");
    btn.className = "choice";
    btn.innerHTML = '<span class="num">' + (i + 1) + "</span><span>" + escapeHtml(choice.text) + "</span>";
    btn.dataset.correct = String(choice.originalIndex === q.answer);
    btn.addEventListener("click", () => answerChoice(btn, q));
    box.appendChild(btn);
  });
}

// 흐름 문제 그리기: 위에는 순서 칸 4개, 아래에는 섞인 사건 버튼 4개.
// 끌어서 옮기기(드래그)보다 '눌러서 차례대로 고르기'가 폰에서 훨씬 쉽고 실수가 적어요.
function renderOrder(q) {
  $("quiz-choices").hidden = true;
  $("order-box").hidden = false;
  $("next-btn").textContent = "순서대로 눌러주세요";

  const pool = $("order-pool");
  pool.hidden = false;
  $("order-hint").hidden = false;
  pool.innerHTML = "";
  // 사건 버튼에는 숫자 대신 '가나다라'를 붙여요. 위 순서 칸의 1~4와 헷갈리지 않게요.
  const LETTERS = ["가", "나", "다", "라"];
  shuffleNotSorted(q.items).forEach((item, i) => {
    const btn = document.createElement("button");
    btn.className = "choice order-item";
    btn.dataset.item = item;
    btn.innerHTML = '<span class="num letter">' + LETTERS[i] + "</span><span>" + escapeHtml(item) + "</span>";
    btn.addEventListener("click", () => pickOrder(item));
    pool.appendChild(btn);
  });
  drawOrderSlots(q);
}

// 순서 칸 다시 그리기. 칸을 누르면 그 사건을 빼요(잘못 눌렀을 때 고칠 수 있게).
function drawOrderSlots(q) {
  const slots = $("order-slots");
  slots.innerHTML = "";
  for (let i = 0; i < q.items.length; i++) {
    const item = state.picked[i];
    const slot = document.createElement("button");
    slot.className = "order-slot" + (item ? " filled" : "");
    slot.disabled = !item || state.answered;
    slot.dataset.pos = String(i);
    slot.innerHTML =
      '<span class="slot-num">' + (i + 1) + "</span>" +
      (item ? "<span>" + escapeHtml(item) + "</span>" : '<span class="slot-empty">' + (i === state.picked.length ? "여기에 들어가요" : "") + "</span>");
    if (item) slot.addEventListener("click", () => unpickOrder(i));
    slots.appendChild(slot);
  }

  // 이미 고른 사건 버튼은 흐리게 잠가요.
  document.querySelectorAll(".order-item").forEach((btn) => {
    btn.disabled = state.answered || state.picked.includes(btn.dataset.item);
    btn.classList.toggle("used", state.picked.includes(btn.dataset.item));
  });

  if (!state.answered) {
    const full = state.picked.length === q.items.length;
    $("next-btn").disabled = !full;
    $("next-btn").textContent = full ? "정답 확인" : "순서대로 눌러주세요";
  }
}

function pickOrder(item) {
  const q = state.questions[state.index];
  if (state.answered || state.picked.includes(item)) return;
  state.picked.push(item);
  drawOrderSlots(q);
}

function unpickOrder(pos) {
  const q = state.questions[state.index];
  if (state.answered) return;
  state.picked.splice(pos, 1);
  drawOrderSlots(q);
}

// -------------------------------------------------------------
// 채점 결과 기록 (두 문제 종류가 함께 써요)
// -------------------------------------------------------------
function recordResult(q, isCorrect) {
  const subjectId = q._sid;

  // 오늘 푼 문제 수 +1 (오늘의 학습 목표용)
  save("done:" + todayKey(), getDoneToday() + 1);

  // 풀이 기록 (약점 지도용)
  const seen = getSeen(subjectId);
  seen[q.id] = isCorrect ? 1 : 0;
  setSeen(subjectId, seen);

  // 오답노트: 틀리면 넣고, 어느 모드에서든 맞히면 빼요.
  let wrongIds = getWrongIds(subjectId);
  const wasWrong = wrongIds.includes(q.id);
  if (isCorrect) {
    state.correctCount++;
    wrongIds = wrongIds.filter((id) => id !== q.id);
  } else {
    state.roundWrong.push(q);
    if (!wrongIds.includes(q.id)) wrongIds.push(q.id);
  }
  setWrongIds(subjectId, wrongIds);

  // 복습 일정
  // - 틀리면: 처음부터 다시, 내일 복습
  // - 복습할 날에 맞히면: 다음 간격으로(1일 → 3일 → 7일), 세 번 다 맞히면 졸업
  // - 아직 복습할 날이 아닌데 맞힌 건 그대로 둬요. 너무 빨리 다시 본 건 기억력 확인이 아니니까요.
  // 돌려주는 note: 해설 아래에 '기록이 어디로 갔는지' 한 줄로 보여줘요.
  const review = getReview(subjectId);
  let note = "";
  if (!isCorrect) {
    review[q.id] = { step: 0, due: addDays(REVIEW_GAPS[0]) };
    note = "오답노트에 담았어요. 내일 복습으로 다시 나와요.";
  } else if (review[q.id] && review[q.id].due <= todayKey()) {
    const step = review[q.id].step + 1;
    if (step >= REVIEW_GAPS.length) {
      delete review[q.id];
      note = "복습 3번을 모두 통과해서 복습 목록에서 뺐어요.";
    } else {
      review[q.id] = { step, due: addDays(REVIEW_GAPS[step]) };
      note = "복습 " + step + "번째 통과. 다음 복습은 " + REVIEW_GAPS[step] + "일 뒤예요.";
    }
  } else if (wasWrong) {
    note = "맞혀서 오답노트에서 뺐어요.";
  }
  setReview(subjectId, review);
  return note;
}

// 해설 보여주기 + 다음 버튼 열기 (두 문제 종류 공통)
function showFeedback(q, isCorrect, extra, note, gaveUp) {
  $("dont-know").hidden = true;
  const title = $("feedback-title");
  title.textContent = isCorrect ? "정답이에요" : gaveUp ? "정답을 확인해요" : "아쉬워요";
  title.className = "feedback-title " + (isCorrect ? "good" : gaveUp ? "" : "bad");
  // 1) 흐름 문제를 틀렸으면 정답 순서를 번호 목록으로
  const orderBox = $("feedback-order-box");
  const showOrder = isOrder(q) && !isCorrect;
  orderBox.hidden = !showOrder;
  $("feedback-order").innerHTML = showOrder ? q.items.map((it) => "<li>" + escapeHtml(it) + "</li>").join("") : "";

  // 2) 해설 본문과 마지막 '👉' 요약 줄을 나눠요.
  //    요약 줄은 상자로 따로 보여 주고, '구별'은 항목마다 한 줄씩 끊어서 읽기 쉽게 해요.
  const full = (extra ? extra + "\n\n" : "") + q.explanation;
  const cut = full.lastIndexOf("\n\n👉");
  const body = cut >= 0 ? full.slice(0, cut) : full;
  const tipLine = cut >= 0 ? full.slice(cut + 2).replace(/^👉\s*/, "") : "";
  $("feedback-text").textContent = body;
  const tip = $("feedback-tip");
  tip.hidden = !tipLine;
  if (tipLine) {
    const colon = tipLine.indexOf(":");
    const label = colon > 0 && colon <= 8 ? tipLine.slice(0, colon).trim() : "핵심";
    const rest = colon > 0 && colon <= 8 ? tipLine.slice(colon + 1).trim() : tipLine;
    let inner;
    if (rest.includes(" / ")) {
      // 구별: 항목마다 한 줄씩
      inner = "<ul>" + rest.split(" / ").map((x) => "<li>" + escapeHtml(x) + "</li>").join("") + "</ul>";
    } else if (rest.includes(" → ")) {
      // 흐름: 위에서 아래로 이어지는 단계
      inner = '<ol class="tip-flow">' + rest.split(" → ").map((x) => "<li>" + escapeHtml(x) + "</li>").join("") + "</ol>";
    } else {
      inner = '<p class="tip-steps">' + escapeHtml(rest) + "</p>";
    }
    tip.innerHTML = '<p class="feedback-label">' + escapeHtml(label) + "</p>" + inner;
  }
  const noteEl = $("feedback-note");
  noteEl.textContent = note || "";
  noteEl.hidden = !note;
  noteEl.className = "feedback-note " + (isCorrect ? "good" : "bad");
  $("quiz-feedback").hidden = false;

  const last = state.index === state.questions.length - 1;
  const nextBtn = $("next-btn");
  nextBtn.disabled = false;
  nextBtn.textContent = last ? "결과 보기" : "다음 문제";

  // 해설이 화면 아래로 밀려 안 보일 수 있으니 부드럽게 보여줘요.
  $("quiz-feedback").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// 4지선다: 보기를 눌렀을 때
function answerChoice(clicked, q) {
  if (state.answered) return; // 두 번 눌러도 한 번만 처리
  state.answered = true;
  const isCorrect = clicked.dataset.correct === "true";

  // 정답은 초록, 고른 오답은 빨강, 나머지는 흐리게.
  document.querySelectorAll("#quiz-choices .choice").forEach((btn) => {
    btn.disabled = true;
    if (btn.dataset.correct === "true") btn.classList.add("correct");
    else if (btn !== clicked) btn.classList.add("dim");
  });
  if (!isCorrect) clicked.classList.add("wrong");

  showFeedback(q, isCorrect, null, recordResult(q, isCorrect));
}

// 흐름 문제: '정답 확인'을 눌렀을 때
function checkOrder() {
  const q = state.questions[state.index];
  state.answered = true;
  const isCorrect = state.picked.every((item, i) => item === q.items[i]);

  // 칸마다 맞은 자리면 초록, 틀린 자리면 빨강
  drawOrderSlots(q);
  document.querySelectorAll(".order-slot").forEach((slot, i) => {
    slot.classList.add(state.picked[i] === q.items[i] ? "correct" : "wrong");
  });

  // 확인 뒤에는 사건 버튼이 더 필요 없어요. 숨겨야 해설이 바로 아래에 붙어서 폰에서도 보여요.
  $("order-pool").hidden = true;
  $("order-hint").hidden = true;

  // 틀렸으면 정답 순서를 먼저 번호 목록으로 보여 주고, 그 아래에 '왜' 해설을 이어 붙여요.
  showFeedback(q, isCorrect, null, recordResult(q, isCorrect));
}

// 모르겠어요: 틀린 것과 똑같이 기록해요(오답노트 + 내일 복습). 정답만 보여주고 넘어가요.
function dontKnow() {
  const q = state.questions[state.index];
  if (state.answered) return;
  state.answered = true;
  if (isOrder(q)) {
    drawOrderSlots(q);
    $("order-pool").hidden = true;
    $("order-hint").hidden = true;
  } else {
    document.querySelectorAll("#quiz-choices .choice").forEach((btn) => {
      btn.disabled = true;
      btn.classList.add(btn.dataset.correct === "true" ? "correct" : "dim");
    });
  }
  showFeedback(q, false, null, recordResult(q, false), true);
}

function next() {
  const q = state.questions[state.index];
  if (!state.answered) {
    // 흐름 문제에서 4칸을 다 채우고 누르면 '정답 확인'
    if (isOrder(q) && state.picked.length === q.items.length) checkOrder();
    return;
  }
  if (state.index < state.questions.length - 1) {
    state.index++;
    renderQuestion();
    window.scrollTo(0, 0);
  } else {
    renderResult();
  }
}

// -------------------------------------------------------------
// 4. 결과 화면
// -------------------------------------------------------------
function renderResult() {
  const total = state.questions.length;
  const score = state.correctCount;

  const label = state.mode === "unit" ? state.unit : MODE_LABEL[state.mode];
  // 여러 과목이 섞인 판이면 과목 이름 대신 '오늘의 학습'만 보여줘요.
  const mixed = isMixed(state.mode);
  $("result-subject").textContent = mixed ? label : state.subject.name + " · " + label;
  $("result-score").innerHTML = score + "<small> / " + total + "</small>";

  const rate = score / total;
  $("result-message").textContent =
    (state.mode === "review" || state.mode === "reviewAll") && rate === 1 ? "오늘 복습을 마쳤어요. 다음 복습 날짜에 다시 알려드릴게요." :
    rate === 1 ? "전부 맞혔어요. 이 범위는 자신 있어도 돼요." :
    rate >= 0.6 ? "좋아요. 다시 볼 문제는 내일 복습에 자동으로 올라가요." :
    "괜찮아요. 다시 볼 문제는 내일 복습에 자동으로 올라가요.";

  // 틀린 문제 목록: 처음엔 3개만 보여주고, 나머지는 '모두 보기'로 펼쳐요.
  // 길게 늘어지면 아래 버튼이 묻히고, 다 보고 싶은 사람은 한 번만 누르면 되니까요.
  state.lastWrong = state.roundWrong.slice();
  state.wrongOpen = false;
  drawResultWrong();
  drawSchedule();
  $("result-back-btn").textContent = mixed || state.fromHome ? "홈으로" : "단원 보기";

  // 오늘 목표 진행: 한 판이 끝날 때마다 "오늘 얼마나 왔는지" 보여줘요.
  const goal = getGoal();
  const done = getDoneToday();
  const left = Math.max(goal - done, 0);
  $("result-today").textContent =
    "오늘의 학습 " + Math.min(done, goal) + "/" + goal + (left ? " · " + left + "문제 남았어요" : " · 목표 달성");

  // 가장 권하고 싶은 행동을 오른쪽 큰 파란 버튼에.
  const retry = $("retry-btn");
  if (state.mode === "today" && left > 0) {
    // 오늘의 학습 중이면 '이어서'가 가장 자연스러운 다음 행동이에요.
    // 틀린 문제는 내일 복습에 자동으로 올라가니 따로 챙기지 않아도 돼요.
    retry.textContent = "이어서 " + Math.min(left, QUESTIONS_PER_ROUND) + "문제 더";
    retry.onclick = () => startQuiz("today");
  } else if (state.roundWrong.length > 0) {
    // 방금 틀린 문제만 바로 다시. (오늘의 학습처럼 과목이 섞여 있어도 돼요)
    retry.textContent = "틀린 문제 다시 풀기";
    retry.onclick = () => startQuiz("again");
  } else if (state.mode === "reviewAll" || state.mode === "wrongAll") {
    retry.textContent = "오늘의 학습으로";
    retry.onclick = renderHome;
  } else if (mixed) {
    retry.textContent = "홈에서 계속";
    retry.onclick = renderHome;
  } else if (state.mode === "review" || state.mode === "wrong") {
    retry.textContent = "새 문제 풀기";
    retry.onclick = () => startQuiz("all");
  } else {
    retry.textContent = "한 판 더";
    retry.onclick = () => startQuiz(state.mode, state.unit);
  }

  $("progress-bar").style.width = "100%";
  showScreen("result");
}

// 틀린 문제의 복습 날짜: 1일 뒤 → (그로부터) 3일 뒤 → (그로부터) 7일 뒤.
function drawSchedule() {
  const n = state.roundWrong.length;
  $("result-schedule").hidden = n === 0;
  if (!n) return;
  // '모르겠어요'로 넘긴 문제도 들어가서 '틀린'이 아니라 '다시 볼'이라고 불러요.
  $("schedule-title").textContent = "다시 볼 " + n + "문제의 복습 날짜";
  // 날짜 3개를 한 줄로. 장식 없이 날짜만 보여줘요.
  const fmt = (days) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d.getMonth() + 1 + "월 " + d.getDate() + "일";
  };
  let day = 0;
  $("schedule-steps").innerHTML = REVIEW_GAPS.map((gap, i) => {
    day += gap;
    return "<li><small>" + (i + 1) + "차 복습</small><strong>" + fmt(day) + "</strong></li>";
  }).join("");
}

const WRONG_PREVIEW = 3;
function drawResultWrong() {
  const list = state.roundWrong;
  const shown = state.wrongOpen ? list : list.slice(0, WRONG_PREVIEW);
  const mixed = new Set(list.map((q) => q._sid)).size > 1;
  $("result-wrong-list").innerHTML = shown
    .map((q) =>
      "<li>" + (mixed ? '<span class="tag">' + escapeHtml(q._sname) + "</span>" : "") +
      escapeHtml(isOrder(q) ? "[흐름] " + q.items.slice().sort().join(", ") : q.question) +
      "<span>정답: " + escapeHtml(answerText(q)) + "</span></li>")
    .join("");
  $("result-wrong").hidden = list.length === 0;
  const more = $("result-wrong-more");
  more.hidden = list.length <= WRONG_PREVIEW;
  more.textContent = state.wrongOpen ? "접기" : "모두 보기 (" + list.length + ")";
}

// -------------------------------------------------------------
// 키보드: 컴퓨터로 푸는 사람은 1~4로 고르고 Enter로 넘어가요.
// -------------------------------------------------------------
document.addEventListener("keydown", (e) => {
  if ($("screen-quiz").hidden) return;
  const q = state.questions[state.index];
  if (["1", "2", "3", "4"].includes(e.key) && !state.answered) {
    const selector = isOrder(q) ? ".order-item" : "#quiz-choices .choice";
    const btn = document.querySelectorAll(selector)[Number(e.key) - 1];
    if (btn && !btn.disabled) btn.click();
  } else if (e.key === "Backspace" && isOrder(q) && !state.answered && state.picked.length) {
    unpickOrder(state.picked.length - 1);
  } else if (e.key === "Enter") {
    e.preventDefault();
    next();
  }
});

// -------------------------------------------------------------
// 방문자 통계 (Cloudflare Web Analytics)
// config.json에 토큰이 있을 때만 켜요. 쿠키를 쓰지 않고 개인을 추적하지 않는 방식이에요.
// -------------------------------------------------------------
// -------------------------------------------------------------
// 주인 모드: 내가 들어간 건 방문자 수에서 빼기
// 사이트 주소 뒤에 ?me=1 을 붙여 한 번 들어가면, 그 기기·브라우저는 그때부터 통계에 안 잡혀요.
// 되돌리려면 ?me=0 으로 한 번 들어가면 돼요.
// (주소에 붙은 ?me=1 은 바로 지워요. 실수로 그 주소를 남에게 공유하는 일을 막으려고요.)
// -------------------------------------------------------------
function checkOwnerMode() {
  try {
    const params = new URLSearchParams(location.search);
    if (params.has("me")) {
      save("noTrack", params.get("me") === "1");
      params.delete("me");
      const q = params.toString();
      history.replaceState(null, "", location.pathname + (q ? "?" + q : "") + location.hash);
    }
  } catch (e) {}
  const owner = load("noTrack", false) === true;
  const note = $("owner-note");
  if (note) note.hidden = !owner;
  return owner;
}

function startAnalytics() {
  const token = state.config.analyticsToken;
  if (!token || state.owner) return;
  const s = document.createElement("script");
  s.defer = true;
  s.src = "https://static.cloudflareinsights.com/beacon.min.js";
  s.setAttribute("data-cf-beacon", JSON.stringify({ token }));
  document.head.appendChild(s);
}

// -------------------------------------------------------------
// 시작
// -------------------------------------------------------------
async function init() {
  try {
    const res = await fetch(withVersion("data/config.json"));
    if (!res.ok) throw new Error("config.json 없음");
    state.config = await res.json();
    // 오늘의 한마디 목록. 못 불러와도 사이트는 동작해야 하니 실패는 조용히 넘어가요.
    try {
      const qr = await fetch(withVersion("data/quotes.json"));
      state.quotes = qr.ok ? await qr.json() : [];
    } catch (e) {
      state.quotes = [];
    }
  } catch (e) {
    $("ready-list").textContent = "설정을 불러오지 못했어요. 새로고침해 주세요.";
    showError();
    return;
  }

  // 탭 제목에는 '검정고시'도 같이 둬요. 검색에서 무슨 사이트인지 바로 알 수 있게요.
  document.title = state.config.siteName + " · 고졸 검정고시 연습 퀴즈";
  $("site-name").textContent = state.config.siteName;
  if (state.config.tagline) $("site-tagline").textContent = state.config.tagline;

  // 버튼 연결. 요소가 없을 때 바로 멈추지 않도록 on() 도우미를 써요.
  // (예전에 빈 화면이 된 건 없는 버튼에 연결하려다 코드 전체가 멈춘 것이었어요.)
  const on = (id, event, fn) => {
    const el = $(id);
    if (el) el.addEventListener(event, fn);
    else console.warn("화면에 없는 요소:", id);
  };
  on("next-btn", "click", next);
  // 오늘의 학습·홈의 '오늘의 순서 문제'에서 시작했으면 홈으로, 과목 화면에서 시작했으면 과목 화면으로.
  const backFromRound = () => (isMixed(state.mode) || state.fromHome ? renderHome() : openSubject(state.subject));
  on("quit-btn", "click", backFromRound);
  on("result-home-btn", "click", renderHome);
  on("result-wrong-more", "click", () => {
    state.wrongOpen = !state.wrongOpen;
    drawResultWrong();
  });
  on("subject-back-btn", "click", renderHome);
  // 오늘의 학습에서 온 경우엔 홈(오늘 카드)으로, 아니면 과목 화면으로 돌아가요.
  on("result-back-btn", "click", backFromRound);
  on("subject-all-btn", "click", () => startQuiz("all"));
  on("subject-wrong-btn", "click", () => startQuiz("wrong"));
  on("flow-card", "click", () => startQuiz("flow"));
  on("theme-btn", "click", () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    save("theme", next);
    renderThemeBtn();
  });
  renderThemeBtn();
  on("dont-know", "click", dontKnow);
  const tourAgain = () => { window.scrollTo(0, 0); startTour("home"); };
  on("help-btn", "click", tourAgain);
  on("tour-again", "click", tourAgain);

  // 일부 컴퓨터 브라우저는 숨긴 날짜칸을 눌러도 달력이 안 열려요.
  // 그래서 직접 달력을 열어달라고 요청해요(지원하는 브라우저에서만).
  on("exam-date-input", "click", (e) => {
    try { e.target.showPicker(); } catch (err) { /* 미지원이면 기본 동작 */ }
  });
  on("exam-date-input", "change", (e) => {
    save("examDate", e.target.value);
    renderDday();
  });

  state.owner = checkOwnerMode();
  startAnalytics();
  renderHome();
}

init();
