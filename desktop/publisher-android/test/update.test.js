'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../src/update');

const ins = (version, name = `wolko-publisher-android-${version}-release.apk`) => ({ configured: true, installer: { version, name, size: 9 } });

test('판 견주기', () => {
  assert.ok(U.newer('0.1.10', '0.1.9'));
  assert.ok(!U.newer('0.1.1', '0.1.1'));
  assert.ok(U.newer('1.0.0', '0.9.9'));
});

test('NAS 새 판 고르기: 새 판 APK 만, 이상한 이름·판은 뺀다', async () => {
  assert.deepEqual(U.pickUpdate(ins('0.1.3'), '0.1.2'), { version: '0.1.3', name: 'wolko-publisher-android-0.1.3-release.apk', size: 9 });
  assert.equal(U.pickUpdate(ins('0.1.2'), '0.1.2'), null);
  assert.equal(U.pickUpdate(ins('0.1.3', '../x.apk'), '0.1.2'), null);
  assert.equal(U.pickUpdate(ins('0.1.3', 'a.exe'), '0.1.2'), null);
  assert.equal(U.pickUpdate(ins('0.1'), '0.0.1'), null);
  assert.equal(U.pickUpdate({ configured: false, installer: null }, '0.1.2'), null);
  assert.equal(U.fileUrl({ version: '0.1.3', name: 'a b.apk' }), '/api/sourcebook/update/file?version=0.1.3&name=a%20b.apk');
  assert.equal(await U.checkUpdate({ updateLatest: async () => { throw new Error('off'); } }, '0.1.2'), null);
  assert.equal((await U.checkUpdate({ updateLatest: async () => ins('0.2.0') }, '0.1.2')).version, '0.2.0');
});

test('base64 조각 나누기', () => {
  const b = new Uint8Array(70000).map((_, i) => i % 256);
  assert.equal(U.toBase64(b), Buffer.from(b).toString('base64'));
});
