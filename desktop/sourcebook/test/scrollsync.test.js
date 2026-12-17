// 완성본 편집 화면: 가운데에 보이는 글 → 오른쪽 원고 칸
const test = require('node:test');
const assert = require('node:assert');
const S = require('../src/lib/scrollsync');
const M = require('../src/lib/manuscript');

const fields = [
  { kind: 'text', value: '하나님과 대화하기' },
  { kind: 'ref', value: ['시편', 42, '1'] },
  { kind: 'texts', value: ['기도는 하나님과 나누는 대화입니다. 아무 때나 할 수 있어요.', '말씀을 {날마다} 읽으면 하나님의 마음을 알게 됩니다.'] },
  { kind: 'pairs', value: [['시간이 없다', '시간을 정해 두게 합니다.'], ['졸리다', '아침에 일어나서 바로 읽게 합니다.']] },
  { kind: 'text', value: '네' }, // 너무 짧은 글은 아무 데나 걸리니 뺀다
];

test('norm 은 원고 비교 규칙(manuscript.js)과 같다', () => {
  for (const s of ['가 {나} 「다」 “라” — 마', '시편 42:1–3', '<b>굵게</b>  띄어 쓰기']) assert.strictEqual(S.norm(s), M.norm(s));
});

test('보이는 글에 찍힌 칸을 화면 위에서부터', () => {
  const text = '29 주간 실천 달력 예상 답 졸리다 아침에 일어나서 바로 읽게 합니다. 외울 말씀 하나님이여 … 시편 42:1 말씀을 ____ 읽으면 하나님의 마음을 알게 됩니다.';
  assert.deepStrictEqual(S.visible(fields, text), [3, 1, 2]);
});

test('띄어쓰기·꾸밈이 달라도, 긴 글은 앞 토막만 보여도', () => {
  assert.deepStrictEqual(S.visible(fields, '하나님과   대화하기'), [0]);
  assert.deepStrictEqual(S.visible(fields, '「기도는 하나님과 나누는 대화」입니다. 아무 때나'), [2]);
  assert.deepStrictEqual(S.visible(fields, '시편 42장 1절'), [1]);
});

test('없거나 짧은 글만 있으면 빈 목록', () => {
  assert.deepStrictEqual(S.visible(fields, '네 네 네'), []);
  assert.deepStrictEqual(S.visible(fields, ''), []);
  assert.deepStrictEqual(S.visible(null, '하나님과 대화하기'), []);
});
