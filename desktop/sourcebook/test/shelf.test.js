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
  let failPuts = []; // 다음 저장들이 이 status 로 실패한다
  const offline = () => { if (!online) throw new ApiError('인터넷 연결을 확인해 주세요.', 0); };
  const api = {
    calls,
    failPut(...statuses) { failPuts.push(...statuses); },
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
      if (failPuts.length) { const st = failPuts.shift(); throw new ApiError(st === 413 ? '책이 너무 커서 저장하지 못했어요.' : '서버 오류', st); }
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
let me = 'a@wolko.org'; // 지금 로그인한 사람

test('다른 분이 먼저 저장했으면 지금 판에 내 고침을 다시 얹는다 (둘 다 남음)', async () => {
  const api = fakeApi();
  const shelf = createShelf({ api, cacheDir: tmp(), device: 'd1', user: () => me });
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
  const shelf = createShelf({ api, cacheDir: tmp(), device: 'd1', user: () => me });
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
  const shelf = createShelf({ api, cacheDir: tmp(), device: 'd1', user: () => me });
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
  const shelf = createShelf({ api, cacheDir: tmp(), device: 'd1', user: () => me });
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
  const shelf = createShelf({ api, cacheDir: dir, device: 'd1', user: () => me });
  await shelf.create(book());
  await shelf.list();
  api.setOnline(false);
  const l = await shelf.list();
  assert.equal(l.offline, true);
  assert.equal(l.books.length, 1);
  // 다시 켠 프로그램(메모리 캐시 없음)도 디스크에 남긴 판을 읽는다
  const again = createShelf({ api, cacheDir: dir, device: 'd1', user: () => me });
  const p = await again.load('k1-abc');
  assert.equal(p._meta.offline, true);
  assert.equal(p.title, 'T');
  await assert.rejects(again.update('k1-abc', (x) => { x.title = '못 씀'; }), /인터넷 연결이 없어/);
});

test('이미 올린 책을 다시 올리면(예전 컴퓨터 책 옮기기) 서버 것을 받아 온다', async () => {
  const api = fakeApi();
  const shelf = createShelf({ api, cacheDir: tmp(), device: 'd1', user: () => me });
  await shelf.create(book());
  api.other('k1-abc', (p) => { p.title = '서버 판'; });
  const r = await shelf.create({ ...book(), title: '옛 판' });
  assert.equal(r.title, '서버 판');
  assert.equal(r._meta.rev, 2);
});

test('잘못된 id 는 캐시 파일 이름으로 쓰지 않는다', async () => {
  const api = fakeApi();
  const shelf = createShelf({ api, cacheDir: tmp(), device: 'd1', user: () => me });
  await assert.rejects(shelf.update('../../etc', () => {}), /잘못된 책 id/);
});

// 끊긴 동안 고친 것: 이 컴퓨터에 두었다가 연결되면 차례로 보낸다
const setKo = ({ blockId, ko }) => (p) => { const b = p.sections[0].blocks.find(x => x.id === blockId); if (!b) return false; b.ko = ko; };
const keepIfSame = ({ blockId, ko, base }) => (p) => {
  const b = p.sections[0].blocks.find(x => x.id === blockId);
  if (b.ko !== base) { p.sections[0].blocks.push({ id: `memo-${blockId}`, src: '', ko: `끊긴 동안 쓴 글: ${ko}`, status: 'pending' }); return; }
  b.ko = ko;
};

test('끊긴 동안 고친 것은 이 컴퓨터 판에 보이고, 껐다 켜도 남았다가 연결되면 올라간다', async () => {
  const api = fakeApi();
  const dir = tmp();
  const mutations = { set: setKo };
  const shelf = createShelf({ api, cacheDir: dir, device: 'd1', user: () => me, mutations });
  await shelf.create(book());
  api.setOnline(false);
  const payload = { blockId: 'b1', ko: '끊긴 동안 씀' };
  const v = await shelf.update('k1-abc', setKo(payload), { op: 'set', payload });
  assert.equal(v._meta.offline, true);
  assert.equal(v._meta.unsent, 1);
  assert.equal(v.sections[0].blocks[0].ko, '끊긴 동안 씀', '화면에는 바로 보인다');
  assert.equal(api.raw('k1-abc').project.sections[0].blocks[0].ko, '', '서버에는 아직 없다');
  // 프로그램을 껐다 켬
  const again = createShelf({ api, cacheDir: dir, device: 'd1', user: () => me, mutations });
  assert.equal(again.pending(), 1);
  assert.equal((await again.flush()).sent, 0, '아직 끊겨 있으면 그대로 둔다');
  assert.equal(again.pending(), 1);
  api.setOnline(true);
  api.other('k1-abc', (p) => { p.sections[0].blocks[1].ko = '그사이 남이 씀'; });
  const r = await again.flush();
  assert.deepEqual(r, { sent: 1, dropped: 0, left: 0, ids: ['k1-abc'] });
  assert.deepEqual(api.raw('k1-abc').project.sections[0].blocks.map(b => b.ko), ['끊긴 동안 씀', '그사이 남이 씀'], '둘 다 남는다');
  assert.equal(again.pending(), 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, '_outbox.json'), 'utf8')).length, 0);
});

