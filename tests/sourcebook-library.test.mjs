import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLibraryServer, scanLibrary, resolvePath, latestInstaller, resolveInstaller, resolveSourceDir, listSource, resolveSourceFile, writeEdited, cleanEditedName as nasEditedName, writeHtmlFile, cleanUploadName as nasUploadName } from '../nas/sourcebook-library/server.mjs';
import { onRequestPut as putUpload } from '../functions/api/sourcebook/modules/upload.js';
import { onRequestPost as postEdited } from '../functions/api/sourcebook/modules/edited.js';
import { onRequestGet as getSource } from '../functions/api/sourcebook/modules/source.js';
import { onRequestGet as listModules } from '../functions/api/sourcebook/modules/index.js';
import { onRequestGet as getModuleFile } from '../functions/api/sourcebook/modules/file.js';
import { libraryConfig, cleanLibraryPath, cleanModules, appModules, HTML_ROOT, cleanInstaller, cleanInstallerRequest, cleanFolderPath, cleanSourceFile, cleanEditedName, cleanUploadName } from '../functions/lib/sourcebookLibrary.js';
import { onRequestGet as latestUpdate } from '../functions/api/sourcebook/update/latest.js';
import { onRequestGet as updateFile } from '../functions/api/sourcebook/update/file.js';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';

const TOKEN = 'library-token-0123456789abcdef0123456789';
const nfd = (s) => s.normalize('NFD');

/** Translations 폴더를 흉내 낸다 (맥에서 올린 이름처럼 일부는 NFD) */
function library() {
  const root = mkdtempSync(join(tmpdir(), 'lib-'));
  const mk = (rel, body = 'x') => { const p = join(root, ...rel.split('/')); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, body); };
  mk(`${nfd('놓치는 조각')}/${nfd('발표자용 노트')}.docx`, 'docx-bytes');
  mk(`${nfd('놓치는 조각')}/${nfd('공과책 시안')}/1과/교사용.pdf`, '%PDF-1');
  mk(`${nfd('놓치는 조각')}/source/build.py`);
  mk(`${nfd('놓치는 조각')}/source/notes.md`);
  mk(`${nfd('놓치는 조각')}/_archive/old.pdf`);
  mk(`${nfd('놓치는 조각')}/~$발표자용 노트.docx`);
  mk(`${nfd('놓치는 조각')}/.DS_Store`);
  mk(`${nfd('놓치는 조각')}/design.indd`);
  mk('Core Training/에셋/pic.pdf');
  mk('Core Training/CT KO.pdf', 'ct');
  mk(`${nfd('월코 소스북 설치파일')}/0.1.6/latest.yml`);
  mk(`${nfd('월코 소스북 설치파일')}/0.1.6/app.pdf`);
  mk('Only Code/gen.py');
  mk(`${nfd('12과 구성안')}.pdf`, 'plan');
  mk('.hidden/a.pdf');
  mk('Deep/a/b/c/d/too-deep.pdf');
  mk('Deep/a/b/c/ok.pdf');
  writeFileSync(join(root, 'empty.pdf'), '');
  const outside = mkdtempSync(join(tmpdir(), 'outside-'));
  writeFileSync(join(outside, 'secret.pdf'), 'secret');
  mkdirSync(join(root, 'Linked'));
  symlinkSync(join(outside, 'secret.pdf'), join(root, 'Linked', 'secret.pdf'));
  // 폴더 안을 가리키는 링크로 목록에 없는 파일(_archive, 설치파일)에 닿지 못하게
  symlinkSync(join(root, nfd('놓치는 조각'), '_archive', 'old.pdf'), join(root, 'Core Training', 'old-link.pdf'));
  symlinkSync(join(root, nfd('월코 소스북 설치파일')), join(root, 'Core Training', 'setup'));
  return root;
}

test('scanLibrary lists modules and their documents only, in NFC', async () => {
  const root = library();
  const mods = await scanLibrary(root);
  const byName = Object.fromEntries(mods.map(m => [m.name, m]));
  assert.deepEqual(Object.keys(byName).sort(), ['12과 구성안', 'Core Training', 'Deep', '놓치는 조각'].sort());
  assert.deepEqual(byName['놓치는 조각'].files.map(f => f.path), ['놓치는 조각/공과책 시안/1과/교사용.pdf', '놓치는 조각/발표자용 노트.docx']);
  assert.deepEqual(byName['Core Training'].files.map(f => f.path), ['Core Training/CT KO.pdf']);
  assert.equal(byName['12과 구성안'].file, true);
  assert.equal(byName['12과 구성안'].files[0].path, '12과 구성안.pdf');
  assert.deepEqual(byName.Deep.files.map(f => f.path), ['Deep/a/b/c/ok.pdf']);
  assert.equal(byName['놓치는 조각'].bytes, 'docx-bytes'.length + '%PDF-1'.length);
  assert.ok(byName['놓치는 조각'].mtime);
});

test('resolvePath finds listed files (NFC request, NFD on disk) and refuses the rest', async () => {
  const root = library();
  assert.ok(await resolvePath(root, '놓치는 조각/발표자용 노트.docx'));
  assert.ok(await resolvePath(root, '12과 구성안.pdf'));
  for (const bad of ['놓치는 조각/source/notes.md', '놓치는 조각/_archive/old.pdf', '월코 소스북 설치파일/0.1.6/app.pdf', '../outside/secret.pdf',
    '놓치는 조각/../Core Training/CT KO.pdf', 'Linked/secret.pdf', '놓치는 조각/design.indd', '.hidden/a.pdf', 'Deep/a/b/c/d/too-deep.pdf',
    '놓치는 조각//발표자용 노트.docx', '/etc/passwd.pdf', '놓치는 조각\\발표자용 노트.docx', '', null,
    'Core Training/old-link.pdf', 'Core Training/setup/0.1.6/app.pdf']) {
    assert.equal(await resolvePath(root, bad), null, String(bad));
  }
});

