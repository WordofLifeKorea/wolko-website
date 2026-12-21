const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer/app.js'), 'utf8').replace(/\r\n/g, '\n');
const region = (start, end) => renderer.slice(renderer.indexOf(start), renderer.indexOf(end, renderer.indexOf(start)));

function editor(storage, save, email = 'editor@example.com', kind = 'text') {
  const fv = {
    id: 'book', ed: 'teacher',
    ms: { editions: ['teacher'], sourceVersion: kind === 'text' ? undefined : 'source-v1', lessons: [{ no: 1, fields: [{ path: ['text'], value: '원문' }] }] },
    drafts: new Map(), pending: new Map(), timers: new Map(), failed: new Map(), recovery: new Map(), known: new Map(),
  };
  const context = vm.createContext({
    fv, myEmail: () => email, isTextMs: () => kind === 'text',
    localStorage: {
      getItem: key => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
    $: () => ({ classList: { toggle() {} } }),
    document: { querySelectorAll: () => [] },
    sb: { manuscript: { save } }, toast() {}, fvRecord() {}, scheduleFvPreview() {},
    errText: err => err.message,
  });
  const api = vm.runInContext([
    region('function fvDraftKey()', "$('#fvRetry').addEventListener"),
    region('const fvBox = ', '/** 함께 보는 분들'),
    region('function finishFvSave(', "document.querySelector('#finView aside').addEventListener('input', (e) => {\n  const el = e.target;\n  fv.typedAt"),
    region('async function fvFlush()', '// ── 되돌리기'),
    '({ rememberFvDrafts, restoreFvDrafts, fvSave, fvSaveUnit, fvReady })',
  ].join('\n'), context);
  return { ...api, fv };
}

function draft(value, seen = '원문') {
  return { f: 'html', s: 1, value, seen, lesson: 0, ed: 'teacher', selection: { unit: { htmlKey: 'l01-title' } } };
}

test('실패한 문장은 책과 사용자별로 보관하고, 다시 열어 같은 HTML 글에 저장한다', async () => {
  const storage = new Map();
  const key = 'u:html:1';
  const first = editor(storage, async () => { throw new Error('연결 끊김'); });
  first.fv.drafts.set(key, draft('내가 고친 문장'));
  await first.fvSaveUnit(key);
  assert.equal(await first.fvReady(), false);
  assert.equal(first.fv.failed.get(key), '연결 끊김');

  const other = editor(storage, async () => assert.fail('다른 계정 초안을 저장하면 안 됨'), 'other@example.com');
  other.restoreFvDrafts();
  assert.equal(other.fv.drafts.size, 0);

  const reopened = editor(storage, async (id, index, target, value) => {
    assert.equal(id, 'book');
    assert.equal(target.htmlKey, 'l01-title');
    assert.equal(target.seen, '원문');
    assert.equal(value, '내가 고친 문장');
    return { ok: true, text: value };
  });
  reopened.restoreFvDrafts();
  assert.equal(reopened.fv.drafts.get(key).value, '내가 고친 문장');
  assert.equal(await reopened.fvReady(), false);
  await reopened.fvSaveUnit(key);
  assert.equal(await reopened.fvReady(), true);
  assert.equal(storage.size, 0);
});

test('먼저 보낸 저장 결과가 그 뒤에 쓴 미저장 초안을 지우지 않는다', async () => {
  let finish;
  const storage = new Map();
  const key = 'u:html:1';
  const first = editor(storage, () => new Promise(resolve => { finish = resolve; }));
  first.fv.drafts.set(key, draft('먼저 쓴 글'));
  const save = first.fvSaveUnit(key);
  await Promise.resolve();
  await Promise.resolve();
  first.fv.drafts.set(key, draft('그 뒤에 쓴 글'));
  first.rememberFvDrafts();
  finish({ ok: true, text: '먼저 쓴 글' });
  await save;
  assert.equal(first.fv.drafts.get(key).value, '그 뒤에 쓴 글');
  const reopened = editor(storage, async () => assert.fail('초안을 열 때 저장하면 안 됨'));
  reopened.restoreFvDrafts();
  assert.equal(reopened.fv.drafts.get(key).seen, '먼저 쓴 글');
  assert.equal(reopened.fv.drafts.get(key).value, '그 뒤에 쓴 글');
});

test('구형 원고에서 같은 글을 다시 쓰더라도 중간에 저장한 답이 마지막 초안을 덮지 않는다', async () => {
  const storage = new Map();
  const responses = [];
  const writes = [];
  const first = editor(storage, (id, lesson, target, value) => {
    writes.push(value);
    return new Promise(resolve => responses.push(() => resolve({ ok: true, fieldValue: value })));
  }, undefined, 'lessons');
  const set = value => first.fv.drafts.set('0:0', { value, base: '원문', path: ['text'], sourceVersion: 'source-v1' });
  set('A');
  const a = first.fvSave(0, 0);
  await Promise.resolve();
  set('B');
  const b = first.fvSave(0, 0);
  set('A');
  const c = first.fvSave(0, 0);
  responses.shift()();
  await a;
  assert.equal(first.fv.drafts.get('0:0').value, 'A');
  responses.shift()();
  await b;
  responses.shift()();
  await c;
  assert.deepEqual(writes, ['A', 'B', 'A']);
  assert.equal(storage.size, 0);
});

test('원고 버전이 바뀌면 구형 초안을 기존 칸에 넣지 않고 복구용으로만 보관한다', async () => {
  const storage = new Map();
  const first = editor(storage, async () => {}, undefined, 'lessons');
  first.fv.drafts.set('0:0', { value: '복구할 글', base: '원문', path: ['text'], sourceVersion: 'source-v1' });
  first.rememberFvDrafts();
  const reopened = editor(storage, async () => assert.fail('다른 버전의 글을 저장하면 안 됨'), undefined, 'lessons');
  reopened.fv.ms.sourceVersion = 'source-v2';
  reopened.restoreFvDrafts();
  assert.equal(reopened.fv.drafts.size, 0);
  assert.equal([...reopened.fv.recovery.values()][0].value, '복구할 글');
  assert.equal(await reopened.fvReady(), false);
});
