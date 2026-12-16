'use strict';
// 공유 책장(src/lib/shelf.js) — 서버 대신 메모리 가짜를 쓴다
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createShelf, cleanProject } = require('../src/lib/shelf');
const { ApiError } = require('../src/lib/api');

/** 판 번호(rev)를 지키는 가짜 서버. other() 로 다른 분이 고친 것을 흉내 낸다 */
function fakeApi() {
  const books = new Map();
  const calls = [];
  let online = true;
  const offline = () => { if (!online) throw new ApiError('인터넷 연결을 확인해 주세요.', 0); };
  const api = {
    calls,
    setOnline(v) { online = v; },
    other(id, fn) { const b = books.get(id); fn(b.project); b.rev++; b.updatedBy = { email: 'b@wolko.org', name: '이도움' }; },
    raw: (id) => books.get(id),
    async listBooks() { offline(); return { books: [...books.values()].map(b => ({ id: b.project.id, rev: b.rev, title: b.project.title })), me: { email: 'a@wolko.org' } }; },
    async getBook(id, ifRev) {
      offline(); calls.push(['get', id, ifRev]);
      const b = books.get(id);
      if (!b) throw new ApiError('없음', 404);
      if (ifRev && Number(ifRev) === b.rev) return { id, rev: b.rev, same: true, run: null, viewers: [{ device: 'd2', name: '이도움' }] };
      return { id, rev: b.rev, project: JSON.parse(JSON.stringify(b.project)), updatedBy: b.updatedBy || null, updatedAt: 'now', run: null, viewers: [] };
    },
    async createBook(project) {
      offline();
      if (books.has(project.id)) throw new ApiError('이미 있음', 409, { exists: true, rev: books.get(project.id).rev });
      books.set(project.id, { rev: 1, project: JSON.parse(JSON.stringify(project)) });
      return { rev: 1, updatedAt: 'now' };
    },
    async putBook(id, rev, project) {
      offline(); calls.push(['put', id, rev]);
      const b = books.get(id);
      if (b.rev !== rev) throw new ApiError('그사이 바뀜', 409, { conflict: true, rev: b.rev, project: JSON.parse(JSON.stringify(b.project)), updatedBy: b.updatedBy });
      b.rev++; b.project = JSON.parse(JSON.stringify(project));
      return { rev: b.rev, updatedAt: 'now' };
    },
    async deleteBook(id) { books.delete(id); return { ok: true }; },
  };
  return api;
}
const book = (id = 'k1-abc') => ({ id, title: 'T', sections: [{ id: 's1', title: 'S', blocks: [{ id: 'b1', src: 'a', ko: '', status: 'pending' }, { id: 'b2', src: 'b', ko: '', status: 'pending' }] }] });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-'));

test('다른 분이 먼저 저장했으면 지금 판에 내 고침을 다시 얹는다 (둘 다 남음)', async () => {
  const api = fakeApi();
  const shelf = createShelf({ api, cacheDir: tmp(), device: 'd1' });
  await shelf.create(book());
  api.other('k1-abc', (p) => { p.sections[0].blocks[1].ko = '남이 씀'; });
  let runs = 0;
  const saved = await shelf.update('k1-abc', (p) => { runs++; p.sections[0].blocks[0].ko = '내가 씀'; });
  assert.equal(runs, 2, '판이 달라 한 번 더 얹음');
  assert.equal(saved._meta.rev, 3);
  const server = api.raw('k1-abc').project.sections[0].blocks;
  assert.deepEqual(server.map(b => b.ko), ['내가 씀', '남이 씀']);
});

test('한 책의 저장은 차례로: 동시에 고쳐도 서로 덮지 않는다', async () => {
  const api = fakeApi();
  const shelf = createShelf({ api, cacheDir: tmp(), device: 'd1' });
  await shelf.create(book());
  await Promise.all([
    shelf.update('k1-abc', (p) => { p.sections[0].blocks[0].ko = '하나'; }),
    shelf.update('k1-abc', (p) => { p.sections[0].blocks[1].ko = '둘'; }),
  ]);
  assert.deepEqual(api.raw('k1-abc').project.sections[0].blocks.map(b => b.ko), ['하나', '둘']);
  assert.equal(api.calls.filter(c => c[0] === 'put').length, 2, '판이 꼬이지 않아 다시 보낼 일이 없음');
});

test('fn 이 false 면 저장하지 않고, _meta 같은 화면용 값은 서버에 보내지 않는다', async () => {
  const api = fakeApi();
  const shelf = createShelf({ api, cacheDir: tmp(), device: 'd1' });
  await shelf.create(book());
  const r = await shelf.update('k1-abc', () => false);
  assert.equal(r._meta.rev, 1);
  assert.equal(api.calls.filter(c => c[0] === 'put').length, 0);
  await shelf.update('k1-abc', (p) => { p._meta = { x: 1 }; p.conflicts = [1]; p.title = 'T2'; });
  const sent = api.raw('k1-abc').project;
  assert.equal(sent.title, 'T2');
  assert.equal(sent._meta, undefined);
  assert.equal(sent.conflicts, undefined);
  assert.deepEqual(Object.keys(cleanProject({ a: 1, _b: 2, undoRefused: true })), ['a']);
});

test('poll: 같은 판이면 본문 없이 보는 사람만, 바뀌었으면 새 판', async () => {
  const api = fakeApi();
  const shelf = createShelf({ api, cacheDir: tmp(), device: 'd1' });
  await shelf.create(book());
  const same = await shelf.poll('k1-abc', 1);
  assert.equal(same.same, true);
  assert.equal(same.viewers[0].name, '이도움');
  api.other('k1-abc', (p) => { p.title = 'B가 바꿈'; });
  const fresh = await shelf.poll('k1-abc', 1);
  assert.equal(fresh.project.title, 'B가 바꿈');
  assert.equal(fresh.project._meta.rev, 2);
  assert.equal(fresh.project._meta.updatedBy.name, '이도움');
});

test('인터넷이 끊기면 마지막으로 받은 책장과 책을 읽기 전용으로 보여 준다', async () => {
  const api = fakeApi();
  const dir = tmp();
  const shelf = createShelf({ api, cacheDir: dir, device: 'd1' });
  await shelf.create(book());
  await shelf.list();
  api.setOnline(false);
  const l = await shelf.list();
  assert.equal(l.offline, true);
  assert.equal(l.books.length, 1);
  // 다시 켠 프로그램(메모리 캐시 없음)도 디스크에 남긴 판을 읽는다
  const again = createShelf({ api, cacheDir: dir, device: 'd1' });
  const p = await again.load('k1-abc');
  assert.equal(p._meta.offline, true);
  assert.equal(p.title, 'T');
  await assert.rejects(again.update('k1-abc', (x) => { x.title = '못 씀'; }), /인터넷 연결이 없어/);
});

test('이미 올린 책을 다시 올리면(예전 컴퓨터 책 옮기기) 서버 것을 받아 온다', async () => {
  const api = fakeApi();
  const shelf = createShelf({ api, cacheDir: tmp(), device: 'd1' });
  await shelf.create(book());
  api.other('k1-abc', (p) => { p.title = '서버 판'; });
  const r = await shelf.create({ ...book(), title: '옛 판' });
  assert.equal(r.title, '서버 판');
  assert.equal(r._meta.rev, 2);
});

test('잘못된 id 는 캐시 파일 이름으로 쓰지 않는다', async () => {
  const api = fakeApi();
  const shelf = createShelf({ api, cacheDir: tmp(), device: 'd1' });
  await assert.rejects(shelf.update('../../etc', () => {}), /잘못된 책 id/);
});
