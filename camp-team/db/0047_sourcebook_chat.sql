-- WOLKO Publisher(월코 소스북) 오른쪽 「Claude 대화」 보내기 횟수 — 한 사람 한 시간 횟수를 센다(functions/lib/sourcebookChat.js).
-- 이 파일을 돌리지 않아도 된다: 표가 없으면 sourcebookChat.js 가 처음 쓸 때 같은 문장으로 만든다. 캠프팀 자료와는 상관없는 표.
CREATE TABLE IF NOT EXISTS sourcebook_chat_runs (id TEXT PRIMARY KEY, createdBy TEXT NOT NULL, createdAt TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS sourcebook_chat_runs_by ON sourcebook_chat_runs (createdBy, createdAt);
