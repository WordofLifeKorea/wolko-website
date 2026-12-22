import assert from 'node:assert/strict';
import test from 'node:test';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';
import { onRequestGet as getSettle, onRequestPost as postSettle } from '../functions/api/car/settle.js';
import { onRequestGet as listUsage } from '../functions/api/car/usage.js';
import { applySettleAction, foldEvents, isSettleTarget, readSettleRecords, settleAlertFor, settleView, SETTLE_FROM } from '../functions/lib/carSettle.js';

function memoryEnv() {
  const values = new Map(), metas = new Map();
  return {
    ADMIN_PASSWORD: 'test-secret',
    values,
    CAMP_KV: {
      async get(key, type) { const v = values.get(key); if (v === undefined) return null; return type === 'json' ? JSON.parse(v) : v; },
      async put(key, value, opts) { values.set(key, value); if (opts?.metadata) metas.set(key, opts.metadata); },
      async getWithMetadata(key) { const v = values.get(key); return { value: v ?? null, metadata: metas.get(key) ?? null }; },
      async delete(key) { values.delete(key); metas.delete(key); },
      async list({ prefix }) { return { keys: [...values.keys()].filter(n => n.startsWith(prefix)).sort().map(name => ({ name, ...(metas.has(name) ? { metadata: metas.get(name) } : {}) })), list_complete: true }; },
    },
  };
}
const settleKeys = env => [...env.values.keys()].filter(k => k.startsWith('car:settle:ev:'));

const DRIVER = 'driver@wol.org', OTHER = 'other@wol.org', ACCT = 'ylee7@wol.org';
const cost = totalKrw => ({ totalKrw, dieselKrw: 1800, maintenancePerKm: 35, kmPerLiter: 11, splitCount: 1, perPersonKrw: totalKrw, usdKrw: 1400 });
const entry = (id, over = {}) => ({
  id, vehicleId: 'santa-fe', vehicleName: 'Santa Fe', useType: 'personal', tripDate: '2026-12-10', tripKm: 24, cost: cost(5000),
  photoTakenAt: '2026-12-10T03:00:00.000Z', recordedAt: '2026-12-10T03:00:00.000Z', userEmail: DRIVER, userName: '운전자', ...over,
});

