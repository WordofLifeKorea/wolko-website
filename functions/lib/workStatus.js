/**
 * 업무 진행상황(/portal/work-status) 계산 — Notion 업무 데이터베이스(김환규 선교사의 업무 계획)를 읽어
 * 큰 업무 → 하위 업무 → 세부 업무 나무, 주별 계획·달성률, 업무 속도, 주별 가용 시간, 일정 충돌 경고를 만든다.
 * 이 파일은 순수 계산만 한다(네트워크 없음) — 불러오기는 functions/api/portal/work-status.js.
 *
 * 집계 규칙: '계획 주차'(그 주 월요일)가 적힌 업무만 실제 작업 단위로 센다. 상위 업무의 진행률은 아래 업무의 평균, 예상 시간은 합계.
 */

/** Notion 데이터 소스 — WOLKO 업무 진행상황 (환경 변수 WORK_NOTION_DATA_SOURCE 가 있으면 그것이 우선) */
export const WORK_DATA_SOURCE_ID = '433885b3-eaed-812b-a5bf-000bdff3acda';
/** Notion 데이터 소스 — 업무 쉬는 날(휴가 · 외근. 종일 / 오전 / 오후). 환경 변수 WORK_NOTION_OFFDAYS_SOURCE 가 우선 */
export const OFFDAYS_DATA_SOURCE_ID = '433885b3-eaed-81ba-9982-000b2c1c1458';

/** 근무 조건: 화–금, 10:00–12:00 · 13:00–16:30 (하루 5.5시간) */
export const WORK_WEEKDAYS = [2, 3, 4, 5];
export const WORK_WINDOWS = [[10, 12], [13, 16.5]];
export const DAY_HOURS = WORK_WINDOWS.reduce((s, [a, b]) => s + (b - a), 0);

/** 쉬는 날(공휴일 · 크리스마스 방학). 화–금에 걸리는 날만 가용 시간에서 빠진다. 새 휴가는 여기에 한 줄씩 */
export const OFF_DAYS = [
  ['2026-12-22', '크리스마스 방학'], ['2026-12-23', '크리스마스 방학'], ['2026-12-24', '크리스마스 방학'], ['2026-12-25', '크리스마스'],
  ['2026-12-29', '크리스마스 방학'], ['2026-12-30', '크리스마스 방학'], ['2026-12-31', '크리스마스 방학'], ['2027-01-01', '새해첫날'],
  ['2027-02-07', '설날'], ['2027-02-08', '설날 연휴'], ['2027-02-09', '설날 연휴'], ['2027-03-01', '삼일절'],
  ['2027-05-01', '노동절'], ['2027-05-03', '노동절 대체휴일'], ['2027-05-05', '어린이날'], ['2027-05-13', '부처님오신날'],
];

/** 캘린더 일정이 '본인 일정'인지 — 제목·설명에 이름이 있으면 */
export const SELF_RE = /hwankyu|환규|김환규/i;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;
const KST_MS = 9 * 3600000;

export const todayKst = (now = Date.now()) => new Date(now + KST_MS).toISOString().slice(0, 10);
export const addDays = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
export const weekday = date => new Date(date + 'T00:00:00Z').getUTCDay();
/** Notion '업무 쉬는 날' 페이지 → { from, to, kind: 종일|오전|오후, name } (날짜가 없으면 null) */
export function notionToOffDay(page) {
  const p = page?.properties || {};
  const from = String(p['날짜']?.date?.start || '').slice(0, 10);
  if (!DATE_RE.test(from)) return null;
  const end = String(p['날짜']?.date?.end || '').slice(0, 10);
  const kind = ['종일', '오전', '오후'].includes(p['종류']?.select?.name) ? p['종류'].select.name : '종일';
  const name = (p['이름']?.title || []).map(t => t.plain_text || '').join('').trim() || '쉬는 날';
  return { from, to: DATE_RE.test(end) && end > from ? end : from, kind, name: name.slice(0, 60) };
}

