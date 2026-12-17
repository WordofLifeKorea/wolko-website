'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/lib/editions');
const { buildEditionHtml, rich } = require('../src/lib/editionBooklet');
const sample = require('./sample-project');
const S = require('./sample-editions');

function built() {
  const p = sample();
  const ed = E.applyPlan(p, 'training', S.trainingPlan, '2026-12-16T00:00:00.000Z');
  E.applyUnit(p, 'training', ed.plannedAt, 0, S.trainingUnit);
  const le = E.applyPlan(p, 'lesson', S.lessonPlan, '2026-12-16T00:00:01.000Z');
  E.applyUnit(p, 'lesson', le.plannedAt, 0, S.lessonUnit);
  return p;
}

test('번역을 마친 문단만 보내고, 길면 줄인다', () => {
  const p = sample();
  assert.ok(E.isFullyTranslated(p));
  p.sections[1].blocks[1].status = 'pending';
  assert.equal(E.isFullyTranslated(p), false);
  assert.equal(E.translatedBlocks(p).length, 13);
  // 일부러 비운 문단은 엮기를 막지 않고, 보내는 글에서만 빠진다 (책장 숫자와 같은 기준)
  const q = sample();
  q.sections[0].blocks[2].ko = '';
  assert.ok(E.isFullyTranslated(q));
  assert.equal(E.translatedBlocks(q).length, 13);
  const many = Array.from({ length: 200 }, (_, i) => ({ id: `b${i}`, type: 'paragraph', text: '가'.repeat(2000) }));
  const fitted = E.fit(many, 140000);
  assert.equal(fitted.length, 200);
  assert.ok(fitted.reduce((n, b) => n + b.text.length + b.id.length, 0) <= 140000);
  // 고른 문단이 없으면 책 전체를 보낸다
  assert.equal(E.unitBlocks(sample(), ['zzz']).length, 14);
  assert.deepEqual(E.unitBlocks(sample(), ['s1-b4', 's1-b2']).map(b => b.id), ['s1-b4', 's1-b2']);
});

test('나누기를 넣고, 같은 나누기에만 세션을 채운다', () => {
  const p = sample();
  const ed = E.applyPlan(p, 'training', S.trainingPlan, 't1');
  assert.equal(ed.units.length, 2);
  assert.deepEqual(E.progress(ed), { total: 2, built: 0, failed: 0 });
  assert.deepEqual(E.outline(ed), ['친구가 보이기 시작한다', '복음을 소식으로 전하기']);
  assert.equal(E.unitRequest(ed, 0).block_ids, undefined);
  assert.equal(E.applyUnit(p, 'training', 'other', 0, S.trainingUnit), false);
  assert.ok(E.applyUnit(p, 'training', 't1', 0, S.trainingUnit));
  assert.ok(E.failUnit(p, 'training', 't1', 1, '서버 오류'));
  assert.deepEqual(E.progress(p.editions.training), { total: 2, built: 1, failed: 1 });
  // 다시 나누면 지시(hint)는 남고 세션은 새로
  p.editions.training.hint = '세션을 3개로';
  E.applyPlan(p, 'training', S.trainingPlan, 't2');
  assert.equal(p.editions.training.hint, '세션을 3개로');
  assert.equal(E.progress(p.editions.training).built, 0);
});

test('빠진 칸은 빈 글로 채우고, 모르는 종류는 강의로 본다', () => {
  const u = E.normalizeUnit('training', { title: 'a', parts: [{ kind: 'weird', text: 'x' }], timeline: [{ minutes: '5', what: 'y' }] });
  assert.equal(u.parts[0].kind, 'say');
  assert.equal(u.timeline[0].minutes, 5);
  // 진행 안내에 붙어 온 ▸ 는 떼어 책자에 두 번 찍히지 않게
  assert.equal(E.normalizeUnit('training', { parts: [{ kind: 'cue', text: '▸ 본문을 읽는다.' }] }).parts[0].text, '본문을 읽는다.');
  assert.deepEqual(u.passage, { ref: '', text: '' });
  const l = E.normalizeUnit('lesson', {});
  assert.equal(l.challenge.kind, 'lines');
  assert.deepEqual(l.word.points, []);
});

