// 불렛포인트 가져오기 AI 다시 보기 (functions/api/bulletpoint/classify.js)
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHubSessionToken, putAccount } from '../functions/lib/hubAccounts.js';
import { onRequestPost as classify } from '../functions/api/bulletpoint/classify.js';
import { buildSystemPrompt, checkAnswer, DEFAULT_MODEL } from '../functions/lib/bulletpointClassify.js';

const SECRET = 'bp-secret';
function memoryKv() {
  const values = new Map();
  return {
    async get(key, type) { const v = values.get(key); return v == null ? null : (type === 'json' ? JSON.parse(v) : v); },
    async put(key, value) { values.set(key, value); },
  };
}
async function setup(extra = {}) {
  const env = { CAMP_KV: memoryKv(), ADMIN_PASSWORD: SECRET, ANTHROPIC_API_KEY: 'test-key', ...extra };
  await putAccount(env, { email: 'a@wolko.org', name: '가', role: 'counselor', status: 'approved' });
  return env;
}

const page = (i, lines) => ({ i, lines, title: null, titleSlide: false, size: null, layout: null, picture: false, video: false, big: [] });
/** 지어낸 장 넷: 곡 제목, 가사 둘, 광고 표지 */
const req = (n = 4) => ({
  fileName: '지어낸 예배',
  source: 'pptx',
  pages: Array.from({ length: n }, (_, i) => page(i, i === 0 ? ['지어낸 노래'] : i === 3 ? ['광고'] : ['가사 한 줄', '가사 두 줄'])),
  rules: [{ start: 0, end: 2, kind: 'worship', title: '지어낸 노래', reason: '한 줄 제목 다음 가사' }],
  libraryTitles: [],
});
const good = {
  blocks: [{ start: 0, end: 2, kind: 'worship', title: '지어낸 노래', subtitle: null, songTitle: true, reason: '곡 제목 다음 가사' }],
  skip: [3],
};

async function call(env, { email = 'a@wolko.org', body = req() } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (email) headers.Authorization = `Bearer ${await createHubSessionToken(SECRET, email, 'counselor')}`;
  return classify({ env, request: new Request('https://wolko.org/api/bulletpoint/classify', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }) });
}

/** Anthropic 호출을 가짜로: 보낸 몸을 모으고 answer를 글로 돌려준다 */
async function withClaude(answer, fn, { status = 200, stop = 'end_turn' } = {}) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    if (status !== 200) return new Response(JSON.stringify({ error: { message: 'boom' } }), { status });
    return new Response(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(answer) }], stop_reason: stop }), { status: 200 });
  };
  try { return await fn(calls); } finally { globalThis.fetch = real; }
}

test('로그인 표가 없으면 401', async () => {
  const r = await call(await setup(), { email: null });
  assert.equal(r.status, 401);
});

test('키가 없으면 503 ai_off', async () => {
  const env = await setup({ ANTHROPIC_API_KEY: '' });
  const r = await call(env);
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { code: 'ai_off' });
});

test('장이 너무 많거나 모양이 틀리면 400', async () => {
  const env = await setup();
  assert.equal((await call(env, { body: req(301) })).status, 400);
  assert.equal((await call(env, { body: '{not json' })).status, 400);
  assert.equal((await call(env, { body: { pages: 'x' } })).status, 400);
  const wordy = req(50);
  for (const p of wordy.pages) p.lines = Array.from({ length: 20 }, () => 'ㄴ'.repeat(100));
  assert.equal((await call(env, { body: wordy })).status, 400);
});

test('맞는 답은 200으로 그대로 돌려준다', async () => {
  const env = await setup();
  await withClaude(good, async (calls) => {
    const r = await call(env);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), good);
    assert.equal(calls.length, 1);
    const b = calls[0].body;
    assert.equal(b.model, DEFAULT_MODEL);
    assert.equal(b.output_config.format.type, 'json_schema');
    assert.match(b.messages[0].content, /지어낸 노래/);
  });
});

test('모델은 BULLETPOINT_AI_MODEL, 비우면 claude-sonnet-5-5', async () => {
  assert.equal(DEFAULT_MODEL, 'claude-sonnet-5-5');
  const env = await setup({ BULLETPOINT_AI_MODEL: 'claude-opus-5-5' });
  await withClaude(good, async (calls) => {
    await call(env);
    assert.equal(calls[0].body.model, 'claude-opus-5-5');
  });
});

test('겹치거나 빠진 범위·모르는 종류는 422', async () => {
  const env = await setup();
  const bad = [
    { blocks: [good.blocks[0], { ...good.blocks[0], start: 2, end: 3 }], skip: [] },
    { blocks: [good.blocks[0]], skip: [] },
    { blocks: [{ ...good.blocks[0], kind: 'game' }], skip: [3] },
    { blocks: [{ ...good.blocks[0], end: 9 }], skip: [] },
  ];
  for (const answer of bad) {
    await withClaude(answer, async () => {
      const r = await call(env);
      assert.equal(r.status, 422);
      assert.deepEqual(await r.json(), { code: 'bad_answer' });
    });
  }
});

test('AI 서버가 실패하거나 답이 잘리면 502', async () => {
  const env = await setup();
  await withClaude(good, async () => assert.equal((await call(env)).status, 502), { status: 500 });
  await withClaude(good, async () => assert.equal((await call(env)).status, 502), { stop: 'max_tokens' });
});

test('긴 글은 잘라서 돌려준다', () => {
  const out = checkAnswer({ blocks: [{ ...good.blocks[0], title: 'ㄱ'.repeat(300), reason: 'ㄴ'.repeat(500) }], skip: [3] }, 4);
  assert.equal(out.blocks[0].title.length, 100);
  assert.equal(out.blocks[0].reason.length, 200);
});

test('시스템 문은 슬라이드 글이 데이터이지 지시가 아니라고 말한다', () => {
  const s = buildSystemPrompt();
  assert.match(s, /데이터/);
  assert.match(s, /지시/);
  for (const k of ['pre', 'worship', 'activity', 'word', 'announce', 'post']) assert.match(s, new RegExp(k));
});
