import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const page = await readFile(new URL('../src/pages/portal/wolkoadmin.astro', import.meta.url), 'utf8');

// 화면 코드에서 학년 계산 함수를 그대로 꺼내 돌린다 (오늘 날짜는 고정)
function gradeOn(today, birthDate, lang = 'ko') {
  const src = page.match(/function gradeFromBirth\(birthDate\) \{[\s\S]*?\n    \}/)[0];
  class FixedDate extends Date { constructor() { super(today); } }
  return new Function('Date', 't', 'adminLang', `${src}; return gradeFromBirth;`)(FixedDate, key => key, lang)(birthDate);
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
