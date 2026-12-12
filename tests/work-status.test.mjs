// 업무 진행상황(/portal/work-status) 계산 — Notion 페이지 읽기, 나무와 진행률, 주별 집계, 가용 시간, 경고
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  notionToTask, notionToOffDay, expandOffDays, buildTree, compareNum, mondayOf, workDaysOf, busyHoursByDay, weekRows, velocityOf, alertsOf, buildPayload, DAY_HOURS,
} from '../functions/lib/workStatus.js';
import { fetchNotionTasks, onRequestGet, cleanNotionToken } from '../functions/api/portal/work-status.js';
import { toolOfApi } from '../functions/lib/portalAccess.js';

const page = (id, props) => ({ object: 'page', id, properties: props });
const sel = name => ({ select: name ? { name } : null });
const txt = s => ({ rich_text: [{ plain_text: s }] });
const date = d => ({ date: d ? { start: d } : null });
const rel = ids => ({ relation: ids.map(id => ({ id })) });

function task(over) {
  return { id: 'x', title: 't', num: '1', level: '세부 업무', status: '예정', progress: null, hours: null, planWeek: '', due: '', doneAt: '', memo: '', parentId: '', ...over };
}

test('Notion 페이지를 업무로 읽는다 — 계획 주차는 그 주 월요일로 맞춘다', () => {
  const t = notionToTask(page('p1', {
    '업무': { title: [{ plain_text: '책자 번역' }] }, '번호': txt('1.1.1'), '단계': sel('세부 업무'), '상태': sel('진행 중'),
    '진행률': { number: 0.4 }, '예상 시간(h)': { number: 6 }, '계획 주차': date('2026-12-16'), '마감일': date('2026-12-18'),
    '완료일': date(null), '메모': txt('최우선'), '상위 업무': rel(['p0']),
  }));
  assert.equal(t.title, '책자 번역'); assert.equal(t.num, '1.1.1'); assert.equal(t.status, '진행 중');
  assert.equal(t.planWeek, '2026-12-14'); assert.equal(t.due, '2026-12-18'); assert.equal(t.doneAt, '');
  assert.equal(t.hours, 6); assert.equal(t.progress, 0.4); assert.equal(t.parentId, 'p0');
});

test('빈 속성도 안전하게 — 상태 기본값은 예정', () => {
  const t = notionToTask(page('p2', {}));
  assert.equal(t.title, '(제목 없음)'); assert.equal(t.status, '예정'); assert.equal(t.progress, null); assert.equal(t.planWeek, '');
});

test('번호는 숫자로 정렬한다 (1.10 은 1.9 뒤)', () => {
  assert.ok(compareNum('1.9', '1.10') < 0); assert.ok(compareNum('2', '1.3') > 0); assert.equal(compareNum('1.1', '1.1'), 0);
});

test('나무: 상위 진행률은 아래 업무 평균, 완료는 100%, 시간은 합계', () => {
  const tree = buildTree([
    task({ id: 'a', num: '1', level: '큰 업무' }),
    task({ id: 'b', num: '1.1', level: '하위 업무', parentId: 'a' }),
    task({ id: 'c', num: '1.1.2', parentId: 'b', progress: 0, hours: 2 }),
    task({ id: 'd', num: '1.1.1', parentId: 'b', status: '완료', hours: 4 }),
    task({ id: 'e', num: '2', level: '큰 업무' }),
  ]);
  assert.deepEqual(tree.map(n => n.id), ['a', 'e']);
  const b = tree[0].children[0];
  assert.deepEqual(b.children.map(n => n.num), ['1.1.1', '1.1.2']);
  assert.equal(b.rollProgress, 0.5); assert.equal(tree[0].rollProgress, 0.5); assert.equal(b.rollHours, 6);
  assert.equal(tree[1].rollProgress, null);
});

test('서로를 상위로 잡아도 멈춘다', () => {
  const tree = buildTree([task({ id: 'a', parentId: 'b' }), task({ id: 'b', parentId: 'a' })]);
  assert.ok(Array.isArray(tree));
});

