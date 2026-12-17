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

// ── 글 토막 꼴 ─────────────
test('mapOutputs: 이름(인도자용·학생용)과 경로의 과 수로 틀의 HTML 을 고른다', () => {
  const hero = (n) => Array.from({ length: n }, (_, i) => `<div class="hero"><span class="lno">0${i + 1}</span><h1>과 ${i + 1}</h1></div>`).join('');
  const outputs = [
    { name: 'A_l', html: `<title>M</title><body data-foot="M · 인도자용">${hero(9)} 인도자용 학생용 인도자용` },
    { name: 'A_s', html: `<title>M</title><body data-foot="M · 학생용">${hero(9)} 학생용` },
    { name: 'B_l', html: `<title>M</title><body data-foot="M · 인도자용">${hero(12)} 인도자용` },
    { name: 'B_s', html: `<title>M</title><body data-foot="M · 학생용">${hero(12)}` },
  ];
  const items = [{ path: 'Mob/추천안 (9과)/인쇄/추천안 - 인도자용.pdf', label: '인도자용' }, { path: 'Mob/추천안 (9과)/인쇄/추천안 - 학생용.pdf', label: '학생용' }];
  assert.deepStrictEqual(M.mapOutputs(outputs, items).map(x => x.ed), ['A_l', 'A_s']);
  const full = items.map(i => ({ ...i, path: i.path.replace('추천안 (9과)', '전체판 (12과)') }));
  assert.deepStrictEqual(M.mapOutputs(outputs, full).map(x => x.ed), ['B_l', 'B_s']);
  assert.strictEqual(M.lessonCount('A/12과 공과책/x.pdf'), 12);
  assert.deepStrictEqual(M.heroes(outputs[0].html).slice(0, 2), [{ no: '1', title: '과 1', unit: '', fields: [] }, { no: '2', title: '과 2', unit: '', fields: [] }]);
  assert.strictEqual(M.pickOutput([{ name: 'A_l' }, { name: 'A_l_bleed' }], 'A_l', 0).name, 'A_l');
  assert.strictEqual(M.pickOutput([{ name: 'A_l_bleed' }, { name: 'A_s_bleed' }], 'A_l', 3).name, 'A_l_bleed');
  assert.strictEqual(M.pickOutput([{ name: 'A_s' }], 'A_l', 0), null);
});

test('locateUnit: 같은 글이 여럿이면 그 쪽에 보이는 이웃 글로 가린다', () => {
  const units = [
    { f: 'a.py', s: 1, t: '첫째 과 이야기' }, { f: 'a.py', s: 20, t: '목표' }, { f: 'a.py', s: 30, t: '첫째 과의 목표 문장입니다' },
    { f: 'a.py', s: 100, t: '둘째 과 이야기' }, { f: 'a.py', s: 120, t: '목표' }, { f: 'a.py', s: 130, t: '둘째 과의 목표 문장입니다' },
  ];
  assert.strictEqual(M.locateUnit(units, '목표', '둘째 과 이야기 목표 둘째 과의 목표 문장입니다'), 4);
  assert.strictEqual(M.locateUnit(units, '목표', '첫째 과 이야기 목표'), 1);
  assert.strictEqual(M.locateUnit(units, '목표 둘째 과의 목표 문장입니다', ''), 5, '토막을 품은 덩어리');
  assert.strictEqual(M.locateUnit(units, '둘째 과의 목표 문장이에요', ''), 5, '조금 다른 글은 가장 길게 겹치는 것');
  assert.strictEqual(M.locateUnit(units, '전혀 다른 글', ''), -1);
});

test('mapOutputs: 판이 아닌 PDF(표지)는 짝짓지 않고, 판 하나에 PDF 하나', () => {
  const outputs = [
    { name: 'A_l', html: '<title>M</title><body data-foot="M · 인도자용"> 인도자용' },
    { name: 'A_s', html: '<title>M</title><body data-foot="M · 학생용"> 학생용' },
  ];
  const items = [
    { path: 'M/추천안 - 인도자용.pdf', label: '인도자용' },
    { path: 'M/추천안 - 학생용.pdf', label: '학생용' },
    { path: 'M/추천안 - 표지.pdf', label: '표지' },
    { path: 'M/추천안 - 인도자용 (옛판).pdf', label: '인도자용 (옛판)' },
  ];
  const r = M.mapOutputs(outputs, items);
  assert.deepStrictEqual(r.map(x => [x.label, x.ed]), [['인도자용', 'A_l'], ['학생용', 'A_s']]);
});

test('resolveEdits: 자리·원래 글이 맞으면 그 토막, 밀렸으면 하나뿐인 같은 글, 한 토막에 여럿이면 나중 것', () => {
  const units = [{ f: 'a.py', s: 10, t: '하나' }, { f: 'a.py', s: 30, t: '둘' }, { f: 'a.py', s: 50, t: '둘' }, { f: 'b.py', s: 10, t: '하나' }];
  const { at, missed } = M.resolveEdits(units, [
    { f: 'a.py', s: 5, o: '하나', t: '예전 자리' },       // 밀림 → a.py 에 하나뿐인 「하나」
    { f: 'a.py', s: 10, o: '하나', t: '지금 자리' },      // 같은 토막 → 나중 것
    { f: 'a.py', s: 50, o: '둘', t: '둘째 둘' },
    { f: 'a.py', s: 7, o: '둘', t: '두 곳이라 못 고름' }, // 밀렸는데 같은 글이 둘
    { f: 'a.py', s: 99, o: '없음', t: 'x' },
  ]);
  assert.deepStrictEqual([...at.entries()].map(([i, e]) => [i, e.t]).sort(), [[0, '지금 자리'], [2, '둘째 둘']]);
  assert.deepStrictEqual(missed.map(e => e.t), ['두 곳이라 못 고름', 'x']);
});
