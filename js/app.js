"use strict";

/* ================= 관리자 화면 ================= */
const admin = {
  ev: null,       // 편집 중인 행사(작업 사본)
  dirty: false,
  saved: false    // 한 번이라도 저장되었는지
};

const $a = (id) => document.getElementById(id);

function markDirty() {
  admin.dirty = true;
  updateSaveState();
}

function updateSaveState() {
  const el = $a("saveState");
  if (!el) return;
  el.textContent = admin.dirty ? "저장되지 않은 변경사항" : admin.saved ? "저장됨" : "새 행사";
  el.className = "save-state " + (admin.dirty ? "dirty" : "ok");
}

function newBlankEvent() {
  admin.ev = createEventObject("", "", 4);
  admin.dirty = false;
  admin.saved = false;
  syncCodeInput();
}

function syncCodeInput() {
  const el = document.getElementById("inpCode");
  if (el) el.value = localStorage.getItem(KEY_EVENT_CODE_PREFIX + admin.ev.id) || "";
}

function loadAdminEvent(event) {
  admin.ev = event;
  admin.dirty = false;
  admin.saved = true;
  syncCodeInput();
}

function confirmDiscard() {
  return !admin.dirty || confirm("저장하지 않은 변경사항이 있습니다. 저장하지 않고 이동할까요?");
}

function renderEventSelect() {
  const sel = $a("selEvent");
  let events = [];
  try { events = getAllEvents(); } catch (e) { showToast(e.message, "error"); }
  const opts = events.map((e) =>
    '<option value="' + escapeHtml(e.id) + '">' + escapeHtml(e.title) + "</option>").join("");
  sel.innerHTML = '<option value="">— 저장된 행사 불러오기 —</option>' + opts;
  sel.value = admin.saved && events.some((e) => e.id === admin.ev.id) ? admin.ev.id : "";
  $a("btnDeleteEvent").disabled = !sel.value;
}

function syncInfoInputs() {
  const ev = admin.ev;
  $a("inpTitle").value = ev.title;
  $a("inpDesc").value = ev.description;
  $a("inpTeamCount").value = ev.teams.length;
  $a("selAnimation").value = ev.drawSettings.animation;
  $a("selSpeed").value = ev.drawSettings.revealSpeed;
  $a("chkSound").checked = !!ev.drawSettings.soundEnabled;
}

function chipHtml(p, labels) {
  const ev = admin.ev;
  const options = '<option value="">미배정</option>' + ev.teams.map((t) =>
    '<option value="' + t.id + '"' + (p.teamId === t.id ? " selected" : "") + ">" + escapeHtml(t.name) + "</option>").join("");
  return '<div class="chip" draggable="true" data-id="' + p.id + '">' +
    '<select class="chip-grade g' + p.grade + '" aria-label="학년">' +
    '<option value="">?</option>' + GRADES.map((g) => '<option value="' + g + '"' + (p.grade === g ? " selected" : "") + ">" + g + "학년</option>").join("") + "</select>" +
    '<span class="chip-name" title="' + escapeHtml(labels[p.id]) + '">' + escapeHtml(labels[p.id]) + "</span>" +
    '<select class="chip-move" aria-label="' + escapeHtml(labels[p.id]) + ' 팀 이동">' + options + "</select>" +
    '<button type="button" class="icon-btn" data-act="edit" aria-label="' + escapeHtml(labels[p.id]) + ' 이름 수정">✎</button>' +
    '<button type="button" class="icon-btn danger" data-act="del" aria-label="' + escapeHtml(labels[p.id]) + ' 삭제">✕</button>' +
    "</div>";
}