test('근무일은 화–금, 쉬는 날은 빠진다', () => {
  assert.equal(mondayOf('2026-12-13'), '2026-12-07');   // 일요일 → 그 주 월요일
  assert.deepEqual(workDaysOf('2026-12-14'), ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']);
  assert.deepEqual(workDaysOf('2026-12-21'), []);   // 크리스마스 방학
  assert.equal(workDaysOf('2027-02-08').length, 3);   // 2/9 설 연휴
});

test('본인 일정만, 근무 시간과 겹친 시간만 뺀다 (점심시간 제외)', () => {
  const ev = [
    { summary: 'Jason, Hwankyu & Jacob Meeting', allDay: false, start: '2026-12-18T12:30:00+09:00', end: '2026-12-18T14:00:00+09:00' },
    { summary: 'Youth Ministry Huddle', allDay: false, start: '2026-12-16T10:30:00+09:00', end: '2026-12-16T11:30:00+09:00' },
    { summary: '김환규 휴가', allDay: true, start: '2026-12-17', end: '2026-12-18' },
  ];
  const busy = busyHoursByDay(ev, ['2026-12-16', '2026-12-17', '2026-12-18']);
  assert.equal(busy['2026-12-16'], 0); assert.equal(busy['2026-12-17'], DAY_HOURS); assert.equal(busy['2026-12-18'], 1);
});

test('주별 집계와 업무 속도', () => {
  const tasks = [
    task({ id: '1', planWeek: '2026-11-30', hours: 4, status: '완료', doneAt: '2026-12-03' }),
    task({ id: '2', planWeek: '2026-12-07', hours: 6, status: '완료', doneAt: '2026-12-10' }),
    task({ id: '3', planWeek: '2026-12-07', hours: 2 }),
    task({ id: '4', planWeek: '2026-12-14', hours: 30 }),
  ];
  const rows = weekRows(tasks, [], '2026-12-11', { back: 4, ahead: 2 });
  const cur = rows.find(r => r.isCurrent);
  assert.equal(cur.week, '2026-12-07'); assert.equal(cur.planned, 2); assert.equal(cur.done, 1); assert.equal(cur.planHours, 8); assert.equal(cur.doneHours, 6);
  assert.equal(velocityOf(rows), 1);   // 지난 4주: 4h 를 끝낸 주 하나 → 평균 1h
  const alerts = alertsOf(tasks, rows, [], '2026-12-11');
  assert.ok(alerts.some(a => a.kind === 'overload' && a.week === '2026-12-14'));
});

test('기록이 없으면 업무 속도는 null', () => {
  assert.equal(velocityOf(weekRows([], [], '2026-12-11')), null);
});

test('경고: 지남 · 쉬는 날 마감 · 종일 일정 · 완료는 제외', () => {
  const tasks = [
    task({ id: 'o', title: '지난 일', due: '2026-12-01' }),
    task({ id: 'h', title: '방학 중 마감', due: '2026-12-23' }),
    task({ id: 'v', title: '행사 날 마감', due: '2026-12-18' }),
    task({ id: 'd', title: '끝난 일', due: '2026-12-01', status: '완료' }),
  ];
  const ev = [{ summary: 'Ellas Church Outreach', allDay: true, start: '2026-12-18', end: '2026-12-19' }];
  const kinds = alertsOf(tasks, [], ev, '2026-12-11').map(a => `${a.kind}:${a.taskId}`);
  assert.deepEqual(kinds, ['overdue:o', 'offday:h', 'event:v']);
});

test('화면용 묶음 — 이번 주 숫자와 나무', () => {
  const p = buildPayload([task({ id: 'a', num: '1', level: '큰 업무', status: '진행 중' }), task({ id: 'b', num: '1.1', parentId: 'a', planWeek: '2026-12-07', hours: 3, status: '진행 중' })], [], '2026-12-11');
  assert.equal(p.kpi.planned, 1); assert.equal(p.kpi.planHours, 3); assert.equal(p.kpi.capacity, 22); assert.equal(p.kpi.inProgress, 1);
  assert.equal(p.tree[0].children[0].id, 'b');
  assert.ok(p.weeks.length > 5);
});

test('Notion 은 여러 쪽을 이어서 읽는다', async () => {
  const calls = [];
  const fake = async (url, init) => {
    calls.push(JSON.parse(init.body));
    const second = calls.length === 2;
    return new Response(JSON.stringify({ results: [page(second ? 'b' : 'a', {})], has_more: !second, next_cursor: second ? null : 'c1' }), { status: 200 });
  };
  const tasks = await fetchNotionTasks({ NOTION_TOKEN: 'secret' }, fake);
  assert.deepEqual(tasks.map(t => t.id), ['a', 'b']);
  assert.equal(calls[1].start_cursor, 'c1');
});

test('API: 로그인 없으면 401', async () => {
  const req = new Request('https://wolko.org/api/portal/work-status');
  const r1 = await onRequestGet({ env: {}, request: req });
  assert.equal(r1.status, 401);
});

test('API 주소는 업무 진행상황 도구로 묶인다', () => {
  assert.equal(toolOfApi('/api/portal/work-status'), '/portal/work-status');
});

test('경고: 쉬는 날 마감은 한 번만, 다른 사람의 휴가 일정은 마감 경고에 넣지 않는다', () => {
  const tasks = [task({ id: 'h', due: '2026-12-23' }), task({ id: 'v', due: '2026-12-18' })];
  const ev = [
    { summary: 'Christmas breaktime', allDay: true, start: '2026-12-21', end: '2027-01-02' },
    { summary: 'Estelle Out of Office', allDay: true, start: '2026-12-14', end: '2026-12-19' },
  ];
  assert.deepEqual(alertsOf(tasks, [], ev, '2026-12-11').map(a => `${a.kind}:${a.taskId}`), ['offday:h']);
});

test('진행률이 빈 아래 업무는 0 으로 쳐서 상위 진행률이 부풀지 않는다', () => {
  const tree = buildTree([
    task({ id: 'p', num: '6', level: '큰 업무' }),
    task({ id: 'a', num: '6.1', parentId: 'p', status: '완료' }),
    task({ id: 'b', num: '6.2', parentId: 'p' }), task({ id: 'c', num: '6.3', parentId: 'p' }), task({ id: 'd', num: '6.4', parentId: 'p' }),
  ]);
  assert.equal(tree[0].rollProgress, 0.25);
});

test('상위와 하위가 함께 지나도 지연은 하위 업무만 센다', () => {
  const tasks = [task({ id: 'p', num: '1', due: '2026-12-01' }), task({ id: 'c', num: '1.1', parentId: 'p', due: '2026-12-02' })];
  assert.deepEqual(alertsOf(tasks, [], [], '2026-12-11').map(a => a.taskId), ['c']);
  assert.equal(buildPayload(tasks, [], '2026-12-11').kpi.overdue, 1);
});

test('여러 날에 걸친 일정 · 근무일이 아닌 날 마감', () => {
  const busy = busyHoursByDay([{ summary: 'Hwankyu 출장', allDay: false, start: '2026-12-15T15:00:00+09:00', end: '2026-12-16T11:00:00+09:00' }], ['2026-12-15', '2026-12-16']);
  assert.equal(busy['2026-12-15'], 1.5); assert.equal(busy['2026-12-16'], 1);
  const a = alertsOf([task({ id: 'w', due: '2026-12-14' })], [], [], '2026-12-11');   // 월요일
  assert.deepEqual(a.map(x => x.kind), ['weekend']);
});

function fakeKv(seed = {}) {
  const store = new Map(Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)]));
  return { store, async get(k, type) { const v = store.get(k); return v == null ? null : type === 'json' ? JSON.parse(v) : v; }, async put(k, v) { store.set(k, v); } };
}
async function call(env, query = '', email = 'hkim3@wol.org') {
  const { createHubSessionToken } = await import('../functions/lib/hubAccounts.js');
  // 정해진 사람만 보는 페이지라 볼 수 있는 계정(승인된 포탈 계정)으로 부른다
  if (env.CAMP_KV?.store && !email.endsWith('@wolko.org')) env.CAMP_KV.store.set(`hub:account:${email}`, JSON.stringify({ email, role: 'admin', status: 'approved' }));
  const token = await createHubSessionToken(env.ADMIN_PASSWORD, email, 'admin');
  return onRequestGet({ env, request: new Request(`https://wolko.org/api/portal/work-status${query}`, { headers: { Authorization: `Bearer ${token}` } }) });
}
async function withFetch(fake, fn) {
  const real = globalThis.fetch; globalThis.fetch = fake;
  try { return await fn(); } finally { globalThis.fetch = real; }
}
const notionOk = pages => async () => new Response(JSON.stringify({ results: pages, has_more: false }), { status: 200 });

