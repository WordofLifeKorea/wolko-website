'use strict';
// 리소스 개발 프로젝트가 NAS 에 올리는 책 폴더(12주·4주 × 교사용·초등용·중고등용)와, 앱에서 고친 원고를 NAS 「앱 수정본」에 쓰는 글
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const F = require('../src/lib/finished');
const M = require('../src/lib/manuscript');
const EN = require('../src/lib/editednas');
const pybuild = require('../src/lib/pybuild');

const file = (p) => ({ path: p, name: p.split('/').pop(), size: 1000, mtime: '2026-12-17T07:00:00.000Z' });
const BOOK = 'Accelerate/앞으로 나아가라';
const SIX = ['4주 중고등용', '12주 초등용', '4주 교사용', '12주 교사용', '4주 초등용', '12주 중고등용'];

test('NAS 책 폴더: 여섯 판은 12주 → 4주, 교사용 → 초등용 → 중고등용 차례로, 제목은 공통 앞부분', () => {
  const mods = [{ name: 'Accelerate', path: 'Accelerate', files: [
    ...SIX.map(l => file(`${BOOK}/앞으로 나아가라 - ${l}.pdf`)),
    file(`${BOOK}/인쇄소용 (재단 여백 3mm)/앞으로 나아가라 - 12주 교사용 (인쇄소용).pdf`),
  ] }];
  const { title, items } = F.finishedItems(mods, BOOK, false);
  assert.equal(title, '앞으로 나아가라');
  assert.deepEqual(items.map(i => i.label), ['12주 교사용', '12주 초등용', '12주 중고등용', '4주 교사용', '4주 초등용', '4주 중고등용', '12주 교사용']);
  assert.equal(items[6].print, true);
  assert.equal(F.period('12주 교사용'), 12);
  assert.equal(F.period('교사용'), 0);
});

test('mapOutputs: 틀이 쓴 HTML 이름이 판 이름 그대로면 그것과 짝짓는다', () => {
  const items = ['12주 교사용', '4주 교사용', '12주 초등용'].map(l => ({ path: `${BOOK}/앞으로 나아가라 - ${l}.pdf`, label: l }));
  // 머리말만으로는 헷갈리게 (모두 「교사용」이 여러 번)
  const outputs = ['4주 교사용', '12주 초등용', '12주 교사용'].map(n => ({ name: n, html: `<title>앞으로 나아가라</title> 교사용 교사용 초등용 ${n}` }));
  assert.deepEqual(M.mapOutputs(outputs, items).map(e => [e.label, e.ed]), [['12주 교사용', '12주 교사용'], ['4주 교사용', '4주 교사용'], ['12주 초등용', '12주 초등용']]);
});

test('앱 수정본: 글 토막 꼴은 고친 곳 목록과 고친 원고 파일, 못 얹은 고침도 적는다', () => {
  const units = [{ f: 'content_12.py', s: 10, e: 20, t: '하나님은 사랑이십니다', line: 3 }, { f: 'content_12.py', s: 40, e: 50, t: '그대로', line: 5 }];
  const edits = [{ f: 'content_12.py', s: 10, o: '하나님은 사랑이십니다', t: '하나님은 사랑이세요' }, { f: 'content_4.py', s: 1, o: '없어진 글', t: '새 글' }];
  const files = EN.textFiles({ title: '앞으로 나아가라', folder: BOOK, when: '오늘', units, edits, applied: { 'content_12.py': 'L = ["하나님은 사랑이세요"]' } });
  assert.deepEqual(files.map(f => f.name), ['고친 곳.md', 'source/content_12.py']);
  const md = files[0].text;
  assert.ok(md.includes('## 고친 곳 1개'));
  assert.ok(md.includes('source/content_12.py 3째 줄') && md.includes('「하나님은 사랑이십니다」') && md.includes('「하나님은 사랑이세요」'));
  assert.ok(md.includes('자리를 못 찾은 고침 1개') && md.includes('「없어진 글」'));
  const none = EN.textFiles({ title: 't', folder: BOOK, when: '오늘', units, edits: [], applied: {} });
  assert.deepEqual(none.map(f => f.name), ['고친 곳.md']);
  assert.ok(none[0].text.includes('고친 곳이 없어요'));
});

test('앱 수정본: 12과 꼴은 칸마다 견준 고친 곳과 고친 원고 전체(json)', () => {
  const orig = [{ no: 1, title: '처음', t: { med: '묵상' } }, { no: 2, title: '둘째', passage: ['요한복음', 3, '16'] }];
  const now = [{ no: 1, title: '처음 걸음', t: { med: '묵상' } }, { no: 2, title: '둘째', passage: ['요한복음', 3, '16-17'] }];
  const files = EN.lessonFiles({ title: 't', folder: BOOK, when: '오늘', orig, now, books: ['요한복음'] });
  assert.deepEqual(files.map(f => f.name), ['고친 곳.md', 'source/고친 원고.json']);
  assert.ok(files[0].text.includes('## 고친 곳 2개'));
  assert.ok(files[0].text.includes('1과 · 과 제목 (공통)') && files[0].text.includes('「처음 걸음」'));
  assert.ok(files[0].text.includes('요한복음 3:16–17'));
  assert.deepEqual(JSON.parse(files[1].text), now);
  assert.ok(EN.lessonFiles({ title: 't', folder: BOOK, when: '오늘', orig, now: orig, books: [] })[0].text.includes('고친 곳이 없어요'));
});

test('applyEdits: 고친 토막을 얹은 원고 파일 글 (고친 파일만, NAS 원고 파일은 그대로)', { timeout: 120000 }, async () => {
  const fs = require('fs');
  const TEXT = path.join(__dirname, 'fixtures', 'mini-text');
  const units = await pybuild.readUnits(TEXT);
  const a = units.find(u => u.t === '첫째 만남');
  const before = fs.readFileSync(path.join(TEXT, a.f), 'utf8');
  const out = await pybuild.applyEdits(TEXT, [{ f: a.f, s: a.s, o: a.t, t: '첫 만남 "고침"' }]);
  assert.deepEqual(Object.keys(out), [a.f]);
  assert.ok(out[a.f].includes('첫 만남'));
  assert.ok(!out[a.f].includes('첫째 만남'));
  assert.equal(fs.readFileSync(path.join(TEXT, a.f), 'utf8'), before);
  assert.deepEqual(await pybuild.applyEdits(TEXT, []), {});
});
