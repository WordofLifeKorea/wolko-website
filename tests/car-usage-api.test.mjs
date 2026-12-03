import assert from 'node:assert/strict';
import test from 'node:test';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';
import { onRequestGet as listUsage, onRequestPost as saveUsage, onRequestPatch as patchUsage, onRequestDelete as clearUsage } from '../functions/api/car/usage.js';
import { onRequestGet as getPhoto } from '../functions/api/car/usage-photo.js';

function memoryEnv() {
  const values = new Map();
  const metas = new Map();
  return {
    ADMIN_PASSWORD: 'test-secret',
    CAMP_KV: {
      async get(key, type) {
        const value = values.get(key);
        if (value === undefined) return null;
        if (type === 'json') return JSON.parse(value);
        if (type === 'arrayBuffer') return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
        return value;
      },
      async put(key, value, options) { values.set(key, value); if (options?.metadata) metas.set(key, options.metadata); },
      async getWithMetadata(key, type) {
        const value = values.get(key);
        if (value === undefined) return { value: null, metadata: null };
        const out = type === 'arrayBuffer' ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) : value;
        return { value: out, metadata: metas.get(key) ?? null };
      },
      async delete(key) { values.delete(key); },
      async list({ prefix }) { return { keys: [...values.keys()].filter(name => name.startsWith(prefix)).map(name => ({ name })), list_complete: true }; },
    },
  };
}

function jpeg() {
  const bytes = new Uint8Array(120);
  bytes.set([0xff, 0xd8], 0);
  bytes.set([0xff, 0xd9], 118);
  return new File([bytes], 'before.jpg', { type: 'image/jpeg' });
}

function postRequest(token, fields = {}) {
  const form = new FormData();
  form.set('vehicleId', fields.vehicleId || 'silver-van');
  form.set('useType', fields.useType || 'ministry');
  // 사역용은 비용 처리 계좌가 꼭 있어야 한다 — 기본으로 WOLKO, null 이면 빼고 보낸다
  if (fields.chargeAccount !== null && (fields.useType || 'ministry') === 'ministry') form.set('chargeAccount', fields.chargeAccount || 'wolko');
  if (fields.purpose !== undefined) form.set('purpose', fields.purpose);
  if (fields.photo !== null) form.set('photo', fields.photo || jpeg());
  if (fields.photoAfter) form.set('photoAfter', fields.photoAfter);
  if (fields.tripKm !== null) form.set('tripKm', fields.tripKm ?? '12.5');
  if (fields.tollKrw !== undefined) form.set('tollKrw', fields.tollKrw);
  if (fields.odometerBefore !== undefined) form.set('odometerBefore', fields.odometerBefore);
  if (fields.odometerAfter !== undefined) form.set('odometerAfter', fields.odometerAfter);
  if (fields.photoTakenAt) {
    form.set('photoTakenAt', fields.photoTakenAt);
    form.set('timeSource', 'exif');
  }
  return new Request('https://example.com/api/car/usage', {
    method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form,
  });
}

test('usage entries require login and bind the author to the verified account', async () => {
  const env = memoryEnv();
  const email = 'driver@wol.org';
  await env.CAMP_KV.put(`hub:account:${email}`, JSON.stringify({ email, name: '운전자', status: 'approved' }));
  const token = await createHubSessionToken(env.ADMIN_PASSWORD, email, 'admin');

  assert.equal((await saveUsage({ env, request: postRequest(null) })).status, 401);
  assert.equal((await saveUsage({ env, request: postRequest(token, { vehicleId: 'unknown' }) })).status, 400);
  assert.equal((await saveUsage({ env, request: postRequest(token, { useType: 'other' }) })).status, 400);

  const photoTakenAt = new Date(Date.now() - 60_000).toISOString();
  const saved = await saveUsage({ env, request: postRequest(token, { photoTakenAt }) });
  assert.equal(saved.status, 201);
  const { entry } = await saved.json();
  assert.equal(entry.userEmail, email);
  assert.equal(entry.userName, '운전자');
  assert.equal(entry.useType, 'ministry');
  assert.equal(entry.timeSource, 'exif');
  assert.equal(entry.photoTakenAt, photoTakenAt);
  assert.ok(entry.recordedAt);

  const listed = await listUsage({ env, request: new Request('https://example.com/api/car/usage', { headers: { Authorization: `Bearer ${token}` } }) });
  assert.equal((await listed.json()).entries[0].id, entry.id);

  const url = `https://example.com/api/car/usage-photo?id=${entry.id}`;
  assert.equal((await getPhoto({ env, request: new Request(url) })).status, 401);
  const image = await getPhoto({ env, request: new Request(url, { headers: { Authorization: `Bearer ${token}` } }) });
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('Content-Type'), 'image/jpeg');
});

