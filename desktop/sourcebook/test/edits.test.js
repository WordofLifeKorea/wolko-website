'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { patchFn, commentFn, applyCommentFn, findBlock } = require('../src/lib/edits');
const { trimProject } = require('../src/lib/shelf');

const book = () => ({
  id: 'b1', stage: 'translating', log: [],
  sections: [{ id: 's1', title: '하나', blocks: [
    { id: 'p1', type: 'paragraph', src: 'One', ko: '하나', status: 'translated' },
    { id: 'p2', type: 'paragraph', src: 'Two', ko: '둘', status: 'translated' },
  ] }],
});

test('patchFn: 화면이 본 글(base)이 그대로면 고친 글을 넣는다', () => {
  const p = book(); const conflicts = [];
  assert.notEqual(patchFn({ blocks: [{ id: 'p1', base: '하나', ko: '하나요', status: 'approved' }] }, conflicts)(p), false);
  assert.equal(findBlock(p, 'p1').ko, '하나요');
  assert.equal(findBlock(p, 'p1').status, 'approved');
  assert.deepEqual(conflicts, []);
});

test('patchFn: 그사이 다른 곳에서 바뀌었으면 덮어쓰지 않고 conflicts 에 모은다', () => {
  const p = book(); const conflicts = [];
  findBlock(p, 'p1').ko = '다른 분 글';
  patchFn({ blocks: [{ id: 'p1', base: '하나', ko: '내 글' }] }, conflicts)(p);
  assert.equal(findBlock(p, 'p1').ko, '다른 분 글');
  assert.deepEqual(conflicts, [{ id: 'p1', mine: '내 글', theirs: '다른 분 글' }]);
  assert.equal((findBlock(p, 'p1').comments || []).length, 0, '화면에서 고친 것은 메모를 남기지 않고 화면에 둘 다 보여 준다');
  // 다시 불려도(409 뒤 다시 얹기) conflicts 가 겹치지 않는다
  patchFn({ blocks: [{ id: 'p1', base: '하나', ko: '내 글' }] }, conflicts)(p);
  assert.equal(conflicts.length, 1);
});

test('patchFn: 같은 글로 이미 바뀌어 있으면 부딪친 것으로 보지 않는다', () => {
  const p = book(); const conflicts = [];
  findBlock(p, 'p1').ko = '내 글';
  patchFn({ blocks: [{ id: 'p1', base: '하나', ko: '내 글' }] }, conflicts)(p);
  assert.deepEqual(conflicts, []);
});

test('patchFn replay: 끊긴 동안 쓴 글이 부딪치면 버리지 않고 그 문단의 메모로 남긴다', () => {
  const p = book();
  findBlock(p, 'p2').ko = '다른 분 글';
  patchFn({ blocks: [{ id: 'p2', base: '둘', ko: '끊긴 동안 쓴 글' }] }, [], { replay: true, now: () => 'T' })(p);
  const b = findBlock(p, 'p2');
  assert.equal(b.ko, '다른 분 글');
  assert.equal(b.comments.length, 1);
  assert.equal(b.comments[0].state, 'open');
  assert.match(b.comments[0].note, /인터넷이 끊긴 동안 쓴 글이에요/);
  assert.match(b.comments[0].note, /끊긴 동안 쓴 글$/);
});

test('patchFn: 제목·책자 정보·책 전체 지시도 고치고, 모두 감수하면 approved', () => {
  const p = book();
  patchFn({
    blocks: [{ id: 'p1', status: 'approved' }, { id: 'p2', status: 'approved' }, { id: 'nope', ko: 'x' }],
    sections: [{ id: 's1', title: '첫째' }], booklet: { title: '책', bogus: 'x' }, instruction: '존댓말',
  })(p);
  assert.equal(p.sections[0].title, '첫째');
  assert.deepEqual(p.booklet, { title: '책' });
  assert.equal(p.instruction, '존댓말');
  assert.equal(p.stage, 'approved');
});

test('commentFn: 같은 메모(id)를 두 번 넣지 않는다', () => {
  const p = book();
  const fn = commentFn({ blockId: 'p1', note: '더 쉽게', cid: 'c1', at: 'T' });
  assert.notEqual(fn(p), false);
  assert.equal(fn(p), false);
  assert.equal(findBlock(p, 'p1').comments.length, 1);
  assert.equal(commentFn({ blockId: 'nope', note: 'x', cid: 'c2', at: 'T' })(p), false);
});