/** 쉬는 날 기록 → 종일 목록([날짜, 이름]) 과 반나절 목록([{ date, kind: 오전|오후 }]).
 *  화면에 보이는 기간(window.from–window.to)의 날만 펼친다 — 몇 달 전에 시작한 긴 휴가도 이번 주에 반영된다 */
export function expandOffDays(entries, window = {}) {
  const full = [], halves = [];
  const lo = window.from || '0000-01-01', hi = window.to || '9999-12-31';
  for (const e of entries || []) {
    if (!e) continue;
    const a = e.from > lo ? e.from : lo, b = e.to < hi ? e.to : hi;
    for (let d = a, i = 0; d <= b && i < 400; d = addDays(d, 1), i++) {
      if (e.kind === '종일') full.push([d, e.name]); else halves.push({ date: d, kind: e.kind });
    }
  }
  return { full, halves };
}

/** 그 날이 속한 주의 월요일 */
export const mondayOf = date => addDays(date, -((weekday(date) + 6) % 7));

const offMap = (offDays = OFF_DAYS) => new Map(offDays.filter(([d]) => DATE_RE.test(d)).map(([d, name]) => [d, name]));

/** ── Notion 페이지 → 업무 ───────────────────────────────────────────── */
const plain = prop => (prop?.title || prop?.rich_text || []).map(t => t.plain_text || t.text?.content || '').join('').trim();
const dateOf = prop => { const s = String(prop?.date?.start || '').slice(0, 10); return DATE_RE.test(s) ? s : ''; };
const numOf = prop => (typeof prop?.number === 'number' && Number.isFinite(prop.number) ? prop.number : null);

export function notionToTask(page) {
  const p = page?.properties || {};
  return {
    id: String(page?.id || ''),
    title: plain(p['업무']) || '(제목 없음)',
    num: plain(p['번호']),
    level: p['단계']?.select?.name || '',
    status: p['상태']?.select?.name || '예정',
    progress: numOf(p['진행률']),
    hours: numOf(p['예상 시간(h)']),
    planWeek: dateOf(p['계획 주차']) ? mondayOf(dateOf(p['계획 주차'])) : '',
    due: dateOf(p['마감일']),
    doneAt: dateOf(p['완료일']),
    workFrom: dateOf(p['작업일']),
    workTo: (() => { const a = dateOf(p['작업일']), b = String(p['작업일']?.date?.end || '').slice(0, 10); return a ? (DATE_RE.test(b) && b > a ? b : a) : ''; })(),
    memo: plain(p['메모']).slice(0, 300),
    parentId: (p['상위 업무']?.relation || [])[0]?.id || '',
  };
}

/** '1.10' 이 '1.9' 뒤에 오도록 번호를 숫자로 비교 */
export function compareNum(a, b) {
  const pa = String(a || '').split('.').map(Number), pb = String(b || '').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = Number.isFinite(pa[i]) ? pa[i] : -1, y = Number.isFinite(pb[i]) ? pb[i] : -1;
    if (x !== y) return x - y;
  }
  return 0;
}

const leafProgress = t => (t.status === '완료' ? 1 : t.progress != null ? Math.max(0, Math.min(1, t.progress)) : null);

/** 업무 목록 → 나무. 각 마디에 rollProgress(아래 업무 평균, 없으면 자기 값)와 rollHours(합계)를 붙인다 */
export function buildTree(tasks) {
  const byId = new Map(tasks.map(t => [t.id, { ...t, children: [] }]));
  const roots = [];
  for (const node of byId.values()) {
    const parent = node.parentId && byId.get(node.parentId);
    if (parent && parent !== node) parent.children.push(node); else roots.push(node);
  }
  const roll = (node, seen = new Set()) => {
    if (seen.has(node.id)) return;   // 서로를 상위로 잘못 잡은 경우에도 멈춘다
    seen.add(node.id);
    node.children.sort((a, b) => compareNum(a.num, b.num));
    node.children.forEach(c => roll(c, seen));
    // 진행률이 비어 있는 아래 업무는 0 으로 친다(안 그러면 하나만 끝나도 100% 가 된다). 아래가 모두 비어 있을 때만 '–'
    const anyValue = node.children.some(c => c.rollProgress != null);
    node.rollProgress = node.children.length
      ? (anyValue ? node.children.reduce((sum, c) => sum + (c.rollProgress ?? 0), 0) / node.children.length : leafProgress(node))
      : leafProgress(node);
    node.rollHours = node.children.length ? node.children.reduce((s, c) => s + (c.rollHours || 0), 0) || (node.hours || 0) : (node.hours || 0);
  };
  roots.sort((a, b) => compareNum(a.num, b.num));
  roots.forEach(r => roll(r));
  return roots;
}