test('old EXIF time cannot be used as an old vehicle-use timestamp', async () => {
  const env = memoryEnv();
  const email = 'driver@wol.org';
  await env.CAMP_KV.put(`hub:account:${email}`, JSON.stringify({ email, status: 'approved' }));
  const token = await createHubSessionToken(env.ADMIN_PASSWORD, email, 'admin');
  const saved = await saveUsage({ env, request: postRequest(token, { photoTakenAt: '2020-01-01T00:00:00.000Z' }) });
  const { entry } = await saved.json();
  assert.equal(entry.timeSource, 'recorded');
  assert.equal(entry.photoTakenAt, entry.recordedAt);
});

test('a rejected account cannot use an existing signed session', async () => {
  const env = memoryEnv();
  const email = 'driver@wol.org';
  await env.CAMP_KV.put(`hub:account:${email}`, JSON.stringify({ email, status: 'rejected' }));
  const token = await createHubSessionToken(env.ADMIN_PASSWORD, email, 'admin');
  assert.equal((await saveUsage({ env, request: postRequest(token) })).status, 401);
});

test('usage log offers only Silver Carnival and Santa Fe, even if missionary vehicles exist', async () => {
  const env = memoryEnv();
  const email = 'driver@wol.org';
  await env.CAMP_KV.put(`hub:account:${email}`, JSON.stringify({ email, name: '운전자', status: 'approved' }));
  await env.CAMP_KV.put('car:vehicles:missionary', JSON.stringify([{ id: 'kim-car', name: 'Kim' }]));
  const token = await createHubSessionToken(env.ADMIN_PASSWORD, email, 'counselor');
  const res = await listUsage({ env, request: new Request('https://example.com/api/car/usage', { headers: { Authorization: `Bearer ${token}` } }) });
  const data = await res.json();
  assert.deepEqual(data.vehicles.map(v => v.id), ['silver-van', 'santa-fe']);
  const bad = await saveUsage({ env, request: postRequest(token, { vehicleId: 'kim-car' }) });
  assert.equal(bad.status, 400, '선교사 개인 차량은 사용 일지에서 선택할 수 없다');
});