test('library server needs the token, lists and streams files, health without token', async () => {
  const root = library();
  const srv = createLibraryServer({ directory: root, token: TOKEN }).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const auth = { headers: { Authorization: `Bearer ${TOKEN}` } };
  try {
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.equal((await fetch(`${base}/modules`)).status, 401);
    assert.equal((await fetch(`${base}/modules`, { headers: { Authorization: 'Bearer wrong' } })).status, 401);
    const list = await (await fetch(`${base}/modules`, auth)).json();
    assert.ok(list.scannedAt);
    assert.equal(list.modules.length, 4);
    const r = await fetch(`${base}/file?path=${encodeURIComponent('놓치는 조각/발표자용 노트.docx')}`, auth);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-disposition'), /filename\*=UTF-8''/);
    assert.equal(r.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    assert.equal(await r.text(), 'docx-bytes');
    assert.equal((await fetch(`${base}/file?path=${encodeURIComponent('Linked/secret.pdf')}`, auth)).status, 404);
    assert.equal((await fetch(`${base}/file`, { ...auth, method: 'POST' })).status, 405);
    assert.equal((await fetch(`${base}/other`, auth)).status, 404);
  } finally { srv.close(); }
  assert.throws(() => createLibraryServer({ directory: root, token: 'short' }));
});

/** 설치파일 폴더를 흉내 낸다 (NAS 처럼 폴더 이름은 NFD) */
function installers() {
  const root = mkdtempSync(join(tmpdir(), 'lib-up-'));
  const setup = join(root, nfd('월코 소스북 설치파일'));
  const put = (rel, body = 'x') => { const p = join(setup, ...rel.split('/')); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, body); };
  put('0.1.6/wolko-sourcebook-0.1.6-win-x64.exe', 'old-exe');
  put('0.1.6/wolko-sourcebook-0.1.6-mac-universal.dmg', 'old-dmg');
  put('0.1.10/wolko-publisher-0.1.10-win-x64.exe', 'new-exe');
  put('0.1.10/latest.yml', 'version: 0.1.10\nfiles:\n  - url: wolko-publisher-0.1.10-win-x64.exe\n    sha512: QUJD\n    size: 7\npath: wolko-publisher-0.1.10-win-x64.exe\nsha512: QUJD\n');
  put('0.1.9/wolko-publisher-0.1.9-mac-universal.dmg', 'mac-9');
  put('0.2.0-beta/wolko-publisher-0.2.0-win-x64.exe', 'beta');
  put('notes/readme.txt');
  put('android/0.1.1/wolko-publisher-android-0.1.1-release.apk', 'apk-1');
  put('android/0.1.12/wolko-publisher-android-0.1.12-release.apk', 'apk-12');
  put('android/0.2.0/notes.txt');
  put('0.5.0/stray.apk', 'stray');
  const outside = mkdtempSync(join(tmpdir(), 'outside-'));
  writeFileSync(join(outside, 'evil.exe'), 'evil');
  mkdirSync(join(setup, '0.3.0'));
  symlinkSync(join(outside, 'evil.exe'), join(setup, '0.3.0', 'wolko-publisher-0.3.0-win-x64.exe'));
  symlinkSync(outside, join(setup, '0.4.0'));
  return root;
}

test('installers: newest per platform with sha512 from latest*.yml, links and odd names refused', async () => {
  const root = installers();
  assert.deepEqual(await latestInstaller(root, 'win'), { version: '0.1.10', name: 'wolko-publisher-0.1.10-win-x64.exe', size: 7, sha512: 'QUJD' });
  assert.deepEqual(await latestInstaller(root, 'mac'), { version: '0.1.9', name: 'wolko-publisher-0.1.9-mac-universal.dmg', size: 5, sha512: '' });
  assert.equal(await latestInstaller(root, 'linux'), null);
  // 안드로이드 APK 는 「android」 폴더 안에서만, 윈도우·맥은 그 폴더를 보지 않는다
  assert.deepEqual(await latestInstaller(root, 'android'), { version: '0.1.12', name: 'wolko-publisher-android-0.1.12-release.apk', size: 6, sha512: '' });
  assert.ok(await resolveInstaller(root, '0.1.1', 'wolko-publisher-android-0.1.1-release.apk'));
  assert.equal(await resolveInstaller(root, '0.5.0', 'stray.apk'), null);
  assert.equal(await resolveInstaller(root, '0.1.10', 'wolko-publisher-0.1.10-win-x64.exe').then(x => !!x), true);
  assert.equal(await latestInstaller(mkdtempSync(join(tmpdir(), 'empty-')), 'win'), null);
  assert.ok(await resolveInstaller(root, '0.1.6', 'wolko-sourcebook-0.1.6-mac-universal.dmg'));
  for (const [v, n] of [['0.3.0', 'wolko-publisher-0.3.0-win-x64.exe'], ['0.4.0', 'evil.exe'], ['0.1.6', '../0.1.10/wolko-publisher-0.1.10-win-x64.exe'],
    ['../x', 'a.exe'], ['0.1.10', 'latest.yml'], ['0.2.0-beta', 'wolko-publisher-0.2.0-win-x64.exe'], ['0.1.6', '.hidden.exe'], ['0.1.6', 'nope.exe'], [null, null]]) {
    assert.equal(await resolveInstaller(root, v, n), null, `${v}/${n}`);
  }
  const srv = createLibraryServer({ directory: root, token: TOKEN }).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const auth = { headers: { Authorization: `Bearer ${TOKEN}` } };
  try {
    assert.equal((await fetch(`${base}/updates/latest?platform=win`)).status, 401);
    assert.deepEqual(await (await fetch(`${base}/updates/latest?platform=win`, auth)).json(), { installer: { version: '0.1.10', name: 'wolko-publisher-0.1.10-win-x64.exe', size: 7, sha512: 'QUJD' } });
    assert.equal((await fetch(`${base}/updates/latest?platform=x`, auth)).status, 400);
    const r = await fetch(`${base}/updates/file?version=0.1.10&name=wolko-publisher-0.1.10-win-x64.exe`, auth);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'application/octet-stream');
    assert.equal(await r.text(), 'new-exe');
    assert.equal((await fetch(`${base}/updates/file?version=0.3.0&name=wolko-publisher-0.3.0-win-x64.exe`, auth)).status, 404);
    // 모듈 목록에는 설치파일 폴더가 계속 보이지 않는다
    assert.deepEqual((await (await fetch(`${base}/modules`, auth)).json()).modules, []);
  } finally { srv.close(); }
});

