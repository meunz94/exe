import { useEffect, useState } from "react";
import { publicUrl } from "./url";

/**
 * 데이터를 읽는 곳 — Worker(/api/data/…). 예전에는 빌드된 파일(public/data)에서도 읽었으나 2026-12-28 노션을 끊으며 없앴다
 * (VITE_DATA=static 은 그 방식으로 되돌려 볼 때만).
 */
export const DATA_FROM_API = import.meta.env.VITE_DATA !== "static";
const dataUrl = (path: string) => (DATA_FROM_API ? `/api/data/${path.split("/").map(encodeURIComponent).join("/")}` : publicUrl(`data/${path}`));

const cache = new Map<string, Promise<unknown>>();

/** 로그인·로그아웃·저장 뒤에는 받아 둔 데이터를 버린다 (보이는 범위가 달라진다) */
export function clearDataCache() {
  cache.clear();
}

export function loadJson<T>(path: string): Promise<T> {
  const key = `json:${path}`;
  if (!cache.has(key)) {
    cache.set(
      key,
      fetch(dataUrl(path), { cache: "no-cache" }).then((r) => {
        if (!r.ok) throw new Error(`${path}: ${r.status}`);
        return r.json();
      })
    );
  }
  return cache.get(key) as Promise<T>;
}

export function loadText(path: string): Promise<string> {
  const key = `text:${path}`;
  if (!cache.has(key)) {
    cache.set(
      key,
      fetch(dataUrl(path), { cache: "no-cache" }).then((r) => {
        if (!r.ok) throw new Error(`${path}: ${r.status}`);
        return r.text();
      })
    );
  }
  return cache.get(key) as Promise<string>;
}

/** JSON 을 불러오는 훅. 실패하면 fallback 을 돌려준다 (파일이 아직 없는 데이터셋 대비). */
export function useJson<T>(path: string | null, fallback: T, rev = 0): T {
  const [value, setValue] = useState<T>(fallback);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    loadJson<T>(path)
      .then((v) => alive && setValue(v))
      .catch(() => alive && setValue(fallback));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, rev]); // rev: 고친 뒤 다시 읽게 할 때 올리는 숫자
  return value;
}

export function useText(path: string | null): string | null {
  const [state, setState] = useState<{ path: string | null; value: string | null }>({ path: null, value: null });
  useEffect(() => {
    if (!path) return;
    let alive = true;
    loadText(path)
      .then((v) => alive && setState({ path, value: v }))
      .catch(() => alive && setState({ path, value: "" }));
    return () => {
      alive = false;
    };
  }, [path]);
  return state.path === path ? state.value : null;
}

/** md 파일의 frontmatter 를 떼고 본문만 돌려준다. */
export function stripFrontmatter(md: string): string {
  if (!md.startsWith("---")) return md;
  const end = md.indexOf("\n---", 3);
  if (end < 0) return md;
  return md.slice(end + 4).replace(/^\s*\n/, "");
}