test('연결된 뒤 고치면 끊긴 동안 고친 것을 먼저 보내고(차례 지킴), poll 도 먼저 보낸 뒤 받는다', async () => {
  const api = fakeApi();
  const mutations = { set: setKo };
  const shelf = createShelf({ api, cacheDir: tmp(), device: 'd1', user: () => me, mutations });
  await shelf.create(book());
  api.setOnline(false);
  const a = { blockId: 'b1', ko: '첫째' };
  await shelf.update('k1-abc', setKo(a), { op: 'set', payload: a });
  const b = { blockId: 'b1', ko: '둘째' };
  await shelf.update('k1-abc', setKo(b), { op: 'set', payload: b });
  api.setOnline(true);
  const c = { blockId: 'b2', ko: '연결 뒤' };
  await shelf.update('k1-abc', setKo(c), { op: 'set', payload: c });
  assert.deepEqual(api.raw('k1-abc').project.sections[0].blocks.map(x => x.ko), ['둘째', '연결 뒤']);
  assert.equal(shelf.pending(), 0);
  // poll 쪽
  api.setOnline(false);
  const d = { blockId: 'b2', ko: '끊김 2' };
  await shelf.update('k1-abc', setKo(d), { op: 'set', payload: d });
  api.setOnline(true);
  const r = await shelf.poll('k1-abc', 999);
  assert.equal(r.project.sections[0].blocks[1].ko, '끊김 2');
  assert.equal(r.project._meta.unsent, 0);
});

test('끊긴 동안 쓴 글이 그사이 남의 고침과 부딪치면 버리지 않는다 (고침 쪽이 정함)', async () => {
  const api = fakeApi();
  const mutations = { keep: keepIfSame };
  const shelf = createShelf({ api, cacheDir: tmp(), device: 'd1', user: () => me, mutations });
  await shelf.create(book());
  api.setOnline(false);
  const payload = { blockId: 'b1', ko: '내 글', base: '' };
  await shelf.update('k1-abc', keepIfSame(payload), { op: 'keep', payload });
  api.setOnline(true);
  api.other('k1-abc', (p) => { p.sections[0].blocks[0].ko = '남의 글'; });
  await shelf.flush();
  const blocks = api.raw('k1-abc').project.sections[0].blocks;
  assert.equal(blocks[0].ko, '남의 글');
  assert.equal(blocks.find(x => x.id === 'memo-b1').ko, '끊긴 동안 쓴 글: 내 글');
});

test('되살릴 수 없는 고침(번역 저장 등)은 끊기면 오류로 알린다', async () => {
  const api = fakeApi();
  const shelf = createShelf({ api, cacheDir: tmp(), device: 'd1', user: () => me, mutations: { set: setKo } });
  await shelf.create(book());
  api.setOnline(false);
  await assert.rejects(shelf.update('k1-abc', setKo({ blockId: 'b1', ko: 'x' })), /인터넷 연결이 없어/);
  assert.equal(shelf.pending(), 0);
});

