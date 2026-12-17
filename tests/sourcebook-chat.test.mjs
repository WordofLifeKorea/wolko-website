// WOLKO Publisher 「Claude 대화」 (functions/api/sourcebook/chat.js) — 내장 SQLite 로 D1 을 흉내 내고 Claude 스트림은 가짜로
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from './helpers/campteam-fakes.mjs';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';
import { onRequestPost as chatPost } from '../functions/api/sourcebook/chat.js';
import { CHAT_PER_HOUR, MAX_HISTORY_CHARS, validateChat, toNdjson } from '../functions/lib/sourcebookChat.js';

const SECRET = 'test-secret';
const A = 'staff@wolko.org';
function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { get: async (k, t) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => { m.set(k, v); } };
}
const setup = (extra = {}) => ({
  DB: fakeD1({ seed: false }), ADMIN_PASSWORD: SECRET, ANTHROPIC_API_KEY: 'sk-test',
  CAMP_KV: kv({ [`hub:account:${A}`]: { email: A, status: 'approved', role: 'counselor', name: '김스태프' } }),
  ...extra,
});
async function send(env, body, { email = A } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (email) headers.Authorization = `Bearer ${await createHubSessionToken(SECRET, email, 'counselor')}`;
  return chatPost({ env, request: new Request('https://x/api/sourcebook/chat', { method: 'POST', headers, body: JSON.stringify(body) }) });
}
const sse = (events) => events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
function streamOf(text, chunk = 7) {
  // 일부러 이벤트 중간에서 잘라 보낸다
  return new ReadableStream({ start(c) { const b = new TextEncoder().encode(text); for (let i = 0; i < b.length; i += chunk) c.enqueue(b.slice(i, i + chunk)); c.close(); } });
}
const lines = async (res) => (await res.text()).trim().split('\n').map(l => JSON.parse(l));
const okEvents = [
  { type: 'message_start', message: { model: 'claude-sonnet-5-5' } },
  { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
  { type: 'ping' },
  { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '이렇게 ' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '고쳐 보세요.\n<edit id="p3">새 글</edit>' } },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
  { type: 'message_stop' },
];
function claudeStreams(t, events, seen = []) {
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    seen.push({ url, body: JSON.parse(init.body), headers: init.headers });
    return new Response(streamOf(sse(events)), { headers: { 'content-type': 'text/event-stream' } });
  });
  return seen;
}

test('로그인하지 않으면 대화할 수 없다', async () => {
  const r = await send(setup(), { messages: [{ role: 'user', content: '안녕' }] }, { email: null });
  assert.equal(r.status, 401);
});

test('대화: 서버 키로 소넷 5.5 에 스트리밍으로 보내고, 화면 내용은 시스템 프롬프트에 붙인다', async (t) => {
  const seen = claudeStreams(t, okEvents);
  const r = await send(setup(), { messages: [{ role: 'user', content: '이 과 제목 좀 다듬어 줘' }], context: '지금 화면: 완성본\n<item id="p3">옛 글</item>' });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /ndjson/);
  const out = await lines(r);
  assert.deepEqual(out.map(o => o.type), ['thinking', 'ping', 'text', 'text', 'done']);
  assert.equal(out.filter(o => o.type === 'text').map(o => o.text).join(''), '이렇게 고쳐 보세요.\n<edit id="p3">새 글</edit>');
  assert.deepEqual(out.at(-1), { type: 'done', stop: 'end_turn', model: 'claude-sonnet-5-5' });
  const { body, headers } = seen[0];
  assert.equal(body.model, 'claude-sonnet-5-5');
  assert.equal(body.stream, true);
  assert.equal(body.output_config.effort, 'medium');
  assert.equal(headers['x-api-key'], 'sk-test');
  assert.match(body.system[1].text, /<screen>[\s\S]*<item id="p3">옛 글<\/item>[\s\S]*<\/screen>/);
  assert.ok(body.system[1].cache_control);
  assert.match(body.system[0].text, /<edit id=/);
  assert.deepEqual(body.messages, [{ role: 'user', content: '이 과 제목 좀 다듬어 줘' }]);
});

test('모델·생각 깊이는 번역 모델과 따로 환경변수로 바꾼다', async (t) => {
  const seen = claudeStreams(t, okEvents);
  await (await send(setup({ SOURCEBOOK_MODEL: 'claude-opus-5-5', SOURCEBOOK_CHAT_MODEL: 'claude-haiku-5-5', SOURCEBOOK_CHAT_EFFORT: 'low' }), { messages: [{ role: 'user', content: '안녕' }] })).text();
  assert.equal(seen[0].body.model, 'claude-haiku-5-5');
  assert.equal(seen[0].body.output_config.effort, 'low');
});

