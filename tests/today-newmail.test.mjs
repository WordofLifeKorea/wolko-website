// WOLKO Today "브리핑 뒤 새 메일" 보관 창구 (functions/api/today/newmail.js)
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHubSessionToken, putAccount } from '../functions/lib/hubAccounts.js';
import { toolOfApi } from '../functions/lib/portalAccess.js';
import { onRequest as newmail, parseNewMail, MAX_REQUEST_BYTES, MAX_MESSAGES, MAX_ACCOUNTS, MAX_TEXT, TTL_SECONDS } from '../functions/api/today/newmail.js';
import { onRequestPost as deleteAccount } from '../functions/api/hub/delete-account.js';

const SECRET = 'today-secret';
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
const msg = (o = {}) => ({ account: 'hkim', from: '김OO <k@x.org>', subject: '제목', date: '2026-12-09T05:02:00.000Z', flagged: false, bulk: false, ...o });
const sample = (o = {}) => ({ readAt: '2026-12-09T05:10:00.000Z', accounts: [{ name: 'hkim', since: '2026-12-09T03:03:02.186Z' }], messages: [msg()], ...o });

async function call(env, { method = 'GET', email, raw, body, headers: extra = {} } = {}) {
  const headers = { ...extra };
  if (email) headers.Authorization = `Bearer ${await token(email)}`;
  const init = { method, headers };
  if (method === 'PUT' || method === 'POST') {
    headers['Content-Type'] = 'application/json';
    init.body = raw ?? JSON.stringify(body ?? sample());
  }
  return newmail({ env, request: new Request('https://wolko.org/api/today/newmail', init) });
}

test('로그인 안 했거나 승인 대기 계정이면 401, 아무것도 저장하지 않는다', async () => {
  const env = await setup();
  for (const r of [await call(env), await call(env, { method: 'PUT' }), await call(env, { email: 'p@wolko.org' }), await call(env, { method: 'PUT', email: 'p@wolko.org' })]) {
    assert.equal(r.status, 401);
  }
  assert.equal(env.CAMP_KV.puts.length, 0);
});

test('저장된 것이 없으면 빈 목록과 savedAt null', async () => {
  const env = await setup();
  const r = await call(env, { email: 'a@wolko.org' });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { messages: [], accounts: [], readAt: null, savedAt: null });
});

test('PUT 한 것을 같은 계정이 GET 으로 받고, 다른 계정은 받지 못한다', async () => {
  const env = await setup();
  const put = await call(env, { method: 'PUT', email: 'a@wolko.org' });
  assert.equal(put.status, 200);
  const { ok, savedAt } = await put.json();
  assert.equal(ok, true);
  assert.deepEqual(await (await call(env, { email: 'a@wolko.org' })).json(), { ...sample(), savedAt });
  assert.deepEqual(await (await call(env, { email: 'b@wolko.org' })).json(), { messages: [], accounts: [], readAt: null, savedAt: null });
});

test('키는 로그인한 계정 이메일로만 만들고 24시간 뒤 사라지게 저장한다', async () => {
  const env = await setup();
  await call(env, { method: 'PUT', email: 'A@Wolko.org', body: { ...sample(), email: 'b@wolko.org', key: 'today:newmail:b@wolko.org' } });
  assert.equal(TTL_SECONDS, 86400);
  assert.equal(env.CAMP_KV.puts.length, 1);
  assert.equal(env.CAMP_KV.puts[0].key, 'today:newmail:a@wolko.org');
  assert.deepEqual(env.CAMP_KV.puts[0].options, { expirationTtl: 86400 });
});

test('정해진 칸 말고는 버린다 — 본문·미리보기·메일 id는 저장되지 않는다', async () => {
  const env = await setup();
  await call(env, { method: 'PUT', email: 'a@wolko.org', body: sample({ extra: 1, messages: [msg({ id: 7, snippet: '본문 미리보기', body: '본문', flagged: 'yes' })], accounts: [{ name: 'hkim', since: '2026-12-09T03:00:00.000Z', error: '다시 로그인 필요', emails: ['x@y.z'] }] }) });
  const stored = JSON.parse(env.CAMP_KV.puts[0].value);
  assert.deepEqual(Object.keys(stored).sort(), ['accounts', 'messages', 'readAt', 'savedAt']);
  assert.deepEqual(stored.messages, [msg()]);
  assert.deepEqual(stored.accounts, [{ name: 'hkim', since: '2026-12-09T03:00:00.000Z', error: '다시 로그인 필요' }]);
  assert.equal(env.CAMP_KV.puts[0].value.includes('미리보기'), false);
});

test('모양이 틀리면 400 bad-request', async () => {
  const env = await setup();
  const bad = [
    '{', '[]', 'null', JSON.stringify({}),
    JSON.stringify(sample({ readAt: '어제' })),
    JSON.stringify(sample({ messages: 'x' })),
    JSON.stringify(sample({ accounts: null })),
    JSON.stringify(sample({ messages: [msg({ date: 'x' })] })),
    JSON.stringify(sample({ messages: [msg({ subject: 1 })] })),
    JSON.stringify(sample({ messages: [null] })),
    JSON.stringify(sample({ accounts: [{ name: '', since: '2026-12-09T03:00:00.000Z' }] })),
    JSON.stringify(sample({ accounts: [{ name: 'a', since: 'x' }] })),
    JSON.stringify(sample({ accounts: [{ name: 'a', since: '2026-12-09T03:00:00.000Z', error: 5 }] })),
  ];
  for (const raw of bad) {
    const r = await call(env, { method: 'PUT', email: 'a@wolko.org', raw });
    assert.equal(r.status, 400, raw);
    assert.deepEqual(await r.json(), { error: 'bad-request' });
  }
  assert.equal(env.CAMP_KV.puts.length, 0);
});

