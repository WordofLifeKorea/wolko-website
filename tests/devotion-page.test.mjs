// 디보션 · 모임 기록 페이지 화면 (public/devotion-page.js · .css, src/pages/portal/devotion/index.astro)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRAYER_HEADING, SUB_RE } from '../functions/lib/meetingNotes.js';

const JS = readFileSync(new URL('../public/devotion-page.js', import.meta.url), 'utf8');
const CSS = readFileSync(new URL('../public/devotion-page.css', import.meta.url), 'utf8');
const PAGE = readFileSync(new URL('../src/pages/portal/devotion/index.astro', import.meta.url), 'utf8');
/** esc · linkify · rich · richNotes 만 잘라 실행 */
function load(lang = 'ko') {
  const a = JS.indexOf('function esc(v)'), b = JS.indexOf('/* 광고 · 기도제목 칸 끝 */');
  assert.ok(a >= 0 && b > a);
  return new Function('lang', JS.slice(a, b) + '\nreturn { rich: rich, richNotes: richNotes };')(lang);
}

test('광고 · 기도제목은 소제목마다 칸, 기도 소제목은 is-prayer, 일정 날짜는 굵게', () => {
  const html = load().richNotes('첫 줄\n## 일정\n- 12/9(화) 회의\n- 12월 10일 수련회\n## 기도제목\n- 건강\n- 평안');
  assert.match(html, /^<div class="dv-secs">/);
  assert.equal((html.match(/<section class="dv-sec">/g) || []).length, 2, '소제목 없는 첫 줄도 칸 하나');
  assert.equal((html.match(/<section class="dv-sec is-prayer">/g) || []).length, 1);
  assert.match(html, /<h5 class="dv-sec-h">일정<\/h5>/);
  assert.match(html, /<b class="dv-when">12\/9\(화\)<\/b> 회의/);
  assert.match(html, /<b class="dv-when">12월 10일<\/b> 수련회/);
});

test('디보션 본문(rich)은 칸으로 나누지 않고 날짜도 굵게 하지 않는다', () => {
  const html = load().rich('## 요점\n- 12/9 이야기');
  assert.doesNotMatch(html, /dv-sec|dv-when/);
});

test('다른 언어 상자에서는 잘 알려진 소제목을 화면 언어로', () => {
  assert.match(load('en').richNotes('## 기도제목\n- 건강', true), /<h5 class="dv-sec-h">Prayer<\/h5>/);
  assert.match(load('ko').richNotes('## Schedule\n- a', true), /<h5 class="dv-sec-h">일정<\/h5>/);
  assert.match(load('en').richNotes('## 기도제목\n- 건강'), /<h5 class="dv-sec-h">기도제목<\/h5>/, '바꾸라고 할 때만');
});

test('기도 소제목 규칙이 서버(meetingNotes.js)와 같다', () => {
  assert.ok(JS.includes('/' + PRAYER_HEADING.source + '/' + PRAYER_HEADING.flags), PRAYER_HEADING.toString());
  assert.ok(JS.includes('var SUB_RE = /' + SUB_RE.source + '/;'), '화면과 서버의 소제목 규칙이 같다');
});

test('한/영: 다른 언어 상자 · 자동 번역 표시 · 번역 중 · 첫 화면 반영 실패 안내 · 양식 안내', () => {
  for (const k of ['dv-other-lang', 'dv-auto', 'trPending', 'sync.error', 'trHint']) assert.ok(JS.includes(k), k);
  assert.ok(JS.includes('한쪽 언어만 고치면 다른 언어는 저장할 때 자동으로 다시 번역돼요.'));
  assert.ok(JS.includes('If you edit only one language, the other is re-translated automatically when you save.'));
  assert.match(PAGE, /data-t="trHint"/);
  assert.match(PAGE, /id="syncNote"/);
});

test('불러오는 버전 · 디자인 규칙 · 칸 제목 글꼴', () => {
  assert.match(PAGE, /devotion-page\.css\?v=16/);
  assert.match(PAGE, /devotion-page\.js\?v=17/);
  assert.doesNotMatch(CSS, /border-left\s*:/);
  assert.doesNotMatch(CSS, /inset/);
  assert.match(CSS, /@container/);
  assert.match(CSS, /GmarketSansBold\.woff/);
  assert.match(CSS, /\.dv-sec-h\s*\{[^}]*GmarketSans/);
});

test('줄 바꿈: 괄호는 앞뒤 글자와 붙여 두고(U+2060), 한글은 띄어쓰기에서만 · 짧은 마지막 줄 피하기', () => {
  const js = readFileSync(new URL('../public/devotion-page.js', import.meta.url), 'utf8');
  const glue = new Function(js.slice(js.indexOf("  var WJ = '"), js.indexOf('  /** 정리한 글 — ')) + '; return glue;')();
  const W = '⁠';
  assert.equal(glue('금(12/3–12/4)에'), `금${W}(${W}12/3–12/4${W})${W}에`, '닫는 괄호 뒤 「에」가 혼자 내려가지 않는다');
  assert.equal(glue('파티 (저녁: 준비)'), `파티 (${W}저녁: 준비${W})`, '여는 괄호 뒤에서 갈리지 않는다(앞 띄어쓰기에서는 나눌 수 있다)');
  assert.equal(glue('<a href="https://x.org/a(b)">https://x.org/a(b)</a> (c)'), `<a href="https://x.org/a(b)">https://x.org/a(b)</a> (${W}c${W})`, '태그 · 링크 글자는 그대로');
  assert.equal(glue('「광고」에 올림'), `${W}「${W}광고${W}」${W}에 올림`.slice(1), '「」 도 같은 규칙');
  assert.match(js, /\(\/\^\\S\/\.test\(rest\) \? WJ : ''\)/, '「12/9(화)에」 — 굵은 날짜 뒤 글자도 붙인다');
  assert.match(js, /addEventListener\('copy'/, '복사할 때는 U+2060 을 뺀다');
  assert.match(CSS, /\.dv-wrap \.dv-body \{[^}]*word-break: keep-all;[^}]*text-wrap: pretty;/);
});

