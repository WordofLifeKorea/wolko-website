// 경비 리포트 — 영수증 자동 인식(날짜 · 최종 금액 · 통화 · 품목). 카테고리는 고르지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as H from '../functions/lib/hubAccounts.js';
import * as F from '../functions/api/expense/receipt.js';
import * as S from '../functions/api/expense/receipt-scan.js';
import { cleanScan, cleanBox, cleanScanList, scanReceipt, SCAN_CURRENCIES, DEFAULT_RECEIPT_MODEL, MAX_RECEIPTS_PER_FILE } from '../functions/lib/receiptScan.js';

const NOW = Date.UTC(2026, 11, 3, 3, 0);   // 2026-12-03 12:00 KST

test('정리: 날짜 · 금액 · 통화 · 품목, 믿기 어려운 값은 null', () => {
  assert.deepEqual(cleanScan({ date: '2026-11-17', amount: 45200, currency: 'KRW', item: '이마트 식료품' }, NOW), { date: '2026-11-17', amount: 45200, currency: 'KRW', item: '이마트 식료품', box: null });
  assert.equal(cleanScan({ date: '2026-12-25' }, NOW).date, null, '미래 날짜는 버린다');
  assert.equal(cleanScan({ date: '2026/11/17' }, NOW).date, null);
  assert.equal(cleanScan({ amount: 0 }).amount, null);
  assert.equal(cleanScan({ amount: -3 }).amount, null);
  assert.equal(cleanScan({ amount: 12.345 }).amount, 12.35);
  assert.equal(cleanScan({ currency: 'EUR' }).currency, null, '다룰 수 있는 통화만');
  assert.deepEqual(SCAN_CURRENCIES, ['KRW', 'USD', 'CAD', 'VND']);
  assert.equal(cleanScan({ item: '' }).item, null);
  assert.equal(cleanScanList({ receipts: [{ amount: 0, item: '', date: '' }, { amount: 5000 }] }).length, 1, '빈 영수증은 뺀다');
  assert.equal(cleanScanList({ receipts: Array.from({ length: 15 }, () => ({ amount: 1000 })) }).length, MAX_RECEIPTS_PER_FILE);
  assert.deepEqual(cleanScanList(null), []);
});

test('요청: 정해진 JSON 모양 · 사진은 image, PDF 는 document · 거절이면 빈 결과', async () => {
  let sent;
  const reply = body => async (url, opts) => { sent = { url, body: JSON.parse(opts.body), headers: opts.headers }; return { ok: true, json: async () => body }; };
  const env = { ANTHROPIC_API_KEY: 'k' };
  const ok = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"receipts":[{"date":"2026-11-17","amount":45200,"currency":"KRW","item":"이마트 식료품","box":{"left":20,"top":30,"right":480,"bottom":970}},{"date":"2026-11-18","amount":12.5,"currency":"USD","item":"Starbucks","box":{"left":0,"top":0,"right":0,"bottom":0}}]}' }] };
  const r = await scanReceipt(env, new Uint8Array([1, 2, 3]), 'image/jpeg', reply(ok), NOW);
  assert.deepEqual(r.receipts, [{ date: '2026-11-17', amount: 45200, currency: 'KRW', item: '이마트 식료품', box: [20, 30, 480, 970] }, { date: '2026-11-18', amount: 12.5, currency: 'USD', item: 'Starbucks', box: null }], '한 사진에 여러 장이면 여러 개 — 사진 속 자리(box)도 함께');
  assert.deepEqual(sent.body.output_config.format.schema.properties.receipts.items.required, ['date', 'amount', 'currency', 'item', 'box']);
  assert.equal(sent.body.output_config.format.schema.properties.receipts.type, 'array');
  assert.equal(sent.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(sent.body.model, DEFAULT_RECEIPT_MODEL);
  assert.equal(sent.body.output_config.format.type, 'json_schema');
  assert.equal(sent.body.messages[0].content[0].type, 'image');
  assert.match(sent.body.system, /FINAL total/);
  assert.doesNotMatch(sent.body.system, /category/i, '카테고리는 묻지 않는다');
  await scanReceipt(env, new Uint8Array([1]), 'application/pdf', reply(ok), NOW);
  assert.equal(sent.body.messages[0].content[0].type, 'document');
  const refused = await scanReceipt(env, new Uint8Array([1]), 'image/png', reply({ stop_reason: 'refusal', content: [] }), NOW);
  assert.deepEqual(refused, { receipts: [] });
  assert.equal(r.found, 2);
  await assert.rejects(scanReceipt(env, new Uint8Array([1]), 'image/heic', reply(ok), NOW), /직접 입력/);
});

