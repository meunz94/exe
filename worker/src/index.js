/**
 * vance.zip API (Cloudflare Worker + D1).
 *
 *   GET  /api/data/<경로>     사이트가 읽던 public/data 와 같은 경로·같은 모양 (site.json, pairs.json, by/logs.json, by/logs/001.md …)
 *   POST /api/login           { password } → 세션 쿠키
 *   POST /api/logout
 *   GET  /api/me              { admin }
 *   POST /api/unlock          { kind, pair, id, password } → { body }   잠금 글
 *   PUT  /api/admin/pairs     [{ id, sort, data }]                       (로그인 필요)
 *   POST /api/admin/pair-delete { id, withItems? }                     페어와 딸린 글 · 그림 파일 지우기 (기본 페어는 불가)
 *   PUT  /api/admin/items     [{ kind, pair, id, sort, status, password, data, body }]
 *   PUT  /api/admin/settings  { key: value }
 *   GET  /api/admin/item?kind=&pair=&id=          글 하나 (본문 포함)
 *   POST /api/admin/post      { kind, pair, id, status, password, data, body } → { id }   글 쓰기·고치기 (번호·미리보기·순서는 여기서 정한다)
 *   POST /api/admin/delete    { kind, pair, id }
 *   GET  /api/admin/revisions?kind=&pair=&id=[&at=]   이전 저장본 목록 / 하나
 *   GET  /api/files/<키>      이미지 (R2). 주소를 아는 사람은 누구나 받는다 — 키는 추측할 수 없게 만든다
 *   PUT  /api/admin/files     이미지 올리기 (본문 = 파일, Content-Type = 종류) → { url }
 *   GET  /api/admin/list?kind=&pair=              글이 아닌 것(인물·타임라인·갤러리·링크·방명록·AU …)의 전체 목록 (숨김 포함)
 *   POST /api/admin/entry     { kind, pair, id, isNew, status, data } → { id }   글이 아닌 것 하나 쓰기·고치기
 *   POST /api/admin/order     { kind, pair, ids }                                목록 순서
 *   POST /api/admin/split     { paragraphs, chars } → 발췌기 서버의 화자 분리로 넘긴다
 *   POST /api/guestbook       { name, text, website }  방명록 쓰기 (누구나, 횟수 제한)
 *
 * 공개 범위: public 은 누구나, locked 는 목록에만 보이고 본문은 비밀번호(또는 로그인), hidden 은 로그인한 경우만.
 * 무료 요금제는 요청당 CPU 가 10ms 라, 목록은 저장해 둔 JSON 문자열을 그대로 이어 붙여 내보낸다(파싱하지 않는다).
 *
 * 환경값: ADMIN_PASSWORD · SESSION_SECRET (비밀), QUOTE_API · QUOTE_PASSWORD (화자 분리를 맡길 발췌기 서버 주소와 그 비밀번호), ALLOW_ORIGIN (쉼표로 구분한 추가 출처, 로컬 개발용), DEV ("1" 이면 쿠키에 Secure 를 붙이지 않는다)
 */

const COOKIE = "vz_s";
const SESSION_DAYS = 365;
const TRY_WINDOW = 600; // 초
const TRY_MAX = 8;

/** <pair>/<파일>.json → kind */
const PAIR_LISTS = { timeline: "chapter", logs: "log", stories: "story", diary: "diary", gallery: "gallery", playlist: "track", au: "au" };
/** <파일>.json → kind (페어 없음) */
const GLOBAL_LISTS = { links: "link", neighbors: "neighbor", comments: "comment", guestbook: "guest" };
/** 본문이 있는 폴더 → kind */
const BODIES = { logs: "log", stories: "story", diary: "diary" };
// cast = 화자 분리에 쓰는 인물 묶음 (관리 화면에서만 읽는다 — 공개 목록으로는 나가지 않는다)
const KINDS = new Set([...Object.values(PAIR_LISTS), ...Object.values(GLOBAL_LISTS), "subject", "person", "cast"]);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const send = (body, status = 200, type = "application/json; charset=utf-8", extra = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "Content-Type": type, ...HEADERS, ...extra } });

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (s) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
async function hmac(secret, s) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(s)));
}
/** 길이가 같은 두 문자열을 걸린 시간으로 구별할 수 없게 비교한다 */
function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const now = () => new Date().toISOString();

function cookieOf(req) {
  const m = (req.headers.get("Cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]+)`));
  return m ? m[1] : "";
}
async function isAdmin(req, env) {
  const token = cookieOf(req);
  if (!token) return false; // 쿠키가 없는 방문자는 DB 를 읽지 않는다
  const row = await env.DB.prepare("SELECT expires FROM sessions WHERE hash = ?").bind(await sha256(token)).first();
  return !!row && row.expires > now();
}
async function requireAdmin(req, env) {
  if (!(await isAdmin(req, env))) throw new HttpError(401, "로그인이 필요합니다");
}

/** 다른 사이트에서 보낸 쓰기 요청을 막는다 (브라우저는 다른 출처의 POST 에 Origin 을 반드시 붙인다) */
function checkOrigin(req, env) {
  const origin = req.headers.get("Origin");
  if (!origin) return;
  const allowed = [new URL(req.url).origin, ...(env.ALLOW_ORIGIN || "").split(",").map((s) => s.trim()).filter(Boolean)];
  if (!allowed.includes(origin)) throw new HttpError(403, "허용되지 않은 출처");
}
async function readJson(req, max = 4_000_000) {
  if (!(req.headers.get("Content-Type") || "").includes("application/json")) throw new HttpError(415, "JSON 으로 보내 주세요");
  const text = await req.text();
  if (text.length > max) throw new HttpError(413, "요청이 너무 큽니다");
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "JSON 이 아닙니다");
  }
}

