// 「디자인 만들기」 표지 그림 — Gemini 로 글자 없는 그림 그리기 (functions/lib/sourcebookArt.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildArtPrompt, drawArt, DEFAULT_MODELS } from '../functions/lib/sourcebookArt.js';
import { normalizeDesign, DESIGN_SCHEMA_ONE } from '../functions/lib/sourcebookDesigns.js';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const AppD = require('../desktop/sourcebook/src/lib/designs.js');

const design = (over = {}) => normalizeDesign({ name: '새벽', colors: { main: '#1e3a5f', accent: '#e8a33d' }, cover: { layout: 'poster', align: 'top' }, art: 'A lone fig tree at dawn, gouache.', ...over });
const ok = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
const png = Buffer.from('fake-png').toString('base64');

test('그림 설명은 Claude 가 꼭 쓰고, 앱과 서버가 같은 규칙으로 거른다', () => {
  assert.ok(DESIGN_SCHEMA_ONE.required.includes('art'));
  for (const input of [{ art: ' a <b>tree</b> ', artAt: '2026-12-19T01:02:03.004Z' }, { art: 'x'.repeat(900) }, { artAt: 'nope' }, {}]) {
    assert.deepEqual(normalizeDesign(input), AppD.normalizeDesign(input));
  }
});

test('그림 글: 설명·색·제목 자리 비우기·글자 없음', () => {
  const p = buildArtPrompt(design());
  assert.match(p, /A lone fig tree at dawn/);
  assert.match(p, /#1e3a5f/);
  assert.match(p, /top 40%/);
  assert.match(p, /no text/i);
  assert.match(buildArtPrompt(design({ cover: { layout: 'block' } })), /lower half/);
  assert.match(buildArtPrompt(design({ cover: { layout: 'column' } })), /left fifth/);
  assert.match(buildArtPrompt(design({ cover: { layout: 'numeral' } })), /bottom 40%/);
});

test('키가 없으면 부르지 않고, 그림을 받으면 바이트로', async () => {
  assert.equal((await drawArt({}, design())).status, 503);
  const seen = [];
  const r = await drawArt({ GEMINI_API_KEY: 'k' }, design(), { fetchImpl: async (url, init) => { seen.push([url, JSON.parse(init.body), init.headers]); return ok({ candidates: [{ content: { parts: [{ text: 'hi' }, { inlineData: { mimeType: 'image/png', data: png } }] } }] }); } });
  assert.equal(r.ok, true);
  assert.equal(Buffer.from(r.bytes).toString(), 'fake-png');
  assert.equal(r.model, DEFAULT_MODELS[0]);
  assert.match(seen[0][0], new RegExp(`/models/${DEFAULT_MODELS[0]}:generateContent$`));
  assert.equal(seen[0][2]['x-goog-api-key'], 'k');
  assert.deepEqual(seen[0][1].generationConfig.imageConfig, { aspectRatio: '3:4', imageSize: '2K' });
});

test('모델이 없으면 다음 모델로, 크기를 못 받으면 크기 없이, 키가 틀리면 바로 알린다', async () => {
  const calls = [];
  const r = await drawArt({ GEMINI_API_KEY: 'k', SOURCEBOOK_IMAGE_MODEL: 'gone-model' }, design(), { fetchImpl: async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push([url.split('/models/')[1], body.generationConfig.imageConfig.imageSize]);
    if (url.includes('gone-model')) return ok({ error: { message: 'not found' } }, 404);
    if (body.generationConfig.imageConfig.imageSize) return ok({ error: { message: 'imageSize is not supported' } }, 400);
    return ok({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/jpeg', data: png } }] } }] });
  } });
  assert.equal(r.ok, true);
  assert.equal(r.mime, 'image/jpeg');
  assert.deepEqual(calls, [['gone-model:generateContent', '2K'], [`${DEFAULT_MODELS[0]}:generateContent`, '2K'], [`${DEFAULT_MODELS[0]}:generateContent`, undefined]]);
  const bad = await drawArt({ GEMINI_API_KEY: 'k' }, design(), { fetchImpl: async () => ok({ error: { message: 'API key not valid' } }, 403) });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /키가 맞지 않아요/);
  const busy = await drawArt({ GEMINI_API_KEY: 'k' }, design(), { fetchImpl: async () => ok({}, 429) });
  assert.equal(busy.status, 429);
  const none = await drawArt({ GEMINI_API_KEY: 'k' }, design(), { fetchImpl: async () => ok({ candidates: [{ finishReason: 'SAFETY', content: { parts: [] } }] }) });
  assert.equal(none.status, 422);
  assert.match(none.error, /SAFETY/);
});

// ── 엔드포인트 (내장 SQLite 로 D1 흉내, KV 는 Map) ──
import { fakeD1 } from './helpers/campteam-fakes.mjs';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';
import { onRequestGet as listGet, onRequestPost as makePost } from '../functions/api/sourcebook/designs/index.js';
import { onRequestGet as artGet, onRequestPost as artPost } from '../functions/api/sourcebook/designs/[id]/art.js';

const SECRET = 'test-secret';
const A = 'staff@wolko.org';
function memKV() {
  const m = new Map([[`hub:account:${A}`, { v: JSON.stringify({ email: A, status: 'approved', role: 'counselor', name: '김스태프' }) }]]);
  return {
    m,
    get: async (k, t) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k).v) : m.get(k).v) : null),
    getWithMetadata: async (k) => (m.has(k) ? { value: m.get(k).v, metadata: m.get(k).meta || null } : { value: null, metadata: null }),
    put: async (k, v, o) => { m.set(k, { v, meta: o?.metadata }); },
  };
}
async function hit(fn, env, { method = 'GET', id, query = '', body, auth = true } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (auth) headers.Authorization = `Bearer ${await createHubSessionToken(SECRET, A, 'counselor')}`;
  return fn({ env, request: new Request(`https://x/api/sourcebook/designs${id ? `/${id}/art${query}` : ''}`, { method, headers, body: body ? JSON.stringify(body) : undefined }), params: id ? { id } : {} });
}
const draftWith = (name, art) => ({ name, mood: '', colors: { main: '#1e3a5f', accent: '#e8a33d', ink: '#111111' }, cover: { layout: 'poster', tone: 'color', align: 'bottom' }, type: { title: 'sans' }, heading: 'rule', box: 'fill', corner: 'round', ...(art ? { art } : {}) });

