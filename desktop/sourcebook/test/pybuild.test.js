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

// ── 글 토막 꼴 (build.py 만 있는 틀) ─────────────
const TEXT = path.join(__dirname, 'fixtures', 'mini-text');

test('readKind: content*.py 꼴은 lessons, 그 밖은 text', { timeout: 120000 }, async () => {
  assert.strictEqual(await pybuild.readKind(SRC), 'lessons');
  assert.strictEqual(await pybuild.readKind(TEXT), 'text');
});

test('readUnits: 태그·{식}·이스케이프를 뺀 한글 토막만, 자리와 줄', { timeout: 120000 }, async () => {
  const units = await pybuild.readUnits(TEXT);
  const texts = units.map(u => u.t);
  assert.ok(texts.includes('오늘 처음 만난 친구에게 무엇을 묻고 싶나요?'));
  assert.ok(texts.includes('첫째 만남'));
  assert.ok(texts.includes('는 "환영해요"라고 말해 주세요.'), 'f-string 의 {식} 앞뒤로 끊는다');
  assert.ok(texts.includes('그대로'), '{{ }} 도 끊는다');
  assert.ok(texts.includes('서로의'), '이스케이프(\\") 앞뒤로 끊는다');
  assert.ok(!texts.some(t => /시험용 원고/.test(t)), '주석은 아니다');
  assert.ok(!texts.some(t => /<|>/.test(t)));
  const fs = require('fs');
  // 자리(s·e)는 파이썬이 읽은 글 기준 — 윈도에서 받은 파일은 줄 끝이 \r\n 이라 맞춰 본다
  for (const u of units) assert.strictEqual(fs.readFileSync(path.join(TEXT, u.f), 'utf8').replace(/\r\n/g, '\n').slice(u.s, u.e), u.t);
  const q = units.find(u => u.t === '오늘 처음 만난 친구에게 무엇을 묻고 싶나요?');
  assert.strictEqual(q.f, 'lessons.py');
  assert.strictEqual(q.line, 10);
});

test('buildAll: build.py 를 그대로 돌려 나온 HTML 들, 고친 토막·재단 여백, 원래 HTML 은 그대로', { timeout: 120000 }, async () => {
  const fs = require('fs');
  const before = fs.readdirSync(TEXT).sort();
  const r = await pybuild.buildAll(TEXT, {});
  assert.deepStrictEqual(r.outputs.map(o => o.name), ['A_l', 'A_s']);
  assert.ok(r.outputs[0].html.includes('이끄는 분은'));
  assert.ok(!r.outputs[1].html.includes('이끄는 분은'));
  const units = await pybuild.readUnits(TEXT);
  const pick = (t) => units.find(u => u.t === t);
  const a = pick('첫째 만남');
  const b = pick('는 "환영해요"라고 말해 주세요.');
  const c = pick('서로의');
  const edits = [
    { f: a.f, s: a.s, o: a.t, t: '첫째 만남 {고침} "따옴표" <b>' },
    { f: b.f, s: b.s, o: b.t, t: "는 '어서 와요'라고 {말해} 주세요." },
    { f: c.f, s: c.s, o: c.t, t: '서로의 \\ 역빗금' },
    { f: 'lessons.py', s: 1, o: '없는 글', t: 'x' },
  ];
  const e = await pybuild.buildAll(TEXT, { edits, bleed: 3 });
  assert.deepStrictEqual(e.outputs.map(o => o.name), ['A_l_bleed', 'A_s_bleed']);
  const h = e.outputs[0].html;
  assert.ok(h.includes('<h1>첫째 만남 {고침} "따옴표" &lt;b&gt;</h1>'), h.slice(0, 400));
  assert.ok(h.includes('<li>첫째 만남 {고침} "따옴표" &lt;b&gt;</li>'), '틀이 같은 글을 쓰는 곳(차례)도 함께');
  assert.ok(h.includes("인도자는 '어서 와요'라고 {말해} 주세요."));
  assert.ok(h.includes('서로의 \\ 역빗금'));
  assert.ok(h.includes('padding:3mm'));
  assert.deepStrictEqual(e.missed.map(m => m.o), ['없는 글']);
  assert.deepStrictEqual(fs.readdirSync(TEXT).sort(), before, '원고 폴더(이 컴퓨터)는 그대로');
  const again = await pybuild.buildAll(TEXT, {});
  assert.ok(again.outputs[0].html.includes('<h1>첫째 만남</h1>'), '고친 원고로 짠 뒤 원래 원고로 되돌린다');
  // 원래 원고 폴더에 있던 HTML(note.html)은 틀이 만든 것으로 치지 않는다
  assert.ok(!again.outputs.some(o => o.name === 'note'));
});

