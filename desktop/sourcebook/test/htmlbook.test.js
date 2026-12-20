'use strict';
// WOLKO 책 HTML 규약 v1: 리소스 개발 프로젝트가 NAS 에 올리는 HTML 책 폴더를 앱이 그대로 읽고, data-id 단위로 고친다
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const H = require('../src/lib/htmlbook');
const EN = require('../src/lib/editednas');
const FD = require('../src/lib/findesign');

const DIR = path.join(__dirname, 'fixtures', 'htmlbook', 'html');
const read = (n) => { try { return fs.readFileSync(path.join(DIR, ...n.split('/')), 'utf8'); } catch { return null; } };
function open() {
  const book = H.parseBook(read('book.json'));
  const outputs = book.editions.map(e => ({ e, raw: read(e.file) })).filter(x => x.raw != null)
    .map(({ e, raw }) => ({ name: e.id, label: e.label, html: H.inlineCss(H.stripScripts(raw), read) }));
  return { book, outputs, units: H.unitsOf(outputs) };
}

test('book.json: 판은 12주 → 4주, 교사·초등·중고등 차례로. 꼴이 틀리면 알린다', () => {
  const b = H.parseBook(read('book.json'));
  assert.equal(b.title, '견본 공과책');
  assert.deepEqual(b.editions.map(e => e.id), ['12w-teacher', '12w-elementary', '12w-youth', '4w-teacher']);
  assert.throws(() => H.parseBook('{"format":"x"}'), /format/);
  assert.throws(() => H.parseBook('nope'), /JSON/);
  assert.throws(() => H.parseBook(JSON.stringify({ format: H.FORMAT, editions: [{ id: 'a', file: '../x.html' }] })), /판/);
});

test('판 HTML: 스크립트·on 속성은 빼고, style.css 는 안에 넣어 디자인 색 변수를 찾는다', () => {
  const { outputs } = open();
  assert.equal(outputs.length, 3); // 없는 판 파일은 건너뛴다
  const h = outputs[0].html;
  assert.ok(!/<script/i.test(h) && !/onclick/i.test(h));
  assert.match(h, /<style data-from="style.css">/);
  const pal = FD.templatePalette(h);
  const rgb = (c) => [c.r, c.g, c.b];
  assert.deepEqual(rgb(pal.main), [0x0f, 0x4c, 0x5c]);
  assert.deepEqual(rgb(pal.accent), [0xe0, 0xa5, 0x26]);
  assert.deepEqual(H.lessonsOf(h), [{ no: 1, title: '하나님의 부르심', unit: '' }, { no: 2, title: '함께 걷기', unit: '' }]);
});

test('글 토막: 같은 id 같은 글은 한 토막(모든 판), 판마다 글이 다르면 「판/id」 열쇠로 따로', () => {
  const { units } = open();
  const intro = units.filter(u => u.id === 'l1-p1-intro');
  assert.equal(intro.length, 2);
  assert.deepEqual(intro[0], { ...intro[0], key: 'l1-p1-intro', eds: ['12w-teacher', '4w-teacher'] });
  assert.equal(intro[1].key, '12w-elementary/l1-p1-intro');
  const title = units.find(u => u.id === 'book-title');
  assert.deepEqual(title.eds, ['12w-teacher', '12w-elementary', '4w-teacher']);
  const box = units.find(u => u.id === 'l2-box');
  assert.equal(box.t, '안쪽 글 끝'); // 안에 같은 이름 태그(div)가 겹쳐도 짝을 맞춘다
  assert.equal(units.find(u => u.id === 'l1-key').html, '핵심 구절: <b>요한복음 3:16</b>');
});

test('고친 글 얹기: 같은 id 는 모든 판에, 판별 열쇠는 그 판에만', () => {
  const { outputs, units } = open();
  const ids = { 'book-title': '새 제목', '12w-elementary/l1-p1-intro': '친구들, 반가워요!' };
  const [t12, el12, t4] = outputs.map(o => H.applyIds(o.html, ids, o.name, units));
  for (const h of [t12, el12, t4]) assert.match(h, /data-id="book-title">새 제목</);
  assert.match(el12, /친구들, 반가워요!/);
  assert.match(t12, /교사는 이 과에서/);
  assert.ok(!/친구들, 반가워요!/.test(t4));
});

