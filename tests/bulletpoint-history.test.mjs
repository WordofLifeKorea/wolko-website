// 불렛포인트 웹 편집: 지난 판 목록·내용, 성경 구절 창구
import assert from 'node:assert/strict';
import test from 'node:test';
import { fakeD1 } from './helpers/campteam-fakes.mjs';
import { createHubSessionToken, putAccount } from '../functions/lib/hubAccounts.js';
import { pushDocs } from '../functions/lib/bulletpointSync.js';
import { onRequestGet as history } from '../functions/api/bulletpoint/history.js';
import { onRequestGet as verse } from '../functions/api/bulletpoint/verse.js';

const SECRET = 'bp-secret';
const T0 = Date.parse('2026-12-03T00:00:00.000Z');
const iso = (ms) => new Date(ms).toISOString();
function memoryKv() {
  const values = new Map();
  return { async get(k, t) { const v = values.get(k); return v == null ? null : (t === 'json' ? JSON.parse(v) : v); }, async put(k, v) { values.set(k, v); } };
}
async function setup() {
  const env = { DB: fakeD1({ seed: false }), CAMP_KV: memoryKv(), ADMIN_PASSWORD: SECRET };
  await putAccount(env, { email: 'a@wolko.org', name: '가', role: 'counselor', status: 'approved' });
  return env;
}
const auth = async (email = 'a@wolko.org') => (email ? { Authorization: `Bearer ${await createHubSessionToken(SECRET, email, 'counselor')}` } : {});
const doc = (title, baseSeq, at) => ({ kind: 'song', id: 's1', baseSeq, overrode: null, updatedAt: iso(at), deleted: false, body: { id: 's1', title: { ko: title }, updatedAt: iso(at) } });
const call = async (fn, env, query, email) => fn({ env, request: new Request(`https://wolko.org/api/bulletpoint/x?${query}`, { headers: await auth(email) }) });

async function seeded() {
  const env = await setup();
  const A = { email: 'a@wolko.org', name: '가' };
  const B = { email: 'b@wolko.org', name: '나' };
  const [r1] = await pushDocs(env.DB, A, [doc('첫 판', null, T0)], T0);
  const [r2] = await pushDocs(env.DB, B, [doc('둘째 판', r1.seq, T0 + 1000)], T0 + 60_000);
  await pushDocs(env.DB, A, [doc('겹친 판', r1.seq, T0 + 2000)], T0 + 120_000);
  return { env, r1, r2 };
}

test('지난 판 목록: 지금 판과 지난 판(밀려난 판·겹쳐서 안 받은 판)을 새것부터, 내용 없이', async () => {
  const { env, r2 } = await seeded();
  const r = await call(history, env, 'kind=song&id=s1');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
  const { current, versions } = await r.json();
  assert.equal(current.seq, r2.seq);
  assert.equal(current.updatedByName, '나');
  assert.equal(versions.length, 2);
  assert.deepEqual(versions.map((v) => v.outcome), ['conflict', 'replaced']);
  assert.deepEqual(versions.map((v) => v.updatedByName), ['가', '가']);
  assert.ok(versions.every((v) => Number.isInteger(v.hid) && v.savedAt && v.body === undefined));
});

test('지난 판 하나의 내용을 hid로 받는다', async () => {
  const { env } = await seeded();
  const { versions } = await (await call(history, env, 'kind=song&id=s1')).json();
  const r = await call(history, env, `hid=${versions[1].hid}`);
  assert.equal(r.status, 200);
  const v = await r.json();
  assert.equal(v.kind, 'song');
  assert.equal(v.id, 's1');
  assert.equal(v.body.title.ko, '첫 판');
  assert.equal((await call(history, env, 'hid=99999')).status, 404);
});

test('지난 판: 틀린 kind·id는 400, 없는 문서는 빈 목록, 표가 없으면 401', async () => {
  const { env } = await seeded();
  assert.equal((await call(history, env, 'kind=note&id=s1')).status, 400);
  assert.equal((await call(history, env, 'kind=song&id=bad id')).status, 400);
  assert.equal((await call(history, env, 'hid=abc')).status, 400);
  assert.deepEqual(await (await call(history, env, 'kind=song&id=none')).json(), { current: null, versions: [] });
  assert.equal((await call(history, env, 'kind=song&id=s1', null)).status, 401);
});

test('성경 구절: 주소가 없거나 못 찾으면 400과 안내 글, 표가 없으면 401', async () => {
  const env = await setup();
  const none = await call(verse, env, 'ref=');
  assert.equal(none.status, 400);
  const bad = await call(verse, env, `ref=${encodeURIComponent('없는책 99:99')}`);
  assert.equal(bad.status, 400);
  assert.equal(typeof (await bad.json()).error, 'string');
  assert.equal((await call(verse, env, 'ref=x', null)).status, 401);
});