const ESC = path.join(__dirname, 'fixtures', 'mini-esc');

test('readUnits: \\u 이스케이프는 통째로 건너뛰고, r"…" 는 고칠 토막으로 내지 않는다', { timeout: 120000 }, async () => {
  const units = await pybuild.readUnits(ESC);
  const texts = units.map(u => u.t);
  assert.ok(texts.includes('첫 글입니다'), texts.join('|'));
  assert.ok(!texts.some(t => /00a0/.test(t)));
  assert.ok(texts.includes('셋째 글'));
  assert.strictEqual(texts.filter(t => t === '같은 글').length, 2);
  assert.ok(!texts.some(t => /원시|입니다"/.test(t) && t !== '첫 글입니다'), 'r"…" 안 글은 아니다 (그리고 \\" 에서 끝나지 않는다)');
});

test('buildAll: 고친 글이 원고 문법을 깨지 않는다 (\\u 뒤·세 겹 따옴표 끝의 "·&)', { timeout: 120000 }, async () => {
  const units = await pybuild.readUnits(ESC);
  const pick = (t) => units.find(u => u.t === t);
  const a = pick('첫 글입니다'); const b = pick('셋째 글'); const d = units.filter(u => u.t === '같은 글')[0];
  const r = await pybuild.buildAll(ESC, { edits: [
    { f: a.f, s: a.s, o: a.t, t: '새 글' },
    { f: b.f, s: b.s, o: b.t, t: '끝에 따옴표"' },
    { f: d.f, s: d.s, o: d.t, t: '너 & 나' },
  ] });
  const h = r.outputs[0].html;
  assert.ok(h.includes('<p>\u00a0새 글</p>'), h);
  assert.ok(h.includes('<p>끝에 따옴표"</p>'));
  assert.ok(h.includes('<p>너 &amp; 나</p>'));
  assert.ok(h.includes('<p>같은 글</p>'), '다른 한 곳은 그대로');
  assert.ok(h.includes('<p>원시 \\"글\\" 입니다</p>'));
});

test('buildAll: NAS 원고가 바뀌어 자리가 밀려도 한 토막에 두 번 넣지 않고, 못 찾은 것은 missed 로', { timeout: 120000 }, async () => {
  const fs = require('fs');
  const os = require('os');
  const units = await pybuild.readUnits(ESC);
  const b = units.find(u => u.t === '셋째 글');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'esc-'));
  for (const n of fs.readdirSync(ESC)) fs.copyFileSync(path.join(ESC, n), path.join(tmp, n));
  const p = path.join(tmp, 'esc.py');
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('A = ', 'Z = "새로 넣은 줄"\nA = '));
  const now = (await pybuild.readUnits(tmp)).find(u => u.t === '셋째 글');
  assert.notStrictEqual(now.s, b.s);
  const r = await pybuild.buildAll(tmp, { edits: [
    { f: b.f, s: b.s, o: b.t, t: '예전 자리에서 고친 것이 아주 길게 늘어났어요' },
    { f: now.f, s: now.s, o: now.t, t: '새로 고친 것' },
    { f: b.f, s: 3, o: '같은 글', t: '두 곳이라 못 고름' },
  ] });
  const h = r.outputs[0].html;
  assert.ok(h.includes('<p>새로 고친 것</p>'), h);
  assert.ok(!h.includes('예전 자리에서'));
  assert.deepStrictEqual(r.missed.map(m => m.o), ['같은 글']);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// 원래 틀은 성경 저장본에 없는 장을 curl 로 받는다 — Pyodide 는 프로그램을 못 돌리니(Errno 138) 앱이 받아 넣고 다시 짠다
