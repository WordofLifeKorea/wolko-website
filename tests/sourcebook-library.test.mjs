import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLibraryServer, scanLibrary, resolvePath } from '../nas/sourcebook-library/server.mjs';
import { onRequestGet as listModules } from '../functions/api/sourcebook/modules/index.js';
import { onRequestGet as getModuleFile } from '../functions/api/sourcebook/modules/file.js';
import { libraryConfig, cleanLibraryPath, cleanModules } from '../functions/lib/sourcebookLibrary.js';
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
  const out = cleanModules({ modules: [{ name: 'M', path: 'M', file: false, files: [{ path: 'M/a.pdf', name: 'a.pdf', size: 3, mtime: '2026-12-16T00:00:00.000Z', extra: 1 }, { path: '../x.pdf', name: 'x.pdf', size: 1 }], bytes: 3 }, { name: '', files: [] }, 'junk'], scannedAt: 'T' });
  assert.equal(out.modules.length, 1);
  assert.deepEqual(out.modules[0].files, [{ path: 'M/a.pdf', name: 'a.pdf', size: 3, mtime: '2026-12-16T00:00:00.000Z' }]);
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
  assert.equal(list.modules.length, 4);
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
