const test = require('node:test');
const assert = require('node:assert');
const { edGroups } = require('../src/lib/edgroups');

test('판 이름을 묶음별로 나눈다', () => {
  const g = edGroups(['12과 교사용', '12과 초등용', '12과 중고등용', '4과 교사용', '4과 초등용', '소책자 인도자용', '소책자 학생용']);
  assert.deepStrictEqual(g.map(r => r.key), ['12과', '4과', '소책자']);
  assert.deepStrictEqual(g[0].items.map(x => x.who), ['교사용', '초등용', '중고등용']);
  assert.deepStrictEqual(g[2].items, [{ i: 5, who: '인도자용' }, { i: 6, who: '학생용' }]);
});
test('여러 낱말 묶음 이름·겹친 빈칸도 된다', () => {
  const g = edGroups(['한 시간 공과 교사용', '한 시간  공과 학생용', '추천 분량판 교사용']);
  assert.deepStrictEqual(g.map(r => [r.key, r.items.length]), [['한 시간 공과', 2], ['추천 분량판', 1]]);
});
test('나눌 수 없으면 null', () => {
  assert.strictEqual(edGroups(['교사용', '학생용']), null);
  assert.strictEqual(edGroups(['12과 교사용', '학생용']), null);
  assert.strictEqual(edGroups(['12과 교사용']), null);
  assert.strictEqual(edGroups(['전체판 교사용', '소책자 학생용']), null);
  assert.strictEqual(edGroups(null), null);
});
