'use strict';
// 「디자인 만들기」 디자인 값 거르기와 책자에 입히기
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/lib/designs');
const { buildBookletHtml } = require('../src/lib/booklet');
const { buildEditionHtml } = require('../src/lib/editionBooklet');
const { patchFn } = require('../src/lib/edits');
const E = require('../src/lib/editions');
const sample = require('./sample-project');
const S = require('./sample-editions');

const spec = (over = {}) => ({
  id: 'dabc-123', name: '가을 들녘', mood: '따뜻한 갈색',
  colors: { main: '#7a3e1d', accent: '#e8a33d', paper: '#f7efe3', ink: '#2a1d14' },
  cover: { layout: 'frame', motif: 'cross', align: 'top' }, type: { title: 'serif', body: 'sans' },
  heading: 'tab', box: 'rule', corner: 'square', ...over,
});

function built(booklet) {
  const p = sample();
  const ed = E.applyPlan(p, 'training', S.trainingPlan, '2026-12-16T00:00:00.000Z');
  E.applyUnit(p, 'training', ed.plannedAt, 0, S.trainingUnit);
  const le = E.applyPlan(p, 'lesson', S.lessonPlan, '2026-12-16T00:00:01.000Z');
  E.applyUnit(p, 'lesson', le.plannedAt, 0, S.lessonUnit);
  p.booklet = { ...p.booklet, ...booklet };
  return p;
}

