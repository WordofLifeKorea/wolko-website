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
  assert.match(PAGE, /devotion-page\.css\?v=12/);
  assert.match(PAGE, /devotion-page\.js\?v=14/);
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
