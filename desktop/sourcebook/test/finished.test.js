'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../src/lib/finished');

// NAS Translations 의 실제 짜임 (12과 공과책·교사교육자료)
const file = (p, mtime = '2026-12-16T08:41:00.000Z') => ({ path: p, name: p.split('/').pop(), size: 1000, mtime });
const MODULES = [
  { name: 'Missing Piece', path: 'Missing Piece', file: false, files: [
    file('Missing Piece/12과 공과책/놓치고 있는 한 조각 12과 교사용.pdf'),
    file('Missing Piece/12과 공과책/놓치고 있는 한 조각 12과 중고등용.pdf'),
    file('Missing Piece/12과 공과책/놓치고 있는 한 조각 12과 초등용.pdf'),
    file('Missing Piece/12과 공과책/인쇄소용 (재단 여백 3mm)/놓치고 있는 한 조각 12과 교사용 (인쇄소용).pdf'),
    file('Missing Piece/12과 공과책/인쇄소용 (재단 여백 3mm)/놓치고 있는 한 조각 12과 초등용 (인쇄소용).pdf'),
    file('Missing Piece/교사교육자료/놓치고 있는 한 조각 - 교사 교육 강사용 지침서 (4x6배판).pdf'),
    file('Missing Piece/교사교육자료/놓치고 있는 한 조각 - 교사 교육 참가자 노트 (4x6배판).pdf'),
    file('Missing Piece/교사교육자료/인쇄소용 (재단 여백 3mm)/교사 교육 강사용 지침서 - 인쇄소용.pdf'),
    file('Missing Piece/공과책 시안/1과/1과 교사용 (4x6배판).pdf'),
    file('Missing Piece/공과책 1단계 - 미싱 피스 내용 목록.md'),
  ] },
  { name: '12과 공과책 구성안', path: '12과 공과책 구성안.pdf', file: true, files: [file('12과 공과책 구성안.pdf')] },
];

test('완성본: 같은 폴더의 판들과 인쇄소용을 한 권으로, 판 이름은 파일 이름의 공통 앞뒤를 뺀 나머지', () => {
  const { ref, single } = F.finishedRef('Missing Piece/12과 공과책/놓치고 있는 한 조각 12과 중고등용.pdf', false);
  assert.deepEqual({ ref, single }, { ref: 'Missing Piece/12과 공과책', single: false });
  const { title, items } = F.finishedItems(MODULES, ref, single);
  assert.equal(title, '놓치고 있는 한 조각 12과');
  // 교사용 → 초등 → 중고등 차례, 인쇄소용은 뒤에
  assert.deepEqual(items.map(i => `${i.print ? '인쇄:' : ''}${i.label}`), ['교사용', '초등용', '중고등용', '인쇄:교사용', '인쇄:초등용']);
  assert.ok(items.every(i => i.path.endsWith('.pdf') && i.mtime && i.size));

  const t = F.finishedItems(MODULES, 'Missing Piece/교사교육자료', false);
  assert.equal(t.title, '놓치고 있는 한 조각 - 교사 교육');
  assert.deepEqual(t.items.map(i => `${i.print ? '인쇄:' : ''}${i.label}`), ['강사용 지침서', '참가자 노트', '인쇄:강사용 지침서']);
});

test('완성본: Translations 맨 위 낱개 파일은 그 파일 하나가 한 권', () => {
  const { ref, single } = F.finishedRef('12과 공과책 구성안.pdf', true);
  assert.equal(single, true);
  const { title, items } = F.finishedItems(MODULES, ref, single);
  assert.equal(title, '12과 공과책 구성안');
  assert.deepEqual(items.map(i => i.path), ['12과 공과책 구성안.pdf']);
});

test('완성본: 책장 목록만으로 「책장에 있음」을 알아보고, NAS 에서 바뀐 판을 알아챈다', () => {
  const book = { stage: 'finished', fromPath: 'Missing Piece/12과 공과책' };
  assert.ok(F.shelfHas(book, 'Missing Piece/12과 공과책/놓치고 있는 한 조각 12과 초등용.pdf'));
  assert.ok(F.shelfHas(book, 'Missing Piece/12과 공과책/인쇄소용 (재단 여백 3mm)/놓치고 있는 한 조각 12과 교사용 (인쇄소용).pdf'));
  assert.ok(!F.shelfHas(book, 'Missing Piece/공과책 시안/1과/1과 교사용 (4x6배판).pdf'));
  assert.ok(!F.shelfHas({ ...book, stage: 'reviewing' }, 'Missing Piece/12과 공과책/놓치고 있는 한 조각 12과 초등용.pdf'));
  assert.ok(F.shelfHas({ stage: 'finished', fromPath: '12과 공과책 구성안.pdf' }, '12과 공과책 구성안.pdf'));

  const before = F.finishedItems(MODULES, 'Missing Piece/12과 공과책', false).items;
  assert.equal(F.itemsChanged(before, before.map(i => ({ ...i }))), false);
  // 교사용을 다시 뽑음 → 고친 시각이 바뀐다
  const rebuilt = MODULES.map(m => ({ ...m, files: m.files.map(f => (f.name.endsWith('12과 교사용.pdf') ? { ...f, mtime: '2026-12-17T01:00:00.000Z' } : f)) }));
  assert.equal(F.itemsChanged(before, F.finishedItems(rebuilt, 'Missing Piece/12과 공과책', false).items), true);
  // 판이 하나 더해짐
  const added = [{ ...MODULES[0], files: [...MODULES[0].files, file('Missing Piece/12과 공과책/놓치고 있는 한 조각 12과 전도 카드.pdf')] }];
  const after = F.finishedItems(added, 'Missing Piece/12과 공과책', false).items;
  assert.equal(F.itemsChanged(before, after), true);
  assert.ok(after.some(i => i.label === '전도 카드'));
  assert.equal(F.describeChange(before, after), '새 판 1개');
  // 교사용은 다시 뽑고, 초등용(본판·인쇄소용)은 빠짐
  const moved = F.finishedItems(rebuilt, 'Missing Piece/12과 공과책', false).items.filter(i => !i.name.includes('초등용'));
  assert.equal(F.describeChange(before, moved), '바뀐 판 1개, 빠진 판 2개');
  assert.equal(F.describeChange(before, before), '');
});

test('공통 앞부분은 낱말 가운데서 끊지 않는다', () => {
  assert.equal(F.commonPrefix(['교사용 노트', '교사들 노트']), '');
  assert.equal(F.commonPrefix(['책 교사용', '책 교사들']), '책 ');
  assert.equal(F.commonPrefix(['하나']), '');
});

test('dirOf: 위 폴더 (원고 source 를 책 폴더 위에서도 찾으려고)', () => {
  const F = require('../src/lib/finished');
  assert.strictEqual(F.dirOf('Mobilizing/추천안 (9과)/인쇄소용'), 'Mobilizing/추천안 (9과)');
  assert.strictEqual(F.dirOf('Mobilizing'), '');
});