test('표지 그림 엔드포인트: 그리고 저장하고, 다시 부르면 저장한 것을, 목록에는 그린 때가 남는다', async (t) => {
  const env = { DB: fakeD1({ seed: false }), ADMIN_PASSWORD: SECRET, ANTHROPIC_API_KEY: 'sk-test', GEMINI_API_KEY: 'g-test', CAMP_KV: memKV() };
  let gemini = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (String(url).includes('generativelanguage')) { gemini++; return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: png } }] } }] }); }
    return Response.json({ model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ a: draftWith('하나', 'A fig tree at dawn.'), b: draftWith('둘', 'Open window, risograph.'), c: draftWith('셋') }) }] });
  });
  const made = await (await hit(makePost, env, { method: 'POST', body: { title: '놓치고 있는 한 조각' } })).json();
  const [a, , c] = made.designs;
  assert.equal(a.art, 'A fig tree at dawn.');
  assert.equal((await hit(artGet, env, { id: a.id, auth: false })).status, 401);
  assert.equal((await hit(artGet, env, { id: '../x' })).status, 400);
  assert.equal((await hit(artGet, env, { id: a.id })).status, 404);
  assert.equal((await hit(artPost, env, { method: 'POST', id: c.id })).status, 409); // 그림 설명 없음
  assert.equal((await hit(artPost, env, { method: 'POST', id: 'dnone-1' })).status, 404);
  const drawn = await hit(artPost, env, { method: 'POST', id: a.id });
  assert.equal(drawn.status, 200);
  assert.equal(drawn.headers.get('content-type'), 'image/png');
  assert.equal(Buffer.from(await drawn.arrayBuffer()).toString(), 'fake-png');
  assert.equal(gemini, 1);
  // 있으면 다시 그리지 않고, again 이면 다시 그린다
  assert.equal((await hit(artPost, env, { method: 'POST', id: a.id })).status, 200);
  assert.equal(gemini, 1);
  assert.equal((await hit(artPost, env, { method: 'POST', id: a.id, query: '?again=1' })).status, 200);
  assert.equal(gemini, 2);
  const got = await hit(artGet, env, { id: a.id });
  assert.equal(got.status, 200);
  const list = await (await hit(listGet, env)).json();
  assert.match(list.designs.find(d => d.id === a.id).artAt, /^\d{4}-\d\d-\d\dT/);
  assert.equal(list.designs.find(d => d.id === c.id).artAt, undefined);
});

test('표지 그림은 한 사람이 한 시간에 정해진 장 수까지', async (t) => {
  const { ART_PER_HOUR, claimArt } = await import('../functions/lib/sourcebookArt.js');
  const env = { DB: fakeD1({ seed: false }) };
  const now = Date.UTC(2026, 11, 19);
  for (let i = 0; i < ART_PER_HOUR; i++) assert.equal(await claimArt(env, A, now + i), true);
  assert.equal(await claimArt(env, A, now + 1000), false);
  assert.equal(await claimArt(env, 'other@wolko.org', now + 1000), true);
  assert.equal(await claimArt(env, A, now + 3601 * 1000), true);
});

test('HTML 책 표지 그림 글: 책 내용·청소년 사역·글자 없음, 바라는 느낌과 색', async () => {
  const { buildCoverPrompt } = await import('../functions/lib/sourcebookArt.js');
  const p = buildCoverPrompt({ title: '앞으로 나아가라', subtitle: '들은 복음을 전하고', lessons: ['1과', '2과'], wish: '새벽 햇살', colors: { main: '#0F4C5C', accent: 'red;x', paper: '#F8F4EC' } });
  assert.match(p, /youth-ministry/);
  assert.match(p, /"앞으로 나아가라" \(들은 복음을 전하고\)/);
  assert.match(p, /1과 \/ 2과/);
  assert.match(p, /Direction from the editor: 새벽 햇살/);
  assert.match(p, /#0F4C5C/);
  assert.match(p, /accent of #2E8B57/); // 이상한 색 값은 기본값으로
  assert.match(p, /Strictly no text/);
  assert.doesNotMatch(buildCoverPrompt({ title: 'x' }), /Direction from the editor/);
});
