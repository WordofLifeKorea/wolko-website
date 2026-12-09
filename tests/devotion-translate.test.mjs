// 모임 기록 한/영 — 한쪽을 고치면 다른 쪽을 자동 번역 (functions/lib/devotionTranslate.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { planTranslation, translateFields, applyAutoTranslation, TR_FIELDS, DEVOTION_TR_TIMEOUT_MS } from '../functions/lib/devotionTranslate.js';

const sse = text => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text } })}\n\n`)); c.close(); } }), { status: 200 });
/** 받은 칸마다 앞에 표시를 붙여 돌려주는 가짜 번역기 — 요청은 sent 에 쌓인다 */
function fakeClaude(prefix = 'EN:') {
  const sent = [];
  const fetchImpl = async (url, init) => { const body = JSON.parse(init.body); sent.push(body); const fields = JSON.parse(body.messages[0].content).fields; return sse(JSON.stringify(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, prefix + v])))); };
  return { sent, fetchImpl };
}
const env = { ANTHROPIC_API_KEY: 'k' };

test('칸 목록과 시간 제한', () => {
  assert.deepEqual(TR_FIELDS, ['title', 'speaker', 'verseRef', 'verseText', 'body', 'notes', 'meeting']);
  assert.equal(DEVOTION_TR_TIMEOUT_MS, 20000);
});

test('planTranslation: 올리기 — 한쪽만 쓴 칸은 다른 쪽으로', () => {
  const p = planTranslation(null, { title: '제목', notes: '## 광고\n- a', body: '', en: { title: '', notes: '', body: 'Hello' } });
  assert.deepEqual(p.toEn.sort(), ['notes', 'title']);
  assert.deepEqual(p.toKo, ['body']);
  assert.deepEqual(planTranslation(null, { title: '제목', en: null }).toEn, ['title'], '영어판이 아예 없어도');
});

test('planTranslation: 고치기 — 한쪽만 바뀐 칸만, 둘 다 바뀐 칸은 그대로, 한쪽 비우면 다른 쪽도', () => {
  const prev = { title: 'A', notes: 'N', body: 'B', en: { title: 'a', notes: 'n', body: 'b' } };
  const p = planTranslation(prev, { title: 'A2', notes: 'N2', body: '', en: { title: 'a', notes: 'n2', body: 'b' } });
  assert.deepEqual(p.toEn, ['title']);
  assert.deepEqual(p.toKo, []);
  assert.deepEqual(p.clearEn, ['body']);
  assert.deepEqual(p.clearKo, []);
});

test('planTranslation: 아무것도 안 바뀌어도 trPending 칸은 다시 번역', () => {
  const prev = { notes: 'N', en: { notes: '' }, trPending: { en: ['notes'], ko: [] } };
  assert.deepEqual(planTranslation(prev, { notes: 'N', en: { notes: '' } }).toEn, ['notes']);
});

test('applyAutoTranslation: 성공하면 다른 쪽을 채우고 auto 표식, 요청은 방향마다 한 번', async () => {
  const { sent, fetchImpl } = fakeClaude();
  const out = await applyAutoTranslation(env, null, { date: '2026-12-02', title: '모임', notes: '## 광고\n- a', body: '', en: null }, { fetchImpl });
  assert.equal(out.en.notes, 'EN:## 광고\n- a');
  assert.equal(out.en.title, 'EN:모임');
  assert.deepEqual(out.auto.en.sort(), ['notes', 'title']);
  assert.equal(out.trPending, undefined);
  assert.equal(sent.length, 1);
  assert.match(sent[0].system, /## /, '형식 보존 규칙을 알려 준다');
});

test('applyAutoTranslation: 사람이 고친 칸은 auto 에서 빠지고, 반대쪽은 번역된다', async () => {
  const { fetchImpl } = fakeClaude('KO:');
  const prev = { notes: '광고', en: { notes: 'EN:광고' }, auto: { en: ['notes'], ko: [] } };
  const out = await applyAutoTranslation(env, prev, { notes: '광고', en: { notes: 'Notice fixed' } }, { fetchImpl });
  assert.equal(out.notes, 'KO:Notice fixed');
  assert.deepEqual(out.auto, { en: [], ko: ['notes'] });
});

test('applyAutoTranslation: 둘 다 고치면 쓴 대로, auto 는 빠진다', async () => {
  const prev = { notes: '광고', en: { notes: 'EN:광고' }, auto: { en: ['notes'], ko: [] } };
  const out = await applyAutoTranslation(env, prev, { notes: '광고2', en: { notes: 'Notice 2' } }, { fetchImpl: async () => { throw new Error('부르면 안 된다'); } });
  assert.equal(out.notes, '광고2');
  assert.equal(out.en.notes, 'Notice 2');
  assert.equal(out.auto, undefined);
});

test('applyAutoTranslation: 실패하면 다른 쪽 옛 글을 비우고 trPending', async () => {
  const out = await applyAutoTranslation(env, { notes: 'old', en: { notes: 'old en' } }, { notes: 'new', en: { notes: 'old en' } }, { fetchImpl: async () => { throw new Error('down'); } });
  assert.equal(out.notes, 'new');
  assert.equal(out.en?.notes || '', '');
  assert.deepEqual(out.trPending, { en: ['notes'], ko: [] });
  const noKey = await applyAutoTranslation({}, null, { notes: '광고', en: null });
  assert.deepEqual(noKey.trPending, { en: ['notes'], ko: [] }, '키가 없어도 저장은 하고 나중에 다시');
  assert.equal(noKey.en, null);
});

test('applyAutoTranslation: 한쪽을 비우면 다른 쪽도 비고, 모두 비면 en 은 null', async () => {
  const out = await applyAutoTranslation(env, { notes: 'N', body: 'B', en: { notes: 'n', body: 'b' } }, { notes: 'N', body: '', en: { notes: 'n', body: 'b' } }, { fetchImpl: async () => { throw new Error('x'); } });
  assert.equal(out.en.body, '');
  assert.equal(out.en.notes, 'n');
});

test('translateFields: 키가 없으면 null, 키가 빠진 응답은 null, 용어집 적용', async () => {
  assert.equal(await translateFields({}, { notes: 'a' }, 'en'), null);
  assert.equal(await translateFields(env, { notes: 'a', title: 'b' }, 'en', { fetchImpl: async () => sse('{"notes":"x"}') }), null);
  const got = await translateFields(env, { notes: '한권사님' }, 'en', { fetchImpl: async () => sse('{"notes":"한권사님 thanks"}') });
  assert.deepEqual(got, { notes: 'Mrs. Han thanks' });
  assert.equal(await translateFields(env, { notes: 'a' }, 'en', { fetchImpl: async () => new Response('err', { status: 500 }) }), null, '오류여도 던지지 않는다');
  assert.equal(await translateFields(env, { notes: 'a' }, 'en', { fetchImpl: () => new Promise(() => {}), timeoutMs: 20 }), null, '시간 초과');
});

test('미팅 기록은 따로 번역한다 — 길어서 실패해도 디보션 · 광고 번역은 살아남는다', async () => {
  const { sent, fetchImpl } = fakeClaude();
  const out = await applyAutoTranslation(env, null, { date: '2026-12-09', title: '캘린더 미팅', notes: '## 광고\n- a', meeting: '## 정한 것\n- 여름 캠프', en: null }, { fetchImpl });
  assert.equal(sent.length, 2, '디보션 · 광고 한 번, 미팅 한 번');
  assert.deepEqual(Object.keys(JSON.parse(sent[1].messages[0].content).fields), ['meeting']);
  assert.equal(out.en.meeting, 'EN:## 정한 것\n- 여름 캠프'); assert.equal(out.en.notes, 'EN:## 광고\n- a');
  // 미팅 번역만 실패하면 미팅만 다시 시도할 목록에 남는다
  let n = 0;
  const flaky = async (url, init) => { n++; const f = JSON.parse(JSON.parse(init.body).messages[0].content).fields; if ('meeting' in f) throw new Error('timeout'); return sse(JSON.stringify(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, 'EN:' + v])))); };
  const out2 = await applyAutoTranslation(env, null, { date: '2026-12-09', notes: '## 광고\n- a', meeting: '긴 미팅', en: null }, { fetchImpl: flaky });
  assert.equal(n, 2); assert.equal(out2.en.notes, 'EN:## 광고\n- a'); assert.deepEqual(out2.trPending, { en: ['meeting'], ko: [] });
});
