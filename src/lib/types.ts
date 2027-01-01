/** 사이트 전체 데이터 모델. public/data/* 의 JSON 과 1:1 로 대응한다. */

export interface Site {
  /** 루트("/")에서 열리는 페어 id */
  defaultPair: string;
  /** Links 페이지 "Our banner" */
  banner: { image: string; code: string };
  /** 방명록 쓰기 프록시(Cloudflare Worker 등). 비어 있으면 폼을 숨기지 않고 안내만 띄운다. */
  guestbookEndpoint: string;
  /** AI(캐릭터)가 글/댓글을 남기는 게시판. 표시용 플래그 — 워커 설정과 같은 값으로 맞춘다. */
  aiBoards: string[];
}

export interface Slide {
  /** 왼쪽·오른쪽 인물 이미지(투명 PNG). 비어 있으면 자리표시 */
  left: string;
  right: string;
  caption: string;
  /** 이 그림에 나오는 인물(id·이름) — 랜딩의 "01 Observer" 라벨이 그림마다 바뀐다. 비우면 전원 */
  who?: string[];
  /** true = 단독(왼쪽·오른쪽 그림을 따로), false = 페어(그림 한 장). 없으면 한쪽에만 그림이 있을 때 페어로 본다 */
  split?: boolean;
}

export interface Pair {
  id: string;
  /** 로그 코드 접두어 (LS-128-VB) */
  code: string;
  name: string;
  tagline: string;
  /** 랜딩의 거대 타이포 두 줄 */
  titleTop: string;
  titleBottom: string;
  accent: string;
  accentDark: string;
  abstractTitle: string;
  abstractSub: string;
  synopsis: string;
  /** 페어 전환 버튼에 보이는 한 줄 (예: "Dr. Vance · Blanc") */
  subjectsLine: string;
  slides: Slide[];
  /** 홈 포탈 티켓의 그림과 소개글(1~2줄). 비우면 첫 랜딩 그림 / 시놉시스·초록제목 */
  portalImage?: string;
  portalText?: string;
  /** 이 홈이 쓰는 메뉴(profile·profile2·timeline·story·log·diary·gallery·links). 비우면 profile2 를 뺀 전부 */
  sections?: string[];
  /** 모음집에 넣은 페어 — 홈 포탈에서 카드 대신 목록 한 줄로 나오고, 홈은 메뉴 없이 한 장(간단 프로필 · 로그)뿐이다 */
  shelved?: boolean;
  /** 모음집 홈의 타임라인 모양(넓은 화면) — row: 가로 선의 점 아래로 항목을 모두 펼친다(기본) · click: 점을 누른 항목만 아래에 펼친다 */
  shelfTimeline?: "row" | "click";
  relation: { keywords: string[]; text: string };
}

export interface Spec {
  k: string;
  v: string;
}

export interface Section {
  no: string;
  en: string;
  ko: string;
  md: string;
}

export interface Subject {
  id: string;
  no: string;
  name: string;
  /** 배경에 깔리는 큰 글자 (예: Vance) */
  big: string;
  /** 랜딩 라벨 (예: Observer / Subject) */
  label: string;
  role: string;
  /** 인물 고유색(라이트/다크). 비우면 라이트는 두 번째 인물, 다크는 첫 번째 인물이 강조색 */
  color?: string;
  colorDark?: string;
  /** 상세 페이지 이름 아래 강조색 칩 */
  keywords: string[];
  image: string;
  specs: Spec[];
  /** 상대를 부르는 호칭. 한 줄이면 모두에게 같은 호칭, `상대: 호칭` 줄을 여러 개 쓰면 상대별 호칭 (lib/site 의 callFor) */
  call: string;
  /** 간단 프로필(profile2) 카드의 특징 몇 줄. 비우면 역할 한 줄 */
  brief?: string[];
  /** 대사 세트 — 클릭할 때마다 다음 세트 */
  quotes: string[][];
  sections: Section[];
}

export interface Person {
  id: string;
  name: string;
  /** 어느 인물과의 관계인지: A = 첫 번째 subject, B = 두 번째, C = 세 번째 (노션에서 인물마다 따로 넣는다) */
  with: "A" | "B" | "C";
  relation: string;
  image: string;
  md: string;
  /** 한 사람이 인물마다 다른 관계를 가질 때 — 인물 자리(A·B·C)별 관계와 설명. 있으면 with · relation · md 대신 이것을 쓴다 */
  rels?: Partial<Record<"A" | "B" | "C", { relation: string; md: string }>>;
}

/** 주변 인물을 인물 자리별로 편다 — 한 사람이 관계마다 한 줄 (예전처럼 with 하나만 가진 값은 그대로) */
export function peopleFor(people: Person[], key: "A" | "B" | "C"): Person[] {
  return people.flatMap((x) => {
    if (!x.rels) return x.with === key ? [x] : [];
    const r = x.rels[key];
    return r && (r.relation || r.md) ? [{ ...x, with: key, relation: r.relation, md: r.md }] : [];
  });
}

