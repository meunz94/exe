import { api } from "./auth";

/**
 * 로그 백업 — 채팅 로그(jsonl) 원문을 올려 두고 읽는다. 로그인한 관리자만 쓴다.
 * 파일 해석과 겹침 비교는 브라우저에서 하고(Worker 는 CPU 시간이 짧다), 메시지는 묶음으로 나눠 올린다.
 */
export interface BackupLog {
  id: string;
  /** 페어 id. "" = 기타 */
  pair: string;
  name: string;
  charName: string;
  userName: string;
  count: number;
  size: number;
  created: string;
  updated: string;
}
export interface BackupMark {
  id: string;
  log: string;
  i: number;
  note: string;
  text: string;
  at: string;
}
/** [이름, 유저가 쓴 것이면 1, 글] */
export type BackupMsg = [string, number, string];
export type Viewer = Record<string, string | number | boolean>;
export interface BackupIndex {
  logs: BackupLog[];
  marks: BackupMark[];
  viewer: Viewer;
}
export interface Found {
  log: string;
  i: number;
  u: number;
  pre: string;
  hit: string;
  post: string;
}

const B = "admin/backup";
export const getBackup = () => api<BackupIndex>(B);
export const saveBackupMeta = (meta: { marks?: BackupMark[]; viewer?: Viewer }) => api(`${B}/meta`, "PUT", meta);
export const getMsgs = (id: string, from: number, n: number) => api<{ from: number; total: number; msgs: BackupMsg[] }>(`${B}/log/${id}?from=${from}&n=${n}`);
export const saveLogMeta = (l: Pick<BackupLog, "id" | "name" | "pair" | "charName" | "userName">) => api(`${B}/log/${l.id}`, "PUT", l);
export const deleteLog = (id: string) => api(`${B}/log/${id}/delete`, "POST", {});
export const searchBackup = (q: string, scope: { log?: string; pair?: string }) =>
  api<{ total: number; results: Found[] }>(`${B}/search?${new URLSearchParams({ q, ...scope })}`);
export const rawUrl = (id: string) => `/api/${B}/log/${id}/raw`;

/** SillyTavern 형식 jsonl → 머리 정보와 메시지. 다시 뽑기 후보는 고른 답(mes)만 남긴다 */
export function parseJsonl(raw: string): { head: Record<string, unknown>; msgs: BackupMsg[] } {
  let head: Record<string, unknown> | null = null;
  const msgs: BackupMsg[] = [];
  const yes = (v: unknown) => v === true || v === "True" || v === "true";
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let r: Record<string, unknown>;
    try {
      r = JSON.parse(line);
    } catch {
      continue;
    }
    if (!r || typeof r !== "object" || Array.isArray(r)) continue;
    if (!("mes" in r)) {
      head ??= r;
      continue;
    }
    if (yes(r.is_system)) continue;
    msgs.push([String(r.name || ""), yes(r.is_user) ? 1 : 0, String(r.mes || "")]);
  }
  if (!msgs.length) throw new Error("메시지를 찾지 못했어요 (jsonl 형식이 아닙니다)");
  return { head: head ?? {}, msgs };
}

/**
 * 새 파일이 기존 로그의 어디와 겹치는지 → [기존 로그에서의 시작 위치, 이어서 같은 메시지 수].
 * 기존 로그의 끝까지 이어지는 겹침을 먼저 고르고(새 파일이 중간부터 시작해도 된다), 없으면 가장 길게 겹치는 자리.
 */
export function overlap(old: BackupMsg[], next: BackupMsg[]): [number, number] {
  if (!next.length) return [0, 0];
  const key = (m: BackupMsg) => `${m[1] ? 1 : 0}\u0000${m[2].trim()}`;
  const ko = old.map(key);
  const kn = next.map(key);
  let best: [number, number] = [0, 0];
  for (let off = 0; off < ko.length; off++) {
    if (ko[off] !== kn[0]) continue;
    let n = 0;
    while (off + n < ko.length && n < kn.length && ko[off + n] === kn[n]) n++;
    // 한 개짜리 우연한 일치는 뺀다
    if (off + n === ko.length && (off === 0 || n >= 2 || next[0][2].trim().length >= 40)) return [off, n];
    if (n > best[1]) best = [off, n];
  }
  return best;
}

export async function allMsgs(id: string): Promise<BackupMsg[]> {
  const out: BackupMsg[] = [];
  for (;;) {
    const d = await getMsgs(id, out.length, 500);
    out.push(...d.msgs);
    if (!d.msgs.length || out.length >= d.total) return out;
  }
}

/** at 번째부터 메시지를 채운다. 한 번에 보내는 양을 메시지 100개 · 100만 자로 끊는다 */
async function putMsgs(id: string, at: number, msgs: BackupMsg[], cut: boolean, onStep?: (done: number, all: number) => void) {
  let i = 0;
  let first = true;
  while (i < msgs.length || first) {
    let n = 0;
    let size = 0;
    while (i + n < msgs.length && n < 100 && (n === 0 || size + msgs[i + n][2].length < 1_000_000)) size += msgs[i + n++][2].length;
    await api(`${B}/log/${id}/msgs`, "POST", { at: at + i, msgs: msgs.slice(i, i + n), cut: cut && first });
    i += n;
    first = false;
    onStep?.(i, msgs.length);
  }
}
async function putRaw(id: string, file: Blob) {
  const res = await fetch(rawUrl(id), { method: "PUT", headers: { "Content-Type": "application/x-ndjson" }, body: file });
  if (!res.ok) throw new Error(`원본 파일을 올리지 못했어요 (${res.status})`);
}

/** 새 로그로 올린다 → 로그 id */
export async function uploadLog(file: File, name: string, pair: string, onStep?: (done: number, all: number) => void): Promise<string> {
  const { head, msgs } = parseJsonl(await file.text());
  const { id } = await api<{ id: string }>(`${B}/log`, "POST", {
    name,
    pair,
    charName: String(head.character_name || ""),
    userName: String(head.user_name || ""),
    created: new Date().toISOString(),
  });
  await putRaw(id, file);
  await putMsgs(id, 0, msgs, false, onStep);
  return id;
}

export interface AppendInfo {
  old: number;
  next: number;
  /** 새 파일의 첫 메시지가 기존 로그의 몇 번째와 겹치는지 */
  off: number;
  /** 거기서부터 이어서 같은 개수 */
  same: number;
  add: number;
  drop: number;
  msgs: BackupMsg[];
}
/** 같은 대화의 더 긴 파일과 기존 로그를 견준다 (아직 아무것도 바꾸지 않는다) */
export async function compareAppend(id: string, file: File): Promise<AppendInfo> {
  const [{ msgs }, old] = await Promise.all([file.text().then(parseJsonl), allMsgs(id)]);
  const [off, same] = overlap(old, msgs);
  if (!same) throw new Error("기존 로그와 겹치는 부분을 찾지 못했어요. 새 로그로 올려 주세요.");
  return { old: old.length, next: msgs.length, off, same, add: msgs.length - same, drop: old.length - off - same, msgs };
}
/** 겹치는 곳 뒤만 반영한다. 기존의 뒷부분이 다르면 새 파일의 것으로 바꾼다 */
export async function applyAppend(id: string, file: File, info: AppendInfo, onStep?: (done: number, all: number) => void) {
  if (!info.add) return;
  await putRaw(id, file);
  await putMsgs(id, info.off + info.same, info.msgs.slice(info.same), true, onStep);
}