function renderBoard() {
  const ev = admin.ev;
  const labels = getParticipantLabels(ev);
  const counts = countByTeam(ev);
  const gcounts = countByTeamGrade(ev);
  const unassigned = getUnassigned(ev).sort((a, b) => a.revealOrder - b.revealOrder);

  $a("totalCount").textContent = ev.participants.length;
  $a("unassignedCount").textContent = unassigned.length;
  $a("unassignedList").innerHTML = unassigned.length
    ? unassigned.map((p) => chipHtml(p, labels)).join("")
    : '<p class="empty-hint">' + (ev.participants.length ? "모든 참가자가 배정되었습니다 🎉" : "참가자를 먼저 등록해 주세요.") + "</p>";

  $a("teamGrid").innerHTML = [...ev.teams].sort((a, b) => a.order - b.order).map((t) => {
    const members = ev.participants.filter((p) => p.teamId === t.id).sort((a, b) => a.revealOrder - b.revealOrder);
    const target = t.targetSize;
    const over = target !== null && counts[t.id] > target;
    const under = target !== null && counts[t.id] < target;
    const badge = target === null ? counts[t.id] + "명"
      : counts[t.id] + " / " + target + "명" + (over ? " ▲초과" : under ? " ▼미달" : " ✓");
    return '<section class="team-card ' + (over ? "over" : under ? "under" : "") + '" data-team-id="' + t.id +
      '" style="--team:' + escapeHtml(t.color) + '">' +
      '<header class="team-head">' +
      '<input class="team-name" data-field="name" value="' + escapeHtml(t.name) + '" maxlength="20" aria-label="팀 이름">' +
      '<span class="team-badge">' + badge + "</span></header>" +
      '<div class="grade-line">' + GRADES.map((g) => '<span class="gbadge g' + g + '">' + g + "학년 " + gcounts[t.id][g] + "</span>").join("") + "</div>" +
      '<label class="target-row">목표 인원 <input type="number" min="0" max="999" class="team-target" data-field="target" ' +
      'value="' + (target === null ? "" : target) + '" placeholder="없음" aria-label="' + escapeHtml(t.name) + ' 목표 인원"></label>' +
      '<div class="drop-zone" data-team-id="' + t.id + '">' +
      (members.length ? members.map((p) => chipHtml(p, labels)).join("") : '<p class="empty-hint">여기로 끌어다 놓거나 이동 메뉴를 사용하세요</p>') +
      "</div></section>";
  }).join("");

  renderValidation();
}

function renderValidation() {
  const result = validateAssignments(admin.ev);
  const box = $a("validation");
  const items = [];
  result.errors.slice(0, 8).forEach((m) => items.push('<li class="err">' + escapeHtml(m) + "</li>"));
  if (result.errors.length > 8) items.push('<li class="err">…외 ' + (result.errors.length - 8) + "건</li>");
  result.warnings.forEach((m) => items.push('<li class="warn">' + escapeHtml(m) + "</li>"));
  box.className = "validation " + (result.valid ? (result.warnings.length ? "warn" : "ok") : "err");
  box.innerHTML = "<strong>" + (result.valid ? "✔ 편성 검증 통과" + (result.warnings.length ? " (경고 있음)" : "") : "✖ 추첨 시작 전에 해결이 필요합니다") + "</strong>" +
    (items.length ? "<ul>" + items.join("") + "</ul>" : "");
  $a("btnGoReveal").disabled = !result.valid;
  $a("btnCopyLink").disabled = !result.valid;
  return result;
}

function renderAll() {
  renderEventSelect();
  syncInfoInputs();
  renderBoard();
  updateSaveState();
}

function saveCurrent(silent) {
  const ev = admin.ev;
  ev.title = $a("inpTitle").value.trim();
  ev.description = $a("inpDesc").value.trim();
  if (!ev.title) {
    showToast("행사 제목은 필수 입력입니다.", "error");
    $a("inpTitle").focus();
    return false;
  }
  ev.status = validateAssignments(ev).valid ? "ready" : "draft";
  try {
    saveEvent(ev);
    setActiveEvent(ev.id);
  } catch (e) {
    showToast(e.message, "error");
    return false;
  }
  admin.dirty = false;
  admin.saved = true;
  renderEventSelect();
  updateSaveState();
  if (!silent) showToast("편성 결과를 저장했습니다.", "success");
  return true;
}