test('미팅 기록: 정한 것은 넓은 강조 칸, 일정은 「날짜 | 내용」 줄, 할 일 담당은 이름표', () => {
  const src = /(var WD = [^\n]+\n\s*var WHEN_LEAD = new RegExp\([\s\S]+?'i'\);)/.exec(JS);
  assert.ok(src, 'WHEN_LEAD 가 있어야 한다');
  const WHEN = new Function(src[1] + ' return WHEN_LEAD;')();
  for (const [line, d] of [['1/4–1/8 겨울 캠프 훈련', '1/4–1/8'], ['1/8–1/15(?) 필리핀 팀', '1/8–1/15(?)'], ['4/15(목) 봄날의 동행', '4/15(목)'],
    ['8월 말 제주 수련회', '8월 말'], ['11/15–11/17 LCM 서밋', '11/15–11/17'], ['Late Aug All-staff retreat', 'Late Aug'], ['12/8: 성탄 파티', '12/8'],
    ['12/9 (화) 캠프', '12/9 (화)'], ['12월 9일–12월 11일 캠프', '12월 9일–12월 11일'], ['12월 9–11일 캠프', '12월 9–11일'], ['8월 초순 수련회', '8월 초순'],
    ['11/4(Thurs) Night of Thanks', '11/4(Thurs)'], ['End of Aug retreat', 'End of Aug'], ['Dec 9 party', 'Dec 9'], ['11/15(월)–11/17(수) LCM 서밋', '11/15(월)–11/17(수)']]) {
    assert.equal(WHEN.exec(line)?.[1], d, line);
  }
  for (const line of ['유니티 캠프는 3교회입니다', '12명 확정', '1/4']) assert.equal(WHEN.exec(line), null, line);
  assert.match(JS, /KEY_HEAD = \/\^\(\?:정한/);
  assert.match(JS, /richNotes\(P\(p, 'meeting'\), false, true\)/);
  assert.match(CSS, /\.dv-secs\.is-meeting \.dv-sec\.is-key, \.dv-secs\.is-meeting \.dv-sec\.is-timeline \{ grid-column: 1 \/ -1; \}/);
  assert.match(CSS, /\.dv-tl li \{ display: grid;/);
  assert.match(CSS, /\.dv-who \{/);
  assert.doesNotMatch(CSS.slice(CSS.indexOf('미팅 기록: 한눈에')), /border-left|inset/);
});

test('넓은 PC 화면: 페이지 폭을 넓히고, 미팅 일정은 한 줄 전체에 두 단, 디보션은 한 폭으로 묶는다', () => {
  const wide = CSS.slice(CSS.indexOf('넓은 PC 화면'));
  assert.match(wide, /@media \(min-width: 1320px\) \{\s*\.dv-wrap \{ --wl-page-max: 1200px; \}\s*\.dv-part\.is-dev \{ max-width: 820px; \}/);
  assert.match(wide, /\.dv-secs\.is-meeting \.dv-tl \{ display: block; columns: 2;/);
  assert.doesNotMatch(wide, /is-timeline \{ grid-column: auto/, '일정은 넓은 화면에서도 한 줄 전체');
  assert.match(JS, /dv-part is-dev/);
});

test('날짜마다 디보션 · 광고 · 기도제목 · 미팅을 따로 펼치는 칸으로 둔다(한 칸에 이어 붙이지 않는다)', () => {
  assert.match(JS, /function groupCards\(g, q\)/);
  assert.doesNotMatch(JS, /function groupCard\(/);
  assert.match(JS, /<div class="dv-day" data-date="/, '같은 날 칸들은 한 묶음');
  assert.match(JS, /<details class="dv-item is-' \+ kind \+ '" data-key="/, '칸마다 따로 펼친다');
  assert.match(JS, /key = g\.date \+ '\|' \+ kind/, '펼침 상태는 날짜 + 종류로 기억');
  assert.match(JS, /openIds\[d\.dataset\.key\] = 1/);
  assert.doesNotMatch(JS, /openIds\[d\.dataset\.date\]/);
  // 한 칸 안에 여러 종류를 쌓던 머리말과 구분선은 없다
  assert.doesNotMatch(JS, /dv-label/);
  assert.doesNotMatch(CSS, /\.dv-part \+ \.dv-part/);
  assert.match(CSS, /\.dv-day \{ display: grid;/);
  assert.match(CSS, /\.dv-kind \{/);
  // 찾을 때는 찾는 말이 든 칸만 펼치고, 올린 뒤에는 방금 적은 칸을 펼친다
  assert.match(JS, /function kindHay\(g, kind\)/);
  assert.match(JS, /openIds\[shownDate \+ '\|notes'\] = 1/);
  // 수정 · 삭제 단추는 그 글이 보이는 칸마다
  for (const part of ['postDevotion(p) + ownButtons(p)', 'postNotes(p) + ownButtons(p)', 'postMeeting(p, cardTitle) + ownButtons(p)']) assert.ok(JS.includes(part), part);
});
