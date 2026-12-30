import { registrationSpots } from '../functions/lib/campHeadcount.js';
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
  for (const text of page.match(/boardTitle:'[\s\S]*?\n      \}/g)) {
    for (const key of ['boardTitle', 'campEmpty', 'campLoading', 'tabEmpty', 'listTools']) assert.equal(text.match(new RegExp(`\\b${key}:`, 'g')).length, 1, key);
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
  const make = () => { const on = new Set(), attrs = {}, label = { dataset: {} }; return { on, attrs, label, classList: { toggle: (c, v) => (v ? on.add(c) : on.delete(c)) }, setAttribute: (k, v) => { attrs[k] = v; }, querySelector: () => label }; };
  const els = { btnCamperEditMode: make(), campToolsToggle: make() };
  const toggle = new Function('document', 'applyLangToDOM', 'renderCampTable', `let camperEditMode = false; ${fn('toggleCamperEditMode')}; return toggleCamperEditMode;`)({ getElementById: id => els[id] }, () => {}, () => {});
  toggle();
  for (const el of Object.values(els)) { assert.ok(el.on.has('active')); assert.equal(el.label.dataset.t, 'editing'); }
  assert.equal(els.btnCamperEditMode.attrs['aria-pressed'], 'true');
  toggle();
  for (const el of Object.values(els)) assert.ok(!el.on.has('active'));
  assert.equal(els.campToolsToggle.label.dataset.t, 'listTools');
  assert.match(css, /:root:root:root:root :is\(\.btn-edit-mode, \.camp-tools-toggle\)\.active \{[^}]*background: var\(--ws-deep, #004f68\) !important/);
});

test('상담 칸: 기록이 없으면 「미배정」만, 있으면 있는 것만 둘째 줄에', () => {
  const code = page.match(/        const counselingNotes = isGroup[\s\S]*?const counselingSummary = [^\n]*\n/)[0];
  const cell = (r, staff = []) => new Function('r', 'isGroup', 'counselorStaff', 'counselorName', 't', 'savedTimingLabel', `${code}; return counselingSummary;`)(r, r.registrationType === 'group', staff, staff[0]?.name || '미배정', k => k, x => (x.saved ? '구원' : ''));
  assert.equal(cell({}), '<div class="summary-stack"><em>미배정</em></div>');
  assert.match(cell({ saved: true, counselorMemo: '메모' }), /<em>미배정<\/em><span><i>구원 ·<\/i> <i>summaryMemoExists<\/i><\/span>/);
  assert.match(cell({ counselorRegId: 's1' }, [{ regId: 's1', name: '박상담' }]), /<strong>박상담<\/strong><\/div>/);
  assert.match(cell({ registrationType: 'group' }), /<strong>.*<i>summaryGroupManaged<\/i>/);
});

test('불러오기 실패 안내에는 다시 불러오는 단추가 있다', () => {
  assert.match(page, /class="camp-retry"><button type="button" class="btn-print" onclick="retryLoad\(this\)">/);
});

test('현황판 숫자: 찬 자리는 확정 인원, 연합캠프만 들어온 신청을 적어 낸 인원까지 모두 센다', () => {
  const group = (n, groupCount) => ({ registrationType: 'group', groupCount, participants: Array.from({ length: n }, () => ({ name: '예시' })) });
  const regs = [
    { campId: 'a', status: 'confirmed', ...group(3, 9) }, { campId: 'a', status: 'deposit' }, { campId: 'a', status: 'pending', ...group(4, 4) },
    { campId: 'a', status: 'deposit', isWaitlist: true, ...group(5, 5) }, { campId: 'a', status: 'confirmed', registrationType: 'staff' },
    { campId: 'b', status: 'confirmed' }, { campId: 'u', status: 'pending', ...group(0, 28) }, { campId: 'u', status: 'confirmed', ...group(5, 3) },
  ];
  const campNumbers = new Function('allRegs', 'ADMIN_CAMP_GROUPS', 'countsOnSubmit', `${['isConfirmedReg', 'regTab', 'regHeadcount', 'regSpots', 'campNumbers'].map(fn).join(';')}; return campNumbers;`)(
    regs, [{ camps: [{ id: 'a', capacity: 10 }, { id: 'b', capacity: null }, { id: 'u', capacity: 70 }] }], id => id === 'u');
  assert.deepEqual(campNumbers(new Set(['a'])), { total: 13, confirmed: 3, taken: 3, cap: 10, left: 7, waitlist: 5, waiting: 1 });
  assert.deepEqual(campNumbers(new Set(['u'])), { total: 33, confirmed: 5, taken: 33, cap: 70, left: 37, waitlist: 0, waiting: 1 });
  assert.equal(campNumbers(new Set(['b'])).left, null);
  // 서버(공개 현황)가 세는 기준과 같아야 한다
  for (const r of regs.filter(r => r.campId === 'u')) assert.equal(new Function('countsOnSubmit', `${fn('regHeadcount')};${fn('regSpots')};return regSpots;`)(() => true)(r), registrationSpots({ ...r, campId: '2027-unity-winter' }).total);
});

test('캠퍼스 단추의 숫자는 고른 시즌만 센다', () => {
  assert.match(fn('renderCampusTabs'), /seasonIds\.has\(r\.campId\)/);
});

test('현황판은 화면 맨 위에 있고, 불러오기 전에는 0 을 보여주지 않는다', () => {
  const wrap = page.indexOf('<div class="adm-wrap" data-wl-cards>');
  assert.ok(page.indexOf('class="camp-board"') > wrap && page.indexOf('class="camp-board"') < page.indexOf('camp-roster" data-wl-card'));
  assert.match(fn('updateCardStats'), /campChoiceReady \? n : '–'/);
  assert.match(fn('updateCardStats'), /if \(!campChoiceReady\) \{ el\.innerHTML = ''; return; \}/);
});
