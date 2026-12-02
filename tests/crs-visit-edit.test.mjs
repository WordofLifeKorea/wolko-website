// CRS 방문 기록: 오늘(한국 시간) 이후 날짜는 받지 않고, 잘못 넣은 기록은 고칠 수 있다(2026-12-02)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/pages/portal/crs/index.astro', import.meta.url), 'utf8');

test('방문 날짜: 입력 칸은 오늘까지만 고를 수 있고, 저장할 때도 오늘 이후 날짜는 막는다', () => {
  assert.match(src, /function todayYmd\(\) \{ return new Date\(Date\.now\(\) \+ 9 \* 3600 \* 1000\)\.toISOString\(\)\.slice\(0, 10\); \}/, '한국 시간 기준 오늘');
  assert.match(src, /<input type="date" id="visitFormDate" class="visit-input" max="\$\{todayYmd\(\)\}">/);
  assert.match(src, /if \(date && date > todayYmd\(\)\) \{/);
  assert.match(src, /오늘보다 늦은 날짜는 고를 수 없어요/);
  const dp = readFileSync(new URL('../public/wolko-datepicker.js', import.meta.url), 'utf8');
  assert.match(dp, /const allowed = \(input, v\) =>/, '공용 달력이 min · max 를 지킨다');
  assert.match(dp, /if \(!forInput \|\| !allowed\(forInput, v\)\) return;/);
});

test('방문 기록 수정: 카드마다 [수정] → 같은 입력 칸에 채워 열고, 저장하면 그 기록을 덮어쓴다(처음 기록한 시각 · 사람은 그대로)', () => {
  assert.match(src, /data-edit-visit="\$\{esc\(v\.key\)\}"/, '키가 있는 기록(예전 기록 제외)에만 수정 단추');
  assert.match(src, /if \(editingVisitKey\) updateVisit\(church, editingVisitKey, \{ date, visitor, purpose, notes \}\);\s*else addVisit\(church, \{ date, visitor, purpose, notes \}\);/);
  assert.match(src, /async function updateVisit\(church, key, visitData\) \{[\s\S]*?const entry = \{ \.\.\.old, \.\.\.visitData, editedAt: Date\.now\(\), editedBy: currentUser\.uid \};[\s\S]*?await set\(ref\(db, `churches\/\$\{church\.id\}\/visits\/\$\{key\}`\), entry\);/);
  assert.match(src, /방문 기록 수정/);
  assert.match(src, /CrsTr\.fill\(entry, CrsTr\.VISIT_FIELDS, old\.tr \|\| null\)/, '바뀐 칸만 다시 번역');
  assert.match(src, /o\.dataset\.oldPurpose = '1'/, '예전 단계 이름의 목적도 고칠 때 지워지지 않는다');
});
