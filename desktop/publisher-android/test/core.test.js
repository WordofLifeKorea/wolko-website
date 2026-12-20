'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/core');

const BOOK = JSON.stringify({ format: 'wolko-book/1', title: '시험 책', editions: [
  { id: '12w-teacher', label: '12주 교사용', file: 't.html' }, { id: '12w-youth', label: '12주 중고등용', file: 'y.html' }] });
const page = (ed, extra) => `<!DOCTYPE html><html data-edition="${ed}"><head><link rel="stylesheet" href="style.css"></head><body>
<section class="page"><article class="lesson" data-lesson="1" data-title="첫 과"><h2 data-id="l1-title">첫 과 제목</h2>${extra}
<img src="images/map.png"><p data-id="same">같은 글</p></article></section><script>alert(1)</script></body></html>`;
const FILES = { 't.html': page('12w-teacher', '<p data-id="diff">교사용 글</p>'), 'y.html': page('12w-youth', '<p data-id="diff">학생용 글</p>'), 'style.css': '@font-face{src:url("fonts/Pretendard-Regular.woff2")} .x{background:url(images/bg.png)}' };
const info = () => C.openBook(BOOK, (p) => (p in FILES ? FILES[p] : null));
const project = (ids) => ({ id: 'nas-abc', title: '시험 책', finished: { html: true, ref: 'Mod/시험 책' }, log: [], ...(ids ? { manuscript: { folder: 'html:Mod/시험 책', kind: 'html', ids } } : {}) });

test('책장은 NAS 폴더가 있는 HTML 책만, 제목 차례로', () => {
  const list = C.htmlShelf([{ id: 'a', title: '하', html: true, fromPath: 'M/하' }, { id: 'b', title: '가', html: true, fromPath: 'M/가' }, { id: 'c', title: 'PDF', html: false, fromPath: 'x' }, { id: 'd', title: '내 폴더', html: true, fromPath: '' }]);
  assert.deepEqual(list.map(b => b.id), ['b', 'a']);
});

test('refOf: 이 컴퓨터 폴더로 꽂은 책은 폰에서 열지 않는다', () => {
  assert.equal(C.refOf(project()), 'Mod/시험 책');
  assert.equal(C.refOf({ finished: { html: true, local: true, localDir: '/x', ref: '' } }), '');
  assert.equal(C.refOf({ finished: { html: false, ref: 'a' } }), '');
});

test('책 열기: 스크립트를 빼고 스타일을 넣고, 판마다 다른 글은 열쇠를 따로', () => {
  const i = info();
  assert.equal(i.outputs.length, 2);
  assert.ok(!i.outputs[0].html.includes('<script'));
  assert.ok(i.outputs[0].html.includes('data-from="style.css"'));
  const keys = i.units.map(u => u.key);
  assert.ok(keys.includes('diff') && keys.includes('12w-youth/diff'));
  assert.equal(C.keyMap(i, '12w-youth').get('diff'), '12w-youth/diff');
  assert.deepEqual(C.relRefs(i.outputs[0].html).sort(), ['fonts/Pretendard-Regular.woff2', 'images/bg.png', 'images/map.png']);
  assert.ok(C.isBundledFont('fonts/Pretendard-Regular.woff2') && !C.isBundledFont('fonts/Pretendard-ExtraBold.woff2'));
});

test('글 고치기: 모든 판의 같은 id 에, 원래 글로 돌리면 고친 것을 지운다', () => {
  const i = info();
  const s = C.unitIndex(i, 'same');
  const r = C.applyEdit(project(), i, s, '새 <b>글</b> & 그림', { seen: '같은 글', now: 'T' });
  assert.equal(r.changed, true);
  assert.equal(r.project.manuscript.ids.same, '새 <b>글</b> &amp; 그림');
  assert.equal(r.project.manuscript.folder, 'html:Mod/시험 책');
  assert.equal(r.project.log.length, 1);
  for (const o of i.outputs) assert.ok(C.editionHtml(r.project, i, o.name).includes('새 <b>글</b> &amp; 그림'));
  const back = C.applyEdit(r.project, i, s, '같은 글', { seen: '새 글 & 그림' });
  assert.deepEqual(back.project.manuscript.ids, {});
  assert.equal(C.applyEdit(project(), i, s, '  ', {}).error.includes('빈 글'), true);
});

test('그사이 다른 분이 고쳤으면 충돌, force 면 덮어쓴다, 같은 글로 고쳤으면 그냥 둔다', () => {
  const i = info();
  const s = C.unitIndex(i, 'l1-title');
  const theirs = project({ 'l1-title': '그분 제목' });
  assert.deepEqual(C.applyEdit(theirs, i, s, '내 제목', { seen: '첫 과 제목' }).conflict, { theirs: '그분 제목' });
  assert.equal(C.applyEdit(theirs, i, s, '내 제목', { seen: '첫 과 제목', force: true }).project.manuscript.ids['l1-title'], '내 제목');
  assert.equal(C.applyEdit(theirs, i, s, '그분 제목', { seen: '첫 과 제목' }).changed, false);
});

test('표지 자리표와 NAS 앱 수정본 파일', () => {
  const i = info();
  assert.ok(C.editionHtml(project(), i, '12w-teacher', { coverRel: 'images/cover.png' }).includes(C.COVER_MARK));
  assert.ok(!C.editionHtml(project(), i, '12w-teacher').includes(C.COVER_MARK));
  const files = C.nasFiles(project({ same: '고침' }), i, '지금');
  assert.deepEqual(files.map(f => f.name), ['고친 곳.md', '고친 글.json']);
  assert.ok(files[0].text.includes('Translations/Mod/시험 책'));
});

test('함께 보는 분: 나는 빼고, 고치는 글 열쇠는 데스크톱과 같은 꼴', () => {
  const o = C.othersOn([{ email: 'me@x', name: '나' }, { email: 'a@x', name: '가', editing: 'html:3' }], 'me@x');
  assert.deepEqual(o.seeing, ['가']);
  assert.deepEqual(o.editing.get(C.editingKey(3)), ['가']);
});

test('컴퓨터에서 다른 원고로 고친 책은 폰에서 고치지 않는다', () => {
  const i = info();
  const p = { ...project(), manuscript: { folder: 'html:다른/책', kind: 'html', ids: {} } };
  assert.ok(C.applyEdit(p, i, 0, '새 글', {}).error.includes('컴퓨터'));
  const q = { ...project(), manuscript: { folder: 'Mod/source', edits: [{ x: 1 }] } };
  assert.ok(C.applyEdit(q, i, 0, '새 글', {}).error);
});
