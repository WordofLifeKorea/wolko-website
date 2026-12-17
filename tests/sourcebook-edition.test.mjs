import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost as edition } from '../functions/api/sourcebook/edition.js';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';
import { validateEditionRequest, cleanPlan, buildPlanMessage, buildUnitMessage, PLAN_SCHEMA, UNIT_SCHEMA, REVISE_SCHEMA, EDITION_STYLE } from '../functions/lib/sourcebookEditions.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { get: async (k, t) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => { m.set(k, v); } };
}
const SECRET = 'test-secret';
async function envWith() {
  const email = 'staff@wolko.org';
  const env = { ADMIN_PASSWORD: SECRET, ANTHROPIC_API_KEY: 'sk-test', CAMP_KV: kv({ [`hub:account:${email}`]: { email, status: 'approved', role: 'counselor' } }) };
  return { env, token: await createHubSessionToken(SECRET, email, 'counselor') };
}
const req = (token, body) => new Request('https://x/api/sourcebook/edition', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
const blocks = [
  { id: 's1-b1', type: 'heading', text: '놓치고 있는 한 조각' },
  { id: 's1-b2', type: 'paragraph', text: '예수님은 무리를 보시고 불쌍히 여기셨어요.' },
  { id: 's1-b3', type: 'question', text: '누구를 위해 기도하겠어요?' },
];
const reply = (obj) => Response.json({ model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(obj) }] });

test('edition refuses without a portal login', async () => {
  const { env } = await envWith();
  const r = await edition({ env, request: req('bad', { kind: 'lesson', step: 'plan', blocks }) });
  assert.equal(r.status, 401);
});

test('edition validates kind, step, blocks and unit fields', () => {
  assert.match(validateEditionRequest({ kind: 'x', step: 'plan', blocks }), /판 종류/);
  assert.match(validateEditionRequest({ kind: 'lesson', step: 'go', blocks }), /단계/);
  assert.match(validateEditionRequest({ kind: 'lesson', step: 'plan', blocks: [] }), /번역본이 없어요/);
  assert.match(validateEditionRequest({ kind: 'lesson', step: 'plan', blocks: [{ id: '', text: 'a' }] }), /문단 형식/);
  assert.match(validateEditionRequest({ kind: 'lesson', step: 'plan', blocks: [{ id: 'a', text: 'x'.repeat(150001) }] }), /너무 길어요/);
  assert.match(validateEditionRequest({ kind: 'lesson', step: 'unit', blocks }), /세션·과 정보가 없어요/);
  assert.match(validateEditionRequest({ kind: 'lesson', step: 'unit', blocks, unit: { title: 'a' }, index: 2, count: 2 }), /번호/);
  assert.equal(validateEditionRequest({ kind: 'training', step: 'unit', blocks, unit: { title: 'a' }, index: 0, count: 2, outline: ['a', 'b'] }), null);
  assert.equal(validateEditionRequest({ kind: 'lesson', step: 'plan', blocks }), null);
});

test('plan uses the editing style and lesson schema, and drops unknown block ids and empty units', async (t) => {
  const { env, token } = await envWith();
  let sent;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    sent = JSON.parse(init.body);
    return reply({ title: '놓치고 있는 한 조각', lessons: [
      { title: '친구가 보이기 시작한다', step_label: '복음 튜브 ① 기도', goal: '기도한다.', passage_ref: '마태복음 9:35–38', memory_ref: '마태복음 9:38', focus: '기도', block_ids: ['s1-b2', 'zzz'] },
      { title: '  ', step_label: '', goal: '', passage_ref: '', memory_ref: '', focus: '', block_ids: [] },
    ], notes: ['메모'] });
  });
  const r = await edition({ env, request: req(token, { kind: 'lesson', step: 'plan', docTitle: 'The Missing Piece', blocks }) });
  assert.equal(r.status, 200);
  const out = await r.json();
  assert.equal(out.units.length, 1);
  assert.deepEqual(out.units[0].block_ids, ['s1-b2']);
  assert.equal(out.title, '놓치고 있는 한 조각');
  assert.equal(sent.system[0].text, EDITION_STYLE);
  assert.deepEqual(sent.output_config.format.schema, PLAN_SCHEMA.lesson);
  assert.match(sent.messages[0].content, /\[s1-b3\] \(토의 질문\) 누구를 위해/);
  assert.match(sent.messages[0].content, /교회 공과판/);
});