/** ── 근무일 · 일정 시간 ─────────────────────────────────────────────── */
export function workDaysOf(monday, offDays = OFF_DAYS) {
  const off = offMap(offDays);
  return [0, 1, 2, 3, 4, 5, 6].map(i => addDays(monday, i)).filter(d => WORK_WEEKDAYS.includes(weekday(d)) && !off.has(d));
}

/** 캘린더 일정의 KST 시작·끝(시각은 그 날의 시간 단위 소수). 종일 일정은 날짜 범위만 */
function kstSpan(ev) {
  if (ev.allDay) {
    const s = String(ev.start || '').slice(0, 10), e = String(ev.end || '').slice(0, 10);
    if (!DATE_RE.test(s)) return null;
    return { allDay: true, from: s, to: DATE_RE.test(e) && e > s ? addDays(e, -1) : s };
  }
  const a = Date.parse(ev.start), b = Date.parse(ev.end);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return null;
  return { allDay: false, start: a, end: b };
}

/** 본인 일정(과 반나절 쉬는 날)이 근무 시간과 겹치는 시간(날짜별). 겹치는 일정은 한 번만 센다. 종일 본인 일정은 그 날을 통째로 */
export function busyHoursByDay(events, days, halves = []) {
  const spans = Object.fromEntries(days.map(d => [d, []]));
  const allDay = new Set();
  const dayBase = d => Date.parse(d + 'T00:00:00Z') - KST_MS;   // 그 날 KST 0시
  for (const ev of events || []) {
    if (!SELF_RE.test(`${ev.summary || ''} ${ev.description || ''}`)) continue;
    const span = kstSpan(ev);
    if (!span) continue;
    for (const d of days) {
      if (span.allDay) { if (d >= span.from && d <= span.to) allDay.add(d); continue; }
      spans[d].push([span.start, span.end]);
    }
  }
  for (const h of halves) {
    if (!spans[h.date]) continue;
    const [w0, w1] = h.kind === '오전' ? WORK_WINDOWS[0] : WORK_WINDOWS[1];
    spans[h.date].push([dayBase(h.date) + w0 * 3600000, dayBase(h.date) + w1 * 3600000]);
  }
  const out = {};
  for (const d of days) {
    if (allDay.has(d)) { out[d] = DAY_HOURS; continue; }
    const base = dayBase(d);
    let h = 0;
    for (const [w0, w1] of WORK_WINDOWS) {
      const ws = base + w0 * 3600000, we = base + w1 * 3600000;
      const parts = spans[d].map(([s0, e0]) => [Math.max(s0, ws), Math.min(e0, we)]).filter(([s0, e0]) => e0 > s0).sort((x, y) => x[0] - y[0]);
      let curS = null, curE = null;
      for (const [s0, e0] of parts) {
        if (curE == null || s0 > curE) { if (curE != null) h += (curE - curS) / 3600000; curS = s0; curE = e0; }
        else curE = Math.max(curE, e0);
      }
      if (curE != null) h += (curE - curS) / 3600000;
    }
    out[d] = Math.min(DAY_HOURS, h);
  }
  return out;
}