/** 비밀번호 시도 횟수 제한. 넘으면 429 */
async function countTry(req, env, what) {
  const who = `${what}:${req.headers.get("CF-Connecting-IP") || "local"}`;
  const t = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM attempts WHERE who = ? AND at > ?").bind(who, t - TRY_WINDOW).first();
  if ((row?.n ?? 0) >= TRY_MAX) throw new HttpError(429, "잠시 뒤에 다시 시도해 주세요");
  await env.DB.batch([env.DB.prepare("INSERT INTO attempts (who, at) VALUES (?, ?)").bind(who, t), env.DB.prepare("DELETE FROM attempts WHERE at < ?").bind(t - TRY_WINDOW * 6)]);
}

/* ───────── 읽기 ───────── */

/** 저장된 JSON 문자열들을 배열로 이어 붙인다. 로그인했으면 공개가 아닌 줄에 _status 를 덧붙여 알려 준다 */
function joinRows(rows, admin) {
  return "[" + rows.map((r) => (admin && r.status !== "public" ? r.data.slice(0, r.data.lastIndexOf("}")) + `,"_status":"${r.status}"}` : r.data)).join(",") + "]";
}
async function list(env, kind, pair, admin) {
  const where = admin ? "" : " AND status != 'hidden'";
  const { results } = await env.DB.prepare(`SELECT data, status FROM items WHERE kind = ? AND pair = ?${where} ORDER BY sort, id`).bind(kind, pair).all();
  return joinRows(results, admin);
}

async function readData(path, req, env) {
  const admin = await isAdmin(req, env);
  const parts = path.split("/").map(decodeURIComponent);
  let m;

  if (parts.length === 1) {
    if (parts[0] === "site.json") {
      const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'site'").first();
      if (!row) throw new HttpError(404, "없는 파일");
      return send(row.value);
    }
    if (parts[0] === "pairs.json") {
      const { results } = await env.DB.prepare("SELECT data FROM pairs ORDER BY sort, id").all();
      return send("[" + results.map((r) => r.data).join(",") + "]");
    }
    if ((m = /^([a-z]+)\.json$/.exec(parts[0])) && GLOBAL_LISTS[m[1]]) return send(await list(env, GLOBAL_LISTS[m[1]], "", admin));
  }

  if (parts.length === 2 && (m = /^([a-z]+)\.json$/.exec(parts[1]))) {
    const pair = parts[0];
    if (m[1] === "subjects") return send(`{"subjects":${await list(env, "subject", pair, admin)},"people":${await list(env, "person", pair, admin)}}`);
    if (PAIR_LISTS[m[1]]) return send(await list(env, PAIR_LISTS[m[1]], pair, admin));
  }

  if (parts.length === 3 && BODIES[parts[1]] && (m = /^(.+)\.md$/.exec(parts[2]))) {
    const row = await env.DB.prepare("SELECT body, status FROM items WHERE kind = ? AND pair = ? AND id = ?").bind(BODIES[parts[1]], parts[0], m[1]).first();
    if (!row || (row.status === "hidden" && !admin)) throw new HttpError(404, "없는 글");
    if (row.status === "locked" && !admin) throw new HttpError(403, "잠긴 글");
    return send(row.body ?? "", 200, "text/markdown; charset=utf-8");
  }
  throw new HttpError(404, "없는 파일");
}

/* ───────── 로그인 · 잠금 글 ───────── */

async function login(req, env) {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) throw new HttpError(500, "서버에 비밀번호가 설정되지 않았습니다");
  const { password } = await readJson(req, 10_000);
  await countTry(req, env, "login");
  const [a, b] = await Promise.all([hmac(env.SESSION_SECRET, String(password ?? "")), hmac(env.SESSION_SECRET, env.ADMIN_PASSWORD)]);
  if (!same(a, b)) throw new HttpError(401, "비밀번호가 맞지 않습니다");
  const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO sessions (hash, created, expires) VALUES (?, ?, ?)").bind(await sha256(token), now(), expires),
    env.DB.prepare("DELETE FROM sessions WHERE expires < ?").bind(now()),
  ]);
  return send({ admin: true }, 200, undefined, { "Set-Cookie": `${COOKIE}=${token}; Path=/; Max-Age=${SESSION_DAYS * 86400}; HttpOnly; ${env.DEV ? "" : "Secure; "}SameSite=Lax` });
}
async function logout(req, env) {
  const token = cookieOf(req);
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE hash = ?").bind(await sha256(token)).run();
  return send({ admin: false }, 200, undefined, { "Set-Cookie": `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; ${env.DEV ? "" : "Secure; "}SameSite=Lax` });
}
async function unlock(req, env) {
  const { kind, pair, id, password } = await readJson(req, 10_000);
  if (!Object.values(BODIES).includes(kind)) throw new HttpError(400, "잘못된 요청");
  const row = await env.DB.prepare("SELECT body, status, lock FROM items WHERE kind = ? AND pair = ? AND id = ?").bind(kind, String(pair ?? ""), String(id ?? "")).first();
  if (!row || row.status !== "locked") throw new HttpError(404, "없는 글");
  await countTry(req, env, "unlock");
  if (!row.lock || !same(await hmac(env.SESSION_SECRET, String(password ?? "")), row.lock)) throw new HttpError(401, "비밀번호가 맞지 않습니다");
  return send({ body: row.body ?? "" });
}

/* ───────── 쓰기 (로그인 필요) ───────── */

const jsonText = (v) => {
  if (v == null || typeof v !== "object") throw new HttpError(400, "data 는 객체여야 합니다");
  return JSON.stringify(v);
};
async function putPairs(req, env) {
  const rows = await readJson(req);
  if (!Array.isArray(rows)) throw new HttpError(400, "배열로 보내 주세요");
  const t = now();
  const stmt = env.DB.prepare("INSERT INTO pairs (id, sort, data, updated) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (id) DO UPDATE SET sort = ?2, data = ?3, updated = ?4");
  await env.DB.batch(
    rows.map((r) => {
      if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(r.id || "")) throw new HttpError(400, `페어 ID 는 영문 소문자·숫자여야 합니다: ${r.id}`);
      return stmt.bind(r.id, Number(r.sort) || 0, jsonText({ ...r.data, id: r.id }), t);
    }),
  );
  return send({ ok: rows.length });
}

