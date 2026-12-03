// 경비 리포트 — 영수증 자동 인식(날짜 · 최종 금액 · 통화 · 품목). 카테고리는 고르지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as H from '../functions/lib/hubAccounts.js';
import * as F from '../functions/api/expense/receipt.js';
import * as S from '../functions/api/expense/receipt-scan.js';
import { cleanScan, scanReceipt, SCAN_CURRENCIES, DEFAULT_RECEIPT_MODEL } from '../functions/lib/receiptScan.js';

const NOW = Date.UTC(2026, 11, 3, 3, 0);   // 2026-12-03 12:00 KST

test('정리: 날짜 · 금액 · 통화 · 품목, 믿기 어려운 값은 null', () => {
  assert.deepEqual(cleanScan({ date: '2026-11-17', amount: 45200, currency: 'KRW', item: '이마트 식료품' }, NOW), { date: '2026-11-17', amount: 45200, currency: 'KRW', item: '이마트 식료품' });
  assert.equal(cleanScan({ date: '2026-12-25' }, NOW).date, null, '미래 날짜는 버린다');
  assert.equal(cleanScan({ date: '2026/11/17' }, NOW).date, null);
  assert.equal(cleanScan({ amount: 0 }).amount, null);
  assert.equal(cleanScan({ amount: -3 }).amount, null);
  assert.equal(cleanScan({ amount: 12.345 }).amount, 12.35);
  assert.equal(cleanScan({ currency: 'EUR' }).currency, null, '다룰 수 있는 통화만');
  assert.deepEqual(SCAN_CURRENCIES, ['KRW', 'USD', 'CAD', 'VND']);
  assert.equal(cleanScan({ item: '' }).item, null);
});

test('요청: 정해진 JSON 모양 · 사진은 image, PDF 는 document · 거절이면 빈 결과', async () => {
  let sent;
  const reply = body => async (url, opts) => { sent = { url, body: JSON.parse(opts.body), headers: opts.headers }; return { ok: true, json: async () => body }; };
  const env = { ANTHROPIC_API_KEY: 'k' };
  const ok = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"date":"2026-11-17","amount":45200,"currency":"KRW","item":"이마트 식료품"}' }] };
  const r = await scanReceipt(env, new Uint8Array([1, 2, 3]), 'image/jpeg', reply(ok), NOW);
  assert.deepEqual(r, { date: '2026-11-17', amount: 45200, currency: 'KRW', item: '이마트 식료품' });
  assert.equal(sent.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(sent.body.model, DEFAULT_RECEIPT_MODEL);
  assert.equal(sent.body.output_config.format.type, 'json_schema');
  assert.equal(sent.body.messages[0].content[0].type, 'image');
  assert.match(sent.body.system, /FINAL total/);
  assert.doesNotMatch(sent.body.system, /category/i, '카테고리는 묻지 않는다');
  await scanReceipt(env, new Uint8Array([1]), 'application/pdf', reply(ok), NOW);
  assert.equal(sent.body.messages[0].content[0].type, 'document');
  const refused = await scanReceipt(env, new Uint8Array([1]), 'image/png', reply({ stop_reason: 'refusal', content: [] }), NOW);
  assert.deepEqual(refused, { date: null, amount: null, currency: null, item: null });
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
  const fake = async () => ({ ok: true, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"date":"2026-11-17","amount":12000,"currency":"KRW","item":"GS칼텍스 주유"}' }] }) });
  const r = await t.call(S.onRequestPost, cyn, { id: up.id }, fake);
  assert.equal(r.status, 200); assert.equal(r.amount, 12000); assert.equal(r.item, 'GS칼텍스 주유');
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
  assert.match(src, /id="fScanMany" accept="image\/jpeg,image\/png,image\/webp,image\/heic,application\/pdf" multiple/);
  assert.match(src, /async function scanMany\(files\)/);
  assert.match(src, /if \(res\.amount && \(row\.amount === '' \|\| row\.amount == null\)\)/, '금액은 비어 있을 때만');
  assert.match(src, /if \(res\.item && !row\.item\)/);
  assert.match(src, /if \(res\.date && \(!row\.when \|\| row\.when === today\(\)\)\)/);
  assert.match(src, /const unchecked = form\.rows\.findIndex\(r => r\.scan && r\.scan\.state === 'check'\);/);
  assert.match(src, /rows: form\.rows\.map\(\(\{ scan, \.\.\.r \}\) =>/, '인식 상태는 서버로 보내지 않는다');
  assert.doesNotMatch(src.slice(src.indexOf('async function scanRow'), src.indexOf('async function uploadReceipts')), /row\.account/, '카테고리는 건드리지 않는다');
});