// ── 홈페이지 서버 쪽 (/api/sourcebook/modules) ─────────────────────────────
function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { get: async (k, t) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => { m.set(k, v); } };
}
const SECRET = 'test-secret';
async function envWith(extra = {}) {
  const email = 'staff@wolko.org';
  const env = { ADMIN_PASSWORD: SECRET, CAMP_KV: kv({ [`hub:account:${email}`]: { email, status: 'approved', role: 'counselor' } }), ...extra };
  return { env, token: await createHubSessionToken(SECRET, email, 'counselor') };
}
const get = (token, path) => new Request(`https://x${path}`, { headers: { Authorization: `Bearer ${token}` } });
const CONFIG = { SOURCEBOOK_LIBRARY_URL: 'https://library.example.org', SOURCEBOOK_LIBRARY_TOKEN: TOKEN };

test('libraryConfig: https origin and a long token, or nothing', () => {
  assert.equal(libraryConfig({}), null);
  assert.deepEqual(libraryConfig(CONFIG), { origin: 'https://library.example.org', token: TOKEN });
  assert.throws(() => libraryConfig({ ...CONFIG, SOURCEBOOK_LIBRARY_URL: 'http://library.example.org' }));
  assert.throws(() => libraryConfig({ ...CONFIG, SOURCEBOOK_LIBRARY_URL: 'https://library.example.org/x' }));
  assert.throws(() => libraryConfig({ ...CONFIG, SOURCEBOOK_LIBRARY_TOKEN: 'short' }));
});

test('cleanLibraryPath and cleanModules keep only sane values', () => {
  assert.equal(cleanLibraryPath('A/b.pdf'), 'A/b.pdf');
  assert.equal(cleanLibraryPath(nfd('놓치는 조각/노트.docx')), '놓치는 조각/노트.docx');
  for (const bad of ['', 'A/../b.pdf', 'A//b.pdf', '.x/b.pdf', 'A/b.exe', 'A\\b.pdf', 'a'.repeat(1001) + '.pdf', null]) assert.equal(cleanLibraryPath(bad), null, String(bad));
  const out = cleanModules({ modules: [{ name: 'M', path: 'M', file: false, files: [{ path: 'M/a.docx', name: 'a.docx', size: 3, mtime: '2026-12-16T00:00:00.000Z', extra: 1 }, { path: '../x.docx', name: 'x.docx', size: 1 }, { path: 'M/b.pdf', name: 'b.pdf', size: 1 }], bytes: 3 }, { name: '', files: [] }, 'junk'], scannedAt: 'T' });
  assert.equal(out.modules.length, 1);
  // 앱에는 PDF 를 보이지 않는다 (사용자 결정 2026-12-19)
  assert.deepEqual(out.modules[0].files, [{ path: 'M/a.docx', name: 'a.docx', size: 3, mtime: '2026-12-16T00:00:00.000Z' }]);
  assert.equal(out.scannedAt, 'T');
});

test('modules API: login required, not configured, list and file passthrough', async (t) => {
  const { env, token } = await envWith();
  assert.equal((await listModules({ env, request: get('bad', '/api/sourcebook/modules') })).status, 401);
  const none = await (await listModules({ env, request: get(token, '/api/sourcebook/modules') })).json();
  assert.deepEqual(none, { configured: false, modules: [] });

  const root = library();
  const srv = createLibraryServer({ directory: root, token: TOKEN }).listen(0);
  t.after(() => srv.close());
  const local = `http://127.0.0.1:${srv.address().port}`;
  const realFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = (url, opts) => { seen.push(String(url)); return realFetch(String(url).replace('https://library.example.org', local), opts); };
  t.after(() => { globalThis.fetch = realFetch; });
  const { env: env2, token: token2 } = await envWith(CONFIG);
  const list = await (await listModules({ env: env2, request: get(token2, '/api/sourcebook/modules') })).json();
  assert.equal(list.configured, true);
  // NAS 서비스는 PDF 도 알려 주지만 홈페이지는 앱에 PDF 를 넘기지 않는다 — PDF 만 있는 모듈은 빠진다
  assert.ok(list.modules.length >= 1);
  assert.ok(list.modules.every(m => m.files.every(f => !/\.pdf$/i.test(f.path)) && !/\.pdf$/i.test(m.path)));
  const path = '놓치는 조각/발표자용 노트.docx';
  const r = await getModuleFile({ env: env2, request: get(token2, `/api/sourcebook/modules/file?path=${encodeURIComponent(path)}`) });
  assert.equal(r.status, 200);
  assert.equal(await r.text(), 'docx-bytes');
  assert.match(r.headers.get('content-disposition'), /attachment/);
  assert.equal((await getModuleFile({ env: env2, request: get(token2, `/api/sourcebook/modules/file?path=${encodeURIComponent('../etc/passwd.pdf')}`) })).status, 400);
  assert.equal((await getModuleFile({ env: env2, request: get(token2, `/api/sourcebook/modules/file?path=${encodeURIComponent('놓치는 조각/없는 파일.pdf')}`) })).status, 404);
  assert.equal((await getModuleFile({ env: env2, request: get('bad', `/api/sourcebook/modules/file?path=${encodeURIComponent(path)}`) })).status, 401);
  assert.ok(seen.every(u => u.startsWith('https://library.example.org/')));

  // NAS 가 꺼져 있으면 알기 쉬운 오류
  globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  const down = await listModules({ env: env2, request: get(token2, '/api/sourcebook/modules') });
  assert.equal(down.status, 502);
  assert.match((await down.json()).error, /NAS/);
});

