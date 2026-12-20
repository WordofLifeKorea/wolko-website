const test = require('node:test');
const assert = require('node:assert');
const { byOrder, groupRank } = require('../src/lib/bookorder');
const H = require('../src/lib/htmlbook');

test('훈련 순서 → 제목, 순서 없는 책은 뒤', () => {
  const l = [{ title: '교사 교육' }, { title: '한걸음 더', order: 4 }, { title: '모빌라이즈', order: 2 }, { title: '나의 이야기', order: 3 }, { title: '놓치고 있는 한 조각', order: 1 }, { title: '가나다' }];
  assert.deepStrictEqual(l.sort(byOrder).map(b => b.title), ['놓치고 있는 한 조각', '모빌라이즈', '나의 이야기', '한걸음 더', '가나다', '교사 교육']);
  assert.strictEqual(groupRank([{ order: 3 }, { order: 2 }, {}]), 2);
  assert.strictEqual(groupRank([{}]), Infinity);
});
test('book.json order 읽기·바뀜 알기', () => {
  const j = (o) => JSON.stringify({ format: H.FORMAT, title: 'T', order: o, editions: [{ id: '12w-teacher', file: 'a.html' }] });
  assert.strictEqual(H.parseBook(j(2)).order, 2);
  assert.strictEqual(H.parseBook(j('2')).order, 0);
  assert.strictEqual(H.parseBook(j(-1)).order, 0);
  const book = H.parseBook(j(2));
  const p = { title: 'T', titleKo: 'T', booklet: { title: 'T' }, finished: { editions: book.editions.map(e => e.label) } };
  assert.strictEqual(H.bookFacts(book, p).order, 2);
  p.finished.order = 2;
  assert.strictEqual(H.bookFacts(book, p), null);
});
test('book.json originalTitle', () => {
  const j = (o) => JSON.stringify({ format: H.FORMAT, title: 'T', originalTitle: o, editions: [{ id: '12w-teacher', file: 'a.html' }] });
  assert.strictEqual(H.parseBook(j(' Missing Piece ')).originalTitle, 'Missing Piece');
  assert.strictEqual(H.parseBook(j(3)).originalTitle, '');
  const book = H.parseBook(j('Missing Piece'));
  const p = { title: 'T', titleKo: 'T', booklet: { title: 'T' }, finished: { editions: book.editions.map(e => e.label) } };
  assert.strictEqual(H.bookFacts(book, p).originalTitle, 'Missing Piece');
  p.finished.originalTitle = 'Missing Piece';
  assert.strictEqual(H.bookFacts(book, p), null);
});