function setup() {
  const store = new Map();
  const kv = {
    async get(k, t) { const v = store.get(k); if (!v) return null; return t === 'json' ? JSON.parse(v.value) : v.value; },
    async getWithMetadata(k) { const v = store.get(k); return v ? { value: v.value, metadata: v.metadata } : { value: null, metadata: null }; },
    async put(k, v, o) { store.set(k, { value: v, metadata: o?.metadata }); },
    async delete(k) { store.delete(k); },
    async list({ prefix }) { return { keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }; },
  };
  const env = { CAMP_KV: kv, ADMIN_PASSWORD: 'secret', ANTHROPIC_API_KEY: 'k' };
  const call = async (fn, who, body, fetchImpl) => {
    const request = new Request('https://t.co/api/expense/x', { method: 'POST', headers: { Authorization: 'Bearer ' + await H.createHubSessionToken('secret', who[0], who[1]), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const res = await fn({ env, request, fetchImpl });
    return { status: res.status, ...(await res.json()) };
  };
  return { store, kv, env, call };
}

test('창구: 내가 올린 임시 영수증만 읽고, 하루 한도를 지킨다', async () => {
  const t = setup();
  for (const e of ['cyn@wol.org', 'ben@wol.org']) await t.kv.put(`hub:account:${e}`, JSON.stringify({ email: e, name: e, role: 'counselor', status: 'approved' }));
  const cyn = ['cyn@wol.org', 'counselor'], ben = ['ben@wol.org', 'counselor'];
  const up = await t.call(F.onRequestPost, cyn, { name: 'r.jpg', type: 'image/jpeg', data: 'data:image/jpeg;base64,' + btoa('abc') });
  assert.equal(up.status, 200);
  const fake = async () => ({ ok: true, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"receipts":[{"date":"2026-11-17","amount":12000,"currency":"KRW","item":"GS칼텍스 주유"}]}' }] }) });
  const r = await t.call(S.onRequestPost, cyn, { id: up.id }, fake);
  assert.equal(r.status, 200); assert.equal(r.receipts[0].amount, 12000); assert.equal(r.receipts[0].item, 'GS칼텍스 주유');
  assert.equal((await t.call(S.onRequestPost, ben, { id: up.id }, fake)).status, 404, '남의 영수증은 못 읽는다');
  const heic = await t.call(F.onRequestPost, cyn, { name: 'r.heic', type: 'image/heic', data: 'data:image/heic;base64,' + btoa('abc') });
  assert.equal((await t.call(S.onRequestPost, cyn, { id: heic.id }, fake)).status, 415);
  const day = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  await t.kv.put(`expense:scan:cyn@wol.org:${day}`, String(S.DAILY_SCAN_LIMIT));
  assert.equal((await t.call(S.onRequestPost, cyn, { id: up.id }, fake)).status, 429);
  delete t.env.ANTHROPIC_API_KEY;
  assert.equal((await t.call(S.onRequestPost, cyn, { id: up.id }, fake)).status, 503);
});

test('화면: 여러 장 → 항목 여러 개, 빈 칸만 채움, 확인 전에는 제출 안 됨', () => {
  const src = readFileSync(new URL('../src/pages/portal/expense/index.astro', import.meta.url), 'utf8');
  assert.match(src, /id="fScanMany" accept="image\/\*,application\/pdf" multiple/, '아이폰이 HEIC 를 JPEG 로 바꿔 주도록 image/*');
  assert.match(src, /async function scanMany\(files\)/);
  assert.match(src, /if \(res\.amount && skip !== 'amount' && \(row\.amount === '' \|\| row\.amount == null\)\)/, '금액은 비어 있을 때만, 쓰고 있는 칸은 건너뛴다');
  assert.match(src, /if \(res\.item && skip !== 'item' && !row\.item\)/);
  assert.match(src, /if \(res\.date && skip !== 'when' && \(!row\.when \|\| row\.when === today\(\)\)\)/);
  assert.match(src, /const extra = list\.slice\(1, 1 \+ room\);/, '한 사진의 영수증 여러 장 → 아래에 새 항목, 30줄까지');
  assert.match(src, /if \(cut\) toast\(t\('scanRowLimit', MAX_ROWS\), true\);/, '30줄 안내는 맨 끝에');
  assert.match(src, /heic2any\/0\.0\.4\/heic2any\.min\.js/, 'HEIC 는 JPEG 로 바꿔서 올린다');
  assert.match(src, /if \(inside && composing\) \{ pendingPaint\.add\(row\); return; \}/, '한글 조합 중에는 다시 그리지 않는다');
  assert.match(src, /insertRowEls\(at, rows\);/, '새 항목은 끼워 넣고 뒤 항목 번호만 고친다(쓰던 항목은 그대로)');
  assert.match(src, /const box = \$\('fRows'\); if \(!box\) return;   \/\/ 다른 탭/, '다른 탭에서도 멈추지 않는다');
  assert.match(src, /const unchecked = form\.rows\.findIndex\(r => r\.scan && r\.scan\.state === 'check'\);/);
  assert.match(src, /rows: form\.rows\.map\(\(\{ scan, \.\.\.r \}\) =>/, '인식 상태는 서버로 보내지 않는다');
  assert.doesNotMatch(src.slice(src.indexOf('function fillRow'), src.indexOf('async function uploadReceipts')), /\.account\s*=/, '카테고리는 건드리지 않는다');
});

test('제출: 여러 항목이 같은 영수증 파일을 써도 모두 남는다(KV 가 방금 쓴 키를 못 찾아도)', async () => {
  const { finalizeReceipts, RECEIPT_PREFIX } = await import('../functions/lib/expenses.js');
  const store = new Map();
  const kv = {
    async get() { return null; },
    // 영구 키는 쓴 뒤에도 "없음"으로 보이는 KV 를 흉내 낸다
    async getWithMetadata(k) { const v = store.get(k); return v && !k.includes(':rep1:') ? { value: v.value, metadata: v.metadata } : { value: null, metadata: null }; },
    async put(k, v, o) { store.set(k, { value: v, metadata: o?.metadata }); },
    async delete(k) { store.delete(k); },
    async list() { return { keys: [], list_complete: true }; },
  };
  const env = { CAMP_KV: kv };
  store.set(`${RECEIPT_PREFIX}tmp:a@wol.org:f1`, { value: new Uint8Array([1]), metadata: { type: 'image/jpeg' } });
  const report = { id: 'rep1', submitterEmail: 'a@wol.org', rows: [{ receipts: [{ id: 'f1' }] }, { receipts: [{ id: 'f1' }] }] };
  await finalizeReceipts(env, report);
  assert.deepEqual(report.rows.map(r => r.receipts.length), [1, 1]);
  assert.ok(store.has(`${RECEIPT_PREFIX}rep1:f1`));
});

test('중복 의심: 날짜 · 금액 · 통화가 같은 항목(이번 리포트 · 예전 내 리포트)을 확인 상자에 보여 준다', () => {
  const src = readFileSync(new URL('../src/pages/portal/expense/index.astro', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('const sameMoney'), src.indexOf('/** 날짜 · 금액 · 통화가 바뀌면'));
  const t = (k, a, b, c) => ({ dupInForm: `이번 리포트 ${a}번 항목`, dupPast: `${a}에 낸 리포트「${b}」${c ? ' (반려)' : ''}` })[k];
  const make = new Function('form', 'pastRows', 't', body + '; return { sameMoney, duplicatesOf };');
  const rows = [{ when: '2026-11-17', amount: '45200', currency: 'KRW' }, { when: '2026-11-17', amount: '45200', currency: 'KRW' }, { when: '2026-11-17', amount: '45200', currency: 'USD' }, { when: '2026-11-18', amount: '45200', currency: 'KRW' }];
  const past = [{ reportId: 'old', when: '2026-11-17', amount: 45200, currency: 'KRW', date: '2026-11-20', title: '11월 전도' }, { reportId: 'editing', when: '2026-11-17', amount: 45200, currency: 'KRW', date: '2026-11-21', title: '지금 고치는 것' }];
  const { duplicatesOf, sameMoney } = make({ rows, editingId: 'editing' }, past, t);
  assert.deepEqual(duplicatesOf(rows[0]), ['2026-11-20에 낸 리포트「11월 전도」', '이번 리포트 2번 항목'], '이미 낸 리포트가 먼저, 통화 · 날짜가 다르면 아니고, 지금 고치는 리포트는 뺀다');
  assert.deepEqual(duplicatesOf(rows[3]), []);
  assert.equal(sameMoney({ when: '2026-11-17', amount: '' }, { when: '2026-11-17', amount: '' }), false, '금액이 없으면 중복이 아니다');
  assert.match(src, /const dups = duplicatesOf\(r\);/);
  assert.match(src, /const past = loadPastRows\(\);/);
  assert.match(src, /pastRows = null;   \/\/ 방금 낸 리포트도/, '제출하면 예전 리포트 목록을 새로 받는다');
  assert.match(src, /title: String\(rep\.project \|\| rep\.description \|\| ''\)\.trim\(\)/, '리포트 제목은 project');
  assert.match(src, /date: fmtDate\(rep\.submittedAt\)/, '날짜는 한국 시간으로');
  const dupBlock = src.slice(src.indexOf('let dupTimer'), src.indexOf('/* ─────────── 영수증 자동 인식 — 채운 칸 표시'));
  assert.doesNotMatch(dupBlock, /focusout/, '칸을 떠날 때 다시 그리면 달력 날짜가 사라진다 — change 때만');
  assert.match(dupBlock, /document\.addEventListener\('change'/);
  assert.match(src, /function paintRow\(row\) \{\n      if \(pressing\) \{ afterPress\.add\(row\); return; \}/, '누르고 있는 동안은 다시 그리지 않는다(확인 클릭이 사라지지 않게)');
});

test('중복 안내 문구: 와 · 과를 앞말에 맞춘다', () => {
  const src = readFileSync(new URL('../src/pages/portal/expense/index.astro', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('function josaWaGwa'), src.indexOf('const today = () =>'));
  const josaWaGwa = new Function(fn + '; return josaWaGwa;')();
  assert.equal(josaWaGwa('3번 항목'), '과');
  assert.equal(josaWaGwa('3번 항목 외 1건'), '과');
  assert.equal(josaWaGwa('2026년 11월 20일 리포트'), '와');
  assert.equal(josaWaGwa('2026년 11월 20일 리포트(반려)'), '와');
});

test('영수증 자리(box): 0~1000 안으로, 너무 작거나 사진 전체면 자르지 않는다(null)', () => {
  assert.deepEqual(cleanBox({ left: 10.4, top: -3, right: 520, bottom: 1003 }), [10, 0, 520, 1000]);
  assert.equal(cleanBox({ left: 10, top: 0, right: 1400, bottom: 900 }), null, '픽셀로 답하면 자르지 않는다');
  assert.equal(cleanBox({ left: 0, top: 0, right: 0, bottom: 0 }), null, 'PDF 는 0');
  assert.equal(cleanBox({ left: 100, top: 100, right: 120, bottom: 900 }), null, '너무 좁다');
  assert.equal(cleanBox({ left: 600, top: 0, right: 100, bottom: 900 }), null, '뒤집힌 상자');
  assert.equal(cleanBox({ left: 0, top: 0, right: 1000, bottom: 1000 }), null, '사진 전체');
  assert.equal(cleanBox({ left: 'a', top: 0, right: 500, bottom: 500 }), null);
  assert.equal(cleanBox(null), null);
});

test('화면: 영수증 단추는 색으로 강조 + 설명, 한 사진의 여러 영수증은 잘라서 항목마다 붙인다', () => {
  const src = readFileSync(new URL('../src/pages/portal/expense/index.astro', import.meta.url), 'utf8');
  assert.match(src, /<button type="button" class="ex-btn ex-scanmany" data-act="scan-many" aria-describedby="exScanHelp">/, '키보드로도 누를 수 있는 단추');
  assert.match(src, /<p class="ex-scanhelp" id="exScanHelp">\$\{t\('scanManyHelp'\)\}<\/p>/);
  assert.match(src, /if \(act === 'scan-many'\) \{ \$\('fScanMany'\)\?\.click\(\); \}/);
  assert.match(src, /if \(fresh\.length > 1 && complete\) await attachCrops\(receipt, fresh, list\.slice\(0, fresh\.length\)\.map\(r => r\.box\)\);/, '읽은 순서대로 항목 ↔ 조각');
  assert.match(src, /if \(cropsBusy\) \{ toast\(t\('scanStillCropping'\), true\); return; \}/, '잘라 올리는 동안은 제출하지 않는다');
  assert.match(src, /const complete = !\(res\.found > list\.length\) && fresh\.length === list\.length;/, '빠진 영수증이 있으면 자르지 않는다');
  assert.match(src, /if \(boxes\.length < 2 \|\| boxes\.some\(b => !Array\.isArray\(b\)\)\) return null;/, '자리를 모르는 영수증이 있으면 자르지 않는다');
  // 겹침 판단
  const clash = new Function('return ' + src.match(/const boxesClash = (\(a, b\) => \{[^\n]+\});/)[1])();
  assert.equal(clash([0, 0, 500, 1000], [500, 0, 1000, 1000]), false, '나란히 놓인 두 장');
  assert.equal(clash([0, 0, 520, 1000], [480, 0, 1000, 1000]), false, '조금 겹쳐도 괜찮다');
  assert.equal(clash([0, 0, 600, 1000], [100, 50, 650, 950]), true, '거의 같은 자리 → 잘못 짚음');
  const css = readFileSync(new URL('../public/expense.css', import.meta.url), 'utf8');
  assert.match(css, /\.ex-addbtns \.ex-scanmany \{[^}]*background: var\(--ex-deep/);
  assert.match(src, /<div class="ex-addbtns">\s*<button[^>]*data-act="scan-many"[^>]*>[^<]*<\/button>\s*<button[^>]*data-act="add-row"/, '앞은 영수증(자동), 뒤는 직접 추가');
  assert.doesNotMatch(css.slice(css.indexOf('/* 항목 추가 단추 두 개를 한 줄로')), /border-left|inset \d/, '왼쪽 띠 없음');
});
