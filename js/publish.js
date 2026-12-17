// 행사 코드(숫자)로 편성을 게시하고 불러온다. 데이터는 저장소의 data/<코드>.json에 저장된다.
const PUBLISH_REPO = "basoonhee0309-bit/team-draw";
const PUBLISH_BRANCH = "main";
const KEY_GH_TOKEN = "teamDraw.ghToken";
const KEY_LAST_CODE = "teamDraw.lastCode";
const KEY_EVENT_CODE_PREFIX = "teamDraw.code.";

function isValidCode(code) { return /^\d{6,10}$/.test(code); }

function utf8ToBase64(str) { return btoa(unescape(encodeURIComponent(str))); }

async function fetchPublished(code) {
  if (!isValidCode(code)) throw new Error("행사 코드는 6~10자리 숫자입니다.");
  const url = "https://raw.githubusercontent.com/" + PUBLISH_REPO + "/" + PUBLISH_BRANCH + "/data/" + code + ".json?t=" + Date.now();
  let res;
  try { res = await fetch(url, { cache: "no-store" }); } catch (e) { throw new Error("네트워크에 연결할 수 없습니다."); }
  if (res.status === 404) throw new Error("이 코드의 행사를 찾을 수 없습니다. 코드를 다시 확인해 주세요.");
  if (!res.ok) throw new Error("행사를 불러오지 못했습니다. (" + res.status + ")");
  const body = await res.json();
  return { version: body.v, event: decodeSharedEvent(body.d) };
}

async function publishEvent(code, event, token) {
  if (!isValidCode(code)) throw new Error("행사 코드는 6~10자리 숫자로 입력해 주세요.");
  const api = "https://api.github.com/repos/" + PUBLISH_REPO + "/contents/data/" + code + ".json";
  const headers = { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" };
  let sha;
  const cur = await fetch(api + "?ref=" + PUBLISH_BRANCH + "&t=" + Date.now(), { headers });
  if (cur.status === 401 || cur.status === 403) throw new Error("토큰이 올바르지 않거나 권한이 없습니다.");
  if (cur.ok) sha = (await cur.json()).sha;
  const content = JSON.stringify({ v: Date.now(), d: encodeEventForShare(event) });
  const res = await fetch(api, {
    method: "PUT",
    headers,
    body: JSON.stringify({ message: "publish " + code, content: utf8ToBase64(content), branch: PUBLISH_BRANCH, sha }),
  });
  if (res.status === 401 || res.status === 403) throw new Error("토큰이 올바르지 않거나 권한이 없습니다.");
  if (!res.ok) throw new Error("게시에 실패했습니다. (" + res.status + ")");
}
