"use strict";

function parseParticipantNames(text) {
  return text
    .split(/\r?\n/)
    .map((name) => name.trim())
    .filter((name) => name.length > 0);
}

// "이름" 또는 "이름,학년" / "이름<TAB>학년" 형식을 지원한다. 학년이 없으면 기본 학년을 사용한다.
function parseParticipantLines(text, defaultGrade) {
  return parseParticipantNames(text).map((line) => {
    const m = line.match(/^(.+?)\s*[,\t]\s*([1-3])\s*(?:학년)?$/);
    return m
      ? { name: m[1].trim(), grade: Number(m[2]) }
      : { name: line, grade: defaultGrade || null };
  });
}

function addParticipants(event, entries) {
  let order = event.participants.reduce((max, p) => Math.max(max, p.revealOrder || 0), 0);
  entries.forEach((entry) => {
    const item = typeof entry === "string" ? { name: entry, grade: null } : entry;
    order += 1;
    event.participants.push({
      id: generateId("participant"),
      name: item.name,
      grade: item.grade || null,
      teamId: null,
      revealOrder: order
    });
  });
  return entries.length;
}

function updateParticipantName(event, participantId, name) {
  const p = event.participants.find((x) => x.id === participantId);
  const clean = (name || "").trim();
  if (!p || !clean) return false;
  p.name = clean;
  return true;
}

function updateParticipantGrade(event, participantId, grade) {
  const p = event.participants.find((x) => x.id === participantId);
  if (!p) return false;
  p.grade = GRADES.includes(Number(grade)) ? Number(grade) : null;
  return true;
}

function removeParticipant(event, participantId) {
  const before = event.participants.length;
  event.participants = event.participants.filter((p) => p.id !== participantId);
  return event.participants.length < before;
}

// 동일한 이름은 "이름 (2)"처럼 구분 번호를 붙여 표시한다.
function getParticipantLabels(event) {
  const total = {};
  event.participants.forEach((p) => { total[p.name] = (total[p.name] || 0) + 1; });
  const seen = {};
  const labels = {};
  [...event.participants]
    .sort((a, b) => a.revealOrder - b.revealOrder)
    .forEach((p) => {
      if (total[p.name] > 1) {
        seen[p.name] = (seen[p.name] || 0) + 1;
        labels[p.id] = p.name + " (" + seen[p.name] + ")";
      } else {
        labels[p.id] = p.name;
      }
    });
  return labels;
}
