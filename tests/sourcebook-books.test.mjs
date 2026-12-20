// 월코 소스북 공유 책장 API (functions/api/sourcebook/books*, presence) — 내장 SQLite 로 D1 을 흉내 낸다
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from './helpers/campteam-fakes.mjs';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';
import { onRequestGet as listGet, onRequestPost as createPost } from '../functions/api/sourcebook/books/index.js';
import { onRequestGet as bookGet, onRequestPut as bookPut, onRequestDelete as bookDelete } from '../functions/api/sourcebook/books/[id].js';
import { onRequestPost as runPost } from '../functions/api/sourcebook/books/[id]/run.js';
import { onRequestPost as presencePost } from '../functions/api/sourcebook/presence.js';
import { runLock, summarize, cleanBody, RUN_STALE_MS } from '../functions/lib/sourcebookBooks.js';
import { onRequestGet as teachFileGet } from '../functions/api/teach/file/[key].js';

const SECRET = 'test-secret';
const A = 'staff@wolko.org', B = 'helper@wolko.org';
function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { get: async (k, t) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => { m.set(k, v); } };
}
function setup() {
  const db = fakeD1({ seed: false });
  const env = {
    DB: db, ADMIN_PASSWORD: SECRET,
    CAMP_KV: kv({ [`hub:account:${A}`]: { email: A, status: 'approved', role: 'counselor', name: '김스태프' }, [`hub:account:${B}`]: { email: B, status: 'approved', role: 'counselor', name: '이도움' } }),
  };
  return { db, env };
}
const tok = (email) => createHubSessionToken(SECRET, email, 'counselor');
async function call(fn, env, email, { method = 'GET', path = '/api/sourcebook/books', body, params = {} } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (email) headers.Authorization = `Bearer ${await tok(email)}`;
  const request = new Request(`https://x${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const r = await fn({ env, request, params });
  return { status: r.status, body: await r.json() };
}
const book = (id = 'mabc-1a2b3c', extra = {}) => ({
  id, title: 'Dare to Share', sourceName: 'dts.docx', stage: 'organized', booklet: { theme: 'dawn', title: '', series: '' },
  sections: [{ id: 's1', title: 'One', blocks: [{ id: 'b1', type: 'paragraph', src: 'Hi', ko: '', status: 'pending' }, { id: 'b2', type: 'paragraph', src: 'There', ko: '저기', status: 'approved' }] }],
  ...extra,
});

test('로그인하지 않으면 책장을 볼 수 없다', async () => {
  const { env } = setup();
  assert.equal((await call(listGet, env, null)).status, 401);
  assert.equal((await call(createPost, env, null, { method: 'POST', body: { project: book() } })).status, 401);
});

test('올린 책이 다른 팀원 책장에도 요약과 함께 보이고, 같은 책을 두 번 올리면 409', async () => {
  const { env } = setup();
  const c = await call(createPost, env, A, { method: 'POST', body: { project: book() } });
  assert.equal(c.status, 201);
  assert.equal(c.body.rev, 1);
  const l = await call(listGet, env, B);
  assert.equal(l.status, 200);
  assert.equal(l.body.books.length, 1);
  const b = l.body.books[0];
  assert.equal(b.title, 'Dare to Share');
  assert.equal(b.theme, 'dawn');
  assert.equal(b.total, 2);
  assert.equal(b.translated, 1);
  assert.deepEqual(b.createdBy, { email: A, name: '김스태프' });
  assert.equal(b.body, undefined, '목록에는 본문을 싣지 않는다');
  const again = await call(createPost, env, B, { method: 'POST', body: { project: book() } });
  assert.equal(again.status, 409);
  assert.equal(again.body.exists, true);
});

test('판 번호가 같을 때만 저장되고, 늦은 저장은 409 와 지금 판을 받는다', async () => {
  const { env } = setup();
  await call(createPost, env, A, { method: 'POST', body: { project: book() } });
  const p = { id: 'mabc-1a2b3c', path: '/api/sourcebook/books/mabc-1a2b3c' };
  const params = { id: p.id };
  const g = await call(bookGet, env, B, { path: p.path, params });
  assert.equal(g.body.rev, 1);
  const mine = structuredClone(g.body.project);
  Object.assign(mine.sections[0].blocks[0], { ko: '안녕', status: 'translated' });
  const ok = await call(bookPut, env, B, { method: 'PUT', path: p.path, params, body: { rev: 1, project: { ...mine, _meta: { rev: 1 }, conflicts: [1] } } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.rev, 2);
  const stale = await call(bookPut, env, A, { method: 'PUT', path: p.path, params, body: { rev: 1, project: book() } });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.rev, 2);
  assert.equal(stale.body.project.sections[0].blocks[0].ko, '안녕');
  assert.equal(stale.body.project._meta, undefined, '프로그램 안쪽 값은 저장하지 않는다');
  assert.equal(stale.body.project.conflicts, undefined);
  assert.deepEqual(stale.body.updatedBy, { email: B, name: '이도움' });
  const same = await call(bookGet, env, A, { path: `${p.path}?ifRev=2`, params });
  assert.equal(same.body.same, true);
  assert.equal(same.body.project, undefined);
  const list = await call(listGet, env, A);
  assert.equal(list.body.books[0].translated, 2, '저장할 때 요약도 새로 적는다');
});

test('잘못된 책은 받지 않는다: id 가 다르거나, 판 번호가 없거나, 너무 크면', async () => {
  const { env } = setup();
  await call(createPost, env, A, { method: 'POST', body: { project: book() } });
  const params = { id: 'mabc-1a2b3c' };
  assert.equal((await call(bookPut, env, A, { method: 'PUT', params, body: { rev: 1, project: book('other-1') } })).status, 400);
  assert.equal((await call(bookPut, env, A, { method: 'PUT', params, body: { project: book() } })).status, 400);
  assert.equal((await call(createPost, env, A, { method: 'POST', body: { project: book('Bad/ID') } })).status, 400);
  assert.equal((await call(createPost, env, A, { method: 'POST', body: { project: { id: 'x-1' } } })).status, 400);
  const huge = book('big-1', { pad: 'x'.repeat(1_900_000) });
  assert.equal((await call(createPost, env, A, { method: 'POST', body: { project: huge } })).status, 413);
});

test('지운 책은 책장과 저장에서 빠지지만 서버에는 표시만 남는다', async () => {
  const { env, db } = setup();
  await call(createPost, env, A, { method: 'POST', body: { project: book() } });
  const params = { id: 'mabc-1a2b3c' };
  assert.equal((await call(bookDelete, env, B, { method: 'DELETE', params })).body.removed, true);
  assert.equal((await call(listGet, env, A)).body.books.length, 0);
  assert.equal((await call(bookGet, env, A, { params })).status, 404);
  assert.equal((await call(bookPut, env, A, { method: 'PUT', params, body: { rev: 1, project: book() } })).status, 404);
  const row = db.sqlite.prepare('SELECT deletedBy FROM sourcebook_books WHERE id = ?').get('mabc-1a2b3c');
  assert.equal(row.deletedBy, B);
});

test('한 책은 한 컴퓨터만 번역한다: 다른 컴퓨터는 409, 소식이 2분 끊기면 넘겨받는다', async () => {
  const { env } = setup();
  await call(createPost, env, A, { method: 'POST', body: { project: book() } });
  const params = { id: 'mabc-1a2b3c' };
  const devA = 'device-aaaa-1111', devB = 'device-bbbb-2222';
  assert.equal((await call(runPost, env, A, { method: 'POST', params, body: { action: 'start', kind: 'translate', device: devA } })).status, 200);
  const busy = await call(runPost, env, B, { method: 'POST', params, body: { action: 'start', kind: 'translate', device: devB } });
  assert.equal(busy.status, 409);
  assert.match(busy.body.error, /김스태프 님 컴퓨터에서 이 책을 번역하고 있어요/);
  // 남의 자리는 끝낼 수 없다 (같은 컴퓨터 id 를 알아도 사람이 다르면)
  await call(runPost, env, B, { method: 'POST', params, body: { action: 'end', device: devA } });
  const l = await call(listGet, env, B);
  assert.equal(l.body.books[0].run.name, '김스태프');
  assert.equal(l.body.books[0].run.kind, 'translate');
  assert.equal((await call(runPost, env, A, { method: 'POST', params, body: { action: 'beat', device: devA } })).status, 200);
  // 2분 넘게 소식이 없으면 다른 컴퓨터가 잡을 수 있다
  const later = Date.now() + RUN_STALE_MS + 5000;
  const sB = { email: B, name: '이도움' };
  assert.deepEqual(await runLock(env, sB, 'mabc-1a2b3c', { action: 'start', kind: 'revise', device: devB }, later), { ok: true });
  // 넘겨준 쪽의 beat 는 자리를 되찾지 못한다
  const lost = await call(runPost, env, A, { method: 'POST', params, body: { action: 'beat', device: devA } });
  assert.equal(lost.status, 409);
  await runLock(env, sB, 'mabc-1a2b3c', { action: 'end', device: devB }, later);
  assert.equal((await call(runPost, env, A, { method: 'POST', params, body: { action: 'start', kind: 'translate', device: devA } })).status, 200);
});

test('두 판 엮기도 자리를 잡는다: 다른 컴퓨터에는 엮고 있다고 알린다', async () => {
  const { env } = setup();
  await call(createPost, env, A, { method: 'POST', body: { project: book() } });
  const params = { id: 'mabc-1a2b3c' };
  assert.equal((await call(runPost, env, A, { method: 'POST', params, body: { action: 'start', kind: 'edition', device: 'device-aaaa-1111' } })).status, 200);
  const busy = await call(runPost, env, B, { method: 'POST', params, body: { action: 'start', kind: 'translate', device: 'device-bbbb-2222' } });
  assert.equal(busy.status, 409);
  assert.match(busy.body.error, /이 책을 엮고 있어요/);
  assert.equal(busy.body.busy.kind, 'edition');
  // 모르는 종류는 번역으로 적는다
  await call(runPost, env, A, { method: 'POST', params, body: { action: 'end', device: 'device-aaaa-1111' } });
  await call(runPost, env, A, { method: 'POST', params, body: { action: 'start', kind: 'weird', device: 'device-aaaa-1111' } });
  assert.equal((await call(listGet, env, B)).body.books[0].run.kind, 'translate');
});

test('누가 어느 책을 보고 있는지 책장에 보인다', async () => {
  const { env } = setup();
  await call(createPost, env, A, { method: 'POST', body: { project: book() } });
  assert.equal((await call(presencePost, env, B, { method: 'POST', path: '/api/sourcebook/presence', body: { device: 'device-bbbb-2222', bookId: 'mabc-1a2b3c' } })).status, 200);
  assert.equal((await call(presencePost, env, A, { method: 'POST', path: '/api/sourcebook/presence', body: { device: 'short' } })).status, 400);
  const l = await call(listGet, env, A);
  assert.deepEqual(l.body.books[0].viewers.map(v => v.name), ['이도움']);
  // 다른 사람이 같은 컴퓨터 id 로 덮어쓰지 못한다
  await call(presencePost, env, A, { method: 'POST', path: '/api/sourcebook/presence', body: { device: 'device-bbbb-2222', bookId: null } });
  assert.deepEqual((await call(listGet, env, A)).body.books[0].viewers.map(v => v.name), ['이도움']);
  await call(presencePost, env, B, { method: 'POST', path: '/api/sourcebook/presence', body: { device: 'device-bbbb-2222', bookId: null } });
  assert.deepEqual((await call(listGet, env, A)).body.books[0].viewers, []);
});

test('함께 고치기: 지금 어느 글을 고치는지(editing)가 보는 사람 목록에 실린다, 예전 표에는 칸을 더한다', async () => {
  const { env, db } = setup();
  await call(createPost, env, A, { method: 'POST', body: { project: book() } });
  // 예전에 만든 표 (editing 칸 없음)
  db.sqlite.exec('DROP TABLE IF EXISTS sourcebook_presence; CREATE TABLE sourcebook_presence (device TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT, bookId TEXT, at TEXT NOT NULL)');
  const p = { method: 'POST', path: '/api/sourcebook/presence' };
  assert.equal((await call(presencePost, env, B, { ...p, body: { device: 'device-bbbb-2222', bookId: 'mabc-1a2b3c', editing: 'html:12' } })).status, 200);
  let g = await call(bookGet, env, A, { path: '/api/sourcebook/books/mabc-1a2b3c', params: { id: 'mabc-1a2b3c' } });
  assert.deepEqual(g.body.viewers.map(v => [v.name, v.editing]), [['이도움', 'html:12']]);
  // 이상한 값은 적지 않고, 책을 닫으면 지운다
  await call(presencePost, env, B, { ...p, body: { device: 'device-bbbb-2222', bookId: 'mabc-1a2b3c', editing: 'a\nb' } });
  g = await call(bookGet, env, A, { path: '/api/sourcebook/books/mabc-1a2b3c', params: { id: 'mabc-1a2b3c' } });
  assert.equal(g.body.viewers[0].editing, null);
  await call(presencePost, env, B, { ...p, body: { device: 'device-bbbb-2222', bookId: null, editing: 'content.py:3' } });
  assert.equal(db.sqlite.prepare('SELECT editing FROM sourcebook_presence').get().editing, null);
});

test('표가 아직 없으면 처음 쓸 때 만든다', async () => {
  const { env, db } = setup();
  db.sqlite.exec('DROP TABLE sourcebook_books; DROP TABLE sourcebook_presence;');
  assert.deepEqual((await call(listGet, env, A)).body.books, []);
  db.sqlite.exec('DROP TABLE sourcebook_books; DROP TABLE sourcebook_presence;');
  assert.equal((await call(createPost, env, A, { method: 'POST', body: { project: book() } })).status, 201);
});

test('summarize: HTML 책 카드 (표지 그림·판·과 수)', () => {
  const s = summarize({ title: 'x', stage: 'finished', cover: { c: 'abc123def' }, finished: { html: true, editions: ['교사용', '학생용'], lessons: 12 } });
  assert.equal(s.cover, 'abc123def');
  assert.deepEqual(s.editions, ['교사용', '학생용']);
  assert.equal(s.lessons, 12);
  assert.equal(summarize({ title: 'x', cover: { c: '../bad' } }).cover, undefined);
});

test('summarize / cleanBody', () => {
  assert.deepEqual(summarize(book()), { title: 'Dare to Share', sourceName: 'dts.docx', stage: 'organized', theme: 'dawn', series: '', bookTitle: '', total: 2, translated: 1, approved: 1 });
  assert.deepEqual(Object.keys(cleanBody({ id: 'a', _meta: 1, conflicts: [], undoRefused: true, sections: [] })), ['id', 'sections']);
  // NAS 모듈 파일로 만든 책은 그 경로를 목록에 함께 적는다
  assert.equal(summarize({ ...book(), from: { module: 'Missing Piece', path: 'Missing Piece/노트.docx' } }).fromPath, 'Missing Piece/노트.docx');
  assert.equal('fromPath' in summarize(book()), false);
});

// ── 큰 파일(원본·책자 PDF)은 홈페이지 NAS 통로로 NAS 에 ─────────────
import { onRequestPost as filePost } from '../functions/api/sourcebook/books/[id]/files/index.js';
import { onRequestGet as fileGet } from '../functions/api/sourcebook/books/[id]/files/[key].js';

function fakeNas(t) {
  const files = new Map();
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const key = String(url).split('/files/')[1];
    calls.push({ url: String(url), method: init.method || 'GET', auth: new Headers(init.headers).get('Authorization') });
    if ((init.method || 'GET') === 'PUT') { files.set(key, { bytes: new Uint8Array(await new Response(init.body).arrayBuffer()), headers: new Headers(init.headers) }); return new Response('Stored', { status: 201 }); }
    const f = files.get(key);
    return f ? new Response(f.bytes, { status: 200, headers: { 'content-length': String(f.bytes.length) } }) : new Response('nf', { status: 404 });
  });
  return { files, calls };
}
const NAS_ENV = { TEACH_NAS_URL: 'https://nas.example.org/', TEACH_NAS_TOKEN: 'x'.repeat(40) };
async function upload(env, email, id, { name = '원본 Dare.docx', kind = 'source', bytes = new TextEncoder().encode('DOCX-BYTES') } = {}) {
  const headers = { Authorization: `Bearer ${await tok(email)}`, 'X-Wolko-Filename': encodeURIComponent(name), 'X-Sourcebook-Kind': kind, 'Content-Length': String(bytes.length) };
  const request = new Request(`https://x/api/sourcebook/books/${id}/files`, { method: 'POST', headers, body: bytes });
  const r = await filePost({ env, request, params: { id } });
  return { status: r.status, body: await r.json() };
}

test('원본 파일은 NAS 통로로 올라가고, 책에 적힌 파일만 다른 팀원이 받을 수 있다', async (t) => {
  const { env } = setup();
  Object.assign(env, NAS_ENV);
  const nas = fakeNas(t);
  await call(createPost, env, A, { method: 'POST', body: { project: book() } });
  const up = await upload(env, A, 'mabc-1a2b3c');
  assert.equal(up.status, 201);
  assert.match(up.body.key, /^private-[a-f0-9-]{36}\.docx$/);
  // 로그인 없이 받는 공개 길(teach/file)로는 열리지 않는다
  const pub = await teachFileGet({ env, request: new Request('https://x'), params: { key: up.body.key } });
  assert.notEqual(pub.status, 200);
  assert.equal(nas.calls.length, 1, '공개 길은 NAS 에 묻지도 않는다');
  assert.equal(up.body.name, '원본 Dare.docx');
  assert.equal(up.body.by.name, '김스태프');
  assert.equal(nas.calls[0].url, `https://nas.example.org/files/${up.body.key}`);
  assert.equal(nas.calls[0].auth, `Bearer ${'x'.repeat(40)}`);
  assert.match(nas.files.get(up.body.key).headers.get('Content-Disposition'), /filename\*=UTF-8''/);
  const params = { id: 'mabc-1a2b3c', key: up.body.key };
  // 책에 적기 전에는 받을 수 없다
  const before = await fileGet({ env, request: new Request('https://x', { headers: { Authorization: `Bearer ${await tok(B)}` } }), params });
  assert.equal(before.status, 404);
  const cur = (await call(bookGet, env, A, { params: { id: 'mabc-1a2b3c' } })).body;
  await call(bookPut, env, A, { method: 'PUT', params: { id: 'mabc-1a2b3c' }, body: { rev: cur.rev, project: { ...cur.project, files: [up.body] } } });
  const got = await fileGet({ env, request: new Request('https://x', { headers: { Authorization: `Bearer ${await tok(B)}` } }), params });
  assert.equal(got.status, 200);
  assert.equal(await got.text(), 'DOCX-BYTES');
  assert.match(got.headers.get('Content-Disposition'), /^attachment;/);
  assert.equal((await fileGet({ env, request: new Request('https://x'), params })).status, 401);
});

test('파일 올리기: 허용하지 않는 형식·종류, 없는 책, NAS 미연결은 거절한다', async (t) => {
  const { env } = setup();
  await call(createPost, env, A, { method: 'POST', body: { project: book() } });
  assert.equal((await upload(env, A, 'mabc-1a2b3c')).status, 503, 'NAS 설정이 없으면');
  Object.assign(env, NAS_ENV);
  fakeNas(t);
  assert.equal((await upload(env, A, 'mabc-1a2b3c', { name: 'run.exe' })).status, 400);
  assert.equal((await upload(env, A, 'mabc-1a2b3c', { kind: 'other' })).status, 400);
  assert.equal((await upload(env, A, 'nope-1')).status, 404);
  assert.equal((await upload(env, A, 'mabc-1a2b3c', { name: '책자.pdf', kind: 'pdf' })).status, 201);
});

test('책장 목록은 완성본이 HTML 책인지(html) 알려 준다 — 앱은 PDF 로만 된 완성본을 숨긴다', async () => {
  const { env } = setup();
  await call(createPost, env, A, { method: 'POST', body: { project: book('mabc-000001') } });
  await call(createPost, env, A, { method: 'POST', body: { project: book('mabc-000002', { stage: 'finished', sections: [], finished: { ref: 'M/a.pdf', items: [] } }) } });
  await call(createPost, env, A, { method: 'POST', body: { project: book('mabc-000003', { stage: 'finished', sections: [], finished: { ref: '앱용 HTML 책/X', html: true, items: [] } }) } });
  const l = await call(listGet, env, B);
  const by = Object.fromEntries(l.body.books.map(b => [b.id, b.html]));
  assert.deepEqual(by, { 'mabc-000001': undefined, 'mabc-000002': false, 'mabc-000003': true });
});

test('NAS 폴더가 사라져 앱이 내린 책은 폴더가 다시 오면 되살아나고, 사람이 뺀 책은 다시 꽂지 않는다', async () => {
  const { env, db } = setup();
  const nas = (id, path) => book(id, { stage: 'finished', from: { module: 'x', path }, finished: { html: true, ref: path } });
  const A1 = nas('nas-aaaa1111', '앱용 HTML 책/가'), B1 = nas('nas-bbbb2222', '앱용 HTML 책/나');
  await call(createPost, env, A, { method: 'POST', body: { project: A1, auto: true } });
  await call(createPost, env, A, { method: 'POST', body: { project: B1, auto: true } });
  // 가: NAS 에서 사라져 앱이 내림 · 나: 사람이 뺌
  const gone = await call(bookDelete, env, A, { method: 'DELETE', params: { id: A1.id }, path: `/api/sourcebook/books/${A1.id}?reason=nas-gone` });
  assert.equal(gone.body.removed, true);
  assert.equal(db.sqlite.prepare('SELECT deletedBy FROM sourcebook_books WHERE id = ?').get(A1.id).deletedBy, 'nas-gone');
  await call(bookDelete, env, B, { method: 'DELETE', params: { id: B1.id } });
  assert.equal((await call(listGet, env, A)).body.books.length, 0);
  // 폴더가 돌아와 자동 꽂기: 가는 예전 자리(몸 그대로)가 되살아나 409 exists(deleted 아님) → 앱이 서버 것을 받는다
  const back = await call(createPost, env, A, { method: 'POST', body: { project: { ...A1, title: '새 몸' }, auto: true } });
  assert.equal(back.status, 409);
  assert.equal(back.body.deleted, false);
  const got = await call(bookGet, env, A, { params: { id: A1.id } });
  assert.equal(got.status, 200);
  assert.equal(got.body.project.title, 'Dare to Share');
  // 나: 사람이 뺐으니 자동으로는 다시 꽂지 않는다
  assert.equal((await call(createPost, env, A, { method: 'POST', body: { project: B1, auto: true } })).body.deleted, true);
  assert.deepEqual((await call(listGet, env, A)).body.books.map(b => b.id), [A1.id]);
});
