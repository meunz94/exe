import type { Pair, Site, Slide, Subject } from "./types";

/**
 * 관리 화면의 입력 폼 정의 — 글(로그·스토리·일기)이 아닌 모든 것.
 * 종류마다 입력 칸 목록과, 저장된 값 ↔ 입력 칸 사이의 변환을 적는다.
 * 여러 줄짜리 값(스펙 · 대사 · 인물 본문 · 타임라인 장면)은 노션에서 쓰던 규칙 그대로 한 칸에 글로 적는다.
 */
export type FieldType = "text" | "area" | "md" | "lines" | "tags" | "color" | "image" | "select" | "check" | "checks" | "date" | "slides" | "head";

export interface FormCtx {
  pair: Pair;
  pairs: Pair[];
  subjects: Subject[];
  /** 지금 목록에 있는 개수 (새 항목의 번호를 매길 때) */
  count: number;
}
export interface Field {
  key: string;
  label: string;
  type: FieldType;
  rows?: number;
  /** 인물에 따라 이름이 달라지는 칸 */
  labelOf?: (ctx: FormCtx) => string;
  /** 이 칸을 보일지 */
  show?: (ctx: FormCtx) => boolean;
  /** 제목 줄(head) 오른쪽에 다는 켜고 끄는 스위치: 값이 들어갈 키와 이름 */
  toggle?: { key: string; label: string };
  /** 그림 칸: 썸네일을 자르지 않고 그림 전체를 보여 준다 (배너) */
  whole?: boolean;
  /** 그림 칸: 화면에서 잘려 보이는 그림 — 그 틀(가로/세로 비율)을 보여 주고 끌어서 보일 자리를, 막대로 확대를 정한다. 자리는 posKey 칸에 "x% y%", 확대는 zoomKey 칸에 배율(1~3)로 들어간다 */
  frame?: { ratio: number; posKey: string; zoomKey: string };
  /** 두 칸을 다 쓰지 않고 반 칸 */
  half?: boolean;
  options?: (ctx: FormCtx) => [string, string][];
}
export type Form = Record<string, unknown>;
export interface KindDef {
  kind: string;
  label: string;
  /** pair = 페어마다 따로, global = 사이트에 하나 */
  scope: "pair" | "global";
  /** 주소에 쓰이는 ID 를 직접 정한다 (인물 · AU) */
  ownId?: boolean;
  hideable?: boolean;
  /** 순서를 바꿀 수 있다 (아니면 날짜순 등 정해진 순서) */
  sortable?: boolean;
  /** 목록에서 줄을 누르면 다른 화면으로 가지 않고 그 자리에서 펼쳐 고친다 */
  inline?: boolean;
  /** 이 목록이 보이는 화면 */
  section?: string;
  title: (d: Form) => string;
  sub?: (d: Form) => string;
  fields: Field[];
  /** 저장된 값 → 입력 칸 (기본 변환 앞에 거친다) */
  load?: (data: Form) => Form;
  /** 입력 칸 → 저장할 값 (기본 변환 뒤에 거친다). old 는 고치기 전 값 */
  dump?: (form: Form, old: Form | null, ctx: FormCtx) => Form;
}

const s = (v: unknown) => (v == null ? "" : String(v));
const pad = (n: number | string) => String(n).padStart(2, "0");
const lines = (t: unknown) => s(t).split("\n").map((l) => l.trim()).filter(Boolean);

/* ── 노션 동기화가 하던 해석 (scripts/notion-sync.mjs 와 같은 규칙) ── */

