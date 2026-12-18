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
  cover: { layout: 'column', tone: 'paper', align: 'top' }, type: { title: 'serif', body: 'sans' },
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
    cover: { layout: 'solid}body{display:none', tone: 'neon', align: 'nowhere' },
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
  assert.deepEqual(d.cover, { layout: 'poster', tone: 'color', align: 'bottom' });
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
  assert.equal(D.designClasses(d), 'ds ds-cover-column ds-tone-paper ds-align-top ds-title-serif ds-body-sans ds-head-tab ds-box-rule ds-corner-square');
  assert.match(D.designRootCss(d), /^:root\{(--[a-z0-9-]+:#[0-9a-f]{6};?)+\}$/);
  assert.equal(D.themeKey('dabc-123'), 'd-dabc-123');
  assert.equal(D.isDesignTheme('d-dabc-123'), true);
  assert.equal(D.isDesignTheme('dawn'), false);
});

test('예전 표지 낱말(0.2.18 까지)은 가까운 새 짜임으로, 무늬는 버린다', () => {
  const old = (layout, align = 'center') => D.normalizeDesign(spec({ cover: { layout, motif: 'cross', align } })).cover;
  assert.deepEqual(old('solid'), { layout: 'poster', tone: 'color', align: 'bottom' });
  assert.deepEqual(old('light'), { layout: 'quiet', tone: 'paper', align: 'top' });
  assert.deepEqual(old('split', 'top'), { layout: 'block', tone: 'color', align: 'top' });
  assert.deepEqual(old('frame', 'bottom'), { layout: 'quiet', tone: 'paper', align: 'bottom' });
  assert.deepEqual(old('band'), { layout: 'block', tone: 'paper', align: 'bottom' });
  assert.equal('motif' in D.normalizeDesign(spec()).cover, false);
  assert.match(D.describe(D.normalizeDesign(spec())), /^세로 기둥 표지 · 크림 바탕 · /);
});

test('표지 그림 자리: 큰 숫자 표지는 과 수를, 이상한 수는 비운다', () => {
  assert.equal(D.coverArt(12), '<div class="ds-art" aria-hidden="true"><b class="ds-num">12</b></div>');
  for (const n of [0, -1, 1.5, '12', null, 5000]) assert.match(D.coverArt(n), /<b class="ds-num"><\/b>/);
});

test('긴 표지 제목은 글자를 줄이는 클래스', () => {
  assert.equal(D.titleFit('놓치고 있는 한 조각'), '');
  assert.equal(D.titleFit('하나님의 말씀으로 세워지는 제자의 삶'), ' cv-long');
  assert.equal(D.titleFit('하나님의 말씀으로 세워지는 제자의 삶과 공동체: 열두 번의 만남'), ' cv-xlong');
  assert.equal(D.titleFit('<b>짧은</b> 제목'), '');
  assert.equal(D.titleFit(null), '');
});

test('A5 책자 표지 숫자: 모듈 책은 과만 세고 과에 들지 않은 장은 빼고, 미리보기는 책 전체 수를 받는다', () => {
  const B = require('../src/lib/booklet');
  const MP = require('../src/lib/modulepack');
  const p = sample();
  const chapters = p.sections.filter(s => s.blocks.some(b => b.type !== 'heading' || b.ko || b.src));
  const real = MP.bookletGroups;
  try {
    MP.bookletGroups = () => [{ no: 1, title: '1과', sections: [] }, { loose: true, sections: [chapters[0]] }, { no: 2, title: '2과', sections: [] }];
    assert.equal(B.unitCount(p), 2);
    p.booklet = { ...p.booklet, theme: 'd-dabc-123', design: spec() };
    assert.match(B.buildBookletHtml(p), /<b class="ds-num">2<\/b>/);
    assert.match(B.buildBookletHtml(p, { coverCount: 12 }), /<b class="ds-num">12<\/b>/);
  } finally { MP.bookletGroups = real; }
  assert.equal(B.unitCount(p), chapters.length); // 모듈 책이 아니면 장마다 하나
});

test('A5 책자: 고른 디자인의 색·클래스·표지 그림 자리가 들어가고, 기본 테마는 그대로', () => {
  const p = sample();
  p.booklet = { ...p.booklet, theme: 'd-dabc-123', design: spec() };
  const html = buildBookletHtml(p);
  assert.match(html, /<body class="theme-custom ds ds-cover-column /);
  assert.match(html, /:root\{--c1:#[0-9a-f]{6};/);
  assert.match(html, /<section class="cover">\n<div class="ds-art" aria-hidden="true"><b class="ds-num">\d+<\/b><\/div>/);
  // 디자인 값이 이상하게 들어와도 책자에는 걸러 낸 것만
  p.booklet.design = spec({ name: '</style><script>alert(1)</script>', colors: { main: '#123456;}</style><script>' }, cover: { layout: '"><script>' } });
  const bad = buildBookletHtml(p);
  assert.doesNotMatch(bad, /<script|alert/);
  assert.match(bad, /ds-cover-poster/);
  // 디자인 테마가 아니면 예전처럼
  p.booklet.theme = 'dawn';
  const plain = buildBookletHtml(p);
  assert.match(plain, /<body class="theme-dawn">/);
  assert.doesNotMatch(plain, /ds-art|:root\{--c1/);
});

test('두 판 책자: 트레이닝판·공과판 모두 같은 디자인을 입는다', () => {
  const p = built({ theme: 'd-dabc-123', design: spec() });
  for (const [kind, book] of [['training', 'leader'], ['training', 'participant'], ['lesson', 'teacher'], ['lesson', 'student'], ['lesson', 'cards']]) {
    const html = buildEditionHtml(p, kind, book, { onlyBuilt: true });
    assert.match(html, /--c1:#[0-9a-f]{6}/, `${kind}/${book}`);
    assert.match(html, /class="[^"]*\bds ds-cover-column ds-tone-paper\b/, `${kind}/${book}`);
  }
  // 큰 숫자·세로 기둥 표지에 찍을 과 수 (엮은 과가 아니라 차례의 과 수)
  assert.match(buildEditionHtml(p, 'lesson', 'teacher', { onlyBuilt: true }), new RegExp(`<b class="ds-num">${E.edition(p, 'lesson').units.length}</b>`));
  // 기본 테마의 판 색은 그대로 (트레이닝판은 고정 색)
  const q = built({ theme: 'field' });
  assert.match(buildEditionHtml(q, 'training', 'leader'), /--c1:#0F4C5C/);
  assert.doesNotMatch(buildEditionHtml(q, 'lesson', 'teacher'), /ds-art/);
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
  assert.match(css, /\.ds-head-band:not\(\.book-participant\):not\(\.book-student\):not\(\.book-elementary\) \.u-no, \.ds \.front-c \.c-foot \{ color: var\(--c2t\); \}/);
  assert.match(css, /\.ds:not\(\.book-student\):not\(\.book-elementary\) \.step-h \.n \{ color: var\(--accent\); \}/);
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

test('새 책 작업 지시문: 바탕은 크림 고정, 본문 고딕 하나, 테두리 상자는 위아래 선으로 (예전 저장분도)', () => {
  const old = D.normalizeDesign(spec({ colors: { main: '#1e5aa8', accent: '#f5b83d', paper: '#dff0ff', ink: '#1b2633' }, type: { title: 'serif', body: 'serif' }, box: 'outline' }));
  assert.equal(old.colors.paper, '#f8f4ec');
  assert.equal(D.PAPER, '#f8f4ec');
  assert.equal(old.type.body, 'sans');
  assert.equal(old.type.title, 'serif'); // 제목 글꼴은 그대로 고른다
  assert.equal(old.box, 'rule');
  assert.deepEqual(D.CHOICES.box, ['fill', 'rule']);
  assert.deepEqual(D.CHOICES.body, ['sans']);
  // 밝은 표지는 크림, 상자 바탕은 크림 쪽 위에서도 보이게 주색을 조금 섞은 색
  const v = D.designVars(old);
  assert.equal(v['--ds-paper'], '#f8f4ec');
  assert.notEqual(v['--c3'], '#f8f4ec');
  assert.equal(v['--c3'], v['--soft']);
  assert.ok(D.contrast(v['--c3'], '#f8f4ec') > 1.05 && D.contrast(v['--c3'], '#f8f4ec') < 1.5, v['--c3']);
});

test('두 판 책자 모양: 쪽 바탕 크림(@page), 본문 Pretendard, 카드처럼 둥근 테두리 상자 없음', () => {
  const fs = require('fs'); const path = require('path');
  const dir = path.join(__dirname, '../src/renderer');
  const css = fs.readFileSync(path.join(dir, 'edition.css'), 'utf8');
  assert.match(css, /@page \{ size: 188mm 257mm; margin: 16mm 17mm 18mm; background: #f8f4ec;/);
  assert.match(css, /@page sheet \{[^}]*background: #fff;/);
  // 노트·학생용 밝은 표지도 크림(디자인이 있으면 그 바탕)
  assert.match(css, /\n\.cover-light \{ background: var\(--ds-paper, #f8f4ec\);/);
  // 줄 상자가 이어지는 자리(밑줄 장 머리 아래 목표·성경, 암송 아래 결단, 진행 표 아래 성경)는 윗선을 뺀다
  for (const pair of ['.ds-head-number .u-head + .goalbox', '.ds-head-tab .u-head + .goalbox', '.ds-box-rule.ds-head-number .u-head + .scripture', '.ds-box-rule .memory + .commit', '.ds-box-rule .timeline + .scripture']) {
    assert.ok(css.includes(pair), pair);
  }
  assert.match(css, /\nbody \{ margin: 0; color: var\(--ink\); font-family: 'Pretendard', 'Noto Sans KR'/);
  for (const sel of ['.scripture', '.goalbox', '.discuss, .activity, .tip, .memo-box', '.devotion', '.flow span', '.for-student', '.commit', '.momentum', '.memory', '.intro-steps li', '.u-head']) {
    const rule = css.match(new RegExp(`\\n${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`));
    assert.ok(rule, sel);
    assert.doesNotMatch(rule[1], /border-radius|border: /, `${sel} 은 둥근 모서리·네 변 테두리 없이`);
  }
  assert.doesNotMatch(css, /ds-box-outline|ds-body-serif/);
  const a5 = fs.readFileSync(path.join(dir, 'booklet.css'), 'utf8');
  assert.match(a5, /\.ds-body-sans \{ font-family: 'Pretendard', 'Noto Sans KR'/);
  assert.doesNotMatch(a5, /ds-box-outline/);
  // 글꼴 파일이 앱 안에 있고 CSS 가 가리키는 파일이 모두 있다
  const fontDir = path.join(dir, 'fonts', 'pretendard');
  const fcss = fs.readFileSync(path.join(fontDir, 'pretendard.css'), 'utf8');
  const files = [...fcss.matchAll(/url\(\.\/([^)]+)\)/g)].map(m => m[1]);
  assert.deepEqual(files.length, 6);
  for (const f of files) assert.ok(fs.statSync(path.join(fontDir, f)).size > 500000, f);
  assert.ok(fs.existsSync(path.join(fontDir, 'LICENSE.txt')));
  assert.match(fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8'), /'fonts', 'pretendard', 'pretendard\.css'/);
});

test('두 판 책자 기본 테마: 상자 바탕이 크림 쪽 위에서도 보이고, 디자인과 같은 계산', () => {
  const { palette, PALETTES } = require('../src/lib/editionBooklet');
  for (const theme of Object.keys(PALETTES)) {
    for (const kind of ['training', 'lesson']) {
      const p = palette(kind, theme, null);
      const c = D.contrast(p.c3, D.PAPER);
      assert.ok(c >= 1.08 && c < 1.6, `${kind}/${theme} ${p.c3} 대비 ${c.toFixed(3)}`);
      assert.ok(D.contrast(p.ink, p.c3) >= 9, `${kind}/${theme} 상자 안 글자`);
    }
  }
  const d = D.normalizeDesign(spec());
  assert.equal(palette('lesson', 'wave', d).c3, D.designVars(d)['--c3']);
});

test('표지 그림: 설명·그린 때는 걸러 남기고, 그림 주소는 받아 둔 파일·JPEG 만 표지에 깐다', () => {
  const d = D.normalizeDesign({ name: '새벽', art: '  A quiet <b>dawn</b> field\n with one tree  ', artAt: '2026-12-19T01:02:03.456Z' });
  assert.equal(d.art, 'A quiet  b dawn /b  field with one tree'.replace(/\s+/g, ' '));
  assert.equal(d.artAt, '2026-12-19T01:02:03.456Z');
  assert.equal(D.normalizeDesign({ art: 'x'.repeat(900) }).art.length, 700);
  assert.equal(D.normalizeDesign({ artAt: 'yesterday' }).artAt, undefined);
  assert.equal(D.normalizeDesign({}).art, undefined);
  const ok = 'file:///Users/me/Library/Application%20Support/WOLKO/design-art/dabc-1.jpg';
  assert.match(D.coverArt(12, ok), /^<img class="ds-photo" src="file:\/\/\/Users\/me\/Library\/Application%20Support\/WOLKO\/design-art\/dabc-1\.jpg" alt=""><i class="ds-scrim"/);
  assert.match(D.coverArt(12, 'data:image/jpeg;base64,AAAA'), /class="ds-photo"/);
  for (const bad of ['javascript:alert(1)', 'file:///a" onerror="x', 'https://evil.example/a.jpg', 'data:image/svg+xml;base64,AAAA', 'file:///a b.jpg', null]) {
    assert.doesNotMatch(D.coverArt(12, bad), /ds-photo/, String(bad));
  }
});

test('표지 그림 주소를 받으면 A5 책자와 두 판 책 표지에 깐다 (디자인이 없으면 넣지 않는다)', () => {
  const photo = 'file:///tmp/design-art/dabc-123.jpg';
  const p = sample();
  assert.doesNotMatch(buildBookletHtml(p, { coverPhoto: photo }), /ds-photo/);
  p.booklet = { ...p.booklet, theme: 'd-dabc-123', design: spec() };
  assert.match(buildBookletHtml(p, { coverPhoto: photo }), /<section class="cover">\n<img class="ds-photo" src="file:\/\/\/tmp\/design-art\/dabc-123\.jpg" alt="">/);
  assert.doesNotMatch(buildBookletHtml(p), /ds-photo/);
  const q = built({ theme: 'd-dabc-123', design: spec() });
  for (const [kind, book] of [['training', 'leader'], ['lesson', 'student']]) {
    assert.match(buildEditionHtml(q, kind, book, { onlyBuilt: true, coverPhoto: photo }), /<section class="cover [^"]*"><img class="ds-photo" src="file:\/\/\/tmp/, `${kind}/${book}`);
  }
});