test('mileage after use can be added by the author only', async () => {
  const env = memoryEnv();
  for (const [email, name] of [['driver@wol.org', '운전자'], ['other@wol.org', '다른사람']]) {
    await env.CAMP_KV.put(`hub:account:${email}`, JSON.stringify({ email, name, status: 'approved' }));
  }
  const mine = await createHubSessionToken(env.ADMIN_PASSWORD, 'driver@wol.org', 'counselor');
  const other = await createHubSessionToken(env.ADMIN_PASSWORD, 'other@wol.org', 'counselor');
  const saved = await (await saveUsage({ env, request: postRequest(mine) })).json();
  const patch = (token, body) => patchUsage({ env, request: new Request('https://example.com/api/car/usage', { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  assert.equal((await patch(other, { id: saved.entry.id, mileageAfter: 1000 })).status, 403);
  assert.equal((await patch(mine, { id: saved.entry.id, mileageAfter: -5 })).status, 400);
  assert.equal((await patch(mine, { id: saved.entry.id, mileageAfter: 'abc' })).status, 400);
  const ok = await patch(mine, { id: saved.entry.id, mileageAfter: 45210 });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).entry.mileageAfter, 45210);
  const list = await (await listUsage({ env, request: new Request('https://example.com/api/car/usage', { headers: { Authorization: `Bearer ${mine}` } }) })).json();
  assert.equal(list.entries[0].mileageAfter, 45210);
});

test('clearing the usage log is master-only, needs confirmation, runs in batches and keeps a backup', async () => {
  const env = memoryEnv();
  await env.CAMP_KV.put('hub:account:driver@wol.org', JSON.stringify({ email: 'driver@wol.org', name: '운전자', status: 'approved' }));
  const user = await createHubSessionToken(env.ADMIN_PASSWORD, 'driver@wol.org', 'counselor');
  const master = await createHubSessionToken(env.ADMIN_PASSWORD, 'admin@wolko.org', 'master');
  for (let i = 0; i < 7; i++) await saveUsage({ env, request: postRequest(user) });
  const del = (token, body) => clearUsage({ env, request: new Request('https://example.com/api/car/usage', { method: 'DELETE', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  assert.equal((await del(user, { confirm: 'DELETE-ALL' })).status, 403);
  assert.equal((await del(master, {})).status, 400);
  const first = await (await del(master, { confirm: 'DELETE-ALL' })).json();
  assert.deepEqual([first.count, first.remaining], [5, 2]);
  const second = await (await del(master, { confirm: 'DELETE-ALL' })).json();
  assert.deepEqual([second.count, second.remaining], [2, 0]);
  const list = await (await listUsage({ env, request: new Request('https://example.com/api/car/usage', { headers: { Authorization: `Bearer ${master}` } }) })).json();
  assert.equal(list.entries.length, 0);
  const trashed = await env.CAMP_KV.list({ prefix: 'car:usage:trash:entry:' });
  assert.equal(trashed.keys.length, 7, '삭제 보관함에 백업');
});

test('selected records: master can edit vehicle/purpose of chosen entries only, and delete only the chosen ones (with backup)', async () => {
  const env = memoryEnv();
  await env.CAMP_KV.put('hub:account:driver@wol.org', JSON.stringify({ email: 'driver@wol.org', name: '운전자', status: 'approved' }));
  const user = await createHubSessionToken(env.ADMIN_PASSWORD, 'driver@wol.org', 'counselor');
  const master = await createHubSessionToken(env.ADMIN_PASSWORD, 'admin@wolko.org', 'master');
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push((await (await saveUsage({ env, request: postRequest(user) })).json()).entry.id);
  const call = (fn, method, token, body) => fn({ env, request: new Request('https://example.com/api/car/usage', { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const list = async () => (await (await listUsage({ env, request: new Request('https://example.com/api/car/usage', { headers: { Authorization: `Bearer ${master}` } }) })).json()).entries;
  // 수정: 마스터만, 바꿀 내용이 있어야 하고, 고른 기록만 바뀐다
  assert.equal((await call(patchUsage, 'PATCH', user, { ids, useType: 'personal' })).status, 403);
  assert.equal((await call(patchUsage, 'PATCH', master, { ids: [], useType: 'personal' })).status, 400);
  assert.equal((await call(patchUsage, 'PATCH', master, { ids })).status, 400, '바꿀 내용이 없으면 거절');
  assert.equal((await call(patchUsage, 'PATCH', master, { ids, vehicleId: 'nope' })).status, 400);
  assert.equal((await call(patchUsage, 'PATCH', master, { ids, useType: 'x' })).status, 400);
  const edited = await (await call(patchUsage, 'PATCH', master, { ids: [ids[0], ids[1]], useType: 'personal', vehicleId: 'santa-fe' })).json();
  assert.equal(edited.count, 2);
  const after = await list();
  const byId = Object.fromEntries(after.map(e => [e.id, e]));
  assert.deepEqual([byId[ids[0]].useType, byId[ids[0]].vehicleId, byId[ids[0]].vehicleName, byId[ids[0]].editedBy], ['personal', 'santa-fe', 'Santa Fe', 'admin@wolko.org']);
  assert.notEqual(byId[ids[2]].useType, 'x');
  assert.equal(byId[ids[2]].editedBy, undefined, '고르지 않은 기록은 그대로');
  // 비용 처리 계좌: 사역용 기록만 바뀌고, 개인용으로 바꾼 기록에서는 지워진다
  assert.equal(byId[ids[0]].chargeAccount, undefined);
  assert.equal((await call(patchUsage, 'PATCH', master, { ids, chargeAccount: 'nope' })).status, 400);
  await call(patchUsage, 'PATCH', master, { ids, chargeAccount: 'camp-team' });
  const charged = Object.fromEntries((await list()).map(e => [e.id, e]));
  assert.deepEqual(ids.map(id => charged[id].chargeAccount), [undefined, undefined, 'camp-team', 'camp-team']);
  // 삭제: 마스터만, 고른 것만, 백업이 남는다
  assert.equal((await call(clearUsage, 'DELETE', user, { ids: [ids[2]] })).status, 403);
  assert.equal((await call(clearUsage, 'DELETE', master, { ids: [] })).status, 400);
  assert.equal((await call(clearUsage, 'DELETE', master, { ids: Array.from({ length: 51 }, (_, i) => 'x' + i) })).status, 400, '한 번에 50건까지');
  const gone = await (await call(clearUsage, 'DELETE', master, { ids: [ids[2], ids[3], 'missing-id'] })).json();
  assert.deepEqual([gone.count, gone.removed.sort()], [2, [ids[2], ids[3]].sort()]);
  assert.deepEqual((await list()).map(e => e.id).sort(), [ids[0], ids[1]].sort(), '고르지 않은 기록은 남는다');
  assert.equal((await env.CAMP_KV.list({ prefix: 'car:usage:trash:entry:' })).keys.length, 2, '삭제 보관함에 백업');
});

test('usage log page: master-only "관리" button with checkbox selection, and photos auto-fit the screen', async () => {
  const { readFileSync } = await import('node:fs');
  const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
  const page = read('../src/pages/portal/car-log/index.astro'), js = read('../public/car-log.js'), css = read('../public/car-log.css');
  assert.match(page, /id="manageBtn"[^>]*hidden[^>]*>관리</, '기본은 숨김, 이름은 관리');
  assert.doesNotMatch(page + js, /전체 비우기|clearAllBtn/, '전체 비우기 버튼은 없다');
  assert.match(js, /\$\('manageBtn'\)\.hidden = me\.role !== 'master'/);
  assert.match(js, /check\.type = 'checkbox'/);
  assert.match(page, /id="editSelBtn"[^>]*>선택 수정</);
  assert.match(page, /id="delSelBtn"[^>]*>선택 삭제</);
  assert.match(css, /\.log-photo-dialog img \{[^}]*max-height:calc\(100dvh - 72px\)/, '사진은 화면 높이 안에 맞춰 축소');
});

test('usage log page: one card per vehicle, one line per record, click to expand', async () => {
  const { readFileSync } = await import('node:fs');
  const js = readFileSync(new URL('../public/car-log.js', import.meta.url), 'utf8');
  assert.match(js, /log-vehicle-head/);
  assert.match(js, /openVehicles/);
  assert.match(js, /log-line-toggle/);
  assert.match(js, /openEntries/);
  assert.match(js, /log-line-body/);
});

test('ministry trips store a short trimmed purpose; personal trips never keep one', async () => {
  const env = memoryEnv();
  const email = 'driver@wol.org';
  await env.CAMP_KV.put(`hub:account:${email}`, JSON.stringify({ email, name: '운전자', status: 'approved' }));
  const token = await createHubSessionToken(env.ADMIN_PASSWORD, email, 'admin');
  const ministry = await (await saveUsage({ env, request: postRequest(token, { purpose: '  평택   캠프 장보기 ' }) })).json();
  assert.equal(ministry.entry.purpose, '평택 캠프 장보기');
  const long = await (await saveUsage({ env, request: postRequest(token, { purpose: 'a'.repeat(200) }) })).json();
  assert.equal(long.entry.purpose.length, 60);
  const personal = await (await saveUsage({ env, request: postRequest(token, { useType: 'personal', purpose: '개인 일정' }) })).json();
  assert.equal(personal.entry.purpose, undefined);
});

test('ministry trips must name the account the cost is charged to; personal trips never keep one', async () => {
  const env = memoryEnv();
  const email = 'driver@wol.org';
  await env.CAMP_KV.put(`hub:account:${email}`, JSON.stringify({ email, name: '운전자', status: 'approved' }));
  const token = await createHubSessionToken(env.ADMIN_PASSWORD, email, 'admin');
  const missing = await saveUsage({ env, request: postRequest(token, { purpose: '장보기', chargeAccount: null }) });
  assert.equal(missing.status, 400);
  assert.match((await missing.json()).error, /비용 처리 계좌/);
  assert.equal((await saveUsage({ env, request: postRequest(token, { purpose: '장보기', chargeAccount: 'bank-of-me' }) })).status, 400);
  for (const id of ['personal', 'camp-team', 'student-ministry', 'wolko', 'resources-media']) {
    const saved = await (await saveUsage({ env, request: postRequest(token, { purpose: '장보기', chargeAccount: id }) })).json();
    assert.equal(saved.entry.chargeAccount, id);
  }
  const personal = await (await saveUsage({ env, request: postRequest(token, { useType: 'personal' }) })).json();
  assert.equal(personal.entry.chargeAccount, undefined);
  const listed = await (await listUsage({ env, request: new Request('https://example.com/api/car/usage', { headers: { Authorization: `Bearer ${token}` } }) })).json();
  assert.deepEqual(listed.chargeAccounts.map(a => a.id), ['personal', 'camp-team', 'student-ministry', 'wolko', 'resources-media']);
});

test('trip distance is required, photos are optional, and the after photo is stored and served separately', async () => {
  const env = memoryEnv();
  const email = 'driver@wol.org';
  await env.CAMP_KV.put(`hub:account:${email}`, JSON.stringify({ email, name: '운전자', status: 'approved' }));
  const token = await createHubSessionToken(env.ADMIN_PASSWORD, email, 'admin');
  const missing = await saveUsage({ env, request: postRequest(token, { tripKm: null }) });
  assert.equal(missing.status, 400);
  assert.match((await missing.json()).error, /총 운행 거리/);
  for (const bad of ['-3', 'abc', '99999']) assert.equal((await saveUsage({ env, request: postRequest(token, { tripKm: bad }) })).status, 400, bad);

  const noPhoto = await saveUsage({ env, request: postRequest(token, { photo: null, tripKm: '23.46' }) });
  assert.equal(noPhoto.status, 201);
  const entry = (await noPhoto.json()).entry;
  assert.equal(entry.tripKm, 23.5, '소수 한 자리로 저장');
  assert.equal(entry.hasPhoto, false);
  assert.equal(entry.hasPhotoAfter, false);
  assert.equal((await getPhoto({ env, request: new Request(`https://example.com/api/car/usage-photo?id=${entry.id}`, { headers: { Authorization: `Bearer ${token}` } }) })).status, 404);

  const both = await (await saveUsage({ env, request: postRequest(token, { photoAfter: jpeg(), tripKm: '5' }) })).json();
  assert.equal(both.entry.hasPhoto, true);
  assert.equal(both.entry.hasPhotoAfter, true);
  const get = which => getPhoto({ env, request: new Request(`https://example.com/api/car/usage-photo?id=${both.entry.id}${which}`, { headers: { Authorization: `Bearer ${token}` } }) });
  assert.equal((await get('')).status, 200);
  assert.equal((await get('&which=after')).status, 200);
  assert.equal((await get('')).headers.get('Content-Type'), 'image/jpeg');

  const afterOnly = await (await saveUsage({ env, request: postRequest(token, { photo: null, photoAfter: jpeg(), tripKm: '1' }) })).json();
  assert.equal(afterOnly.entry.hasPhoto, false);
  assert.equal(afterOnly.entry.hasPhotoAfter, true);
});

test('임시 저장: 본인 계정에만 30일 동안 보관하고, 정식 저장하면 지운다', async () => {
  const D = await import('../functions/api/car/usage-draft.js');
  const env = memoryEnv();
  const ttls = [];
  const put = env.CAMP_KV.put;
  env.CAMP_KV.put = async (key, value, options) => { if (options?.expirationTtl) ttls.push(options.expirationTtl); return put(key, value, options); };
  const mk = async (email, name) => {
    await env.CAMP_KV.put(`hub:account:${email}`, JSON.stringify({ email, name, status: 'approved' }));
    return createHubSessionToken(env.ADMIN_PASSWORD, email, 'counselor');
  };
  const a = await mk('a@wol.org', 'A'), b = await mk('b@wol.org', 'B');
  const call = (fn, token, { method = 'GET', query = '', body, headers = {} } = {}) => fn({ env, request: new Request(`https://example.com/api/car/usage-draft${query}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body }) });

  assert.equal((await call(D.onRequestGet, null)).status, 401);
  assert.equal((await (await call(D.onRequestGet, a)).json()).draft, null);

  const saved = await (await call(D.onRequestPut, a, { method: 'PUT', body: JSON.stringify({ vehicleId: 'silver-van', useType: 'ministry', purpose: ' 장보기 ', tripKm: '12.5' }) })).json();
  assert.equal(saved.draft.purpose, '장보기');
  assert.equal(saved.draft.vehicleId, 'silver-van');
  assert.ok(Math.abs(Date.parse(saved.draft.expiresAt) - Date.parse(saved.draft.savedAt) - 30 * 86400_000) < 1000, '만료는 저장 시각 30일 뒤');
  assert.ok(ttls.every(t => t === 30 * 86400), 'KV 만료(TTL)도 30일');

  // 알 수 없는 차량·목적은 비운다
  const dirty = await (await call(D.onRequestPut, a, { method: 'PUT', body: JSON.stringify({ vehicleId: 'x', useType: 'y', tripKm: '3' }) })).json();
  assert.deepEqual([dirty.draft.vehicleId, dirty.draft.useType, dirty.draft.tripKm], ['', '', '3']);

  // 사진: JPG만, 입력 칸을 다시 저장해도 사진 표시는 유지
  const bytes = new Uint8Array(120); bytes.set([0xff, 0xd8], 0); bytes.set([0xff, 0xd9], 118);
  assert.equal((await call(D.onRequestPut, a, { method: 'PUT', query: '?photo=before', body: new Uint8Array(150) })).status, 400, 'JPG가 아니면 거절');
  const withPhoto = await (await call(D.onRequestPut, a, { method: 'PUT', query: '?photo=before', body: bytes, headers: { 'X-Photo-Taken-At': '2026-10-20T01:00:00.000Z' } })).json();
  assert.equal(withPhoto.draft.hasPhoto, true);
  assert.equal(withPhoto.draft.photoTakenAt, '2026-10-20T01:00:00.000Z');
  const again = await (await call(D.onRequestPut, a, { method: 'PUT', body: JSON.stringify({ vehicleId: 'santa-fe', useType: 'personal', tripKm: '5' }) })).json();
  assert.equal(again.draft.hasPhoto, true);
  assert.equal(again.draft.vehicleId, 'santa-fe');
  const image = await call(D.onRequestGet, a, { query: '?photo=before' });
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('Content-Type'), 'image/jpeg');

  // 다른 계정은 볼 수 없다
  assert.equal((await (await call(D.onRequestGet, b)).json()).draft, null);
  assert.equal((await call(D.onRequestGet, b, { query: '?photo=before' })).status, 404);

  // 사진만 지우기, 그리고 정식 저장하면 임시본 전체가 사라진다
  assert.equal((await (await call(D.onRequestDelete, a, { method: 'DELETE', query: '?photo=before' })).json()).draft.hasPhoto, false);
  assert.equal((await call(D.onRequestGet, a, { query: '?photo=before' })).status, 404);
  await call(D.onRequestPut, a, { method: 'PUT', query: '?photo=after', body: bytes });
  assert.equal((await saveUsage({ env, request: postRequest(a, { tripKm: '5' }) })).status, 201);
  assert.equal((await (await call(D.onRequestGet, a)).json()).draft, null);
  assert.equal((await call(D.onRequestGet, a, { query: '?photo=after' })).status, 404);
});

test('계기판 숫자(자동 인식 후 확인한 값)는 정수만 저장하고, 운행 후 값은 사용 후 마일리지로도 쓴다', async () => {
  const env = memoryEnv();
  const email = 'driver@wol.org';
  await env.CAMP_KV.put(`hub:account:${email}`, JSON.stringify({ email, name: '운전자', status: 'approved' }));
  const token = await createHubSessionToken(env.ADMIN_PASSWORD, email, 'admin');
  const ok = (await (await saveUsage({ env, request: postRequest(token, { photo: null, tripKm: '32', odometerBefore: '52310', odometerAfter: '52342' }) })).json()).entry;
  assert.equal(ok.odometerBefore, 52310);
  assert.equal(ok.odometerAfter, 52342);
  assert.equal(ok.mileageAfter, 52342);
  const bad = (await (await saveUsage({ env, request: postRequest(token, { photo: null, tripKm: '5', odometerBefore: 'abc', odometerAfter: '9999999' }) })).json()).entry;
  assert.equal(bad.odometerBefore, undefined);
  assert.equal(bad.odometerAfter, undefined);
  assert.equal(bad.mileageAfter, undefined);
});

test('하이패스 사용 금액: 저장할 때 적거나 나중에 기록에서 적고 고칠 수 있다', async () => {
  const env = memoryEnv();
  const email = 'driver@wol.org', other = 'other@wol.org';
  for (const e of [email, other]) await env.CAMP_KV.put(`hub:account:${e}`, JSON.stringify({ email: e, name: e, status: 'approved' }));
  const token = await createHubSessionToken(env.ADMIN_PASSWORD, email, 'admin');
  const otherToken = await createHubSessionToken(env.ADMIN_PASSWORD, other, 'admin');
  for (const bad of ['-1', 'abc', '3.5', '2000000']) assert.equal((await saveUsage({ env, request: postRequest(token, { photo: null, tollKrw: bad }) })).status, 400, bad);
  const withToll = (await (await saveUsage({ env, request: postRequest(token, { photo: null, tollKrw: '3,450' }) })).json()).entry;
  assert.equal(withToll.tollKrw, 3450, '쉼표가 있어도 숫자로 저장');
  const blank = (await (await saveUsage({ env, request: postRequest(token, { photo: null, tollKrw: '' }) })).json()).entry;
  assert.equal(blank.tollKrw, undefined, '비우면 남기지 않는다');
  const patch = (tk, body) => patchUsage({ env, request: new Request('https://example.com/api/car/usage', { method: 'PATCH', headers: { Authorization: `Bearer ${tk}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  assert.equal((await patch(otherToken, { id: blank.id, tollKrw: 1000 })).status, 403, '남의 기록은 못 고친다');
  assert.equal((await patch(token, { id: blank.id, tollKrw: -5 })).status, 400);
  const added = await patch(token, { id: blank.id, tollKrw: 2800 });
  assert.equal(added.status, 200);
  assert.equal((await added.json()).entry.tollKrw, 2800);
  const cleared = (await (await patch(token, { id: withToll.id, tollKrw: 0 })).json()).entry;
  assert.equal(cleared.tollKrw, undefined, '0 으로 고치면 지운다');
  assert.equal(cleared.tripKm, 12.5, '거리는 그대로');
});

test('지난 기록 고치기: 본인 · 마스터만, 바뀐 항목과 누가 · 언제를 수정 기록에 남긴다', async () => {
  const env = memoryEnv();
  for (const [email, name] of [['driver@wol.org', '운전자'], ['other@wol.org', '다른사람'], ['admin@wolko.org', '관리자']]) {
    await env.CAMP_KV.put(`hub:account:${email}`, JSON.stringify({ email, name, status: 'approved' }));
  }
  const mine = await createHubSessionToken(env.ADMIN_PASSWORD, 'driver@wol.org', 'counselor');
  const other = await createHubSessionToken(env.ADMIN_PASSWORD, 'other@wol.org', 'counselor');
  const master = await createHubSessionToken(env.ADMIN_PASSWORD, 'admin@wolko.org', 'master');
  const saved = (await (await saveUsage({ env, request: postRequest(mine, { purpose: '장보기', tripKm: '30' }) })).json()).entry;
  const patch = (token, body) => patchUsage({ env, request: new Request('https://example.com/api/car/usage', { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });

  assert.equal((await patch(other, { id: saved.id, edit: { tripKm: 35 } })).status, 403, '남의 기록은 못 고친다');
  assert.equal((await patch(mine, { id: saved.id, edit: { tripKm: 30 } })).status, 400, '바뀐 것이 없으면 거절');
  assert.equal((await patch(mine, { id: saved.id, edit: { tripDate: '2019-12-31' } })).status, 400);
  assert.equal((await patch(mine, { id: saved.id, edit: { vehicleId: 'kim-car' } })).status, 400);

  const r1 = await patch(mine, { id: saved.id, edit: { tripDate: '2026-11-20', tripKm: '35', purpose: '교회 방문', chargeAccount: 'wolko' } });
  assert.equal(r1.status, 200);
  const e1 = (await r1.json()).entry;
  assert.equal(e1.tripDate, '2026-11-20'); assert.equal(e1.tripKm, 35); assert.equal(e1.purpose, '교회 방문');
  assert.equal(e1.editLog.length, 1);
  assert.equal(e1.editLog[0].by, 'driver@wol.org'); assert.equal(e1.editLog[0].name, '운전자');
  assert.ok(Date.parse(e1.editLog[0].at));
  assert.deepEqual(e1.editLog[0].changes.map(c => c.field).filter(f => f !== 'cost').sort(), ['purpose', 'tripDate', 'tripKm'], '금액이 바뀌면 cost 도 함께 남는다');
  assert.deepEqual(e1.editLog[0].changes.find(c => c.field === 'tripKm'), { field: 'tripKm', from: 30, to: 35 });

  // 마스터가 개인용으로 바꾸면 사역용 항목(목적 · 계좌)은 지워지고 기록에 남는다
  const e2 = (await (await patch(master, { id: saved.id, edit: { useType: 'personal', splitNote: '홍길동', splitCount: 2 } })).json()).entry;
  assert.equal(e2.useType, 'personal'); assert.equal(e2.purpose, undefined); assert.equal(e2.chargeAccount, undefined); assert.equal(e2.splitCount, 2);
  assert.equal(e2.editLog.length, 2);
  assert.equal(e2.editLog[1].by, 'admin@wolko.org');
  assert.ok(e2.editLog[1].changes.some(c => c.field === 'chargeAccount' && c.from === 'wolko' && c.to === null));

  // 사역용으로 되돌릴 때 계좌가 없으면 거절
  assert.equal((await patch(mine, { id: saved.id, edit: { useType: 'ministry' } })).status, 400);

  // 하이패스 · 마일리지 수정도 기록에 남는다(처음 적는 마일리지는 남기지 않는다)
  await patch(mine, { id: saved.id, tollKrw: 3000 });
  await patch(mine, { id: saved.id, mileageAfter: 1000 });
  const e3 = (await (await patch(mine, { id: saved.id, mileageAfter: 1010 })).json()).entry;
  assert.deepEqual(e3.editLog.slice(-2).map(x => x.changes[0].field), ['tollKrw', 'mileageAfter']);
  assert.deepEqual(e3.editLog.at(-1).changes[0], { field: 'mileageAfter', from: 1000, to: 1010 });

  // 화면: 본인 · 마스터에게 수정 단추, 수정 기록은 누구에게나
  const { readFileSync } = await import('node:fs');
  const js = readFileSync(new URL('../public/car-log.js', import.meta.url), 'utf8');
  assert.match(js, /if \(me && \(entry\.userEmail === me\.email \|\| me\.role === 'master'\)\) detail\.append\(editRecordBlock\(entry\)\);/);
  assert.match(js, /if \(Array\.isArray\(entry\.editLog\) && entry\.editLog\.length\) detail\.append\(editLogBlock\(entry\)\);/);
});

test('개인용 비용 내는 방법: 계좌번호 · 예금주 · 두 가지 방법, 개인용일 때만', async () => {
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../src/pages/portal/car-log/index.astro', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/car-log.js', import.meta.url), 'utf8');
  assert.match(page, /<b id="payAccountNo">301-0278-8185-71<\/b>/);
  assert.match(page, /\(사\)한국생명의말씀협회/);
  assert.match(js, /payOpt1: 'Option 1: 위 계좌로 이체', payOpt2: 'Option 2: Pay to Jenny'/);
  assert.match(js, /const PAY_ACCOUNT = '301-0278-8185-71';/);
  assert.match(js, /\$\('payBox'\)\.hidden = !personal;/);
});

test('지난 기록 고치기(검토 반영): 예전 기록 · 기준값 유지 · 목적 필요 · 관리 창 단추', async () => {
  const env = memoryEnv();
  await env.CAMP_KV.put('hub:account:driver@wol.org', JSON.stringify({ email: 'driver@wol.org', name: '운전자', status: 'approved' }));
  const mine = await createHubSessionToken(env.ADMIN_PASSWORD, 'driver@wol.org', 'counselor');
  const patch = body => patchUsage({ env, request: new Request('https://example.com/api/car/usage', { method: 'PATCH', headers: { Authorization: `Bearer ${mine}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  // 운행 거리 · 운행 날짜가 없던 예전 기록 — 목적만 고쳐도 된다(거리 빈칸 · 기본 날짜는 바꾼 것으로 보지 않는다)
  const old = { id: 'old1', vehicleId: 'silver-van', vehicleName: '실버', useType: 'ministry', purpose: '장보기', chargeAccount: 'wolko', photoTakenAt: '2026-10-05T01:00:00Z', recordedAt: '2026-10-05T01:00:00Z', userEmail: 'driver@wol.org', userName: '운전자' };
  await env.CAMP_KV.put('car:usage:entry:old1', JSON.stringify(old));
  {
    const r = await patch({ id: 'old1', edit: { purpose: '교회 방문', tripKm: '', tripDate: '2026-10-05' } });
    assert.equal(r.status, 200);
    const e = (await r.json()).entry;
    assert.deepEqual(e.editLog[0].changes.map(c => c.field), ['purpose']);
    assert.equal(e.tripDate, undefined); assert.equal(e.tripKm, undefined);
    assert.equal((await patch({ id: 'old1', edit: { purpose: '' } })).status, 400, '사역용 목적은 지울 수 없다');
  }
  // 날짜가 그대로면 저장해 둔 기준값(기름값 · 환율)으로 다시 계산한다
  const stored = { id: 'r1', vehicleId: 'silver-van', vehicleName: '실버', useType: 'personal', tripKm: 10, tripDate: '2026-11-01', cost: { dieselKrw: 1500, usdKrw: 1300, maintenancePerKm: 35, kmPerLiter: 11, splitCount: 1 }, photoTakenAt: '2026-11-01T01:00:00Z', recordedAt: '2026-11-01T01:00:00Z', userEmail: 'driver@wol.org', userName: '운전자' };
  await env.CAMP_KV.put('car:usage:entry:r1', JSON.stringify(stored));
  {
    const e = (await (await patch({ id: 'r1', edit: { tripKm: '20' } })).json()).entry;
    assert.equal(e.cost.dieselKrw, 1500); assert.equal(e.cost.usdKrw, 1300);
    assert.ok(e.editLog[0].changes.some(c => c.field === 'cost'));
    const e2 = (await (await patch({ id: 'r1', edit: { splitNote: '홍길동' } })).json()).entry;
    assert.ok(!e2.editLog[1].changes.some(c => c.field === 'tripKm'));
  }
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../public/car-log.css', import.meta.url), 'utf8');
  assert.equal((css.match(/\.log-edit-actions \{/g) || []).length, 1, '관리 창(선택한 기록 수정)의 단추 줄 규칙은 하나만');
});
