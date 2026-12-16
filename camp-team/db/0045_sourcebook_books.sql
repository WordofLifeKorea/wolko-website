-- 월코 소스북(번역·책자 데스크톱 프로그램)의 공유 책장. 팀원이 올린 책을 함께 보고 고친다(functions/lib/sourcebookBooks.js).
-- 이 파일을 돌리지 않아도 된다: 표가 없으면 sourcebookBooks.js 가 처음 쓸 때 같은 문장으로 만든다. 캠프팀 자료와는 상관없는 표.
CREATE TABLE IF NOT EXISTS sourcebook_books (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, meta TEXT NOT NULL DEFAULT '{}', body TEXT NOT NULL,
  createdBy TEXT, createdName TEXT, createdAt TEXT, updatedBy TEXT, updatedName TEXT, updatedAt TEXT, deletedBy TEXT, deletedAt TEXT, run TEXT);
CREATE INDEX IF NOT EXISTS sourcebook_books_live ON sourcebook_books (deletedAt, updatedAt);
CREATE TABLE IF NOT EXISTS sourcebook_presence (device TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT, bookId TEXT, at TEXT NOT NULL);
