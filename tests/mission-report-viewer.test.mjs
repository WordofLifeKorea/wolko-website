// 선교보고 보기 화면 — 넓은 화면의 + / − 는 크기를 조금씩 바꾸지 않고 보기 방식을 바꾼다
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/pages/mission-report/index.astro', import.meta.url), 'utf8');

test('+ = 한 쪽씩 크게, − = 두 쪽 펼쳐 보기', () => {
  assert.match(src, /getElementById\('fb-zoom-in'\)\.addEventListener\('click', function \(\) \{ setDeskSingle\(true\); \}\)/);
  assert.match(src, /getElementById\('fb-zoom-out'\)\.addEventListener\('click', function \(\) \{ setDeskSingle\(false\); \}\)/);
  assert.match(src, /<span class="wl-ko">한 쪽씩 크게 보기<\/span><span class="wl-en">One page, larger<\/span>/);
  assert.match(src, /<span class="wl-ko">두 쪽 펼쳐 보기<\/span><span class="wl-en">Two-page spread<\/span>/);
  assert.doesNotMatch(src, /displayVh = Math\.(min|max)\(displayVh/, '예전의 조금씩 키우기는 없앴다');
});

test('보기 방식을 바꿔도 보던 쪽이 이어진다 (펼침 n = 쪽 2n-1·2n, 표지 0)', () => {
  // setDeskSingle 의 쪽 계산을 그대로 꺼내 확인한다
  const toSingle = (spreadIdx, total) => spreadIdx === 0 ? 0 : Math.min(spreadIdx * 2 - 1, Math.max(total - 1, 0));
  const toSpread = page => Math.floor((page + 1) / 2);
  assert.match(src, /if \(on\) singlePage = spreadIdx === 0 \? 0 : Math\.min\(spreadIdx \* 2 - 1, Math\.max\(allPages\.length - 1, 0\)\);/);
  assert.match(src, /else spreadIdx = Math\.floor\(\(singlePage \+ 1\) \/ 2\);/);
  assert.equal(toSingle(0, 8), 0);
  assert.equal(toSingle(1, 8), 1);   // 2–3쪽 펼침 → 2쪽
  assert.equal(toSingle(3, 8), 5);   // 6–7쪽 → 6쪽
  assert.equal(toSpread(0), 0); assert.equal(toSpread(1), 1); assert.equal(toSpread(2), 1); assert.equal(toSpread(5), 3); assert.equal(toSpread(7), 4);
});

test('한 쪽씩 보기: 넘김 단추·점·쪽 번호가 한 쪽 단위로 움직인다', () => {
  assert.match(src, /deskSingle \? goDesktopSingle\(singlePage - 1\)/);
  assert.match(src, /deskSingle \? goDesktopSingle\(allPages\.length - 1\)/);
  assert.match(src, /if \(deskSingle\) buildDots\(allPages\.length, goDesktopSingle/);
  assert.match(src, /:global\(\.spread-img-single\) \{/);
});

test('한 쪽씩 보기: ↑↓ 는 쪽을 넘기지 않고, 태블릿은 손가락으로 위아래로 넘긴다', () => {
  assert.match(src, /if \(deskSingle && \(e\.key === 'ArrowDown' \|\| e\.key === 'ArrowUp'\)\) \{/);
  assert.match(src, /:global\(#flipbook-container\.fb-single #spread-viewport\) \{ touch-action: pan-y; \}/);
  assert.doesNotMatch(src, /zin\.disabled|zout\.disabled/, '지금 방식 단추는 꺼 두지 않고 눌린 모양(aria-pressed)으로');
});

test('영상 선교보고: 맨 위 영상은 누를 때만 유튜브를 불러온다', () => {
  assert.match(src, /id: '4RT941QL8_0'/);
  const video = src.indexOf('<section class="video-section"'), archive = src.indexOf('{/* Archive — Year / Quarter Grid */}');
  assert.ok(video > 0 && video < archive, '소식지 모음 위에 있다');
  assert.doesNotMatch(src.slice(video, src.indexOf('</section>', video)), /<iframe/, '처음에는 사진만 — iframe 은 누른 뒤에 넣는다');
  assert.match(src, /var box = document\.getElementById\('mrVideo'\);/);
  assert.match(src, /<span class="wl-ko">영상 재생: \{FEATURED_VIDEO\.title_ko\}/);
});
