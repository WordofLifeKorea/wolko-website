'use strict';
// 디자인 표지 그림을 이 컴퓨터에 받아 두기 (lib/designart.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createDesignArt } = require('../src/lib/designart');

function setup(fetchArt) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dart-'));
  const calls = [];
  let t = 0;
  const store = createDesignArt({
    dir: () => dir,
    fetchArt: async (id, o) => { calls.push([id, o]); return fetchArt(id, o); },
    convert: async (buf) => ({ full: Buffer.concat([Buffer.from('F'), buf]), thumb: Buffer.from('T') }),
    now: () => t,
  });
  return { dir, calls, store, tick: (ms) => { t += ms; } };
}
const missing = () => { const e = new Error('없음'); e.status = 404; throw e; };

test('받아 둔 그림은 서버를 부르지 않고, 없다고 들은 그림은 10분 동안 다시 묻지 않는다', async () => {
  const s = setup(missing);
  assert.equal(await s.store.get('d1'), null);
  assert.equal(await s.store.get('d1'), null);
  assert.equal(s.calls.length, 1);
  s.tick(11 * 60 * 1000);
  assert.equal(await s.store.get('d1'), null);
  assert.equal(s.calls.length, 2);
  fs.writeFileSync(path.join(s.dir, 'd2.jpg'), 'x');
  const r = await s.store.get('d2');
  assert.match(r.url, /^file:\/\/.*d2\.jpg\?v=\d+$/);
  assert.equal(r.thumb, r.url); // 작은 그림이 없으면 큰 그림
  assert.equal(s.calls.length, 2);
});

test('make 는 그리게 하고 저장한다. 실패하면 오류를 던지고, 같은 그림을 한꺼번에 두 번 받지 않는다', async () => {
  let n = 0;
  const s = setup(async () => { n++; await new Promise(r => setTimeout(r, 10)); return Buffer.from('PNG'); });
  const [a, b] = await Promise.all([s.store.get('d3', { make: true }), s.store.get('d3', { make: true })]);
  assert.equal(n, 1);
  assert.deepEqual(a, b);
  assert.equal(fs.readFileSync(path.join(s.dir, 'd3.jpg'), 'utf8'), 'FPNG');
  assert.equal(fs.readFileSync(path.join(s.dir, 'd3.thumb.jpg'), 'utf8'), 'T');
  assert.match(a.thumb, /d3\.thumb\.jpg\?v=\d+$/);
  assert.ok(!fs.existsSync(path.join(s.dir, 'd3.jpg.part')));
  // 있으면 make 여도 다시 그리지 않고, again 이면 다시 그린다
  await s.store.get('d3', { make: true });
  assert.equal(n, 1);
  await s.store.get('d3', { again: true });
  assert.equal(n, 2);
  const bad = setup(async () => { throw new Error('그림 키가 맞지 않아요.'); });
  await assert.rejects(bad.store.get('d4', { make: true }), /그림 키/);
});

test('표지 주소: 그림 설명·그린 때가 없는 디자인과 이상한 id 는 묻지 않는다', async () => {
  const s = setup(async () => Buffer.from('P'));
  assert.equal(await s.store.coverPhoto(null), '');
  assert.equal(await s.store.coverPhoto({ id: 'd5' }), '');
  assert.equal(await s.store.coverPhoto({ id: '../x', art: 'a' }), '');
  assert.equal(s.calls.length, 0);
  assert.match(await s.store.coverPhoto({ id: 'd5', artAt: '2026-12-19T00:00:00Z' }), /d5\.jpg\?v=\d+$/);
  const f = setup(missing);
  assert.equal(await f.store.coverPhoto({ id: 'd6', art: 'a' }), ''); // 오류는 그림 없이
});
