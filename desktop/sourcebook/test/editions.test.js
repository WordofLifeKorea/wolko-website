'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/lib/editions');
const { buildEditionHtml, rich, bookFileLabel } = require('../src/lib/editionBooklet');
const fs = require('node:fs');
const path = require('node:path');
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
  assert.match(student, /중고등용/);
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

const elUnit = () => ({
  ...S.lessonUnit,
  el: {
    open: '요즘 같이 노는 친구는 누구예요?',
    points: [{ text: '예수님은 사람들을 [[보셨어요]].' }, { text: '' }, { text: '[[기도]]해 달라고 하셨어요.' }],
    questions: [{ q: '친구를 위해 기도한 적 있어요?', help: '“아직 없어요”도 괜찮다고 말해 준다.' }],
    challenge: '', commitment: '저는 친구를 위해 [[기도]]할래요.',
  },
});

test('초등용·중고등용: 같은 짜임, 초등용 글이 없는 칸은 중고등용 글로', () => {
  const p = sample();
  const le = E.applyPlan(p, 'lesson', S.lessonPlan, '2026-12-17T00:00:00.000Z');
  E.applyUnit(p, 'lesson', le.plannedAt, 0, elUnit());
  E.applyUnit(p, 'lesson', le.plannedAt, 1, S.lessonUnit); // 예전에 엮은 과 (초등용 없음)
  assert.deepEqual(E.BOOKS.lesson.map(b => b[1]), ['교사용', '초등용', '중고등용', '친구 초대 카드']);
  assert.deepEqual(p.editions.lesson.units[1].body.el, { open: '', points: [], questions: [], challenge: '', commitment: '' });
  const el = buildEditionHtml(p, 'lesson', 'elementary', { editable: true });
  const mh = buildEditionHtml(p, 'lesson', 'student', { editable: true });
  assert.match(el, /cv-book">초등용</);
  assert.match(el, /cover-light/);
  assert.match(el, /data-e="0\|el\.open"[^>]*>요즘 같이 노는 친구는/);
  assert.match(el, /data-e="0\|el\.points\.0\.text"/);
  assert.match(el, /data-e="0\|word\.points\.1\.text"/, '초등용 글이 빈 칸은 중고등용 글과 그 자리');
  assert.match(el, /data-e="0\|el\.questions\.0\.q"/);
  assert.match(el, /data-e="0\|share\.questions\.1\.q"/, '초등용 질문이 모자라면 중고등용 질문');
  assert.match(el, /data-e="0\|challenge\.student"/);
  assert.match(el, /data-e="0\|el\.commitment"/);
  assert.match(el, /data-e="1\|open\.student"/, '초등용이 없는 과는 중고등용 글 그대로');
  assert.doesNotMatch(el, /<span class="ans">/);
  // 같은 짜임: 쓰는 줄·핵심 문장·질문 수가 같다 (한 반에서 쪽을 맞춰 쓴다)
  const count = (h, re) => (h.match(re) || []).length;
  for (const re of [/class="lines/g, /<li><p data-e="\d\|(?:el|word)\.points/g, /<p class="q"/g, /class="step"/g, /class="friends week"/g]) assert.equal(count(el, re), count(mh, re), String(re));
  // 교사용: 초등용 글이 다른 곳만 「초등」 으로, 정답 보임
  const t = buildEditionHtml(p, 'lesson', 'teacher', { editable: true });
  assert.match(t, /class="elv"><b>초등<\/b> <span data-e="0\|el\.open"/);
  assert.match(t, /data-e="0\|el\.points\.0\.text"[^>]*>예수님은 사람들을 <span class="ans">보셨어요<\/span>/);
  assert.match(t, /초등 예상 답변·안내/);
  assert.doesNotMatch(t, /data-e="0\|el\.challenge"/, '초등용 실천이 비었으면 따로 적지 않는다');
  assert.doesNotMatch(t, /data-e="1\|el\./, '초등용이 없는 과는 「초등」 줄이 없다');
  assert.equal(E.describePath('lesson', {}, 'el.points.0.text').audience, '초등학생');
  assert.equal(E.describePath('lesson', {}, 'el.questions.0.help').audience, '교사');
  assert.equal(E.describePath('lesson', {}, 'el.open').label, '열기 (초등용)');
  assert.deepEqual(E.editPart(p, { kind: 'lesson', plannedAt: le.plannedAt, index: 0, path: 'el.points.0.text', text: '바꾼 글', base: '예수님은 사람들을 [[보셨어요]].' }), { ok: true });
});

test('4주 강의안: 공과 12과를 한 주 세 과씩 묶고, 한 주는 한 시간 강의', () => {
  const p = sample();
  const units = Array.from({ length: 12 }, (_, i) => ({ title: `과 ${i + 1}`, goal: `목표 ${i + 1}`, focus: `다룰 것 ${i + 1}`, block_ids: [`s${Math.floor(i / 3) + 1}-b1`, `s${Math.floor(i / 3) + 1}-b2`] }));
  assert.equal(E.planLecture(p), null, '공과판을 나누기 전에는 묶지 못한다');
  const le = E.applyPlan(p, 'lesson', { title: '공과', units, notes: [] }, '2026-12-17T00:00:00.000Z');
  E.applyUnit(p, 'lesson', le.plannedAt, 0, S.lessonUnit);
  const plan = E.planLecture(p);
  assert.equal(plan.units.length, 4);
  assert.deepEqual(plan.units.map(u => u.title), ['1~3과', '4~6과', '7~9과', '10~12과']);
  assert.deepEqual(plan.units[0].block_ids, ['s1-b1', 's1-b2'], '같은 원문 문단은 한 번만');
  assert.match(plan.units[0].lessons, /^1과 「친구가 보이기 시작한다」, 2과 「과 2」, 3과 「과 3」$/);
  assert.equal(plan.units[0].minutes, 60);
  const lec = E.applyPlan(p, 'lecture', plan, '2026-12-17T00:00:01.000Z');
  assert.equal(lec.fromPlannedAt, le.plannedAt);
  assert.equal(E.lectureStale(p), false);
  const digest = E.lectureDigest(p, lec.units[0].plan);
  assert.match(digest, /1과 「친구가 보이기 시작한다」 · 본문 마태복음 9:35–38 · 핵심: 예수님은 무리를 \[\[보셨어요\]\]/);
  assert.ok(digest.length <= 2600);
  assert.equal(E.lectureDigest(p, lec.units[3].plan), '', '아직 엮지 않은 과는 뺀다');
  E.applyUnit(p, 'lecture', lec.plannedAt, 0, { ...S.trainingUnit, title: '친구를 보는 눈', minutes: 60 });
  const html = buildEditionHtml(p, 'lecture', 'leader', { editable: true });
  assert.match(html, /cv-book">4주 강의안</);
  assert.match(html, /4주 강의안 쓰는 법/);
  assert.match(html, /<span class="u-no">1주<\/span><span class="u-step">1~3과<\/span><span class="u-min">60분<\/span>/);
  assert.match(html, /이번 주 목표/);
  assert.match(html, /교사 도움말/);
  assert.match(html, /학생 안내/);
  assert.doesNotMatch(html, /SESSION|강사 도움말|참가자 노트/);
  assert.match(html, /<span class="num">2주<\/span>/);
  assert.match(html, /data-e="0\|parts\.1\.text"/);
  assert.equal(E.unitName('lecture', 0, p.editions.lecture.units[0]), '1주 「친구를 보는 눈」');
  assert.deepEqual(E.describePath('lecture', p.editions.lecture.units[0].body, 'parts.1.text'), { label: '강의', audience: '학생 (교사가 소리 내어 말하는 글)' });
  assert.equal(E.describePath('lecture', p.editions.lecture.units[0].body, 'parts.5.text').label, '교사 도움말');
  // 아직 쓰지 않은 주는 차례에 「1~3과」를 두 번 적지 않는다 · 파일 이름도 한 번
  assert.match(html, /<span class="t">4~6과<\/span>/);
  assert.equal(bookFileLabel('lecture', 'leader'), '4주 강의안');
  assert.equal(bookFileLabel('lesson', 'elementary'), '교회 공과판 초등용');
  // 공과판을 다시 나누면 묶음이 낡은 것으로 본다
  E.applyPlan(p, 'lesson', { title: '공과', units: units.slice(0, 6), notes: [] }, '2026-12-17T00:00:02.000Z');
  assert.equal(E.lectureStale(p), true);
  assert.equal(E.lectureDigest(p, p.editions.lecture.units[0].plan), '', '낡은 묶음에는 새 공과 요점을 섞지 않는다');
  assert.deepEqual(E.planLecture(p).units.map(u => u.title), ['1과', '2~3과', '4과', '5~6과']);
  // 공과가 네 과보다 적으면 과마다 한 주
  E.applyPlan(p, 'lesson', { title: '공과', units: units.slice(0, 2), notes: [] }, '2026-12-17T00:00:03.000Z');
  assert.deepEqual(E.planLecture(p).units.map(u => u.title), ['1과', '2과']);
});

test('초등용은 중고등용과 같은 모양(글자 크기·머리·단계 번호)으로 찍힌다', () => {
  const css = fs.readFileSync(path.join(__dirname, '../src/renderer/edition.css'), 'utf8');
  const rules = css.split('}').map(r => r.split('{')[0]).filter(sel => /book-student/.test(sel));
  assert.ok(rules.length >= 4);
  for (const sel of rules) assert.ok(sel.includes('book-elementary'), `초등용도 같은 규칙: ${sel.trim()}`);
});