function handleChipAction(chip, act) {
  const ev = admin.ev;
  const p = ev.participants.find((x) => x.id === chip.dataset.id);
  if (!p) return;
  if (act === "edit") {
    const name = prompt("참가자 이름 수정", p.name);
    if (name !== null) {
      if (updateParticipantName(ev, p.id, name)) { markDirty(); renderBoard(); }
      else showToast("이름을 입력해 주세요.", "error");
    }
  } else if (act === "del") {
    if (confirm("'" + p.name + "' 참가자를 삭제할까요?")) {
      removeParticipant(ev, p.id);
      markDirty();
      renderBoard();
    }
  }
}

function setupDragAndDrop() {
  let draggingId = null;
  const board = $a("board");
  board.addEventListener("dragstart", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    draggingId = chip.dataset.id;
    chip.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", draggingId);
  });
  board.addEventListener("dragend", () => {
    draggingId = null;
    board.querySelectorAll(".dragging, .drag-over").forEach((el) => el.classList.remove("dragging", "drag-over"));
  });
  board.addEventListener("dragover", (e) => {
    const zone = e.target.closest(".drop-zone");
    if (!zone || !draggingId) return;
    e.preventDefault();
    zone.classList.add("drag-over");
  });
  board.addEventListener("dragleave", (e) => {
    const zone = e.target.closest(".drop-zone");
    if (zone && !zone.contains(e.relatedTarget)) zone.classList.remove("drag-over");
  });
  board.addEventListener("drop", (e) => {
    const zone = e.target.closest(".drop-zone");
    if (!zone || !draggingId) return;
    e.preventDefault();
    if (assignParticipant(admin.ev, draggingId, zone.dataset.teamId || null)) {
      markDirty();
      renderBoard();
    }
    draggingId = null;
  });
}

function prepareRevealUrl() {
  if (!saveCurrent(true)) return null;
  const result = validateAssignments(admin.ev);
  if (!result.valid) { renderValidation(); showToast("편성 오류를 먼저 해결해 주세요.", "error"); return null; }
  return buildRevealUrl(admin.ev);
}

function goReveal() {
  const url = prepareRevealUrl();
  if (url) window.open(url, "_blank");
}

async function copyRevealLink() {
  const url = prepareRevealUrl();
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    showToast("추첨 링크를 복사했습니다. 참가자 화면에 공유하세요.", "success");
  } catch (e) {
    prompt("아래 추첨 링크를 복사하세요", url);
  }
}

async function publishCurrent() {
  if (!prepareRevealUrl()) return;
  const code = $a("inpCode").value.trim();
  if (!isValidCode(code)) { showToast("행사 코드는 6~10자리 숫자로 입력해 주세요.", "error"); return; }
  let token = localStorage.getItem(KEY_GH_TOKEN);
  if (!token) {
    token = (prompt("GitHub 토큰을 입력하세요. (이 저장소 한정, Contents 쓰기 권한. 이 PC 브라우저에만 저장됩니다.)") || "").trim();
    if (!token) return;
  }
  const btn = $a("btnPublish");
  btn.disabled = true;
  try {
    await publishEvent(code, admin.ev, token);
    localStorage.setItem(KEY_GH_TOKEN, token);
    localStorage.setItem(KEY_EVENT_CODE_PREFIX + admin.ev.id, code);
    showToast("코드 " + code + " 로 게시했습니다. 다른 PC는 약 1분 안에 자동 반영됩니다.", "success");
  } catch (e) {
    if (/토큰/.test(e.message)) localStorage.removeItem(KEY_GH_TOKEN);
    showToast(e.message, "error");
  } finally { btn.disabled = false; }
}

