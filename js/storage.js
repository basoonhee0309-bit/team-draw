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
function encodeEventForShare(event) {
  const bytes = new TextEncoder().encode(JSON.stringify(event));
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeSharedEvent(text) {
  try {
    const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const event = JSON.parse(new TextDecoder().decode(bytes));
    validateEventShape(event);
    return event;
  } catch (e) {
    throw new Error("추첨 링크가 올바르지 않거나 손상되었습니다. 관리자에게 링크를 다시 받아 주세요.");
  }
}

function buildRevealUrl(event) {
  const base = new URL("reveal.html", location.href);
  base.hash = "";
  return base.href + "#d=" + encodeEventForShare(event);
}

function clearAllData() {
  localStorage.removeItem(KEY_EVENTS);
  localStorage.removeItem(KEY_ACTIVE);
  localStorage.removeItem(KEY_VERSION);
}
