// 빠진 성경 장 받기 — 저장 자리 검사, 본문 검사, https→http, 시간 초과, 한 번에 받을 수
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createFetcher } = require('../src/lib/bibfetch');

const body = (n = 30) => '<ol>' + Array.from({ length: n }, (_, i) => `<li><font class=tk4l>v${i} ${'x'.repeat(60)}</font></li>`).join('\n') + '</ol>';
const res = (status, text) => ({ ok: status >= 200 && status < 300, status, arrayBuffer: async () => new TextEncoder().encode(text).buffer });
function tmp(t) { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bibfetch-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; }
const ch = (vl, cn) => ({ vl, cn, path: `bib/${vl}_${cn}.html` });

test('받은 장을 bib/ 에 넣는다 (https 먼저, .part 는 남기지 않음)', async (t) => {
  const dir = tmp(t);
  const urls = [];
  await createFetcher(async (u) => { urls.push(u); return res(200, body()); })(dir, [ch(43, 3), ch(40, 28)]);
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'bib')).sort(), ['40_28.html', '43_3.html']);
  assert.ok(urls.every(u => u.startsWith('https://www.holybible.or.kr/B_GAE/cgi/bibleftxt.php?VR=GAE&VL=')));
  assert.ok(urls.includes('https://www.holybible.or.kr/B_GAE/cgi/bibleftxt.php?VR=GAE&VL=43&CN=3&CV=99'));
});

test('https 가 본문이 아닌 쪽(오류·로그인 쪽)이거나 안 되면 http 로', async (t) => {
  const dir = tmp(t);
  await createFetcher(async (u) => (u.startsWith('https') ? res(200, '<html>로그인 ' + 'y'.repeat(3000) + '</html>') : res(200, body())))(dir, [ch(1, 1)]);
  assert.ok(fs.readFileSync(path.join(dir, 'bib', '1_1.html'), 'utf8').includes('tk4l'));
  const dir2 = tmp(t);
  await createFetcher(async (u) => { if (u.startsWith('https')) throw new TypeError('fail'); return res(200, body()); })(dir2, [ch(1, 2)]);
  assert.ok(fs.existsSync(path.join(dir2, 'bib', '1_2.html')));
});

test('둘 다 안 되거나 짧은 본문이면 실패, 파일을 남기지 않는다', async (t) => {
  const dir = tmp(t);
  await assert.rejects(createFetcher(async () => res(200, body(3)))(dir, [ch(1, 1)]), /성경 본문이 아닌 쪽/);
  await assert.rejects(createFetcher(async () => res(404, ''))(dir, [ch(1, 1)]), /HTTP 404/);
  assert.ok(!fs.existsSync(path.join(dir, 'bib')));
});

test('응답이 없으면 시간 초과로 끝난다', async (t) => {
  const dir = tmp(t);
  const keep = setTimeout(() => {}, 5000); // AbortSignal.timeout 의 타이머는 node 를 붙잡지 않는다 (앱은 electron 이 붙잡음)
  t.after(() => clearTimeout(keep));
  const hang = (u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(init.signal.reason)));
  await assert.rejects(createFetcher(hang, { timeoutMs: 50 })(dir, [ch(1, 1)]), /시간 초과/);
});

test('저장 자리·범위·개수가 맞지 않으면 받지 않는다', async (t) => {
  const dir = tmp(t);
  let called = 0;
  const f = createFetcher(async () => { called++; return res(200, body()); });
  for (const bad of [
    { vl: 1, cn: 1, path: '1_1.html' },
    { vl: 1, cn: 1, path: 'bib/../1_1.html' },
    { vl: 1, cn: 1, path: 'bib/2_1.html' },
    { vl: 67, cn: 1, path: 'bib/67_1.html' },
    { vl: 1, cn: 0, path: 'bib/1_0.html' },
    { vl: '1', cn: 1, path: 'bib/1_1.html' },
  ]) await assert.rejects(f(dir, [bad]), /알 수 없는 저장 자리/);
  await assert.rejects(f(dir, Array.from({ length: 41 }, (_, i) => ch(1, i + 1))), /너무 많이/);
  assert.strictEqual(called, 0);
});
