"use strict";

/*
 * 추첨 공개 엔진 (학년별 라운드)
 * 1) 전체 참가자 공개 + 섞기 연출
 * 2) 학년마다: 해당 학년 인원을 풀에 모아 섞고 → 팀 순서대로 한 명씩 뽑기
 * - event(저장된 편성표)는 읽기 전용(deepFreeze). 연출 상태(revealState)만 따로 관리한다.
 * - 섞기·슬롯 효과는 화면 연출일 뿐, 누가 어느 팀인지는 저장된 배정표 그대로다.
 */
const REVEAL_PREFS_KEY = "teamDraw.revealPrefs";
const SPEED_TABLE = {
  slow: { hold: 1900, team: 1800, slot: 1700, shuffle: 5000, gradeShuffle: 2600 },
  normal: { hold: 1200, team: 1200, slot: 1100, shuffle: 3600, gradeShuffle: 1800 },
  fast: { hold: 650, team: 700, slot: 600, shuffle: 2200, gradeShuffle: 1000 }
};

let revealEvent = null;
let revealLabels = {};
let revealTeams = [];
let revealSteps = [];
let revealPrefs = null;
let revealTimer = null;
let audioCtx = null;
const revealState = {
  status: "idle", // idle | running | completed
  stepIndex: 0,
  isPaused: false,
  busy: false,
  runId: 0,
  warned: false,
  revealedParticipantIds: []
};

function deepFreeze(obj) {
  Object.values(obj).forEach((v) => { if (v && typeof v === "object") deepFreeze(v); });
  return Object.freeze(obj);
}

function buildSteps(event, teams) {
  const steps = [{ kind: "shuffleAll" }];
  const grades = GRADES.filter((g) => event.participants.some((p) => p.grade === g));
  grades.forEach((g) => {
    const lists = teams.map((t) =>
      shuffleArray(event.participants.filter((p) => p.teamId === t.id && p.grade === g)));
    const total = lists.reduce((s, l) => s + l.length, 0);
    steps.push({ kind: "grade", grade: g, total });
    const rounds = Math.max(0, ...lists.map((l) => l.length));
    let n = 0;
    for (let k = 0; k < rounds; k += 1) {
      lists.forEach((list, ti) => {
        if (list[k]) {
          n += 1;
          steps.push({ kind: "pick", grade: g, pid: list[k].id, teamId: teams[ti].id, n, total });
        }
      });
    }
  });
  return steps;
}

function loadRevealPrefs(event) {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(REVEAL_PREFS_KEY + "." + event.id) || "{}"); } catch (e) { saved = {}; }
  // 연출 방식은 관리자 설정만 따르고, 속도·효과음만 이 화면에서 조절한다.
  return Object.assign({}, event.drawSettings, { revealSpeed: saved.revealSpeed || event.drawSettings.revealSpeed, soundEnabled: "soundEnabled" in saved ? saved.soundEnabled : event.drawSettings.soundEnabled });
}

function saveRevealPrefs() {
  try { localStorage.setItem(REVEAL_PREFS_KEY + "." + revealEvent.id, JSON.stringify(revealPrefs)); } catch (e) { /* 무시 */ }
}

/* ---------- 효과음 ---------- */
function playTone(freq, duration, type, delay) {
  if (!revealPrefs || !revealPrefs.soundEnabled) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t0 = audioCtx.currentTime + (delay || 0);
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type || "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.16, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.05);
  } catch (e) { /* 효과음 실패 시 소리 없이 진행 */ }
}
const sound = {
  tick: () => playTone(880, 0.06, "triangle"),
  shuffle: () => playTone(300 + Math.random() * 300, 0.08, "square"),
  flip: () => { playTone(523, 0.18, "sine"); playTone(784, 0.22, "sine", 0.08); },
  team: () => { playTone(392, 0.3, "sine"); playTone(494, 0.3, "sine", 0.1); playTone(587, 0.4, "sine", 0.2); },
  finale: () => [523, 659, 784, 1047].forEach((f, i) => playTone(f, 0.45, "sine", i * 0.14))
};

