// 업무 진행상황(/portal/work-status) 계산 — Notion 페이지 읽기, 나무와 진행률, 주별 집계, 가용 시간, 경고
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  notionToTask, buildTree, compareNum, mondayOf, workDaysOf, busyHoursByDay, weekRows, velocityOf, alertsOf, buildPayload, DAY_HOURS,
} from '../functions/lib/workStatus.js';
import { fetchNotionTasks, onRequestGet } from '../functions/api/portal/work-status.js';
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