test('update API: login, not configured, newest installer and file passthrough, old NAS service', async (t) => {
  const { env, token } = await envWith();
  assert.equal((await latestUpdate({ env, request: get('bad', '/api/sourcebook/update/latest?platform=win') })).status, 401);
  assert.equal((await latestUpdate({ env, request: get(token, '/api/sourcebook/update/latest?platform=linux') })).status, 400);
  assert.deepEqual(await (await latestUpdate({ env, request: get(token, '/api/sourcebook/update/latest?platform=win') })).json(), { configured: false, installer: null });
  assert.equal((await updateFile({ env, request: get(token, '/api/sourcebook/update/file?version=0.1.10&name=a.exe') })).status, 503);

  const root = installers();
  const srv = createLibraryServer({ directory: root, token: TOKEN }).listen(0);
  t.after(() => srv.close());
  const local = `http://127.0.0.1:${srv.address().port}`;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, opts) => realFetch(String(url).replace('https://library.example.org', local), opts);
  t.after(() => { globalThis.fetch = realFetch; });
  const { env: env2, token: token2 } = await envWith(CONFIG);
  const win = await (await latestUpdate({ env: env2, request: get(token2, '/api/sourcebook/update/latest?platform=win') })).json();
  // NAS 가 준 sha512 가 sha512 꼴이 아니면 비운다 (프로그램은 그때 크기만 본다)
  assert.deepEqual(win, { configured: true, installer: { version: '0.1.10', name: 'wolko-publisher-0.1.10-win-x64.exe', size: 7, sha512: '' } });
  const mac = await (await latestUpdate({ env: env2, request: get(token2, '/api/sourcebook/update/latest?platform=mac') })).json();
  assert.equal(mac.installer.version, '0.1.9');
  const android = await (await latestUpdate({ env: env2, request: get(token2, '/api/sourcebook/update/latest?platform=android') })).json();
  assert.equal(android.installer.name, 'wolko-publisher-android-0.1.12-release.apk');
  const apk = await updateFile({ env: env2, request: get(token2, '/api/sourcebook/update/file?version=0.1.12&name=wolko-publisher-android-0.1.12-release.apk') });
  assert.equal(apk.headers.get('access-control-allow-origin'), '*');
  assert.equal(await apk.text(), 'apk-12');
  const r = await updateFile({ env: env2, request: get(token2, '/api/sourcebook/update/file?version=0.1.10&name=wolko-publisher-0.1.10-win-x64.exe') });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/octet-stream');
  assert.equal(r.headers.get('content-length'), '7');
  assert.equal(await r.text(), 'new-exe');
  for (const q of ['version=0.1.10&name=..%2Fx.exe', 'version=..&name=a.exe', 'version=0.1.10&name=latest.yml', 'version=0.1.10']) {
    assert.equal((await updateFile({ env: env2, request: get(token2, `/api/sourcebook/update/file?${q}`) })).status, 400, q);
  }
  assert.equal((await updateFile({ env: env2, request: get(token2, '/api/sourcebook/update/file?version=0.3.0&name=wolko-publisher-0.3.0-win-x64.exe') })).status, 404);
  assert.equal((await updateFile({ env: env2, request: get('bad', '/api/sourcebook/update/file?version=0.1.10&name=wolko-publisher-0.1.10-win-x64.exe') })).status, 401);

  // 예전 NAS 서비스(이 길이 없음)면 바꾸라고 알린다
  globalThis.fetch = async () => new Response('Not found', { status: 404 });
  const old = await latestUpdate({ env: env2, request: get(token2, '/api/sourcebook/update/latest?platform=win') });
  assert.equal(old.status, 502);
  assert.match((await old.json()).error, /server\.mjs/);
  globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  assert.equal((await latestUpdate({ env: env2, request: get(token2, '/api/sourcebook/update/latest?platform=win') })).status, 502);
});

test('cleanInstaller keeps a well-formed installer for the right platform only', () => {
  const sha = `${'A'.repeat(86)}==`;
  assert.deepEqual(cleanInstaller({ installer: { version: '0.1.8', name: 'wolko-publisher-0.1.8-mac-universal.dmg', size: 5, sha512: sha, extra: 1 } }, 'mac'),
    { version: '0.1.8', name: 'wolko-publisher-0.1.8-mac-universal.dmg', size: 5, sha512: sha });
  assert.equal(cleanInstaller({ installer: { version: '0.1.8', name: 'x.dmg' } }, 'win'), null);
  assert.equal(cleanInstaller({ installer: { version: '0.1', name: 'x.exe' } }, 'win'), null);
  assert.equal(cleanInstaller({ installer: null }, 'win'), null);
  assert.equal(cleanInstallerRequest('0.1.8', 'a/b.exe'), null);
});

test('installers: latest-mac.yml lists the zip and the dmg; the dmg hash is the one used', async () => {
  const root = mkdtempSync(join(tmpdir(), 'lib-mac-'));
  const dir = join(root, nfd('월코 소스북 설치파일'), '0.1.8');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'wolko-publisher-0.1.8-mac-universal.dmg'), 'dmg-bytes');
  writeFileSync(join(dir, 'wolko-publisher-0.1.8-mac-universal.zip'), 'zip');
  writeFileSync(join(dir, 'latest-mac.yml'), [
    'version: 0.1.8', 'files:',
    '  - url: wolko-publisher-0.1.8-mac-universal.zip', '    sha512: WklQ', '    size: 3',
    '  - url: wolko-publisher-0.1.8-mac-universal.dmg', "    sha512: 'RE1H'", '    size: 9',
    'path: wolko-publisher-0.1.8-mac-universal.zip', 'sha512: WklQ', "releaseDate: '2026-12-16T00:00:00.000Z'", '',
  ].join('\r\n'));
  assert.deepEqual(await latestInstaller(root, 'mac'), { version: '0.1.8', name: 'wolko-publisher-0.1.8-mac-universal.dmg', size: 9, sha512: 'RE1H' });
  assert.equal(await latestInstaller(root, 'win'), null);
});

