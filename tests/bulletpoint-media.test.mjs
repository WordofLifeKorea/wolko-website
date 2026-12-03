// 불렛포인트 동기화: 미디어 조각 창구 (functions/api/bulletpoint/media/…)
import assert from 'node:assert/strict';
import test from 'node:test';
import { fakeD1 } from './helpers/campteam-fakes.mjs';
import { createHubSessionToken, putAccount } from '../functions/lib/hubAccounts.js';
import { onRequestGet as info, onRequestPost as start } from '../functions/api/bulletpoint/media/[hash].js';
import { onRequestGet as getPart, onRequestPut as putPart } from '../functions/api/bulletpoint/media/[hash]/[part].js';

const SECRET = 'bp-secret';
const PART = 8_388_608;
const HASH = 'ab'.repeat(32);
const NAS_TOKEN = 'n'.repeat(40);

function memoryKv() {
  const values = new Map();
  return {
    async get(key, type) { const v = values.get(key); return v == null ? null : (type === 'json' ? JSON.parse(v) : v); },
    async put(key, value) { values.set(key, value); },
  };
}

/** 메모리 NAS 저장 창구: PUT 201, GET 200, 그 밖 404. failPut이면 PUT에 500 */
function fakeNas() {
  const files = new Map();
  const nas = { files, auth: [], failPut: false };
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.origin !== 'https://nas.test' || !u.pathname.startsWith('/files/')) throw new Error(`unexpected fetch ${url}`);
    const key = u.pathname.slice('/files/'.length);
    nas.auth.push(new Headers(init.headers).get('Authorization'));
    if ((init.method || 'GET') === 'PUT') {
      if (nas.failPut) return new Response('down', { status: 500 });
      files.set(key, new Uint8Array(await new Response(init.body).arrayBuffer()));
      return new Response(null, { status: 201 });
    }
    const bytes = files.get(key);
    return bytes ? new Response(bytes, { status: 200, headers: { 'Content-Length': String(bytes.length) } }) : new Response('nope', { status: 404 });
  };
  return nas;
}

