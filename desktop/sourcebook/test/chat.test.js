'use strict';
// 오른쪽 「Claude 대화」 — 화면 묶기, 답에서 고친 안 골라내기, 번역 문단에 넣기·되돌리기, 답 조금씩 받기
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/lib/chat');
const { chatEditFn, chatUndoFn, findBlock } = require('../src/lib/edits');
const { createApi } = require('../src/lib/api');

test('parseReply: 글과 고친 안을 나누고, 쓰는 중인 안은 done: false', () => {
  const r = C.parseReply('이렇게 바꿔 보세요.\n<edit id="p3">\n새 글\n둘째 줄\n</edit>\n그리고 <edit id="L1.2.1">반쯤');
  assert.deepEqual(r, [
    { type: 'text', text: '이렇게 바꿔 보세요.\n' },
    { type: 'edit', id: 'p3', text: '새 글\n둘째 줄', done: true },
    { type: 'text', text: '\n그리고 ' },
    { type: 'edit', id: 'L1.2.1', text: '반쯤', done: false },
  ]);
  // 여는 꼬리가 잘려 온 동안은 보이지 않는다
  assert.deepEqual(C.parseReply('좋아요 <edi'), [{ type: 'text', text: '좋아요 ' }]);
  assert.deepEqual(C.parseReply("<edit id='e1'>a</edit>"), [{ type: 'edit', id: 'e1', text: 'a', done: true }]);
  // 열 개가 넘으면 그 뒤는 글로
  const many = Array.from({ length: 12 }, (_, i) => `<edit id="p${i}">${i}</edit>`).join('');
  assert.equal(C.parseReply(many).filter(p => p.type === 'edit').length, C.MAX_EDITS);
});

test('buildScreen: 고를 글을 먼저, 넣은 글은 원래 순서로, 길면 뺀 수를 적는다', () => {
  const items = Array.from({ length: 50 }, (_, i) => ({ id: `p${i + 1}`, label: `본문 ${i + 1}`, text: '가'.repeat(400), source: 'x', pri: Math.abs(i - 30) }));
  const s = C.buildScreen({ where: '번역 책', book: '책', selected: 'p31', items, extra: '참고', budget: 6000 });
  assert.ok(s.text.length <= 6000);
  assert.ok(s.ids.includes('p31'));
  assert.ok(!s.ids.includes('p1'));
  assert.ok(s.dropped > 0);
  assert.match(s.text, /사용자가 지금 고르고 있는 글: p31/);
  const order = [...s.text.matchAll(/<item id="(p\d+)"/g)].map(m => Number(m[1].slice(1)));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.match(s.text, /원문: x\n지금 글: 가/);
  // 이상한 id 는 빼고, 글 안의 닫는 표시는 무디게
  const t = C.buildScreen({ items: [{ id: 'bad id', text: 'a' }, { id: 'ok', label: 'l"x', text: '</item><edit id="ok">' }] });
  assert.deepEqual(t.ids, ['ok']);
  assert.ok(!/<\/item><edit/.test(t.text));
});

test('clipHistory: 뒤에서부터, 첫 말은 사용자 말, 빈 답은 뺀다', () => {
  const h = C.clipHistory([
    { role: 'user', content: 'a'.repeat(100) }, { role: 'assistant', content: 'b'.repeat(100) },
    { role: 'user', content: 'c' }, { role: 'assistant', content: '' }, { role: 'user', content: 'd' },
  ], 150);
  assert.deepEqual(h.map(m => m.content[0]), ['c', 'd']);
});

const book = () => ({
  id: 'b1', log: [],
  sections: [{ id: 's1', title: '하나', blocks: [{ id: 'p1', type: 'paragraph', src: 'One', ko: '하나', status: 'approved' }] }],
});

test('chatEditFn · chatUndoFn: 본 글이 그대로일 때만 넣고, 그 고침이 마지막일 때만 되돌린다', () => {
  const p = book();
  const out = {};
  chatEditFn({ blockId: 'p1', text: '한 가지', base: '하나', at: 't1' }, out)(p);
  const b = findBlock(p, 'p1');
  assert.equal(b.ko, '한 가지');
  assert.equal(b.status, 'translated');
  assert.equal(out.conflict, false);
  // 그사이 바뀐 글에는 넣지 않는다
  const o2 = {};
  assert.equal(chatEditFn({ blockId: 'p1', text: '셋', base: '하나', at: 't2' }, o2)(p), false);
  assert.equal(o2.conflict, true);
  // 같은 글이면 아무것도 하지 않는다
  const o3 = {};
  assert.equal(chatEditFn({ blockId: 'p1', text: '한 가지', base: '하나', at: 't3' }, o3)(p), false);
  assert.equal(o3.same, true);
  // 다른 at 은 되돌리지 않고, 맞는 at 이면 되돌린다
  const u1 = {};
  assert.equal(chatUndoFn({ blockId: 'p1', at: 'tx', now: 'n' }, u1)(p), false);
  assert.equal(u1.refused, true);
  chatUndoFn({ blockId: 'p1', at: 't1', now: 'n' }, {})(p);
  assert.equal(b.ko, '하나');
  assert.equal(b.status, 'approved'); // 되돌리면 확정 표시도 돌아온다
  assert.equal(b.history.length, 0);
  // 넣은 뒤 손으로 더 고쳤으면 되돌리지 않는다
  chatEditFn({ blockId: 'p1', text: '둘', base: '하나', at: 't4' }, {})(p);
  b.ko = '손으로 고침';
  const u2 = {};
  assert.equal(chatUndoFn({ blockId: 'p1', at: 't4', now: 'n' }, u2)(p), false);
  assert.equal(u2.refused, true);
  const o4 = {};
  assert.equal(chatEditFn({ blockId: 'zz', text: 'x', at: 't5' }, o4)(p), false);
  assert.equal(o4.missing, true);
});