/** 다 짠 책자 폴더와 그 원고(source/) — 리소스 쪽 12과 공과책처럼 */
function booklets() {
  const root = mkdtempSync(join(tmpdir(), 'lib-src-'));
  const mk = (rel, body = 'x') => { const p = join(root, ...rel.split('/')); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, body); };
  const book = `Missing Piece/${nfd('12과 공과책')}`;
  mk(`${book}/${nfd('12과 교사용')}.pdf`, '%PDF-1');
  mk(`${book}/source/build.py`, 'print(1)');
  mk(`${book}/source/content1.py`, 'L = []');
  mk(`${book}/source/bib/43_20.html`, '<li>');
  mk(`${book}/source/fonts/Pretendard-Bold.otf`, 'otf');
  mk(`${book}/source/out/mh.html`, 'built');
  mk(`${book}/source/__pycache__/core.pyc`, 'pyc');
  mk(`${book}/source/.env`, 'SECRET=1');
  mk(`${book}/source/notes.docx`, 'docx');
  mk(`${book}/source/a/b/c/deep.py`, 'deep');
  mk('Missing Piece/시안/source/readme.txt', 'no build');
  mk('Missing Piece/시안/1과.pdf', '%PDF-1');
  const outside = mkdtempSync(join(tmpdir(), 'outside-'));
  writeFileSync(join(outside, 'secret.py'), 'secret');
  symlinkSync(join(outside, 'secret.py'), join(root, ...book.split('/'), 'source', 'link.py'));
  return { root, book: book.normalize('NFC') };
}

test('source: book folders with source/build.py are listed, their files served, the rest refused', async (t) => {
  const { root, book } = booklets();
  const [mp] = await scanLibrary(root);
  assert.deepEqual(mp.sources, [book]);
  assert.ok(mp.files.every(f => !f.path.includes('/source/')));
  const dir = await resolveSourceDir(root, book);
  assert.ok(dir);
  assert.deepEqual((await listSource(dir)).map(f => f.path), ['bib/43_20.html', 'build.py', 'content1.py', 'fonts/Pretendard-Bold.otf']);
  assert.equal(await resolveSourceDir(root, 'Missing Piece/시안'), null); // build.py 없음
  assert.equal(await resolveSourceDir(root, '../x'), null);
  assert.ok(await resolveSourceFile(root, book, 'bib/43_20.html'));
  for (const bad of ['link.py', '.env', 'out/mh.html', '__pycache__/core.pyc', 'notes.docx', '../12과 교사용.pdf', 'a/b/c/deep.py', '/etc/passwd'])
    assert.equal(await resolveSourceFile(root, book, bad), null, bad);

  const srv = createLibraryServer({ directory: root, token: TOKEN }).listen(0);
  t.after(() => srv.close());
  const local = `http://127.0.0.1:${srv.address().port}`;
  const auth = { headers: { Authorization: `Bearer ${TOKEN}` } };
  const q = (p) => `${local}${p}`;
  assert.equal((await fetch(q(`/source/list?path=${encodeURIComponent(book)}`))).status, 401);
  const list = await (await fetch(q(`/source/list?path=${encodeURIComponent(book)}`), auth)).json();
  assert.equal(list.files.length, 4);
  const f = await fetch(q(`/source/file?path=${encodeURIComponent(book)}&file=${encodeURIComponent('content1.py')}`), auth);
  assert.equal(f.status, 200);
  assert.equal(await f.text(), 'L = []');
  assert.equal((await fetch(q(`/source/file?path=${encodeURIComponent(book)}&file=link.py`), auth)).status, 404);
});

test('source API: login, clean paths, list and file passthrough', async (t) => {
  assert.equal(cleanFolderPath('Missing Piece/12과 공과책'), 'Missing Piece/12과 공과책');
  for (const bad of ['', '../x', 'a//b', '.hidden', 'a/_old', 'a\\b']) assert.equal(cleanFolderPath(bad), null, bad);
  assert.equal(cleanSourceFile('fonts/Pretendard-Bold.otf'), 'fonts/Pretendard-Bold.otf');
  for (const bad of ['x.exe', '../build.py', 'a/b/c/d.py', '.env', 'bib//x.html']) assert.equal(cleanSourceFile(bad), null, bad);

  const { root, book } = booklets();
  const srv = createLibraryServer({ directory: root, token: TOKEN }).listen(0);
  t.after(() => srv.close());
  const local = `http://127.0.0.1:${srv.address().port}`;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, opts) => realFetch(String(url).replace('https://library.example.org', local), opts);
  t.after(() => { globalThis.fetch = realFetch; });
  const { env, token } = await envWith(CONFIG);
  const url = (p) => `/api/sourcebook/modules/source?path=${encodeURIComponent(book)}${p || ''}`;
  assert.equal((await getSource({ env, request: get('bad', url()) })).status, 401);
  const list = await (await getSource({ env, request: get(token, url()) })).json();
  assert.deepEqual(list.files.map(f => f.path), ['bib/43_20.html', 'build.py', 'content1.py', 'fonts/Pretendard-Bold.otf']);
  const one = await getSource({ env, request: get(token, url('&file=content1.py')) });
  assert.equal(one.status, 200);
  assert.equal(await one.text(), 'L = []');
  assert.equal((await getSource({ env, request: get(token, url('&file=..%2Fx.py')) })).status, 400);
  assert.equal((await getSource({ env, request: get(token, url('&file=none.py')) })).status, 404);
  const mods = await (await listModules({ env, request: get(token, '/api/sourcebook/modules') })).json();
  // 원고(source)만 있고 PDF 로 짠 책자는 앱 목록에 보이지 않는다 (사용자 결정 2026-12-19)
  assert.ok(mods.modules.every(m => !(m.sources || []).includes(book)));
});