async function setup({ nas = true } = {}) {
  const env = { DB: fakeD1({ seed: false }), CAMP_KV: memoryKv(), ADMIN_PASSWORD: SECRET };
  if (nas) Object.assign(env, { TEACH_NAS_URL: 'https://nas.test', TEACH_NAS_TOKEN: NAS_TOKEN });
  await putAccount(env, { email: 'a@wolko.org', name: '가', role: 'counselor', status: 'approved' });
  return { env, nas: fakeNas() };
}
async function auth(email = 'a@wolko.org') {
  return email ? { Authorization: `Bearer ${await createHubSessionToken(SECRET, email, 'counselor')}` } : {};
}
const url = (path) => `https://wolko.org/api/bulletpoint/media/${path}`;
async function callStart(env, body, { email, hash = HASH } = {}) {
  return start({ env, params: { hash }, request: new Request(url(hash), { method: 'POST', headers: { ...(await auth(email)), 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
}
async function callInfo(env, hash = HASH) {
  return info({ env, params: { hash }, request: new Request(url(hash), { headers: await auth() }) });
}
async function callPut(env, n, bytes, { length = bytes.length, hash = HASH } = {}) {
  return putPart({ env, params: { hash, part: String(n) }, request: new Request(url(`${hash}/${n}`), { method: 'PUT', headers: { ...(await auth()), 'Content-Type': 'application/octet-stream', 'Content-Length': String(length) }, body: bytes }) });
}
async function callGet(env, n, hash = HASH) {
  return getPart({ env, params: { hash, part: String(n) }, request: new Request(url(`${hash}/${n}`), { headers: await auth() }) });
}
const video = (size) => ({ ext: 'mp4', kind: 'video', size });
const fill = (n, v) => new Uint8Array(n).fill(v);

test('처음 시작하면 complete false, partSize 8388608, received []', async () => {
  const { env } = await setup();
  const r = await callStart(env, video(100));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { complete: false, partSize: PART, received: [] });
});

test('2GiB를 넘는 크기, 틀린 hash·ext·kind는 400', async () => {
  const { env } = await setup();
  for (const [body, hash] of [[video(2_147_483_649), HASH], [video(0), HASH], [video(10), 'XYZ'], [{ ext: 'exe', kind: 'video', size: 10 }, HASH], [{ ext: 'mp4', kind: 'audio', size: 10 }, HASH]]) {
    const r = await callStart(env, body, { hash });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.deepEqual(await r.json(), { error: 'bad-request' });
  }
  assert.equal((await callStart(env, video(2_147_483_648))).status, 200);
});

test('조각 크기가 맞지 않으면 400 bad-part, 맞으면 NAS에 private-…bin으로 올리고 Bearer를 붙인다', async () => {
  const { env, nas } = await setup();
  await callStart(env, video(10));
  const wrong = await callPut(env, 0, fill(9, 1));
  assert.equal(wrong.status, 400);
  assert.deepEqual(await wrong.json(), { error: 'bad-part' });
  const ok = await callPut(env, 0, fill(10, 1));
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { received: [0], complete: true });
  const keys = [...nas.files.keys()];
  assert.equal(keys.length, 1);
  assert.match(keys[0], /^private-[0-9a-f-]{36}\.bin$/);
  assert.ok(nas.auth.every((a) => a === `Bearer ${NAS_TOKEN}`));
});

test('조각 번호가 정수가 아니거나 범위 밖이면 400 bad-part', async () => {
  const { env } = await setup();
  await callStart(env, video(10));
  for (const n of ['1', '-1', 'x', '0.5']) {
    const r = await callPut(env, n, fill(10, 1));
    assert.equal(r.status, 400, n);
    assert.deepEqual(await r.json(), { error: 'bad-part' });
  }
  const unknown = await callPut(env, 0, fill(10, 1), { hash: 'cd'.repeat(32) });
  assert.equal(unknown.status, 400);
});

test('조각이 다 모이면 complete true, 다시 시작해도 complete true', async () => {
  const { env } = await setup();
  const size = PART + 1;
  await callStart(env, video(size));
  const last = await callPut(env, 1, fill(1, 2));
  assert.deepEqual(await last.json(), { received: [1], complete: false });
  const again = await callStart(env, video(size));
  assert.deepEqual(await again.json(), { complete: false, partSize: PART, received: [1] });
  const first = await callPut(env, 0, fill(PART, 1));
  assert.deepEqual(await first.json(), { received: [0, 1], complete: true });
  assert.deepEqual(await (await callStart(env, video(size))).json(), { complete: true });
});

test('다 모이기 전 GET은 404, 다 모인 뒤 GET은 올린 바이트 그대로', async () => {
  const { env } = await setup();
  const size = PART + 3;
  await callStart(env, video(size));
  await callPut(env, 0, fill(PART, 7));
  const early = await callGet(env, 0);
  assert.equal(early.status, 404);
  assert.deepEqual(await early.json(), { error: 'not-found' });
  await callPut(env, 1, new Uint8Array([1, 2, 3]));
  const r = await callGet(env, 1);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Content-Type'), 'application/octet-stream');
  assert.equal(r.headers.get('Content-Length'), '3');
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), new Uint8Array([1, 2, 3]));
  assert.equal((await callGet(env, 2)).status, 400);
});

test('GET …/media/<hash>는 complete·size·partSize·ext를 주고, 모르는 hash는 404', async () => {
  const { env } = await setup();
  assert.equal((await callInfo(env)).status, 404);
  await callStart(env, { ext: 'png', kind: 'image', size: 4 });
  await callPut(env, 0, fill(4, 9));
  const r = await callInfo(env);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { complete: true, size: 4, partSize: PART, ext: 'png', received: [0] });
});

test('NAS가 201이 아니면 503이고 그 조각은 받은 것으로 적지 않는다', async () => {
  const { env, nas } = await setup();
  await callStart(env, video(10));
  nas.failPut = true;
  const r = await callPut(env, 0, fill(10, 1));
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { error: 'media-unavailable' });
  assert.deepEqual(await (await callStart(env, video(10))).json(), { complete: false, partSize: PART, received: [] });
});

test('NAS 설정이 없으면 503 media-unavailable', async () => {
  const { env } = await setup({ nas: false });
  const r = await callStart(env, video(10));
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { error: 'media-unavailable' });
});

test('표가 없으면 401', async () => {
  const { env } = await setup();
  const r = await callStart(env, video(10), { email: null });
  assert.equal(r.status, 401);
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
});
