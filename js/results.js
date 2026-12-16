"use strict";

const resultsCache = new WeakMap();

// 학년별로 묶되, 같은 학년 안의 순서는 무작위. 화면·복사·인쇄가 같은 순서를 쓰도록 캐시한다.
function getFinalResults(event, reshuffle) {
  if (!reshuffle && resultsCache.has(event)) return resultsCache.get(event);
  const results = buildFinalResults(event);
  resultsCache.set(event, results);
  return results;
}

function buildFinalResults(event) {
  const labels = getParticipantLabels(event);
  return [...event.teams]
    .sort((a, b) => a.order - b.order)
    .map((team) => {
      const members = shuffleArray(event.participants.filter((p) => p.teamId === team.id).map((p) => ({ p, k: Math.random() })))
        .sort((a, b) => (a.p.grade || 9) - (b.p.grade || 9) || a.k - b.k)
        .map((x) => x.p)
        .map((p) => ({ id: p.id, name: p.name, grade: p.grade, label: labels[p.id] }));
      return { teamId: team.id, teamName: team.name, color: team.color, count: members.length, members };
    });
}

function renderResults(container, event) {
  const results = getFinalResults(event);
  container.innerHTML =
    '<p class="result-total">전체 <strong>' + event.participants.length + "</strong>명 · " +
    "<strong>" + results.length + "</strong>팀</p>" +
    '<div class="result-grid">' +
    results.map((r) =>
      '<article class="result-card" style="--team:' + escapeHtml(r.color || "#1F5FD1") + '">' +
      '<header><h3>' + escapeHtml(r.teamName) + "</h3><span>" + r.count + "명</span></header>" +
      "<ul>" + (r.members.length
        ? r.members.map((m) =>
          '<li><b class="gbadge g' + m.grade + '">' + escapeHtml(gradeLabel(m.grade)) + "</b>" + escapeHtml(m.label) + "</li>").join("")
        : '<li class="empty">배정된 인원 없음</li>') + "</ul></article>"
    ).join("") + "</div>";
}

function resultsToText(event) {
  const lines = [event.title, ""];
  getFinalResults(event).forEach((r) => {
    lines.push("[" + r.teamName + "] " + r.count + "명");
    GRADES.forEach((g) => {
      const names = r.members.filter((m) => m.grade === g).map((m) => m.label);
      if (names.length) lines.push(g + "학년: " + names.join(", "));
    });
    if (!r.members.length) lines.push("-");
    lines.push("");
  });
  lines.push("전체 " + event.participants.length + "명");
  return lines.join("\n");
}

async function copyResults(event) {
  const text = resultsToText(event);
  try {
    await navigator.clipboard.writeText(text);
    showToast("결과를 복사했습니다.", "success");
  } catch (e) {
    const area = document.createElement("textarea");
    area.className = "copy-fallback";
    area.value = text;
    area.setAttribute("aria-label", "결과 텍스트(직접 복사)");
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
    if (ok) {
      area.remove();
      showToast("결과를 복사했습니다.", "success");
    } else {
      showToast("자동 복사에 실패했습니다. 표시된 텍스트를 직접 복사해 주세요.", "error");
      area.addEventListener("blur", () => area.remove());
    }
  }
}

function printResults() {
  window.print();
}
