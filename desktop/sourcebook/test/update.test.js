'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { parseLatestYml, isNewer, pickInstaller, createUpdater, readUpdateUrl } = require('../src/lib/update');

const YML = `version: 0.2.0
files:
  - url: wolko-sourcebook-0.2.0-mac-universal.zip
    sha512: aaa
    size: 10
  - url: wolko-sourcebook-0.2.0-mac-universal.dmg
    sha512: bbb
    size: 20
path: wolko-sourcebook-0.2.0-mac-universal.zip
sha512: aaa
releaseDate: '2026-12-16T04:00:00.000Z'
`;

test('latest*.yml 을 읽고 운영체제에 맞는 설치 파일을 고른다', () => {
  const info = parseLatestYml(YML);
  assert.equal(info.version, '0.2.0');
  assert.equal(info.files.length, 2);
  assert.equal(pickInstaller(info.files, 'darwin').sha512, 'bbb');
  assert.equal(pickInstaller(info.files, 'win32'), null);
});

test('버전 비교', () => {
  assert.ok(isNewer('0.10.0', '0.9.9'));
  assert.ok(!isNewer('0.2.0', '0.2.0'));
  assert.ok(!isNewer('0.1.9', '0.2.0'));
});

test('확인 → 받기: sha512 가 맞을 때만 내려받기 폴더에 남긴다', async () => {
  const body = Buffer.from('installer-bytes');
  const sha = crypto.createHash('sha512').update(body).digest('base64');
  const yml = `version: 0.3.0\nfiles:\n  - url: setup-0.3.0.exe\n    sha512: ${sha}\n    size: ${body.length}\n`;
  const fetchImpl = async (url) => url.endsWith('latest.yml') ? new Response(yml) : new Response(body);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'up-'));
  const u = createUpdater({ baseUrl: 'https://nas.example', currentVersion: '0.2.0', platform: 'win32', downloadsDir: dir, fetchImpl });
  const r = await u.check();
  assert.equal(r.state, 'available');
  const file = await u.download(r.file);
  assert.equal(fs.readFileSync(file, 'utf8'), 'installer-bytes');

  const bad = createUpdater({ baseUrl: 'https://nas.example', currentVersion: '0.2.0', platform: 'win32', downloadsDir: dir, fetchImpl: async (url) => url.endsWith('latest.yml') ? new Response(yml) : new Response('tampered') });
  const r2 = await bad.check();
  fs.rmSync(file);
  await assert.rejects(bad.download(r2.file), /손상/);
  assert.equal(fs.existsSync(file), false);
  assert.equal((await createUpdater({ baseUrl: '', currentVersion: '1', platform: 'win32', downloadsDir: dir }).check()).state, 'unset');
});

test('주소 없이 만든 설치 파일의 업데이트 주소는 비어 있는 것으로 본다', () => {
  const os = require('node:os'); const fsm = require('node:fs'); const pth = require('node:path');
  const dir = fsm.mkdtempSync(pth.join(os.tmpdir(), 'sb-upd-'));
  fsm.writeFileSync(pth.join(dir, 'app-update.yml'), 'provider: generic\nurl: https://unset.invalid\n');
  assert.equal(readUpdateUrl(dir), '');
  fsm.writeFileSync(pth.join(dir, 'app-update.yml'), "provider: generic\nurl: 'https://updates.wolko.org/'\n");
  assert.equal(readUpdateUrl(dir), 'https://updates.wolko.org');
});

test('resolveUpdateDir: 버전 폴더나 그 위 폴더를 골라도 설치파일 폴더를 찾는다', async () => {
  const { resolveUpdateDir, findUpdateDir, createFolderUpdater } = require('../src/lib/update');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nas-'));
  // NAS 에서 한글 폴더 이름이 다른 글자 형태(NFD)로 보여도 찾는다
  const setup = path.join(root, 'Media & Resources', 'Translations', '월코 소스북 설치파일'.normalize('NFD'));
  fs.mkdirSync(path.join(setup, '0.1.4'), { recursive: true });
  fs.mkdirSync(path.join(setup, '0.1.5'), { recursive: true });
  assert.equal(resolveUpdateDir(setup), setup);
  assert.equal(resolveUpdateDir(path.join(setup, '0.1.5')), setup);
  assert.equal(resolveUpdateDir(path.join(root, 'Media & Resources', 'Translations')), setup);
  assert.equal(resolveUpdateDir(root), setup);
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'other-'));
  assert.equal(resolveUpdateDir(other), other, '못 찾으면 고른 폴더 그대로');
  const r = await createFolderUpdater({ dir: other, currentVersion: '0.1.5', platform: 'win32', downloadsDir: other }).check();
  assert.equal(r.state, 'empty');
  assert.equal(await findUpdateDir('linux'), '');
});

test('findUpdateDir: 드라이브를 한꺼번에 살펴보고, 응답한 드라이브에서만 설치파일 폴더를 찾는다', async () => {
  const { findUpdateDir } = require('../src/lib/update');
  const asked = [];
  assert.equal(await findUpdateDir('win32', { probe: async (dirs, ms) => { asked.push(dirs.length, ms); return dirs.map(() => false); } }), '');
  assert.deepEqual(asked, [23, 2500], 'D: 부터 Z: 까지 한 번에, 한 번의 제한 시간으로');
  assert.equal(await findUpdateDir('win32', { probe: async () => { throw new Error('x'); } }), '');
  assert.equal(await findUpdateDir('linux', { probe: async () => assert.fail('살펴볼 곳이 없으면 묻지 않는다') }), '');
});

test('probeDirs: 다른 프로세스에서 살펴보고, 답이 늦으면 그 프로세스를 끝내고 없는 것으로 본다', async () => {
  const { probeDirs } = require('../src/lib/update');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-'));
  assert.deepEqual(await probeDirs([dir, path.join(dir, 'nope'), path.join(__filename)], 5000), [true, false, false]);
  assert.deepEqual(await probeDirs([], 10), []);
  if (process.platform !== 'win32') {
    // 멈춘 드라이브 흉내: 아무 답도 하지 않는 프로세스
    const hang = path.join(dir, 'hang.sh');
    fs.writeFileSync(hang, '#!/bin/sh\nsleep 30\n', { mode: 0o755 });
    const t0 = Date.now();
    assert.deepEqual(await probeDirs([dir], 300, { execPath: hang }), [false]);
    assert.ok(Date.now() - t0 < 2000, '제한 시간에 끝난다');
  }
  assert.deepEqual(await probeDirs([dir], 2000, { execPath: path.join(dir, 'no-such-binary') }), [false], '실행하지 못해도 멈추지 않는다');
});