async function setup() {
  const env = memoryEnv();
  for (const [email, name] of [[DRIVER, '운전자'], [OTHER, '다른 사람'], [ACCT, '이예영']]) {
    await env.CAMP_KV.put(`hub:account:${email}`, JSON.stringify({ email, name, status: 'approved' }));
  }
  const put = e => env.CAMP_KV.put(`car:usage:entry:${e.id}`, JSON.stringify(e));
  await put(entry('p1'));
  await put(entry('p-old', { tripDate: '2026-11-20', photoTakenAt: '2026-11-20T03:00:00.000Z', recordedAt: '2026-11-20T03:00:00.000Z' }));
  await put(entry('m1', { useType: 'ministry', chargeAccount: 'wolko', purpose: 'Camp' }));
  await put(entry('p2', { userEmail: OTHER, userName: '다른 사람', cost: cost(12000), tripDate: '2026-12-12', photoTakenAt: '2026-12-12T03:00:00.000Z', recordedAt: '2026-12-12T03:00:00.000Z' }));
  const tok = {};
  for (const e of [DRIVER, OTHER, ACCT]) tok[e] = await createHubSessionToken(env.ADMIN_PASSWORD, e, 'admin');
  return { env, tok };
}
const get = (env, token) => getSettle({ env, request: new Request('https://x/api/car/settle', { headers: { Authorization: `Bearer ${token}` } }) });
const post = (env, token, body) => postSettle({ env, request: new Request('https://x/api/car/settle', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });

test('only personal trips with a cost from SETTLE_FROM on are settlement targets', () => {
  assert.equal(SETTLE_FROM, '2020-01-01');   // 사용자 결정: 지난 개인용 기록 전부
  assert.ok(isSettleTarget(entry('a')));
  assert.ok(isSettleTarget(entry('b', { tripDate: '2026-10-08' })));
  assert.ok(!isSettleTarget(entry('c', { useType: 'ministry' })));
  assert.ok(!isSettleTarget(entry('d', { cost: cost(0) })));
  assert.ok(!isSettleTarget(entry('e', { cost: undefined })));
});

test('accountant sees every unsettled personal trip with its amount; others see only their own', async () => {
  const { env, tok } = await setup();
  assert.equal((await get(env, '')).status, 401);
  const acct = await (await get(env, tok[ACCT])).json();
  assert.equal(acct.canSettle, true);
  assert.deepEqual(acct.items.map(i => i.id).sort(), ['p-old', 'p1', 'p2']);
  assert.deepEqual(acct.summary, { count: 3, totalKrw: 22000, paid: 0 });
  assert.equal(acct.items.find(i => i.id === 'p2').settle.status, 'pending');

  const mine = await (await get(env, tok[DRIVER])).json();
  assert.equal(mine.canSettle, false);
  assert.deepEqual(mine.items.map(i => i.id), ['p1', 'p-old']);
  assert.ok(await settleAlertFor(env, ACCT));
  assert.equal(await settleAlertFor(env, DRIVER), null);
});

test('driver marks paid, only the accountant can settle, and undo keeps an audit log', async () => {
  const { env, tok } = await setup();
  assert.equal((await post(env, tok[OTHER], { id: 'p1', action: 'paid' })).status, 403);
  assert.equal((await post(env, tok[DRIVER], { id: 'p1', action: 'settle' })).status, 403);
  assert.equal((await post(env, tok[DRIVER], { id: 'm1', action: 'paid' })).status, 409);

  const paid = await post(env, tok[DRIVER], { id: 'p1', action: 'paid' });
  assert.equal(paid.status, 200);
  assert.equal((await paid.json()).item.settle.status, 'paid');
  assert.equal((await post(env, tok[DRIVER], { id: 'p1', action: 'paid' })).status, 409);

  const done = await post(env, tok[ACCT], { id: 'p1', action: 'settle' });
  const s = (await done.json()).item.settle;
  assert.equal(s.status, 'settled');
  assert.equal(s.settledName, '이예영');
  assert.equal(s.settledKrw, 5000);
  assert.equal((await post(env, tok[DRIVER], { id: 'p1', action: 'unpaid' })).status, 409);   // 정산 후에는 본인이 바꿀 수 없다

  // 운전자가 표시하지 않은 건도 회계 담당자가 바로 정산 완료할 수 있다
  assert.equal((await (await post(env, tok[ACCT], { id: 'p2', action: 'settle' })).json()).item.settle.status, 'settled');
  assert.equal((await (await post(env, tok[ACCT], { id: 'p-old', action: 'settle' })).json()).item.settle.status, 'settled');
  assert.equal(await settleAlertFor(env, ACCT), null);

  const undo = await post(env, tok[ACCT], { id: 'p1', action: 'unsettle' });
  assert.equal((await undo.json()).item.settle.status, 'paid');   // 보냈다고 표시한 상태로 돌아간다
  const rec = (await readSettleRecords(env)).get('p1');
  assert.deepEqual(rec.log.map(l => l.action), ['paid', 'settle', 'unsettle']);
  assert.ok(rec.log.every(l => l.at && l.by));
  assert.equal(settleKeys(env).filter(k => k.includes(':p1:')).length, 3);   // 누를 때마다 새 키 — 덮어쓰지 않는다
  // 운행 기록 자체는 바뀌지 않는다
  assert.deepEqual(JSON.parse(env.values.get('car:usage:entry:p1')), entry('p1'));
});

test('usage list shows settlement status only to the driver and accountants', async () => {
  const { env, tok } = await setup();
  const list = async email => (await (await listUsage({ env, request: new Request('https://x/api/car/usage', { headers: { Authorization: `Bearer ${tok[email]}` } }) })).json());
  const d = await list(DRIVER);
  assert.equal(d.entries.find(e => e.id === 'p1').settle.status, 'pending');
  assert.equal(d.entries.find(e => e.id === 'p2').settle, undefined);
  assert.equal(d.entries.find(e => e.id === 'p-old').settle.status, 'pending');
  assert.equal(d.entries.find(e => e.id === 'm1').settle, undefined);
  const a = await list(ACCT);
  assert.equal(a.user.canSettle, true);
  assert.equal(a.entries.find(e => e.id === 'p2').settle.amountKrw, 12000);
});

test('amount edited after settlement is flagged, not silently changed', () => {
  const session = { email: ACCT, name: '이예영' };
  const { rec, event } = applySettleAction(entry('x'), null, 'settle', session);
  assert.equal(event.action, 'settle');
  assert.equal(rec.settledKrw, 5000);
  const v = settleView(entry('x', { cost: cost(6000) }), rec);
  assert.equal(v.amountKrw, 6000);
  assert.equal(v.settledKrw, 5000);
  assert.equal(v.amountChanged, true);
  assert.equal(settleView(entry('x'), rec).amountChanged, undefined);
});

test('accountant can settle many trips at once; others cannot', async () => {
  const { env, tok } = await setup();
  assert.equal((await post(env, tok[DRIVER], { ids: ['p1'], action: 'settle' })).status, 403);
  assert.equal((await post(env, tok[ACCT], { ids: ['p1'], action: 'unsettle' })).status, 400);
  await post(env, tok[ACCT], { id: 'p2', action: 'settle' });
  const res = await post(env, tok[ACCT], { ids: ['p1', 'p-old', 'p2', 'm1', 'nope'], action: 'settle' });
  const body = await res.json();
  assert.deepEqual(body.items.map(i => i.id), ['p1', 'p-old']);
  assert.deepEqual(body.skipped, ['p2', 'm1', 'nope']);
  assert.equal((await readSettleRecords(env)).get('p1').log[0].bulk, true);
  assert.equal(await settleAlertFor(env, ACCT), null);
});

test('a paid mark and a settle saved from stale views both survive', () => {
  // 회계 담당자가 오래된 목록을 보고 정산 완료 — 그 사이 운전자가 보냈어요를 눌렀어도 둘 다 남는다
  const rec = foldEvents([
    { action: 'settle', at: '2026-12-21T10:00:05Z', by: ACCT, name: '이예영', amountKrw: 5000 },
    { action: 'paid', at: '2026-12-21T10:00:01Z', by: DRIVER, name: '운전자', amountKrw: 5000 },
  ]);
  assert.equal(rec.status, 'settled');
  assert.equal(rec.paidName, '운전자');
  // 순서가 반대면(정산 뒤 보냈어요) 보냈어요는 기록에만 남고 상태는 정산 완료 그대로
  const late = foldEvents([
    { action: 'settle', at: '2026-12-21T10:00:01Z', by: ACCT, name: '이예영', amountKrw: 5000 },
    { action: 'paid', at: '2026-12-21T10:00:05Z', by: DRIVER, name: '운전자', amountKrw: 5000 },
  ]);
  assert.equal(late.status, 'settled');
  assert.equal(late.log[1].ignored, true);
});

test('settled trips cannot be moved or re-priced until the accountant undoes it', async () => {
  const { onRequestPatch: patchUsage } = await import('../functions/api/car/usage.js');
  const { env, tok } = await setup();
  await post(env, tok[ACCT], { id: 'p1', action: 'settle' });
  const patch = (token, body) => patchUsage({ env, request: new Request('https://x/api/car/usage', { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  for (const edit of [{ useType: 'ministry', purpose: 'x', chargeAccount: 'wolko' }, { tripDate: '2026-12-11' }, { tripKm: 0 }]) {
    const res = await patch(tok[DRIVER], { id: 'p1', edit });
    assert.equal(res.status, 400, JSON.stringify(edit));
    assert.match((await res.json()).error, /정산 완료/);
  }
  assert.equal((await patch(tok[DRIVER], { id: 'p1', tollKrw: 3000 })).status, 409);
  assert.deepEqual(JSON.parse(env.values.get('car:usage:entry:p1')), entry('p1'));
  // 정산 대기인 기록은 그대로 고칠 수 있다
  assert.equal((await patch(tok[OTHER], { id: 'p2', edit: { tripDate: '2026-12-13' } })).status, 200);
});

test('usage list does not read settle records when no visible trip is a target', async () => {
  const env = memoryEnv();
  await env.CAMP_KV.put(`hub:account:${DRIVER}`, JSON.stringify({ email: DRIVER, name: '운전자', status: 'approved' }));
  await env.CAMP_KV.put('car:usage:entry:m1', JSON.stringify(entry('m1', { useType: 'ministry', chargeAccount: 'wolko', purpose: 'Camp' })));
  const lists = [];
  const orig = env.CAMP_KV.list.bind(env.CAMP_KV);
  env.CAMP_KV.list = opts => { lists.push(opts.prefix); return orig(opts); };
  const token = await createHubSessionToken(env.ADMIN_PASSWORD, DRIVER, 'admin');
  await listUsage({ env, request: new Request('https://x/api/car/usage', { headers: { Authorization: `Bearer ${token}` } }) });
  assert.ok(!lists.some(p => p.startsWith('car:settle')));
});

test('dashboard settle alert is only for accountants and is cached until a settle action', async () => {
  const { buildDashboard } = await import('../functions/lib/portalDashboard.js');
  const { env, tok } = await setup();
  assert.equal(await settleAlertFor(env, DRIVER), null);
  assert.equal((await settleAlertFor(env, ACCT)).count, 3);
  assert.ok(env.values.has('car:settle-summary'));
  await post(env, tok[ACCT], { id: 'p1', action: 'settle' });
  assert.ok(!env.values.has('car:settle-summary'));
  assert.equal((await settleAlertFor(env, ACCT)).count, 2);
  const jeju = await buildDashboard(env, { email: ACCT, name: '이예영', role: 'admin' }, Date.parse('2026-12-21T03:00:00Z'), { campus: 'jeju' }).catch(() => null);
  if (jeju?.me) assert.equal(jeju.me.carSettle, null);
});

test('a just-written event counts even when the key list lags behind', async () => {
  const { env, tok } = await setup();
  // KV 목록이 늦게 따라오는 상황: 정산 사건 키가 목록에 아직 안 보인다
  const orig = env.CAMP_KV.list.bind(env.CAMP_KV);
  env.CAMP_KV.list = async opts => (opts.prefix.startsWith('car:settle:ev:') ? { keys: [], list_complete: true } : orig(opts));
  assert.equal((await post(env, tok[ACCT], { id: 'p1', action: 'settle' })).status, 200);
  const undo = await post(env, tok[ACCT], { id: 'p1', action: 'unsettle' });
  assert.equal(undo.status, 200);
  assert.equal((await undo.json()).item.settle.status, 'pending');
  assert.equal((await post(env, tok[ACCT], { id: 'p1', action: 'settle' })).status, 200);
  const { settleStatusOf } = await import('../functions/lib/carSettle.js');
  assert.equal(await settleStatusOf(env, 'p1'), 'settled');   // 수정 잠금도 바로 걸린다
});

test('bulk settle accepts at most 50 trips per request', async () => {
  const { env, tok } = await setup();
  const ids = Array.from({ length: 51 }, (_, i) => `x${i}`);
  assert.equal((await post(env, tok[ACCT], { ids, action: 'settle' })).status, 400);
});

test('events made in the same millisecond keep their order', () => {
  const session = { email: ACCT, name: '이예영' }, now = '2026-12-21T03:00:00.000Z';
  let rec;
  for (const action of ['settle', 'unsettle', 'settle']) ({ rec } = applySettleAction(entry('x'), rec, action, session, now));
  assert.equal(rec.status, 'settled');
  assert.deepEqual(rec.log.map(e => e.at), ['2026-12-21T03:00:00.000Z', '2026-12-21T03:00:00.001Z', '2026-12-21T03:00:00.002Z']);
});

test('only drivers with a personal trip of their own are told to load the settlement list', async () => {
  const { env, tok } = await setup();
  await env.CAMP_KV.put('car:usage:entry:p2', JSON.stringify(entry('p2', { userEmail: OTHER, useType: 'ministry', chargeAccount: 'wolko', purpose: 'Camp' })));
  const user = async email => (await (await listUsage({ env, request: new Request('https://x/api/car/usage', { headers: { Authorization: `Bearer ${tok[email]}` } }) })).json()).user;
  assert.equal((await user(DRIVER)).settleMine, true);
  assert.equal((await user(OTHER)).settleMine, false);
  const acct = await user(ACCT);
  assert.deepEqual([acct.canSettle, acct.settleMine], [true, false]);
});

test('items carry the driver email for grouping by person, and drivers get only their own', async () => {
  const { env, tok } = await setup();
  const items = async email => (await (await get(env, tok[email])).json()).items;
  assert.deepEqual([...new Set((await items(ACCT)).map(i => i.userEmail))].sort(), [DRIVER, OTHER].sort());
  assert.deepEqual([...new Set((await items(DRIVER)).map(i => i.userEmail))], [DRIVER]);
});