test('디자인 값: 정해진 낱말과 #rrggbb 색만 남고, 이상한 값은 기본값으로', () => {
  const d = D.normalizeDesign({
    id: 'x"><script>', name: '<b>이름</b>\u0000이 아주아주아주아주아주아주 긴 디자인 이름', mood: 'a\nb',
    colors: { main: 'red; background:url(x)', accent: '#ABC', paper: '#000000', ink: 'url(javascript:1)' },
    cover: { layout: 'solid}body{display:none', motif: 'waves', align: 'nowhere' },
    type: { title: 'comic', body: 'sans' }, heading: 'band', box: ['fill'], corner: 'round',
  });
  assert.equal(d.id, undefined); // id 모양이 아니면 버린다
  assert.equal(d.name.length <= 24, true);
  assert.doesNotMatch(d.name, /[<>\u0000]/);
  assert.equal(d.mood, 'a b');
  assert.equal(d.colors.main, D.fixColors({}).main); // 못 읽는 색은 기본 주색
  assert.equal(d.colors.accent, '#aabbcc');
  assert.ok(D.contrast(d.colors.paper, '#000000') > 12, '검은 바탕은 밝게 고친다');
  for (const v of Object.values(d.colors)) assert.match(v, /^#[0-9a-f]{6}$/);
  assert.deepEqual(d.cover, { layout: 'solid', motif: 'waves', align: 'center' });
  assert.equal(d.type.title, 'sans');
  assert.equal(d.box, 'fill');
  assert.equal(D.normalizeDesign(null), null);
  assert.equal(D.normalizeDesign([]), null);
  assert.equal(D.normalizeDesign('x'), null);
});

test('색 고치기: 흰 글자·바탕 위 글자가 읽히게', () => {
  const c = D.fixColors({ main: '#ffe066', accent: '#ffffff', paper: '#777777', ink: '#bbbbbb' });
  assert.ok(D.contrast(c.main, '#ffffff') >= 4.6);
  assert.ok(D.contrast(c.main, c.paper) >= 4.2);
  assert.ok(D.contrast(c.ink, c.paper) >= 9);
  assert.equal(c.accent, '#ffffff'); // 강조색은 장식이라 그대로
  const v = D.designVars({ ...D.normalizeDesign(spec()), colors: c });
  assert.equal(v['--c2t'], '#ffffff'); // 주색 위에서 안 읽히는 강조색 대신 흰색
  assert.equal(v['--accent'], c.main); // 흰 종이 위에서 안 읽히는 강조색 대신 주색
});

test('책의 디자인: d-<id> 테마일 때만, 클래스는 정해진 낱말만', () => {
  assert.equal(D.bookDesign({ theme: 'wave', design: spec() }), null);
  assert.equal(D.bookDesign({ theme: 'd-BAD ID', design: spec() }), null);
  assert.equal(D.bookDesign({ theme: 'd-dabc-123' }), null);
  const d = D.bookDesign({ theme: 'd-dabc-123', design: spec() });
  assert.equal(d.name, '가을 들녘');
  assert.equal(D.designClasses(d), 'ds ds-cover-frame ds-motif-cross ds-align-top ds-title-serif ds-body-sans ds-head-tab ds-box-rule ds-corner-square');
  assert.match(D.designRootCss(d), /^:root\{(--[a-z0-9-]+:#[0-9a-f]{6};?)+\}$/);
  assert.equal(D.themeKey('dabc-123'), 'd-dabc-123');
  assert.equal(D.isDesignTheme('d-dabc-123'), true);
  assert.equal(D.isDesignTheme('dawn'), false);
});

test('A5 책자: 고른 디자인의 색·클래스·표지 무늬가 들어가고, 기본 테마는 그대로', () => {
  const p = sample();
  p.booklet = { ...p.booklet, theme: 'd-dabc-123', design: spec() };
  const html = buildBookletHtml(p);
  assert.match(html, /<body class="theme-custom ds ds-cover-frame /);
  assert.match(html, /:root\{--c1:#[0-9a-f]{6};/);
  assert.match(html, /<section class="cover">\n<div class="ds-motif" aria-hidden="true">/);
  // 디자인 값이 이상하게 들어와도 책자에는 걸러 낸 것만
  p.booklet.design = spec({ name: '</style><script>alert(1)</script>', colors: { main: '#123456;}</style><script>' }, cover: { layout: '"><script>' } });
  const bad = buildBookletHtml(p);
  assert.doesNotMatch(bad, /<script|alert/);
  assert.match(bad, /ds-cover-solid/);
  // 디자인 테마가 아니면 예전처럼
  p.booklet.theme = 'dawn';
  const plain = buildBookletHtml(p);
  assert.match(plain, /<body class="theme-dawn">/);
  assert.doesNotMatch(plain, /ds-motif|:root\{--c1/);
});

test('두 판 책자: 트레이닝판·공과판 모두 같은 디자인을 입는다', () => {
  const p = built({ theme: 'd-dabc-123', design: spec() });
  for (const [kind, book] of [['training', 'leader'], ['training', 'participant'], ['lesson', 'teacher'], ['lesson', 'student'], ['lesson', 'cards']]) {
    const html = buildEditionHtml(p, kind, book, { onlyBuilt: true });
    assert.match(html, /--c1:#[0-9a-f]{6}/, `${kind}/${book}`);
    assert.match(html, /class="[^"]*\bds ds-cover-frame ds-motif-cross\b/, `${kind}/${book}`);
  }
  assert.match(buildEditionHtml(p, 'lesson', 'teacher', { onlyBuilt: true }), /<div class="ds-motif" aria-hidden="true">/);
  // 기본 테마의 판 색은 그대로 (트레이닝판은 고정 색)
  const q = built({ theme: 'field' });
  assert.match(buildEditionHtml(q, 'training', 'leader'), /--c1:#0F4C5C/);
  assert.doesNotMatch(buildEditionHtml(q, 'lesson', 'teacher'), /ds-motif/);
});

test('책에 입히기: 걸러 낸 사본을 저장하고, 기본 테마로 바꾸면 사본을 지운다', () => {
  const p = sample();
  p.log = [];
  patchFn({ booklet: { theme: 'd-dabc-123', design: spec({ colors: { main: 'nope' }, heading: 'zigzag' }) } })(p);
  assert.equal(p.booklet.theme, 'd-dabc-123');
  assert.equal(p.booklet.design.heading, 'band');
  assert.match(p.booklet.design.colors.main, /^#[0-9a-f]{6}$/);
  assert.equal(p.booklet.design.id, 'dabc-123');
  // 다른 칸(제목)만 고쳐도 디자인은 그대로
  patchFn({ booklet: { title: '새 제목' } })(p);
  assert.equal(p.booklet.design.name, '가을 들녘');
  patchFn({ booklet: { theme: 'ink' } })(p);
  assert.equal(p.booklet.theme, 'ink');
  assert.equal(p.booklet.design, undefined);
});

test('두 판 책 색: 주색 위 번호·카드 꼬리는 --c2t, 흰 종이 위 단계 번호는 --accent', () => {
  const css = require('fs').readFileSync(require('path').join(__dirname, '../src/renderer/edition.css'), 'utf8');
  assert.match(css, /\.ds-head-band:not\(\.book-participant\):not\(\.book-student\) \.u-no, \.ds \.front-c \.c-foot \{ color: var\(--c2t\); \}/);
  assert.match(css, /\.ds:not\(\.book-student\) \.step-h \.n \{ color: var\(--accent\); \}/);
  // 강조색이 주색과 비슷하면 --c2t 는 흰색이 된다
  const d = D.normalizeDesign(spec({ colors: { main: '#1e5aa8', accent: '#3a78c0', paper: '#eef4fb', ink: '#1b2633' } }));
  assert.equal(D.designVars(d)['--c2t'], '#ffffff');
});

test('테마 없이 디자인만 와도 기본 테마 책은 그대로', () => {
  const p = sample();
  p.log = [];
  p.booklet.theme = 'wave';
  patchFn({ booklet: { design: spec() } })(p);
  assert.equal(p.booklet.theme, 'wave');
  assert.equal(D.bookDesign(p.booklet), null);
  assert.match(buildBookletHtml(p), /<body class="theme-wave">/);
});