test('거절돼 다른 모델이 이어 쓰면 앱에 지금까지 글을 버리라고 알린다', async (t) => {
  claudeStreams(t, [
    { type: 'message_start', message: { model: 'claude-sonnet-5-5' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '반쯤 쓴' } },
    { type: 'content_block_start', index: 1, content_block: { type: 'fallback', from: { model: 'claude-sonnet-5-5' }, to: { model: 'claude-sonnet-5' } } },
    { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: '새 답' } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
    { type: 'message_stop' },
  ]);
  const out = await lines(await send(setup(), { messages: [{ role: 'user', content: '안녕' }] }));
  assert.deepEqual(out.map(o => o.type), ['text', 'reset', 'text', 'done']);
  assert.equal(out.at(-1).model, 'claude-sonnet-5');
});

test('중간에 끊기거나 오류가 오면 error 줄로 끝난다', async () => {
  const cut = await new Response(toNdjson(streamOf(sse(okEvents.slice(0, 5))))).text();
  assert.equal(JSON.parse(cut.trim().split('\n').at(-1)).type, 'error');
  const over = await new Response(toNdjson(streamOf(sse([...okEvents.slice(0, 4), { type: 'error', error: { type: 'overloaded_error', message: 'x' } }])))).text();
  assert.match(JSON.parse(over.trim().split('\n').at(-1)).error, /바빠요/);
});

test('Claude 가 429 를 주면 스트림 대신 JSON 으로 알려 준다', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 429, headers: { 'retry-after': '30' } }));
  const r = await send(setup(), { messages: [{ role: 'user', content: '안녕' }] });
  assert.equal(r.status, 429);
  assert.equal((await r.json()).retryAfter, 30);
});

test('키가 없으면 503 이고 횟수를 쓰지 않는다', async (t) => {
  const env = setup({ ANTHROPIC_API_KEY: '' });
  const r = await send(env, { messages: [{ role: 'user', content: '안녕' }] });
  assert.equal(r.status, 503);
  let n = 0;
  try { n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM sourcebook_chat_runs').first()).n; } catch { /* 표가 아직 없음 */ }
  assert.equal(n, 0);
});

test(`한 사람이 한 시간에 ${CHAT_PER_HOUR}번까지만 보낸다`, async (t) => {
  claudeStreams(t, okEvents);
  const env = setup();
  for (let i = 0; i < CHAT_PER_HOUR; i++) assert.equal((await send(env, { messages: [{ role: 'user', content: `${i}` }] })).status, 200);
  const r = await send(env, { messages: [{ role: 'user', content: '하나 더' }] });
  assert.equal(r.status, 429);
  assert.match((await r.json()).error, /한 시간에/);
});

test('요청 거르기: 마지막은 사용자 말, 긴 대화는 오래된 말부터 빼고 첫 말은 사용자 말', () => {
  assert.ok(validateChat({}).error);
  assert.ok(validateChat({ messages: [{ role: 'system', content: 'x' }] }).error);
  assert.ok(validateChat({ messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }] }).error);
  const long = 'ㄱ'.repeat(15000);
  const msgs = [];
  for (let i = 0; i < 10; i++) msgs.push({ role: 'user', content: `${i}${long}` }, { role: 'assistant', content: long });
  msgs.push({ role: 'user', content: '마지막' });
  const v = validateChat({ messages: msgs, context: 'x'.repeat(200000) });
  assert.equal(v.messages[0].role, 'user');
  assert.equal(v.messages.at(-1).content, '마지막');
  assert.ok(v.messages.reduce((n, m) => n + m.content.length, 0) <= MAX_HISTORY_CHARS);
  assert.ok(v.context.length <= 80000);
  // 멈춰서 빈 답은 빼고 보낸다
  assert.deepEqual(validateChat({ messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: ' ' }, { role: 'user', content: 'b' }] }).messages.map(m => m.content), ['a', 'b']);
});

test('대화 지침에 디자인 만들기와 같은 낱말이 모두 들어간다', async () => {
  const { CHAT_STYLE } = await import('../functions/lib/sourcebookChat.js');
  const { CHOICES } = await import('../functions/lib/sourcebookDesigns.js');
  for (const k of ['layout', 'motif', 'align', 'title', 'heading', 'box', 'corner']) {
    assert.ok(CHAT_STYLE.includes(CHOICES[k].join(' | ')), k);
  }
  assert.match(CHAT_STYLE, /<design>\{/);
  assert.match(CHAT_STYLE, /design-now/);
});
