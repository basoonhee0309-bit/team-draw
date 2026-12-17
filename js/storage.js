"use strict";

const KEY_EVENTS = "teamDraw.events";
const KEY_ACTIVE = "teamDraw.activeEventId";
const KEY_VERSION = "teamDraw.storageVersion";

function readEventMap() {
  const raw = localStorage.getItem(KEY_EVENTS);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (e) {
    throw new Error("저장된 데이터가 손상되었습니다. JSON 백업 파일로 복원해 주세요.");
  }
}

function writeEventMap(map) {
  try {
    localStorage.setItem(KEY_EVENTS, JSON.stringify(map));
    localStorage.setItem(KEY_VERSION, String(SCHEMA_VERSION));
  } catch (e) {
    throw new Error("저장에 실패했습니다. 저장 공간이 부족할 수 있으니 JSON 백업을 권장합니다.");
  }
}

function validateEventShape(event) {
  if (!event || typeof event !== "object") throw new Error("행사 데이터 형식이 올바르지 않습니다.");
  if (event.schemaVersion !== SCHEMA_VERSION) throw new Error("지원하지 않는 데이터 버전입니다.");
  if (typeof event.id !== "string" || !event.id) throw new Error("행사 ID가 없습니다.");
  if (typeof event.title !== "string" || !event.title.trim()) throw new Error("행사 제목이 비어 있습니다.");
  if (!Array.isArray(event.teams) || !Array.isArray(event.participants)) {
    throw new Error("팀 또는 참가자 목록이 올바르지 않습니다.");
  }
  event.teams.forEach((t) => {
    if (!t || typeof t.id !== "string" || typeof t.name !== "string") throw new Error("팀 데이터가 올바르지 않습니다.");
  });
  event.participants.forEach((p) => {
    if (!p || typeof p.id !== "string" || typeof p.name !== "string") throw new Error("참가자 데이터가 올바르지 않습니다.");
  });
  if (!event.drawSettings || typeof event.drawSettings !== "object") {
    event.drawSettings = createDefaultDrawSettings();
  }
}

function saveEvent(event) {
  validateEventShape(event);
  const map = readEventMap();
  event.updatedAt = new Date().toISOString();
  map[event.id] = event;
  writeEventMap(map);
  return event;
}

function getEvent(eventId) {
  const event = readEventMap()[eventId];
  return event ? deepClone(event) : null;
}

function getAllEvents() {
  return Object.values(readEventMap()).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
}

function setActiveEvent(eventId) {
  localStorage.setItem(KEY_ACTIVE, eventId);
}

function getActiveEvent() {
  const id = localStorage.getItem(KEY_ACTIVE);
  return id ? getEvent(id) : null;
}

function deleteEvent(eventId) {
  const map = readEventMap();
  delete map[eventId];
  writeEventMap(map);
  if (localStorage.getItem(KEY_ACTIVE) === eventId) localStorage.removeItem(KEY_ACTIVE);
}

function exportEvent(eventId) {
  const event = getEvent(eventId);
  if (!event) throw new Error("내보낼 행사를 찾을 수 없습니다.");
  downloadFile(safeFileName(event.title) + ".json", JSON.stringify(event, null, 2));
}

function importEvent(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("파일을 읽지 못했습니다."));
    reader.onload = () => {
      try {
        const event = JSON.parse(reader.result);
        validateEventShape(event);
        if (getEvent(event.id)) event.id = generateId("event");
        saveEvent(event);
        setActiveEvent(event.id);
        resolve(event);
      } catch (e) {
        reject(e instanceof SyntaxError ? new Error("JSON 형식이 올바르지 않습니다.") : e);
      }
    };
    reader.readAsText(file);
  });
}

/* ---------- 추첨 화면 공유 링크 (데이터를 URL에 담아 어느 기기에서든 열기) ---------- */
// 링크가 짧아지도록 꼭 필요한 값만 담는다. (메신저에서 긴 링크가 잘리는 문제 방지)
function encodeEventForShare(event) {
  const teams = [...event.teams].sort((a, b) => a.order - b.order);
  const compact = {
    i: event.id,
    t: event.title,
    d: event.description || "",
    s: [event.drawSettings.animation, event.drawSettings.revealSpeed, event.drawSettings.soundEnabled ? 1 : 0],
    T: teams.map((t) => [t.name, t.targetSize]),
    P: event.participants.map((p) => [p.name, p.grade, teams.findIndex((t) => t.id === p.teamId), p.revealOrder, p.group || 0])
  };
  const bytes = new TextEncoder().encode(JSON.stringify(compact));
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return "2." + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function expandCompactEvent(c) {
  const event = createEventObject(c.t, c.d, c.T.length);
  event.id = c.i;
  event.status = "ready";
  event.teams.forEach((t, k) => { t.name = c.T[k][0]; t.targetSize = c.T[k][1]; });
  event.drawSettings.animation = c.s[0];
  event.drawSettings.revealSpeed = c.s[1];
  event.drawSettings.soundEnabled = !!c.s[2];
  event.participants = c.P.map((p, k) => ({
    id: "p" + k, name: p[0], grade: p[1], teamId: p[2] >= 0 ? event.teams[p[2]].id : null, revealOrder: p[3], group: p[4] || null
  }));
  return event;
}

function decodeSharedEvent(text) {
  try {
    const compact = text.startsWith("2.");
    const raw = compact ? text.slice(2) : text;
    const b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const data = JSON.parse(new TextDecoder().decode(bytes));
    const event = compact ? expandCompactEvent(data) : data;
    validateEventShape(event);
    return event;
  } catch (e) {
    throw new Error("추첨 링크가 끝까지 복사되지 않았거나 손상되었습니다. 링크 전체를 다시 복사해 주세요.");
  }
}

function buildRevealUrl(event) {
  const base = new URL("reveal.html", location.href);
  base.hash = "";
  base.search = "";
  // v=는 다른 PC의 오래된 캐시를 피하기 위한 값이다.
  return base.href + "?v=" + Date.now().toString(36) + "&d=" + encodeEventForShare(event);
}

function clearAllData() {
  localStorage.removeItem(KEY_EVENTS);
  localStorage.removeItem(KEY_ACTIVE);
  localStorage.removeItem(KEY_VERSION);
}
