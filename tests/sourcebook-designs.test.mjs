// WOLKO Publisher 「디자인 만들기」 (functions/api/sourcebook/designs*) — 내장 SQLite 로 D1 을 흉내 내고 Claude 답은 가짜로
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fakeD1 } from './helpers/campteam-fakes.mjs';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';
import { onRequestGet as listGet, onRequestPost as makePost } from '../functions/api/sourcebook/designs/index.js';
import { onRequestDelete as designDelete } from '../functions/api/sourcebook/designs/[id].js';
import { normalizeDesign, contrast, DESIGN_SCHEMA, MAKE_PER_HOUR, bookDesignSummary, CHOICES as SERVER_CHOICES, PAPER } from '../functions/lib/sourcebookDesigns.js';
import { summarize } from '../functions/lib/sourcebookBooks.js';
import { NEW_BOOK_BRIEF } from '../functions/lib/sourcebookBrief.js';

const require = createRequire(import.meta.url);
const appDesigns = require('../desktop/sourcebook/src/lib/designs.js');

const SECRET = 'test-secret';
const A = 'staff@wolko.org', B = 'helper@wolko.org';
function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { get: async (k, t) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => { m.set(k, v); } };
}
function setup(extra = {}) {
  const env = {
    DB: fakeD1({ seed: false }), ADMIN_PASSWORD: SECRET, ANTHROPIC_API_KEY: 'sk-test',
    CAMP_KV: kv({ [`hub:account:${A}`]: { email: A, status: 'approved', role: 'counselor', name: '김스태프' }, [`hub:account:${B}`]: { email: B, status: 'approved', role: 'counselor', name: '이도움' } }),
    ...extra,
  };
  return env;
}
async function call(fn, env, email, { method = 'GET', path = '/api/sourcebook/designs', body, params = {} } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (email) headers.Authorization = `Bearer ${await createHubSessionToken(SECRET, email, 'counselor')}`;
  const r = await fn({ env, request: new Request(`https://x${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), params });
  return { status: r.status, body: await r.json() };
}
const draft = (name, main, extra = {}) => ({
  name, mood: `${name} 느낌`, colors: { main, accent: '#f2b134', paper: '#fbf6ea', ink: '#1d2b30' },
  cover: { layout: 'block', tone: 'paper', align: 'top' }, type: { title: 'serif', body: 'sans' }, heading: 'rule', box: 'outline', corner: 'square', ...extra,
});
function claudeReplies(t, data, seen = []) {
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    seen.push({ url, body: JSON.parse(init.body), headers: init.headers });
    return Response.json({ model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(data) }] });
  });
  return seen;
}

test('로그인하지 않으면 디자인을 보거나 만들 수 없다', async () => {
  const env = setup();
  assert.equal((await call(listGet, env, null)).status, 401);
  assert.equal((await call(makePost, env, null, { method: 'POST', body: { title: '책' } })).status, 401);
  assert.equal((await call(designDelete, env, null, { method: 'DELETE', params: { id: 'abc' } })).status, 401);
});

test('디자인 만들기: 서버 키로 Claude 에게 시안 셋을 받아 걸러서 모두 저장하고, 팀원 목록에 새것부터 보인다', async (t) => {
  const env = setup();
  const seen = claudeReplies(t, {
    a: draft('새벽 들판', '#3d6838'),
    b: draft('<script>x</script>', 'red;}</style><script>alert(1)</script>', { cover: { layout: 'url(x)', tone: 'neon', align: 'middle' }, heading: 'nope' }),
    c: draft('늦가을 편지', '#ffe066', { colors: { main: '#ffe066', accent: '#ffffff', paper: '#333333', ink: '#999999' } }),
  });
  const r = await call(makePost, env, A, { method: 'POST', body: { bookId: 'mabc-1a2b3c', title: '놓치고 있는 한 조각', subtitle: '친구', series: '임시 시리즈', outline: ['기도', '복음'], sample: '예수께서…', hint: '따뜻한 가을' } });
  assert.equal(r.status, 201);
  assert.equal(r.body.designs.length, 3);
  const [a, b, c] = r.body.designs;
  assert.equal(new Set(r.body.designs.map(d => d.batch)).size, 1);
  assert.equal(a.name, '새벽 들판');
  assert.equal(a.createdName, '김스태프');
  assert.equal(a.bookTitle, '놓치고 있는 한 조각');
  // 이상한 값은 정해진 낱말·색으로 바뀌고, 이름의 꺾쇠는 빠진다
  assert.doesNotMatch(b.name, /[<>]/);
  assert.match(b.colors.main, /^#[0-9a-f]{6}$/);
  assert.equal(b.cover.layout, 'poster');
  assert.equal(b.cover.tone, 'color');
  assert.equal(b.cover.align, 'bottom');
  assert.equal('motif' in b.cover, false);
  assert.equal(b.heading, 'band');
  // 읽을 수 없는 색은 고친다: 흰 글자가 주색 위에서, 본문 글자가 바탕 위에서 읽혀야 한다
  assert.ok(contrast(c.colors.main, '#ffffff') >= 4.5, c.colors.main);
  assert.ok(contrast(c.colors.ink, c.colors.paper) >= 7, `${c.colors.ink} on ${c.colors.paper}`);
  // 새 책 작업 지시문: 바탕은 크림 고정, 본문 Pretendard(고딕) 하나, 테두리 상자(outline)는 위아래 선으로
  for (const d of r.body.designs) { assert.equal(d.colors.paper, '#f8f4ec'); assert.equal(d.type.body, 'sans'); }
  assert.equal(a.box, 'rule');
  // 키는 서버 비밀값에서만, 용어집 없이 디자인 지침과 스키마로
  const req = seen[0];
  assert.equal(req.headers['x-api-key'], 'sk-test');
  assert.equal(req.body.model, 'claude-opus-5-5');
  assert.equal(req.body.output_config.effort, 'medium');
  assert.deepEqual(req.body.output_config.format.schema, DESIGN_SCHEMA);
  assert.equal(req.body.system.length, 1);
  // 지침 맨 앞은 사용자가 정해 준 새 책 작업 지시문 그대로, 그 뒤에 시안 일
  assert.ok(req.body.system[0].text.startsWith(NEW_BOOK_BRIEF));
  assert.match(req.body.system[0].text, /\[이번 일: 디자인 시안\]/);
  assert.match(req.body.system[0].text, /크림 #F8F4EC/);
  assert.match(req.body.messages[0].content, /원하는 느낌: 따뜻한 가을/);
  assert.doesNotMatch(req.body.messages[0].content, /임시 시리즈|시리즈:/, '시리즈 이름은 정해지지 않아 보내지 않는다');
  // 바탕색·본문 글꼴은 고르지 않는다
  assert.equal(DESIGN_SCHEMA.properties.a.properties.colors.properties.paper, undefined);
  assert.equal(DESIGN_SCHEMA.properties.a.properties.type.properties.body, undefined);
  // 팀원 목록
  const list = await call(listGet, env, B);
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.designs.map(d => d.name), [a.name, b.name, c.name]);
});

test('다시 만들면 앞의 시안은 그대로 남고, 새 시안이 앞에 오며 이미 있는 디자인과 겹치지 말라고 함께 보낸다', async (t) => {
  const env = setup();
  const seen = claudeReplies(t, { a: draft('하나', '#123456'), b: draft('둘', '#654321'), c: draft('셋', '#224466') });
  await call(makePost, env, A, { method: 'POST', body: { title: '책' } });
  await call(makePost, env, A, { method: 'POST', body: { title: '책', current: draft('지금 디자인', '#0f4c5c') } });
  const list = await call(listGet, env, A);
  assert.equal(list.body.designs.length, 6);
  assert.equal(new Set(list.body.designs.map(d => d.batch)).size, 2);
  const msg = seen[1].body.messages[0].content;
  assert.match(msg, /이미 팀이 만든 디자인/);
  assert.match(msg, /지금 디자인: 주색 #0f4c5c/);
  assert.match(msg, /하나: 주색 #123456/);
});

test('한 사람이 한 시간에 만들 수 있는 횟수를 넘으면 429', async (t) => {
  const env = setup();
  claudeReplies(t, { a: draft('하나', '#123456'), b: draft('둘', '#654321'), c: draft('셋', '#224466') });
  for (let i = 0; i < MAKE_PER_HOUR; i++) assert.equal((await call(makePost, env, A, { method: 'POST', body: { title: '책' } })).status, 201);
  const r = await call(makePost, env, A, { method: 'POST', body: { title: '책' } });
  assert.equal(r.status, 429);
  // 다른 사람은 만들 수 있다
  assert.equal((await call(makePost, env, B, { method: 'POST', body: { title: '책' } })).status, 201);
});

test('한꺼번에 여러 번 보내도 한 시간 횟수를 넘지 않는다 (Claude 를 부르기 전에 센다)', async (t) => {
  const env = setup();
  // Claude 답이 늦게 와야 요청들이 실제로 겹친다
  const seen = [];
  const data = { a: draft('하나', '#123456'), b: draft('둘', '#654321'), c: draft('셋', '#224466') };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    seen.push(JSON.parse(init.body));
    await new Promise(r => setTimeout(r, 30));
    return Response.json({ model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(data) }] });
  });
  const all = await Promise.all(Array.from({ length: MAKE_PER_HOUR + 4 }, () => call(makePost, env, A, { method: 'POST', body: { title: '책' } })));
  assert.equal(all.filter(r => r.status === 201).length, MAKE_PER_HOUR);
  assert.equal(all.filter(r => r.status === 429).length, 4);
  assert.equal(seen.length, MAKE_PER_HOUR);
});

test('실패한 시도도 횟수에 들고, 오류 말은 디자인에 맞게', async (t) => {
  const env = setup();
  t.mock.method(globalThis, 'fetch', async () => new Response('busy', { status: 500 }));
  let r;
  for (let i = 0; i < MAKE_PER_HOUR; i++) {
    r = await call(makePost, env, A, { method: 'POST', body: { title: '책' } });
    assert.equal(r.status, 500);
  }
  assert.match(r.body.error, /^Claude 서버 오류/);
  assert.equal((await call(makePost, env, A, { method: 'POST', body: { title: '책' } })).status, 429);
});

test('잘못된 요청·Claude 오류는 저장하지 않는다', async (t) => {
  const env = setup();
  assert.equal((await call(makePost, env, A, { method: 'POST', body: { title: '' } })).status, 400);
  assert.equal((await call(makePost, env, A, { method: 'POST', body: { title: '책', bookId: '../x' } })).status, 400);
  claudeReplies(t, { a: draft('하나', '#123456') });
  const r = await call(makePost, env, A, { method: 'POST', body: { title: '책' } });
  assert.equal(r.status, 500);
  assert.equal((await call(listGet, env, A)).body.designs.length, 0);
});

test('지우기: 목록에서 빠지고, 두 번 지우면 404', async (t) => {
  const env = setup();
  claudeReplies(t, { a: draft('하나', '#123456'), b: draft('둘', '#654321'), c: draft('셋', '#224466') });
  const made = await call(makePost, env, A, { method: 'POST', body: { title: '책' } });
  const id = made.body.designs[1].id;
  assert.equal((await call(designDelete, env, B, { method: 'DELETE', params: { id } })).status, 200);
  assert.deepEqual((await call(listGet, env, A)).body.designs.map(d => d.name), ['하나', '셋']);
  assert.equal((await call(designDelete, env, B, { method: 'DELETE', params: { id } })).status, 404);
  assert.equal((await call(designDelete, env, B, { method: 'DELETE', params: { id: '../x' } })).status, 400);
});

test('책장 요약: 디자인을 입힌 책만 표지용 디자인 요약을 갖는다', () => {
  const base = { id: 'x', sections: [] };
  assert.equal(summarize({ ...base, booklet: { theme: 'dawn' } }).design, undefined);
  assert.equal(summarize({ ...base, booklet: { theme: 'd-abc', design: null } }).design, undefined);
  const s = summarize({ ...base, booklet: { theme: 'd-abc', design: draft('하나', '#123456') } });
  assert.equal(s.theme, 'd-abc');
  assert.equal(s.design.cover.layout, 'block');
  assert.equal(s.design.mood, undefined);
  assert.equal(bookDesignSummary({ theme: 'wave', design: draft('x', '#123456') }), null);
});

test('서버와 프로그램의 거르는 규칙이 같다', () => {
  const inputs = [
    draft('하나', '#123456'),
    draft('밝은 주색', '#ffe066', { colors: { main: '#ffe066', accent: '#fff', paper: '#333', ink: '#aaa' } }),
    { name: 'x'.repeat(50), colors: { main: 'blue' }, cover: { layout: 'band', motif: 'waves', align: 'bottom' }, type: { title: 'sans-light', body: 'serif' }, heading: 'tab', box: 'rule', corner: 'round', id: 'd-ok' },
    { id: 'BAD ID', mood: '\u0000줄\n바꿈' },
    // 예전(0.2.18 까지) 표지 낱말 — 두 쪽이 같은 새 짜임으로 옮긴다
    ...['solid', 'light', 'split', 'frame', 'band'].flatMap(layout => ['top', 'center', 'bottom'].map(align => ({ cover: { layout, motif: 'circles', align } }))),
    { cover: { layout: 'numeral', tone: 'paper', align: 'top' } }, { cover: { layout: 'constructor', tone: 'toString' } },
    { name: '예전 테두리', colors: { main: '#0f4c5c', accent: '#f2b134', paper: '#dff0ff', ink: '#1d2b30' }, type: { title: 'serif', body: 'serif' }, box: 'outline', corner: 'square' },
    null, [], 'str',
  ];
  for (const x of inputs) assert.deepEqual(normalizeDesign(x), appDesigns.normalizeDesign(x));
  assert.deepEqual(SERVER_CHOICES, appDesigns.CHOICES);
  assert.equal(PAPER, appDesigns.PAPER);
  // Claude 에게 주는 틀(스키마)의 고를 값도 프로그램 값과 같아야 한다
  const one = DESIGN_SCHEMA.properties.a.properties;
  assert.deepEqual(appDesigns.CHOICES, {
    layout: one.cover.properties.layout.enum,
    tone: one.cover.properties.tone.enum,
    align: one.cover.properties.align.enum,
    title: one.type.properties.title.enum,
    body: SERVER_CHOICES.body, // 본문 글꼴은 고르지 않는다(스키마에 없음)
    heading: one.heading.enum,
    box: one.box.enum,
    corner: one.corner.enum,
  });
});
