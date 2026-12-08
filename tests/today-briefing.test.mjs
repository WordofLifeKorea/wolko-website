// WOLKO Today 메일 브리핑 보관 창구 (functions/api/today/briefing.js)
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHubSessionToken, putAccount } from '../functions/lib/hubAccounts.js';
import { toolOfApi } from '../functions/lib/portalAccess.js';
import { onRequest as briefing } from '../functions/api/today/briefing.js';
import { onRequestPost as deleteAccount } from '../functions/api/hub/delete-account.js';

const SECRET = 'today-secret';
// 불렛포인트 테스트와 같은 메모리 KV — put 의 옵션(expirationTtl)도 기록한다
function memoryKv() {
  const values = new Map();
  const puts = [];
  return {
    puts,
    async get(key, type) { const v = values.get(key); return v == null ? null : (type === 'json' ? JSON.parse(v) : v); },
    async put(key, value, options) { values.set(key, value); puts.push({ key, value, options }); },
    async delete(key) { values.delete(key); },
  };
}
async function setup() {
  const env = { CAMP_KV: memoryKv(), ADMIN_PASSWORD: SECRET };
  await putAccount(env, { email: 'a@wolko.org', name: '가', role: 'counselor', status: 'approved' });
  await putAccount(env, { email: 'b@wolko.org', name: '나', role: 'counselor', status: 'approved' });
  await putAccount(env, { email: 'p@wolko.org', name: '대기', role: 'counselor', status: 'pending' });
  env.CAMP_KV.puts.length = 0;
  return env;
}
const token = email => createHubSessionToken(SECRET, email, 'counselor');
const sample = (n = 1) => Array.from({ length: n }, (_, i) => ({
  subject: `제목 ${i}`, receivedAt: '2026-12-08T09:30:00.000Z', body: `본문 ${i}`, messageId: `<m${i}@wolko.org>`, verified: i % 2 === 0,
}));

async function call(env, { method = 'GET', email, raw, body, headers: extra = {} } = {}) {
  const headers = { ...extra };
  if (email) headers.Authorization = `Bearer ${await token(email)}`;
  const init = { method, headers };
  if (method === 'PUT' || method === 'POST') {
    headers['Content-Type'] = 'application/json';
    init.body = raw ?? JSON.stringify(body ?? { briefings: sample() });
  }
  return briefing({ env, request: new Request('https://wolko.org/api/today/briefing', init) });
}

test('로그인 안 했거나 승인 대기 계정이면 401', async () => {
  const env = await setup();
  for (const r of [await call(env), await call(env, { method: 'PUT' }), await call(env, { email: 'p@wolko.org' }), await call(env, { method: 'PUT', email: 'p@wolko.org' })]) {
    assert.equal(r.status, 401);
    assert.deepEqual(await r.json(), { error: 'unauthorized' });
  }
  assert.equal(env.CAMP_KV.puts.length, 0);
});

test('저장된 것이 없으면 빈 목록과 savedAt null', async () => {
  const env = await setup();
  const r = await call(env, { email: 'a@wolko.org' });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { briefings: [], savedAt: null });
});

test('PUT 한 브리핑을 같은 계정이 GET 으로 그대로 받는다', async () => {
  const env = await setup();
  const briefings = sample(3);
  const p = await call(env, { method: 'PUT', email: 'a@wolko.org', body: { briefings } });
  assert.equal(p.status, 200);
  const saved = await p.json();
  assert.equal(saved.ok, true);
  assert.ok(!Number.isNaN(Date.parse(saved.savedAt)));
  const g = await call(env, { email: 'a@wolko.org' });
  assert.equal(g.status, 200);
  assert.deepEqual(await g.json(), { briefings, savedAt: saved.savedAt });
});

test('키는 로그인한 계정 이메일로 만들고 3일(259200초) 뒤 사라지게 저장한다', async () => {
  const env = await setup();
  await call(env, { method: 'PUT', email: 'a@wolko.org' });
  assert.equal(env.CAMP_KV.puts.length, 1);
  const [put] = env.CAMP_KV.puts;
  assert.equal(put.key, 'today:briefing:a@wolko.org');
  assert.deepEqual(put.options, { expirationTtl: 259200 });
  const stored = JSON.parse(put.value);
  assert.deepEqual(stored.briefings, sample());
  assert.equal(typeof stored.savedAt, 'string');
});

test('다른 계정(B)은 A의 브리핑을 읽지 못한다', async () => {
  const env = await setup();
  await call(env, { method: 'PUT', email: 'a@wolko.org', body: { briefings: sample(2) } });
  const r = await call(env, { email: 'b@wolko.org' });
  assert.deepEqual(await r.json(), { briefings: [], savedAt: null });
  // 요청에 이메일을 실어 보내도 무시한다
  const q = await briefing({ env, request: new Request('https://wolko.org/api/today/briefing?email=a@wolko.org', { headers: { Authorization: `Bearer ${await token('b@wolko.org')}` } }) });
  assert.deepEqual(await q.json(), { briefings: [], savedAt: null });
});

