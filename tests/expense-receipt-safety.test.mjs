// 영수증이 리포트에서 말없이 빠지지 않게: 제출이 중간에 실패해도 다시 내면 영수증이 그대로 붙고,
// 못 찾는 영수증이 있으면 빼고 내지 않고 막는다. 예전에 빠진 영수증은 회계 담당이 찾아 다시 붙일 수 있다.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../functions/lib/hubAccounts.js';
import * as R from '../functions/api/expense/reports.js';
import * as F from '../functions/api/expense/receipt.js';
import * as X from '../functions/api/expense/receipt-recover.js';
import * as C from '../functions/api/expense/receipt-check.js';
import { ACCOUNTANT_EMAILS, bustReportCache, finalizeReceipts } from '../functions/lib/expenses.js';
import { fileKV } from '../functions/lib/nasFileKV.js';
import { matchReceipts, amountMatches, dateScore } from '../functions/lib/receiptMatch.js';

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
  const call = async (fn, method, path, [email, role], body, fetchImpl) => {
    const request = new Request('https://t.co' + path, { method, headers: { Authorization: 'Bearer ' + await H.createHubSessionToken('secret', email, role), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const res = await fn({ env, request, waitUntil: p => p, fetchImpl });
    const isJson = (res.headers.get('Content-Type') || '').includes('json');
    return { status: res.status, res, ...(isJson ? await res.json() : {}) };
  };
  acc('cyn@wol.org', 'Cynthia', 'counselor'); acc('acct@wol.org', 'Ann', 'counselor'); acc('eve@wol.org', 'Eve', 'counselor');
  return { env, store, files, call, nasCalls, failAfter: n => { failPutsAfter = n; } };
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
  store.delete(`expense:receipt:tmp:cyn@wol.org:${b.id}`); store.delete(`expense:receipt:keep:cyn@wol.org:${b.id}`);   // 예전에는 영구 사본도 없었다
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
  assert.equal((await call(X.onRequestPost, 'POST', '/api/expense/receipt-recover', ann, { reportId: id, row: 1, ...orphan })).status, 409, '같은 항목에 같은 영수증 두 번 붙이기 막기');
  const saved = JSON.parse(store.get(`expense:report:${id}`).value);
  assert.deepEqual(saved.rows.map(r => r.receipts.length), [0, 1]);
  assert.equal(saved.log.at(-1).action, 'attach-receipt'); assert.equal(saved.log.at(-1).by, 'acct@wol.org'); assert.equal(saved.log.at(-1).row, 2);
  const view = await call(F.onRequestGet, 'GET', `/api/expense/receipt?reportId=${id}&fileId=${b.id}`, cyn);
  assert.equal(view.status, 200, '제출자 화면에서도 보인다'); assert.equal(await view.res.text(), 'img-b.jpg');
  const after = await call(X.onRequestGet, 'GET', `/api/expense/receipt-recover?reportId=${id}`, ann);
  assert.deepEqual(after.candidates.map(c => c.name), ['a.jpg'], '붙인 것은 후보에서 빠진다');
});

test('자동 맞추기 규칙: 금액이 같고 날짜가 하루 안이며 짝이 하나뿐일 때만 확실, 겹치면 추천, 영수증 있는 항목은 대상 아님', () => {
  const R = (when, amount, o = {}) => ({ when, amount, amountKrw: amount, currency: 'KRW', receipts: [], ...o });
  const rows = [
    R('2026-11-26', 26400),                                   // 0
    R('2026-12-02', 42000),                                   // 1
    R('2026-11-17', 14000), R('2026-11-17', 14000),           // 2, 3 같은 날 같은 금액 두 건 → 확실하지 않다
    R('2026-11-20', 118320, { receipts: [{ id: 'x' }] }),     // 4 이미 영수증 있음 → 대상 아님
    R('2026-11-23', 50, { currency: 'USD', amountKrw: 69000 }), // 5 외화
    R('2026-11-21', 120000), R('2026-11-22', 80000),          // 6, 7 사진 한 장에 영수증 두 장
  ];
  const files = [
    { key: 'a', readings: [{ date: '2026-11-26', amount: 26400, currency: 'KRW' }] },
    { key: 'b', readings: [{ date: '2026-12-03', amount: 42000, currency: null }] },     // 하루 차이, 통화 못 읽음 → 항목 통화
    { key: 'c', readings: [{ date: '2026-11-17', amount: 14000, currency: 'KRW' }] },
    { key: 'd', readings: [{ date: '2026-11-20', amount: 118320, currency: 'KRW' }] },  // 영수증 있는 항목뿐 → 맞는 것 없음
    { key: 'e', readings: [{ date: '2026-11-23', amount: 69300, currency: 'KRW' }] },   // 외화 항목의 원화 환산액 1% 안
    { key: 'f', readings: [{ date: '2026-10-01', amount: 26400, currency: 'KRW' }] },   // 날짜가 너무 멀다
    { key: 'g', readings: [{ date: '2026-11-21', amount: 120000, currency: 'KRW' }, { date: '2026-11-22', amount: 80000, currency: 'KRW' }] },
  ];
  const m = matchReceipts(rows, files);
  assert.deepEqual(m.sure.map(x => [x.key, x.row]), [['a', 0], ['b', 1], ['e', 5], ['g', 6], ['g', 7]]);
  assert.deepEqual(m.maybe.map(x => [x.key, x.row]), [['c', 2]], '같은 날 같은 금액이 둘이면 추천만');
  assert.deepEqual(m.unmatched.map(x => x.key).sort(), ['d', 'f']);
  assert.equal(amountMatches({ amount: 70000, currency: 'KRW' }, rows[5]), false);
  assert.equal(dateScore({ date: '' }, rows[0]), 1); assert.equal(dateScore({ date: '2026-12-04' }, rows[0]), 0);
});

test('자동 맞추기 API: 회계 담당만 · 읽은 결과는 보관해 다시 읽지 않음 · HEIC 는 건너뜀 · 대조 결과대로 붙이면 기록에 auto 로 남음', async () => {
  const { call, store, env } = setup();
  const a = await upload(call, cyn, 'adobe.jpg'), k = await upload(call, cyn, 'keyboard.jpg');
  await call(F.onRequestPost, 'POST', '/api/expense/receipt', cyn, { name: 'x.heic', type: 'image/heic', data: 'data:image/heic;base64,' + btoa('h') });
  const sub = await call(R.onRequestPost, 'POST', '/api/expense/reports', cyn, { description: 'Dec', rows: [
    { ...row('Adobe', []), amount: 26400, when: '2026-11-26' }, { ...row('트랙패드', []), amount: 42000, when: '2026-12-02' }, { ...row('키보드', []), amount: 79050, when: '2026-11-30' }] });
  const id = sub.report.id;
  const list = await call(X.onRequestGet, 'GET', `/api/expense/receipt-recover?reportId=${id}`, ann);
  assert.equal(list.candidates.length, 3);
  const read = { [a.id]: '{"receipts":[{"date":"2026-11-26","amount":26400,"currency":"KRW","item":"Adobe","box":{"left":0,"top":0,"right":0,"bottom":0}}]}',
    [k.id]: '{"receipts":[{"date":"2026-11-30","amount":79050,"currency":"KRW","item":"키보드","box":{"left":0,"top":0,"right":0,"bottom":0}}]}' };
  let calls = 0, current = '';
  const model = async () => { calls++; return { ok: true, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: read[current] }] }) }; };
  const scan = (c, who = ann) => { current = c.fid; return call(X.onRequestPost, 'POST', '/api/expense/receipt-recover', who, { action: 'scan', reportId: id, src: c.src, srcReport: c.srcReport, fid: c.fid }, model); };

  assert.equal((await scan(list.candidates[0], cyn)).status, 403, '제출자는 못 쓴다');
  assert.equal((await scan(list.candidates[0])).status, 503, '인식 키가 없으면 읽지 않는다');
  env.ANTHROPIC_API_KEY = 'test-key';
  for (const c of list.candidates) {
    const res = await scan(c);
    if (c.name === 'x.heic') assert.equal(res.status, 415);
    else { assert.equal(res.status, 200); assert.equal(res.readings.length, 1); }
  }
  assert.equal(calls, 2);
  await scan(list.candidates.find(c => c.fid === a.id));
  assert.equal(calls, 2, '두 번째는 보관한 결과');

  const m = await call(X.onRequestPost, 'POST', '/api/expense/receipt-recover', ann, { action: 'match', reportId: id });
  assert.equal(m.status, 200);
  assert.deepEqual(m.sure.map(x => [x.name, x.row]), [['adobe.jpg', 0], ['keyboard.jpg', 2]]);
  assert.equal(m.unscanned.length, 1, 'HEIC 는 읽지 못한 채로 남는다(직접 고른다)');
  for (const x of m.sure) assert.equal((await call(X.onRequestPost, 'POST', '/api/expense/receipt-recover', ann, { reportId: id, row: x.row, src: x.src, srcReport: x.srcReport, fid: x.fid, auto: true })).status, 200);
  const saved = JSON.parse(store.get(`expense:report:${id}`).value);
  assert.deepEqual(saved.rows.map(r => r.receipts.map(f => f.id)), [[a.id], [], [k.id]]);
  assert.deepEqual(saved.log.filter(l => l.action === 'attach-receipt').map(l => [l.row, l.auto]), [[1, true], [3, true]]);
  const day = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  store.set(`expense:recover-quota:acct@wol.org:${day}`, { value: String(X.DAILY_RECOVER_SCANS) });
  const fresh = await upload(call, cyn, 'late.jpg');
  const c2 = (await call(X.onRequestGet, 'GET', `/api/expense/receipt-recover?reportId=${id}`, ann)).candidates.find(c => c.fid === fresh.id);
  assert.equal((await scan(c2)).status, 429, '하루 한도');
});