export interface SubjectsFile {
  subjects: Subject[];
  people: Person[];
}

/** 대사 한 줄. who 가 없으면 지문 */
export interface Line {
  who?: string;
  text: string;
}

export interface Scene {
  no: string;
  place: string;
  lines: Line[];
}

export interface Chapter {
  id: string;
  /** 번호 아래 라벨 — "DAY+1" 처럼 */
  day: string;
  /** 주요 사건 — 번호를 강조색으로 */
  major?: boolean;
  title: string;
  body: string;
  scenes: Scene[];
  /** 관련 스토리 id (vol-1, vol-1-2 …) */
  stories: string[];
}

/** 타임라인 챕터에 붙는 본문 글 (예전 이름은 스토리 — 저장 종류는 그대로 story) */
export interface StoryMeta {
  id: string;
  title: string;
  /** 타임라인 챕터 id */
  chapter: string;
  path: string;
  _status?: string;
}

export interface LogMeta {
  id: string;
  /** 생성 순 번호 "001" (= id) */
  no: string;
  date: string;
  /** 로그 구분: 본편(ORIGINAL) / AU. 라벨 코드 접미어는 OR / AU */
  kind: "ORIGINAL" | "AU";
  title: string;
  /** 소제목 — 뷰어의 제목 아래, 목록의 NOTES 자리 (없으면 본문 미리보기) */
  subtitle: string;
  tags: string[];
  photo: string;
  caption: string;
  excerpt: string;
  /** 대사 한 줄 발췌 (사진 라벨에서만 사용) */
  quote?: Line;
  path: string;
  /** 구분이 AU 일 때: 어느 AU 의 로그인지 (AuMeta.id). 비어 있으면 어느 AU 에도 묶이지 않은 AU 로그 */
  au?: string;
  /** 로그인한 관리자에게만 온다: 공개가 아닌 글의 상태 */
  _status?: "locked" | "hidden";
  /** 잠금 글 — 본문은 cipher 에 암호화돼 있고 md 파일 본문은 비어 있다 */
  locked?: boolean;
  cipher?: string;
}

/** AU 한 편의 인물 카드 — 간단 프로필 카드와 같은 모양 */
export interface AuProfile {
  name: string;
  /** 카드 위에 걸치는 큰 기울임 글자 (예: Priest) */
  role?: string;
  /** 큰 글자 색 — 비우면 본문 글자색. roleColorDark 를 비우면 어두운 화면에서도 roleColor 를 쓴다 */
  roleColor?: string;
  roleColorDark?: string;
  /** 이름 옆 윗줄 — 작은 글씨 (예: Raphael) */
  alt?: string;
  /** 이름 옆 아랫줄 (예: 35세 · 남성) */
  sub: string;
  /** 특징 몇 줄 */
  brief: string[];
  image: string;
  /** 카드 안에서 그림의 어느 자리를 보일지 ("x% y%") — 비우면 위쪽 가운데 */
  imagePos?: string;
  /** 그림 확대 배율 (1~3) — 비우면 틀을 꽉 채우는 크기 그대로 */
  imageZoom?: number;
}

/** AU(Another Universe) 한 편 — 인물 카드 2장 + 시놉시스. 이 AU 의 로그는 LogMeta.au 로 묶인다 */
export interface AuMeta {
  id: string;
  title: string;
  /** 제목 아래 한 줄 */
  sub: string;
  synopsis: string;
  /** 카트리지 앞면의 표지 그림 */
  cover?: string;
  /** 목록에서 접힌 띠의 색 — 비우면 페어 강조색이 번갈아 칠해진다. colorDark 를 비우면 어두운 화면에서도 color 를 쓴다 */
  color?: string;
  colorDark?: string;
  /** 목록의 띠 위쪽에 노란 경고 동그라미를 붙인다 */
  warn?: boolean;
  profiles: AuProfile[];
  _status?: "hidden";
}

export interface DiaryMeta {
  id: string;
  no: number;
  date: string;
  author: string;
  title: string;
  path: string;
  _status?: "hidden";
}

export interface Comment {
  id: string;
  /** 어느 페어의 글인지 (일기 번호는 페어마다 겹칠 수 있다) */
  pair?: string;
  target: "diary" | "guestbook";
  targetId: string;
  author: string;
  source: "AI" | "사람";
  date: string;
  content: string;
  /** 본문의 각주 번호에 붙는 코멘트면 그 번호 */
  anchor?: number;
  replyTo?: string;
}

export interface GuestEntry {
  id: string;
  who: string;
  date: string;
  /** 작성 시각(ISO) — 같은 날짜끼리 정렬용 */
  at?: string;
  text: string;
  /** 사이트에서 방금 써서 아직 Notion 동기화 전인 글 */
  pending?: boolean;
  _status?: "hidden";
}

export interface Neighbor {
  name: string;
  image: string;
  url: string;
}

export interface LinkRef {
  name: string;
  desc: string;
  url: string;
}

export interface GalleryItem {
  id: string;
  title: string;
  caption: string;
  image: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  videoId?: string;
}

export type Theme = "light" | "dark";