test('정해진 칸 말고 다른 값은 버리고 저장한다', async () => {
  const env = await setup();
  const [one] = sample();
  await call(env, { method: 'PUT', email: 'a@wolko.org', body: { briefings: [{ ...one, extra: 'x' }], junk: 1 } });
  const g = await (await call(env, { email: 'a@wolko.org' })).json();
  assert.deepEqual(g.briefings, [one]);
});

test('모양이 틀리면 400 bad-request', async () => {
  const env = await setup();
  const [one] = sample();
  const bad = [
    '{not json',
    JSON.stringify([]),
    JSON.stringify({}),
    JSON.stringify({ briefings: 'x' }),
    JSON.stringify({ briefings: [null] }),
    JSON.stringify({ briefings: [[]] }),
    JSON.stringify({ briefings: [{ ...one, subject: 1 }] }),
    JSON.stringify({ briefings: [{ ...one, body: null }] }),
    JSON.stringify({ briefings: [{ ...one, messageId: undefined }] }),
    JSON.stringify({ briefings: [{ ...one, verified: 'true' }] }),
    JSON.stringify({ briefings: [{ ...one, receivedAt: '어제' }] }),
    JSON.stringify({ briefings: [{ ...one, receivedAt: '2026-13-45T99:99:00Z' }] }),
    JSON.stringify({ briefings: [{ ...one, receivedAt: 1733650200000 }] }),
  ];
  for (const raw of bad) {
    const r = await call(env, { method: 'PUT', email: 'a@wolko.org', raw });
    assert.equal(r.status, 400, raw);
    assert.deepEqual(await r.json(), { error: 'bad-request' });
  }
  assert.equal(env.CAMP_KV.puts.length, 0);
});

test('20개까지는 받고 21개면 400', async () => {
  const env = await setup();
  assert.equal((await call(env, { method: 'PUT', email: 'a@wolko.org', body: { briefings: sample(20) } })).status, 200);
  const r = await call(env, { method: 'PUT', email: 'a@wolko.org', body: { briefings: sample(21) } });
  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), { error: 'bad-request' });
});

test('빈 목록도 저장할 수 있다', async () => {
  const env = await setup();
  await call(env, { method: 'PUT', email: 'a@wolko.org' });
  assert.equal((await call(env, { method: 'PUT', email: 'a@wolko.org', body: { briefings: [] } })).status, 200);
  assert.deepEqual((await (await call(env, { email: 'a@wolko.org' })).json()).briefings, []);
});

test('256KB가 넘는 본문은 413', async () => {
  const env = await setup();
  const [one] = sample();
  const big = JSON.stringify({ briefings: [{ ...one, body: 'x'.repeat(256 * 1024) }] });
  const r = await call(env, { method: 'PUT', email: 'a@wolko.org', raw: big });
  assert.equal(r.status, 413);
  assert.deepEqual(await r.json(), { error: 'too-large' });
  // 한글처럼 글자 수는 적어도 바이트가 넘으면 413
  const wide = JSON.stringify({ briefings: [{ ...one, body: '가'.repeat(100_000) }] });
  assert.equal((await call(env, { method: 'PUT', email: 'a@wolko.org', raw: wide })).status, 413);
  // Content-Length 머리글이 크다고 하면 읽기 전에 413
  const t = await token('a@wolko.org');
  const fake = { method: 'PUT', url: 'https://wolko.org/api/today/briefing', headers: new Headers({ Authorization: `Bearer ${t}`, 'Content-Length': String(300 * 1024) }), text: async () => { throw new Error('읽으면 안 된다'); } };
  const h = await briefing({ env, request: fake });
  assert.equal(h.status, 413);
  assert.equal(env.CAMP_KV.puts.length, 0);
});

test('GET·PUT 말고는 405', async () => {
  const env = await setup();
  for (const method of ['POST', 'DELETE', 'PATCH']) {
    const r = await call(env, { method, email: 'a@wolko.org' });
    assert.equal(r.status, 405, method);
    assert.equal(r.headers.get('Cache-Control'), 'no-store');
  }
});

test('응답은 모두 Cache-Control: no-store', async () => {
  const env = await setup();
  for (const r of [await call(env), await call(env, { email: 'a@wolko.org' }), await call(env, { method: 'PUT', email: 'a@wolko.org' }), await call(env, { method: 'PUT', email: 'a@wolko.org', raw: '{' })]) {
    assert.equal(r.headers.get('Cache-Control'), 'no-store');
  }
});

