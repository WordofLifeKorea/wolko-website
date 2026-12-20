import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost as translate, validateSegments } from '../functions/api/sourcebook/translate.js';
import { onRequestGet as getGlossary, onRequestPut as putGlossary } from '../functions/api/sourcebook/glossary.js';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';
import { normalizeGlossary, glossaryText } from '../functions/lib/sourcebookPrompt.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { get: async (k, t) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => { m.set(k, v); }, _m: m };
}
const SECRET = 'test-secret';
async function envWith(role = 'counselor', extra = {}) {
  const email = role === 'admin' ? 'samuelsong@wol.org' : 'staff@wolko.org';
  const env = { ADMIN_PASSWORD: SECRET, ANTHROPIC_API_KEY: 'sk-test', CAMP_KV: kv({ [`hub:account:${email}`]: { email, status: 'approved', role } }), ...extra };
  const token = await createHubSessionToken(SECRET, email, role);
  return { env, token };
}
const req = (token, body, method = 'POST') => new Request('https://x/api/sourcebook/translate', { method, headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

test('translate refuses without a portal login', async () => {
  const { env } = await envWith();
  const r = await translate({ env, request: req('bad', { segments: [{ id: 'a', text: 'Hi' }] }) });
  assert.equal(r.status, 401);
});

test('translate sends the key only from the server, with glossary + schema, and maps segments back', async (t) => {
  const { env, token } = await envWith('counselor', { CAMP_KV: undefined });
  env.CAMP_KV = kv({ 'hub:account:staff@wolko.org': { email: 'staff@wolko.org', status: 'approved', role: 'counselor' }, 'sourcebook:glossary': { items: [{ en: 'Dare to Share', ko: 'Dare to Share', keep: true }] } });
  let sent;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    sent = { url, init, body: JSON.parse(init.body) };
    return Response.json({ model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ segments: [{ id: 'p1', text: '복음을 전하세요.' }], translator_notes: ['메모'] }) }] });
  });
  const r = await translate({ env, request: req(token, { docTitle: 'Module 1', segments: [{ id: 'p1', type: 'paragraph', text: 'Share the Gospel.' }] }) });
  assert.equal(r.status, 200);
  const out = await r.json();
  assert.deepEqual(out.segments, [{ id: 'p1', text: '복음을 전하세요.' }]);
  assert.deepEqual(out.notes, ['메모']);
  assert.equal(sent.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(sent.init.headers['x-api-key'], 'sk-test');
  assert.equal(sent.body.model, 'claude-opus-5-5');
  assert.equal(sent.body.output_config.format.type, 'json_schema');
  assert.match(sent.body.system[1].text, /Dare to Share → Dare to Share \(그대로 두기\)/);
  assert.equal(sent.body.temperature, undefined);
});

test('translate retries once without fallbacks when the route rejects them', async (t) => {
  const { env, token } = await envWith();
  const bodies = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const b = JSON.parse(init.body); bodies.push(b);
    if (b.fallbacks) return new Response('{"error":{"message":"fallbacks: unknown field"}}', { status: 400 });
    return Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"segments":[{"id":"a","text":"안녕"}],"translator_notes":[]}' }] });
  });
  const r = await translate({ env, request: req(token, { segments: [{ id: 'a', text: 'Hello' }] }) });
  assert.equal(r.status, 200);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[1].fallbacks, undefined);
});

test('translate reports a missing segment instead of silently dropping it', async (t) => {
  const { env, token } = await envWith();
  t.mock.method(globalThis, 'fetch', async () => Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"segments":[{"id":"a","text":"가"}],"translator_notes":[]}' }] }));
  const r = await translate({ env, request: req(token, { segments: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }] }) });
  assert.equal(r.status, 500);
});

test('validateSegments rejects duplicates and empty input', () => {
  assert.ok(validateSegments([]));
  assert.ok(validateSegments([{ id: 'a', text: 'x' }, { id: 'a', text: 'y' }]));
  assert.equal(validateSegments([{ id: 'a', text: 'x' }]), null);
});

test('glossary: any portal member reads and adds terms; the previous version is kept', async () => {
  const member = await envWith('counselor');
  const g = await (await getGlossary({ env: member.env, request: req(member.token, undefined, 'GET') })).json();
  assert.equal(g.isDefault, true);
  const ok = await putGlossary({ env: member.env, request: req(member.token, { items: [{ en: 'gospel', ko: '복음' }, { en: 'Gospel', ko: '중복' }, { en: '', ko: 'x' }] }, 'PUT') });
  assert.equal(ok.status, 200);
  const saved = await ok.json();
  assert.deepEqual(saved.items, [{ en: 'gospel', ko: '복음', keep: false, note: '' }]);
  assert.equal(saved.updatedBy, 'staff@wolko.org');
  await putGlossary({ env: member.env, request: req(member.token, { items: [{ en: 'grace', ko: '은혜' }] }, 'PUT') });
  assert.equal(JSON.parse(member.env.CAMP_KV._m.get('sourcebook:glossary:prev')).items[0].en, 'gospel');
  const anon = await putGlossary({ env: member.env, request: req('nope', { items: [] }, 'PUT') });
  assert.equal(anon.status, 401);
});