/** 종일 일정(누구의 것이든 — 캠프·행사·방학)이 걸친 날 */
const OTHERS_AWAY_RE = /out of office|\booo\b|휴가|vacation/i;
export function allDayEventsOn(events, date) {
  return (events || [])
    .filter(ev => !(OTHERS_AWAY_RE.test(ev.summary || '') && !SELF_RE.test(ev.summary || '')))   // 다른 사람의 휴가는 내 마감과 상관없다
    .filter(ev => { const s = kstSpan(ev); return s && s.allDay && date >= s.from && date <= s.to; }).map(ev => ev.summary || '');
}

/** ── 주별 집계 ─────────────────────────────────────────────────────── */
export function weekRows(tasks, events, today, { back = 8, ahead = 4, offDays = OFF_DAYS, halves = [] } = {}) {
  const thisMon = mondayOf(today);
  const work = tasks.filter(t => t.planWeek);
  const rows = [];
  for (let i = -back; i <= ahead; i++) {
    const mon = addDays(thisMon, i * 7), next = addDays(mon, 7);
    const planned = work.filter(t => t.planWeek === mon);
    const days = workDaysOf(mon, offDays);
    const busy = busyHoursByDay(events, days, halves);
    const busyHours = Object.values(busy).reduce((s, v) => s + v, 0);
    rows.push({
      week: mon,
      planned: planned.length,
      done: planned.filter(t => t.status === '완료').length,
      planHours: round1(planned.reduce((s, t) => s + (t.hours || 0), 0)),
      doneHours: round1(work.filter(t => t.doneAt && t.doneAt >= mon && t.doneAt < next).reduce((s, t) => s + (t.hours || 0), 0)),
      workDays: days.length,
      busyHours: round1(busyHours),
      capacity: round1(Math.max(0, days.length * DAY_HOURS - busyHours)),
      isCurrent: i === 0, isPast: i < 0,
    });
  }
  return rows;
}

/** 업무 속도 — 이번 주 전 4주 동안 실제로 끝낸 시간의 평균(끝낸 기록이 하나도 없으면 null) */
export function velocityOf(rows) {
  const past = rows.filter(r => r.isPast).slice(-4);
  if (!past.some(r => r.doneHours > 0)) return null;
  return round1(past.reduce((s, r) => s + r.doneHours, 0) / past.length);
}

/** 권장 계획량 — 가용 시간과 업무 속도 중 작은 값 */
export const recommendedHours = (row, velocity) => round1(velocity == null ? row.capacity : Math.min(row.capacity, velocity));

/** ── 경고 ──────────────────────────────────────────────────────────── */
/** 아래 업무가 없는 업무(실제로 하는 일) — 지연·경고·상태는 이것만 센다(상위와 하위가 두 번 세지지 않게) */
export const leavesOf = tasks => { const parents = new Set(tasks.map(t => t.parentId).filter(Boolean)); return tasks.filter(t => !parents.has(t.id)); };

export function alertsOf(tasks, rows, events, today, { offDays = OFF_DAYS } = {}) {
  const off = offMap(offDays), out = [];
  tasks = leavesOf(tasks);
  const horizon = addDays(today, 42);
  for (const t of tasks) {
    if (t.status === '완료' || !t.due) continue;
    if (t.due < today) { out.push({ kind: 'overdue', taskId: t.id, num: t.num, title: t.title, date: t.due }); continue; }
    if (t.due > horizon) continue;
    if (off.has(t.due)) out.push({ kind: 'offday', taskId: t.id, num: t.num, title: t.title, date: t.due, note: off.get(t.due) });
    else if (!WORK_WEEKDAYS.includes(weekday(t.due))) out.push({ kind: 'weekend', taskId: t.id, num: t.num, title: t.title, date: t.due });
    const ev = off.has(t.due) ? [] : allDayEventsOn(events, t.due);   // 쉬는 날이면 그 경고 하나로 충분하다
    if (ev.length) out.push({ kind: 'event', taskId: t.id, num: t.num, title: t.title, date: t.due, note: ev.slice(0, 2).join(', ') });
  }
  for (const r of rows) {
    if (r.isPast) continue;
    if (r.planHours > r.capacity) out.push({ kind: 'overload', week: r.week, planHours: r.planHours, capacity: r.capacity, date: r.week });
  }
  const rank = { overdue: 0, overload: 1, offday: 2, event: 3, weekend: 4 };
  return out.sort((a, b) => (rank[a.kind] - rank[b.kind]) || String(a.date).localeCompare(String(b.date)));
}