test('API: Notion 토큰이 없으면 503 notion_not_configured', async () => {
  const r = await call({ ADMIN_PASSWORD: 'pw', CAMP_KV: fakeKv() });
  assert.equal(r.status, 503); assert.equal((await r.json()).code, 'notion_not_configured');
});

test('API: 오늘 캐시는 쓰고, 다른 날 캐시와 ?fresh=1 은 새로 읽는다', async () => {
  const { todayKst } = await import('../functions/lib/workStatus.js');
  let calls = 0;
  const fake = async () => { calls++; return new Response(JSON.stringify({ results: [page('n1', {})], has_more: false }), { status: 200 }); };
  await withFetch(fake, async () => {
    const env = { ADMIN_PASSWORD: 'pw', NOTION_TOKEN: 't', CAMP_KV: fakeKv({ 'work-status:v2': { today: todayKst(), cached: true } }) };
    assert.equal((await (await call(env)).json()).cached, true); assert.equal(calls, 0);
    await call(env, '?fresh=1'); assert.equal(calls, 2);   // 업무 + 쉬는 날
    const old = { ADMIN_PASSWORD: 'pw', NOTION_TOKEN: 't', CAMP_KV: fakeKv({ 'work-status:v2': { today: '2000-01-01', cached: true } }) };
    const body = await (await call(old)).json();
    assert.equal(body.cached, undefined); assert.equal(calls, 4); assert.equal(body.tree.length, 1);
  });
});

