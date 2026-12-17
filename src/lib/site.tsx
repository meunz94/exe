import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Pair, Site, Subject, Theme } from "./types";
import type { ThemeOrigin } from "./theme";
import { useRouter, withPair } from "./router";

export interface SiteCtx {
  site: Site;
  pairs: Pair[];
  pair: Pair;
  /** 경로 접두어로 쓸 페어 id (기본 페어면 "") */
  prefix: string;
  /** 지금 페어가 모음집에 넣은 페어인지 — 메뉴 없이 한 장(간단 프로필 · 로그)만 있는 홈 */
  shelved: boolean;
  /** 홈 포탈에 카드로 나오는 홈들 */
  homes: Pair[];
  /** 모음집에 넣은 페어들 — 홈 포탈에서 카드 아래 목록으로 나온다 (기본 페어는 넣을 수 없다) */
  entries: Pair[];
  /** 현재 페어 기준 경로 생성 */
  to: (section?: string, id?: string, sub?: string) => string;
  theme: Theme;
  toggleTheme: (origin?: ThemeOrigin) => void;
}

const Ctx = createContext<SiteCtx | null>(null);

export function SiteProvider({
  site,
  pairs,
  theme,
  toggleTheme,
  children,
}: {
  site: Site;
  pairs: Pair[];
  theme: Theme;
  toggleTheme: (origin?: ThemeOrigin) => void;
  children: ReactNode;
}) {
  const { route } = useRouter();
  const value = useMemo<SiteCtx>(() => {
    const pair = pairs.find((p) => p.id === (route.pairId || site.defaultPair)) ?? pairs[0];
    const prefix = pair.id === site.defaultPair ? "" : pair.id;
    const entries = pairs.filter((p) => p.shelved && p.id !== site.defaultPair);
    return {
      site,
      pairs,
      pair,
      prefix,
      shelved: entries.includes(pair),
      homes: pairs.filter((p) => !entries.includes(p)),
      entries,
      to: (section = "", id = "", sub = "") => withPair(prefix, section, id, sub),
      theme,
      toggleTheme,
    };
  }, [site, pairs, route.pairId, theme, toggleTheme]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/**
 * 인물별 이름 색 [첫 번째, 두 번째, 세 번째…]. 인물 DB 의 테마색/테마색다크가 있으면 그것,
 * 없으면 라이트 모드는 두 번째 인물, 다크 모드는 첫 번째 인물이 페어 강조색.
 */
export function useSubjectColors(subjects: { color?: string; colorDark?: string }[]): string[] {
  const { theme } = useSite();
  const pick = (i: number) => {
    const s = subjects[i];
    const own = theme === "dark" ? s?.colorDark : s?.color;
    if (own) return own;
    const accentIdx = theme === "dark" ? 0 : 1;
    return i === accentIdx ? "var(--accent)" : "var(--fg)";
  };
  return Array.from({ length: Math.max(2, subjects.length) }, (_, i) => pick(i));
}

/** 글 속의 이름(who)이 이 인물을 가리키는지 — 이름·큰이름·ID 가 서로 포함되면 같은 사람으로 본다 */
export function isSubject(s: Pick<Subject, "id" | "name" | "big"> | undefined, who: string): boolean {
  const w = who.trim().toLowerCase();
  if (!s || !w) return false;
  const name = s.name.toLowerCase();
  return w === s.id.toLowerCase() || w.includes(name) || name.includes(w) || w.includes(s.big.toLowerCase());
}

/** 글 속의 이름이 몇 번째 인물인지 (없으면 -1). 뒤 인물부터 맞춰 본다 — 예전부터 두 번째 인물이 먼저였다 */
export function subjectIndex(subjects: Pick<Subject, "id" | "name" | "big">[], who: string): number {
  for (let i = subjects.length - 1; i >= 0; i--) if (isSubject(subjects[i], who)) return i;
  return -1;
}

/**
 * from 이 to 를 부르는 호칭. 호칭 칸에 `상대: 호칭` 줄이 있으면 그 상대의 것을,
 * 그런 줄이 하나도 없으면 칸 전체를 모두에게 쓰는 호칭으로 본다.
 */
export function callFor(from: Subject, to: Subject, all: Subject[]): string {
  const rows = from.call.split("\n").map((l) => l.trim()).filter(Boolean);
  const keyed = rows
    .map((l) => l.match(/^(.+?)\s*[:：]\s*(.+)$/))
    .filter((m): m is RegExpMatchArray => !!m && all.some((s) => s.id !== from.id && isSubject(s, m[1])));
  if (!keyed.length) return from.call.trim();
  return keyed.find((m) => isSubject(to, m[1]))?.[2].trim() ?? "";
}

export function useSite(): SiteCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("SiteProvider 밖에서 useSite 가 호출됨");
  return ctx;
}

/** 고른 홈에만 나오는 메뉴 — 메뉴 칸을 비운 홈에는 없다 */
const OPT_IN = ["profile2"];

/** 이 홈에 그 메뉴가 있는지 — sections 가 비어 있으면 (골라야만 나오는 것을 뺀) 전부 있다 */
export function hasSection(pair: Pair, id: string): boolean {
  if (!pair.sections?.length) return !OPT_IN.includes(id);
  return pair.sections.includes(id);
}

/** 페어 데이터 파일 경로 */
export function pairPath(pair: Pair, file: string): string {
  return `${pair.id}/${file}`;
}

