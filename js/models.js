"use strict";

const SCHEMA_VERSION = 1;
const GRADES = [1, 2, 3];

function gradeLabel(grade) {
  return grade ? grade + "학년" : "학년 미지정";
}

const TEAM_COLORS = [
  "#1F5FD1", "#0E9AA7", "#5B4FD6", "#E0792B",
  "#2E9D5B", "#C2416C", "#3B82C4", "#B58900",
  "#7C4DBB", "#0F766E"
];

function createTeamObject(index, name) {
  return {
    id: generateId("team"),
    name: name || (index + 1) + "팀",
    targetSize: null,
    color: TEAM_COLORS[index % TEAM_COLORS.length],
    order: index + 1
  };
}

function createDefaultDrawSettings() {
  return {
    animation: "card-flip",
    revealSpeed: "normal",
    soundEnabled: true,
    revealMode: "participant-by-participant",
    teamOrder: "created",
    participantOrder: "revealOrder"
  };
}

function createEventObject(title, description, teamCount) {
  const now = new Date().toISOString();
  const count = Math.max(2, Number(teamCount) || 4);
  return {
    schemaVersion: SCHEMA_VERSION,
    id: generateId("event"),
    title: title || "",
    description: description || "",
    createdAt: now,
    updatedAt: now,
    status: "draft",
    teams: Array.from({ length: count }, (_, i) => createTeamObject(i)),
    participants: [],
    drawSettings: createDefaultDrawSettings()
  };
}
