-- 사무실 공용 대시보드(/dashboard)의 "바뀜 도장". 주방 보조 · 차량 운행이 바뀔 때마다 rev 가 1씩 오르고,
-- 화면은 15초마다 이 한 줄만 읽어 바뀌었을 때만 전체를 다시 받는다(functions/lib/boardRev.js).
-- 이 파일을 돌리지 않아도 된다: 표가 없으면 boardRev.js 가 처음 올릴 때 같은 문장으로 만든다. 캠프팀 자료와는 상관없는 한 줄짜리 표.
CREATE TABLE IF NOT EXISTS board_rev (id INTEGER PRIMARY KEY, rev INTEGER NOT NULL, at TEXT);
