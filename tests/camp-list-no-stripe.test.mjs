import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../public/wolkoadmin.css', import.meta.url), 'utf8');

test('캠프 신청 · 스태프 명단에는 왼쪽 색 막대가 없고, 이름 앞 동그라미는 남는다', () => {
  assert.doesNotMatch(css, /inset [1-9]\d*px 0 0/);
  assert.doesNotMatch(css, /\.(?:registration|staff)-summary-row\.camp-tint[^{},]*(?<! td)::before/);
  assert.doesNotMatch(css.match(/\n\.detail-participant-item \{[^}]*\}/)[0], /border-left/);
  assert.match(css, /\.reg-type-dot-individual \{ background/);
  assert.match(css, /\.reg-type-dot-group \{ background/);
});

const page = await readFile(new URL('../src/pages/portal/wolkoadmin.astro', import.meta.url), 'utf8');
const fn = name => page.match(new RegExp(`    function ${name}\\([\\s\\S]*?\\n    \\}`))[0];

test('신청은 확정 · 예약금 · 대기 · 예비 가운데 탭 하나에만 들어간다', () => {
  const regTab = new Function(`${fn('regTab')}; return regTab;`)();
  assert.equal(regTab({ status: 'confirmed', isWaitlist: true }), 'confirmed', '확정되면 예비에서 빠진다');
  assert.equal(regTab({ confirmed: true }), 'confirmed', '예전 기록');
  assert.equal(regTab({ status: 'deposit' }), 'deposit');
  assert.equal(regTab({ status: 'deposit', isWaitlist: true }), 'waitlist');
  assert.equal(regTab({ status: 'pending', isWaitlist: true }), 'waitlist');
  assert.equal(regTab({}), 'pending');
  assert.equal(regTab({ status: '모르는 값' }), 'pending', '어느 탭에도 없는 신청이 생기지 않는다');
  for (const id of ['confirmed', 'deposit', 'pending', 'waitlist']) assert.match(page, new RegExp(`\\['${id}', 'tab`));
  assert.doesNotMatch(page + css, /camp-status-dot/);
});

test('찾기: 이름 · 단체 학생 이름 · 교회 · 연락처', () => {
  const regMatches = new Function(`${fn('regMatches')}; return regMatches;`)();
  const one = { registrationType: 'individual', name: '홍길동', church: '예시 교회', phone: '010-0000-1234', emergency: '홍부모 010-0000-5678', tr: { church: { text: 'Example Church' } } };
  for (const q of ['', '길동', '홍 길동', '예시교회', 'example', '1234', '0000-12', '010 0000 1234', '5678']) assert.ok(regMatches(one, q), q);
  for (const q of ['김예시', '9999', '1']) assert.ok(!regMatches(one, q), q);
  const group = { registrationType: 'group', name: '박인솔', participants: [{ name: '이가상' }, null, {}] };
  assert.ok(regMatches(group, '이가상'));
  assert.ok(!regMatches(group, '최가상'));
  assert.ok(regMatches({}, '') && !regMatches({}, '가'));
});

test('인쇄 · CSV 는 찾기와 탭에 상관없이 고른 캠프 전체를 담는다', () => {
  for (const name of ['filteredRegs', 'rosterEntriesByCamp', 'downloadCsv']) assert.doesNotMatch(fn(name), /campQuery|campTab/);
});

test('화면 글에 같은 이름이 두 번 없다 (뒤엣것이 앞엣것을 덮어쓴다)', () => {
  for (const text of page.match(/campSwitch:'[\s\S]*?\n      \}/g)) {
    for (const key of ['campEmpty', 'campLoading', 'tabEmpty', 'listTools']) assert.equal(text.match(new RegExp(`\\b${key}:`, 'g')).length, 1, key);
  }
});

test('교회 이름은 「교회」 앞에서만 줄이 바뀌게 하고, 번역 안내(title)는 건드리지 않는다', () => {
  const churchHtml = html => new Function('trHtml', `${fn('churchHtml')}; return churchHtml({});`)(() => html);
  assert.equal(churchHtml('가상중앙성결교회'), '가상중앙성결<wbr>교회');
  assert.equal(churchHtml('—'), '—');
  assert.equal(churchHtml('<span title="원문: 가상교회">Example Church</span>'), '<span title="원문: 가상교회">Example Church</span>');
  assert.equal(churchHtml('<span title="자동 번역: Example &amp; Church">가상교회</span>'), '<span title="자동 번역: Example &amp; Church">가상<wbr>교회</span>');
});

test('수정 모드가 켜지면 단추가 채워지고, 휴대폰에서 도구를 접어도 「수정 중」이 보인다', () => {
  assert.match(fn('toggleCamperEditMode'), /campToolsToggle[\s\S]*'editing' : 'listTools'/);
  assert.match(css, /:root:root:root:root :is\(\.btn-edit-mode, \.camp-tools-toggle\)\.active \{[^}]*background: var\(--ws-deep, #004f68\) !important/);
});
