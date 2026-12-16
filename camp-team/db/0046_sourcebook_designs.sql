-- WOLKO Publisher(월코 소스북) 「디자인 만들기」로 Claude 가 만든 책 디자인 시안. 팀원 누구나 다시 쓴다(functions/lib/sourcebookDesigns.js).
-- 이 파일을 돌리지 않아도 된다: 표가 없으면 sourcebookDesigns.js 가 처음 쓸 때 같은 문장으로 만든다. 캠프팀 자료와는 상관없는 표.
CREATE TABLE IF NOT EXISTS sourcebook_designs (id TEXT PRIMARY KEY, batch TEXT NOT NULL, spec TEXT NOT NULL,
  bookId TEXT, bookTitle TEXT, hint TEXT, createdBy TEXT, createdName TEXT, createdAt TEXT NOT NULL, deletedBy TEXT, deletedAt TEXT);
CREATE INDEX IF NOT EXISTS sourcebook_designs_live ON sourcebook_designs (deletedAt, createdAt);
CREATE INDEX IF NOT EXISTS sourcebook_designs_by ON sourcebook_designs (createdBy, createdAt);
-- 만들기 시도 (Claude 를 부르기 전에 적어 한 사람 한 시간 횟수를 센다)
CREATE TABLE IF NOT EXISTS sourcebook_design_runs (id TEXT PRIMARY KEY, createdBy TEXT NOT NULL, createdAt TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS sourcebook_design_runs_by ON sourcebook_design_runs (createdBy, createdAt);