test('서버가 잠깐 답하지 못하면(5xx·429) 끊긴 것처럼 이 컴퓨터에 두고, 보낼 때 같은 오류가 나도 버리지 않는다', async () => {
  const api = fakeApi();
  const mutations = { set: setKo };
  const dir = tmp();
  const shelf = createShelf({ api, cacheDir: dir, device: 'd1', user: () => me, mutations });
  await shelf.create(book());
  api.failPut(503);
  const v = await shelf.update('k1-abc', setKo({ blockId: 'b1', ko: '하나' }), { op: 'set', payload: { blockId: 'b1', ko: '하나' } });
  assert.equal(v._meta.unsent, 1, '503 이어도 쓴 글을 이 컴퓨터에 둔다');
  assert.equal(v.sections[0].blocks[0].ko, '하나');
  api.failPut(429);
  let r = await shelf.flush();
  assert.deepEqual([r.sent, r.dropped, r.left], [0, 0, 1], '보내다 429 가 나도 남겨 둔다');
  api.failPut(500);
  await assert.rejects(shelf.poll('k1-abc', 1));
  assert.equal(shelf.pending(), 1);
  r = await shelf.flush();
  assert.deepEqual([r.sent, r.dropped, r.left], [1, 0, 0]);
  assert.equal(api.raw('k1-abc').project.sections[0].blocks[0].ko, '하나');
  // 끊김이 아닌 오류(고칠 것을 받지 않음)는 그대로 알린다
  api.failPut(400);
  await assert.rejects(shelf.update('k1-abc', setKo({ blockId: 'b1', ko: '둘' }), { op: 'set', payload: { blockId: 'b1', ko: '둘' } }), /서버 오류/);
  assert.equal(shelf.pending(), 0);
});

test('서버가 받지 않는 고침(너무 큼·지운 책)만 목록에서 빼고, 쓴 글은 _dropped.json 에 남긴다', async () => {
  const api = fakeApi();
  const mutations = { set: setKo };
  const dir = tmp();
  const shelf = createShelf({ api, cacheDir: dir, device: 'd1', user: () => me, mutations });
  await shelf.create(book());
  api.setOnline(false);
  await shelf.update('k1-abc', setKo({ blockId: 'b1', ko: '아주 긴 글' }), { op: 'set', payload: { blockId: 'b1', ko: '아주 긴 글' } });
  await shelf.update('k1-abc', setKo({ blockId: 'b2', ko: '둘' }), { op: 'set', payload: { blockId: 'b2', ko: '둘' } });
  api.setOnline(true);
  api.failPut(413);
  const r = await shelf.flush();
  assert.deepEqual([r.sent, r.dropped, r.left], [1, 1, 0]);
  const dropped = JSON.parse(fs.readFileSync(path.join(dir, '_dropped.json'), 'utf8'));
  assert.equal(dropped.length, 1);
  assert.equal(dropped[0].payload.ko, '아주 긴 글');
  assert.match(dropped[0].error, /너무 커서/);
  assert.equal(api.raw('k1-abc').project.sections[0].blocks[1].ko, '둘', '뒤의 고침은 보낸다');
});

test('끊긴 동안 고친 것은 고친 사람이 로그인해 있을 때만 보낸다 (다른 계정 이름으로 올라가지 않게)', async () => {
  const api = fakeApi();
  const mutations = { set: setKo };
  const shelf = createShelf({ api, cacheDir: tmp(), device: 'd1', user: () => me, mutations });
  await shelf.create(book());
  api.setOnline(false);
  me = 'a@wolko.org';
  await shelf.update('k1-abc', setKo({ blockId: 'b1', ko: 'A 의 글' }), { op: 'set', payload: { blockId: 'b1', ko: 'A 의 글' } });
  api.setOnline(true);
  me = 'b@wolko.org';
  try {
    assert.equal(shelf.pending(), 0, 'B 에게는 보낼 것이 없다');
    const r = await shelf.flush();
    assert.equal(r.sent, 0);
    await shelf.update('k1-abc', setKo({ blockId: 'b2', ko: 'B 의 글' }));
    assert.equal(api.raw('k1-abc').project.sections[0].blocks[0].ko, '', 'A 의 글은 B 가 고칠 때 함께 올라가지 않는다');
  } finally { me = 'a@wolko.org'; }
  const r = await shelf.flush();
  assert.equal(r.sent, 1);
  assert.equal(api.raw('k1-abc').project.sections[0].blocks[0].ko, 'A 의 글');
});