/** `## Appearance / 외형` 꼴 제목으로 본문을 섹션으로 나눈다 */
export function splitSections(md: string) {
  const parts = md.split(/^##\s+(.+)$/m);
  const out: { no: string; en: string; ko: string; md: string }[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const head = parts[i].trim();
    const m = head.match(/^(?:(\d+)[.)]?\s+)?([^/·|]+?)(?:\s*[/·|]\s*(.+))?$/);
    const en = (m?.[2] ?? head).trim();
    out.push({ no: pad(m?.[1] ?? out.length + 1), en, ko: (m?.[3] ?? "").trim() || en, md: (parts[i + 1] ?? "").trim() });
  }
  if (!out.length && md.trim()) out.push({ no: "01", en: "About", ko: "소개", md: md.trim() });
  return out;
}
export function joinSections(list: { no: string; en: string; ko: string; md: string }[]): string {
  if (list.length === 1 && list[0].en === "About") return list[0].md;
  return list.map((x) => `## ${x.no} ${x.en}${x.ko && x.ko !== x.en ? ` / ${x.ko}` : ""}\n\n${x.md}`).join("\n\n");
}
const DIALOGUE = /^\s*(?:\*\*)?([A-Za-z가-힣.·'? ]{1,20}?)(?:\*\*)?\s*[:：]\s+(.+)$/s;
/** 타임라인 본문: 장면 제목(`## SCENE 01 · 장소`) 앞은 글, 뒤는 대사 목록 */
export function splitChapter(md: string) {
  const notes: string[] = [];
  md = md.replace(/^\[\^([^\]]+)\]:\s*(.+)$/gm, (m) => {
    notes.push(m);
    return "";
  });
  const parts = md.split(/^#{2,3}\s+(.+)$/m);
  const body = [(parts[0] ?? "").trim(), ...notes].filter(Boolean).join("\n\n");
  const scenes: { no: string; place: string; lines: { who?: string; text: string }[] }[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const head = parts[i].trim();
    const m = head.match(/^SCENE\s*(\d+)?\s*(?:[·/|-]\s*(.*))?$/i);
    scenes.push({
      no: pad(m?.[1] ?? scenes.length + 1),
      place: ((m ? m[2] : head) ?? "").trim(),
      lines: lines((parts[i + 1] ?? "").replace(/^>\s?/gm, "")).map((l) => {
        const d = l.match(DIALOGUE);
        return d ? { who: d[1].trim(), text: d[2].trim() } : { text: l };
      }),
    });
  }
  return { body, scenes };
}
function joinChapter(d: Form): string {
  const scenes = (d.scenes as { no: string; place: string; lines: { who?: string; text: string }[] }[] | undefined) ?? [];
  return [s(d.body), ...scenes.map((sc) => `## SCENE ${sc.no}${sc.place ? ` · ${sc.place}` : ""}\n${sc.lines.map((l) => (l.who ? `${l.who}: ${l.text}` : l.text)).join("\n")}`)].filter(Boolean).join("\n\n");
}
function youtubeId(v: string): string {
  const t = v.trim();
  return t.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([A-Za-z0-9_-]{11})/)?.[1] ?? (/^[A-Za-z0-9_-]{11}$/.test(t) ? t : "");
}

export const MENU_SECTIONS: [string, string][] = [
  ["profile", "Profile (자세한 프로필)"],
  ["profile2", "Profile (간단 프로필)"],
  ["timeline", "Timeline"],
  ["log", "Log"],
  ["diary", "Diary"],
  ["gallery", "Gallery"],
  ["links", "Links"],
];

const auProfile = (n: 1 | 2): Field[] => [
  { key: `h${n}`, label: `인물 ${n}`, type: "head" },
  { key: `p${n}_name`, label: "이름", type: "text", half: true },
  { key: `p${n}_role`, label: "카드 위 큰 글자", type: "text" },
  { key: `p${n}_roleColor`, label: "큰 글자 색 · 밝은 화면", type: "color", half: true },
  { key: `p${n}_roleColorDark`, label: "큰 글자 색 · 어두운 화면", type: "color", half: true },
  { key: `p${n}_alt`, label: "이름 옆 윗줄", type: "text", half: true },
  { key: `p${n}_sub`, label: "이름 옆 아랫줄", type: "text", half: true },
  { key: `p${n}_brief`, label: "특징", type: "lines", rows: 4 },
  { key: `p${n}_image`, label: "그림", type: "image", frame: { ratio: 5 / 6, posKey: `p${n}_imagePos`, zoomKey: `p${n}_imageZoom` } },
];

export const KINDS: Record<string, KindDef> = {
  subject: {
    kind: "subject",
    label: "인물",
    scope: "pair",
    ownId: true,
    sortable: true,
    section: "profile",
    title: (d) => s(d.name),
    sub: (d) => [s(d.label), s(d.role)].filter(Boolean).join(" · "),
    fields: [
      { key: "name", label: "이름", type: "text", half: true },
      { key: "big", label: "큰 이름", type: "text", half: true },
      { key: "label", label: "라벨", type: "text", half: true },
      { key: "role", label: "역할 한 줄", type: "text", half: true },
      { key: "color", label: "테마색 · 밝은 화면", type: "color", half: true },
      { key: "colorDark", label: "테마색 · 어두운 화면", type: "color", half: true },
      { key: "keywords", label: "키워드", type: "tags" },
      { key: "image", label: "이미지", type: "image" },
      { key: "specs", label: "스펙", type: "area", rows: 6 },
      { key: "call", label: "호칭", type: "area", rows: 2 },
      { key: "brief", label: "간단 소개", type: "lines", rows: 4 },
      { key: "quotes", label: "대사", type: "area", rows: 6 },
      { key: "sections", label: "본문", type: "md", rows: 16 },
    ],
    load: (d) => ({
      ...d,
      specs: ((d.specs as { k: string; v: string }[]) ?? []).map((x) => `${x.k}: ${x.v}`).join("\n"),
      quotes: ((d.quotes as string[][]) ?? []).map((set) => set.join("\n")).join("\n\n"),
      sections: joinSections((d.sections as { no: string; en: string; ko: string; md: string }[]) ?? []),
    }),
    dump: (f, old, ctx) => ({
      id: s(old?.id),
      no: s(old?.no) || pad(ctx.count + 1),
      name: f.name,
      big: s(f.big) || f.name,
      label: f.label,
      role: f.role,
      color: s(f.color).trim(),
      colorDark: s(f.colorDark).trim(),
      keywords: f.keywords,
      image: f.image,
      specs: lines(f.specs)
        .map((l) => l.match(/^([^:：]+)[:：]\s*(.*)$/))
        .filter((m): m is RegExpMatchArray => !!m)
        .map((m) => ({ k: m[1].trim(), v: m[2].trim() })),
      call: f.call,
      brief: f.brief,
      quotes: s(f.quotes).split(/\n\s*\n/).map(lines).filter((set) => set.length),
      sections: splitSections(s(f.sections)),
    }),
  },
  person: {
    kind: "person",
    label: "주변 인물",
    scope: "pair",
    hideable: true,
    sortable: true,
    section: "profile",
    title: (d) => s(d.name),
    sub: (d) => (d.rels ? Object.values(d.rels as Record<string, { relation: string }>).map((r) => r.relation).filter(Boolean).join(" · ") : s(d.relation)),
    // 한 사람 안에 인물(최대 3명)마다 관계와 설명을 따로 적는다. 둘 다 비운 인물의 프로필에는 나오지 않는다
    fields: [
      { key: "name", label: "이름", type: "text" },
      { key: "image", label: "이미지", type: "image" },
      ...(["A", "B", "C"] as const).flatMap((k, i): Field[] => {
        const show = (c: FormCtx) => !!c.subjects[i];
        return [
          { key: `h${k}`, label: "", labelOf: (c) => c.subjects[i]?.name ?? "", type: "head", show },
          { key: `rel${k}`, label: "관계", type: "text", show },
          { key: `md${k}`, label: "설명", type: "md", rows: 5, show },
        ];
      }),
    ],
    load: (d) => {
      // 예전 값(with 하나)은 그 인물 칸으로 옮겨 보여 준다
      const rels = (d.rels as Record<string, { relation: string; md: string }> | undefined) ?? (d.with ? { [s(d.with)]: { relation: s(d.relation), md: s(d.md) } } : {});
      const out: Form = { ...d };
      for (const k of ["A", "B", "C"]) {
        out[`rel${k}`] = rels[k]?.relation ?? "";
        out[`md${k}`] = rels[k]?.md ?? "";
      }
      return out;
    },
    dump: (f, old) => {
      const rels: Record<string, { relation: string; md: string }> = {};
      for (const k of ["A", "B", "C"]) {
        const relation = s(f[`rel${k}`]).trim();
        const md = s(f[`md${k}`]).trim();
        if (relation || md) rels[k] = { relation, md };
      }
      const first = Object.keys(rels)[0] ?? "A";
      // with · relation · md 는 예전 화면이 읽던 자리 — 첫 관계를 그대로 채워 둔다
      return { id: s(old?.id), name: f.name, image: f.image, rels, with: first, relation: rels[first]?.relation ?? "", md: rels[first]?.md ?? "" };
    },
  },
  chapter: {
    kind: "chapter",
    label: "타임라인",
    scope: "pair",
    hideable: true,
    sortable: true,
    inline: true,
    section: "timeline",
    title: (d) => s(d.title),
    sub: (d) => s(d.day),
    fields: [
      { key: "title", label: "제목", type: "text" },
      { key: "day", label: "번호 아래 라벨", type: "text", half: true },
      { key: "major", label: "주요 사건", type: "check", half: true },
      { key: "text", label: "요약", type: "md", rows: 16 },
    ],
    load: (d) => ({ ...d, text: joinChapter(d) }),
    dump: (f, old) => ({ id: s(old?.id), day: f.day, major: !!f.major, title: f.title, ...splitChapter(s(f.text)), stories: (old?.stories as string[]) ?? [] }),
  },
  gallery: {
    kind: "gallery",
    label: "갤러리",
    scope: "pair",
    hideable: true,
    sortable: true,
    section: "gallery",
    title: (d) => s(d.title),
    sub: (d) => s(d.caption),
    fields: [
      { key: "title", label: "제목", type: "text" },
      { key: "caption", label: "설명", type: "area", rows: 3 },
      { key: "image", label: "이미지", type: "image" },
    ],
    dump: (f, old) => ({ id: s(old?.id), title: f.title, caption: f.caption, image: f.image }),
  },
  track: {
    kind: "track",
    label: "플레이리스트",
    scope: "pair",
    sortable: true,
    inline: true,
    title: (d) => s(d.title),
    sub: (d) => s(d.artist),
    fields: [
      { key: "title", label: "제목", type: "text" },
      { key: "artist", label: "아티스트", type: "text" },
      { key: "videoId", label: "유튜브 주소 또는 영상 ID", type: "text" },
    ],
    dump: (f, old) => {
      const v = youtubeId(s(f.videoId));
      return { id: s(old?.id), title: f.title, artist: f.artist, ...(v ? { videoId: v } : {}) };
    },
  },
  au: {
    kind: "au",
    label: "AU",
    scope: "pair",
    ownId: true,
    hideable: true,
    sortable: true,
    section: "au",
    title: (d) => s(d.title),
    sub: (d) => ((d.profiles as { name: string }[]) ?? []).map((p) => p.name).filter(Boolean).join(" × "),
    fields: [
      { key: "title", label: "제목", type: "text" },
      { key: "sub", label: "제목 아래 한 줄", type: "text" },
      { key: "cover", label: "표지", type: "image" },
      { key: "color", label: "띠 색 · 밝은 화면", type: "color", half: true },
      { key: "colorDark", label: "띠 색 · 어두운 화면", type: "color", half: true },
      { key: "warn", label: "경고 표시", type: "check" },
      ...auProfile(1),
      ...auProfile(2),
      { key: "h3", label: "시놉시스", type: "head" },
      { key: "synopsis", label: "시놉시스", type: "area", rows: 8 },
    ],
    load: (d) => {
      const out: Form = { ...d };
      ((d.profiles as Form[]) ?? []).slice(0, 2).forEach((p, i) => {
        for (const k of ["name", "role", "roleColor", "roleColorDark", "alt", "sub", "brief", "image", "imagePos", "imageZoom"]) out[`p${i + 1}_${k}`] = p[k];
      });
      return out;
    },
    dump: (f, old) => ({
      id: s(old?.id),
      title: f.title,
      sub: f.sub,
      synopsis: f.synopsis,
      ...(s(f.cover) ? { cover: s(f.cover) } : {}),
      ...(s(f.color).trim() ? { color: s(f.color).trim() } : {}),
      ...(s(f.colorDark).trim() ? { colorDark: s(f.colorDark).trim() } : {}),
      ...(f.warn ? { warn: true } : {}),
      profiles: [1, 2].map((n) => ({
        name: f[`p${n}_name`], role: f[`p${n}_role`], roleColor: s(f[`p${n}_roleColor`]).trim(), roleColorDark: s(f[`p${n}_roleColorDark`]).trim(), alt: f[`p${n}_alt`], sub: f[`p${n}_sub`], brief: f[`p${n}_brief`], image: f[`p${n}_image`], ...(s(f[`p${n}_image`]) && s(f[`p${n}_imagePos`]) ? { imagePos: s(f[`p${n}_imagePos`]) } : {}), ...(s(f[`p${n}_image`]) && Number(f[`p${n}_imageZoom`]) > 1 ? { imageZoom: Math.min(3, Number(f[`p${n}_imageZoom`])) } : {}),
      })),
    }),
  },
  link: {
    kind: "link",
    label: "외부 링크",
    scope: "global",
    hideable: true,
    sortable: true,
    inline: true,
    section: "links",
    title: (d) => s(d.name),
    sub: (d) => s(d.url),
    fields: [
      { key: "name", label: "이름", type: "text" },
      { key: "desc", label: "설명", type: "text" },
      { key: "url", label: "주소", type: "text" },
    ],
    dump: (f) => ({ name: f.name, desc: f.desc, url: s(f.url).trim() }),
  },
  neighbor: {
    kind: "neighbor",
    label: "이웃",
    scope: "global",
    hideable: true,
    sortable: true,
    section: "links",
    title: (d) => s(d.name),
    sub: (d) => s(d.url),
    fields: [
      { key: "name", label: "이름", type: "text" },
      { key: "image", label: "배너", type: "image", whole: true },
      { key: "url", label: "주소", type: "text" },
    ],
    dump: (f) => ({ name: f.name, image: f.image, url: s(f.url).trim() }),
  },
  guest: {
    kind: "guest",
    label: "방명록",
    scope: "global",
    hideable: true,
    section: "links",
    title: (d) => s(d.text).slice(0, 60),
    sub: (d) => `${s(d.who)} · ${s(d.date)}`,
    fields: [
      { key: "who", label: "이름", type: "text", half: true },
      { key: "date", label: "날짜", type: "date", half: true },
      { key: "text", label: "내용", type: "area", rows: 4 },
    ],
    dump: (f, old) => ({ id: s(old?.id), who: s(f.who) || "[익명]", date: f.date, at: s(old?.at) || new Date().toISOString(), text: f.text }),
  },
  comment: {
    kind: "comment",
    label: "댓글",
    scope: "global",
    hideable: true,
    title: (d) => s(d.content).slice(0, 60),
    sub: (d) => `${s(d.author)} · ${s(d.date)} · ${d.target === "diary" ? `일기 ${s(d.pair)} ${s(d.targetId)}` : "방명록"}`,
    fields: [
      { key: "author", label: "작성자", type: "text", half: true },
      { key: "source", label: "출처", type: "select", half: true, options: () => [["사람", "사람"], ["AI", "AI"]] },
      { key: "date", label: "날짜", type: "date", half: true },
      { key: "target", label: "어디에 달린 댓글인지", type: "select", half: true, options: () => [["diary", "일기"], ["guestbook", "방명록"]] },
      { key: "pair", label: "페어", type: "select", half: true, options: (c) => [["", "—"], ...c.pairs.map((p) => [p.id, p.name] as [string, string])] },
      { key: "targetId", label: "대상 글 번호", type: "text", half: true },
      { key: "anchor", label: "각주 번호", type: "text", half: true },
      { key: "replyTo", label: "답글 대상 댓글 ID", type: "text", half: true },
      { key: "content", label: "내용", type: "area", rows: 5 },
    ],
    load: (d) => ({ ...d, anchor: d.anchor == null ? "" : String(d.anchor) }),
    dump: (f, old) => ({
      id: s(old?.id),
      ...(f.target === "diary" && s(f.pair) ? { pair: s(f.pair) } : {}),
      target: f.target === "diary" ? "diary" : "guestbook",
      targetId: s(f.targetId).trim(),
      author: s(f.author) || "[익명]",
      source: f.source === "AI" ? "AI" : "사람",
      date: f.date,
      content: f.content,
      ...(s(f.anchor).trim() && !Number.isNaN(Number(f.anchor)) ? { anchor: Number(f.anchor) } : {}),
      ...(s(f.replyTo).trim() ? { replyTo: s(f.replyTo).trim() } : {}),
    }),
  },
};

/** 페어 설정 — 저장 방식만 다르고 폼은 같은 틀을 쓴다 */
export const PAIR_FIELDS: Field[] = [
  { key: "name", label: "이름", type: "text", half: true },
  { key: "code", label: "로그 코드 접두어", type: "text", half: true },
  { key: "tagline", label: "태그라인", type: "text" },
  { key: "titleTop", label: "랜딩 큰 글자 윗줄", type: "text", half: true },
  { key: "titleBottom", label: "랜딩 큰 글자 아랫줄", type: "text", half: true },
  { key: "accent", label: "강조색 · 밝은 화면", type: "color", half: true },
  { key: "accentDark", label: "강조색 · 어두운 화면", type: "color", half: true },
  { key: "subjectsLine", label: "인물 한 줄", type: "text" },
  { key: "abstractTitle", label: "초록 제목", type: "text" },
  { key: "abstractSub", label: "초록 부제", type: "text" },
  { key: "synopsis", label: "시놉시스", type: "area", rows: 6 },
  { key: "relKeywords", label: "관계 키워드", type: "tags" },
  { key: "relText", label: "관계 설명", type: "area", rows: 4 },
  { key: "h_menu", label: "메뉴 · 홈 포탈", type: "head", toggle: { key: "shelved", label: "모음집" } },
  { key: "sections", label: "이 홈의 메뉴", type: "checks", options: () => MENU_SECTIONS },
  { key: "shelfTimeline", label: "모음집 타임라인 모양 (넓은 화면)", type: "select", options: () => [["row", "점 아래로 모두 펼침"], ["click", "점을 누른 항목만 펼침"]] },
  { key: "portalImage", label: "홈 포탈 그림", type: "image" },
  { key: "portalText", label: "홈 포탈 소개", type: "area", rows: 2 },
  { key: "h_slides", label: "랜딩 슬라이드", type: "head" },
  { key: "slides", label: "슬라이드", type: "slides" },
];
export function pairToForm(p: Partial<Pair>): Form {
  return { ...p, relKeywords: p.relation?.keywords ?? [], relText: p.relation?.text ?? "", sections: p.sections ?? [], shelved: !!p.shelved, shelfTimeline: p.shelfTimeline ?? "row", slides: p.slides ?? [] };
}
export function formToPair(f: Form, id: string): Record<string, unknown> {
  return {
    id,
    code: s(f.code) || id.slice(0, 2).toUpperCase(),
    name: f.name, tagline: f.tagline, titleTop: f.titleTop, titleBottom: f.titleBottom,
    accent: s(f.accent) || "#1821CF", accentDark: s(f.accentDark) || "#6DEE00",
    abstractTitle: f.abstractTitle, abstractSub: f.abstractSub, synopsis: f.synopsis, subjectsLine: f.subjectsLine,
    slides: ((f.slides as Slide[]) ?? []).map((x) => ({ left: x.left, right: x.right, caption: x.caption, who: x.who ?? [], ...(x.split == null ? {} : { split: x.split }) })),
    portalImage: f.portalImage, portalText: f.portalText,
    sections: f.sections,
    relation: { keywords: f.relKeywords, text: f.relText },
    ...(f.shelved ? { shelved: true } : {}),
    ...(f.shelfTimeline === "click" ? { shelfTimeline: "click" } : {}),
  };
}

export const SITE_FIELDS: Field[] = [
  { key: "defaultPair", label: "기본 페어", type: "select", options: (c) => c.pairs.map((p) => [p.id, p.name] as [string, string]) },
  { key: "bannerImage", label: "우리 배너 이미지", type: "image", whole: true },
  { key: "bannerCode", label: "배너 코드", type: "area", rows: 3 },
];
export const siteToForm = (x: Site): Form => ({ defaultPair: x.defaultPair, bannerImage: x.banner?.image ?? "", bannerCode: x.banner?.code ?? "" });
export const formToSite = (f: Form, old: Site): Site => ({ ...old, defaultPair: s(f.defaultPair), banner: { image: s(f.bannerImage), code: s(f.bannerCode) } });

/** 저장된 값 → 입력 칸 */
export function toForm(fields: Field[], data: Form, load?: (d: Form) => Form): Form {
  const d = load ? load(data) : data;
  const out: Form = {};
  for (const f of fields) {
    const v = d[f.key];
    if (f.type === "head") {
      if (f.toggle) out[f.toggle.key] = !!d[f.toggle.key];
      continue;
    }
    if (f.type === "check") out[f.key] = !!v;
    else if (f.type === "checks" || f.type === "slides") out[f.key] = Array.isArray(v) ? v : [];
    else if (f.type === "lines") out[f.key] = Array.isArray(v) ? v.join("\n") : s(v);
    else if (f.type === "tags") out[f.key] = Array.isArray(v) ? v.join(", ") : s(v);
    else out[f.key] = s(v);
    // 그림의 자리(끌어서 정하는 값)는 따로 칸이 없으므로 그림 칸에 딸려 오간다
    if (f.frame) {
      out[f.frame.posKey] = s(d[f.frame.posKey]);
      out[f.frame.zoomKey] = s(d[f.frame.zoomKey]);
    }
  }
  return out;
}
/** 입력 칸 → 값 (목록은 배열로) */
export function fromForm(fields: Field[], form: Form): Form {
  const out: Form = {};
  for (const f of fields) {
    const v = form[f.key];
    if (f.type === "head") {
      if (f.toggle) out[f.toggle.key] = !!form[f.toggle.key];
      continue;
    }
    if (f.type === "lines") out[f.key] = lines(v);
    else if (f.type === "tags") out[f.key] = s(v).split(/[,\n]/).map((t) => t.trim().replace(/^#/, "")).filter(Boolean);
    else out[f.key] = v;
    if (f.frame) {
      out[f.frame.posKey] = form[f.frame.posKey];
      out[f.frame.zoomKey] = form[f.frame.zoomKey];
    }
  }
  return out;
}
