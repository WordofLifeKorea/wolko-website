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
