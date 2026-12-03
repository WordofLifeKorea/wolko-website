-- 불렛포인트(예배 프레젠테이션 앱) 동기화
-- 곡·예배 순서·미디어 정보는 문서 하나에 한 줄(bp_docs), 지난 판과 겹쳐서 받아들여지지 않은 판은 bp_history,
-- 미디어 파일은 NAS 저장 창구의 조각 객체로 두고 그 목록을 bp_media에 적는다.
-- 설계: wolko-bulletpoint/docs/superpowers/specs/2026-12-03-login-sync-design.md

-- 모든 문서를 통틀어 늘 커지는 번호(seq)를 한 줄로 센다
CREATE TABLE IF NOT EXISTS bp_counter (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  seq INTEGER NOT NULL
);
INSERT OR IGNORE INTO bp_counter (id, seq) VALUES (1, 0);

CREATE TABLE IF NOT EXISTS bp_docs (
  kind TEXT NOT NULL CHECK (kind IN ('song', 'service', 'media')),
  id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  base_seq INTEGER,
  overrode_seq INTEGER,
  updated_at TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_by_name TEXT NOT NULL DEFAULT '',
  deleted INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  write_id TEXT NOT NULL,
  PRIMARY KEY (kind, id)
);
CREATE INDEX IF NOT EXISTS bp_docs_seq ON bp_docs (seq);

CREATE TABLE IF NOT EXISTS bp_history (
  hid INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  seq INTEGER,
  base_seq INTEGER,
  overrode_seq INTEGER,
  updated_at TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_by_name TEXT NOT NULL DEFAULT '',
  deleted INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  write_id TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('replaced', 'conflict')),
  -- 기록에 들어온 때(밀려났거나 받아들여지지 않은 때). 1년 보관은 이 시각으로 센다
  moved_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS bp_history_doc ON bp_history (kind, id, saved_at);
CREATE INDEX IF NOT EXISTS bp_history_moved ON bp_history (moved_at);

CREATE TABLE IF NOT EXISTS bp_media (
  hash TEXT PRIMARY KEY,
  ext TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('video', 'image')),
  size INTEGER NOT NULL,
  part_size INTEGER NOT NULL,
  part_count INTEGER NOT NULL,
  part_keys TEXT NOT NULL,
  complete INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
