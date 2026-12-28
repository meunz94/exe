// 예전 발췌기 서버(quote/server/data/logs)의 백업 로그를 새 API 로 옮긴다. 한 번만 쓴다.
//   node worker/scripts/import-backup.mjs <logs 폴더> [API 주소=http://localhost:5173]
// 관리자 비밀번호는 worker/.dev.vars 의 ADMIN_PASSWORD 또는 환경값 ADMIN_PASSWORD 에서 읽는다.
// 예전의 "캐릭터" 묶음은 없어지고 전부 "기타"로 들어간다 — 페어는 화면의 로그 편집에서 고른다.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [dir, base = "http://localhost:5173"] = process.argv.slice(2);
if (!dir) throw new Error("logs 폴더를 알려 주세요");
const here = path.dirname(fileURLToPath(import.meta.url));
const vars = fs.existsSync(path.join(here, "../.dev.vars")) ? fs.readFileSync(path.join(here, "../.dev.vars"), "utf8") : "";
const password = process.env.ADMIN_PASSWORD || (/^ADMIN_PASSWORD\s*=\s*"?([^"\n]*)"?/m.exec(vars) || [])[1];
let cookie = "";
async function call(method, url, body, type = "application/json") {
  const res = await fetch(base + url, { method, headers: { "Content-Type": type, Origin: base, Cookie: cookie }, body: type === "application/json" && body !== undefined ? JSON.stringify(body) : body });
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${await res.text()}`);
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return res.json();
}
await call("POST", "/api/login", { password });
const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
const have = (await call("GET", "/api/admin/backup")).logs;
const ids = {};
for (const l of index.logs) {
  if (have.some((x) => x.name === l.name && x.count === l.count)) {
    console.log("이미 있음:", l.name);
    continue;
  }
  const msgs = JSON.parse(fs.readFileSync(path.join(dir, `${l.id}.json`), "utf8"));
  const { id } = await call("POST", "/api/admin/backup/log", { name: l.name, pair: "", charName: l.charName, userName: l.userName, created: l.uploaded || l.created });
  ids[l.id] = id;
  const rawDir = path.join(dir, "raw");
  for (const f of fs.readdirSync(rawDir).filter((f) => f.startsWith(l.id)).sort()) await call("PUT", `/api/admin/backup/log/${id}/raw`, fs.readFileSync(path.join(rawDir, f)), "application/x-ndjson");
  for (let i = 0; i < msgs.length; ) {
    let n = 0, size = 0;
    while (i + n < msgs.length && n < 100 && (n === 0 || size + msgs[i + n][2].length < 1_000_000)) size += msgs[i + n++][2].length;
    await call("POST", `/api/admin/backup/log/${id}/msgs`, { at: i, msgs: msgs.slice(i, i + n) });
    i += n;
  }
  console.log("옮김:", l.name, msgs.length, "개 →", id);
}
// 북마크 · 읽기 화면 설정 (새 저장소가 비어 있을 때만)
const now = await call("GET", "/api/admin/backup");
const meta = {};
const marks = (index.bookmarks || []).filter((b) => ids[b.log]).map((b) => ({ ...b, log: ids[b.log] }));
if (marks.length) meta.marks = [...now.marks, ...marks];
if (index.viewer && !Object.keys(now.viewer).length) meta.viewer = index.viewer;
if (Object.keys(meta).length) await call("PUT", "/api/admin/backup/meta", meta);
console.log("끝. 북마크", marks.length, "개, 읽기 설정", meta.viewer ? "옮김" : "그대로");