test('한 번에 자동으로 맞추기: 확실한 것은 바로 붙이고(리포트 한 번 저장), 되돌리면 항목에서만 빠지고 파일은 다시 후보로 남는다', async () => {
  const { call, store, env } = setup();
  env.ANTHROPIC_API_KEY = 'test-key';
  const a = await upload(call, cyn, 'adobe.jpg'), c = await upload(call, cyn, 'card.jpg');
  const sub = await call(R.onRequestPost, 'POST', '/api/expense/reports', cyn, { description: 'Dec', rows: [
    { ...row('Adobe', []), amount: 26400, when: '2026-11-26' }, { ...row('카드1', []), amount: 14000, when: '2026-11-17' },
    { ...row('카드2', []), amount: 14000, when: '2026-11-17' }, { ...row('이미 있음', [await upload(call, cyn, 'has.jpg')]), amount: 26400, when: '2026-11-26' }] });
  const id = sub.report.id;
  const read = { [a.id]: { date: '2026-11-26', amount: 26400 }, [c.id]: { date: '2026-11-17', amount: 14000 } };
  let current = '';
  const model = async () => ({ ok: true, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ receipts: [{ ...read[current], currency: 'KRW', item: '', box: { left: 0, top: 0, right: 0, bottom: 0 } }] }) }] }) });
  const P = (who, body, f) => call(X.onRequestPost, 'POST', '/api/expense/receipt-recover', who, { reportId: id, ...body }, f);
  for (const k of (await call(X.onRequestGet, 'GET', `/api/expense/receipt-recover?reportId=${id}`, ann)).candidates) {
    current = k.fid; assert.equal((await P(ann, { action: 'scan', src: k.src, srcReport: k.srcReport, fid: k.fid }, model)).status, 200);
  }
  assert.equal((await P(cyn, { action: 'auto' })).status, 403, '회계 담당만');
  const auto = await P(ann, { action: 'auto' });
  assert.equal(auto.status, 200);
  assert.deepEqual(auto.attached.map(x => [x.name, x.row]), [['adobe.jpg', 0]], '영수증이 있는 4번 항목은 건드리지 않는다');
  assert.deepEqual(auto.maybe.map(x => x.name), ['card.jpg'], '같은 금액·날짜 두 건은 확인할 것으로');
  let saved = JSON.parse(store.get(`expense:report:${id}`).value);
  assert.deepEqual(saved.rows.map(r => r.receipts.length), [1, 0, 0, 1]);
  assert.deepEqual(saved.log.filter(l => l.action === 'attach-receipt').map(l => [l.row, l.auto]), [[1, true]]);

  // 되돌리기
  assert.equal((await P(ann, { action: 'detach', row: 3, fid: saved.rows[3].receipts[0].id })).status, 409, '제출자가 붙인 영수증은 뗄 수 없다');
  assert.equal((await P(cyn, { action: 'detach', row: 0, fid: a.id })).status, 403);
  const undo = await P(ann, { action: 'detach', row: 0, fid: a.id });
  assert.equal(undo.status, 200);
  saved = JSON.parse(store.get(`expense:report:${id}`).value);
  assert.deepEqual(saved.rows.map(r => r.receipts.length), [0, 0, 0, 1]);
  assert.equal(saved.log.at(-1).action, 'detach-receipt');
  assert.ok(store.has(`expense:receipt:${id}:${a.id}`) && store.has(`expense:receipt:tmp:cyn@wol.org:${a.id}`), '파일은 지우지 않는다');
  assert.equal((await P(ann, { action: 'detach', row: 0, fid: a.id })).status, 409, '두 번 되돌리기 막기');
  const again = await call(X.onRequestGet, 'GET', `/api/expense/receipt-recover?reportId=${id}`, ann);
  assert.ok(again.candidates.some(k => k.fid === a.id), '뗀 영수증은 다시 후보로 보인다');
  // 임시 키가 만료돼도 영구 사본으로, 영구 사본도 없으면 이 리포트 아래 파일로 다시 붙일 수 있다
  store.delete(`expense:receipt:tmp:cyn@wol.org:${a.id}`);
  assert.equal((await call(X.onRequestGet, 'GET', `/api/expense/receipt-recover?reportId=${id}`, ann)).candidates.find(k => k.fid === a.id).src, 'keep');
  store.delete(`expense:receipt:keep:cyn@wol.org:${a.id}`);
  const self = (await call(X.onRequestGet, 'GET', `/api/expense/receipt-recover?reportId=${id}`, ann)).candidates.find(k => k.fid === a.id);
  assert.equal(self.src, 'orphan'); assert.equal(self.srcReport, id);
  assert.equal((await P(ann, { row: 0, src: self.src, srcReport: self.srcReport, fid: a.id })).status, 200);
  assert.deepEqual(JSON.parse(store.get(`expense:report:${id}`).value).rows[0].receipts.map(f => f.id), [a.id]);
});