test('포털 계정 저장소가 잠깐 오류를 내면 401이 아니라 503', async () => {
  const env = await setup();
  const t = await token('a@wolko.org');
  env.CAMP_KV.get = async () => { throw new Error('KV down'); };
  const r = await briefing({ env, request: new Request('https://wolko.org/api/today/briefing', { headers: { Authorization: `Bearer ${t}` } }) });
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { error: 'unavailable' });
});

test('/api 앞단은 브리핑 창구를 막지 않는다', () => {
  assert.equal(toolOfApi('/api/today/briefing'), null);
});

test('Content-Length 없이 흘려 보내는 큰 본문은 다 읽기 전에 413', async () => {
  const env = await setup();
  const t = await token('a@wolko.org');
  // 64KB 조각을 끝없이 내보내는 본문 — 다 읽으려 하면 끝나지 않는다
  let pulled = 0;
  const chunk = new Uint8Array(64 * 1024).fill(120);
  const body = new ReadableStream({ pull(c) { pulled++; if (pulled > 64) { c.close(); return; } c.enqueue(chunk); } });
  const request = new Request('https://wolko.org/api/today/briefing', { method: 'PUT', body, duplex: 'half', headers: { Authorization: `Bearer ${t}` } });
  const r = await briefing({ env, request });
  assert.equal(r.status, 413);
  assert.ok(pulled <= 6, `조각을 ${pulled}개나 읽었다`);
  assert.equal(env.CAMP_KV.puts.length, 0);
});

test('브리핑 저장소 쓰기·읽기 오류도 401이 아니라 503', async () => {
  const env = await setup();
  const realGet = env.CAMP_KV.get;
  env.CAMP_KV.put = async () => { throw new Error('KV 429'); };
  assert.equal((await call(env, { method: 'PUT', email: 'a@wolko.org' })).status, 503);
  env.CAMP_KV.get = async (key, type) => { if (key.startsWith('today:')) throw new Error('KV down'); return realGet(key, type); };
  assert.equal((await call(env, { email: 'a@wolko.org' })).status, 503);
});

test('로그인 표의 이메일 대소문자가 달라도 같은 자리에 저장한다', async () => {
  const env = await setup();
  const t = await createHubSessionToken(SECRET, 'A@Wolko.org', 'counselor');
  const r = await briefing({ env, request: new Request('https://wolko.org/api/today/briefing', { method: 'PUT', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ briefings: sample() }) }) });
  assert.equal(r.status, 200);
  assert.equal(env.CAMP_KV.puts.at(-1).key, 'today:briefing:a@wolko.org');
  assert.deepEqual((await (await call(env, { email: 'a@wolko.org' })).json()).briefings, sample());
});

test('계정 기록이 없는 마스터 계정도 쓸 수 있다', async () => {
  const env = await setup();
  const t = await createHubSessionToken(SECRET, 'admin@wolko.org', 'master');
  const r = await briefing({ env, request: new Request('https://wolko.org/api/today/briefing', { headers: { Authorization: `Bearer ${t}` } }) });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { briefings: [], savedAt: null });
});

test('계정을 지우면 그 계정의 브리핑도 지운다 (같은 주소로 다시 승인돼도 남의 것이 보이지 않게)', async () => {
  const env = await setup();
  assert.equal((await call(env, { method: 'PUT', email: 'b@wolko.org' })).status, 200);
  const master = await createHubSessionToken(SECRET, 'admin@wolko.org', 'master');
  const del = await deleteAccount({ env, request: new Request('https://wolko.org/api/hub/delete-account', { method: 'POST', headers: { Authorization: `Bearer ${master}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'b@wolko.org', confirm: 'b@wolko.org' }) }) });
  assert.equal(del.status, 200);
  assert.equal(await env.CAMP_KV.get('today:briefing:b@wolko.org'), null);
});

test('브리핑 지우기가 실패하면 계정도 그대로 둔다 (다시 시도할 수 있게)', async () => {
  const env = await setup();
  assert.equal((await call(env, { method: 'PUT', email: 'b@wolko.org' })).status, 200);
  const realDelete = env.CAMP_KV.delete;
  env.CAMP_KV.delete = async key => { if (key.startsWith('today:')) throw new Error('KV 429'); return realDelete(key); };
  const master = await createHubSessionToken(SECRET, 'admin@wolko.org', 'master');
  const req = () => new Request('https://wolko.org/api/hub/delete-account', { method: 'POST', headers: { Authorization: `Bearer ${master}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'b@wolko.org', confirm: 'b@wolko.org' }) });
  await assert.rejects(deleteAccount({ env, request: req() }));
  assert.ok(await env.CAMP_KV.get('hub:account:b@wolko.org'), '계정이 먼저 지워지면 안 된다');
  env.CAMP_KV.delete = realDelete;
  assert.equal((await deleteAccount({ env, request: req() })).status, 200);
  assert.equal(await env.CAMP_KV.get('today:briefing:b@wolko.org'), null);
  assert.equal(await env.CAMP_KV.get('hub:account:b@wolko.org'), null);
});
