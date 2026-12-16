"use strict";

function countByTeam(event) {
  const counts = {};
  event.teams.forEach((t) => { counts[t.id] = 0; });
  event.participants.forEach((p) => {
    if (p.teamId && counts[p.teamId] !== undefined) counts[p.teamId] += 1;
  });
  return counts;
}

function countByTeamGrade(event) {
  const counts = {};
  event.teams.forEach((t) => {
    counts[t.id] = {};
    GRADES.forEach((g) => { counts[t.id][g] = 0; });
  });
  event.participants.forEach((p) => {
    if (counts[p.teamId] && counts[p.teamId][p.grade] !== undefined) counts[p.teamId][p.grade] += 1;
  });
  return counts;
}

function getUnassigned(event) {
  const ids = new Set(event.teams.map((t) => t.id));
  return event.participants.filter((p) => !p.teamId || !ids.has(p.teamId));
}

// 팀 수를 늘리거나 줄인다. 줄어드는 팀의 참가자는 미배정이 된다.
function resizeTeams(event, count) {
  const next = Math.max(2, Math.min(20, Math.floor(Number(count)) || 2));
  while (event.teams.length < next) {
    event.teams.push(createTeamObject(event.teams.length));
  }
  if (event.teams.length > next) {
    const removed = new Set(event.teams.slice(next).map((t) => t.id));
    event.participants.forEach((p) => { if (removed.has(p.teamId)) p.teamId = null; });
    event.teams = event.teams.slice(0, next);
  }
  event.teams.forEach((t, i) => { t.order = i + 1; });
  return next;
}
