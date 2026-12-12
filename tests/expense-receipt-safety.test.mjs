// 영수증이 리포트에서 말없이 빠지지 않게: 제출이 중간에 실패해도 다시 내면 영수증이 그대로 붙고,
// 못 찾는 영수증이 있으면 빼고 내지 않고 막는다. 예전에 빠진 영수증은 회계 담당이 찾아 다시 붙일 수 있다.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../functions/lib/hubAccounts.js';
import * as R from '../functions/api/expense/reports.js';
import * as F from '../functions/api/expense/receipt.js';
import * as X from '../functions/api/expense/receipt-recover.js';
import { ACCOUNTANT_EMAILS, bustReportCache, finalizeReceipts } from '../functions/lib/expenses.js';
import { fileKV } from '../functions/lib/nasFileKV.js';

const NAS = { TEACH_NAS_URL: 'https://files.example.com', TEACH_NAS_TOKEN: 'a'.repeat(64) };

function setup({ nas = false } = {}) {
  R.resetCampusCache(); bustReportCache();
  const store = new Map(), files = new Map();
  let failPutsAfter = Infinity;   // 이 횟수만큼 쓴 뒤의 KV 쓰기는 실패시킨다(요청이 중간에 끊긴 것처럼)
  const kv = {
    async get(k, t) { const v = store.get(k); if (!v) return null; const text = typeof v.value === 'string' ? v.value : new TextDecoder().decode(v.value); return t === 'json' ? JSON.parse(text) : text; },
    async getWithMetadata(k, t) {
      const v = store.get(k); if (!v) return { value: null, metadata: null };
      const type = typeof t === 'string' ? t : t?.type;
      const r = new Response(v.value);
      return { value: type === 'stream' ? r.body : type === 'arrayBuffer' ? await r.arrayBuffer() : await r.text(), metadata: v.metadata ?? null };
    },
    async put(k, value, o = {}) { if (failPutsAfter-- <= 0) throw new Error('끊김'); store.set(k, { value, metadata: o.metadata, expiration: o.expirationTtl ? Math.floor(Date.now() / 1000) + o.expirationTtl : undefined }); },
    async delete(k) { store.delete(k); },
    async list({ prefix }) { return { keys: [...store.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: store.get(name).metadata, expiration: store.get(name).expiration })), list_complete: true }; },
  };
  const nasCalls = [];
  globalThis.fetch = async (url, o = {}) => {
    if (String(url).startsWith(NAS.TEACH_NAS_URL)) {
      nasCalls.push(o.method || 'GET');
      if (o.method === 'PUT') { files.set(url, await new Response(o.body).arrayBuffer()); return new Response('', { status: 201 }); }
      return files.has(url) ? new Response(files.get(url)) : new Response('', { status: 404 });
    }
    return { ok: true };
  };
  const env = { CAMP_KV: kv, ADMIN_PASSWORD: 'secret', ...(nas ? NAS : {}) };
  const acc = (email, name, role) => store.set(`hub:account:${email}`, { value: JSON.stringify({ email, name, role, status: 'approved' }) });
  const call = async (fn, method, path, [email, role], body) => {
    const request = new Request('https://t.co' + path, { method, headers: { Authorization: 'Bearer ' + await H.createHubSessionToken('secret', email, role), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const res = await fn({ env, request, waitUntil: p => p });
    const isJson = (res.headers.get('Content-Type') || '').includes('json');
    return { status: res.status, res, ...(isJson ? await res.json() : {}) };
  };
  acc('cyn@wol.org', 'Cynthia', 'counselor'); acc('acct@wol.org', 'Ann', 'counselor'); acc('eve@wol.org', 'Eve', 'counselor');
  return { env, store, call, nasCalls, failAfter: n => { failPutsAfter = n; } };
}
const cyn = ['cyn@wol.org', 'counselor'], ann = ['acct@wol.org', 'counselor'], eve = ['eve@wol.org', 'counselor'];
if (!ACCOUNTANT_EMAILS.includes('acct@wol.org')) ACCOUNTANT_EMAILS.push('acct@wol.org');
const row = (item, receipts) => ({ account: 'Meals Expenditure (5435)', source: 'Camp', currency: 'KRW', amount: 1000, item, when: '2026-12-01', receipts });
const upload = async (call, who, name) => {
  const up = await call(F.onRequestPost, 'POST', '/api/expense/receipt', who, { name, type: 'image/jpeg', data: 'data:image/jpeg;base64,' + btoa('img-' + name) });
  assert.equal(up.status, 200); return { id: up.id, name, type: 'image/jpeg' };
};

test('첫 제출이 중간에 끊겨도, 다시 제출한 리포트에 영수증이 모두 붙는다', async () => {
  const { call, store, failAfter } = setup();
  const recs = [];
  for (let i = 0; i < 6; i++) recs.push(await upload(call, cyn, `r${i}.jpg`));
  const rows = recs.map((r, i) => row('item' + i, [r]));
  failAfter(4);   // 영수증 몇 장을 옮긴 뒤 끊긴다
  let first;
  try { first = await call(R.onRequestPost, 'POST', '/api/expense/reports', cyn, { description: 'Dec', rows }); } catch (e) { first = { status: 500 }; }
  assert.notEqual(first.status, 200, '첫 시도는 실패');
  failAfter(Infinity);
  const again = await call(R.onRequestPost, 'POST', '/api/expense/reports', cyn, { description: 'Dec', rows });
  assert.equal(again.status, 200);
  assert.deepEqual(again.report.rows.map(r => r.receipts.length), [1, 1, 1, 1, 1, 1], '영수증이 하나도 빠지지 않는다');
  for (const r of recs) {
    const got = await call(F.onRequestGet, 'GET', `/api/expense/receipt?reportId=${again.report.id}&fileId=${r.id}`, cyn);
    assert.equal(got.status, 200);
    assert.equal(await got.res.text(), 'img-' + r.name);
  }
  assert.equal([...store.keys()].filter(k => k.startsWith('expense:report:')).length, 1, '리포트는 하나만');
});

test('서버에서 찾을 수 없는 영수증이 있으면 빼고 내지 않고 409 로 막는다(몇 번째 항목인지 알린다)', async () => {
  const { call, store } = setup();
  const ok = await upload(call, cyn, 'ok.jpg');
  const ghost = { id: '00000000-0000-4000-8000-000000000000', name: 'ghost.jpg', type: 'image/jpeg' };
  const res = await call(R.onRequestPost, 'POST', '/api/expense/reports', cyn, { description: 'Dec', rows: [row('a', [ok]), row('b', [ghost])] });
  assert.equal(res.status, 409);
  assert.match(res.error, /2번째 항목/);
  assert.equal([...store.keys()].filter(k => k.startsWith('expense:report:')).length, 0, '리포트를 저장하지 않는다');
  assert.equal([...store.keys()].filter(k => /^expense:receipt:exp-/.test(k)).length, 0, '이번에 만든 영구 키는 되돌린다');
  assert.ok(store.has(`expense:receipt:tmp:cyn@wol.org:${ok.id}`), '임시 영수증은 그대로');
});

test('NAS 에 있는 영수증은 제출 때 참조만 복사한다 — 영수증 수와 상관없이 NAS 를 다시 부르지 않는다', async () => {
  const { call, env, nasCalls } = setup({ nas: true });
  const recs = [];
  for (let i = 0; i < 30; i++) recs.push(await upload(call, cyn, `n${i}.jpg`));
  nasCalls.length = 0;
  const sub = await call(R.onRequestPost, 'POST', '/api/expense/reports', cyn, { description: 'Big', rows: recs.map((r, i) => row('i' + i, [r])) });
  assert.equal(sub.status, 200);
  assert.deepEqual(nasCalls, [], '제출 중 NAS 호출 없음');
  assert.equal(sub.report.rows.filter(r => r.receipts.length === 1).length, 30);
  assert.equal(new TextDecoder().decode(await fileKV(env).get(`expense:receipt:${sub.report.id}:${recs[29].id}`, 'arrayBuffer')), 'img-n29.jpg');
});

test('finalizeReceipts: 한 사진을 여러 항목이 같이 쓰면 한 번만 옮기고 둘 다 남긴다', async () => {
  const { call, env } = setup();
  const r = await upload(call, cyn, 'multi.jpg');
  const report = { id: 'exp-1-abc', submitterEmail: 'cyn@wol.org', rows: [{ receipts: [r] }, { receipts: [{ ...r }] }] };
  const out = await finalizeReceipts(env, report);
  assert.deepEqual(out.missing, []);
  assert.equal(out.created.length, 1);
  assert.deepEqual(report.rows.map(x => x.receipts.length), [1, 1]);
});

test('빠진 영수증 찾기: 회계 담당만, 제출자 본인 파일 중 어느 리포트에도 없는 것만 보이고, 붙이면 기록이 남는다', async () => {
  const { call, store } = setup();
  const a = await upload(call, cyn, 'a.jpg'), b = await upload(call, cyn, 'b.jpg');
  const other = await upload(call, eve, 'eve.jpg');
  // 예전 코드로 빠진 경우를 흉내: b 는 저장되지 못한 리포트 번호 아래로 옮겨지고 임시 키는 지워졌다
  const lost = store.get(`expense:receipt:tmp:cyn@wol.org:${b.id}`);
  store.set(`expense:receipt:exp-1765300000000-zzzzzz:${b.id}`, { value: lost.value, metadata: lost.metadata });
  store.delete(`expense:receipt:tmp:cyn@wol.org:${b.id}`);
  const sub = await call(R.onRequestPost, 'POST', '/api/expense/reports', cyn, { description: 'Dec', rows: [row('x', []), row('y', [])] });
  const id = sub.report.id;
  // 이미 다른 리포트에 붙은 파일은 후보가 아니다
  const used = await upload(call, cyn, 'used.jpg');
  await call(R.onRequestPost, 'POST', '/api/expense/reports', cyn, { description: 'Other', rows: [row('z', [used])] });

  assert.equal((await call(X.onRequestGet, 'GET', `/api/expense/receipt-recover?reportId=${id}`, cyn)).status, 403, '제출자 본인도 못 쓴다(회계 담당만)');
  const list = await call(X.onRequestGet, 'GET', `/api/expense/receipt-recover?reportId=${id}`, ann);
  assert.equal(list.status, 200);
  assert.deepEqual(list.candidates.map(c => [c.src, c.name]).sort(), [['orphan', 'b.jpg'], ['tmp', 'a.jpg']]);
  assert.ok(!JSON.stringify(list).includes(other.id), '다른 사람 파일은 안 보인다');
  const orphan = list.candidates.find(c => c.src === 'orphan');
  assert.equal(orphan.srcReport, 'exp-1765300000000-zzzzzz');

  const pv = await call(X.onRequestGet, 'GET', `/api/expense/receipt-recover?reportId=${id}&src=orphan&srcReport=${orphan.srcReport}&fid=${orphan.fid}&file=1`, ann);
  assert.equal(pv.status, 200); assert.equal(await pv.res.text(), 'img-b.jpg');
  // 다른 사람 파일은 경로를 알아도 미리보기·붙이기가 안 된다
  assert.equal((await call(X.onRequestGet, 'GET', `/api/expense/receipt-recover?reportId=${id}&src=tmp&fid=${other.id}&file=1`, ann)).status, 404);
  assert.equal((await call(X.onRequestPost, 'POST', '/api/expense/receipt-recover', ann, { reportId: id, row: 0, src: 'tmp', fid: other.id })).status, 404);

  const att = await call(X.onRequestPost, 'POST', '/api/expense/receipt-recover', ann, { reportId: id, row: 1, ...orphan });
  assert.equal(att.status, 200);
  assert.equal((await call(X.onRequestPost, 'POST', '/api/expense/receipt-recover', ann, { reportId: id, row: 0, ...orphan })).status, 409, '같은 영수증 두 번 붙이기 막기');
  const saved = JSON.parse(store.get(`expense:report:${id}`).value);
  assert.deepEqual(saved.rows.map(r => r.receipts.length), [0, 1]);
  assert.equal(saved.log.at(-1).action, 'attach-receipt'); assert.equal(saved.log.at(-1).by, 'acct@wol.org'); assert.equal(saved.log.at(-1).row, 2);
  const view = await call(F.onRequestGet, 'GET', `/api/expense/receipt?reportId=${id}&fileId=${b.id}`, cyn);
  assert.equal(view.status, 200, '제출자 화면에서도 보인다'); assert.equal(await view.res.text(), 'img-b.jpg');
  const after = await call(X.onRequestGet, 'GET', `/api/expense/receipt-recover?reportId=${id}`, ann);
  assert.deepEqual(after.candidates.map(c => c.name), ['a.jpg'], '붙인 것은 후보에서 빠진다');
});