test('영수증을 잃지 않게: 올리면 만료 없는 영구 사본이 생기고, 임시 키가 만료돼도 제출·보기가 되며, 철회·수정해도 참조가 남고 기록된다', async () => {
  const { call, store } = setup();
  const a = await upload(call, cyn, 'a.jpg'), b = await upload(call, cyn, 'b.jpg');
  const keep = store.get(`expense:receipt:keep:cyn@wol.org:${a.id}`);
  assert.ok(keep, '영구 사본'); assert.equal(keep.expiration, undefined, '만료 없음'); assert.equal(keep.metadata.owner, 'cyn@wol.org');
  assert.ok(store.get(`expense:receipt:tmp:cyn@wol.org:${a.id}`).expiration, '임시 키는 그대로 60일');
  // 임시 키가 만료된 뒤 제출해도 영구 사본에서 붙는다
  store.delete(`expense:receipt:tmp:cyn@wol.org:${a.id}`);
  const draft = await call(F.onRequestGet, 'GET', `/api/expense/receipt?draft=1&fileId=${a.id}`, cyn);
  assert.equal(draft.status, 200, '작성 중 미리보기도 영구 사본으로');
  const sub = await call(R.onRequestPost, 'POST', '/api/expense/reports', cyn, { description: 'Dec', rows: [row('x', [a]), row('y', [b])] });
  assert.equal(sub.status, 200);
  const id = sub.report.id;
  assert.ok(store.has(`expense:receipt:${id}:${a.id}`));
  // 수정으로 영수증을 빼면 기록에 남고, 참조는 지우지 않는다
  const ed = await call(R.onRequestPut, 'PUT', '/api/expense/reports', cyn, { id, description: 'Dec', rows: [row('x', [a]), row('y', [])] });
  assert.equal(ed.status, 200, ed.error);
  const saved = JSON.parse(store.get(`expense:report:${id}`).value);
  assert.deepEqual(saved.log.at(-1).removedReceipts, [b.id]);
  assert.ok(store.has(`expense:receipt:${id}:${b.id}`), '뺀 영수증 참조도 남는다');
  // 철회하면 지우지 않고 삭제됨(백업)으로 옮긴다 — 회계 담당이 되살릴 수 있다
  const del = await call(R.onRequestDelete, 'DELETE', `/api/expense/reports?id=${id}`, cyn);
  assert.equal(del.status, 200);
  assert.ok(!store.has(`expense:report:${id}`));
  const trash = JSON.parse(store.get(`expense:trash:${id}`).value);
  assert.equal(trash.withdrawn, true); assert.deepEqual(trash.files, [a.id]); assert.equal(trash.report.log.at(-1).action, 'withdraw');
  assert.ok(store.has(`expense:trashfile:${id}:${a.id}`));
  assert.ok(store.has(`expense:receipt:keep:cyn@wol.org:${a.id}`) && store.has(`expense:receipt:keep:cyn@wol.org:${b.id}`), '영구 사본은 그대로');
  const back = await call(R.onRequestPatch, 'PATCH', '/api/expense/reports', ann, { action: 'restore', id });
  assert.equal(back.status, 200);
  const view = await call(F.onRequestGet, 'GET', `/api/expense/receipt?reportId=${id}&fileId=${a.id}`, cyn);
  assert.equal(view.status, 200); assert.equal(await view.res.text(), 'img-a.jpg');
});

