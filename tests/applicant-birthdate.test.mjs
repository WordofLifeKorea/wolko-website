import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const page = await readFile(new URL('../src/pages/portal/wolkoadmin.astro', import.meta.url), 'utf8');

// 화면 코드에서 학년 계산 함수를 그대로 꺼내 돌린다 (오늘 날짜는 고정)
function gradeOn(today, birthDate, lang = 'ko', short = false) {
  const src = page.match(/function gradeFromBirth\([^)]*\) \{[\s\S]*?\n    \}/)[0];
  class FixedDate extends Date { constructor() { super(today); } }
  return new Function('Date', 't', 'adminLang', `${src}; return gradeFromBirth;`)(FixedDate, key => key, lang)(birthDate, short);
}

test('개인 신청 상세에 생년월일 칸이 있고, 값이 없으면 —', () => {
  const individual = page.slice(page.indexOf("t('detailApplicationInfo')}</div>"), page.indexOf('const registrationDateActions'));
  assert.ok(individual.includes("detailItem(t('thBirthDate'), esc(r.birthDate || '—'))"));
});

test('생년월일로 학년을 계산한다', () => {
  assert.match(gradeOn('2026-12-23T12:00:00', '2015-05-05'), /^초5 /);
  assert.match(gradeOn('2026-12-23T12:00:00', '2013-05-05'), /^중1 /);
  assert.match(gradeOn('2027-02-10T12:00:00', '2013-05-05'), /^중1 /, '1·2월은 아직 이전 학년');
  assert.match(gradeOn('2027-03-02T12:00:00', '2013-05-05'), /^중2 /);
  assert.match(gradeOn('2026-12-23T12:00:00', '2011-05-05', 'en'), /^Middle 3 /);
  assert.equal(gradeOn('2026-12-23T12:00:00', '2015-05-05', 'ko', true), '초5', '목록 칸은 꼬리말 없이');
  assert.equal(gradeOn('2026-12-23T12:00:00', '2011-05-05', 'en', true), 'G9');
  assert.equal(gradeOn('2026-12-23T12:00:00', ''), '');
});

test('CSV 생년월일 칸: 개인은 본인, 단체는 학생마다, 빠진 값은 미입력', () => {
  const src = page.match(/function birthDateCsv\(r\) \{[\s\S]*?\n    \}/)[0];
  const birthDateCsv = new Function('t', `${src}; return birthDateCsv;`)(() => '미입력');
  assert.equal(birthDateCsv({ registrationType: 'individual', birthDate: '2014-05-05' }), '2014-05-05');
  assert.equal(birthDateCsv({ registrationType: 'individual' }), '미입력');
  assert.equal(birthDateCsv({ registrationType: 'group' }), '미입력');
  assert.equal(birthDateCsv({ registrationType: 'group', participants: [{ name: '가', birthDate: '2013-01-02' }, { name: '' }, { name: '나' }] }),
    '1. 가: 2013-01-02\n3. 나: 미입력');
});

test('인쇄 명단: 행마다 짧은 캠프 이름이 들어가고, 제목과 칸 수가 맞는다', () => {
  const src = page.match(/function shortCampName\(campId\) \{[\s\S]*?\n    \}/)[0];
  const short = new Function('campDisplayName', `${src}; return shortCampName;`)(id => id);
  assert.equal(short('2027 겨울 월코 영어 캠프'), '월코 영어 캠프');
  assert.equal(short('2027 1차 모멘텀 캠프'), '1차 모멘텀 캠프');
  assert.equal(short('2027 Winter WOLKO English Camp'), 'WOLKO English Camp');
  assert.equal(short('시흥중앙성결교회 초등영어캠프'), '시흥중앙성결교회 초등영어캠프');
  assert.equal(short('2027'), '2027');
  assert.equal(short('2025-old-camp'), '2025-old-camp', '이름 없는 캠프는 id 그대로');
  const roster = page.slice(page.indexOf('function printRoster()'), page.indexOf('window.print();'));
  const cells = roster.match(/return `<tr>([\s\S]*?)<\/tr>`/)[1].match(/<td/g).length;
  for (const m of roster.matchAll(/\['(?:No\.|번호)'[^\]]*\]/g)) assert.equal(new Function(`return ${m[0]}`)().length, cells);
});