function initAdmin() {
  let existing = null;
  try { existing = getActiveEvent(); } catch (e) { showToast(e.message, "error"); }
  if (existing) loadAdminEvent(existing); else newBlankEvent();
  renderAll();
  setupDragAndDrop();

  $a("inpTitle").addEventListener("input", () => { admin.ev.title = $a("inpTitle").value; markDirty(); renderValidation(); });
  $a("inpDesc").addEventListener("input", () => { admin.ev.description = $a("inpDesc").value; markDirty(); });

  $a("inpTeamCount").addEventListener("change", (e) => {
    const n = Number(e.target.value);
    if (!Number.isFinite(n) || n < 2) {
      showToast("팀 개수는 2개 이상이어야 합니다.", "error");
      e.target.value = admin.ev.teams.length;
      return;
    }
    const removing = admin.ev.teams.slice(Math.min(n, 20)).some((t) => admin.ev.participants.some((p) => p.teamId === t.id));
    if (removing && !confirm("줄어드는 팀의 참가자는 미배정으로 돌아갑니다. 계속할까요?")) {
      e.target.value = admin.ev.teams.length;
      return;
    }
    resizeTeams(admin.ev, n);
    markDirty();
    renderAll();
  });

  $a("btnAddNames").addEventListener("click", () => {
    const names = parseParticipantLines($a("inpNames").value, Number($a("selBatchGrade").value));
    if (!names.length) { showToast("등록할 이름을 한 줄에 한 명씩 입력해 주세요.", "error"); return; }
    addParticipants(admin.ev, names);
    $a("inpNames").value = "";
    markDirty();
    renderBoard();
    showToast(names.length + "명을 등록했습니다.", "success");
  });

  $a("btnSample").addEventListener("click", () => {
    const fam = ["김", "이", "박", "최", "정", "강"];
    const sample = [];
    GRADES.forEach((g) => { for (let i = 1; i <= 6; i += 1) sample.push({ name: fam[i - 1] + g + "학년" + i, grade: g }); });
    addParticipants(admin.ev, sample);
    markDirty();
    renderBoard();
    showToast("샘플 18명을 추가했습니다.", "success");
  });
  $a("btnAutoBalance").addEventListener("click", () => {
    const n = autoBalanceUnassigned(admin.ev);
    if (!n) { showToast("배분할 미배정 참가자(학년 지정됨)가 없습니다.", "error"); return; }
    markDirty();
    renderBoard();
    showToast(n + "명을 학년별로 균등 배분했습니다.", "success");
  });
  $a("btnClearAssign").addEventListener("click", () => {
    if (!confirm("모든 참가자를 미배정 상태로 되돌릴까요?")) return;
    admin.ev.participants.forEach((p) => { p.teamId = null; });
    markDirty();
    renderBoard();
  });
  $a("btnClearParticipants").addEventListener("click", () => {
    if (!admin.ev.participants.length || !confirm("참가자 전체를 삭제할까요?")) return;
    admin.ev.participants = [];
    markDirty();
    renderBoard();
  });

  const board = $a("board");
  board.addEventListener("change", (e) => {
    const t = e.target;
    if (t.classList.contains("chip-grade")) {
      updateParticipantGrade(admin.ev, t.closest(".chip").dataset.id, Number(t.value) || null);
      markDirty();
      renderBoard();
    } else if (t.classList.contains("chip-move")) {
      assignParticipant(admin.ev, t.closest(".chip").dataset.id, t.value || null);
      markDirty();
      renderBoard();
    } else if (t.dataset.field === "name") {
      const team = admin.ev.teams.find((x) => x.id === t.closest(".team-card").dataset.teamId);
      team.name = t.value.trim() || team.name;
      markDirty();
      renderBoard();
    } else if (t.dataset.field === "target") {
      const team = admin.ev.teams.find((x) => x.id === t.closest(".team-card").dataset.teamId);
      const v = t.value.trim();
      team.targetSize = v === "" ? null : Math.max(0, Math.floor(Number(v)) || 0);
      markDirty();
      renderBoard();
    }
  });
  board.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-act]");
    if (btn) handleChipAction(btn.closest(".chip"), btn.dataset.act);
  });

  const setDraw = (key, getter) => (e) => { admin.ev.drawSettings[key] = getter(e.target); markDirty(); };
  $a("selAnimation").addEventListener("change", setDraw("animation", (el) => el.value));
  $a("selSpeed").addEventListener("change", setDraw("revealSpeed", (el) => el.value));
  $a("chkSound").addEventListener("change", setDraw("soundEnabled", (el) => el.checked));

  $a("btnSave").addEventListener("click", () => saveCurrent(false));
  $a("btnGoReveal").addEventListener("click", goReveal);
  $a("btnCopyLink").addEventListener("click", copyRevealLink);
  $a("btnPublish").addEventListener("click", publishCurrent);

  $a("btnNewEvent").addEventListener("click", () => {
    if (!confirmDiscard()) return;
    newBlankEvent();
    renderAll();
  });
  $a("selEvent").addEventListener("change", (e) => {
    const id = e.target.value;
    if (!id) return;
    if (!confirmDiscard()) { renderEventSelect(); return; }
    const loaded = getEvent(id);
    if (loaded) { loadAdminEvent(loaded); setActiveEvent(id); renderAll(); }
  });
  $a("btnDeleteEvent").addEventListener("click", () => {
    if (!admin.saved || !confirm("'" + admin.ev.title + "' 행사를 삭제할까요? 되돌릴 수 없습니다.")) return;
    deleteEvent(admin.ev.id);
    newBlankEvent();
    renderAll();
    showToast("행사를 삭제했습니다.", "success");
  });

  $a("btnExport").addEventListener("click", () => {
    if (!saveCurrent(true)) return;
    exportEvent(admin.ev.id);
    showToast("JSON 백업 파일을 내려받았습니다. 파일에는 참가자 이름이 포함됩니다.", "info");
  });
  $a("fileImport").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file || !confirmDiscard()) return;
    try {
      const imported = await importEvent(file);
      loadAdminEvent(imported);
      renderAll();
      showToast("백업을 복원했습니다.", "success");
    } catch (err) {
      showToast(err.message, "error");
    }
  });
  $a("btnClearAll").addEventListener("click", () => {
    if (!confirm("저장된 모든 행사 데이터를 삭제합니다. 행사 종료 후 정리용입니다. 계속할까요?")) return;
    clearAllData();
    newBlankEvent();
    renderAll();
    showToast("모든 데이터를 삭제했습니다.", "success");
  });

  window.addEventListener("beforeunload", (e) => {
    if (admin.dirty) { e.preventDefault(); e.returnValue = ""; }
  });
}

/* ================= 시작 화면 ================= */
function initHome() {
  let event = null;
  try { event = getActiveEvent(); } catch (e) { /* 손상된 데이터는 관리자 화면에서 안내 */ }
  const box = document.getElementById("homeActive");
  if (!event) return;
  const check = validateAssignments(event);
  box.hidden = false;
  box.querySelector("[data-title]").textContent = event.title;
  box.querySelector("[data-meta]").textContent =
    event.participants.length + "명 · " + event.teams.length + "팀 · " + (check.valid ? "추첨 준비 완료" : "편성 진행 중");
  const go = document.getElementById("homeReveal");
  go.classList.toggle("disabled", !check.valid);
  go.setAttribute("aria-disabled", String(!check.valid));
  if (!check.valid) go.addEventListener("click", (e) => { e.preventDefault(); showToast("편성을 완료해야 추첨을 시작할 수 있습니다.", "error"); });
}

document.addEventListener("DOMContentLoaded", () => {
  const page = document.body.dataset.page;
  if (page === "admin") initAdmin();
  else if (page === "reveal") initReveal();
  else if (page === "home") initHome();
});