test('applyCommentFn: 안을 만든 뒤 문단이 바뀌지 않았으면 반영하고 기록을 남긴다', () => {
  const p = book();
  const b = findBlock(p, 'p1');
  b.status = 'approved';
  b.comments = [{ id: 'c1', note: '더 쉽게', state: 'proposed', proposal: '하나예요', base: '하나' }];
  const out = {};
  assert.notEqual(applyCommentFn({ blockId: 'p1', commentId: 'c1', at: 'T' }, out)(p), false);
  assert.equal(out.conflict, false);
  assert.equal(b.ko, '하나예요');
  assert.equal(b.status, 'translated');
  assert.equal(b.comments[0].state, 'applied');
  assert.deepEqual(b.history, [{ at: 'T', before: '하나', after: '하나예요', note: '더 쉽게' }]);
  assert.equal(p.log.length, 1);
});

test('applyCommentFn: 그사이 다른 분이 문단을 고쳤으면 덮어쓰지 않고 conflict 를 알린다', () => {
  const p = book();
  const b = findBlock(p, 'p1');
  b.ko = '다른 분 글';
  b.comments = [{ id: 'c1', note: '더 쉽게', state: 'proposed', proposal: '하나예요', base: '하나' }];
  const out = {};
  assert.equal(applyCommentFn({ blockId: 'p1', commentId: 'c1', at: 'T' }, out)(p), false);
  assert.equal(out.conflict, true);
  assert.equal(b.ko, '다른 분 글');
  assert.equal(b.comments[0].state, 'proposed');
  // 고친 안을 사람이 직접 손봐 보낸 글이 이미 들어 있으면 부딪친 것이 아니다
  b.ko = '하나예요';
  assert.notEqual(applyCommentFn({ blockId: 'p1', commentId: 'c1', text: '하나예요', at: 'T' }, out)(p), false);
  assert.equal(out.conflict, false);
});

test('applyCommentFn: base 가 없는 예전 메모는 그대로 반영한다', () => {
  const p = book();
  const b = findBlock(p, 'p1');
  b.comments = [{ id: 'c1', note: 'x', state: 'proposed', proposal: '새 글' }];
  const out = {};
  applyCommentFn({ blockId: 'p1', commentId: 'c1', at: 'T' }, out)(p);
  assert.equal(b.ko, '새 글');
  assert.equal(applyCommentFn({ blockId: 'p1', commentId: 'none', at: 'T' }, out)(p), false);
});

test('trimProject: 문단마다 최근 기록 20개, 작업 기록 300줄만 남긴다', () => {
  const p = book();
  findBlock(p, 'p1').history = Array.from({ length: 50 }, (_, i) => ({ at: String(i) }));
  p.log = Array.from({ length: 1000 }, (_, i) => ({ at: String(i) }));
  trimProject(p);
  assert.equal(findBlock(p, 'p1').history.length, 20);
  assert.equal(findBlock(p, 'p1').history[19].at, '49', '최근 것을 남긴다');
  assert.equal(p.log.length, 300);
  assert.equal(p.log[299].at, '999');
  assert.doesNotThrow(() => trimProject({}));
});

test('patchFn replay: 같은 고침을 두 번 보내도 메모가 겹치지 않고, 끊긴 동안 이어 쓴 글은 앞 메모를 바꾼다', () => {
  const p = book();
  findBlock(p, 'p2').ko = '다른 분 글';
  const first = { blocks: [{ id: 'p2', base: '둘', ko: '초안' }] };
  patchFn(first, [], { replay: true })(p);
  patchFn(first, [], { replay: true })(p); // 응답이 끊겨 다시 보냄
  assert.equal(findBlock(p, 'p2').comments.length, 1);
  patchFn({ blocks: [{ id: 'p2', base: '초안', ko: '초안을 이어 씀' }] }, [], { replay: true })(p);
  const cs = findBlock(p, 'p2').comments;
  assert.equal(cs.length, 1, '이어 쓴 글은 메모 하나로');
  assert.match(cs[0].note, /초안을 이어 씀$/);
  assert.equal(findBlock(p, 'p2').ko, '다른 분 글');
});

test('patchFn: 상태 없이 글만 오면 번역 전 문단은 번역됨으로 (나중 번역이 덮지 않게)', () => {
  const p = book();
  findBlock(p, 'p1').status = 'pending';
  findBlock(p, 'p2').status = 'failed';
  patchFn({ blocks: [{ id: 'p1', base: '하나', ko: '직접 쓴 글' }, { id: 'p2', base: '둘', ko: '  ' }] })(p);
  assert.equal(findBlock(p, 'p1').status, 'translated');
  assert.equal(findBlock(p, 'p2').status, 'failed', '빈 글은 그대로');
  findBlock(p, 'p1').status = 'approved';
  patchFn({ blocks: [{ id: 'p1', base: '직접 쓴 글', ko: '조금 고침' }] })(p);
  assert.equal(findBlock(p, 'p1').status, 'approved', '이미 감수한 문단은 그대로');
});
