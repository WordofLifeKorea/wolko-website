import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import test from 'node:test';

const page = await readFile(new URL('../src/pages/portal/wolkoevents.astro', import.meta.url), 'utf8');
const css = await readFile(new URL('../public/wolkoevents.css', import.meta.url), 'utf8');
const script = page.match(/<script is:inline>([\s\S]*?)<\/script>/)[1];

function setup() {
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { value: '', textContent: '', innerHTML: '', dataset: {}, setAttribute() {}, addEventListener() {}, classList: { toggle() {}, add() {}, remove() {} } });
    return elements.get(id);
  };
  const context = vm.createContext({
    document: { documentElement: {}, getElementById: element, querySelectorAll: () => [] },
    localStorage: { getItem: () => null, setItem() {} },
    sessionStorage: { getItem: () => null },
  });
  vm.runInContext(script, context);
  return { context, element };
}

const entries = [
  { name: 'Older', phone: '01012345678', email: 'old@example.com', partySize: 2, notes: 'Thank you', createdAt: '2026-09-20T00:00:00Z' },
  { name: 'Newer', phone: '01087654321', email: 'new@example.com', partySize: 3, notes: '<script>alert(1)</script>', createdAt: '2026-09-21T00:00:00Z' },
];

test('event list summarizes guests and renders newest first with escaped notes', () => {
  const { context, element } = setup();
  assert.equal(element('sumGuests-thanksgiving-night').textContent, '—', '불러오기 전에는 0 이 아니라 —');
  vm.runInContext(`currentEventId = 'thanksgiving-night'; rsvpEntries = ${JSON.stringify(entries)}; entriesByEvent['thanksgiving-night'] = rsvpEntries; renderRsvpData();`, context);
  assert.equal(element('sumGuests-thanksgiving-night').textContent, '5', '지금 명단 행사의 카드에 총 참석 인원');
  assert.equal(element('sumEntries-thanksgiving-night').textContent, '2');
  const html = element('rsvpRegBody').innerHTML;
  assert.ok(html.indexOf('Newer') < html.indexOf('Older'));
  assert.match(html, /010-1234-5678/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});

test('search filters rows without changing total attendance and supports empty results', () => {
  const { context, element } = setup();
  vm.runInContext(`currentEventId = 'thanksgiving-night'; rsvpEntries = ${JSON.stringify(entries)}; entriesByEvent['thanksgiving-night'] = rsvpEntries;`, context);
  element('rsvpSearch').value = 'thank';
  vm.runInContext('renderRsvpData()', context);
  assert.match(element('rsvpRegBody').innerHTML, /Older/);
  assert.doesNotMatch(element('rsvpRegBody').innerHTML, /Newer/);
  assert.equal(element('sumGuests-thanksgiving-night').textContent, '5');
  element('rsvpSearch').value = 'no match';
  vm.runInContext('renderRsvpData()', context);
  assert.match(element('rsvpRegBody').innerHTML, /검색 결과가 없습니다/);
});

test('event design uses its own wrapping table and mobile cards without left accents', () => {
  assert.match(page, /wolkoevents\.css\?v=\d+/);
  assert.doesNotMatch(page, /staff-reg-table/);
  assert.match(css, /white-space: normal/);
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /\.events-table thead \{ display: none; \}/);
  assert.doesNotMatch(css, /border-left/);
});

test('초대장이 없는 행사(제주 캠퍼스데이)에서는 "초대장 보기" 링크가 숨고, hidden 이 CSS 에 덮이지 않는다', async () => {
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../src/pages/portal/wolkoevents.astro', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/wolkoevents.css', import.meta.url), 'utf8');
  const jeju = page.split('\n').find(l => l.includes("id: 'jeju-campus-day'"));
  assert.ok(jeju && /invite:\s*''/.test(jeju), '제주 캠퍼스데이에는 초대장 주소가 비어 있다');
  assert.match(page, /invite\.hidden = !ev\.invite/);
  assert.match(css, /\.events-invitation\[hidden\]\s*\{\s*display:\s*none\s*!important/);
});

test('행사마다 요약 카드(탭 없이) — 처음에는 명단이 닫혀 있고, 카드를 누르면 그 행사의 명단이 열린다', () => {
  const { context, element } = setup();
  const cards = element('eventCards').innerHTML;
  assert.ok(cards.includes('봄날의 동행') && cards.includes('감사의 밤') && cards.includes('제주 캠퍼스데이'), '행사 모두 카드로');
  assert.equal((cards.match(/data-event-toggle=/g) || []).length, 3);
  assert.match(cards, /신청 받는 중/, '다가오는 행사(봄날의 동행)는 신청 받는 중');
  assert.match(cards, /행사 종료/); assert.match(cards, /2026년 10월 28일\(수\) – 31일\(토\) · 제주 월비연수원/);
  assert.doesNotMatch(page, /events-tab[^l]|events-switch|eventSwitch/, '행사 고르는 탭은 없다');
  assert.match(page, /id="eventCards" data-wl-cards=".events-card"/, '행사 카드도 꾸미기(순서 · 숨기기) 대상');
  assert.equal(element('rsvp').hidden, true, '명단은 처음에 닫혀 있다');
  vm.runInContext("entriesByEvent['jeju-campus-day'] = " + JSON.stringify(entries) + "; toggleEventCard('jeju-campus-day');", context);
  assert.equal(vm.runInContext('currentEventId', context), 'jeju-campus-day');
  assert.equal(element('rsvp').hidden, false, '누른 카드의 명단이 열린다');
  assert.equal(element('eventMore-jeju-campus-day').textContent, '명단 접기');
  assert.equal(element('eventMore-thanksgiving-night').textContent, '참석자 명단 보기');
  assert.equal(element('sumGuests-jeju-campus-day').textContent, '5');
  vm.runInContext("toggleEventCard('jeju-campus-day');", context);
  assert.equal(element('rsvp').hidden, true, '다시 누르면 접힌다');
  assert.match(page, /<button type="button" class="events-summary" id="eventToggle-\$\{e\.id\}" data-event-toggle="\$\{e\.id\}" aria-expanded="false" aria-controls="rsvp">/);
});
