// 사무실 공용 대시보드(/dashboard) — 전용 열쇠, 화면 데이터, 화면에서 이름 눌러 신청/취소, 포탈과의 동기화 도장(rev)
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';
import { todayKst } from '../functions/lib/carDrive.js';
import { readBoardRev, bumpBoardRev } from '../functions/lib/boardRev.js';
import { BOARD_VERSION, buildBoard, memberIdOf, visibleDays } from '../functions/lib/officeBoard.js';
import * as State from '../functions/api/board/state.js';
import * as Sign from '../functions/api/board/signup.js';
import * as Key from '../functions/api/board/key.js';
import * as K from '../functions/api/kitchen/duty.js';
import * as D from '../functions/api/car/drive.js';
import * as KS from '../functions/api/kitchen/settings.js';

function memoryEnv(extra = {}) {
  const values = new Map();
  let reads = 0;
  return {
    ADMIN_PASSWORD: 'test-secret',
    values,
    get reads() { return reads; },
    CAMP_KV: {
      async get(key, type) { reads++; const v = values.get(key); if (v === undefined) return null; return type === 'json' ? JSON.parse(v) : v; },
      async put(key, value) { values.set(key, value); },
      async delete(key) { values.delete(key); },
      async list({ prefix = '' } = {}) { return { keys: [...values.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }; },
    },
    ...extra,
  };
}
async function addAccount(env, email, name, extra = {}) {
  await env.CAMP_KV.put(`hub:account:${email}`, JSON.stringify({ email, name, status: 'approved', phone: '010-1234-5678', campus: 'wolko', ...extra }));
  return createHubSessionToken(env.ADMIN_PASSWORD, email, extra.role || 'counselor');
}
const plusDays = (dateStr, n) => { const d = new Date(dateStr + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** 화면에 보이는 2주 안에서, 오늘 이후(오늘 포함) 가장 가까운 화~목 — 주방 점심·저녁과 차량이 모두 기본으로 열려 있는 날 */
function openDay(days, today) {
  return days.find(d => d >= today && [2, 3, 4].includes(new Date(d + 'T00:00:00Z').getUTCDay()));
}

async function world(extra = {}) {
  const env = memoryEnv(extra);
  const t = {
    a: await addAccount(env, 'a@wol.org', '가나다'),
    b: await addAccount(env, 'b@wol.org', '라마바'),
    c: await addAccount(env, 'c@wol.org', '사아자'),
    nophone: await addAccount(env, 'np@wol.org', '번호없음', { phone: '' }),
    jeju: await addAccount(env, 'jj@wol.org', '제주 멤버', { campus: 'jeju' }),
    pending: await addAccount(env, 'wait@wol.org', '대기 중', { status: 'pending' }),
    admin: await addAccount(env, 'hkim3@wol.org', '관리자'),
    master: await createHubSessionToken(env.ADMIN_PASSWORD, 'admin@wolko.org', 'master'),
  };
  const portal = (method, path, token, body) => new Request('https://t.co' + path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const made = await (await Key.onRequestPost({ env, request: portal('POST', '/api/board/key', t.master, {}) })).json();
  const key = made.key;
  const board = (method, path, body, k = key) => new Request('https://t.co' + path, { method, headers: { 'X-Board-Key': k, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const state = async (rev, k) => { const r = await State.onRequestGet({ env, request: board('GET', '/api/board/state' + (rev ? `?rev=${encodeURIComponent(rev)}` : ''), null, k) }); return { status: r.status, body: await r.json() }; };
  const add = async (body, k) => { const r = await Sign.onRequestPost({ env, request: board('POST', '/api/board/signup', body, k) }); return { status: r.status, body: await r.json() }; };
  const remove = async (q, k) => { const r = await Sign.onRequestDelete({ env, request: board('DELETE', '/api/board/signup?' + new URLSearchParams(q), null, k) }); return { status: r.status, body: await r.json() }; };
  const id = email => memberIdOf(env.ADMIN_PASSWORD, email);
  return { env, t, key, portal, state, add, remove, id };
}

test('전용 열쇠: 마스터·관리자만 만들고, 열쇠 없이는 화면 데이터도 신청도 안 된다', async () => {
  const w = await world();
  assert.match(w.key, /^[a-z0-9]{24,}$/);
  // 일반 멤버는 열쇠를 만들거나 볼 수 없다
  for (const tok of [w.t.a, w.t.jeju]) {
    assert.equal((await Key.onRequestPost({ env: w.env, request: w.portal('POST', '/api/board/key', tok, {}) })).status, 403);
    assert.equal((await Key.onRequestGet({ env: w.env, request: w.portal('GET', '/api/board/key', tok) })).status, 403);
  }
  assert.equal((await Key.onRequestGet({ env: w.env, request: new Request('https://t.co/api/board/key') })).status, 401);
  // 관리자는 지금 열쇠를 볼 수 있다
  const seen = await (await Key.onRequestGet({ env: w.env, request: w.portal('GET', '/api/board/key', w.t.admin) })).json();
  assert.equal(seen.key, w.key);

  assert.equal((await w.state(null, '')).status, 401);
  assert.equal((await w.state(null, 'wrong-key-wrong-key-wrong')).status, 401);
  assert.equal((await w.add({ kind: 'kitchen', date: todayKst(), slot: 'lunch_prep', member: await w.id('a@wol.org') }, 'nope')).status, 401);
  assert.equal((await w.state()).status, 200);

  // 열쇠를 새로 만들면 예전 열쇠는 바로 끊긴다
  const next = await (await Key.onRequestPost({ env: w.env, request: w.portal('POST', '/api/board/key', w.t.admin, {}) })).json();
  assert.notEqual(next.key, w.key);
  assert.equal((await w.state(null, w.key)).status, 401);
  assert.equal((await w.state(null, next.key)).status, 200);
});

test('열쇠가 아직 없으면(처음 배포 직후) 어떤 값으로도 열리지 않는다', async () => {
  const env = memoryEnv();
  for (const k of ['', 'null', 'undefined']) {
    const r = await State.onRequestGet({ env, request: new Request('https://t.co/api/board/state', { headers: { 'X-Board-Key': k } }) });
    assert.equal(r.status, 401);
  }
});

test('화면 데이터: 평택의 승인된 멤버만, 이메일·전화번호 없이 이름과 번호표(id)만', async () => {
  const w = await world();
  const { body } = await w.state();
  assert.equal(body.version, BOARD_VERSION);
  assert.equal(body.today, todayKst());
  assert.equal(body.days.length, 14);
  const names = body.members.map(m => m.name);
  assert.ok(names.includes('가나다') && names.includes('번호없음') && names.includes('관리자'));
  assert.ok(!names.includes('제주 멤버'), '제주 소속은 목록에 없다');
  assert.ok(!names.includes('대기 중'), '승인 전 계정은 목록에 없다');
  assert.deepEqual(Object.keys(body.members[0]).sort(), ['id', 'name']);
  const raw = JSON.stringify(body);
  assert.ok(!raw.includes('@'), '이메일이 내려가지 않는다');
  assert.ok(!raw.includes('010-'), '전화번호가 내려가지 않는다');
  assert.ok(body.kitchen && body.drive && Array.isArray(body.members));
  assert.equal(typeof body.rev, 'string');
});

test('바뀐 게 없으면 짧게 답한다 — 15초마다 물어도 서버 읽기가 늘지 않게', async () => {
  const w = await world();
  const first = await w.state();
  const before = w.env.reads;
  const again = await w.state(first.body.rev);
  assert.deepEqual(Object.keys(again.body).sort(), ['now', 'rev', 'same', 'version']);
  assert.equal(again.body.same, true);
  assert.ok(w.env.reads - before <= 2, `바뀐 게 없을 때 KV 읽기는 2번 이하 (실제 ${w.env.reads - before})`);
});

test('포탈에서 신청하면 도장이 바뀌고 화면 데이터에 바로 나온다 (주방 · 차량)', async () => {
  const w = await world();
  const first = (await w.state()).body;
  const day = openDay(first.days, first.today);
  const r1 = await K.onRequestPost({ env: w.env, request: w.portal('POST', '/api/kitchen/duty', w.t.a, { date: day, slot: 'lunch_clean' }) });
  assert.equal(r1.status, 201);
  const second = (await w.state(first.rev)).body;
  assert.notEqual(second.same, true, '도장이 바뀌어 전체 데이터가 온다');
  assert.notEqual(second.rev, first.rev);
  assert.deepEqual(second.kitchen.cells[`${day}:lunch_clean`].people.map(p => p.name), ['가나다']);
  assert.equal(second.kitchen.cells[`${day}:lunch_clean`].cap, 2);

  const r2 = await D.onRequestPost({ env: w.env, request: w.portal('POST', '/api/car/drive', w.t.b, { date: day, slot: 'pickup' }) });
  assert.equal(r2.status, 201);
  const third = (await w.state(second.rev)).body;
  assert.equal(third.drive.cells[`${day}:pickup`].person.name, '라마바');
  // 포탈에서 취소해도 반영된다
  await K.onRequestDelete({ env: w.env, request: w.portal('DELETE', `/api/kitchen/duty?date=${day}&slot=lunch_clean`, w.t.a) });
  const fourth = (await w.state(third.rev)).body;
  assert.deepEqual(fourth.kitchen.cells[`${day}:lunch_clean`].people, []);
});

test('화면에서 이름을 눌러 주방 보조를 신청·취소한다 — 포탈에도 같은 기록으로 보인다', async () => {
  const w = await world();
  const first = (await w.state()).body;
  const day = openDay(first.days, first.today);
  const a = await w.id('a@wol.org'), b = await w.id('b@wol.org'), c = await w.id('c@wol.org');

  const ok = await w.add({ kind: 'kitchen', date: day, slot: 'lunch_prep', member: a });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.name, '가나다');
  // 저장된 기록: 계정의 번호가 들어가 알림이 가고, 공용 화면에서 넣었다는 표시가 남는다
  const stored = JSON.parse(w.env.values.get(`kitchen:day:${day}`)).lunch_prep[0];
  assert.equal(stored.email, 'a@wol.org');
  assert.equal(stored.phone, '010-1234-5678');
  assert.equal(stored.via, 'board');
  // 포탈 화면에서도 보인다
  const portalView = await (await K.onRequestGet({ env: w.env, request: w.portal('GET', '/api/kitchen/duty', w.t.a) })).json();
  assert.equal(portalView.slots[`${day}:lunch_prep`][0].mine, true);

  // 같은 사람 두 번 · 정원(준비 1명) 초과
  assert.equal((await w.add({ kind: 'kitchen', date: day, slot: 'lunch_prep', member: a })).body.code, 'dup');
  const full = await w.add({ kind: 'kitchen', date: day, slot: 'lunch_prep', member: b });
  assert.equal(full.status, 409);
  assert.equal(full.body.code, 'full');
  // 닫힌 칸(아침) · 지난 날짜 · 화면 밖 날짜 · 없는 사람
  assert.equal((await w.add({ kind: 'kitchen', date: day, slot: 'am_prep', member: b })).body.code, 'closed');
  assert.equal((await w.add({ kind: 'kitchen', date: plusDays(first.today, -1), slot: 'lunch_prep', member: b })).body.code, 'past');
  assert.equal((await w.add({ kind: 'kitchen', date: plusDays(first.days[13], 7), slot: 'lunch_prep', member: b })).body.code, 'range');
  assert.equal((await w.add({ kind: 'kitchen', date: day, slot: 'lunch_clean', member: 'nobody' })).body.code, 'member');
  assert.equal((await w.add({ kind: 'kitchen', date: day, slot: 'lunch_clean', member: await w.id('jj@wol.org') })).body.code, 'member');
  assert.equal((await w.add({ kind: 'nope', date: day, slot: 'lunch_clean', member: b })).status, 400);

  // 번호가 없는 계정도 신청은 되고, 알림이 못 간다고 알려 준다
  const np = await w.add({ kind: 'kitchen', date: day, slot: 'lunch_clean', member: await w.id('np@wol.org') });
  assert.equal(np.status, 201);
  assert.equal(np.body.noPhone, true);

  // 화면에서 넣은 것은 화면 데이터에 번호표와 함께 나온다
  const after = (await w.state()).body;
  assert.deepEqual(after.kitchen.cells[`${day}:lunch_prep`].people, [{ id: a, name: '가나다' }]);

  // 취소: 그 칸에 없는 사람이면 그대로 성공(이미 빠짐), 있는 사람은 빠진다
  assert.equal((await w.remove({ kind: 'kitchen', date: day, slot: 'lunch_prep', member: c })).status, 200);
  assert.equal((await w.remove({ kind: 'kitchen', date: day, slot: 'lunch_prep', member: a })).status, 200);
  assert.equal(JSON.parse(w.env.values.get(`kitchen:day:${day}`)).lunch_prep, undefined);
});

test('화면에서 차량 운행을 신청·취소한다 — 한 칸에 한 명', async () => {
  const w = await world();
  const first = (await w.state()).body;
  const day = openDay(first.days, first.today);
  const a = await w.id('a@wol.org'), b = await w.id('b@wol.org');
  const ok = await w.add({ kind: 'drive', date: day, slot: 'dropoff', member: a });
  assert.equal(ok.status, 201);
  const stored = JSON.parse(w.env.values.get(`drive:slot:${day}:dropoff`));
  assert.equal(stored.email, 'a@wol.org');
  assert.equal(stored.via, 'board');
  const taken = await w.add({ kind: 'drive', date: day, slot: 'dropoff', member: b });
  assert.equal(taken.status, 409);
  assert.equal(taken.body.code, 'taken');
  assert.equal(taken.body.name, '가나다');
  assert.equal((await w.add({ kind: 'drive', date: day, slot: 'lunch_prep', member: b })).status, 400);
  // 다른 사람 번호표로는 지워지지 않는다(그 칸의 그 사람만)
  await w.remove({ kind: 'drive', date: day, slot: 'dropoff', member: b });
  assert.ok(w.env.values.has(`drive:slot:${day}:dropoff`));
  await w.remove({ kind: 'drive', date: day, slot: 'dropoff', member: a });
  assert.ok(!w.env.values.has(`drive:slot:${day}:dropoff`));
  // 닫힌 날(기본: 월·토·일)
  const closedDay = first.days.find(d => d >= first.today && [0, 1, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay()));
  assert.equal((await w.add({ kind: 'drive', date: closedDay, slot: 'pickup', member: a })).body.code, 'closed');
});

test('화면에서 넣고 뺀 일은 기록으로 남고, 관리자가 볼 수 있다', async () => {
  const w = await world();
  const first = (await w.state()).body;
  const day = openDay(first.days, first.today);
  const a = await w.id('a@wol.org');
  await w.add({ kind: 'kitchen', date: day, slot: 'dinner_clean', member: a });
  await w.remove({ kind: 'kitchen', date: day, slot: 'dinner_clean', member: a });
  const seen = await (await Key.onRequestGet({ env: w.env, request: w.portal('GET', '/api/board/key', w.t.master) })).json();
  assert.deepEqual(seen.log.slice(0, 2).map(l => [l.act, l.kind, l.date, l.slot, l.name]), [['remove', 'kitchen', day, 'dinner_clean', '가나다'], ['add', 'kitchen', day, 'dinner_clean', '가나다']]);
});

test('화면에 올릴 요일: 열린 칸이나 신청이 있는 날만 (기본은 화~금)', () => {
  const days = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
  const board = { kitchen: { cells: { '2026-12-08:lunch_prep': { people: [], cap: 1, closed: false }, '2026-12-12:am_prep': { people: [{ id: 'x', name: 'A' }], cap: 1, closed: false } } }, drive: { cells: { '2026-12-11:pickup': { person: null, closed: false }, '2026-12-07:pickup': { person: null, closed: true } } } };
  assert.deepEqual(visibleDays(board, days), ['2026-12-08', '2026-12-11', '2026-12-12']);
});

test('도장(rev): D1 이 있으면 거기에 두고(바로 반영), 없으면 KV 를 쓴다', async () => {
  // KV
  const env = memoryEnv();
  const r0 = await readBoardRev(env);
  await bumpBoardRev(env);
  const r1 = await readBoardRev(env);
  assert.notEqual(r0, r1);
  assert.equal(await readBoardRev(env), r1);
  // D1 흉내 — 표가 없으면 만들고 올린다
  let table = null;
  const DB = { prepare(sql) { return { bind() { return this; },
    async run() { if (/^CREATE TABLE/.test(sql)) { table = table ?? { rev: 0 }; return {}; } if (!table) throw new Error('no such table: board_rev'); table.rev += 1; return {}; },
    async first() { if (!table) throw new Error('no such table: board_rev'); return table.rev ? { rev: table.rev } : null; } }; } };
  const env2 = memoryEnv({ DB });
  const d0 = await readBoardRev(env2);
  await bumpBoardRev(env2);
  const d1 = await readBoardRev(env2);
  await bumpBoardRev(env2);
  const d2 = await readBoardRev(env2);
  assert.equal(new Set([d0, d1, d2]).size, 3);
  assert.ok(!env2.values.has('board:rev'), 'D1 이 있으면 KV 에는 쓰지 않는다');
});

test('buildBoard: 날씨·일정을 못 읽어도 나머지는 그대로 나온다', async () => {
  const w = await world();
  const board = await buildBoard(w.env, Date.now(), { fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(board.weather, null);
  assert.equal(board.events, null);
  assert.ok(board.members.length >= 4);
});

test('화면 페이지: 검색에 걸리지 않고, 열쇠는 주소 뒤(#)로만 받는다', async () => {
  const page = await readFile(new URL('../src/pages/dashboard.astro', import.meta.url), 'utf8');
  assert.match(page, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(page, /<meta name="referrer" content="no-referrer">/);
  const js = await readFile(new URL('../public/board.js', import.meta.url), 'utf8');
  assert.match(js, /X-Board-Key/);
  assert.ok(!/[?&]k=/.test(js), '열쇠를 ?k= 로 주고받지 않는다(서버 기록에 남지 않게)');
});

test('포탈의 관리자 조작(칸 닫기 · 정원 · 배정 · 식사 시간 · 취소)도 모두 도장을 올린다 — 화면이 15초 안에 따라온다', async () => {
  const w = await world();
  const first = (await w.state()).body;
  const day = openDay(first.days, first.today);
  let rev = first.rev;
  const step = async (label, run, check) => {
    const res = await run();
    assert.ok(res.status < 300, `${label}: ${res.status} ${await res.clone().text()}`);
    const short = (await w.state(rev)).body;
    assert.notEqual(short.same, true, `${label}: 도장이 올라야 한다`);
    assert.notEqual(short.rev, rev, label);
    rev = short.rev;
    if (check) check(short);
  };
  const m = w.t.master;
  // 주방
  await step('주방 정원 늘리기', () => K.onRequestPut({ env: w.env, request: w.portal('PUT', '/api/kitchen/duty', m, { date: day, slot: 'lunch_clean', capacity: 4 }) }),
    b => assert.equal(b.kitchen.cells[`${day}:lunch_clean`].cap, 4));
  await step('주방 배정', () => K.onRequestPatch({ env: w.env, request: w.portal('PATCH', '/api/kitchen/duty', m, { date: day, slot: 'lunch_clean', email: 'b@wol.org' }) }),
    b => assert.deepEqual(b.kitchen.cells[`${day}:lunch_clean`].people.map(p => p.name), ['라마바']));
  await step('주방 칸 닫기(신청자 없음)', () => K.onRequestPut({ env: w.env, request: w.portal('PUT', '/api/kitchen/duty', m, { date: day, slot: 'dinner_prep', closed: true }) }),
    b => assert.equal(b.kitchen.cells[`${day}:dinner_prep`], undefined));
  await step('주방 칸 닫기(신청자 있음 → 같이 취소)', () => K.onRequestPut({ env: w.env, request: w.portal('PUT', '/api/kitchen/duty', m, { date: day, slot: 'lunch_clean', closed: true }) }),
    b => assert.equal(b.kitchen.cells[`${day}:lunch_clean`], undefined));
  await step('주방 칸 다시 열기', () => K.onRequestPut({ env: w.env, request: w.portal('PUT', '/api/kitchen/duty', m, { date: day, slot: 'dinner_prep', closed: false }) }),
    b => assert.ok(b.kitchen.cells[`${day}:dinner_prep`]));
  await step('주방 본인 신청', () => K.onRequestPost({ env: w.env, request: w.portal('POST', '/api/kitchen/duty', w.t.a, { date: day, slot: 'dinner_prep' }) }));
  await step('주방 본인 취소', () => K.onRequestDelete({ env: w.env, request: w.portal('DELETE', `/api/kitchen/duty?date=${day}&slot=dinner_prep`, w.t.a) }),
    b => assert.equal(b.kitchen.cells[`${day}:dinner_prep`].people.length, 0));
  const settings = (await (await KS.onRequestGet({ env: w.env, request: w.portal('GET', '/api/kitchen/settings', m) })).json()).settings;
  await step('식사 시간 설정', () => KS.onRequestPut({ env: w.env, request: w.portal('PUT', '/api/kitchen/settings', m, { ...settings, meals: { ...settings.meals, lunch: '13:00' } }) }),
    b => assert.equal(b.kitchen.meals.lunch, '13:00'));
  // 차량
  await step('차량 배정', () => D.onRequestPatch({ env: w.env, request: w.portal('PATCH', '/api/car/drive', m, { date: day, slot: 'pickup', email: 'c@wol.org' }) }),
    b => assert.equal(b.drive.cells[`${day}:pickup`].person.name, '사아자'));
  await step('차량 배정 해제', () => D.onRequestPatch({ env: w.env, request: w.portal('PATCH', '/api/car/drive', m, { date: day, slot: 'pickup', email: null }) }),
    b => assert.equal(b.drive.cells[`${day}:pickup`].person, null));
  await step('차량 본인 신청', () => D.onRequestPost({ env: w.env, request: w.portal('POST', '/api/car/drive', w.t.a, { date: day, slot: 'dropoff' }) }));
  await step('차량 본인 취소', () => D.onRequestDelete({ env: w.env, request: w.portal('DELETE', `/api/car/drive?date=${day}&slot=dropoff`, w.t.a) }),
    b => assert.equal(b.drive.cells[`${day}:dropoff`].person, null));
  await step('차량 칸 닫기', () => D.onRequestPut({ env: w.env, request: w.portal('PUT', '/api/car/drive', m, { date: day, slot: 'pickup', closed: true }) }),
    b => assert.equal(b.drive.cells[`${day}:pickup`], undefined));
});

test('화면에서 취소: 지난 날 · 두 주 밖 · 잘못된 칸은 건드리지 않는다', async () => {
  const w = await world();
  const first = (await w.state()).body;
  const a = await w.id('a@wol.org');
  // 지난 날과 두 주 밖에 기록을 직접 넣어 둔다
  const past = plusDays(first.today, -1), far = plusDays(first.days[13], 3);
  for (const d of [past, far]) {
    w.env.values.set(`kitchen:day:${d}`, JSON.stringify({ lunch_prep: [{ email: 'a@wol.org', name: '가나다', phone: '', at: 'x' }] }));
    w.env.values.set(`drive:slot:${d}:pickup`, JSON.stringify({ email: 'a@wol.org', name: '가나다', at: 'x' }));
  }
  for (const [d, code] of [[past, 'past'], [far, 'range']]) {
    for (const q of [{ kind: 'kitchen', date: d, slot: 'lunch_prep', member: a }, { kind: 'drive', date: d, slot: 'pickup', member: a }]) {
      const r = await w.remove(q);
      assert.ok(r.status >= 400, JSON.stringify(q));
      assert.equal(r.body.code, code);
    }
    assert.equal(JSON.parse(w.env.values.get(`kitchen:day:${d}`)).lunch_prep.length, 1);
    assert.ok(w.env.values.get(`drive:slot:${d}:pickup`));
  }
  const day = openDay(first.days, first.today);
  for (const q of [{ kind: 'kitchen', date: day, slot: 'pickup', member: a }, { kind: 'drive', date: day, slot: 'lunch_prep', member: a }, { kind: 'x', date: day, slot: 'pickup', member: a }, { kind: 'drive', date: 'nope', slot: 'pickup', member: a }]) {
    assert.equal((await w.remove(q)).body.code, 'input', JSON.stringify(q));
    assert.equal((await w.add(q)).body.code, 'input', JSON.stringify(q));
  }
});

test('화면 파일: 서버와 화면의 버전이 같고, 관리자 로그인을 기기에 남기지 않는다', async () => {
  const js = await readFile(new URL('../public/board.js', import.meta.url), 'utf8');
  const m = /var VERSION = '([^']+)'/.exec(js);
  assert.ok(m, 'board.js 에 VERSION 이 있다');
  assert.equal(m[1], BOARD_VERSION, 'board.js 의 VERSION 과 officeBoard.js 의 BOARD_VERSION 을 함께 올린다');
  assert.ok(!/wolko-hub-token/.test(js), '포탈 로그인 정보를 읽거나 저장하지 않는다');
  assert.ok(!/localStorage\.setItem\([^)]*adminToken/.test(js));
  assert.match(js, /function endAdmin\(\)/);
  const page = await readFile(new URL('../src/pages/dashboard.astro', import.meta.url), 'utf8');
  for (const f of ['board.css', 'board.js', 'board-sky.js']) assert.match(page, new RegExp(f.replace('.', '\\.') + '\\?v=\\d+'), f);
});

test('화면 파일: 거절된 열쇠로 다시 묻지 않고, 밀리는 표에는 "아래에 더 있어요" 단추가 있다', async () => {
  const js = await readFile(new URL('../public/board.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/board.css', import.meta.url), 'utf8');
  const page = await readFile(new URL('../src/pages/dashboard.astro', import.meta.url), 'utf8');
  // 401 을 받은 열쇠는 기억해 두고 같은 열쇠로는 다시 묻지 않는다(다시 물으면 적고 있던 로그인이 지워진다)
  assert.match(js, /if \(r\.status === 401\) \{ badKey = key;/);
  assert.match(js, /if \(DEMO \|\| !key \|\| key === badKey\) return/);
  assert.match(js, /function useKey\(k\) \{ badKey = '';/, '켜기를 직접 누르면 거절됐던 열쇠도 다시 물어본다(빈 화면 방지)');
  assert.match(js, /is-empty'; grid\.style\.gridTemplateRows = '';[^\n]*fitRoom\(\); return;/, '빈 주에는 앞 주의 줄 높이와 단추를 지운다');
  assert.match(js, /\['pointerdown', 'keydown', 'input', 'wheel'\]/, '휠로 내린 것도 쓰는 중으로 친다');
  // 표가 위아래로 밀릴 때의 안내
  assert.match(page, /id="moreBtn" hidden/);
  assert.match(js, /function fitGrid\(\)/);
  assert.match(css, /\.bd-grid > \.bd-day \{ position: sticky; top: 0;/);
  // 이름표 최소 높이: 화면(css)과 줄 높이 계산(js)의 숫자가 같다
  const tag = /var tag = dense \? ([\d.]+) : most >= 3 \? ([\d.]+) : ([\d.]+),/.exec(js);
  assert.ok(tag, 'rowSize 의 이름표 높이');
  assert.match(css, new RegExp('\\.bd-name, \\.bd-add \\{[^}]*min-height: ' + tag[3].replace('.', '\\.') + 'rem'));
  assert.match(css, new RegExp('\\.bd-cell\\.is-many \\.bd-name, \\.bd-cell\\.is-many \\.bd-add \\{ min-height: ' + tag[2].replace('.', '\\.') + 'rem'));
  assert.match(css, new RegExp('\\.bd-grid\\.is-dense \\.bd-name \\{[^}]*min-height: ' + tag[1].replace('.', '\\.') + 'rem'));
});

test('화면 파일: 핀치 줌과 여러 손가락 터치를 막는다(터치 정확도)', async () => {
  const js = await readFile(new URL('../public/board.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/board.css', import.meta.url), 'utf8');
  const page = await readFile(new URL('../src/pages/dashboard.astro', import.meta.url), 'utf8');
  assert.match(page, /name="viewport" content="[^"]*maximum-scale=1\.0, user-scalable=no/);
  assert.match(css, /body\.bd \{[^}]*touch-action: none;/);
  assert.match(css, /\.bd-grid \{[^}]*touch-action: pan-y;/, '표는 위아래로 밀 수 있다');
  assert.match(js, /function guardTouch\(\)/);
  assert.match(js, /if \(e\.touches\.length > 1\) \{ multi = true;/);
  assert.match(js, /if \(!e\.touches\.length && !timer\) timer = setTimeout/, '쉬는 동안 누른 것이 쉬는 시간을 늘리지 않는다');
  assert.match(js, /guardTouch\(\);\n    loadKey\(\)/, '켜자마자 건다');
});

test('대시보드 단추: 글씨가 넘치면 줄이고, 그래도 넘치면 두 줄로 — 표 · 이름 고르기 · 알림 · 설정 화면 모두', async () => {
  const js = await readFile(new URL('../public/board.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/board.css', import.meta.url), 'utf8');
  assert.match(js, /var FIT_SEL = 'button, a\.bd-btn, span\.bd-name';/);
  assert.match(js, /function fitRoom\(fresh\) \{\n    var grid = \$\('grid'\), sheet = grid\.closest\('\.bd-sheet'\);\n    fitDays\(grid\);\n    fitButtons\(sheet\);/, '표를 그릴 때마다 머리줄 · 표 · 아랫줄 단추를 맞춘다');
  assert.match(js, /function refreshModal\(\) \{ fillModal\(\); if \(modal\) fitButtons\(\$\('modal'\)\); \}/);
  assert.match(js, /fitButtons\(box\);/, '알림 띠의 되돌리기 단추');
  assert.match(js, /fitButtons\(\$\('setup'\)\);\n  \}/, '처음 설정 화면');
  assert.match(js, /document\.fonts\.ready\.then\(refitFonts\)/, '글꼴이 늦게 들어오면 다시 맞춘다');
  assert.match(js, /window\.addEventListener\('resize', refit\);/);
  assert.match(css, /button\.is-wrap, a\.is-wrap, span\.is-wrap \{ white-space: normal;/, '두 줄 규칙이 단추별 nowrap 을 이긴다');
  assert.match(js, /function textWidth\(node\) \{ var r = document\.createRange\(\);/, '… 은 소수점 아래만 넘쳐도 붙으므로 글씨 폭을 소수점까지 잰다');
  assert.match(css, /\.bd-grid\.is-dense \.bd-day, \.bd-day\.is-stack \{ flex-direction: column;/, '오늘 요일 칸이 넘치면 세로로 쌓는다');
  assert.match(js, /if \(board && idle > WEEK_IDLE_MS && !idleRefitted\) \{ idleRefitted = true; fitRoom\(true\); \}/, '아무도 안 만질 때 여백도 다시 정한다');
  assert.match(css, /\.bd-name\.is-wrap \.bd-name-text \{ display: -webkit-box;[^}]*-webkit-line-clamp: 2;/);
});