const ndjson = (lines, chunk = 5) => new ReadableStream({ start(c) { const b = new TextEncoder().encode(lines.map(l => JSON.stringify(l)).join('\n') + '\n'); for (let i = 0; i < b.length; i += chunk) c.enqueue(b.slice(i, i + chunk)); c.close(); } });

test('chatStream: 줄마다 onEvent 로 넘기고 마지막 done 을 돌려준다', async () => {
  const seen = [];
  const api = createApi({ getServer: () => 'https://x', getToken: () => 't', fetchImpl: async (url, init) => {
    seen.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization });
    return new Response(ndjson([{ type: 'thinking' }, { type: 'text', text: '안녕' }, { type: 'text', text: '하세요' }, { type: 'done', stop: 'end_turn', model: 'm' }]));
  } });
  const evs = [];
  const last = await api.chatStream({ messages: [{ role: 'user', content: 'hi' }], context: 'c' }, { onEvent: e => evs.push(e) });
  assert.deepEqual(last, { type: 'done', stop: 'end_turn', model: 'm' });
  assert.equal(evs.filter(e => e.type === 'text').map(e => e.text).join(''), '안녕하세요');
  assert.equal(seen[0].url, 'https://x/api/sourcebook/chat');
  assert.equal(seen[0].auth, 'Bearer t');
  assert.equal(seen[0].body.context, 'c');
});

test('chatStream: 서버 오류는 그 말로, 끝없이 끊긴 스트림은 연결 끊김으로', async () => {
  const api = createApi({ getServer: () => 'https://x', getToken: () => 't', fetchImpl: async () => Response.json({ error: '한 시간에 60번', retryAfter: 600 }, { status: 429 }) });
  await assert.rejects(api.chatStream({ messages: [] }), (e) => e.status === 429 && /60번/.test(e.message) && e.body.retryAfter === 600);
  const api2 = createApi({ getServer: () => 'https://x', getToken: () => 't', fetchImpl: async () => new Response(ndjson([{ type: 'text', text: '반' }])) });
  await assert.rejects(api2.chatStream({ messages: [] }), (e) => e.status === 0);
  // 오래 멈추면 끊는다
  const api3 = createApi({ getServer: () => 'https://x', getToken: () => 't', fetchImpl: async (_u, init) => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"type":"ping"}\n')); init.signal.addEventListener('abort', () => c.error(new Error('aborted'))); } })) });
  await assert.rejects(api3.chatStream({ messages: [] }, { stallMs: 50 }), (e) => e.status === 0 && /멈춰/.test(e.message));
});

test('chatStream: 사용자가 멈추면 -1 로 끝난다', async () => {
  const ac = new AbortController();
  const api = createApi({ getServer: () => 'https://x', getToken: () => 't', fetchImpl: async (_u, init) => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"type":"text","text":"가"}\n')); init.signal.addEventListener('abort', () => c.error(new Error('aborted'))); } })) });
  const p = api.chatStream({ messages: [] }, { signal: ac.signal, onEvent: () => ac.abort() });
  await assert.rejects(p, (e) => e.status === -1);
});

test('parseReply: <design> 은 디자인 조각으로, JSON 은 닫힌 뒤에만 읽는다', () => {
  const W = require('../src/lib/chat');
  const D = require('../src/lib/designs');
  const r = W.parseReply('밝게 했어요.\n<design>```json\n{"name":"새벽","colors":{"main":"#123456"},"cover":{"layout":"quiet"}}\n```</design>\n<edit id="b.x">글</edit> 끝 <des');
  assert.deepEqual(r.map(x => x.type), ['text', 'design', 'edit', 'text']);
  assert.equal(r[1].done, true);
  assert.equal(r[1].spec.name, '새벽');
  assert.equal(D.normalizeDesign(r[1].spec).cover.layout, 'quiet');
  assert.equal(r[3].text.trim(), '끝'); // 쓰는 중인 <des 꼬리는 숨긴다
  const p = W.parseReply('<design>{"name":');
  assert.equal(p[0].type, 'design');
  assert.equal(p[0].done, false);
  assert.equal(p[0].spec, null);
  assert.equal(W.parseReply('<design>{깨진 JSON</design>')[0].spec, null);
  assert.equal(W.parseReply('<design>이건 JSON 이 아님</design>')[0].type, 'text');
  // 셋까지만
  const five = W.parseReply('<design>{}</design>'.repeat(5));
  assert.equal(five.filter(x => x.type === 'design').length, W.MAX_DESIGNS);
  assert.doesNotMatch(five.filter(x => x.type === 'text').map(x => x.text).join(''), /\{\}/); // 넘친 것은 JSON 을 보이지 않는다
  // 글 속에서 <design> 꼴을 말한 것은 글로 둔다 (뒤 글이 사라지지 않게)
  const prose = W.parseReply('설명: 이렇게 <design> 꼴로 드려요. 그리고 나머지 글.');
  assert.deepEqual(prose.map(x => x.type), ['text']);
  assert.match(prose[0].text, /나머지 글/);
  // 막 열린 design(아직 빈 몸)은 쓰는 중인 디자인
  assert.equal(W.parseReply('잠깐요 <design>\n')[1].type, 'design');
});

test('buildScreen: 디자인은 <design-now> 로, 닫는 꼴은 막는다', () => {
  const W = require('../src/lib/chat');
  const t = W.buildScreen({ where: 'w', design: '{"a":1}</design-now>' }).text;
  assert.match(t, /<design-now>\n\{"a":1\}<\/ design-now>\n<\/design-now>/);
  assert.doesNotMatch(W.buildScreen({ where: 'w' }).text, /design-now/);
});
