/** public/data 의 파일과 API 응답이 같은지 대조한다. node worker/scripts/compare.mjs [API 주소] */
import fs from "fs";
import path from "path";
import matter from "gray-matter";

/** node worker/scripts/compare.mjs [데이터 폴더] [API 주소] — 숨김·잠금 글은 로그인하지 않은 방문자에게 안 보이는 것이 맞으므로 공개분만 견준다 */
const ROOT = path.resolve(process.argv[2] ?? "public/data");
const API = (process.argv[3] ?? "http://127.0.0.1:8788").replace(/\/+$/, "");
const moved = (t) => t.replaceAll("/images/notion/", "/api/files/notion/").replaceAll('"images/notion/', '"api/files/notion/');
const publicOnly = (v) => (Array.isArray(v) ? v.filter((x) => !x?._hidden).map(({ _password, cipher, ...x }) => x) : v && Array.isArray(v.people) ? { ...v, people: publicOnly(v.people) } : v);
const norm = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

let ok = 0;
const bad = [];
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
}
for (const file of walk(ROOT)) {
  const rel = path.relative(ROOT, file).split(path.sep).join("/");
  if (!/\.(json|md)$/.test(rel)) continue;
  const res = await fetch(`${API}/api/data/${rel.split("/").map(encodeURIComponent).join("/")}`);
  const text = fs.readFileSync(file, "utf-8");
  if (rel.endsWith(".md")) {
    const fm = matter(text);
    const hidden = fm.data._hidden, locked = fm.data.locked;
    const want = hidden ? 404 : locked ? 403 : 200;
    if (res.status !== want) { bad.push(`${rel}: ${res.status} (기대 ${want})`); continue; }
    if (want !== 200 || (await res.text()) === moved(fm.content.replace(/^\s*\n/, ""))) ok++;
    else bad.push(`${rel}: 내용이 다름`);
    continue;
  }
  if (!res.ok) { bad.push(`${rel}: ${res.status}`); continue; }
  const same = norm(await res.json()) === norm(publicOnly(JSON.parse(moved(text))));
  if (same) ok++; else bad.push(`${rel}: 내용이 다름`);
}
console.log(`같음 ${ok} · 다름 ${bad.length}`);
for (const b of bad) console.log("  " + b);
process.exit(bad.length ? 1 : 0);