test('한도: 메일 200통, 계정 10개, 글자 칸 300자 — 넘으면 400', async () => {
  assert.deepEqual([MAX_MESSAGES, MAX_ACCOUNTS, MAX_TEXT], [200, 10, 300]);
  const acct = i => ({ name: `a${i}`, since: '2026-12-09T03:00:00.000Z' });
  assert.ok(parseNewMail(JSON.stringify(sample({ messages: Array.from({ length: 200 }, () => msg()), accounts: Array.from({ length: 10 }, (_, i) => acct(i)) }))));
  assert.equal(parseNewMail(JSON.stringify(sample({ messages: Array.from({ length: 201 }, () => msg()) }))), null);
  assert.equal(parseNewMail(JSON.stringify(sample({ accounts: Array.from({ length: 11 }, (_, i) => acct(i)) }))), null);
  assert.ok(parseNewMail(JSON.stringify(sample({ messages: [msg({ subject: '가'.repeat(300) })] }))));
  for (const k of ['account', 'from', 'subject']) assert.equal(parseNewMail(JSON.stringify(sample({ messages: [msg({ [k]: '가'.repeat(301) })] }))), null, k);
  assert.equal(parseNewMail(JSON.stringify(sample({ accounts: [{ ...acct(1), error: 'e'.repeat(301) }] }))), null);
});

test('빈 목록도 저장할 수 있다(새 메일 없음)', async () => {
  const env = await setup();
  assert.equal((await call(env, { method: 'PUT', email: 'a@wolko.org', body: sample({ messages: [] }) })).status, 200);
  const got = await (await call(env, { email: 'a@wolko.org' })).json();
  assert.deepEqual(got.messages, []);
  assert.equal(typeof got.savedAt, 'string');
});

test('한도를 꽉 채운 목록(200통, 칸마다 한글 300자)도 받는다 — 본문 한도 1MB', async () => {
  const env = await setup();
  assert.equal(MAX_REQUEST_BYTES, 1024 * 1024);
  const wide = '가'.repeat(300);
  const body = sample({ messages: Array.from({ length: 200 }, () => msg({ account: wide, from: wide, subject: wide })) });
  assert.ok(new TextEncoder().encode(JSON.stringify(body)).length > 500 * 1024);
  assert.equal((await call(env, { method: 'PUT', email: 'a@wolko.org', body })).status, 200);
});

test('1MB가 넘는 본문은 413 — 머리글이 없어도 읽는 중에 멈춘다', async () => {
  const env = await setup();
  const big = JSON.stringify(sample({ pad: 'x'.repeat(1100 * 1024) }));
  assert.equal((await call(env, { method: 'PUT', email: 'a@wolko.org', raw: big })).status, 413);
  const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(big)); c.close(); } });
  const r = await newmail({ env, request: new Request('https://wolko.org/api/today/newmail', { method: 'PUT', headers: { Authorization: `Bearer ${await token('a@wolko.org')}` }, body: stream, duplex: 'half' }) });
  assert.equal(r.status, 413);
  assert.equal(env.CAMP_KV.puts.length, 0);
});

test('GET·PUT 말고는 405, 응답은 모두 no-store', async () => {
  const env = await setup();
  for (const method of ['POST', 'DELETE', 'PATCH']) assert.equal((await call(env, { method, email: 'a@wolko.org' })).status, 405);
  for (const r of [await call(env), await call(env, { email: 'a@wolko.org' }), await call(env, { method: 'PUT', email: 'a@wolko.org' }), await call(env, { method: 'DELETE' })]) {
    assert.equal(r.headers.get('Cache-Control'), 'no-store');
  }
});

test('저장소 오류는 401이 아니라 503', async () => {
  const env = await setup();
  env.CAMP_KV.put = async () => { throw new Error('KV 429'); };
  assert.equal((await call(env, { method: 'PUT', email: 'a@wolko.org' })).status, 503);
});

test('/api 앞단은 새 메일 창구를 막지 않는다', () => {
  assert.equal(toolOfApi('/api/today/newmail'), null);
});

test('계정을 지우면 그 계정의 새 메일 목록도 지운다', async () => {
  const env = await setup();
  assert.equal((await call(env, { method: 'PUT', email: 'b@wolko.org' })).status, 200);
  const master = await createHubSessionToken(SECRET, 'admin@wolko.org', 'master');
  const del = await deleteAccount({ env, request: new Request('https://wolko.org/api/hub/delete-account', { method: 'POST', headers: { Authorization: `Bearer ${master}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'b@wolko.org', confirm: 'b@wolko.org' }) }) });
  assert.equal(del.status, 200);
  assert.equal(await env.CAMP_KV.get('today:newmail:b@wolko.org'), null);
});