/** 글 안에 적힌 그림 주소(/api/files/<키>)의 키들. 정규식 대신 indexOf 로 훑는다 — 본문이 길어도 CPU 를 거의 쓰지 않는다 */
function fileKeys(text, into) {
  const mark = "/api/files/";
  for (let at = text.indexOf(mark); at >= 0; at = text.indexOf(mark, at + 1)) {
    let end = at + mark.length;
    while (end < text.length && /[A-Za-z0-9._\/-]/.test(text[end])) end++;
    const key = text.slice(at + mark.length, end).replace(/[.\/-]+$/, "");
    if (key) into.add(key);
  }
}
/**
 * 페어 지우기: { id, withItems? } → 페어와 거기 딸린 모든 것(인물 · 타임라인 · 글 · 갤러리 · 그 페어 일기에 달린 댓글 · 지난 내용)과 그림 파일을 지운다. 되돌릴 수 없다.
 *   · 기본 페어는 지울 수 없다.
 *   · 딸린 것이 있는데 withItems 가 없으면 지우지 않고 { ok: 0, counts } 만 돌려준다 — 화면이 한 번 더 묻는다.
 *   · 그림은 남는 글(다른 페어 · 사이트 설정 · 다른 글의 지난 내용)이 쓰지 않는 것만 지운다.
 *   · 로그 백업은 지우지 않고 페어 없음(기타)으로 옮긴다.
 */
async function deletePair(req, env) {
  const o = await readJson(req, 10_000);
  const id = str(o.id);
  const pair = await env.DB.prepare("SELECT data FROM pairs WHERE id = ?").bind(id).first();
  if (!pair) throw new HttpError(404, "없는 페어");
  const site = await env.DB.prepare("SELECT value FROM settings WHERE key = 'site'").first();
  if (site && JSON.parse(site.value).defaultPair === id) throw new HttpError(400, "기본 페어는 지울 수 없습니다");

  // 그 페어 일기에 달린 댓글은 페어 없이(pair = '') 저장돼 있다 — data.pair 로 찾는다
  const MINE = "(pair = ?1 OR (kind = 'comment' AND pair = '' AND json_extract(data, '$.pair') = ?1))";
  const { results: kinds } = await env.DB.prepare(`SELECT kind, COUNT(*) AS n FROM items WHERE ${MINE} GROUP BY kind`).bind(id).all();
  const counts = Object.fromEntries(kinds.map((r) => [r.kind, r.n]));
  if (kinds.length && !o.withItems) return send({ ok: 0, counts });

  const keys = new Set();
  fileKeys(pair.data, keys);
  for (const table of ["items", "revisions"]) {
    const where = table === "items" ? MINE : "pair = ?1";
    const { results } = await env.DB.prepare(`SELECT data, body FROM ${table} WHERE ${where}`).bind(id).all();
    for (const r of results) {
      fileKeys(r.data, keys);
      if (r.body) fileKeys(r.body, keys);
    }
  }
  // 남는 글이 쓰는 그림은 남긴다 (한 질의에 넣을 수 있는 값이 100개까지라 나눠 묻는다)
  const all = [...keys];
  const used = new Set();
  for (let i = 0; i < all.length; i += 90) {
    const part = all.slice(i, i + 90);
    const { results } = await env.DB.prepare(
      `WITH k(key) AS (VALUES ${part.map((_, n) => `(?${n + 2})`).join(",")})
       SELECT key FROM k WHERE
         EXISTS (SELECT 1 FROM pairs p WHERE p.id != ?1 AND instr(p.data, k.key))
         OR EXISTS (SELECT 1 FROM items i WHERE NOT (i.pair = ?1 OR (i.kind = 'comment' AND i.pair = '' AND json_extract(i.data, '$.pair') = ?1)) AND (instr(i.data, k.key) OR instr(coalesce(i.body, ''), k.key)))
         OR EXISTS (SELECT 1 FROM revisions r WHERE r.pair != ?1 AND (instr(r.data, k.key) OR instr(coalesce(r.body, ''), k.key)))
         OR EXISTS (SELECT 1 FROM settings s WHERE instr(s.value, k.key))`,
    )
      .bind(id, ...part)
      .all();
    for (const r of results) used.add(r.key);
  }
  const drop = all.filter((k) => !used.has(k));

  await env.DB.batch([
    env.DB.prepare(`DELETE FROM items WHERE ${MINE}`).bind(id),
    env.DB.prepare("DELETE FROM revisions WHERE pair = ?").bind(id),
    env.DB.prepare("UPDATE backup_logs SET pair = '' WHERE pair = ?").bind(id),
    env.DB.prepare("DELETE FROM pairs WHERE id = ?").bind(id),
  ]);
  // 글을 먼저 지운다 — 그림 지우기가 실패해도 쓰이지 않는 파일이 남을 뿐이다
  for (let i = 0; i < drop.length; i += 500) await env.FILES.delete(drop.slice(i, i + 500));
  return send({ ok: 1, counts, files: drop.length, kept: used.size });
}
/* 글(로그·스토리·일기): 목록에 실리는 값과 순서를 본문·속성에서 만든다 — 예전에는 scripts/build-content.mjs 가 하던 일 */