test('unit sends the plan entry, outline and its blocks, and returns the unit as Claude wrote it', async (t) => {
  const { env, token } = await envWith();
  let sent;
  const unit = { title: '기도', goal: 'g', minutes: 12, passage: { ref: '마태복음 9:36', text: '무리를 보시고' }, timeline: [{ minutes: 12, what: '강의' }], parts: [{ kind: 'say', text: '예수님은 먼저 [[보셨습니다]].', ref: '', participant: '' }], notes: [] };
  t.mock.method(globalThis, 'fetch', async (url, init) => { sent = JSON.parse(init.body); return reply(unit); });
  const r = await edition({ env, request: req(token, { kind: 'training', step: 'unit', blocks: blocks.slice(1, 2), unit: { title: '복음 튜브 ① 기도', goal: 'g', minutes: 12, block_ids: ['s1-b2'] }, index: 3, count: 8, outline: ['열기', '무엇인가', '왜', '기도'] }) });
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).unit, unit);
  assert.deepEqual(sent.output_config.format.schema, UNIT_SCHEMA.training);
  assert.match(sent.messages[0].content, /이번에 쓸 세션: 4\/8/);
  assert.match(sent.messages[0].content, /4\. 기도/);
  assert.doesNotMatch(sent.messages[0].content, /block_ids/);
});

test('an empty plan is an error, and a Claude error passes through', async (t) => {
  const { env, token } = await envWith();
  t.mock.method(globalThis, 'fetch', async () => reply({ title: 'x', sessions: [], notes: [] }));
  let r = await edition({ env, request: req(token, { kind: 'training', step: 'plan', blocks }) });
  assert.equal(r.status, 500);
  t.mock.restoreAll();
  t.mock.method(globalThis, 'fetch', async () => new Response('busy', { status: 429, headers: { 'retry-after': '30' } }));
  r = await edition({ env, request: req(token, { kind: 'training', step: 'plan', blocks }) });
  assert.equal(r.status, 429);
  assert.equal((await r.json()).retryAfter, 30);
});

test('schemas are strict objects that structured outputs accept', () => {
  const walk = (s) => {
    if (s.type === 'object') {
      assert.equal(s.additionalProperties, false);
      assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort());
      Object.values(s.properties).forEach(walk);
    }
    if (s.type === 'array') walk(s.items);
  };
  [PLAN_SCHEMA.training, PLAN_SCHEMA.lesson, UNIT_SCHEMA.training, UNIT_SCHEMA.lesson, UNIT_SCHEMA.lecture].forEach(walk);
  assert.deepEqual(cleanPlan('training', null, []), { title: '', units: [], notes: [] });
  assert.match(buildPlanMessage({ kind: 'training', blocks, instruction: '청소년부 교사 대상' }), /청소년부 교사 대상/);
  assert.match(buildUnitMessage({ kind: 'lesson', unit: { title: 't' }, index: 0, count: 1, blocks }), /이번에 쓸 과: 1\/1/);
});

test('revise fixes one edited part with the editing style, and needs a note', async (t) => {
  assert.match(validateEditionRequest({ kind: 'lesson', step: 'revise', part: { text: '글' }, note: ' ' }), /메모/);
  assert.match(validateEditionRequest({ kind: 'lesson', step: 'revise', part: {}, note: '부드럽게' }), /고칠 글/);
  assert.equal(validateEditionRequest({ kind: 'lesson', step: 'revise', part: { text: '' }, note: '부드럽게' }), null);
  const { env, token } = await envWith();
  let sent;
  t.mock.method(globalThis, 'fetch', async (url, init) => { sent = JSON.parse(init.body); return reply({ text: '친구가 [[보이기]] 시작해요.', explanation: '말투를 맞췄어요.' }); });
  const r = await edition({ env, request: req(token, { kind: 'lesson', step: 'revise', docTitle: '미싱피스', part: { where: '2과 · 말씀 · 핵심 문장 1', audience: '학생', text: '친구가 보인다.' }, note: '학생에게 말하듯', blocks: blocks.slice(1, 2) }) });
  assert.equal(r.status, 200);
  const out = await r.json();
  assert.equal(out.text, '친구가 [[보이기]] 시작해요.');
  assert.equal(sent.system[0].text, EDITION_STYLE);
  assert.deepEqual(sent.output_config.format.schema, REVISE_SCHEMA);
  const msg = sent.messages[0].content;
  assert.match(msg, /교회 공과판/);
  assert.match(msg, /2과 · 말씀 · 핵심 문장 1/);
  assert.match(msg, /학생에게 말하듯/);
  assert.match(msg, /\[s1-b2\]/);
  // 나누기·한 세션은 답 길이를 넉넉히
  await edition({ env, request: req(token, { kind: 'lesson', step: 'unit', blocks, unit: { title: 'a' }, index: 0, count: 1 }) });
  assert.equal(sent.max_tokens, 32000);
});

