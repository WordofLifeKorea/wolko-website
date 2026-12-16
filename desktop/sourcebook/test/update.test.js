'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { parseLatestYml, isNewer, pickInstaller, createUpdater, createServerUpdater, readUpdateUrl } = require('../src/lib/update');
const { createApi } = require('../src/lib/api');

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

test('createServerUpdater: NAS 폴더가 안 보이면 홈페이지 서버를 거쳐 확인하고 받는다', async () => {
  const body = Buffer.from('mac-installer-bytes');
  const sha = crypto.createHash('sha512').update(body).digest('base64');
  const name = 'wolko-publisher-0.1.9-mac-universal.dmg';
  const calls = [];
  let latest = { configured: true, installer: { version: '0.1.9', name, size: body.length, sha512: sha } };
  let fileBody = body;
  const fetchImpl = async (url, init) => {
    calls.push({ url, auth: init.headers.Authorization });
    if (url.includes('/update/latest')) return Response.json(latest);
    if (url.includes('/update/file')) return new Response(fileBody, { headers: { 'content-length': String(fileBody.length) } });
    return new Response('{}', { status: 404 });
  };
  const api = createApi({ getServer: () => 'https://hub.example', getToken: () => 'tok', fetchImpl });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sup-'));
  const u = createServerUpdater({ api, currentVersion: '0.1.8', platform: 'darwin', downloadsDir: dir });

  const r = await u.check();
  assert.equal(r.state, 'available');
  assert.equal(r.via, 'server');
  assert.deepEqual(r.file, { url: name, version: '0.1.9', size: body.length, sha512: sha });
  assert.match(calls[0].url, /\/api\/sourcebook\/update\/latest\?platform=mac$/);
  assert.equal(calls[0].auth, 'Bearer tok');

  const seen = [];
  const file = await u.download(r.file, (p) => seen.push(p));
  assert.equal(path.basename(file), name);
  assert.equal(fs.readFileSync(file, 'utf8'), 'mac-installer-bytes');
  assert.equal(fs.existsSync(`${file}.part`), false);
  assert.equal(seen.at(-1), 100);
  assert.match(calls[1].url, /\/update\/file\?version=0\.1\.9&name=wolko-publisher-0\.1\.9-mac-universal\.dmg$/);

  // 받은 것이 sha512 와 다르면 남기지 않는다
  fs.rmSync(file);
  fileBody = Buffer.from('tampered');
  await assert.rejects(u.download(r.file), /손상/);
  assert.equal(fs.existsSync(file), false);
  assert.equal(fs.existsSync(`${file}.part`), false);

  // sha512 가 없으면 크기라도 맞춰 본다
  await assert.rejects(u.download({ ...r.file, sha512: '' }), /손상/);
  fileBody = body;
  assert.equal(fs.readFileSync(await u.download({ ...r.file, sha512: '' }), 'utf8'), 'mac-installer-bytes');

  // 이상한 이름은 서버에 묻지도 않는다
  const before = calls.length;
  await assert.rejects(u.download({ ...r.file, url: '../evil.dmg' }), /이름/);
  assert.equal(calls.length, before);
  latest = { configured: true, installer: { version: '0.1.9', name: '../evil.dmg', size: 1, sha512: '' } };
  assert.equal((await u.check()).state, 'error');

  // 이미 최신, 설치 파일 없음, 서버에 NAS 설정이 없음
  latest = { configured: true, installer: { version: '0.1.8', name, size: 1, sha512: '' } };
  assert.equal((await u.check()).state, 'latest');
  latest = { configured: true, installer: null };
  assert.equal((await u.check()).state, 'latest');
  latest = { configured: false, installer: null };
  assert.equal((await u.check()).state, 'unset');
  // 리눅스처럼 설치 파일이 없는 운영체제
  assert.equal((await createServerUpdater({ api, currentVersion: '0.1.8', platform: 'linux', downloadsDir: dir }).check()).state, 'unset');
});

test('createServerUpdater: 서버가 거절하거나 연결이 끊기면 그 까닭을 알려 준다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sup-'));
  const mk = (fetchImpl, token = 'tok') => createServerUpdater({ api: createApi({ getServer: () => 'https://hub.example', getToken: () => token, fetchImpl }), currentVersion: '0.1.8', platform: 'win32', downloadsDir: dir });
  const old = await mk(async () => Response.json({ error: 'NAS 서비스가 아직 업데이트 받기를 모르는 예전 판이에요.' }, { status: 502 })).check();
  assert.equal(old.state, 'error');
  assert.match(old.error, /예전 판/);
  const off = await mk(async () => { throw new TypeError('fetch failed'); }).check();
  assert.equal(off.state, 'error');
  assert.match(off.error, /인터넷/);
  const nologin = await mk(async () => { throw new Error('부르면 안 된다'); }, '').check();
  assert.match(nologin.error, /로그인/);
  // 받다가 서버가 404
  const u = mk(async (url) => url.includes('/update/file') ? Response.json({ error: 'NAS에서 이 설치 파일을 찾지 못했어요.' }, { status: 404 }) : Response.json({}));
  await assert.rejects(u.download({ url: 'wolko-publisher-0.1.9-win-x64.exe', version: '0.1.9', size: 3, sha512: '' }), /찾지 못했어요/);
  // 받는 도중 끊김
  const broken = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('ab')); c.error(new Error('socket hang up')); } });
  const u2 = mk(async () => new Response(broken));
  await assert.rejects(u2.download({ url: 'wolko-publisher-0.1.9-win-x64.exe', version: '0.1.9', size: 3, sha512: '' }), /끊겼어요/);
  assert.equal(fs.existsSync(path.join(dir, 'wolko-publisher-0.1.9-win-x64.exe.part')), false);
});

test('createServerUpdater: 느려도 조금씩 오면 끝까지 받고, 아무것도 오지 않으면 멈춘 것으로 본다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sup-'));
  const body = Buffer.from('slow-but-steady');
  const sha = crypto.createHash('sha512').update(body).digest('base64');
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  let mode = 'slow';
  const fetchImpl = async (url, init) => {
    // 첫 응답(헤더)은 바로 온다. 몸통은 조각마다 60ms 씩 — 받는 데 걸리는 시간 전체는 api 의 시간 제한(150ms)보다 길다
    const stream = new ReadableStream({
      async start(c) {
        for (const part of [body.subarray(0, 5), body.subarray(5, 10), body.subarray(10)]) {
          if (init.signal && init.signal.aborted) { c.error(init.signal.reason); return; }
          await sleep(mode === 'slow' ? 60 : 400);
          c.enqueue(part);
        }
        c.close();
      },
    });
    return new Response(stream);
  };
  const api = createApi({ getServer: () => 'https://hub.example', getToken: () => 'tok', fetchImpl, fileWaitMs: 150 });
  const u = createServerUpdater({ api, currentVersion: '0.1.8', platform: 'win32', downloadsDir: dir, idleMs: 200 });
  const file = { url: 'wolko-publisher-0.1.9-win-x64.exe', version: '0.1.9', size: body.length, sha512: sha };
  const got = await u.download(file);
  assert.equal(fs.readFileSync(got, 'utf8'), 'slow-but-steady');
  fs.rmSync(got);
  mode = 'stalled';
  await assert.rejects(u.download(file), /멈췄어요/);
  assert.equal(fs.existsSync(path.join(dir, `${file.url}.part`)), false);
});