test('API: Notion 접근 오류는 424 notion_access, 잠깐의 장애면 마지막 자료를 stale 로', async () => {
  const env = { ADMIN_PASSWORD: 'pw', NOTION_TOKEN: 't', CAMP_KV: fakeKv() };
  await withFetch(async () => new Response('no', { status: 404 }), async () => {
    const r = await call(env); assert.equal(r.status, 424); assert.equal((await r.json()).code, 'notion_access');
  });
  await withFetch(async () => new Response('busy', { status: 503 }), async () => {
    const r = await call(env); assert.equal(r.status, 424); assert.equal((await r.json()).code, 'notion_error');
  });
  await withFetch(notionOk([page('n1', {})]), () => call(env, '?fresh=1'));
  await withFetch(async () => new Response('slow down', { status: 429 }), async () => {
    const r = await call(env, '?fresh=1'); assert.equal(r.status, 200);
    const body = await r.json(); assert.equal(body.stale, true); assert.equal(body.tree.length, 1);
  });
});

test('API: 다른 4xx(설정 문제)는 오래된 자료로 가리지 않고, 36시간 넘은 자료는 쓰지 않는다', async () => {
  const old = { tree: [], today: '2026-12-01', updatedAt: new Date(Date.now() - 40 * 3600000).toISOString() };
  const fresh = { tree: [], today: '2026-12-01', updatedAt: new Date().toISOString() };
  await withFetch(async () => new Response('bad', { status: 400 }), async () => {
    const r = await call({ ADMIN_PASSWORD: 'pw', NOTION_TOKEN: 't', CAMP_KV: fakeKv({ 'work-status:last-good': fresh }) });
    assert.equal(r.status, 424); assert.equal((await r.json()).code, 'notion_access');
  });
  await withFetch(async () => new Response('down', { status: 500 }), async () => {
    const r = await call({ ADMIN_PASSWORD: 'pw', NOTION_TOKEN: 't', CAMP_KV: fakeKv({ 'work-status:last-good': old }) });
    assert.equal(r.status, 424);
  });
  await withFetch(async () => { throw new TypeError('network'); }, async () => {
    const r = await call({ ADMIN_PASSWORD: 'pw', NOTION_TOKEN: 't', CAMP_KV: fakeKv({ 'work-status:last-good': fresh }) });
    assert.equal(r.status, 200); assert.equal((await r.json()).stale, true);
  });
});

