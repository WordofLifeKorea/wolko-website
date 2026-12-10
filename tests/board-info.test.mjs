// 사무실 대시보드의 돌아가는 칸 — 사역 현황(이번 달 · 올해) · 이번 주 공지 · 기도제목 (functions/lib/boardInfo.js)
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { MINISTRY_KV, boardMinistry, boardNotices, boardPrayers, computeMinistry, ministryNumbers } from '../functions/lib/boardInfo.js';
import { AGG_KEY, AGG_VERSION, currentMonthKst, emptyTotals } from '../functions/lib/gospelStats.js';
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
  assert.equal(out.thisYear.heard, 60);
  assert.equal(out.thisYear.salvations, 6);
  assert.equal(out.goal, REACH_GOALS.mainland[2027] + REACH_GOALS.jeju[2027]);
  assert.equal(out.partial, false);
});

test('사역 현황은 15분 맡겨 두고, 지나면 지난 값을 먼저 주고 뒤에서 새로 계산한다', async () => {
  const env = memoryEnv();
  await seedMonths(env, () => ({ evangelism: 1 }));
  const first = await boardMinistry(env, request, NOW);
  assert.equal(first.thisYear.heard, 3);
  assert.ok(env.values.has(MINISTRY_KV));
  await seedMonths(env, () => ({ evangelism: 2 }));
  assert.equal((await boardMinistry(env, request, NOW + 10 * 60000)).thisYear.heard, 3, '15분 안에는 맡겨 둔 값');
  const later = [];
  const stale = await boardMinistry(env, request, NOW + 16 * 60000, { defer: p => later.push(p) });
  assert.equal(stale.thisYear.heard, 3, '지난 값을 먼저 준다');
  assert.equal(later.length, 1);
  await Promise.all(later);
  assert.equal((await boardMinistry(env, request, NOW + 17 * 60000)).thisYear.heard, 6, '뒤에서 새로 계산한 값');
});

test('사역 현황: 달이 바뀌면 맡겨 둔 값을 쓰지 않는다', async () => {
  const env = memoryEnv();
  await env.CAMP_KV.put(MINISTRY_KV, JSON.stringify({ at: new Date(NOW).toISOString(), data: { month: '2027-02', thisMonth: {}, thisYear: {} } }));
  await seedMonths(env, () => ({ evangelism: 1 }));
  const out = await boardMinistry(env, request, NOW, { defer: () => assert.fail('지난달 값을 먼저 주면 안 된다') });
  assert.equal(out.month, '2027-03');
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

test('화면 파일: 돌아가는 칸은 5초마다 넘기고, 한 장에 기도제목 · 공지 하나씩', async () => {
  const js = await readFile(new URL('../public/board.js', import.meta.url), 'utf8');
  assert.match(js, /PANEL_MS = 5000/);
  assert.match(js, /items: \[item\]/);
  for (const k of ['ministryMonth', 'ministryYear', 'prayers', 'notices', 'anon', 'pinned']) assert.equal((js.match(new RegExp(k + ':', 'g')) || []).length >= 2, true, k + ' 한/영');
  const page = await readFile(new URL('../src/pages/dashboard.astro', import.meta.url), 'utf8');
  assert.match(page, /id="panelBody"/);
  assert.match(page, /id="eventsNote"/);
});
