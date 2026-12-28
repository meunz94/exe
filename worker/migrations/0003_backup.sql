-- 로그 백업 (채팅 로그 원문). 로그인한 관리자만 읽고 쓴다 — /api/data 로는 나가지 않는다.
CREATE TABLE backup_logs (
  id        TEXT PRIMARY KEY,
  pair      TEXT NOT NULL DEFAULT '',   -- 페어 id. '' = 기타
  name      TEXT NOT NULL,
  char_name TEXT NOT NULL DEFAULT '',   -- 캐릭터 쪽 표시 이름 (비우면 메시지에 적힌 이름)
  user_name TEXT NOT NULL DEFAULT '',   -- 유저 쪽 표시 이름
  count     INTEGER NOT NULL DEFAULT 0, -- 메시지 수
  size      INTEGER NOT NULL DEFAULT 0, -- 글자 수
  created   TEXT NOT NULL,
  updated   TEXT NOT NULL
);

-- 메시지 한 개 = 한 행 (D1 은 한 칸이 2MB 까지라 로그를 통째로 넣을 수 없다)
CREATE TABLE backup_msgs (
  log  TEXT NOT NULL,
  i    INTEGER NOT NULL,                -- 0 부터
  name TEXT NOT NULL DEFAULT '',
  user INTEGER NOT NULL DEFAULT 0,      -- 1 = 유저가 쓴 메시지
  text TEXT NOT NULL,
  PRIMARY KEY (log, i)
) WITHOUT ROWID;
-- 북마크와 읽기 화면 설정은 settings 의 'backup_marks' · 'backup_viewer' 에 JSON 으로 둔다. 원본 파일은 R2 의 backup/<id>/<시각>.jsonl