test('붙여 넣은 토큰의 공백 · 줄바꿈 · 따옴표 · Bearer 를 걷어 낸다', async () => {
  assert.equal(cleanNotionToken(' ntn_abc123\n'), 'ntn_abc123');
  assert.equal(cleanNotionToken('"ntn_abc123"'), 'ntn_abc123');
  assert.equal(cleanNotionToken('Bearer ntn_abc123'), 'ntn_abc123');
  let auth = '';
  await fetchNotionTasks({ NOTION_TOKEN: 'ntn_x\n' }, async (url, init) => { auth = init.headers.Authorization; return new Response(JSON.stringify({ results: [], has_more: false })); });
  assert.equal(auth, 'Bearer ntn_x');
});

test('쉬는 날: Notion 기록을 읽어 종일은 근무일에서, 오전·오후는 가용 시간에서 뺀다', () => {
  const off = notionToOffDay(page('o1', { '이름': { title: [{ plain_text: '휴가' }] }, '날짜': { date: { start: '2026-12-15', end: '2026-12-16' } }, '종류': sel('종일') }));
  assert.deepEqual(off, { from: '2026-12-15', to: '2026-12-16', kind: '종일', name: '휴가' });
  const half = notionToOffDay(page('o2', { '날짜': date('2026-12-17'), '종류': sel('오후') }));
  assert.equal(half.kind, '오후'); assert.equal(half.name, '쉬는 날');
  assert.equal(notionToOffDay(page('o3', {})), null);
  const { full, halves } = expandOffDays([off, half, { from: '2026-12-18', to: '2026-12-18', kind: '오전', name: 'x' }]);
  assert.deepEqual(full.map(f => f[0]), ['2026-12-15', '2026-12-16']);
  assert.deepEqual(halves, [{ date: '2026-12-17', kind: '오후' }, { date: '2026-12-18', kind: '오전' }]);
  const row = weekRows([], [], '2026-12-15', { back: 0, ahead: 0, offDays: full, halves })[0];
  assert.equal(row.workDays, 2); assert.equal(row.capacity, 11 - 5.5);
});

test('API: 쉬는 날 데이터베이스를 못 읽어도 업무는 보이고 안내만 남긴다', async () => {
  const fake = async url => String(url).includes('433885b3-eaed-81ba') ? new Response('nope', { status: 404 }) : new Response(JSON.stringify({ results: [page('n1', {})], has_more: false }), { status: 200 });
  await withFetch(fake, async () => {
    const body = await (await call({ ADMIN_PASSWORD: 'pw', NOTION_TOKEN: 't', CAMP_KV: fakeKv() })).json();
    assert.equal(body.tree.length, 1); assert.equal(body.offDaysSource, 'error');
  });
});

test('몇 달 전에 시작한 긴 휴가도 보이는 기간에 반영된다', () => {
  const { full } = expandOffDays([{ from: '2026-09-01', to: '2027-03-01', kind: '종일', name: '안식' }], { from: '2026-10-05', to: '2027-02-19' });
  assert.ok(full.some(f => f[0] === '2026-12-16')); assert.equal(full[0][0], '2026-10-05');
  assert.equal(weekRows([], [], '2026-12-11', { back: 0, ahead: 0, offDays: full })[0].workDays, 0);
});

