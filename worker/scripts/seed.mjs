/**
 * public/data 의 파일을 API 로 DB 에 넣는다 (있던 줄은 덮어쓴다).
 *   node worker/scripts/seed.mjs                 로컬 (http://127.0.0.1:8788, 비밀번호는 worker/.dev.vars)
 *   VZ_API=https://vance.zip VZ_PASSWORD=… node worker/scripts/seed.mjs [데이터 폴더]
 * 먼저 `npm run content` 로 logs.json · stories.json · diary.json 색인을 만들어 둘 것.
 */
import fs from "fs";
import path from "path";
import matter from "gray-matter";

const ROOT = path.resolve(process.argv[2] ?? "public/data");
const API = (process.env.VZ_API ?? "http://127.0.0.1:8788").replace(/\/+$/, "");
const devVars = fs.existsSync("worker/.dev.vars") ? fs.readFileSync("worker/.dev.vars", "utf-8") : "";
const PASSWORD = process.env.VZ_PASSWORD ?? devVars.match(/^ADMIN_PASSWORD=(.*)$/m)?.[1] ?? "";

const readJson = (f, fallback) => (fs.existsSync(path.join(ROOT, f)) ? JSON.parse(fs.readFileSync(path.join(ROOT, f), "utf-8")) : fallback);

/** 노션에서 내려받은 이미지는 R2 로 올리고, 글 속 주소도 그쪽으로 바꾼다 */
const IMAGES = path.resolve(ROOT, "../images/notion");
const TYPES = { ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".avif": "image/avif" };
const rewrite = (v) => JSON.parse(JSON.stringify(v).replaceAll("/images/notion/", "/api/files/notion/").replaceAll('"images/notion/', '"api/files/notion/'));

let cookie = "";
async function call(method, url, body) {
  const res = await fetch(API + url, { method, headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${await res.text()}`);
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return res.json();
}

/** 목록 → items 줄. id 가 없거나 겹치면 순번을 붙인다 */
function rows(kind, pair, list, extra = () => ({})) {
  const seen = new Set();
  return list.map((raw, i) => {
    // 이관용 표시(_hidden · _password)는 상태·비밀번호로 바꾸고 data 에는 남기지 않는다. 숨김이 잠금보다 먼저다
    const { _hidden, _password, ...data } = raw;
    if (data.cipher === "") delete data.cipher;
    let id = String(data.id ?? "") || `${kind}-${i + 1}`;
    if (seen.has(id)) id = `${id}-${i + 1}`;
    seen.add(id);
    const status = _hidden ? "hidden" : _password || data.locked ? "locked" : "public";
    return { kind, pair, id, sort: i, ...extra(data), status, ...(status === "locked" && _password ? { password: _password } : {}), data };
  });
}
/** 본문이 있는 글: 색인의 한 줄 + md 본문(frontmatter 는 뗀다) */
function withBody(pair) {
  return (meta) => {
    const file = path.join(ROOT, pair, meta.path);
    const body = fs.existsSync(file) ? matter(fs.readFileSync(file, "utf-8")).content.replace(/^\s*\n/, "") : "";
    return { body };
  };
}

/** 주변 인물: 노션 동기화는 한 사람을 인물(A·B·C)마다 한 줄씩 냈다 — 같은 사람(id)을 한 줄로 합치고 인물별 관계 · 설명을 rels 에 담는다 */
function mergePeople(list) {
  const byId = new Map();
  for (const x of list) {
    const key = x.id || x.name;
    const one = byId.get(key) ?? byId.set(key, { ...x, rels: {} }).get(key);
    one.rels[x.with || "A"] = { relation: x.relation ?? "", md: x.md ?? "" };
  }
  return [...byId.values()];
}

const items = [];
const pairs = readJson("pairs.json", []);
for (const p of pairs) {
  const s = readJson(`${p.id}/subjects.json`, { subjects: [], people: [] });
  items.push(...rows("subject", p.id, s.subjects ?? []), ...rows("person", p.id, mergePeople(s.people ?? [])));
  items.push(...rows("chapter", p.id, readJson(`${p.id}/timeline.json`, [])));
  items.push(...rows("gallery", p.id, readJson(`${p.id}/gallery.json`, [])));
  items.push(...rows("track", p.id, readJson(`${p.id}/playlist.json`, [])));
  items.push(...rows("log", p.id, readJson(`${p.id}/logs.json`, []), withBody(p.id)));
  items.push(...rows("story", p.id, readJson(`${p.id}/stories.json`, []), withBody(p.id)));
  items.push(...rows("diary", p.id, readJson(`${p.id}/diary.json`, []), withBody(p.id)));
}
items.push(...rows("link", "", readJson("links.json", [])), ...rows("neighbor", "", readJson("neighbors.json", [])));
items.push(...rows("comment", "", readJson("comments.json", [])), ...rows("guest", "", readJson("guestbook.json", [])));

if (!PASSWORD) throw new Error("비밀번호가 없습니다 (VZ_PASSWORD 또는 worker/.dev.vars)");
await call("POST", "/api/login", { password: PASSWORD });
let files = 0;
if (fs.existsSync(IMAGES)) {
  for (const dir of fs.readdirSync(IMAGES, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    for (const name of fs.readdirSync(path.join(IMAGES, dir.name))) {
      const type = TYPES[path.extname(name).toLowerCase()];
      if (!type) continue;
      const res = await fetch(`${API}/api/admin/files?key=${encodeURIComponent(`notion/${dir.name}/${name}`)}`, { method: "PUT", headers: { "Content-Type": type, Cookie: cookie }, body: fs.readFileSync(path.join(IMAGES, dir.name, name)) });
      if (!res.ok) throw new Error(`이미지 ${dir.name}/${name} → ${res.status} ${await res.text()}`);
      files++;
    }
  }
}
await call("PUT", "/api/admin/settings", rewrite({ site: readJson("site.json", {}) }));
await call("PUT", "/api/admin/pairs", rewrite(pairs.map((data, i) => ({ id: data.id, sort: i, data }))));
for (let i = 0; i < items.length; i += 20) await call("PUT", "/api/admin/items", rewrite(items.slice(i, i + 20)));
await call("POST", "/api/logout", {});

const count = {};
for (const r of items) count[r.kind] = (count[r.kind] ?? 0) + 1;
for (const r of items) if (r.status !== "public") count[r.status] = (count[r.status] ?? 0) + 1;
console.log(`[seed] ${API} ← ${ROOT}\n  이미지 ${files} · 페어 ${pairs.length} ·`, Object.entries(count).map(([k, n]) => `${k} ${n}`).join(" · "));
