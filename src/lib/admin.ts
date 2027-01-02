import { api } from "./auth";

/** 편집기가 다루는 글 종류 */
export type PostKind = "log" | "story" | "diary";
export type PostStatus = "public" | "locked" | "hidden";

export interface PostItem {
  kind: PostKind;
  pair: string;
  id: string;
  status: PostStatus;
  hasLock: boolean;
  updated: string;
  data: Record<string, unknown>;
  body: string;
}

export const KIND_LABEL: Record<PostKind, string> = { log: "로그", story: "타임라인 본문", diary: "일기" };
/** 목록 화면의 섹션 이름 */
export const KIND_SECTION: Record<PostKind, string> = { log: "log", story: "timeline", diary: "diary" };

const q = (o: Record<string, string>) => new URLSearchParams(o).toString();

export const getPost = (kind: PostKind, pair: string, id: string) => api<PostItem>(`admin/item?${q({ kind, pair, id })}`);
export const savePost = (post: { kind: PostKind; pair: string; id: string; status: PostStatus; password?: string; data: Record<string, unknown>; body: string }) =>
  api<{ id: string }>("admin/post", "POST", post);
export const deletePost = (kind: PostKind, pair: string, id: string) => api("admin/delete", "POST", { kind, pair, id });
export const listRevisions = (kind: PostKind, pair: string, id: string) => api<{ at: string; size: number }[]>(`admin/revisions?${q({ kind, pair, id })}`);
export const getRevision = (kind: PostKind, pair: string, id: string, at: string) =>
  api<{ status: PostStatus; data: Record<string, unknown>; body: string }>(`admin/revisions?${q({ kind, pair, id, at })}`);

const MAX_SIDE = 2400;

/**
 * 올리기 전에 브라우저에서 webp 로 다시 그린다 — 촬영 정보(EXIF·XMP)가 떨어져 나가고 용량이 준다.
 * 움직이는 gif 는 다시 그리면 멈추므로 그대로 올린다.
 */
async function prepareImage(file: Blob): Promise<Blob> {
  if (file.type === "image/gif") return file;
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const encode = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.9));
  const webp = await encode("image/webp");
  // webp 로 못 만드는 브라우저는 png 를 돌려준다 — 그때는 jpeg 로
  const out = webp && webp.type === "image/webp" ? webp : await encode("image/jpeg");
  if (!out) throw new Error("이미지를 변환하지 못했어요");
  return out;
}

/** 이미지를 올리고 사이트 안 주소(/api/files/…)를 돌려준다 */
export async function uploadImage(file: Blob): Promise<string> {
  const blob = await prepareImage(file);
  const res = await fetch("/api/admin/files", { method: "PUT", headers: { "Content-Type": blob.type }, body: blob });
  const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !data.url) throw new Error(data.error || `이미지를 올리지 못했어요 (${res.status})`);
  return data.url;
}

/* ───────── 글이 아닌 것 (인물 · 타임라인 · 갤러리 · 링크 · 방명록 · AU …) ───────── */

export interface Entry {
  id: string;
  sort: number;
  status: "public" | "hidden";
  data: Record<string, unknown>;
}
export const listEntries = (kind: string, pair: string) => api<Entry[]>(`admin/list?${q({ kind, pair })}`);
export const saveEntry = (e: { kind: string; pair: string; id: string; isNew?: boolean; status: "public" | "hidden"; data: Record<string, unknown> }) => api<{ id: string }>("admin/entry", "POST", e);
export const deleteEntry = (kind: string, pair: string, id: string) => api("admin/delete", "POST", { kind, pair, id });
export const orderEntries = (kind: string, pair: string, ids: string[]) => api("admin/order", "POST", { kind, pair, ids });
export const savePairs = (rows: { id: string; sort: number; data: Record<string, unknown> }[]) => api("admin/pairs", "PUT", rows);
/** 페어 지우기. 딸린 것이 있는데 withItems 가 아니면 지우지 않고 ok: 0 과 종류별 개수만 돌려준다 */
export const deletePair = (id: string, withItems = false) => api<{ ok: number; counts: Record<string, number>; files?: number }>("admin/pair-delete", "POST", { id, withItems });
export const saveSettings = (o: Record<string, unknown>) => api("admin/settings", "PUT", o);

/** 화자 분리 결과: 문단마다 [시작, 끝, 화자] 구간들. 화자는 인물 번호(1부터) · 0(모름) · "t"(번역) · "x"(이미 적힌 이름표). 해석에 실패한 문단은 null */
export type SplitSeg = [number, number, number | "t" | "x"];
export const splitSpeakers = (paragraphs: string[], chars: { name: string; aliases?: string; desc?: string }[]) =>
  api<{ results: (SplitSeg[] | null)[] }>("admin/split", "POST", { paragraphs, chars });
