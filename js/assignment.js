"use strict";

function assignParticipant(event, participantId, teamId) {
  const p = event.participants.find((x) => x.id === participantId);
  if (!p) return false;
  if (teamId && !event.teams.some((t) => t.id === teamId)) return false;
  p.teamId = teamId || null;
  return true;
}

// 미배정 참가자를 학년별로 팀에 고르게 나눈다. (이미 배정된 사람은 건드리지 않음)
function autoBalanceUnassigned(event) {
  const counts = countByTeamGrade(event);
  const teams = [...event.teams].sort((a, b) => a.order - b.order);
  let assigned = 0;
  getUnassigned(event)
    .filter((p) => GRADES.includes(p.grade))
    .sort((a, b) => a.revealOrder - b.revealOrder)
    .forEach((p) => {
      const total = (t) => GRADES.reduce((s, g) => s + counts[t.id][g], 0);
      const target = teams.reduce((best, t) => {
        const diff = counts[t.id][p.grade] - counts[best.id][p.grade];
        return diff < 0 || (diff === 0 && total(t) < total(best)) ? t : best;
      }, teams[0]);
      p.teamId = target.id;
      counts[target.id][p.grade] += 1;
      assigned += 1;
    });
  return assigned;
}

function validateAssignments(event) {
  const errors = [];
  const warnings = [];

  if (!event.title || !event.title.trim()) errors.push("행사 제목을 입력해 주세요.");
  if (!event.participants.length) errors.push("참가자를 한 명 이상 등록해 주세요.");
  if (event.teams.length < 2) errors.push("팀은 최소 2개 이상이어야 합니다.");

  const teamIds = new Set(event.teams.map((t) => t.id));
  const participantIds = new Set();
  const labels = getParticipantLabels(event);

  for (const p of event.participants) {
    if (participantIds.has(p.id)) errors.push("중복된 참가자 ID가 있습니다.");
    participantIds.add(p.id);
    if (!GRADES.includes(p.grade)) errors.push(labels[p.id] + ": 학년이 지정되지 않았습니다.");
    if (!p.teamId) {
      errors.push(labels[p.id] + ": 미배정 상태입니다.");
    } else if (!teamIds.has(p.teamId)) {
      errors.push(labels[p.id] + ": 존재하지 않는 팀에 배정되어 있습니다.");
    }
  }

  const counts = countByTeam(event);
  for (const team of event.teams) {
    if (!team.name || !team.name.trim()) errors.push("이름이 비어 있는 팀이 있습니다.");
    if (team.targetSize !== null && team.targetSize !== undefined && counts[team.id] !== team.targetSize) {
      warnings.push(team.name + ": 목표 " + team.targetSize + "명 / 현재 " + counts[team.id] + "명");
    }
  }

  const targets = event.teams.filter((t) => t.targetSize !== null && t.targetSize !== undefined);
  if (targets.length === event.teams.length && targets.length > 0) {
    const sum = targets.reduce((s, t) => s + t.targetSize, 0);
    if (sum !== event.participants.length) {
      warnings.push("목표 인원 합계(" + sum + "명)와 참가자 수(" + event.participants.length + "명)가 다릅니다.");
    }
  }

  // 학년별 팀 인원이 고른지 확인 (경고)
  const byGrade = countByTeamGrade(event);
  GRADES.forEach((g) => {
    if (!event.participants.some((p) => p.grade === g)) return;
    const per = event.teams.map((t) => byGrade[t.id][g]);
    if (new Set(per).size > 1) {
      warnings.push(gradeLabel(g) + " 인원이 팀마다 다릅니다 (" +
        event.teams.map((t, i) => t.name + " " + per[i]).join(" · ") + ")");
    }
  });

  return { valid: errors.length === 0, errors, warnings };
}