/** 캘린더에 보일 일정 — 본인 일정(시간 포함)과 종일 행사(다른 사람의 휴가는 뺀다). KST 날짜와 HH:MM */
export function calendarItemsOf(events, win) {
  const hm = ms => new Date(ms + KST_MS).toISOString().slice(11, 16);
  const day = ms => new Date(ms + KST_MS).toISOString().slice(0, 10);
  const out = [];
  for (const ev of events || []) {
    const span = kstSpan(ev);
    if (!span) continue;
    const self = SELF_RE.test(`${ev.summary || ''} ${ev.description || ''}`);
    const summary = String(ev.summary || '').slice(0, 80);
    if (span.allDay) {
      if (!self && OTHERS_AWAY_RE.test(summary)) continue;
      if (span.to < win.from || span.from > win.to) continue;
      out.push({ allDay: true, from: span.from, to: span.to, summary, self });
    } else if (self) {
      const d = day(span.start);
      if (d < win.from || d > win.to) continue;
      out.push({ allDay: false, from: d, to: day(span.end - 1), start: hm(span.start), end: hm(span.end), summary, self });
    }
  }
  return out.sort((a, b) => a.from.localeCompare(b.from) || String(a.start || '').localeCompare(String(b.start || ''))).slice(0, 300);
}

/** ── 화면에 보낼 한 덩어리 ─────────────────────────────────────────── */
export function buildPayload(tasks, events, today, opts = {}) {
  const rows = weekRows(tasks, events, today, { back: 6, ahead: 13, ...opts });
  const current = rows.find(r => r.isCurrent);
  const velocity = velocityOf(rows);
  const tree = buildTree(tasks);
  const leaves = leavesOf(tasks);
  const strip = n => ({ id: n.id, num: n.num, title: n.title, level: n.level, status: n.status, progress: n.rollProgress, hours: n.rollHours,
    planWeek: n.planWeek, due: n.due, doneAt: n.doneAt, workFrom: n.workFrom || '', workTo: n.workTo || '', memo: n.memo, children: n.children.map(strip) });
  const win = { from: addDays(mondayOf(today), -42), to: addDays(today, 91) };   // 캘린더에서 넘겨 볼 수 있는 기간
  return {
    today,
    rule: { workWeekdays: WORK_WEEKDAYS, dayHours: DAY_HOURS },
    kpi: {
      planned: current.planned, done: current.done,
      rate: current.planned ? current.done / current.planned : null,
      planHours: current.planHours, capacity: current.capacity, velocity,
      recommended: recommendedHours(current, velocity),
      overdue: leaves.filter(t => t.status !== '완료' && t.due && t.due < today).length,
      inProgress: leaves.filter(t => t.status === '진행 중').length,
    },
    weeks: rows.map(r => ({ ...r, recommended: r.isPast ? null : recommendedHours(r, velocity) })),
    tree: tree.map(strip),
    status: ['예정', '진행 중', '보류', '완료'].map(s => ({ status: s, count: leaves.filter(t => t.status === s).length })),
    alerts: alertsOf(tasks, rows, events, today, opts),
    offDays: (opts.offDays || OFF_DAYS).filter(([d]) => d >= win.from && d <= win.to).map(([date, name]) => ({ date, name })),
    halves: (opts.halves || []).filter(h => h.date >= win.from && h.date <= win.to),
    calendarItems: calendarItemsOf(events, win),
    window: win,
  };
}

const round1 = n => Math.round(n * 10) / 10;
