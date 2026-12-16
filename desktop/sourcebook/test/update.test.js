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

test('findUpdateDir: 드라이브를 한꺼번에 살펴보고, 응답이 늦은 드라이브는 기다리지 않는다', async () => {
  const { findUpdateDir, reachable } = require('../src/lib/update');
  const seen = [];
  const t0 = Date.now();
  // 모든 드라이브가 응답하지 않아도 한 번의 제한 시간 안에 끝난다 (차례로 기다리면 23배)
  const slow = (d, ms) => { seen.push(d); return new Promise(r => setTimeout(() => r(false), ms)); };
  assert.equal(await findUpdateDir('win32', { exists: slow, timeoutMs: 50 }), '');
  assert.equal(seen.length, 23);
  assert.ok(Date.now() - t0 < 1000, '드라이브마다 차례로 기다리지 않는다');
  // 응답한 드라이브 맨 위에서 설치파일 폴더를 찾는다
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drv-'));
  const setup = path.join(root, 'Translations', '월코 소스북 설치파일');
  fs.mkdirSync(path.join(setup, '0.1.5'), { recursive: true });
  const fake = (d) => Promise.resolve(d === 'F:\\');
  const realResolve = require('../src/lib/update').resolveUpdateDir;
  assert.equal(realResolve(root), setup);
  assert.equal(await reachable(root), true);
  assert.equal(await reachable(path.join(root, 'nope')), false);
  assert.equal(await reachable(path.join(setup, '0.1.5', 'x'), 5), false);
  assert.equal(await findUpdateDir('win32', { exists: (d) => fake(d) }), '', 'F: 가 응답해도 그 자리에 설치파일이 없으면 찾지 못한다');
});
