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
  return new Function('lang', JS.slice(a, b) + '\nreturn { rich: rich, richNotes: richNotes, devBody: devBody };')(lang);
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
  assert.match(PAGE, /devotion-page\.css\?v=18/);
  assert.match(PAGE, /devotion-page\.js\?v=20/);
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
  assert.match(JS, /function groupCards\(g, q, def, only\)/);
  assert.doesNotMatch(JS, /function groupCard\(/);
  assert.match(JS, /<div class="dv-day" data-date="/, '같은 날 칸들은 한 묶음');
  assert.match(JS, /<details class="dv-item is-' \+ kind \+ '" data-key="/, '칸마다 따로 펼친다');
  assert.match(JS, /key = g\.date \+ '\|' \+ kind/, '펼침 상태는 날짜 + 종류로 기억');
  assert.match(JS, /openIds\[k\] = d\.open \? 1 : 0/);
  assert.doesNotMatch(JS, /openIds\[d\.dataset\.date\]/);
  // 한 칸 안에 여러 종류를 쌓던 머리말과 구분선은 없다
  assert.doesNotMatch(JS, /dv-label/);
  assert.doesNotMatch(CSS, /\.dv-part \+ \.dv-part/);
  assert.match(CSS, /\.dv-day \{ display: grid;/);
  assert.match(CSS, /\.dv-kind \{/);
  // 찾을 때는 찾는 말이 든 칸만 펼치고, 올린 뒤에는 방금 적은 칸을 펼친다
  assert.match(JS, /function kindHay\(g, kind\)/);
  assert.match(JS, /kindsWritten\.forEach\(function \(k\) \{ openIds\[shownDate \+ '\|' \+ k\] = 1; \}\)/);
  // 수정 · 삭제 단추는 그 글이 보이는 칸마다
  for (const part of ['postDevotion(p) + ownButtons(p)', 'postNotes(p) + ownButtons(p)', 'postMeeting(p, cardTitle) + ownButtons(p)']) assert.ok(JS.includes(part), part);
});

/** 날짜 칸을 만드는 부분까지 잘라 실행 — 화면(문서) 없이 목록 HTML 만 본다 */
function loadCards(list, { lang = 'ko', filter = 'all', openIds = {} } = {}) {
  const a = JS.indexOf('var I18N = {'), b = JS.indexOf('/* 날짜 칸 끝 */');
  assert.ok(a >= 0 && b > a);
  const api = new Function('L0', 'F0', 'O0', 'D0', JS.slice(a, b) + `
    lang = L0; filter = F0; openIds = O0; data = { devotions: D0, total: D0.length };
    return {
      only: function (kinds, q) { shown = {}; var def = defaultKey(); return groupsOf(data.devotions).map(function (g) { return groupCards(g, (q || '').toLowerCase(), def, kinds); }).join(''); },
      html: function (q) { shown = {}; var def = defaultKey(); return groupsOf(data.devotions).filter(function (g) { return kindsOf(g).length; }).map(function (g) { return groupCards(g, (q || '').toLowerCase(), def); }).join(''); },
      delText: function (parts) { return t('delConfirmAll', parts); }
    };`)(lang, filter, openIds, list);
  const cards = q => [...api.html(q).matchAll(/<details class="dv-item is-(\w+)" data-key="([^"]+)"( open)?>/g)].map(m => m[2] + (m[3] ? '*' : ''));
  return { ...api, cards };
}
const post = o => ({ kind: 'post', title: '', speaker: '', verseRef: '', verseText: '', body: '', notes: '', meeting: '', en: null, auto: null, canEdit: false, canDelete: false, ...o });
const SAMPLE = [
  post({ id: 'a', date: '2026-12-07', title: '어부', speaker: 'Zach', body: '- 요점', notes: '## 일정\n- 12/9 회의\n## 기도제목\n- Gracie', canEdit: true, canDelete: true }),
  post({ id: 'b', date: '2026-12-07', title: '예산 회의', meeting: '## 정한 것\n- 포스터 인쇄' }),
  post({ id: 'c', date: '2026-12-02', title: '감사', body: '- 범사에' }),
  post({ id: 'd', date: '2026-11-25', notes: '## 광고\n- 대청소' }),
];

test('전체 목록: 날짜마다 종류별 칸이 따로 나오고, 처음에는 가장 최근 모임의 디보션만 펼친다', () => {
  const v = loadCards(SAMPLE);
  assert.deepEqual(v.cards(), ['2026-12-07|devotion*', '2026-12-07|notes', '2026-12-07|meeting', '2026-12-02|devotion', '2026-11-25|notes']);
  const html = v.html();
  assert.equal((html.match(/<div class="dv-day" data-date="2026-12-07">/g) || []).length, 1, '같은 날 칸들은 한 묶음');
  assert.match(html, /data-key="2026-12-07\|notes"><summary><span class="dv-date">[^<]+<\/span><span class="dv-title">일정 · 기도제목<\/span><span class="dv-meta"><span class="dv-kind">광고 · 기도제목<\/span>/);
  assert.match(html, /data-key="2026-12-07\|meeting"><summary><span class="dv-date">[^<]+<\/span><span class="dv-title">예산 회의<\/span>/);
  // 수정 · 삭제 단추는 그 글이 보이는 칸마다(글 a 는 디보션 칸과 광고 · 기도제목 칸)
  assert.equal((html.match(/data-edit="a"/g) || []).length, 2);
});

test('탭을 고르면 그 종류의 가장 최근 칸이 펼쳐지고, 직접 여닫은 칸은 그대로 둔다', () => {
  assert.deepEqual(loadCards(SAMPLE, { filter: 'notes' }).cards(), ['2026-12-07|notes*', '2026-11-25|notes']);
  assert.deepEqual(loadCards(SAMPLE, { filter: 'meeting' }).cards(), ['2026-12-07|meeting*']);
  assert.deepEqual(loadCards(SAMPLE, { filter: 'devotion' }).cards(), ['2026-12-07|devotion*', '2026-12-02|devotion']);
  // 직접 닫은 칸(0)은 닫힌 채로, 직접 연 칸(1)은 다른 탭에서도 열린 채로
  assert.deepEqual(loadCards(SAMPLE, { openIds: { '2026-12-07|devotion': 0, '2026-11-25|notes': 1 } }).cards(),
    ['2026-12-07|devotion', '2026-12-07|notes', '2026-12-07|meeting', '2026-12-02|devotion', '2026-11-25|notes*']);
});

test('찾기: 찾는 말이 든 칸만 펼친다(다른 글의 제목 때문에 엉뚱한 칸이 열리지 않는다)', () => {
  const v = loadCards(SAMPLE);
  const open = q => v.cards(q).filter(k => k.endsWith('*') && k.startsWith('2026-12-07'));
  assert.deepEqual(open('회의'), ['2026-12-07|notes*', '2026-12-07|meeting*'], '「예산 회의」 미팅 제목이 디보션 칸을 열지 않는다');
  assert.deepEqual(open('gracie'), ['2026-12-07|notes*']);
  assert.deepEqual(open('어부'), ['2026-12-07|devotion*']);
  assert.deepEqual(open('포스터'), ['2026-12-07|meeting*']);
});

test('삭제: 글 하나에 여러 종류가 함께 있으면 모두 지워진다고 알린다', () => {
  assert.match(loadCards(SAMPLE).delText('디보션, 광고 · 기도제목'), /디보션, 광고 · 기도제목이 함께 들어 있어요\. 지우면 모두 지워져요/);
  assert.match(loadCards(SAMPLE, { lang: 'en' }).delText('Devotion, Announcements · Prayer'), /Deleting removes all of them/);
  assert.match(JS, /confirm\(parts\.length > 1 \? t\('delConfirmAll', parts\.join\(', '\)\) : t\('delConfirm'\)\)/);
});

test('「전체」는 달마다 두 열 — 왼쪽 디보션, 오른쪽 광고 · 기도제목 · 미팅(최신 날짜부터), 좁으면 디보션 먼저 쌓는다', () => {
  const v = loadCards(SAMPLE);
  const keys = h => [...h.matchAll(/data-key="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(keys(v.only(['devotion'])), ['2026-12-07|devotion', '2026-12-02|devotion']);
  assert.deepEqual(keys(v.only(['notes', 'meeting'])), ['2026-12-07|notes', '2026-12-07|meeting', '2026-11-25|notes']);
  // 그 열에 그릴 칸이 없는 날은 빈 묶음을 남기지 않는다
  assert.doesNotMatch(v.only(['meeting']), /data-date="2026-12-02"/);
  // 찾기: 다른 열 칸에 든 말로 이 열 칸이 열리지 않는다(그날 모든 칸을 보고 고른다)
  const opened = (kinds, q) => [...v.only(kinds, q).matchAll(/data-key="(2026-12-07[^"]+)" open/g)].map(m => m[1]);
  assert.deepEqual(opened(['devotion'], '요점'), ['2026-12-07|devotion']);
  assert.deepEqual(opened(['notes', 'meeting'], '요점'), []);
  assert.deepEqual(opened(['devotion'], '포스터'), []);
  assert.deepEqual(opened(['notes', 'meeting'], '포스터'), ['2026-12-07|meeting']);
  // 「전체」일 때만 두 열, 탭을 고르면 한 줄 목록
  assert.match(JS, /if \(filter !== 'all'\) \{ html \+= mo\.groups\.map/);
  assert.match(JS, /'<div class="dv-cols">' \+ col\('is-dev', t\('colDev'\), left\) \+ col\('is-other', t\('colOther'\), right\)/);
  assert.match(JS, /colOther: '광고 · 기도제목 · 미팅'/);
  assert.match(JS, /colOther: 'Announcements · Prayer · Meetings'/);
  // 넓으면 나란히, 좁으면 위아래(디보션이 먼저 — 마크업 순서)
  assert.match(CSS, /\.dv-list \{ container: dvlist \/ inline-size; \}/);
  assert.match(CSS, /@container dvlist \(min-width: 760px\) \{\s*\.dv-cols \{ grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\);/);
  // 올린 뒤 이동: 두 열이면 같은 날 묶음이 둘이라 칸을 data-key 로 찾는다
  assert.match(JS, /document\.querySelector\('\.dv-item\[data-key="' \+ safeDate \+ '\|' \+ k \+ '"\]'\)/);
  const cols = CSS.slice(CSS.indexOf('「전체」 두 열'));
  assert.doesNotMatch(cols, /border-left|inset/);
});

test('올린 디보션의 「01 제목 (구절) — 설명」 줄은 예전 기록처럼 번호 칸으로, 「정리:」는 맺음 칸으로', () => {
  const html = load().devBody('01 기쁘게 여기는 것은 선택 (약 1:2) — 감정이 아니라 선택임.\n02 시련은 반드시 옴 (벧전 4:12, 4:10) — 놀랄 일이 아님.\n  이어지는 줄\n03 지혜를 구하라 — 후히 주심.\n정리: 인내로 통과하면 기쁨이 됨.');
  assert.equal((html.match(/<li>/g) || []).length, 3);
  assert.match(html, /<span class="dv-num">01<\/span><div><p class="dv-ptitle">기쁘게 여기는 것은 선택<\/p><p class="dv-refs">약 1:2<\/p><p class="dv-ptext">감정이 아니라 선택임.<\/p>/);
  assert.match(html, /<p class="dv-refs">벧전 4:12 · 4:10<\/p><p class="dv-ptext">놀랄 일이 아님. 이어지는 줄<\/p>/);
  assert.match(html, /<p class="dv-ptitle">지혜를 구하라<\/p><p class="dv-ptext">후히 주심.<\/p>/, '구절 없는 요점');
  assert.match(html, /<p class="dv-closing">인내로 통과하면 기쁨이 됨.<\/p>$/);
  assert.match(load().devBody('- 01 첫째 — 가\n- 02 둘째 — 나'), /dv-points/, '「- 」로 시작해도');
});

test('번호 요점이 아닌 디보션 본문은 예전처럼 목록', () => {
  assert.doesNotMatch(load().devBody('- 첫 요점\n- 둘째 요점'), /dv-points/);
  assert.doesNotMatch(load().devBody('01 하나뿐인 요점'), /dv-points/);
  assert.equal(load().devBody('- 12/9 이야기'), load().rich('- 12/9 이야기'));
});

test('「## 01 제목」 소제목 꼴 — 다음 줄 구절은 구절 칸, 그다음은 설명', () => {
  const html = load().devBody('## 01 기쁘게 여기는 것은 선택\n야고보서 1:2\n"여기라"는 선택임.\n\n## 02 시련은 반드시 온다\n벧전 4:12 · 벧전 4:10\n놀랄 일이 아님 — 이별, 이사 등.\n\n## 03 인내\n(약 1:3–4, 히 12:2)\n자라게 하려는 것.\n\n## 04 행하라\n듣기만 하면 속임.\n\n정리: 기쁨이 됨.');
  assert.equal((html.match(/<li>/g) || []).length, 4);
  assert.match(html, /<p class="dv-ptitle">기쁘게 여기는 것은 선택<\/p><p class="dv-refs">야고보서 1:2<\/p><p class="dv-ptext">&quot;여기라&quot;는 선택임.<\/p>/);
  assert.match(html, /<p class="dv-refs">벧전 4:12 · 벧전 4:10<\/p><p class="dv-ptext">놀랄 일이 아님 — 이별, 이사 등.<\/p>/);
  assert.match(html, /<p class="dv-refs">약 1:3–4 · 히 12:2<\/p>/);
  assert.match(html, /<p class="dv-ptitle">행하라<\/p><p class="dv-ptext">듣기만 하면 속임.<\/p>/, '구절 줄이 없으면 바로 설명');
  assert.match(html, /<p class="dv-closing">기쁨이 됨.<\/p>$/);
});

test('번호 요점 경계 — 영어 책 이름 숫자 · 요점 뒤 소제목/목록/문단 · 들여 쓴 번호 목록 · 영어 꼴', () => {
  const d = load().devBody, r = load().rich;
  const books = 'Verses:\n1 Corinthians 13:4 love is patient\n2 Corinthians 5:17 new creation';
  assert.equal(d(books), r(books), '「1 Corinthians」 는 요점 번호가 아니다');
  const tail = d('01 A — x\n02 B — y\n\n## 적용\n- 오늘 할 것\n\n마무리 문단 https://wolko.org');
  assert.match(tail, /<p class="dv-ptext">y<\/p><\/div><\/li><\/ol>/, '요점 뒤 내용은 마지막 요점에 붙지 않는다');
  assert.match(tail, /<h5 class="dv-sub">적용<\/h5>/);
  assert.match(tail, /<a [^>]*href="https:\/\/wolko\.org"/);
  const nested = '- 첫째 요점\n  1. 세부 하나\n  2. 세부 둘\n- 둘째 요점\n- 셋째 요점';
  assert.equal(d(nested), r(nested), '들여 쓴 번호 목록은 예전 목록 그대로');
  const en = d('01 Joy is a choice (Jas 1:2) - not a feeling.\n02 Trials will come (1 Pet 4:12, 4:10) - not a surprise.\nIn summary: choose joy.');
  assert.match(en, /<p class="dv-ptitle">Joy is a choice<\/p><p class="dv-refs">Jas 1:2<\/p><p class="dv-ptext">not a feeling.<\/p>/);
  assert.match(en, /<p class="dv-refs">1 Pet 4:12 · 4:10<\/p>/);
  assert.match(en, /<p class="dv-closing">choose joy.<\/p>$/);
  assert.match(d('01 <img src=x onerror=alert(1)> — a\n02 b — <b>c</b>'), /&lt;img src=x onerror=alert[\s\S]*&lt;b&gt;c&lt;\/b&gt;/, '이스케이프');
  assert.match(d('01 A — 링크 https://wolko.org 참고\n02 B — y'), /<p class="dv-ptext">링크 <a /, '요점 설명 안 링크');
});

test('「## 01」 꼴 — 요점 안 여러 문단, 「## 정리」 맺음, 구절 줄 변형, 영어 책 이름 소제목', () => {
  const d = load().devBody, r = load().rich;
  const multi = d('## 01 A\n## 02 B\n약 1:3\n첫 문단.\n\n둘째 문단.\n\n## 03 C\n설명 셋\n\n정리: 끝');
  assert.equal((multi.match(/<li>/g) || []).length, 3, '요점 안 빈 줄은 요점을 끝내지 않는다');
  assert.match(multi, /<p class="dv-ptext">첫 문단.<\/p><p class="dv-ptext">둘째 문단.<\/p>/);
  assert.match(multi, /<p class="dv-closing">끝<\/p>$/);
  const head = d('## 01 선택\n약 1:2\n설명\n## 02 시련\n벧전 4:12\n설명 둘\n## 정리\n기쁨이 됨.');
  assert.match(head, /<p class="dv-ptext">설명 둘<\/p><\/div><\/li><\/ol><p class="dv-closing">기쁨이 됨.<\/p>$/);
  const peter = '## 1 Peter 5:7\n염려를 맡기라\n## 2 Peter 1:3\n경건';
  assert.equal(d(peter), r(peter), '「## 1 Peter」 는 요점이 아니다');
  const refs = s => (/<p class="dv-refs">([^<]*)<\/p>/.exec(d('01 A\n' + s + '\n설명\n02 B — y')) || [])[1];
  assert.equal(refs('요한1서 1:9'), '요한1서 1:9');
  assert.equal(refs('약 1:2, 5'), '약 1:2 · 5');
  assert.equal(refs('Song of Songs 2:1'), 'Song of Songs 2:1');
  assert.equal(refs('약 1:2—4'), '약 1:2—4');
  assert.equal(refs('10:30'), undefined, '책 이름 없는 숫자만은 구절이 아니다');
  const tail = d('01 A — x\n02 B — y\n추가 줄\n\n마무리 문단');
  assert.match(tail, /<p class="dv-ptext">y 추가 줄<\/p><\/div><\/li><\/ol><p/, '마지막 요점 뒤 빈 줄 다음 문단은 요점 밖');
});

test('맺음 앞뒤 순서 · 요점 사이 「결론:」 · 요점 안 목록 · 빈 「## 정리」 · 영어 문장 구절 오인', () => {
  const d = load().devBody;
  const order = d('## 01 A\nx\n## 02 B\n첫 문단.\n\n둘째 문단.\n\n정리: 끝');
  assert.ok(order.indexOf('둘째 문단.') < order.indexOf('dv-closing'), '맺음 앞 글은 맺음 칸 위에');
  const apply = d('01 A — x\n02 B — y\n\n## 적용\n- 할 것\n\n정리: 끝');
  assert.ok(apply.indexOf('적용') < apply.indexOf('dv-closing'));
  const between = d('01 A — x\n02 B — y\n결론: 시련은 온다\n03 C — z');
  assert.equal((between.match(/<li>/g) || []).length, 3, '뒤에 다음 요점이 있으면 맺음이 아니다');
  assert.doesNotMatch(between, /dv-closing/);
  const lists = d('## 01 A\n- 가\n- 나\n## 02 B\n- 다\n- 라');
  assert.equal((lists.match(/<div class="dv-pbody"><ul class="dv-ul">/g) || []).length, 2, '두 요점 모두 안에 목록');
  const emptyClose = d('01 A — x\n02 B — y\n\n## 정리\n- 하나\n- 둘');
  assert.match(emptyClose, /<h5 class="dv-sub">정리<\/h5>/, '맺음 글이 없으면 소제목을 남긴다');
  assert.doesNotMatch(d('01 A\nRead John 3:16\n02 B — y'), /dv-refs/);
  assert.match(d('01 A\n1 John 1:9\n02 B — y'), /<p class="dv-refs">1 John 1:9<\/p>/);
});

test('요점 안 소제목은 소제목으로, 요점 안 링크 · 목록 모양', () => {
  assert.match(load().devBody('01 A\nx\n\n## 적용\n오늘 할 것\n02 B\ny'), /<div class="dv-pbody">[\s\S]*<h5 class="dv-sub">적용<\/h5>/);
  assert.match(CSS, /\.dv-p a, \.dv-ptext a, \.dv-closing a, \.dv-pbody a \{/);
  assert.match(CSS, /\.dv-pbody \.dv-ul \{ list-style: disc; \}/);
});
