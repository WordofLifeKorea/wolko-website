const test = require('node:test');
const assert = require('node:assert');
const M = require('../src/lib/manuscript');

const BOOKS = ['마태복음', '요한복음'];
const lesson = {
  no: 1, unit: '1단원', title: '첫째 과', six: true, tube: 3, show: [],
  passage: ['마태복음', 28, '16-20'], also: [['요한복음', 3, '16'], ['마태복음', 5, '1-3']],
  q_mh: ['질문 하나', '질문 둘'], zz: { a: 1 },
  t: { med: '묵상', words: [['낱말', '뜻']], goal_el: '목표' },
};

test('parseRef: 성경 이름 장:절 을 읽고 모르는 이름은 버린다', () => {
  assert.deepStrictEqual(M.parseRef('요한복음 3:16', BOOKS), ['요한복음', 3, '16']);
  assert.deepStrictEqual(M.parseRef(' 마태복음 28:16–20 ', BOOKS), ['마태복음', 28, '16-20']);
  assert.deepStrictEqual(M.parseRef('마태복음 5장 1~3절', BOOKS), ['마태복음', 5, '1-3']);
  assert.deepStrictEqual(M.parseRef('마태복음 5:1-3, 7', BOOKS), ['마태복음', 5, '1-3,7']);
  assert.strictEqual(M.parseRef('요한 3:16', BOOKS), null);
  assert.strictEqual(M.parseRef('요한복음', BOOKS), null);
  assert.strictEqual(M.refText(['마태복음', 28, '16-20']), '마태복음 28:16–20');
});

test('lessonFields: 글 칸만, 묶음 차례로, 교사용은 t 아래 경로', () => {
  const f = M.lessonFields(lesson, BOOKS);
  const keys = f.map(x => x.key);
  for (const hidden of ['no', 'six', 'tube', 'show']) assert.ok(!keys.includes(hidden), hidden);
  assert.deepStrictEqual(f.find(x => x.key === 'passage'), { key: 'passage', path: ['passage'], label: '본문 구절', group: '공통', kind: 'ref', value: lesson.passage, hint: null });
  assert.strictEqual(f.find(x => x.key === 'also').kind, 'refs');
  assert.strictEqual(f.find(x => x.key === 'q_mh').group, '중고등용');
  assert.deepStrictEqual(f.find(x => x.key === 'words').path, ['t', 'words']);
  assert.strictEqual(f.find(x => x.key === 'words').kind, 'pairs');
  assert.strictEqual(f.find(x => x.key === 'zz').kind, 'raw');
  const groups = f.map(x => x.group);
  const order = groups.map(g => Math.max(0, M.GROUPS.indexOf(g)));
  assert.deepStrictEqual(order, [...order].sort((a, b) => a - b), '묶음 차례');
});

test('setField: 꼴을 지키며 바꾸고 원래 과는 건드리지 않는다', () => {
  const r = M.setField(lesson, ['title'], '새 제목', BOOKS);
  assert.strictEqual(r.lesson.title, '새 제목');
  assert.strictEqual(lesson.title, '첫째 과');
  assert.deepStrictEqual(M.setField(lesson, ['passage'], '요한복음 21:15', BOOKS).lesson.passage, ['요한복음', 21, '15']);
  assert.match(M.setField(lesson, ['passage'], '요한 3:16', BOOKS).error, /구절을 읽지 못했어요/);
  assert.deepStrictEqual(M.setField(lesson, ['also'], ['마태복음 1:1', '요한복음 1:1-5'], BOOKS).lesson.also, [['마태복음', 1, '1'], ['요한복음', 1, '1-5']]);
  assert.ok(M.setField(lesson, ['also'], ['마태복음 1:1'], BOOKS).error, '구절 수');
  assert.ok(M.setField(lesson, ['q_mh'], ['하나'], BOOKS).error, '글 수');
  assert.deepStrictEqual(M.setField(lesson, ['q_mh'], ['a', 'b'], BOOKS).lesson.q_mh, ['a', 'b']);
  assert.deepStrictEqual(M.setField(lesson, ['t', 'words'], [['가', '나']], BOOKS).lesson.t.words, [['가', '나']]);
  assert.ok(M.setField(lesson, ['t', 'words'], [['가']], BOOKS).error, '짝');
  assert.strictEqual(M.setField(lesson, ['t', 'med'], '새 묵상', BOOKS).lesson.t.med, '새 묵상');
  for (const bad of [['no'], ['six'], ['zz'], ['nope'], ['t'], ['x', 'med'], ['t', 'med', 'x'], []]) {
    const r2 = M.setField(lesson, bad, '값', BOOKS);
    assert.ok(r2.error, JSON.stringify(bad));
  }
  assert.ok(M.setField(lesson, ['title'], 3, BOOKS).error, '글 아님');
});

test('chaptersUsed·editionOf', () => {
  const ch = M.chaptersUsed([lesson], BOOKS).map(x => x.join(' ')).sort();
  assert.deepStrictEqual(ch, ['마태복음 28', '마태복음 5', '요한복음 3']);
  assert.strictEqual(M.editionOf('놓치고 있는 한 조각 교사용'), 't');
  assert.strictEqual(M.editionOf('초등용 (인쇄소용)'), 'el');
  assert.strictEqual(M.editionOf('중고등용'), 'mh');
  assert.strictEqual(M.editionOf('표지'), null);
});

test('locate: 미리보기에서 누른 글 → 원고 칸 (빈칸·번호·띄어쓰기가 달라도)', () => {
  const B = ['마태복음'];
  const ls = [
    { no: 1, title: '놓치고 있는 한 조각', fills: ['예수님은 {모든} 민족을 제자로 삼으라고 하셨어요'], q_mh: ['너는 누구니?', '친구를 위해 기도해 본 적 있나요?'], passage: ['마태복음', 28, '16-20'], t: { words: [['제자', '배우는 사람']] } },
    { no: 2, title: '나를 따라오라', q_mh: ['너는 누구니?'] },
  ].map(l => ({ fields: M.lessonFields(l, B) }));
  const at = (text, prefer) => { const r = M.locate(ls, text, prefer); return r && `${r.index}:${ls[r.index].fields[r.fi].key}:${r.j ?? ''}:${r.k ?? ''}`; };
  assert.strictEqual(at('나를 따라오라'), '1:title::');
  assert.strictEqual(at('예수님은 ______ 민족을 제자로 삼으라고 하셨어요'), '0:fills:0:');
  assert.strictEqual(at('예수님은 모든 민족을 제자로 삼으라고 하셨어요'), '0:fills:0:');
  assert.strictEqual(at('2  친구를 위해 기도해 본 적 있나요?'), '0:q_mh:1:');
  assert.strictEqual(at('기도해 본 적'), '0:q_mh:1:');
  assert.strictEqual(at('마태복음 28:16–20'), '0:passage::');
  assert.strictEqual(at('배우는 사람'), '0:words:0:1');
  // 같은 글이 두 과에 있으면 누른 쪽의 과
  assert.strictEqual(at('너는 누구니?', 1), '1:q_mh:0:');
  assert.strictEqual(at('너는 누구니?', 0), '0:q_mh:0:');
  assert.strictEqual(at('전혀 다른 글'), null);
  assert.strictEqual(at('가'), null);
});