test('앱 수정본: 책 폴더 안 「앱 수정본」에만 쓰고, 지난 파일은 바꾼다', async (t) => {
  for (const ok of ['고친 곳.md', 'source/content1.py', 'source/고친 원고.json']) { assert.equal(cleanEditedName(ok), ok); assert.equal(nasEditedName(ok), ok); }
  for (const bad of ['', '../x.py', 'source/../x.py', 'bib/x.py', 'source/a/b.py', 'x.exe', '.x.md', 'a\\b.py', 'source/x.pdf']) {
    assert.equal(cleanEditedName(bad), null, bad); assert.equal(nasEditedName(bad), null, bad);
  }
  const { root, book } = booklets();
  const bookAbs = join(root, ...nfd(book).split('/')); // 디스크 이름은 NFD
  const out = join(bookAbs, '앱 수정본');
  let r = await writeEdited(root, book, [{ name: '고친 곳.md', text: '# 고친 곳' }, { name: 'source/content1.py', text: 'L = [1]' }, { name: 'source/old.py', text: 'x' }]);
  assert.deepEqual(r.written, ['고친 곳.md', 'source/content1.py', 'source/old.py']);
  assert.equal(readFileSync(join(out, 'source', 'content1.py'), 'utf8'), 'L = [1]');
  assert.equal(readFileSync(join(bookAbs, 'source', 'content1.py'), 'utf8'), 'L = []'); // 원본 그대로
  writeFileSync(join(out, 'keep.pdf'), '%PDF');
  r = await writeEdited(root, book, [{ name: '고친 곳.md', text: '없음' }]);
  assert.ok(!existsSync(join(out, 'source', 'old.py')) && !existsSync(join(out, 'source', 'content1.py')));
  assert.ok(existsSync(join(out, 'keep.pdf'))); // 앱이 쓰지 않는 종류는 두기
  assert.equal((await writeEdited(root, 'Missing Piece/시안', [{ name: '고친 곳.md', text: 'x' }])).status, 404); // build.py 없는 폴더
  assert.equal((await writeEdited(root, '../x', [{ name: '고친 곳.md', text: 'x' }])).status, 404);
  assert.equal((await writeEdited(root, book, [{ name: '../x.md', text: 'x' }])).status, 400);
  assert.equal((await writeEdited(root, book, [])).status, 400);
  // 앱 수정본은 모듈 목록에 나오지 않는다
  const mods = await scanLibrary(root);
  assert.ok(!mods.some(m => m.files.some(f => f.path.includes('앱 수정본'))));

  // 서버: 쓰기 꺼져 있으면 403, 켜면 씀 / 홈페이지 API 를 거쳐
  const off = createLibraryServer({ directory: root, token: TOKEN }).listen(0);
  t.after(() => off.close());
  const send = (srv, body, tok = TOKEN) => fetch(`http://127.0.0.1:${srv.address().port}/edited`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await send(off, { path: book, files: [{ name: '고친 곳.md', text: 'x' }] })).status, 403);
  const on = createLibraryServer({ directory: root, token: TOKEN, write: true }).listen(0);
  t.after(() => on.close());
  assert.equal((await send(on, { path: book, files: [{ name: '고친 곳.md', text: 'x' }] }, 'bad')).status, 401);
  const local = `http://127.0.0.1:${on.address().port}`;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, opts) => realFetch(String(url).replace('https://library.example.org', local), opts);
  t.after(() => { globalThis.fetch = realFetch; });
  const { env, token } = await envWith(CONFIG);
  const post = (tok, body) => new Request('https://x/api/sourcebook/modules/edited', { method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await postEdited({ env, request: post('bad', {}) })).status, 401);
  assert.equal((await postEdited({ env, request: post(token, { path: book, files: [{ name: 'x.exe', text: '' }] }) })).status, 400);
  const res = await postEdited({ env, request: post(token, { path: book, files: [{ name: '고친 곳.md', text: '# 앱' }, { name: 'source/content2.py', text: 'L = [2]' }] }) });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).written, ['고친 곳.md', 'source/content2.py']);
  assert.deepEqual(readdirSync(join(out, 'source')), ['content2.py']);
});

test('HTML 책: 책 폴더/html/book.json 은 모듈 목록 books 에, dir=html 로 받고, 앱 수정본에 쓴다', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'lib-html-'));
  const mk = (rel, body = 'x') => { const p = join(root, ...rel.split('/')); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, body); };
  const book = 'Mobilize/모빌라이즈 공과책';
  mk(`Mobilize/${nfd('모빌라이즈 공과책')}/html/book.json`, '{"format":"wolko-book/1"}');
  mk(`Mobilize/${nfd('모빌라이즈 공과책')}/html/style.css`, ':root{--main:#123}');
  mk(`Mobilize/${nfd('모빌라이즈 공과책')}/html/${nfd('12주 교사용')}.html`, '<html></html>');
  mk(`Mobilize/${nfd('모빌라이즈 공과책')}/html/images/a.webp`, 'img');
  mk(`Mobilize/${nfd('모빌라이즈 공과책')}/html/run.sh`, 'rm -rf /');
  mk('Mobilize/html-only-no-marker/html/x.html', '<html></html>');
  const [m] = await scanLibrary(root);
  assert.equal(m.name, 'Mobilize');
  assert.deepEqual(m.books, [book]); // PDF 가 없어도 모듈로 보인다
  assert.deepEqual(m.files, []);
  assert.equal(await resolveSourceDir(root, book), null); // source/ 는 없음
  const dir = await resolveSourceDir(root, book, 'html');
  assert.deepEqual((await listSource(dir)).map(f => f.path), ['12주 교사용.html', 'book.json', 'images/a.webp', 'style.css']);
  assert.equal(await resolveSourceDir(root, 'Mobilize/html-only-no-marker', 'html'), null);
  assert.equal(await resolveSourceFile(root, book, 'run.sh', 'html'), null);
  const srv = createLibraryServer({ directory: root, token: TOKEN, write: true }).listen(0);
  t.after(() => srv.close());
  const q = (p) => `http://127.0.0.1:${srv.address().port}${p}`;
  const auth = { headers: { Authorization: `Bearer ${TOKEN}` } };
  assert.equal((await fetch(q(`/source/list?path=${encodeURIComponent(book)}`), auth)).status, 404); // dir 없으면 source/
  const list = await (await fetch(q(`/source/list?path=${encodeURIComponent(book)}&dir=html`), auth)).json();
  assert.equal(list.files.length, 4);
  const css = await fetch(q(`/source/file?path=${encodeURIComponent(book)}&dir=html&file=style.css`), auth);
  assert.equal(await css.text(), ':root{--main:#123}');
  const r = await writeEdited(root, book, [{ name: '고친 곳.md', text: '# 고친 곳' }, { name: '고친 글.json', text: '{"a":"b"}' }]);
  assert.deepEqual(r.written, ['고친 곳.md', '고친 글.json']);
  assert.equal(readFileSync(join(root, 'Mobilize', nfd('모빌라이즈 공과책'), '앱 수정본', '고친 글.json'), 'utf8'), '{"a":"b"}');
  // Pages 함수는 books 를 넘기고 dir=html 을 전한다
  assert.deepEqual(cleanModules({ modules: [{ name: 'Mobilize', path: 'Mobilize', file: false, files: [], books: [book, '../x'] }] }).modules[0].books, [book]);
});