const DIALOGUE = /^\s*(?:\*\*)?([A-Za-z가-힣.·'? ]{1,20}?)(?:\*\*)?\s*[:：]\s+(.+)$/s;
function plain(md, max = 160) {
  const t = md
    .replace(/<[^>]+>/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\^[^\]]+\]/g, "")
    .replace(/[#>*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? t.slice(0, max).trim() + "…" : t;
}
function firstBlocks(body) {
  const paras = body.slice(0, 20000).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const narr = paras.find((p) => !DIALOGUE.test(p) || p.includes("\n"));
  const dia = paras.map((p) => p.match(DIALOGUE)).find((m) => m);
  return { excerpt: narr ? plain(narr) : plain(paras[0] ?? ""), quote: dia ? { who: dia[1].trim(), text: plain(dia[2], 80) } : undefined };
}
const str = (v) => (v == null ? "" : String(v));
const BODY_KINDS = new Set(Object.values(BODIES));
/** data 안에 id 를 같이 싣지 않는 종류 (예전 파일에 id 가 없었다) */
const NO_ID_IN_DATA = new Set(["link", "neighbor"]);
const pageStart = (p) => Number(str(p).match(/\d+/)?.[0] ?? 99999);
/** 목록 순서: 로그는 번호 큰 것부터, 일기는 최근 날짜부터, 타임라인 본문(story)은 쓴 순서 — 예전 글(vol-1 …)이 앞 */
function sortOf(kind, data, fallback) {
  if (kind === "log") return -(Number(data.no) || 0);
  if (kind === "diary") return -((Number(str(data.date).replace(/-/g, "")) || 0) * 1000 + (Number(data.no) || 0));
  if (kind === "story") return 10000000 + (Number(data.id) || 0);
  return fallback;
}
async function nextNumber(env, kind, pair) {
  const row = await env.DB.prepare("SELECT MAX(CAST(id AS INTEGER)) AS n FROM items WHERE kind = ? AND pair = ?").bind(kind, pair).first();
  return String((row?.n ?? 0) + 1).padStart(3, "0");
}
/** 받은 속성에서 아는 것만 골라 목록용 값으로 만든다 */
function shapePost(kind, id, d, body, status) {
  if (kind === "log") {
    const locked = status === "locked";
    const { excerpt, quote } = locked ? { excerpt: "" } : firstBlocks(body);
    return {
      id, no: id, date: str(d.date), kind: str(d.kind).toUpperCase() === "AU" ? "AU" : "ORIGINAL", title: str(d.title) || id, subtitle: str(d.subtitle),
      tags: Array.isArray(d.tags) ? d.tags.map(String).filter(Boolean) : [], photo: str(d.photo), caption: str(d.caption), excerpt,
      ...(str(d.kind).toUpperCase() === "AU" && str(d.au) ? { au: str(d.au) } : {}),
      ...(quote ? { quote } : {}), path: `logs/${id}.md`, ...(locked ? { locked: true } : {}),
    };
  }
  if (kind === "diary") return { id, no: Number(id) || 0, date: str(d.date), author: str(d.author), title: str(d.title) || id, path: `diary/${id}.md` };
  return { id, title: str(d.title) || id, chapter: str(d.chapter), path: `stories/${id}.md` };
}
const postKey = (o) => {
  const kind = str(o.kind), pair = str(o.pair), id = str(o.id);
  if (!Object.values(BODIES).includes(kind)) throw new HttpError(400, "잘못된 종류");
  return { kind, pair, id };
};
async function getItem(url, env) {
  const { kind, pair, id } = postKey(Object.fromEntries(url.searchParams));
  const row = await env.DB.prepare("SELECT status, lock IS NOT NULL AS hasLock, data, body, updated FROM items WHERE kind = ? AND pair = ? AND id = ?").bind(kind, pair, id).first();
  if (!row) throw new HttpError(404, "없는 글");
  return send(`{"kind":"${kind}","pair":${JSON.stringify(pair)},"id":${JSON.stringify(id)},"status":"${row.status}","hasLock":${!!row.hasLock},"updated":"${row.updated}","data":${row.data},"body":${JSON.stringify(row.body ?? "")}}`);
}
async function savePost(req, env) {
  const o = await readJson(req);
  let { kind, pair, id } = postKey(o);
  const status = o.status ?? "hidden";
  if (!["public", "hidden"].includes(status) && !(status === "locked" && kind === "log")) throw new HttpError(400, "쓸 수 없는 상태");
  if (!(await env.DB.prepare("SELECT 1 FROM pairs WHERE id = ?").bind(pair).first())) throw new HttpError(400, "없는 페어");
  const body = str(o.body), d = o.data && typeof o.data === "object" ? o.data : {};
  const old = id ? await env.DB.prepare("SELECT status, lock, data, body, created, sort FROM items WHERE kind = ? AND pair = ? AND id = ?").bind(kind, pair, id).first() : null;
  if (id && !old) throw new HttpError(404, "없는 글");
  if (!id) {
    id = await nextNumber(env, kind, pair);
  }
  if (status === "locked" && !o.password && !old?.lock) throw new HttpError(400, "잠금 글에는 비밀번호가 필요합니다");
  const lock = status !== "locked" ? null : o.password ? await hmac(env.SESSION_SECRET, String(o.password)) : old.lock;
  const data = shapePost(kind, id, d, body, status);
  const t = now();
  const stmts = [
    env.DB.prepare(
      `INSERT INTO items (kind, pair, id, sort, status, lock, data, body, created, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)
       ON CONFLICT (kind, pair, id) DO UPDATE SET sort = ?4, status = ?5, lock = ?6, data = ?7, body = ?8, updated = ?9`,
    )// 타임라인 본문은 관리 화면에서 손으로 매긴 순서를 저장할 때 지키지 않으면 안 된다
    .bind(kind, pair, id, kind === "story" && old ? old.sort : sortOf(kind, data, 0), status, lock, JSON.stringify(data), body, t),
  ];
  if (old && (old.body !== body || old.data !== JSON.stringify(data) || old.status !== status)) {
    stmts.push(env.DB.prepare("INSERT OR REPLACE INTO revisions (kind, pair, id, at, status, data, body) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(kind, pair, id, t, old.status, old.data, old.body));
    stmts.push(env.DB.prepare("DELETE FROM revisions WHERE kind = ?1 AND pair = ?2 AND id = ?3 AND at NOT IN (SELECT at FROM revisions WHERE kind = ?1 AND pair = ?2 AND id = ?3 ORDER BY at DESC LIMIT 20)").bind(kind, pair, id));
  }
  await env.DB.batch(stmts);
  return send({ id, data });
}
async function deletePost(req, env) {
  const o = await readJson(req, 10_000);
  const kind = str(o.kind), pair = str(o.pair), id = str(o.id);
  if (!KINDS.has(kind)) throw new HttpError(400, "잘못된 종류");
  const old = await env.DB.prepare("SELECT status, data, body FROM items WHERE kind = ? AND pair = ? AND id = ?").bind(kind, pair, id).first();
  if (!old) throw new HttpError(404, "없는 글");
  await env.DB.batch([
    env.DB.prepare("INSERT OR REPLACE INTO revisions (kind, pair, id, at, status, data, body) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(kind, pair, id, now(), old.status, old.data, old.body),
    env.DB.prepare("DELETE FROM items WHERE kind = ? AND pair = ? AND id = ?").bind(kind, pair, id),
  ]);
  return send({ ok: 1 });
}
async function getRevisions(url, env) {
  const { kind, pair, id } = postKey(Object.fromEntries(url.searchParams));
  const at = url.searchParams.get("at");
  if (at) {
    const row = await env.DB.prepare("SELECT status, data, body FROM revisions WHERE kind = ? AND pair = ? AND id = ? AND at = ?").bind(kind, pair, id, at).first();
    if (!row) throw new HttpError(404, "없는 저장본");
    return send(`{"status":"${row.status}","data":${row.data},"body":${JSON.stringify(row.body ?? "")}}`);
  }
  const { results } = await env.DB.prepare("SELECT at, LENGTH(body) AS size FROM revisions WHERE kind = ? AND pair = ? AND id = ? ORDER BY at DESC").bind(kind, pair, id).all();
  return send(results);
}

async function putItems(req, env) {
  const rows = await readJson(req);
  if (!Array.isArray(rows) || rows.length > 100) throw new HttpError(400, "한 번에 100개까지 배열로 보내 주세요");
  const t = now();
  // 비밀번호를 새로 주지 않으면 전에 걸어 둔 잠금은 그대로 둔다. 잠금을 풀면(공개·숨김) 지운다
  const stmt = env.DB.prepare(
    `INSERT INTO items (kind, pair, id, sort, status, lock, data, body, created, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)
     ON CONFLICT (kind, pair, id) DO UPDATE SET sort = ?4, status = ?5, lock = CASE WHEN ?5 != 'locked' THEN NULL ELSE COALESCE(?6, lock) END, data = ?7, body = ?8, updated = ?9`,
  );
  const out = [];
  for (const r of rows) {
    if (!KINDS.has(r.kind)) throw new HttpError(400, `모르는 종류: ${r.kind}`);
    if (typeof r.id !== "string" || !r.id || r.id.length > 80 || /[\/\\]/.test(r.id)) throw new HttpError(400, `잘못된 id: ${r.id}`);
    const status = r.status ?? "public";
    if (!["public", "locked", "hidden"].includes(status)) throw new HttpError(400, `모르는 상태: ${status}`);
    const lock = status === "locked" && r.password ? await hmac(env.SESSION_SECRET, String(r.password)) : null;
    out.push(stmt.bind(r.kind, String(r.pair ?? ""), r.id, sortOf(r.kind, r.data ?? {}, Number(r.sort) || 0), status, lock, jsonText(r.data), r.body == null ? null : String(r.body), t));
  }
  await env.DB.batch(out);
  return send({ ok: rows.length });
}
async function putSettings(req, env) {
  const obj = await readJson(req);
  const stmt = env.DB.prepare("INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2");
  await env.DB.batch(Object.entries(obj).map(([k, v]) => stmt.bind(k, JSON.stringify(v))));
  return send({ ok: Object.keys(obj).length });
}

/* ───────── 글이 아닌 것 (인물 · 타임라인 · 갤러리 · 링크 · 방명록 · AU …) ───────── */

function entryKey(o) {
  const kind = str(o.kind), pair = str(o.pair);
  if (!KINDS.has(kind) || BODY_KINDS.has(kind)) throw new HttpError(400, "잘못된 종류");
  if (Object.values(GLOBAL_LISTS).includes(kind) !== (pair === "")) throw new HttpError(400, "페어가 맞지 않습니다");
  return { kind, pair };
}
async function listEntries(url, env) {
  const { kind, pair } = entryKey(Object.fromEntries(url.searchParams));
  const { results } = await env.DB.prepare("SELECT id, sort, status, data FROM items WHERE kind = ? AND pair = ? ORDER BY sort, id").bind(kind, pair).all();
  return send("[" + results.map((r) => `{"id":${JSON.stringify(r.id)},"sort":${r.sort},"status":"${r.status}","data":${r.data}}`).join(",") + "]");
}
async function saveEntry(req, env) {
  const o = await readJson(req);
  const { kind, pair } = entryKey(o);
  let id = str(o.id).trim();
  const status = o.status ?? "public";
  if (!["public", "hidden"].includes(status)) throw new HttpError(400, "쓸 수 없는 상태");
  if (pair && !(await env.DB.prepare("SELECT 1 FROM pairs WHERE id = ?").bind(pair).first())) throw new HttpError(400, "없는 페어");
  if (id && (id.length > 80 || /[\/\\?#\s]/.test(id))) throw new HttpError(400, "ID 에 쓸 수 없는 글자가 있습니다");
  const old = id ? await env.DB.prepare("SELECT sort, status, data, body FROM items WHERE kind = ? AND pair = ? AND id = ?").bind(kind, pair, id).first() : null;
  if (o.isNew && old) throw new HttpError(409, "이미 있는 ID 입니다");
  if (!o.isNew && !old) throw new HttpError(404, "없는 항목");
  if (!id) id = `${kind[0]}${hex(crypto.getRandomValues(new Uint8Array(4)))}`;
  let sort = old?.sort;
  if (sort == null) {
    // 방명록은 새 글이 맨 위, 나머지는 맨 아래
    const edge = await env.DB.prepare(`SELECT ${kind === "guest" ? "MIN" : "MAX"}(sort) AS n FROM items WHERE kind = ? AND pair = ?`).bind(kind, pair).first();
    sort = edge?.n == null ? 0 : kind === "guest" ? edge.n - 1 : edge.n + 1;
  }
  if (o.data == null || typeof o.data !== "object") throw new HttpError(400, "data 는 객체여야 합니다");
  const data = JSON.stringify(NO_ID_IN_DATA.has(kind) ? o.data : { ...o.data, id });
  const t = now();
  const stmts = [
    env.DB.prepare(
      `INSERT INTO items (kind, pair, id, sort, status, data, created, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
       ON CONFLICT (kind, pair, id) DO UPDATE SET status = ?5, data = ?6, updated = ?7`,
    ).bind(kind, pair, id, sort, status, data, t),
  ];
  if (old && (old.data !== data || old.status !== status)) {
    stmts.push(env.DB.prepare("INSERT OR REPLACE INTO revisions (kind, pair, id, at, status, data, body) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(kind, pair, id, t, old.status, old.data, old.body));
    stmts.push(env.DB.prepare("DELETE FROM revisions WHERE kind = ?1 AND pair = ?2 AND id = ?3 AND at NOT IN (SELECT at FROM revisions WHERE kind = ?1 AND pair = ?2 AND id = ?3 ORDER BY at DESC LIMIT 20)").bind(kind, pair, id));
  }
  await env.DB.batch(stmts);
  return send({ id });
}
async function orderEntries(req, env) {
  const o = await readJson(req, 100_000);
  // 글 종류 가운데 타임라인 본문(story)만 손으로 순서를 매긴다
  const { kind, pair } = str(o.kind) === "story" && str(o.pair) ? { kind: "story", pair: str(o.pair) } : entryKey(o);
  if (!Array.isArray(o.ids) || o.ids.length > 500) throw new HttpError(400, "ids 배열이 필요합니다");
  const stmt = env.DB.prepare("UPDATE items SET sort = ? WHERE kind = ? AND pair = ? AND id = ?");
  if (o.ids.length) await env.DB.batch(o.ids.map((id, i) => stmt.bind(i, kind, pair, String(id))));
  return send({ ok: o.ids.length });
}

/** 방명록 쓰기 — 누구나. 같은 곳에서 10분에 8번까지 */
async function signGuestbook(req, env) {
  const o = await readJson(req, 10_000);
  if (o.website) return send({ ok: 1 }); // 사람 눈에 안 보이는 칸을 채운 것은 자동 프로그램
  const text = str(o.text).trim().slice(0, 500);
  const who = str(o.name).trim().slice(0, 40) || "[익명]";
  if (!text) throw new HttpError(400, "내용이 없습니다");
  await countTry(req, env, "guest");
  const id = `g${hex(crypto.getRandomValues(new Uint8Array(5)))}`;
  const t = now();
  const date = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // 한국 날짜
  const edge = await env.DB.prepare("SELECT MIN(sort) AS n FROM items WHERE kind = 'guest' AND pair = ''").first();
  await env.DB.prepare("INSERT INTO items (kind, pair, id, sort, status, data, created, updated) VALUES ('guest', '', ?, ?, 'public', ?, ?, ?)")
    .bind(id, edge?.n == null ? 0 : edge.n - 1, JSON.stringify({ id, who, date, at: t, text }), t, t)
    .run();
  return send({ id });
}

/** 화자 분리 — 발췌기 서버(구독 Claude)에 그대로 넘긴다. 기다리는 시간은 CPU 한도에 들지 않는다 */
async function splitSpeakers(req, env) {
  if (!env.QUOTE_API || !env.QUOTE_PASSWORD) throw new HttpError(503, "화자 분리 서버가 연결되지 않았습니다");
  const o = await readJson(req, 300_000);
  let res;
  try {
    res = await fetch(env.QUOTE_API.replace(/\/+$/, "") + "/split", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await hmac("quote-tool", env.QUOTE_PASSWORD)}` },
      body: JSON.stringify({ paragraphs: o.paragraphs, chars: o.chars }),
    });
  } catch {
    throw new HttpError(502, "화자 분리 서버에 닿지 못했습니다");
  }
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError(502, "화자 분리 서버의 응답을 읽지 못했습니다");
  }
  if (!res.ok) throw new HttpError(res.status === 401 ? 502 : res.status, data.error || data.msg || "화자 분리에 실패했습니다");
  return send(data);
}

/* ───────── 이미지 (R2) ───────── */

const IMAGE_TYPES = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/avif": "avif" };
const MAX_FILE = 15_000_000;

async function getFile(key, req, env) {
  const obj = await env.FILES.get(key);
  if (!obj) throw new HttpError(404, "없는 파일");
  const etag = obj.httpEtag;
  const headers = { "Content-Type": obj.httpMetadata?.contentType || "application/octet-stream", "Cache-Control": "public, max-age=31536000, immutable", ETag: etag, "X-Content-Type-Options": "nosniff" };
  if (req.headers.get("If-None-Match") === etag) return new Response(null, { status: 304, headers });
  return new Response(obj.body, { headers });
}
async function putFile(req, env, url) {
  const type = (req.headers.get("Content-Type") || "").split(";")[0].trim();
  const ext = IMAGE_TYPES[type];
  if (!ext) throw new HttpError(415, "이미지 파일만 올릴 수 있습니다");
  if (Number(req.headers.get("Content-Length") || 0) > MAX_FILE) throw new HttpError(413, "파일이 너무 큽니다 (15MB 까지)");
  // 이관 때만 쓰는 지정 키(notion/…). 그 밖에는 추측할 수 없는 이름을 새로 만든다 — 같은 키를 덮어쓰지 않으므로 오래 캐시해도 된다
  let key = url.searchParams.get("key") || "";
  if (key && !/^notion\/[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+$/.test(key)) throw new HttpError(400, "잘못된 키");
  if (!key) key = `u/${new Date().toISOString().slice(0, 7).replace("-", "")}/${hex(crypto.getRandomValues(new Uint8Array(10)))}.${ext}`;
  const body = await req.arrayBuffer();
  if (body.byteLength > MAX_FILE) throw new HttpError(413, "파일이 너무 큽니다 (15MB 까지)");
  await env.FILES.put(key, body, { httpMetadata: { contentType: type } });
  return send({ url: `/api/files/${key}`, size: body.byteLength });
}

/* ───────── 로그 백업 (관리자만) ───────── */

const BK_ID = /^[a-z0-9]{6,20}$/;
const BK_MAX_TEXT = 1_500_000; // 메시지 한 개 (D1 한 칸 2MB)
const BK_MAX_RAW = 95_000_000;
const bkLog = (r) => ({ id: r.id, pair: r.pair, name: r.name, charName: r.char_name, userName: r.user_name, count: r.count, size: r.size, created: r.created, updated: r.updated });
const bkStr = (v, max = 200) => String(v ?? "").trim().slice(0, max);
async function bkSetting(env, key, fallback) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  try {
    return row ? JSON.parse(row.value) : fallback;
  } catch {
    return fallback;
  }
}
const bkPut = (env, key, value) => env.DB.prepare("INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2").bind(key, JSON.stringify(value));
async function bkIndex(env) {
  const [{ results }, marks, viewer] = await Promise.all([
    env.DB.prepare("SELECT * FROM backup_logs ORDER BY created, id").all(),
    bkSetting(env, "backup_marks", []),
    bkSetting(env, "backup_viewer", {}),
  ]);
  return { logs: results.map(bkLog), marks, viewer };
}
async function bkNeed(env, id) {
  if (!BK_ID.test(id)) throw new HttpError(400, "잘못된 로그 id");
  const row = await env.DB.prepare("SELECT * FROM backup_logs WHERE id = ?").bind(id).first();
  if (!row) throw new HttpError(404, "없는 로그");
  return row;
}
const bkRecount = (env, id) =>
  env.DB.prepare("UPDATE backup_logs SET count = (SELECT COUNT(*) FROM backup_msgs WHERE log = ?1), size = (SELECT COALESCE(SUM(LENGTH(text)), 0) FROM backup_msgs WHERE log = ?1), updated = ?2 WHERE id = ?1").bind(id, now());

async function backup(req, env, url, path) {
  const m = req.method;
  if (path === "" && m === "GET") return send(await bkIndex(env));

  // 북마크 · 읽기 화면 설정 (보낸 것만 바꾼다)
  if (path === "/meta" && m === "PUT") {
    const b = await readJson(req);
    const todo = [];
    if (Array.isArray(b.marks))
      todo.push(bkPut(env, "backup_marks", b.marks.slice(0, 5000).map((x) => ({ id: bkStr(x.id, 20), log: bkStr(x.log, 20), i: Number(x.i) | 0, note: bkStr(x.note, 500), text: bkStr(x.text, 120), at: bkStr(x.at, 40) }))));
    if (b.viewer && typeof b.viewer === "object") todo.push(bkPut(env, "backup_viewer", b.viewer));
    if (todo.length) await env.DB.batch(todo);
    return send({ ok: true });
  }

  // 찾기: 전체 · 한 페어 · 한 로그. 메시지 행을 훑는다 (대소문자는 영문만 무시)
  if (path === "/search" && m === "GET") {
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    if (!q) throw new HttpError(400, "검색어가 없습니다");
    const log = url.searchParams.get("log") || "";
    const pair = url.searchParams.get("pair");
    let where = "INSTR(LOWER(m.text), ?1) > 0";
    const args = [q];
    if (log) (where += " AND m.log = ?2"), args.push(log);
    else if (pair !== null) (where += " AND l.pair = ?2"), args.push(pair);
    const from = "FROM backup_msgs m JOIN backup_logs l ON l.id = m.log WHERE " + where;
    const [total, rows] = await env.DB.batch([
      env.DB.prepare(`SELECT COUNT(*) AS n ${from}`).bind(...args),
      env.DB.prepare(`SELECT m.log, m.i, m.user, INSTR(LOWER(m.text), ?1) AS p, SUBSTR(m.text, MAX(1, INSTR(LOWER(m.text), ?1) - 30), ${30 + 70} + LENGTH(?1)) AS cut ${from} ORDER BY l.created, m.log, m.i LIMIT 300`).bind(...args),
    ]);
    const n = [...q].length;
    return send({
      total: total.results[0]?.n ?? 0,
      results: rows.results.map((r) => {
        const a = Math.min(r.p - 1, 30); // 잘라 온 조각 안에서 찾은 글자의 자리
        const cut = [...r.cut.replace(/\n/g, " ")];
        return { log: r.log, i: r.i, u: r.user, pre: (r.p - 1 > 30 ? "…" : "") + cut.slice(0, a).join(""), hit: cut.slice(a, a + n).join(""), post: cut.slice(a + n).join("") };
      }),
    });
  }

  // 새 로그 (빈 채로 만들고, 메시지는 묶음으로 나눠 올린다)
  if (path === "/log" && m === "POST") {
    const b = await readJson(req);
    const id = hex(crypto.getRandomValues(new Uint8Array(5)));
    const t = now();
    await env.DB.prepare("INSERT INTO backup_logs (id, pair, name, char_name, user_name, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(id, bkStr(b.pair, 40), bkStr(b.name) || "이름 없음", bkStr(b.charName), bkStr(b.userName), bkStr(b.created, 40) || t, t)
      .run();
    return send({ id });
  }

  const mm = /^\/log\/([a-z0-9]+)(\/msgs|\/raw|\/delete)?$/.exec(path);
  if (!mm) throw new HttpError(404, "없는 주소");
  const id = mm[1];
  const act = mm[2] || "";
  const row = await bkNeed(env, id);

  if (!act && m === "GET") {
    const from = Math.max(0, Number(url.searchParams.get("from")) | 0);
    const n = Math.max(1, Math.min(500, Number(url.searchParams.get("n")) | 0 || 150));
    const { results } = await env.DB.prepare("SELECT name, user, text FROM backup_msgs WHERE log = ? AND i >= ? AND i < ? ORDER BY i").bind(id, from, from + n).all();
    return send({ from, total: row.count, msgs: results.map((r) => [r.name, r.user, r.text]) });
  }
  if (!act && m === "PUT") {
    const b = await readJson(req);
    await env.DB.prepare("UPDATE backup_logs SET name = ?, pair = ?, char_name = ?, user_name = ?, updated = ? WHERE id = ?")
      .bind(bkStr(b.name) || "이름 없음", bkStr(b.pair, 40), bkStr(b.charName), bkStr(b.userName), now(), id)
      .run();
    return send({ ok: true });
  }
  // 메시지 묶음 넣기: at 번째부터 채운다. cut 이면 at 뒤에 있던 것을 먼저 지운다 (이어 붙이기에서 달라진 뒷부분을 바꿀 때)
  if (act === "/msgs" && m === "POST") {
    const b = await readJson(req);
    const at = Number(b.at) | 0;
    const msgs = Array.isArray(b.msgs) ? b.msgs : [];
    if (at < 0 || msgs.length > 200) throw new HttpError(400, "잘못된 묶음");
    const todo = [];
    if (b.cut) todo.push(env.DB.prepare("DELETE FROM backup_msgs WHERE log = ? AND i >= ?").bind(id, at));
    msgs.forEach((x, k) => {
      const text = String(x?.[2] ?? "");
      if (text.length > BK_MAX_TEXT) throw new HttpError(413, `#${at + k + 1} 메시지가 너무 깁니다`);
      todo.push(env.DB.prepare("INSERT OR REPLACE INTO backup_msgs (log, i, name, user, text) VALUES (?, ?, ?, ?, ?)").bind(id, at + k, bkStr(x?.[0]), x?.[1] ? 1 : 0, text));
    });
    todo.push(bkRecount(env, id));
    await env.DB.batch(todo);
    if (b.cut) {
      // 줄어든 로그 밖을 가리키는 북마크는 지운다
      const left = await env.DB.prepare("SELECT count FROM backup_logs WHERE id = ?").bind(id).first();
      const marks = await bkSetting(env, "backup_marks", []);
      const keep = marks.filter((x) => x.log !== id || x.i < left.count);
      if (keep.length !== marks.length) await bkPut(env, "backup_marks", keep).run();
    }
    return send({ ok: true });
  }
  // 원본 파일은 올릴 때마다 새 이름으로 둔다 (덮어쓰지 않는다)
  if (act === "/raw" && m === "PUT") {
    if (Number(req.headers.get("Content-Length") || 0) > BK_MAX_RAW) throw new HttpError(413, "파일이 너무 큽니다");
    const key = `backup/${id}/${now().replace(/[-:.]/g, "")}.jsonl`;
    await env.FILES.put(key, req.body, { httpMetadata: { contentType: "application/x-ndjson; charset=utf-8" } });
    return send({ key });
  }
  if (act === "/raw" && m === "GET") {
    const { objects } = await env.FILES.list({ prefix: `backup/${id}/` });
    const keys = objects.map((o) => o.key).sort();
    if (url.searchParams.has("list")) return send({ files: objects.map((o) => ({ key: o.key.split("/").pop(), size: o.size })).sort((a, b) => (a.key < b.key ? -1 : 1)) });
    const want = url.searchParams.get("file");
    const key = want ? keys.find((k) => k.endsWith("/" + want)) : keys[keys.length - 1];
    const obj = key ? await env.FILES.get(key) : null;
    if (!obj) throw new HttpError(404, "원본이 없습니다");
    return new Response(obj.body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", ...HEADERS } });
  }
  // 지우기: 메시지와 북마크를 지운다. 원본 파일은 R2 에 남겨 둔다
  if (act === "/delete" && m === "POST") {
    const marks = await bkSetting(env, "backup_marks", []);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM backup_msgs WHERE log = ?").bind(id),
      env.DB.prepare("DELETE FROM backup_logs WHERE id = ?").bind(id),
      bkPut(env, "backup_marks", marks.filter((x) => x.log !== id)),
    ]);
    return send({ ok: true });
  }
  throw new HttpError(404, "없는 주소");
}

/* ───────── 길잡이 ───────── */

export default {
  async fetch(req, env) {
    try {
      const url = new URL(req.url);
      const path = url.pathname.replace(/\/+$/, "");
      const m = req.method;
      if (!path.startsWith("/api/")) throw new HttpError(404, "없는 주소");
      if (m !== "GET" && m !== "HEAD") checkOrigin(req, env);

      if (m === "GET" && path.startsWith("/api/data/")) return await readData(path.slice("/api/data/".length), req, env);
      if (m === "GET" && path.startsWith("/api/files/")) return await getFile(decodeURIComponent(path.slice("/api/files/".length)), req, env);
      if (m === "GET" && path === "/api/me") return send({ admin: await isAdmin(req, env) });
      if (m === "POST" && path === "/api/login") return await login(req, env);
      if (m === "POST" && path === "/api/logout") return await logout(req, env);
      if (m === "POST" && path === "/api/unlock") return await unlock(req, env);
      if (m === "POST" && path === "/api/guestbook") return await signGuestbook(req, env);

      if (path.startsWith("/api/admin/")) {
        await requireAdmin(req, env);
        if (m === "PUT" && path === "/api/admin/pairs") return await putPairs(req, env);
        if (m === "POST" && path === "/api/admin/pair-delete") return await deletePair(req, env);
        if (m === "PUT" && path === "/api/admin/items") return await putItems(req, env);
        if (m === "PUT" && path === "/api/admin/settings") return await putSettings(req, env);
        if (m === "PUT" && path === "/api/admin/files") return await putFile(req, env, url);
        if (m === "GET" && path === "/api/admin/item") return await getItem(url, env);
        if (m === "POST" && path === "/api/admin/post") return await savePost(req, env);
        if (m === "POST" && path === "/api/admin/delete") return await deletePost(req, env);
        if (m === "GET" && path === "/api/admin/revisions") return await getRevisions(url, env);
        if (m === "GET" && path === "/api/admin/list") return await listEntries(url, env);
        if (m === "POST" && path === "/api/admin/entry") return await saveEntry(req, env);
        if (m === "POST" && path === "/api/admin/order") return await orderEntries(req, env);
        if (m === "POST" && path === "/api/admin/split") return await splitSpeakers(req, env);
        if (path === "/api/admin/backup" || path.startsWith("/api/admin/backup/")) return await backup(req, env, url, path.slice("/api/admin/backup".length));
      }
      throw new HttpError(404, "없는 주소");
    } catch (e) {
      if (e instanceof HttpError) return send({ error: e.message }, e.status);
      console.error(e);
      return send({ error: "서버 오류" }, 500);
    }
  },
};