/* ---------- 화면 헬퍼 ---------- */
const $r = (id) => document.getElementById(id);

function showPanel(name) {
  ["introPanel", "playPanel", "finalePanel"].forEach((id) => { $r(id).hidden = id !== name; });
}

function setPhase(phase) {
  const play = $r("playPanel");
  play.classList.toggle("phase-shuffle", phase === "shuffle");
  $r("teamBoard").hidden = phase === "shuffle";
}

function setBanner(kicker, title, sub) {
  const el = $r("phaseBanner");
  el.classList.remove("show");
  void el.offsetWidth;
  el.innerHTML = '<span class="kicker">' + escapeHtml(kicker) + "</span><strong>" + escapeHtml(title) + "</strong><span class=\"sub\">" + escapeHtml(sub) + "</span>";
  el.classList.add("show");
}

function poolChip(p) {
  return '<span class="pchip g' + p.grade + '" data-pid="' + p.id + '"><b>' + p.grade + "</b>" + escapeHtml(revealLabels[p.id]) + "</span>";
}

function renderPool(list) {
  $r("pool").innerHTML = list.map(poolChip).join("");
}

function renderTeamBoard() {
  $r("teamBoard").innerHTML = revealTeams.map((t) => {
    const total = revealEvent.participants.filter((p) => p.teamId === t.id).length;
    return '<section class="tcol" data-team="' + t.id + '" style="--team:' + escapeHtml(t.color || "#1F5FD1") + '">' +
      '<header><h3>' + escapeHtml(t.name) + '</h3><span class="tcount"><b>0</b>/' + total + "</span></header>" +
      '<ul class="tlist"></ul></section>';
  }).join("");
}