test('영수증 정기 점검: 서버 기록·NAS 파일이 없는 영수증을 찾고, 남은 사본으로 고칠 수 있는 것은 고치며, 아무것도 지우지 않는다', async () => {
  const { call, store, files, env } = setup({ nas: true });
  const ups = [];
  for (const n of ['ok', 'nasgone', 'reffix', 'refgone']) ups.push(await upload(call, cyn, n + '.jpg'));
  const sub = await call(R.onRequestPost, 'POST', '/api/expense/reports', cyn, { description: 'Dec', rows: ups.map(u => row(u.name, [u])) });
  const id = sub.report.id;
  const [ok, nasgone, reffix, refgone] = ups;
  const nasKeyOf = k => { const v = store.get(k).value; return JSON.parse(typeof v === 'string' ? v : new TextDecoder().decode(v)).nasKey; };
  files.delete(`${NAS.TEACH_NAS_URL}/files/${nasKeyOf(`expense:receipt:${id}:${nasgone.id}`)}`);   // NAS 에서 파일이 사라짐
  store.delete(`expense:receipt:${id}:${reffix.id}`); store.delete(`expense:receipt:tmp:cyn@wol.org:${reffix.id}`);   // 서버 기록만 빠짐(영구 사본은 있음)
  for (const k of [`expense:receipt:${id}:${refgone.id}`, `expense:receipt:tmp:cyn@wol.org:${refgone.id}`, `expense:receipt:keep:cyn@wol.org:${refgone.id}`]) store.delete(k);
  const before = store.size;

  assert.equal((await call(C.onRequestPost, 'POST', '/api/expense/receipt-check', cyn, {})).status, 403);
  assert.equal((await call(C.onRequestPost, 'POST', '/api/expense/receipt-check', ann, {})).status, 403, '다른 회계 담당에게도 안 보인다(관리자 계정만)');
  assert.equal((await call(C.onRequestGet, 'GET', '/api/expense/receipt-check', ann)).status, 403);
  const adm = ['admin@wolko.org', 'counselor'];
  store.set('hub:account:admin@wolko.org', { value: JSON.stringify({ email: 'admin@wolko.org', name: 'Admin', role: 'counselor', status: 'approved' }) });
  const r = await call(C.onRequestPost, 'POST', '/api/expense/receipt-check', adm, { force: true });
  assert.equal(r.status, 200); assert.equal(r.ran, true);
  assert.deepEqual(r.problems.map(p => [p.name, p.kind, p.rows]).sort(), [['nasgone.jpg', 'nas-missing', [2]], ['refgone.jpg', 'ref-missing', [4]]]);
  assert.equal(r.repaired, 1);
  assert.ok(store.has(`expense:receipt:${id}:${reffix.id}`), '영구 사본에서 고쳐 둔다');
  assert.ok(store.size >= before, '아무것도 지우지 않는다');
  const again = await call(C.onRequestPost, 'POST', '/api/expense/receipt-check', adm, {});
  assert.equal(again.ran, false, '30분 안에는 다시 보지 않는다');
  assert.equal((await call(C.onRequestGet, 'GET', '/api/expense/receipt-check', adm)).problems.length, 2);
  // NAS 가 응답하지 않으면 문제로 적지 않는다
  store.delete('expense:receipt-check:state');
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, o) => String(url).startsWith(NAS.TEACH_NAS_URL) ? new Response('', { status: 502 }) : realFetch(url, o);
  const down = await call(C.onRequestPost, 'POST', '/api/expense/receipt-check', adm, { force: true });
  assert.equal(down.nasUnreachable, true);
  assert.ok(!down.problems.some(p => p.kind === 'nas-missing'));
  globalThis.fetch = realFetch;
  // 예약 작업용 토큰
  env.EXPENSE_CHECK_TOKEN = 'k'.repeat(40);
  const sched = await C.onRequestPost({ env, request: new Request('https://t.co/api/expense/receipt-check', { method: 'POST', headers: { Authorization: 'Bearer ' + 'k'.repeat(40) } }) });
  assert.equal(sched.status, 200);
  const bad = await C.onRequestPost({ env, request: new Request('https://t.co/api/expense/receipt-check', { method: 'POST', headers: { Authorization: 'Bearer ' + 'x'.repeat(40) } }) });
  assert.equal(bad.status, 401);
});
