-- vance.zip 데이터. 화면이 읽는 모양(src/lib/types.ts)을 data(JSON)에 그대로 담고, 긴 글은 body 에 둔다.

CREATE TABLE pairs (
  id      TEXT PRIMARY KEY,           -- URL 조각 (by, kizu …)
  sort    REAL NOT NULL DEFAULT 0,
  data    TEXT NOT NULL,              -- Pair (슬라이드 포함)
  updated TEXT NOT NULL
);

-- 페어에 딸린 모든 것. kind:
--   subject 인물 · person 주변 인물 · chapter 타임라인 · log · story · diary · gallery · track(플레이리스트)
--   link 외부 링크 · neighbor 이웃 · comment 댓글 · guest 방명록   (뒤 넷은 pair = '')
CREATE TABLE items (
  kind    TEXT NOT NULL,
  pair    TEXT NOT NULL DEFAULT '',
  id      TEXT NOT NULL,
  sort    REAL NOT NULL DEFAULT 0,    -- 목록 순서 (오름차순)
  status  TEXT NOT NULL DEFAULT 'public' CHECK (status IN ('public', 'locked', 'hidden')),
  lock    TEXT,                       -- 잠금 글 비밀번호의 HMAC (원문은 저장하지 않는다)
  data    TEXT NOT NULL,              -- 목록에 실리는 값 (LogMeta, Chapter …)
  body    TEXT,                       -- 본문 md (log · story · diary)
  created TEXT NOT NULL,
  updated TEXT NOT NULL,
  PRIMARY KEY (kind, pair, id)
);
CREATE INDEX items_list ON items (kind, pair, sort);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,             -- 'site' = Site
  value TEXT NOT NULL
);

CREATE TABLE sessions (
  hash    TEXT PRIMARY KEY,           -- 세션 토큰의 SHA-256
  created TEXT NOT NULL,
  expires TEXT NOT NULL
);

-- 로그인·잠금 글 비밀번호 시도 횟수 제한
CREATE TABLE attempts (
  who TEXT NOT NULL,                  -- 종류:IP
  at  INTEGER NOT NULL                -- 초
);
CREATE INDEX attempts_who ON attempts (who, at);