test('HTML 책 올리기: 홈페이지를 거쳐 책 폴더의 html/ 에만 쓰고, 없는 폴더는 만들고, 모듈 목록에 바로 보인다', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'lib-up-'));
  mkdirSync(join(root, 'Mobilize', nfd('모빌라이즈 공과책'), 'html'), { recursive: true });
  writeFileSync(join(root, 'Mobilize', nfd('모빌라이즈 공과책'), 'html', 'style.css'), 'old');
  const outside = mkdtempSync(join(tmpdir(), 'outside-'));
  symlinkSync(outside, join(root, 'Linked'));
  // 이름 규칙 (NAS · 홈페이지 같게)
  for (const clean of [nasUploadName, cleanUploadName]) {
    assert.equal(clean('book.json'), 'book.json');
    assert.equal(clean('images/cover.png'), 'images/cover.png');
    assert.equal(clean('fonts/Pretendard-Bold.woff2'), 'fonts/Pretendard-Bold.woff2');
    for (const bad of ['run.sh', '../x.html', 'other/x.png', 'images/a/b.png', '.hidden.html', '_x.css', 'a\\b.html', '']) assert.equal(clean(bad), null, bad);
  }
  // 있는 책 폴더 (NFD 이름)에 새 판으로, 없는 책 폴더는 만든다
  assert.deepEqual(await writeHtmlFile(root, 'Mobilize/모빌라이즈 공과책', 'style.css', Buffer.from('new')), { file: 'style.css' });
  assert.equal(readFileSync(join(root, 'Mobilize', nfd('모빌라이즈 공과책'), 'html', 'style.css'), 'utf8'), 'new');
  assert.deepEqual(await writeHtmlFile(root, 'Accelerate/앞으로 나아가라', 'images/a.png', Buffer.from('png')), { file: 'images/a.png' });
  assert.ok(existsSync(join(root, 'Accelerate', '앞으로 나아가라', 'html', 'images', 'a.png')));
  // 맥에서 올린 NFD 이름의 파일·대문자 HTML 폴더가 이미 있으면 나란히 새로 만들지 않고 그 파일에 새 판을 쓴다
  mkdirSync(join(root, 'Mac', 'Book', 'HTML'), { recursive: true });
  writeFileSync(join(root, 'Mac', 'Book', 'HTML', `${nfd('교사용')}.html`), 'OLD');
  assert.deepEqual(await writeHtmlFile(root, 'Mac/Book', '교사용.html', Buffer.from('NEW')), { file: '교사용.html' });
  assert.deepEqual(readdirSync(join(root, 'Mac', 'Book')), ['HTML']);
  assert.deepEqual(readdirSync(join(root, 'Mac', 'Book', 'HTML')), [`${nfd('교사용')}.html`]);
  assert.equal(readFileSync(join(root, 'Mac', 'Book', 'HTML', `${nfd('교사용')}.html`), 'utf8'), 'NEW');
  // images 는 이름 그대로 (읽는 쪽과 같게): Images/ 가 있어도 images/ 에 쓴다
  mkdirSync(join(root, 'Mac', 'Book', 'HTML', 'Images'));
  writeFileSync(join(root, 'Mac', 'Book', 'HTML', 'book.json'), '{}');
  await writeHtmlFile(root, 'Mac/Book', 'images/a.png', Buffer.from('png'));
  assert.ok(await resolveSourceFile(root, 'Mac/Book', 'images/a.png', 'html'));
  // html/ 이나 images/ 가 링크면 쓰지 않는다
  mkdirSync(join(root, 'Links', 'A'), { recursive: true });
  symlinkSync(outside, join(root, 'Links', 'A', 'html'));
  assert.equal((await writeHtmlFile(root, 'Links/A', 'book.json', Buffer.from('{}'))).status, 409);
  mkdirSync(join(root, 'Links', 'B', 'html'), { recursive: true });
  symlinkSync(outside, join(root, 'Links', 'B', 'html', 'images'));
  assert.equal((await writeHtmlFile(root, 'Links/B', 'images/a.png', Buffer.from('x'))).status, 409);
  // 막는 것: 링크 폴더, 작업 폴더·설치파일 폴더, 위로 나가기, 너무 깊은 곳, 빈 파일
  assert.equal((await writeHtmlFile(root, 'Linked/x', 'book.json', Buffer.from('{}'))).status, 409);
  assert.deepEqual(readdirSync(outside), []);
  for (const bad of ['../x', 'Mobilize/source', '월코 소스북 설치파일/x', 'a/b/c/d/e', '_archive/x']) assert.equal((await writeHtmlFile(root, bad, 'book.json', Buffer.from('{}'))).status, 400, bad);
  assert.equal((await writeHtmlFile(root, 'Mobilize/x', 'book.json', Buffer.alloc(0))).status, 400);

  // 서버: 쓰기 꺼져 있으면 403, 켜면 쓰고 모듈 목록을 바로 새로 읽는다
  const off = createLibraryServer({ directory: root, token: TOKEN }).listen(0);
  t.after(() => off.close());
  const put = (srv, q, body, tok = TOKEN) => fetch(`http://127.0.0.1:${srv.address().port}/upload?${q}`, { method: 'PUT', headers: { Authorization: `Bearer ${tok}` }, body });
  const q = (folder, file) => `path=${encodeURIComponent(folder)}&file=${encodeURIComponent(file)}`;
  assert.equal((await put(off, q('New/책', 'book.json'), '{}')).status, 403);
  // 홈페이지는 쓰기 꺼짐(403)을 예전 판(501)과 다르게 알린다 — 아래에서 확인
  const on = createLibraryServer({ directory: root, token: TOKEN, write: true }).listen(0);
  t.after(() => on.close());
  assert.equal((await put(on, q('New/책', 'book.json'), '{}', 'bad')).status, 401);
  const before = await (await fetch(`http://127.0.0.1:${on.address().port}/modules`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json();
  assert.ok(!before.modules.some(m => m.name === 'New'));
  assert.equal((await put(on, q('New/책', 'book.json'), '{"format":"wolko-book/1"}')).status, 200);
  const after = await (await fetch(`http://127.0.0.1:${on.address().port}/modules`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json();
  assert.deepEqual(after.modules.find(m => m.name === 'New').books, ['New/책']);

  // 홈페이지 API: 로그인, 이름 확인, NAS 에 전하기, 예전 NAS 프로그램이면 501
  const local = `http://127.0.0.1:${on.address().port}`;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, opts) => realFetch(String(url).replace('https://library.example.org', local), opts);
  t.after(() => { globalThis.fetch = realFetch; });
  const { env, token } = await envWith(CONFIG);
  const req = (tok, folder, file, body = 'x') => new Request(`https://x/api/sourcebook/modules/upload?${q(folder, file)}`, { method: 'PUT', headers: { Authorization: `Bearer ${tok}` }, body });
  assert.equal((await putUpload({ env, request: req('bad', 'New/책', 'a.html') })).status, 401);
  assert.equal((await putUpload({ env, request: req(token, 'New/책', 'run.sh') })).status, 400);
  assert.equal((await putUpload({ env, request: req(token, '../x', 'a.html') })).status, 400);
  assert.equal((await putUpload({ env, request: req(token, 'New/책', 'a.html', '') })).status, 400);
  const ok = await putUpload({ env, request: req(token, 'New/책', '12주 교사용.html', '<html>교사</html>') });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, file: '12주 교사용.html' });
  assert.equal(readFileSync(join(root, 'New', '책', 'html', '12주 교사용.html'), 'utf8'), '<html>교사</html>');
  globalThis.fetch = (url, opts) => realFetch(String(url).replace('https://library.example.org', `http://127.0.0.1:${off.address().port}`), opts);
  const writeOff = await putUpload({ env, request: req(token, 'New/책', 'a.html') });
  assert.equal(writeOff.status, 503);
  assert.match((await writeOff.json()).error, /쓰기가 꺼져/);
  globalThis.fetch = async () => new Response('Not found', { status: 404 }); // /upload 를 모르는 예전 NAS 프로그램
  const old = await putUpload({ env, request: req(token, 'New/책', 'a.html') });
  assert.equal(old.status, 501);
  assert.match((await old.json()).error, /예전 판/);
});

