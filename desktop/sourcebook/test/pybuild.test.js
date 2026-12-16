// 원고 틀을 앱 안 파이썬(Pyodide)으로 돌리는지 — 시험용 작은 틀(fixtures/mini-source)로 본다
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pathToFileURL } = require('url');
const pybuild = require('../src/lib/pybuild');

const SRC = path.join(__dirname, 'fixtures', 'mini-source');

test('readLessons: content*.py 차례대로, 성경 이름·판', { timeout: 120000 }, async () => {
  const r = await pybuild.readLessons(SRC);
  assert.deepStrictEqual(r.lessons.map(l => l.title), ['첫째 과', '둘째 과']);
  assert.deepStrictEqual(r.lessons[0].passage, ['마태복음', 28, '16-20']);
  assert.deepStrictEqual(r.books, ['마태복음', '요한복음']);
  assert.deepStrictEqual(r.bibNo, { 마태복음: 40, 요한복음: 43 });
  assert.deepStrictEqual(r.editions.sort(), ['el', 'mh', 't']);
});

test('buildHtml: 판·재단 여백·고친 원고·글꼴 주소', { timeout: 120000 }, async () => {
  const { lessons } = await pybuild.readLessons(SRC);
  const plain = await pybuild.buildHtml(SRC, { edition: 'el' });
  assert.match(plain, /<body class="el">/);
  assert.match(plain, /data-kind="el" data-bleed="0"/);
  assert.ok(plain.includes(pathToFileURL(SRC).href + '/fonts/a.otf'));
  assert.ok(!plain.includes('file:///src/'));
  assert.ok(plain.includes('<p>그러므로 너희는 가서</p>'), 'UTF-8 이 아닌 성경 저장본도 그대로');
  lessons[1].title = '고친 둘째 과';
  lessons[0].t.med = '고친 묵상';
  const edited = await pybuild.buildHtml(SRC, { edition: 't', bleed: 3, lessons });
  assert.match(edited, /data-kind="t" data-bleed="3"/);
  assert.match(edited, /2과 고친 둘째 과/);
  assert.match(edited, /고친 묵상/);
  // 고친 원고는 다음 번에 남지 않는다
  assert.match(await pybuild.buildHtml(SRC, { edition: 'mh' }), /2과 둘째 과/);
  await assert.rejects(pybuild.buildHtml(SRC, { edition: 'zz' }), /없는 판이에요/);
});

test('urlAllowed: 숨은 창은 인터넷을 못 쓰고, 파일은 정해 둔 폴더 안만', () => {
  const root = path.join(__dirname, 'fixtures', 'mini-source');
  const roots = [root];
  const ok = (u) => pybuild.urlAllowed(u, roots);
  assert.ok(ok(pathToFileURL(path.join(root, 'build.py')).href));
  assert.ok(ok(pathToFileURL(path.join(root, 'bib', '40_28.html')).href));
  assert.ok(ok('data:text/plain,hi'));
  assert.ok(!ok('https://example.com/'));
  assert.ok(!ok('http://localhost:8787/api'));
  assert.ok(!ok(pathToFileURL(path.join(__dirname, 'pybuild.test.js')).href), '틀 밖의 파일');
  assert.ok(!ok(pathToFileURL(root + '-other/x').href), '이름만 같은 옆 폴더');
  assert.ok(!ok(pathToFileURL(root).href + '/../pybuild.test.js'), '.. 로 빠져나가기');
  assert.ok(!ok('file:///etc/hostname'));
});