test('normalizeGlossary keeps "keep" terms untranslated', () => {
  assert.deepEqual(normalizeGlossary([{ en: 'Word of Life', keep: true }]), [{ en: 'Word of Life', ko: 'Word of Life', keep: true, note: '' }]);
  assert.match(glossaryText([]), /비어 있음/);
});

import { onRequestPost as revise, buildReviseMessage } from '../functions/api/sourcebook/revise.js';

test('revise sends the editor note with the source and current text, and returns the proposal', async (t) => {
  const { env, token } = await envWith();
  let body;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    body = JSON.parse(init.body);
    return Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"text":"복음은 좋은 소식입니다.","explanation":"더 짧게"}' }] });
  });
  const r = await revise({ env, request: req(token, { type: 'paragraph', source: 'The Gospel is good news.', current: '복음은 좋은 뉴스입니다.', note: '뉴스 말고 소식으로' }) });
  assert.equal(r.status, 200);
  const out = await r.json();
  assert.equal(out.text, '복음은 좋은 소식입니다.');
  assert.equal(out.explanation, '더 짧게');
  assert.match(body.messages[0].content, /편집자 메모:\n뉴스 말고 소식으로/);
  assert.equal(body.output_config.format.schema.required[0], 'text');
});

test('revise needs a note and a login', async () => {
  const { env, token } = await envWith();
  assert.equal((await revise({ env, request: req(token, { current: '가', note: ' ' }) })).status, 400);
  assert.equal((await revise({ env, request: req('x', { current: '가', note: '메모' }) })).status, 401);
  assert.doesNotMatch(buildReviseMessage({ source: 'a', current: 'b', note: 'c' }), /앞 문단/);
});

import { mergeGlossary } from '../functions/api/sourcebook/glossary.js';

test('glossary merge keeps terms another person added meanwhile', () => {
  const base = [{ en: 'grace', ko: '은혜' }, { en: 'sin', ko: '죄' }];
  const current = [{ en: 'grace', ko: '은혜' }, { en: 'sin', ko: '죄' }, { en: 'youth rally', ko: '청소년 집회' }].map(g => ({ keep: false, note: '', ...g }));
  const mine = [{ en: 'grace', ko: '은총' }, { en: 'faith', ko: '믿음' }];
  const out = mergeGlossary(current, base, mine).map(g => `${g.en}=${g.ko}`).sort();
  assert.deepEqual(out, ['faith=믿음', 'grace=은총', 'youth rally=청소년 집회']);
});

test('buildUserMessage: 책 전체 지시와 다듬기(current) 모드', async () => {
  const { buildUserMessage } = await import('../functions/lib/sourcebookPrompt.js');
  const plain = buildUserMessage({ segments: [{ id: 'a', type: 'paragraph', text: 'Hi' }] });
  assert.ok(!plain.includes('편집자가 이 책 전체'));
  assert.ok(plain.includes('"text":"Hi"'));
  const rev = buildUserMessage({ instruction: '해요체로', segments: [{ id: 'a', type: 'paragraph', text: 'Hi', current: '안녕하십니까' }] });
  assert.ok(rev.includes('해요체로'));
  assert.ok(rev.includes('"source":"Hi"') && rev.includes('"current":"안녕하십니까"'));
});

test('validateSegments: current 도 길이에 셈하고 문자열이어야 한다', async () => {
  const { validateSegments } = await import('../functions/api/sourcebook/translate.js');
  assert.equal(validateSegments([{ id: 'a', text: 'x', current: 3 }]), '문단 형식이 올바르지 않아요.');
  assert.ok(validateSegments([{ id: 'a', text: 'x', current: 'y'.repeat(40001) }]));
  assert.equal(validateSegments([{ id: 'a', text: 'x', current: 'y' }]), null);
});

import { onRequestPost as ripple } from '../functions/api/sourcebook/ripple.js';

test('ripple: 같은 뜻의 다른 글을 서버의 Claude 로 고르고, 없는 번호·바뀌지 않은 안은 버린다', async (t) => {
  const { env, token } = await envWith();
  let body;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    body = JSON.parse(init.body);
    return Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ matches: [
      { i: 1, next: '복음은 우리에게 온 좋은 소식이에요.', why: '같은 문장' },
      { i: 9, next: '없는 글', why: '번호 없음' },
      { i: 2, next: '하나님은 사랑이에요.', why: '그대로' },
    ] }) }] });
  });
  const r = await ripple({ env, request: req(token, { before: '복음은 좋은 뉴스입니다.', after: '복음은 좋은 소식입니다.', candidates: [{ i: 1, t: '복음은 우리에게 온 좋은 뉴스예요.' }, { i: 2, t: '하나님은 사랑이에요.' }] }) });
  assert.equal(r.status, 200);
  const out = await r.json();
  assert.deepEqual(out.matches.map(m => m.i), [1]);
  assert.match(body.messages[0].content, /\[1\] 복음은 우리에게 온 좋은 뉴스예요\./);
  assert.equal(body.output_config.format.schema.required[0], 'matches');
  assert.equal((await ripple({ env, request: req(token, { before: '가', after: '가', candidates: [] }) })).status, 400);
  assert.equal((await ripple({ env, request: new Request('https://x', { method: 'POST', body: '{}' }) })).status, 401);
});