test('appModules: 「앱용 HTML 책」이 있으면 그 안의 HTML 책만 한 권씩, 없으면 PDF 만 뺀다', () => {
  const f = (path) => ({ path, name: path.split('/').pop(), size: 1, mtime: '' });
  const withRoot = cleanModules({ modules: [
    { name: 'Missing Piece', path: 'Missing Piece', files: [f('Missing Piece/a.pdf'), f('Missing Piece/b.docx')], books: ['Missing Piece/교사교육자료'] },
    { name: '확인용 PDF 책', path: '확인용 PDF 책', files: [f('확인용 PDF 책/x/y.pdf')] },
    { name: HTML_ROOT, path: nfd(HTML_ROOT), files: [f(`${HTML_ROOT}/안내.txt`)], books: [`${HTML_ROOT}/모빌라이즈 12과`, `${HTML_ROOT}/나의 이야기/12과`], mtime: 'T' },
    { name: '12과 공과책 구성안', path: '12과 공과책 구성안.pdf', file: true, files: [f('12과 공과책 구성안.pdf')] },
  ] }).modules;
  assert.deepEqual(withRoot.map(m => [m.name, m.path, m.books, m.files.length]), [
    ['모빌라이즈 12과', `${HTML_ROOT}/모빌라이즈 12과`, [`${HTML_ROOT}/모빌라이즈 12과`], 0],
    ['나의 이야기 / 12과', `${HTML_ROOT}/나의 이야기/12과`, [`${HTML_ROOT}/나의 이야기/12과`], 0],
  ]);
  const noRoot = appModules([
    { name: 'M', path: 'M', file: false, files: [f('M/a.pdf'), f('M/b.docx')], sources: [], books: [] },
    { name: 'P', path: 'P', file: false, files: [f('P/a.PDF')], sources: [], books: [] },
    { name: 'H', path: 'H', file: false, files: [f('H/a.pdf')], sources: [], books: ['H/책'] },
    { name: 'x', path: 'x.pdf', file: true, files: [f('x.pdf')], sources: [], books: [] },
  ]);
  assert.deepEqual(noRoot.map(m => [m.path, m.files.map(x => x.path), m.books]), [['M', ['M/b.docx'], []], ['H', [], ['H/책']]]);
});