test('sanitize: 허용한 인라인 태그만, 줄바꿈은 <br>, 나머지는 글자로', () => {
  assert.equal(H.sanitize('가 <b>나</b>\n다'), '가 <b>나</b><br>다');
  assert.equal(H.sanitize('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(H.sanitize('<span class="hl" style="x">a</span>'), '<span class="hl">a</span>');
  assert.equal(H.sanitize('1 < 2 & 3'), '1 &lt; 2 &amp; 3');
  assert.equal(H.textOf(H.sanitize('A&amp;B')), 'A&B');
});

test('withVars: 재단 여백 같은 변수만, url 은 받지 않는다', () => {
  assert.match(H.withVars('<head></head>', { '--bleed': '3mm' }), /<style data-wolko-vars>:root\{--bleed:3mm\}<\/style><\/head>/);
  assert.equal(H.withVars('<head></head>', { '--x': 'url(http://e)' }), '<head></head>');
  assert.equal(H.withVars('<head></head>', { 'color': 'red' }), '<head></head>');
});

test('앱 수정본: 고친 곳.md 와 고친 글.json { 열쇠: 조각 }', () => {
  const { units } = open();
  const ids = { 'book-title': '새 제목', 'gone-id': '<b>없는</b> 글' };
  const files = EN.htmlFiles({ title: '견본 공과책', folder: 'Sample/견본 공과책', when: '오늘', units, ids });
  assert.deepEqual(files.map(f => f.name), ['고친 곳.md', '고친 글.json']);
  assert.match(files[0].text, /## 고친 곳 1개/);
  assert.match(files[0].text, /data-id="book-title"/);
  assert.match(files[0].text, /자리를 못 찾은 고침 1개/);
  assert.match(files[0].text, /NAS 원본\(html\/\)/);
  assert.deepEqual(JSON.parse(files[1].text), ids);
  const empty = EN.htmlFiles({ title: 'x', folder: 'y', when: 'z', units, ids: {} });
  assert.deepEqual(empty.map(f => f.name), ['고친 곳.md']);
});

test('결정 필요(data-review): 사유와 data-id, 빈 값은 「결정 필요」, 주석·스크립트 안은 빼고', () => {
  const { outputs } = open();
  assert.deepEqual(H.reviewsOf(outputs[0].html), [{ reason: '강조색: 금색과 주황 중 결정 필요', id: 'l1-key' }]);
  assert.deepEqual(H.reviewsOf('<div data-review>a</div><!-- <p data-review="x"> --><img data-review="그림 &amp; 위치" data-slot="a">'),
    [{ reason: '결정 필요', id: '' }, { reason: '그림 & 위치', id: '' }]);
  assert.deepEqual(H.reviewsOf('<p data-reviewer="x">'), []);
  assert.equal(H.reviewReason('결정 필요: 요 4장 겹침'), '요 4장 겹침');
  assert.equal(H.reviewReason('결정필요 : 강조색'), '강조색');
  assert.equal(H.reviewReason('결정 필요'), '결정 필요');
  assert.deepEqual(H.reviewsOf('<p data-review class="k" data-id="q">'), [{ reason: '결정 필요', id: 'q' }]);
});

test('표지 그림: 첫 쪽 위에 얹고 색 변수를 읽는다', () => {
  const html = '<html><head><style>:root{--main: #0F4C5C; --accent:#2E8B57}</style></head><body><section class="page right"><div class="tp">제목</div></section><section class="page left">둘</section></body></html>';
  const out = H.withCover(html, 'file:///c/x.img');
  assert.match(out, /<section class="page right wolko-has-cover"><figure class="wolko-cover-art" data-slot="cover-art"><img src="file:\/\/\/c\/x.img" alt=""><\/figure><div class="tp">/);
  assert.equal((out.match(/wolko-has-cover"/g) || []).length, 1); // 첫 쪽에만
  assert.match(out, /<style data-wolko-cover>[\s\S]*<\/style><\/head>/);
  assert.equal(H.withCover(html, 'https://x/y.png'), html); // 바깥 주소는 넣지 않는다
  assert.equal(H.withCover(html, 'javascript:alert(1)'), html);
  assert.equal(H.cssVar(html, '--main'), '#0F4C5C');
  assert.equal(H.cssVar(html, '--paper'), '');
  const whole = H.withCover(html, 'file:///c/x.img', { full: true }); // 책 폴더의 완성 표지는 첫 쪽 전체
  assert.match(whole, /<section class="page right wolko-full-cover"><figure class="wolko-cover-art"/);
  assert.match(whole, /wolko-full-cover>\.wolko-cover-art\{position:absolute;inset:0/);
  assert.doesNotMatch(whole, /0\.44/);
});

test('책 폴더의 표지 그림: book.json cover 먼저, 없으면 images/cover.*', () => {
  const b = H.parseBook(JSON.stringify({ format: 'wolko-book/1', cover: 'images/표지.png', editions: [{ id: '12w-youth', file: 'a.html' }] }));
  assert.equal(b.cover, 'images/표지.png');
  assert.equal(H.parseBook(JSON.stringify({ format: 'wolko-book/1', cover: '../x.png', editions: [{ id: 'a', file: 'a.html' }] })).cover, '');
  const has = (set) => (p) => set.includes(p);
  assert.equal(H.bookCoverPath(b, has(['images/표지.png', 'images/cover.png'])), 'images/표지.png');
  assert.equal(H.bookCoverPath(b, has(['images/cover.jpg'])), 'images/cover.jpg'); // 적힌 그림이 없으면 기본 이름
  assert.equal(H.bookCoverPath(null, has([])), '');
});

test('NAS book.json 이 바뀌면 책장 책의 제목·판 목록을 고칠 것을 알려 준다', () => {
  const book = H.parseBook(JSON.stringify({ format: 'wolko-book/1', title: '한걸음 더', editions: [{ id: '12w-teacher', label: '12주 교사용', file: 'a.html' }, { id: '4w-teacher', label: '4주 교사용', file: 'b.html' }] }));
  const p = { title: '앞으로 나아가라', titleKo: '앞으로 나아가라', booklet: { title: '앞으로 나아가라', subtitle: '', series: '' }, finished: { editions: ['12주 교사용'] } };
  const f = H.bookFacts(book, p);
  assert.equal(f.title, '한걸음 더');
  assert.deepEqual(f.editions, ['12주 교사용', '4주 교사용']);
  assert.equal(f.editionsChanged, true);
  const same = { title: '한걸음 더', titleKo: '한걸음 더', booklet: { title: '한걸음 더', subtitle: '', series: '' }, finished: { editions: ['12주 교사용', '4주 교사용'] } };
  assert.equal(H.bookFacts(book, same), null); // 같으면 고칠 것 없음
  const renamedOnly = H.bookFacts(book, { ...same, title: '옛 이름', titleKo: '옛 이름' });
  assert.equal(renamedOnly.editionsChanged, false); // 제목만 바뀌면 판 HTML 은 받지 않는다
  const untitled = H.parseBook(JSON.stringify({ format: 'wolko-book/1', editions: [{ id: '12w-teacher', label: '12주 교사용', file: 'a.html' }, { id: '4w-teacher', label: '4주 교사용', file: 'b.html' }] }));
  assert.equal(H.bookFacts(untitled, same), null); // book.json 에 제목이 없으면 책장 제목 그대로
  assert.equal(H.bookFacts(untitled, { ...same, booklet: { title: '앱에서 고친 제목', subtitle: '', series: '' } }), null);
});

test('고친 부분을 다른 판·다른 책의 글에 얹는다', () => {
  assert.deepEqual(H.changeSpan('복음은 좋은 뉴스입니다.', '복음은 좋은 소식입니다.'), { old: '뉴스', neu: '소식' });
  assert.deepEqual(H.changeSpan('서로 사랑하세요', '서로 사람하세요'), { old: '사랑하세요', neu: '사람하세요' }); // 한 글자면 낱말까지
  assert.equal(H.changeSpan('하나님', '하나님은'), null); // 넣기만 하면 찾을 말이 없다
  assert.equal(H.rippleText('우리에게 온 좋은 뉴스예요.', '복음은 좋은 뉴스입니다.', '복음은 좋은 소식입니다.'), '우리에게 온 좋은 소식예요.');
  assert.equal(H.rippleText('복음은 좋은 뉴스입니다.', '복음은 좋은 뉴스입니다.', '복음은 좋은 소식입니다.'), '복음은 좋은 소식입니다.');
  assert.equal(H.rippleText('하나님은 사랑이에요.', '복음은 좋은 뉴스입니다.', '복음은 좋은 소식입니다.'), null);
  assert.equal(H.rippleText('하나님', '하나님', '하나님은'), '하나님은'); // 글 전체가 같으면 넣기만 한 고침도
  assert.ok(H.likeness('복음은 좋은 뉴스입니다', '복음은 우리에게 좋은 뉴스예요') > H.likeness('복음은 좋은 뉴스입니다', '오늘 말씀은 창세기'));
});