function shuffleArray(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// FLIP 방식으로 칩 위치를 부드럽게 섞는다.
function shuffleChipsOnce(container) {
  const chips = Array.from(container.children);
  const first = new Map(chips.map((c) => [c, c.getBoundingClientRect()]));
  shuffleArray(chips).forEach((c) => container.appendChild(c));
  chips.forEach((c) => {
    const f = first.get(c);
    const l = c.getBoundingClientRect();
    c.style.transition = "none";
    c.style.transform = "translate(" + (f.left - l.left) + "px," + (f.top - l.top) + "px)";
  });
  void container.offsetWidth;
  chips.forEach((c) => {
    c.style.transition = "transform .3s ease";
    c.style.transform = "";
  });
}

async function runShuffle(duration, token) {
  const pool = $r("pool");
  pool.classList.add("shuffling");
  const end = Date.now() + duration;
  while (Date.now() < end) {
    if (token !== revealState.runId) break;
    shuffleChipsOnce(pool);
    sound.shuffle();
    await wait(340);
  }
  pool.classList.remove("shuffling");
}

function updateProgress() {
  const total = revealSteps.length || 1;
  const done = Math.min(revealState.stepIndex, total);
  $r("progressBar").style.width = Math.round((done / total) * 100) + "%";
  const step = revealSteps[Math.max(0, revealState.stepIndex - 1)];
  let label = "준비 완료";
  if (revealState.status === "completed") label = "공개 완료";
  else if (revealState.status === "running" && step) {
    if (step.kind === "shuffleAll") label = "전체 인원 섞는 중";
    else if (step.kind === "grade") label = gradeLabel(step.grade) + " 추첨 시작";
    else label = gradeLabel(step.grade) + " 추첨 " + step.n + " / " + step.total;
  }
  $r("stepLabel").textContent = label;
}

function setControls() {
  const running = revealState.status === "running";
  const done = revealState.status === "completed";
  $r("btnPause").hidden = !running;
  $r("btnPause").textContent = revealState.isPaused ? "▶ 재개" : "⏸ 일시정지";
  $r("btnNext").hidden = !running;
  $r("btnNext").disabled = revealState.busy;
  $r("btnSkip").hidden = !running;
  $r("btnResults").hidden = !(running || done);
  $r("btnResults").disabled = done;
}

/* ---------- 스포트라이트(뽑는 카드) ---------- */
function resetSpotlight(team) {
  const spot = $r("spotlight");
  const inner = $r("spotInner");
  spot.hidden = false;
  spot.style.setProperty("--team", team.color || "#1F5FD1");
  $r("spotTeam").textContent = team.name + " 차례";
  inner.style.transition = "none";
  spot.classList.remove("flipped", "spinning", "settled");
  $r("spotName").textContent = "";
  void inner.offsetWidth;
  inner.style.transition = "";
  spot.classList.remove("pulse");
  void spot.offsetWidth;
  spot.classList.add("pulse");
}

async function drawName(label, remainingNames, speed, token) {
  const spot = $r("spotlight");
  const nameEl = $r("spotName");
  spot.classList.add("flipped");
  sound.flip();
  if (revealPrefs.animation === "slot") {
    spot.classList.add("spinning");
    const end = Date.now() + speed.slot;
    while (Date.now() < end) {
      if (token !== revealState.runId) return;
      nameEl.textContent = remainingNames[Math.floor(Math.random() * remainingNames.length)];
      sound.tick();
      await wait(70);
    }
    spot.classList.remove("spinning");
  }
  nameEl.textContent = label;
  spot.classList.add("settled");
}

function placeMember(p, team) {
  const chip = $r("pool").querySelector('[data-pid="' + p.id + '"]');
  if (chip) {
    chip.classList.add("picked");
    setTimeout(() => chip.remove(), 450);
  }
  const col = $r("teamBoard").querySelector('[data-team="' + team.id + '"]');
  if (!col) return;
  const li = document.createElement("li");
  li.className = "member pop";
  li.innerHTML = '<b class="gbadge g' + p.grade + '">' + p.grade + "학년</b>" + escapeHtml(revealLabels[p.id]);
  col.querySelector(".tlist").appendChild(li);
  const c = col.querySelector(".tcount b");
  c.textContent = String(Number(c.textContent) + 1);
}

async function executeStep(step, token) {
  const speed = SPEED_TABLE[revealPrefs.revealSpeed] || SPEED_TABLE.normal;
  const all = revealEvent.participants;

  if (step.kind === "shuffleAll") {
    showPanel("playPanel");
    setPhase("shuffle");
    $r("spotlight").hidden = true;
    setBanner("STEP 0", "오늘의 참가자 " + all.length + "명", "이름표를 잘 섞고 있어요…");
    renderPool([...all].sort((a, b) => a.revealOrder - b.revealOrder));
    sound.team();
    await wait(1200);
    await runShuffle(speed.shuffle, token);
    if (token !== revealState.runId) return;
    setBanner("STEP 0", "섞기 완료!", "이제 학년별로 팀을 뽑아 볼까요?");
    await wait(speed.team + 500);
  } else if (step.kind === "grade") {
    setPhase("draw");
    if (!$r("teamBoard").children.length) renderTeamBoard();
    $r("spotlight").hidden = true;
    const remaining = all.filter((p) => p.grade === step.grade && !revealState.revealedParticipantIds.includes(p.id));
    setBanner(gradeLabel(step.grade) + " 추첨", gradeLabel(step.grade) + " " + step.total + "명", "각 팀에서 한 명씩 차례로 뽑습니다");
    renderPool(remaining);
    sound.team();
    await wait(speed.team);
    await runShuffle(speed.gradeShuffle, token);
  } else if (step.kind === "pick") {
    const p = all.find((x) => x.id === step.pid);
    const team = revealTeams.find((t) => t.id === step.teamId);
    if (!p || !team || revealState.revealedParticipantIds.includes(p.id)) return;
    revealState.revealedParticipantIds.push(p.id);
    const names = all.filter((x) => x.grade === step.grade && !revealState.revealedParticipantIds.includes(x.id)).map((x) => x.name);
    resetSpotlight(team);
    await wait(500);
    if (token !== revealState.runId) return;
    await drawName(revealLabels[p.id], names.length ? names.concat(p.name) : [p.name], speed, token);
    if (token !== revealState.runId) return;
    await wait(450);
    placeMember(p, team);
    await wait(speed.hold);
  }
}

function scheduleNext() {
  clearTimeout(revealTimer);
  if (revealState.status !== "running" || revealState.isPaused) return;
  revealTimer = setTimeout(revealNext, 250);
}

/* ---------- 공개 컨트롤러 ---------- */
async function revealNext() {
  if (revealState.status !== "running" || revealState.busy) return; // 중복 실행 방지
  if (revealState.stepIndex >= revealSteps.length) { completeReveal(); return; }

  const token = revealState.runId;
  const step = revealSteps[revealState.stepIndex];
  revealState.stepIndex += 1;
  revealState.busy = true;
  setControls();
  updateProgress();
  try {
    await executeStep(step, token);
  } finally {
    if (token === revealState.runId) revealState.busy = false;
  }
  if (token !== revealState.runId) return;

  setControls();
  if (revealState.stepIndex >= revealSteps.length) {
    if (!revealState.isPaused) {
      await wait(900);
      if (token === revealState.runId) completeReveal();
    }
    return;
  }
  scheduleNext();
}

function resetStage() {
  $r("pool").innerHTML = "";
  $r("teamBoard").innerHTML = "";
  $r("spotlight").hidden = true;
}

function startReveal() {
  if (revealState.status === "running") return; // 중복 클릭 방지
  const check = validateAssignments(revealEvent);
  if (!check.valid) { showToast("편성이 완료되지 않아 시작할 수 없습니다.", "error"); return; }
  clearTimeout(revealTimer);
  revealState.runId += 1;
  applyEvent(randomizeTeams(revealEvent)); // 추첨을 시작할 때마다 학년별 균형을 맞춰 진짜 무작위로 팀을 정한다
  Object.assign(revealState, { status: "running", stepIndex: 0, isPaused: false, busy: false, revealedParticipantIds: [] });
  revealSteps = buildSteps(revealEvent, revealTeams); // 시작할 때마다 공개 순서를 새로 섞는다
  resetStage();
  setControls();
  updateProgress();
  revealNext();
}

function pauseReveal() {
  revealState.isPaused = true;
  clearTimeout(revealTimer);
  setControls();
}

function resumeReveal() {
  revealState.isPaused = false;
  setControls();
  if (!revealState.busy) revealNext();
}

function completeReveal() {
  clearTimeout(revealTimer);
  revealState.runId += 1;
  revealState.status = "completed";
  revealState.busy = false;
  revealState.stepIndex = revealSteps.length;
  getFinalResults(revealEvent, true);
  renderResults($r("finaleResults"), revealEvent);
  showPanel("finalePanel");
  sound.finale();
  updateProgress();
  setControls();
  launchConfetti();
}

function restartReveal() {
  clearTimeout(revealTimer);
  if (pendingUpdate) applyPendingUpdate();
  revealState.runId += 1;
  Object.assign(revealState, { status: "idle", stepIndex: 0, isPaused: false, busy: false, revealedParticipantIds: [] });
  resetStage();
  showPanel("introPanel");
  updateProgress();
  setControls();
}

function launchConfetti() {
  const layer = $r("confetti");
  if (!layer || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  layer.innerHTML = "";
  const colors = ["#4C9AFF", "#1F5FD1", "#FFFFFF", "#9CC4FF", "#FFD166"];
  for (let i = 0; i < 70; i += 1) {
    const bit = document.createElement("i");
    bit.style.left = Math.random() * 100 + "%";
    bit.style.background = colors[i % colors.length];
    bit.style.animationDelay = Math.random() * 0.8 + "s";
    bit.style.animationDuration = 2.2 + Math.random() * 1.8 + "s";
    layer.appendChild(bit);
  }
  setTimeout(() => { layer.innerHTML = ""; }, 5500);
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => showToast("전체 화면을 사용할 수 없습니다.", "error"));
}

// 추첨 링크(#d=...)가 있으면 그 데이터를, 없으면 이 브라우저에 저장된 행사를 사용한다.
function loadRevealEvent() {
  const m = location.search.match(/[?&]d=([^&#]+)/) || location.hash.match(/^#d=(.+)$/);
  if (m) return { event: decodeSharedEvent(m[1]), error: "" };
  try {
    const stored = getActiveEvent();
    if (stored) return { event: stored, error: "" };
  } catch (e) { /* 아래 안내로 처리 */ }
  return { event: null, error: "링크 뒤쪽(d=…) 부분이 빠진 것 같습니다. 아래 칸에 관리자가 보낸 링크 전체를 붙여넣어 주세요." };
}

// 학년별로 섞어서 팀에 돌아가며 배치한다. 학년별·팀별 인원이 최대한 균등하다.
function randomizeTeams(event) {
  const copy = deepClone(event);
  const teams = [...copy.teams].sort((a, b) => a.order - b.order);
  let ptr = Math.floor(Math.random() * teams.length);
  GRADES.forEach((g) => {
    shuffleArray(copy.participants.filter((p) => p.grade === g)).forEach((p) => {
      p.teamId = teams[ptr % teams.length].id;
      ptr += 1;
    });
  });
  return copy;
}

function applyEvent(event) {
  revealEvent = deepFreeze(event);
  revealLabels = getParticipantLabels(revealEvent);
  revealTeams = [...revealEvent.teams].sort((a, b) => a.order - b.order);
  revealSteps = buildSteps(revealEvent, revealTeams);
}

let currentVersion = null;
let pendingUpdate = null;

function initReveal() {
  const q = location.search.match(/[?&]c=(\d+)/);
  const hasData = /[?&#]d=/.test(location.search + location.hash);
  const code = q ? q[1] : (!hasData ? localStorage.getItem(KEY_LAST_CODE) || "" : "");
  if (code && isValidCode(code)) {
    showPanel("introPanel");
    $r("introTitle").textContent = "불러오는 중…";
    $r("introSub").textContent = "";
    fetchPublished(code).then((res) => {
      localStorage.setItem(KEY_LAST_CODE, code);
      currentVersion = res.version;
      initRevealWith(res.event, "", code);
    }).catch((e) => initRevealWith(null, e.message, ""));
    return;
  }
  let event = null;
  let loadError = "";
  try {
    const loaded = loadRevealEvent();
    event = loaded.event;
    loadError = loaded.error;
  } catch (e) {
    loadError = e.message;
  }
  initRevealWith(event, loadError, "");
}

function renderIntro(event) {
  const check = validateAssignments(event);
  document.title = event.title + " · 팀 추첨";
  $r("eventTitle").textContent = event.title;
  $r("introTitle").textContent = event.title;
  $r("introSub").textContent = "우리의 팀을 확인해 볼까요?";
  $r("introDesc").textContent = event.description || "";
  $r("introCount").textContent = "참가자 " + event.participants.length + "명 · " + event.teams.length + "팀";
  $r("introErrors").innerHTML = "";
  $r("btnStart").disabled = !check.valid;
  if (!check.valid) {
    $r("introSub").textContent = "편성이 완료되지 않아 추첨을 시작할 수 없습니다.";
    $r("introErrors").innerHTML = check.errors.slice(0, 6).map((msg) => "<li>" + escapeHtml(msg) + "</li>").join("");
  }
}

function applyPendingUpdate() {
  if (!pendingUpdate) return;
  applyEvent(pendingUpdate);
  pendingUpdate = null;
  renderIntro(revealEvent);
  showToast("관리자가 수정한 최신 편성을 불러왔습니다.", "success");
}

function startPolling(code) {
  setInterval(async () => {
    try {
      const res = await fetchPublished(code);
      if (res.version === currentVersion) return;
      currentVersion = res.version;
      pendingUpdate = res.event;
      if (revealState.status === "idle") applyPendingUpdate();
      else showToast("새 편성이 게시되었습니다. 이번 추첨이 끝나면 반영됩니다.");
    } catch (e) { /* 일시적 네트워크 오류는 다음 주기에 재시도 */ }
  }, 20000);
}

function initRevealWith(event, loadError, code) {
  if (!event) {
    showPanel("introPanel");
    $r("introTitle").textContent = "행사 코드를 입력하세요";
    $r("introSub").textContent = loadError || "관리자에게 받은 행사 코드(숫자)를 입력하면 추첨을 시작할 수 있어요.";
    $r("introDesc").textContent = "";
    $r("introCount").textContent = "";
    $r("btnStart").hidden = true;
    $r("controlBar").hidden = true;
    $r("linkPaste").hidden = false;
    const open = () => {
      const v = $r("inpLink").value.trim();
      if (/^\d+$/.test(v)) {
        if (!isValidCode(v)) { showToast("행사 코드는 6~10자리 숫자입니다.", "error"); return; }
        localStorage.setItem(KEY_LAST_CODE, v);
        location.href = location.pathname + "?c=" + v;
        return;
      }
      const m = v.match(/[?&#]d=([^&#\s]+)/);
      if (!m) { showToast("행사 코드(숫자)를 입력해 주세요.", "error"); return; }
      location.href = location.pathname + "?d=" + m[1];
    };
    $r("inpLink").addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
    $r("btnOpenLink").addEventListener("click", open);
    return;
  }
  if (code) startPolling(code);

  revealEvent = deepFreeze(event);
  revealLabels = getParticipantLabels(revealEvent);
  revealTeams = [...revealEvent.teams].sort((a, b) => a.order - b.order);
  revealPrefs = loadRevealPrefs(event);
  revealSteps = buildSteps(revealEvent, revealTeams);

  renderIntro(event);

  $r("selSpeed").value = revealPrefs.revealSpeed;
  $r("chkSound").checked = !!revealPrefs.soundEnabled;
  const onSetting = (key, value) => { revealPrefs[key] = value; saveRevealPrefs(); };
  $r("selSpeed").addEventListener("change", (e) => onSetting("revealSpeed", e.target.value));
  $r("chkSound").addEventListener("change", (e) => onSetting("soundEnabled", e.target.checked));

  $r("btnStart").addEventListener("click", startReveal);
  $r("btnPause").addEventListener("click", () => (revealState.isPaused ? resumeReveal() : pauseReveal()));
  $r("btnNext").addEventListener("click", () => { revealState.isPaused = true; setControls(); revealNext(); });
  $r("btnSkip").addEventListener("click", () => {
    if (confirm("남은 연출을 건너뛰고 최종 결과를 바로 볼까요?")) completeReveal();
  });
  $r("btnResults").addEventListener("click", () => {
    if (revealState.status === "running" && confirm("최종 결과를 바로 볼까요?")) completeReveal();
  });
  $r("btnFullscreen").addEventListener("click", toggleFullscreen);
  $r("btnToggleControls").addEventListener("click", () => {
    const hidden = $r("controlBar").classList.toggle("collapsed");
    $r("btnToggleControls").setAttribute("aria-expanded", String(!hidden));
  });
  $r("btnCopy").addEventListener("click", () => copyResults(revealEvent));
  $r("btnPrint").addEventListener("click", printResults);
  // 버튼 왼쪽 절반은 같은 편성으로, 오른쪽 절반은 학년별 균형을 유지한 새 무작위 편성으로 다시 뽑는다.
  $r("btnReplay").addEventListener("click", (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    restartReveal();
  });

  document.addEventListener("keydown", (e) => {
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === "ArrowRight") revealNext();
    else if (e.key === " " && revealState.status === "running") {
      e.preventDefault();
      revealState.isPaused ? resumeReveal() : pauseReveal();
    } else if (e.key.toLowerCase() === "f") toggleFullscreen();
  });

  showPanel("introPanel");
  updateProgress();
  setControls();
}
