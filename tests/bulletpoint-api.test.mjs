// 불렛포인트 동기화: 올리기·변경 받기 창구 (functions/api/bulletpoint/push.js, changes.js)
import assert from 'node:assert/strict';
import test from 'node:test';
import { fakeD1 } from './helpers/campteam-fakes.mjs';
import { createHubSessionToken, putAccount } from '../functions/lib/hubAccounts.js';
import { toolOfApi } from '../functions/lib/portalAccess.js';
import { onRequestPost as push } from '../functions/api/bulletpoint/push.js';
import { onRequestGet as changes } from '../functions/api/bulletpoint/changes.js';

const SECRET = 'bp-secret';
function memoryKv() {
  const values = new Map();
  return {
    async get(key, type) { const v = values.get(key); return v == null ? null : (type === 'json' ? JSON.parse(v) : v); },
    async put(key, value) { values.set(key, value); },
  };
}
async function setup() {
  const env = { DB: fakeD1({ seed: false }), CAMP_KV: memoryKv(), ADMIN_PASSWORD: SECRET };
  await putAccount(env, { email: 'a@wolko.org', name: '가', role: 'counselor', status: 'approved' });
  await putAccount(env, { email: 'p@wolko.org', name: '대기', role: 'counselor', status: 'pending' });
  return env;
}
const token = (email) => createHubSessionToken(SECRET, email, 'counselor');
const now = new Date().toISOString();
const body1 = { schema: 1, docs: [{ kind: 'song', id: 's1', baseSeq: null, updatedAt: now, deleted: false, body: { id: 's1', title: { ko: '곡' }, createdAt: now, updatedAt: now } }] };

async function callPush(env, { email, raw } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (email) headers.Authorization = `Bearer ${await token(email)}`;
  return push({ env, request: new Request('https://wolko.org/api/bulletpoint/push', { method: 'POST', headers, body: raw ?? JSON.stringify(body1) }) });
}
async function callChanges(env, { email, since = '0' } = {}) {
  const headers = {};
  if (email) headers.Authorization = `Bearer ${await token(email)}`;
  return changes({ env, request: new Request(`https://wolko.org/api/bulletpoint/changes?since=${since}`, { headers }) });
}

test('표가 없으면 401, 승인 대기 계정이면 401', async () => {
  const env = await setup();
  for (const r of [await callPush(env), await callPush(env, { email: 'p@wolko.org' }), await callChanges(env), await callChanges(env, { email: 'p@wolko.org' })]) {
    assert.equal(r.status, 401);
    assert.deepEqual(await r.json(), { error: 'unauthorized' });
  }
});

test('승인된 계정은 올리고 받는다', async () => {
  const env = await setup();
  const r = await callPush(env, { email: 'a@wolko.org' });
  assert.equal(r.status, 200);
  const { results } = await r.json();
  assert.equal(results[0].result, 'saved');
  const c = await callChanges(env, { email: 'a@wolko.org' });
  assert.equal(c.status, 200);
  const page = await c.json();
  assert.equal(page.docs.length, 1);
  assert.equal(page.docs[0].updatedByName, '가');
  assert.equal(page.more, false);
});

test('JSON이 아닌 본문은 400 bad-request', async () => {
  const env = await setup();
  const r = await callPush(env, { email: 'a@wolko.org', raw: '{not json' });
  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), { error: 'bad-request' });
});

test('4,000,000바이트가 넘는 요청은 400 too-large', async () => {
  const env = await setup();
  const r = await callPush(env, { email: 'a@wolko.org', raw: JSON.stringify({ docs: [], pad: 'x'.repeat(4_000_001) }) });
  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), { error: 'too-large' });
});

test('since가 숫자가 아니면 0으로 본다', async () => {
  const env = await setup();
  await callPush(env, { email: 'a@wolko.org' });
  const c = await callChanges(env, { email: 'a@wolko.org', since: 'abc' });
  assert.equal((await c.json()).docs.length, 1);
});

test('응답은 Cache-Control: no-store', async () => {
  const env = await setup();
  for (const r of [await callPush(env, { email: 'a@wolko.org' }), await callChanges(env, { email: 'a@wolko.org' }), await callPush(env)]) {
    assert.equal(r.headers.get('Cache-Control'), 'no-store');
  }
});

test('/api 앞단은 불렛포인트 창구를 막지 않는다', () => {
  assert.equal(toolOfApi('/api/bulletpoint/push'), null);
  assert.equal(toolOfApi('/api/bulletpoint/changes'), null);
  assert.equal(toolOfApi('/api/bulletpoint/media/abc'), null);
});

test('포털 계정 저장소가 잠깐 오류를 내면 401이 아니라 503', async () => {
  const env = await setup();
  const t = await token('a@wolko.org');
  env.CAMP_KV.get = async () => { throw new Error('KV down'); };
  const r = await push({ env, request: new Request('https://wolko.org/api/bulletpoint/push', { method: 'POST', headers: { Authorization: `Bearer ${t}` }, body: JSON.stringify(body1) }) });
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { error: 'unavailable' });
  const c = await changes({ env, request: new Request('https://wolko.org/api/bulletpoint/changes?since=0', { headers: { Authorization: `Bearer ${t}` } }) });
  assert.equal(c.status, 503);
});