test('새 책 작업 지시문이 시스템 프롬프트에 들어가고, 공과는 12과·네 단계·시간 표기 없이', async () => {
  const { BOOK_BRIEF } = await import('../functions/lib/sourcebookEditions.js');
  assert.ok(EDITION_STYLE.startsWith(BOOK_BRIEF));
  for (const w of ['시니어 편집 디자이너', '12과(약 3개월)', '열기 → 말씀 → 함께 이야기하기 → 다음 걸음', '질문별 예상 답변', '120+믿음=생명', '복음 튜브', '시리즈 이름']) assert.ok(EDITION_STYLE.includes(w), w);
  assert.doesNotMatch(EDITION_STYLE, /Gemini|API 키/);
  const msg = buildUnitMessage({ kind: 'lesson', unit: { title: 't' }, index: 0, count: 12, blocks: [{ id: 'a', type: 'paragraph', text: 'x' }] });
  assert.match(msg, /minutes 는 모두 0/);
  assert.doesNotMatch(msg, /45분|7분|30분 반/);
  assert.match(buildPlanMessage({ kind: 'lesson', blocks: [{ id: 'a', type: 'paragraph', text: 'x' }] }), /12과\(약 3개월\)를 기본/);
  // 짜임새·시간 규칙은 교회 공과판 것 — 트레이닝판은 그 판의 세션·진행표 지시를 따른다고 적혀 있다
  assert.match(BOOK_BRIEF, /교회 공과판의 짜임새입니다\. 코어 트레이닝판과 4주 강의안은 세션·진행표/);
  assert.match(buildUnitMessage({ kind: 'training', unit: { title: 't' }, index: 0, count: 4, blocks: [{ id: 'a', type: 'paragraph', text: 'x' }] }), /timeline/);
});

test('공과는 초등용 칸(el)을 함께 쓰고, 4주 강의안은 앱이 나눈 주를 한 시간 강의로 쓴다', () => {
  const el = UNIT_SCHEMA.lesson.properties.el;
  assert.deepEqual(Object.keys(el.properties), ['open', 'points', 'questions', 'challenge', 'commitment']);
  assert.ok(UNIT_SCHEMA.lesson.required.includes('el'));
  const blocks = [{ id: 'a', type: 'paragraph', text: 'x' }];
  const lessonMsg = buildUnitMessage({ kind: 'lesson', unit: { title: 't' }, index: 0, count: 12, blocks });
  assert.match(lessonMsg, /초등용과 중고등용은 쪽 번호가 같아/);
  assert.match(lessonMsg, /중고등부\(중1~고3\) 눈높이/);
  // 4주 강의안: 나누기는 받지 않고(앱이 공과판에서 한다), 한 주는 트레이닝판 모양으로
  assert.match(validateEditionRequest({ kind: 'lecture', step: 'plan', blocks }), /공과판의 과를 묶어/);
  assert.equal(validateEditionRequest({ kind: 'lecture', step: 'unit', blocks, unit: { title: '1주' }, index: 0, count: 4 }), null);
  assert.equal(UNIT_SCHEMA.lecture, UNIT_SCHEMA.training);
  const msg = buildUnitMessage({ kind: 'lecture', unit: { title: '1주', lessons: '1과 「a」' }, index: 0, count: 4, outline: ['1주', '2주', '3주', '4주'], blocks });
  assert.match(msg, /이번에 쓸 주: 1\/4/);
  assert.match(msg, /합이 60/);
  assert.match(msg, /lessons: 1과 「a」/);
  // 이미 쓴 공과 요점(written)·묶인 과(focus)는 600자에서 자르지 않는다
  const written = `${'가'.repeat(1000)}끝1\n${'나'.repeat(1000)}끝2`;
  const long = buildUnitMessage({ kind: 'lecture', unit: { title: '1주', written, focus: 'f'.repeat(1400), goal: 'g'.repeat(900) }, index: 0, count: 4, blocks });
  assert.ok(long.includes(written), 'written 전부');
  assert.ok(long.includes('f'.repeat(1400)));
  assert.ok(!long.includes('g'.repeat(601)), '다른 칸은 600자');
  // 가장 큰 강의 주(목표 600·focus 1500·written 2600·lessons 600)도 받는다. 공과는 여전히 4000자
  const big = { title: '1~3과', minutes: 60, lessons: 'l'.repeat(600), goal: 'g'.repeat(600), focus: 'f'.repeat(1500), written: 'w'.repeat(2600), lesson_from: 1, lesson_to: 3 };
  assert.equal(validateEditionRequest({ kind: 'lecture', step: 'unit', blocks, unit: big, index: 0, count: 4 }), null);
  assert.match(validateEditionRequest({ kind: 'lesson', step: 'unit', blocks, unit: big, index: 0, count: 4 }), /너무 길어요/);
});
