'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDraftStore } = require('../src/drafts');
const { applyEdit } = require('../src/core');

function memory() {
  const items = new Map();
  return {
    getItem: key => items.get(key),
    setItem: (key, value) => items.set(key, value),
    removeItem: key => items.delete(key),
  };
}

test('재시작해도 책과 계정이 같은 경우에만 정확한 글의 초안과 편집 기준을 불러온다', () => {
  const storage = memory(), session = createDraftStore(storage);
  const draft = { value: '고친 문장', seen: '처음 문장', ed: '12w-teacher' };
  assert.ok(session.set('Staff@example.com', 'one', 'lesson/title', draft));
  const reopened = createDraftStore(storage);
  assert.deepEqual(reopened.get('staff@example.com', 'one', 'lesson/title'), draft);
  assert.equal(reopened.get('other@example.com', 'one', 'lesson/title'), undefined);
  assert.equal(reopened.get('staff@example.com', 'two', 'lesson/title'), undefined);
  assert.equal(reopened.get('staff@example.com', 'one', 'other/title'), undefined);
  assert.ok(reopened.remove('staff@example.com', 'one', 'lesson/title'));
  assert.deepEqual(createDraftStore(storage).list('staff@example.com', 'one'), []);
});

test('기기에 쓸 수 없는 동안은 저장 여부를 표시하고, 실패한 삭제로 편집 중인 글을 잃지 않는다', () => {
  const storage = memory();
  const session = createDraftStore(storage);
  const draft = { value: '고친 문장', seen: '원문' };
  storage.setItem = storage.removeItem = () => { throw new Error('quota'); };
  assert.equal(session.set('staff@example.com', 'one', 'title', draft), false);
  assert.equal(session.isStored('staff@example.com', 'one'), false);
  assert.equal(session.remove('staff@example.com', 'one', 'title'), false);
  assert.deepEqual(session.get('staff@example.com', 'one', 'title'), draft);
});

test('다시 연 초안은 마지막으로 본 글과 비교하고, 충돌에서 고른 뒤 새로 들어온 수정도 보호한다', () => {
  const storage = memory(), one = createDraftStore(storage);
  const draft = { value: '내 글', seen: '처음' };
  one.set('staff@example.com', 'book', 'title', draft);
  const restored = createDraftStore(storage).get('staff@example.com', 'book', 'title');
  const info = { units: [{ key: 'title', t: '처음', html: '처음' }] };
  const latest = text => ({ finished: { html: true, ref: 'book' }, manuscript: { ids: { title: text } } });
  const first = applyEdit(latest('동료 글'), info, 0, restored.value, { seen: restored.seen });
  assert.equal(first.conflict.theirs, '동료 글');
  const second = applyEdit(latest('다음 수정'), info, 0, restored.value, { seen: first.conflict.theirs });
  assert.equal(second.conflict.theirs, '다음 수정');
});