test('한 곳 고치기: 그사이 바뀌었으면 덮지 않고, 되돌리기는 그 뒤 고침이 없을 때만', () => {
  const p = built();
  const at = p.editions.lesson.plannedAt;
  const path = 'word.points.0.text';
  const before = E.getPath(p.editions.lesson.units[0].body, path);
  assert.deepEqual(E.editPart(p, { kind: 'lesson', plannedAt: at, index: 0, path, text: '예수님은 친구를 [[보셨어요]].', base: '다른 글' }), { conflict: true, theirs: before });
  assert.deepEqual(E.editPart(p, { kind: 'lesson', plannedAt: at, index: 0, path, text: '예수님은 친구를 [[보셨어요]].', base: before }), { ok: true });
  assert.equal(E.getPath(p.editions.lesson.units[0].body, path), '예수님은 친구를 [[보셨어요]].');
  assert.deepEqual(E.editPart(p, { kind: 'lesson', plannedAt: at, index: 0, path: 'word.points.9.text', text: 'x' }), { missing: true });
  assert.deepEqual(E.editPart(p, { kind: 'lesson', plannedAt: at, index: 0, path: 'word', text: 'x' }), { missing: true });
  assert.deepEqual(E.editPart(p, { kind: 'lesson', plannedAt: at, index: 0, path: '__proto__.x', text: 'x' }), { missing: true });
  // 되돌리기
  assert.equal(E.undoUnit(p, { kind: 'lesson', plannedAt: at, index: 0 }).ok, true);
  assert.equal(E.getPath(p.editions.lesson.units[0].body, path), before);
  assert.equal(E.undoUnit(p, { kind: 'lesson', plannedAt: at, index: 0 }).none, true);
  // 다시 쓰기 뒤 손으로 고치면 다시 쓰기는 되돌리지 않는다
  E.applyUnit(p, 'lesson', at, 0, { ...S.lessonUnit, title: '새 제목' });
  E.editPart(p, { kind: 'lesson', plannedAt: at, index: 0, path: 'goal', text: '새 목표', base: S.lessonUnit.goal });
  assert.equal(E.undoUnit(p, { kind: 'lesson', plannedAt: at, index: 0 }).ok, true); // 목표 고침
  assert.equal(E.undoUnit(p, { kind: 'lesson', plannedAt: at, index: 0 }).ok, true); // 다시 쓰기
  assert.equal(p.editions.lesson.units[0].body.title, S.lessonUnit.title);
  // 다시 쓴 기록은 뒤 본문을 통째로 두지 않고 지문만 둔다. 다시 쓴 뒤 바뀐 본문이면 되돌리지 않는다
  E.applyUnit(p, 'lesson', at, 0, { ...S.lessonUnit, title: '또 새 제목' });
  const h = p.editions.lesson.units[0].history.at(-1);
  assert.equal(h.path, '*');
  assert.equal(h.after, undefined);
  assert.match(h.afterSig, /^\d+:[0-9a-f]+$/);
  p.editions.lesson.units[0].body.title = '몰래 바뀐 제목';
  assert.equal(E.undoUnit(p, { kind: 'lesson', plannedAt: at, index: 0 }).refused, true);
});

test('빈칸: 강사·교사용은 정답, 참가자·학생용은 빈칸', () => {
  assert.deepEqual(E.splitBlanks('예수님은 [[보셨어요]].'), [{ blank: false, text: '예수님은 ' }, { blank: true, text: '보셨어요' }, { blank: false, text: '.' }]);
  assert.equal(E.stripBlanks('[[기도]]는 <힘>'), '기도는 <힘>');
  assert.match(rich('[[기도]]해요', 'answer'), /<span class="ans">기도<\/span>해요/);
  assert.match(rich('[[기도]]해요', 'blank'), /<span class="blank" style="--w:[\d.]+em"><\/span>해요/);
  assert.equal(rich('<b>', 'plain'), '&lt;b&gt;');
  // 여러 줄에 걸친 굵게(서약문 같은 것)도 별표가 찍히지 않는다
  assert.equal(rich('**나는 리더입니다.\n멈추지 않겠습니다!**', 'plain'), '<strong>나는 리더입니다.</strong><br><strong>멈추지 않겠습니다!</strong>');
});

