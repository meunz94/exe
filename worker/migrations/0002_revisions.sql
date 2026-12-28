-- 저장할 때마다 바로 전 내용을 남긴다 (글마다 최근 20개). 지운 글도 마지막 내용이 여기에 남는다.
CREATE TABLE revisions (
  kind   TEXT NOT NULL,
  pair   TEXT NOT NULL,
  id     TEXT NOT NULL,
  at     TEXT NOT NULL,              -- 이 내용이 밀려난 시각
  status TEXT NOT NULL,
  data   TEXT NOT NULL,
  body   TEXT,
  PRIMARY KEY (kind, pair, id, at)
);