test('반나절 쉬는 날과 같은 시간의 일정 · 겹치는 일정은 한 번만 뺀다', () => {
  const ev = [
    { summary: 'Hwankyu dentist', allDay: false, start: '2026-12-16T10:00:00+09:00', end: '2026-12-16T12:00:00+09:00' },
    { summary: 'Hwankyu A', allDay: false, start: '2026-12-17T13:00:00+09:00', end: '2026-12-17T15:00:00+09:00' },
    { summary: 'Hwankyu B', allDay: false, start: '2026-12-17T14:00:00+09:00', end: '2026-12-17T16:00:00+09:00' },
  ];
  const busy = busyHoursByDay(ev, ['2026-12-16', '2026-12-17'], [{ date: '2026-12-16', kind: '오전' }]);
  assert.equal(busy['2026-12-16'], 2); assert.equal(busy['2026-12-17'], 3);
});

test('작업일(하루 또는 기간)을 읽는다', () => {
  const a = notionToTask(page('w1', { '작업일': { date: { start: '2026-12-16', end: '2026-12-17' } } }));
  assert.equal(a.workFrom, '2026-12-16'); assert.equal(a.workTo, '2026-12-17');
  const b = notionToTask(page('w2', { '작업일': date('2026-12-15') }));
  assert.equal(b.workFrom, '2026-12-15'); assert.equal(b.workTo, '2026-12-15');
  assert.equal(notionToTask(page('w3', {})).workFrom, '');
});

test('캘린더 일정: 본인 시간 일정과 종일 행사만, 다른 사람의 휴가 · 다른 사람 회의는 뺀다', async () => {
  const { calendarItemsOf } = await import('../functions/lib/workStatus.js');
  const items = calendarItemsOf([
    { summary: 'Jason, Hwankyu & Jacob Meeting', allDay: false, start: '2026-12-18T12:30:00+09:00', end: '2026-12-18T14:00:00+09:00' },
    { summary: 'Youth Ministry Huddle', allDay: false, start: '2026-12-16T10:30:00+09:00', end: '2026-12-16T11:30:00+09:00' },
    { summary: 'Estelle Out of Office', allDay: true, start: '2026-12-14', end: '2026-12-19' },
    { summary: 'Christmas breaktime', allDay: true, start: '2026-12-21', end: '2027-01-02' },
  ], { from: '2026-11-01', to: '2027-03-01' });
  assert.deepEqual(items.map(i => [i.summary, i.from, i.to, i.start || '']), [
    ['Jason, Hwankyu & Jacob Meeting', '2026-12-18', '2026-12-18', '12:30'],
    ['Christmas breaktime', '2026-12-21', '2027-01-01', ''],
  ]);
  const p = buildPayload([], [], '2026-12-11');
  assert.ok(p.window.from < '2026-12-11' && p.window.to > '2027-03-01');
  assert.ok(p.weeks.some(w => w.week === '2027-03-01'));
});

test('API: 정해진 세 사람(김환규 · Jacob Morse · 사무엘)만 본다 — 다른 계정은 마스터여도 403', async () => {
  const { TOOL_VIEWERS, deniedTools } = await import('../functions/lib/portalAccess.js');
  assert.deepEqual(TOOL_VIEWERS['/portal/work-status'], ['hkim3@wol.org', 'jacobmorse@wol.org', 'samuelsong@wol.org']);
  for (const e of ['hkim3@wol.org', 'JacobMorse@WOL.org', 'samuelsong@wol.org']) assert.deepEqual(deniedTools(e), [], e);
  for (const e of ['peterchae@wol.org', 'joemin@wol.org', 'admin@wolko.org', '']) assert.deepEqual(deniedTools(e), ['/portal/work-status'], e);
  await withFetch(notionOk([]), async () => {
    const env = () => ({ ADMIN_PASSWORD: 'pw', NOTION_TOKEN: 't', CAMP_KV: fakeKv() });
    for (const e of ['peterchae@wol.org', 'admin@wolko.org']) {
      const r = await call(env(), '', e);
      assert.equal(r.status, 403, e); assert.equal((await r.json()).code, 'tool_viewers_only');
    }
    for (const e of ['jacobmorse@wol.org', 'samuelsong@wol.org', 'hkim3@wol.org']) assert.equal((await call(env(), '', e)).status, 200, e);
  });
});