const FETCH = path.join(__dirname, 'fixtures', 'mini-fetch');
function fakeChapter(vl, cn) {
  const lines = [];
  for (let i = 1; i <= 30; i++) lines.push(`<li><font class=tk4l>verse ${vl}:${cn}:${i} ${'x'.repeat(60)}</font></li>`);
  return Buffer.from(`<html><body><ol>${lines.join('\n')}</ol></body></html>`);
}
function copyFetch() {
  const fs = require('fs');
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-fetch-'));
  fs.cpSync(FETCH, dir, { recursive: true });
  return dir;
}

test('buildAll: 저장본에 없는 성경 장은 앱이 받아 넣고 다시 짠다, 다른 프로그램 부르기는 실패(1)로', { timeout: 120000 }, async (t) => {
  const fs = require('fs');
  const dir = copyFetch();
  t.after(() => { pybuild.setFetcher(null); fs.rmSync(dir, { recursive: true, force: true }); });
  const asked = [];
  pybuild.setFetcher(async (srcDir, need) => {
    assert.strictEqual(srcDir, dir);
    asked.push(need);
    for (const x of need) fs.writeFileSync(path.join(srcDir, ...x.path.split('/')), fakeChapter(x.vl, x.cn));
  });
  const r = await pybuild.buildAll(dir, {});
  assert.deepStrictEqual(asked, [[{ vl: 43, cn: 3, path: 'bib/43_3.html' }, { vl: 40, cn: 28, path: 'bib/40_28.html' }]], '두 장을 한 번에');
  const h = r.outputs.find(o => o.name === 'A_s').html;
  assert.ok(h.includes('verse 43:3:16'), h);
  assert.ok(h.includes('verse 40:28:19'));
  assert.ok(h.includes('chrome=1'), '크롬은 부르지 못하고 틀은 계속 짠다');
  // 받은 장은 남아 있어 다음엔 받지 않는다
  asked.length = 0;
  await pybuild.buildAll(dir, {});
  assert.deepStrictEqual(asked, []);
});

test('buildAll: 받을 수 없으면 빠진 장 이름을 알려 주고, 빈 장을 남기지 않는다', { timeout: 120000 }, async (t) => {
  const fs = require('fs');
  const dir = copyFetch();
  t.after(() => { pybuild.setFetcher(null); fs.rmSync(dir, { recursive: true, force: true }); });
  pybuild.setFetcher(null);
  await assert.rejects(pybuild.buildAll(dir, {}), /성경 장이 저장본에 없어요: 요한복음 3장, 마태복음 28장/);
  pybuild.setFetcher(async () => { throw new Error('오프라인'); });
  await assert.rejects(pybuild.buildAll(dir, {}), /성경 장을 받지 못했어요 \(요한복음 3장, 마태복음 28장\).*오프라인/);
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'bib')), ['README.txt']);
  // 받는 쪽이 장을 넣지 않으면 끝없이 돌지 않는다
  pybuild.setFetcher(async () => {});
  await assert.rejects(pybuild.buildAll(dir, {}), /성경 장이 저장본에 없어요/);
});

test('buildAll: 빈 장에서 멈추는 틀도 새 장이 나오는 동안 이어 받는다, check·check_output·os.system 은 실패로', { timeout: 120000 }, async (t) => {
  const fs = require('fs');
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-fetch-strict-'));
  fs.cpSync(path.join(__dirname, 'fixtures', 'mini-fetch-strict'), dir, { recursive: true });
  t.after(() => { pybuild.setFetcher(null); fs.rmSync(dir, { recursive: true, force: true }); });
  const asked = [];
  pybuild.setFetcher(async (srcDir, need) => {
    asked.push(need.map(x => x.path));
    for (const x of need) { fs.mkdirSync(path.join(srcDir, 'bib'), { recursive: true }); fs.writeFileSync(path.join(srcDir, ...x.path.split('/')), fakeChapter(x.vl, x.cn)); }
  });
  const r = await pybuild.buildAll(dir, {});
  assert.deepStrictEqual(asked, [['bib/43_1.html'], ['bib/43_2.html'], ['bib/43_3.html']]);
  const h = r.outputs.find(o => o.name === 'A_s').html;
  assert.ok(h.includes('verse 43:1:1') && h.includes('verse 43:3:1'), h);
  assert.ok(h.includes('check_output 실패 1'));
  assert.ok(h.includes('system=1'));
});