test('네 가지 책과 초대 카드 HTML', () => {
  const p = built();
  const leader = buildEditionHtml(p, 'training', 'leader', { editable: true });
  assert.match(leader, /강사용 지침서/);
  assert.match(leader, /<span class="ans">보셨습니다<\/span>/);
  assert.match(leader, /강사 도움말/);
  assert.match(leader, /data-e="0\|parts\.1\.text"/);
  assert.match(leader, /아직 엮지 않았어요/); // 세션 2
  assert.doesNotMatch(leader, /개역개정 본문 확인 필요/); // 만드는 사람 메모는 찍지 않는다
  const part = buildEditionHtml(p, 'training', 'participant', { onlyBuilt: true });
  assert.doesNotMatch(part, /보셨습니다/);
  assert.doesNotMatch(part, /강사 도움말|본문을 함께 소리 내어/);
  assert.doesNotMatch(part, /data-e=/);
  assert.doesNotMatch(part, /아직 엮지 않았어요/);
  assert.match(part, /class="blank"/);
  const teacher = buildEditionHtml(p, 'lesson', 'teacher');
  assert.match(teacher, /교사 묵상/);
  assert.match(teacher, /모멘텀으로 잇기/);
  assert.match(teacher, /이 공과의 흐름/);
  // 새 책 작업 지시문: 네 단계, 시간 표기·「30분 반」 없음, 질문마다 예상 답변
  for (const w of ['열기', '말씀', '함께 이야기하기', '다음 걸음']) assert.match(teacher, new RegExp(`class="n">0\\d</span>${w}<`));
  assert.doesNotMatch(teacher, /\d+분|30분 반일 때|>도전<|>마무리</);
  assert.match(teacher, /예상 답변·안내/);
  const student = buildEditionHtml(p, 'lesson', 'student');
  assert.match(student, /이번 주 암송/);
  assert.match(student, /class="friends week"/);
  assert.doesNotMatch(student, /\d+분/);
  assert.ok(student.indexOf('이번 주 암송') > student.indexOf('다음 걸음'), '암송은 다음 걸음 안에');
  assert.equal((teacher.match(/data-e="0\|memory\.ref"/g) || []).length, 0); // 편집 모드가 아니면 data-e 없음
  const tEdit = buildEditionHtml(p, 'lesson', 'teacher', { editable: true });
  assert.equal((tEdit.match(/data-e="0\|memory\.ref"/g) || []).length, 1, '교사용 암송은 한 번만');
  assert.match(tEdit, /<p class="tnote" data-e="0\|share\.questions\.0\.help"[^>]*><b>예상 답변·안내<\/b>/, '라벨을 눌러도 그 칸이 열린다');
  // 예전 다섯 단계로 엮은 책(시간·30분 반이 남은 것)도 시간은 찍지 않는다
  const old = JSON.parse(JSON.stringify(p));
  const ob = old.editions.lesson.units[0].body;
  Object.assign(ob, { short_version: '열기를 줄인다.' }); ob.open.minutes = 7; ob.word.minutes = 15;
  ob.challenge.kind = 'lines';
  const oldT = buildEditionHtml(old, 'lesson', 'teacher'); const oldS = buildEditionHtml(old, 'lesson', 'student');
  assert.doesNotMatch(oldT + oldS, /\d+분|30분 반|열기를 줄인다/);
  assert.match(oldS, /<th>이번 주 실천<\/th>/);
  assert.equal((oldS.match(/class="friends week"[\s\S]*?<\/table>/)[0].match(/<tr>/g) || []).length, 2, '생각 적는 실천은 달력 한 줄');
  assert.doesNotMatch(student, /교사 묵상|불쌍히<\/span>/);
  const cards = buildEditionHtml(p, 'lesson', 'cards');
  assert.equal((cards.match(/class="card front-c"/g) || []).length, 10);
  assert.equal((cards.match(/class="card back-c"/g) || []).length, 10);
  assert.match(cards, /누군가 당신을 위해 기도하고 있어요/);
  assert.throws(() => buildEditionHtml(p, 'lesson', 'leader'), /엮은 판이 없어요/);
  // 공과판 색은 책 테마를 따른다
  p.booklet.theme = 'field';
  assert.match(buildEditionHtml(p, 'lesson', 'student'), /--c1:#3D6838/);
  assert.match(buildEditionHtml(p, 'training', 'leader'), /--c1:#0F4C5C/);
});

test('고치는 곳 이름과 읽는 사람', () => {
  const p = built();
  const tb = p.editions.training.units[0].body;
  assert.deepEqual(E.describePath('training', tb, 'parts.1.text'), { label: '강의', audience: '참가자 (강사가 소리 내어 말하는 글)' });
  assert.equal(E.describePath('training', tb, 'parts.5.text').audience, '강사');
  assert.equal(E.describePath('training', tb, 'parts.4.participant').label, '활동 (참가자 노트)');
  assert.deepEqual(E.describePath('lesson', {}, 'word.points.2.text'), { label: '핵심 문장 3', audience: '학생' });
  assert.equal(E.describePath('lesson', {}, 'open.teacher').audience, '교사');
  assert.equal(E.unitName('lesson', 1, p.editions.lesson.units[1]), '2과 「복음은 소식이에요」');
});
