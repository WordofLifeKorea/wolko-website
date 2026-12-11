// 사무실 대시보드의 돌아가는 칸 — 사역 현황(이번 달 · 올해) · 이번 주 공지 · 기도제목 (functions/lib/boardInfo.js)
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { BOARD_AGG_KV, MINISTRY_BUSY_KV, MINISTRY_KV, boardMinistry, boardNotices, boardPrayers, computeMinistry, ministryNumbers } from '../functions/lib/boardInfo.js';
import { AGG_KEY, AGG_VERSION, currentMonthKst, emptyTotals } from '../functions/lib/gospelStats.js';
import { applyGlossary, glossaryPairs } from '../functions/lib/prayerTranslate.js';
import { REACH_GOALS } from '../functions/lib/gospelGoals.js';
import { NOTICES_KEY } from '../functions/lib/portalDashboard.js';
import { PRAYERS_KEY } from '../functions/lib/prayers.js';
import { currentWeekStart, todayKst } from '../functions/lib/carDrive.js';
import { buildBoard } from '../functions/lib/officeBoard.js';

function memoryEnv() {
  const values = new Map();
  return {
    ADMIN_PASSWORD: 'test-secret',
    values,
    CAMP_KV: {
      async get(key, type) { const v = values.get(key); if (v === undefined) return null; return type === 'json' ? JSON.parse(v) : v; },
      async put(key, value) { values.set(key, value); },
      async delete(key) { values.delete(key); },
      async list({ prefix = '' } = {}) { return { keys: [...values.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }; },
    },
  };
}
const request = new Request('https://t.co/api/board/state');
const NOW = Date.parse('2027-03-15T03:00:00Z');   // 2027년 3월 — 평택 · 제주 목표가 모두 있는 해

/** 그 해 1월부터 이번 달까지 달별 집계를 미리 넣어 둔다(계산은 포탈 복음 통계와 같은 aggregateOf 가 저장값을 읽는다) */
async function seedMonths(env, perMonth) {
  const month = currentMonthKst(NOW), year = month.slice(0, 4);
  for (let m = 1; m <= Number(month.slice(5)); m++) {
    const key = `${year}-${String(m).padStart(2, '0')}`;
    const all = { ...emptyTotals(), ...perMonth(m) };
    await env.CAMP_KV.put(AGG_KEY(key), JSON.stringify({ v: AGG_VERSION, month: key, summary: { all, mainland: all, jeju: emptyTotals(), counts: {} }, camps: [], churchEvents: [], tagBreakdown: [] }));
  }
}

test('사역 현황 숫자: 도달 · 복음 들은 인원 · 구원(개인+캠프+행사) · 헌신 · 캠프 · 행사 참석', () => {
  const n = ministryNumbers({ evangelism: 10, campAttendance: 100, eeAttendance: 50, literature: 5, social: 2, preEvangelism: 99, salvation: 3, campSalvations: 4, eeSalvations: 1, dedication: 1, campDedications: 2, eeDedications: 3 });
  assert.deepEqual(n, { reach: 167, heard: 10, salvations: 8, dedications: 6, camp: 100, events: 50 });
  assert.deepEqual(ministryNumbers(null), { reach: 0, heard: 0, salvations: 0, dedications: 0, camp: 0, events: 0 });
});

test('사역 현황 계산: 이번 달은 이번 달 집계, 올해는 1월부터 합친 값, 목표는 평택+제주', async () => {
  const env = memoryEnv();
  await seedMonths(env, m => ({ evangelism: m * 10, salvation: m }));
  const out = await computeMinistry(env, request, NOW);
  assert.equal(out.month, '2027-03');
  assert.equal(out.year, 2027);
  assert.equal(out.thisMonth.heard, 30);
  assert.equal(out.lastMonth, '2027-02', '화면의 달 칸은 지난달(보고가 다 들어온 달)');
  assert.equal(out.lastMonthNums.heard, 20);
  assert.equal(out.thisYear.heard, 60);
  assert.equal(out.thisYear.salvations, 6);
  assert.equal(out.goal, REACH_GOALS.mainland[2027] + REACH_GOALS.jeju[2027]);
  assert.equal(out.partial, false);
});

test('사역 현황: 1월에는 지난달 칸에 지난해 12월 집계', async () => {
  const env = memoryEnv();
  const all = { ...emptyTotals(), evangelism: 77 };
  await env.CAMP_KV.put(AGG_KEY('2026-12'), JSON.stringify({ v: AGG_VERSION, month: '2026-12', summary: { all, mainland: all, jeju: emptyTotals(), counts: {} }, camps: [], churchEvents: [], tagBreakdown: [] }));
  const jan = Date.parse('2027-01-10T03:00:00Z');
  const out = await computeMinistry(env, request, jan);
  assert.equal(out.month, '2027-01');
  assert.equal(out.lastMonth, '2026-12');
  assert.equal(out.lastMonthNums.heard, 77);
  assert.equal(out.thisYear.heard, 0, '올해 합계에는 지난해 12월이 들어가지 않는다');
});

test('사역 현황은 1시간 맡겨 두고, 지나면 지난 값을 먼저 주고 뒤에서 새로 계산한다', async () => {
  const env = memoryEnv();
  await seedMonths(env, () => ({ evangelism: 1 }));
  const first = await boardMinistry(env, request, NOW);
  assert.equal(first.thisYear.heard, 3);
  assert.ok(env.values.has(MINISTRY_KV));
  assert.ok(!env.values.has(MINISTRY_BUSY_KV), '계산이 끝나면 busy 표시를 지운다');
  await seedMonths(env, () => ({ evangelism: 2 }));
  assert.equal((await boardMinistry(env, request, NOW + 50 * 60000)).thisYear.heard, 3, '1시간 안에는 맡겨 둔 값');
  const later = [];
  const stale = await boardMinistry(env, request, NOW + 61 * 60000, { defer: p => later.push(p) });
  assert.equal(stale.thisYear.heard, 3, '지난 값을 먼저 준다');
  assert.equal(later.length, 1);
  await Promise.all(later);
  // 2월 · 3월은 새로 읽고(2+2), 두 달 넘게 지난 1월은 대시보드 칸에 6시간 맡겨 둔 값(1)
  assert.equal((await boardMinistry(env, request, NOW + 62 * 60000)).thisYear.heard, 5, '뒤에서 새로 계산한 값');
});

test('사역 현황: 다른 화면이 계산하는 중(busy)이면 또 계산하지 않는다', async () => {
  const env = memoryEnv();
  await seedMonths(env, () => ({ evangelism: 1 }));
  await env.CAMP_KV.put(MINISTRY_BUSY_KV, '1');
  const later = [];
  assert.equal(await boardMinistry(env, request, NOW, { defer: p => later.push(p) }), null);
  assert.equal(later.length, 0);
});

test('사역 현황: 달이 바뀌면 지난달 값은 쓰지 않고, 화면 응답은 기다리지 않는다(그동안 사역 현황 장은 건너뛴다)', async () => {
  const env = memoryEnv();
  await env.CAMP_KV.put(MINISTRY_KV, JSON.stringify({ at: new Date(NOW).toISOString(), data: { month: '2027-02', thisMonth: {}, thisYear: {} } }));
  await seedMonths(env, () => ({ evangelism: 1 }));
  const later = [];
  assert.equal(await boardMinistry(env, request, NOW, { defer: p => later.push(p) }), null);
  await Promise.all(later);
  assert.equal((await boardMinistry(env, request, NOW + 1000)).month, '2027-03');
});

test('사역 현황: 계산에 실패하면 지난 값을 쓰고, 뒤에서 실패해도 화면은 지난 값을 받는다', async () => {
  const env = memoryEnv();
  await seedMonths(env, () => ({ evangelism: 1 }));
  await boardMinistry(env, request, NOW);
  const realGet = env.CAMP_KV.get;
  env.CAMP_KV.get = async (key, type) => { if (String(key).startsWith('gospel:agg:')) throw new Error('kv down'); return realGet(key, type); };
  const old = await boardMinistry(env, request, NOW + 2 * 3600000);
  assert.equal(old.thisYear.heard, 3);
  const later = [];
  const shown = await boardMinistry(env, request, NOW + 3 * 3600000, { defer: p => later.push(p) });
  assert.equal(shown.thisYear.heard, 3);
  await Promise.all(later);   // 던지지 않는다
  assert.ok(!env.values.has(MINISTRY_BUSY_KV));
});

test('사역 현황 계산은 포탈의 달별 집계 저장값을 새로 쓰지 않는다(보고를 고칠 때 지운 값을 낡은 값으로 다시 채우지 않게)', async () => {
  const env = memoryEnv();
  await computeMinistry(env, request, NOW);
  assert.ok(![...env.values.keys()].some(k => k.startsWith('gospel:agg:')));
});

test('사역 현황: 두 달 넘게 지난 달만 대시보드 칸에 맡겨 두고 다음 계산에 쓴다', async () => {
  const env = memoryEnv();
  await seedMonths(env, m => ({ evangelism: m * 10 }));
  await computeMinistry(env, request, NOW);   // 3월 — 1월만 지난 지 두 달
  assert.ok(env.values.has(BOARD_AGG_KV('2027-01')));
  assert.ok(!env.values.has(BOARD_AGG_KV('2027-02')) && !env.values.has(BOARD_AGG_KV('2027-03')), '이번 달 · 지난달은 늘 새로');
  env.values.delete(AGG_KEY('2027-01'));   // 포털 저장값이 없어져도 맡겨 둔 값으로
  const again = await computeMinistry(env, request, NOW);
  assert.equal(again.thisYear.heard, 60);
});

test('이름 용어집: 온유가 "온유함"이라는 낱말일 때는 바꾸지 않는다', () => {
  assert.match(glossaryPairs(), /gentleness or meekness/);
  assert.equal(applyGlossary('온유한 자는 복이 있나니', 'ko'), '온유한 자는 복이 있나니');
  assert.equal(applyGlossary('Blessed are the meek (온유한 자)', 'en'), 'Blessed are the meek (온유한 자)');
});

test('이름 용어집: 온유는 한글 민온유, 영어 Gracie', () => {
  assert.match(glossaryPairs(), /"Gracie" = "민온유"/);
  // Staff Devo 는 「직원 경건회」가 아니라 부르는 그대로 「스태프 디보」
  assert.match(glossaryPairs(), /"Staff Devo" = "스태프 디보"/);
  assert.equal(applyGlossary('직원 경건회 (오전 9시)', 'ko'), '스태프 디보 (오전 9시)');
  assert.equal(applyGlossary('Staff Devo', 'ko'), '스태프 디보');
  assert.equal(applyGlossary('Staff devo at 9', 'en'), 'Staff Devo at 9');
  assert.equal(applyGlossary('Staff devotion and good health for the winter camps', 'en'), 'Staff devotion and good health for the winter camps', '헌신(devotion)은 그대로');
  assert.equal(applyGlossary('Staff Devotional 책', 'ko'), 'Staff Devotional 책', '낱말 단위로만');
  assert.equal(applyGlossary('Staff Devotions', 'en'), 'Staff Devotions', '낱말이 다르면 그대로');
  assert.equal(applyGlossary('Pray for Onyu and Min Onyu', 'en'), 'Pray for Gracie and Gracie');
  assert.equal(applyGlossary('Onyumi', 'en'), 'Onyumi', '낱말 단위로만');
  assert.equal(applyGlossary('그레이시와 Gracie를 위해', 'ko'), '민온유와 민온유를 위해');
});

test('이번 주 공지: 평택과 전체 공지만, 올린 사람 이메일 없이, 번역도 함께', async () => {
  const env = memoryEnv();
  const today = todayKst(), week = currentWeekStart(today);
  await env.CAMP_KV.put(NOTICES_KEY, JSON.stringify([
    { id: 'a', title: '평택 공지', body: '내용', weekStart: week, campus: 'wolko', byEmail: 'x@wol.org', by: '보낸이', createdAt: '2026-01-02', tr: { lang: 'en', title: 'Notice', text: 'Body' } },
    { id: 'b', body: '모두에게', weekStart: week, campus: 'all', byEmail: 'y@wol.org', createdAt: '2026-01-01', pinned: true },
    { id: 'c', body: '제주만', weekStart: week, campus: 'jeju', createdAt: '2026-01-03' },
    { id: 'd', body: '지난주', weekStart: '2000-01-02', campus: 'wolko', createdAt: '2000-01-02' },
  ]));
  const list = await boardNotices(env, today);
  assert.deepEqual(list.map(n => n.id), ['b', 'a'], '고정 공지 먼저, 제주 · 지난주 공지는 없다');
  assert.ok(list.every(n => !('byEmail' in n) && !('by' in n)));
  assert.deepEqual(list[1].tr, { lang: 'en', title: 'Notice', text: 'Body' });
});

test('기도제목: 최근 1주일 것만, 익명은 이름 없이, 누가 기도했는지 · 올린 사람 표식은 내보내지 않는다', async () => {
  const env = memoryEnv();
  const now = Date.now();
  await env.CAMP_KV.put(PRAYERS_KEY, JSON.stringify([
    { id: 'p1', title: '제목', text: '내용', name: '김하늘', owner: 'abc', prayedBy: ['abc', 'def'], createdAt: new Date(now - 3600000).toISOString(), tr: { lang: 'en', title: 'Title', text: 'Text' } },
    { id: 'p2', title: '익명 제목', text: '', name: '', owner: 'xyz', prayedBy: [], createdAt: new Date(now - 7200000).toISOString() },
    { id: 'p3', title: '오래된 것', text: '', name: '이름', owner: 'q', prayedBy: [], createdAt: new Date(now - 20 * 86400000).toISOString() },
  ]));
  const list = await boardPrayers(env, now);
  assert.deepEqual(list.map(p => p.id), ['p1', 'p2']);
  assert.equal(list[1].name, '');
  assert.deepEqual(list[0].tr, { lang: 'en', title: 'Title', text: 'Text' });
  for (const p of list) for (const k of ['owner', 'prayedBy', 'count', 'prayed', 'mine', 'canEdit', 'canDelete']) assert.ok(!(k in p), k);
});

test('buildBoard: 돌아가는 칸의 내용(info)을 함께 내려보내고, 하나를 못 읽어도 나머지는 나온다', async () => {
  const env = memoryEnv();
  await env.CAMP_KV.put(NOTICES_KEY, '{"broken"');   // 공지만 깨져 있다
  const board = await buildBoard(env, Date.now(), { request });
  assert.ok(board.info);
  assert.equal(board.info.notices, null);
  assert.deepEqual(board.info.prayers, []);
  assert.ok(board.info.ministry && typeof board.info.ministry.thisYear.reach === 'number');
  const noReq = await buildBoard(env, Date.now());
  assert.equal(noReq.info.ministry, null, 'request 가 없으면 사역 현황은 계산하지 않는다');
});

test('화면 파일: 신청표 20초 → 일정 · 사역 현황 · 기도제목 · 공지 화면이 10초씩 넘어가고, 왼쪽 아래 칸은 일정만', async () => {
  const js = await readFile(new URL('../public/board.js', import.meta.url), 'utf8');
  assert.match(js, /var SHEET_MS = 20000, SLIDE_MS = 10000, HOLD_MS = 30000, PIN_MS = 20000;/);
  assert.match(js, /PANEL_MS = 5000/, '왼쪽 아래 일정 칸은 5초마다');
  assert.match(js, /\$\('eventsTitle'\)\.textContent = t\('events'\);/, '왼쪽 아래 칸은 일정만');
  assert.match(js, /function stopBoard\(\) \{[^}]*clearTimeout\(panelTimer\); stopSlides\(\);/, '끄거나 열쇠를 바꾸면 넘기기도 멈춘다');
  assert.match(js, /if \(screenIdx === 0 && \(busy \|\| \(idle < HOLD_MS && lastTouch > swipeAt\) \|\| !slidePages\.length\)\)/, '신청표를 쓰는 중(창 열림 · 30초 안에 만짐)이면 넘기지 않고, 마지막 손길이 넘기기였으면 20초만');
  assert.match(js, /else if \(!cancel && s\.slide && !s\.moved\) \{ if \(s\.button\) slideLang\(\); else showScreen\(0\); \}/, '넘어간 화면을 톡 누르면 신청표로, 한/영 단추면 언어만 바꾼다');
  assert.match(js, /if \(!cancel && s\.swipe && Math\.abs\(dx\) >= swipeMin\(\) && slidePages\.length && !modal\) \{ eatUntil = Date\.now\(\) \+ 500; flip\(dx < 0 \? 1 : -1\); \}/, '옆으로 밀면 다음 · 이전 화면, 민 뒤의 클릭은 버린다');
  assert.match(js, /swipeAt = lastTouch = Date\.now\(\);\s*showScreen\(\(screenIdx \+ step \+ n\) % n, PIN_MS, step\);/, '손가락으로 넘긴 화면은 20초');
  assert.match(js, /if \(!e\.isPrimary\) \{ if \(g && g\.slide\) unshield\(400\); g = null; return; \}/, '두 손가락은 넘기기로 치지 않는다');
  assert.match(js, /if \(!board \|\| \$\('board'\)\.hidden \|\| modal \|\| !\$\('setup'\)\.hidden\) \{ g = null; return; \}/, '이름 고르기 창 · 관리 화면이 열려 있으면 넘기지 않는다');
  assert.match(js, /function slideLang\(\) \{ toggleLang\(\); if \(screenIdx\) scheduleScreen\(PIN_MS\); \}/, '넘어간 화면에서도 한/영 바꾸기(바꾼 화면은 20초)');
  assert.match(js, /box\.addEventListener\('click', function \(e\) \{ if \(!\(e\.detail === 0 && e\.target\.closest && e\.target\.closest\('#slideLang'\)\)\) \{ e\.preventDefault\(\); e\.stopPropagation\(\); \} \}, true\);/, '누른 손이 아래 단추를 누르지 않게, 한/영 단추는 키보드로만 클릭');
  assert.match(js, /if \(onSlide\) \{ box\.classList\.add\('is-shield'\); unshield\(15000\); \}/, '천천히 눌러도 손을 뗄 때까지 아래 단추를 막는다');
  assert.match(js, /if \(s\.slide\) \{ box\.classList\.add\('is-shield'\); unshield\(400\); \}/, '오래 대고 있다 떼도 다시 가린다');
  assert.match(js, /if \(!g\) \{ if \(box\.classList\.contains\('is-shield'\)\) unshield\(400\); return; \}/, '두 손가락 터치 뒤에도 가림막이 남지 않는다');
  assert.match(js, /n\.inert = i !== 0;/, '넘어간 화면이 덮는 동안 신청표는 키보드로도 못 누른다');
  assert.match(js, /\$\('slideNext'\)\.textContent = longestNext\(\);/, '아래 줄은 가장 긴 안내로 잰다');
  assert.match(js, /lines\[0\]\.trim\(\) === title\.trim\(\)/, '제목과 같은 첫 줄은 두 번 보이지 않는다');
  assert.match(js, /if \(!overflows\(col\)\) \{ page\[c\]\.push\(it\); continue; \}/, '화면에 그려 본 높이로 장을 나눈다');
  assert.match(js, /queue\.unshift\(\{ make: it\.make, lines: it\.lines\.slice\(k\), cont: true \}\)/, '한 단보다 긴 글은 이어지는 카드로');
  assert.match(js, /function refitFonts\(\) \{ slideSig = ''; refit\(\); \}/, '글꼴이 늦게 들어오면 다시 잰다');
  for (const k of ['ministryMonth', 'ministryYear', 'prayers', 'notices', 'ministry', 'next', 'cont', 'tapBack', 'anon', 'pinned']) assert.equal((js.match(new RegExp('[ {]' + k + ':', 'g')) || []).length >= 2, true, k + ' 한/영');
  const page = await readFile(new URL('../src/pages/dashboard.astro', import.meta.url), 'utf8');
  for (const id of ['panelBody', 'slides', 'slideLang', 'slideTitle', 'slideBody', 'slideClock', 'slideNext', 'slideTimer']) assert.match(page, new RegExp('id="' + id + '"'), id);
  const css = await readFile(new URL('../public/board.css', import.meta.url), 'utf8');
  assert.match(css, /\.bd-slides\.is-shield \{ visibility: visible; pointer-events: auto; \}/);
  assert.match(css, /\.bd-slides \{ position: fixed; inset: 0; z-index: 20;/, '이름 고르기 창(30) · 알림 띠(40) · 설정(50) 아래');
});
