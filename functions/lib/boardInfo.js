/**
 * 사무실 대시보드(/dashboard)의 돌아가는 칸 — 다가오는 일정 다음에 5초씩 번갈아 보여 줄 것들.
 *   · 사역 현황: 지난달(보고가 다 들어온 달) · 올해(1월부터 이번 달까지) 복음 통계 합계 — 숫자만(평택·제주 전체). 올해는 복음 도달 목표와 함께.
 *   · 기도제목: 포탈 첫 화면과 같은 것(최근 1주일, 최근 10개). 익명으로 올린 것은 이름 없이.
 *   · 공지사항: 포탈 첫 화면의 이번 주 공지 중 평택(wolko)에게 보이는 것.
 * 기도제목 · 공지의 내용은 KV 에만 있고 저장소(코드)에는 들어가지 않는다.
 * 사역 현황 계산은 무거워서 board:ministry 에 1시간 맡겨 두고, 지나면 화면 응답 뒤에 새로 계산한다(그동안은 지난 값).
 * 계산할 때 달별 집계(gospel:agg:<달>)는 저장된 것이 있으면 읽기만 하고, 새로 계산한 달은 저장하지 않는다 — 포탈에서 보고를 고치며 지운
 * 저장값을 대시보드가 낡은 값으로 다시 채우지 않게. 여러 화면이 동시에 계산하지 않도록 board:ministry:busy 표시(2분)를 둔다.
 */
import { aggregateOf } from './gospelAggregate.js';
import { AGG_VERSION, currentMonthKst, mergeSummaries } from './gospelStats.js';
import { REACH_GOALS, REACH_PARTIAL_YEARS, reachOf } from './gospelGoals.js';
import { noticesForCampus, noticesForWeek, readNotices } from './portalDashboard.js';
import { currentWeekStart } from './carDrive.js';
import { prayerBoard } from './prayers.js';
import { applyGlossary, fixTranslation } from './prayerTranslate.js';

export const MINISTRY_KV = 'board:ministry';
export const MINISTRY_FRESH_MS = 60 * 60000;
export const MINISTRY_BUSY_KV = 'board:ministry:busy';
export const MINISTRY_BUSY_SECONDS = 120;
export const BOARD_NOTICES = 8;
// 두 달 이상 지난 달의 합계는 대시보드만의 칸에 6시간 맡겨 둔다(포털의 gospel:agg 는 건드리지 않는다) — 한 시간마다 1월부터 다시 계산하지 않게
export const BOARD_AGG_KV = month => `board:agg:${month}`;
export const BOARD_AGG_SECONDS = 6 * 3600;

const num = v => Number(v) || 0;

/** 집계(summary.all)에서 화면에 올릴 숫자 몇 개만 고른다 */
export function ministryNumbers(totals) {
  const t = totals || {};
  return {
    reach: reachOf(t),
    heard: num(t.evangelism),
    salvations: num(t.salvation) + num(t.campSalvations) + num(t.eeSalvations),
    dedications: num(t.dedication) + num(t.campDedications) + num(t.eeDedications),
    camp: num(t.campAttendance),
    events: num(t.eeAttendance),
  };
}

/** 한 달의 합계 — 포털이 저장해 둔 값이 있으면 그것을(aggregateOf), 없으면 새로 계산한다(저장은 하지 않는다).
 *  지난 지 두 달이 넘은 달(old)은 대시보드 칸(board:agg:<달>)에 6시간 맡겨 두고 쓴다 */
async function monthSummary(env, request, m, month, old) {
  if (old) {
    const kept = await env.CAMP_KV.get(BOARD_AGG_KV(m), 'json').catch(() => null);
    if (kept && kept.v === AGG_VERSION && kept.summary) return kept;
  }
  const agg = await aggregateOf(env, request, m, month, { store: false });
  if (old) await env.CAMP_KV.put(BOARD_AGG_KV(m), JSON.stringify({ v: AGG_VERSION, summary: agg.summary }), { expirationTtl: BOARD_AGG_SECONDS }).catch(() => {});
  return agg;
}

/** 바로 앞 달 'YYYY-MM' — 1월이면 지난해 12월 */
export const prevMonthOf = month => { const y = Number(month.slice(0, 4)), m = Number(month.slice(5)); return m > 1 ? `${y}-${String(m - 1).padStart(2, '0')}` : `${y - 1}-12`; };

/** 이번 달 · 지난달 · 올해 합계를 새로 계산한다. 화면의 달 칸은 지난달(lastMonth)을 보여 준다 — 한 달 보고는 다음 달 초에 들어와 이번 달은 늘 0에 가깝다 */
export async function computeMinistry(env, request, now = Date.now()) {
  const month = currentMonthKst(now);
  const year = month.slice(0, 4);
  const last = Number(month.slice(5));
  const months = Array.from({ length: last }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const memo = await Promise.all(months.map((m, i) => monthSummary(env, request, m, month, last - 1 - i >= 2)));
  const yearTotals = mergeSummaries(memo.map(x => x.summary)).all;
  const lastMonth = prevMonthOf(month);
  const lastSummary = last > 1 ? memo[memo.length - 2] : await monthSummary(env, request, lastMonth, month, false);   // 1월이면 지난해 12월
  const goal = num(REACH_GOALS.mainland?.[year]) + num(REACH_GOALS.jeju?.[year]);
  return {
    month, year: Number(year),
    thisMonth: ministryNumbers(memo[memo.length - 1].summary.all),
    lastMonth, lastMonthNums: ministryNumbers(lastSummary.summary.all),
    thisYear: ministryNumbers(yearTotals),
    goal, partial: REACH_PARTIAL_YEARS.includes(Number(year)),
  };
}

/** 맡겨 둔 사역 현황 — 1시간이 지났거나 달이 바뀌었으면 새로 계산한다.
 *  defer(화면 응답 뒤에 돌리기)가 있으면 기다리지 않는다: 지난 값이 있으면 그것을, 달이 바뀌어 쓸 값이 없으면 null(사역 현황 장을 잠깐 건너뛴다).
 *  다른 화면이 계산하는 중(busy 표시)이면 새로 계산하지 않는다. defer 가 없으면(시험 · 처음) 기다렸다가 준다. */
export async function boardMinistry(env, request, now = Date.now(), { defer } = {}) {
  const saved = await env.CAMP_KV.get(MINISTRY_KV, 'json');
  const month = currentMonthKst(now);
  const sameMonth = saved && saved.data && saved.data.month === month ? saved.data : null;
  const usable = sameMonth && sameMonth.lastMonthNums ? sameMonth : null;   // 지난달 숫자가 없는 예전 저장값은 새로 계산(그동안은 그 값을 보여 준다 — 화면은 이번 달 숫자로 대신한다)
  if (usable && now - Date.parse(saved.at) < MINISTRY_FRESH_MS) return usable;
  const refresh = async () => {
    await env.CAMP_KV.put(MINISTRY_BUSY_KV, '1', { expirationTtl: MINISTRY_BUSY_SECONDS });
    try {
      const data = await computeMinistry(env, request, now);
      await env.CAMP_KV.put(MINISTRY_KV, JSON.stringify({ at: new Date(now).toISOString(), data }), { expirationTtl: 2 * 86400 });
      return data;
    } finally { await env.CAMP_KV.delete(MINISTRY_BUSY_KV).catch(() => {}); }
  };
  if (defer) {
    if (!(await env.CAMP_KV.get(MINISTRY_BUSY_KV))) defer(refresh().catch(error => console.error('board ministry failed:', error.message)));
    return usable || sameMonth;
  }
  try { return await refresh(); } catch (error) { if (usable || sameMonth) return usable || sameMonth; throw error; }
}

/** 평택(wolko)에게 보이는 이번 주 공지 — 올린 사람의 이메일은 내보내지 않는다 */
export async function boardNotices(env, today) {
  const list = noticesForWeek(noticesForCampus(await readNotices(env), 'wolko'), currentWeekStart(today), today);
  return list.slice(0, BOARD_NOTICES).map(n => {
    const tr = n.tr ? fixTranslation(n.tr) : null;
    return { id: n.id, title: n.title || '', body: n.body || '', dueDate: n.dueDate || '', pinned: !!n.pinned, ...(tr && tr.lang ? { tr: { lang: tr.lang, title: tr.title || '', text: tr.text || '' } } : {}) };
  });
}

/** 최근 1주일 기도제목 — 이름(익명이면 빈 값)과 제목 · 내용 · 번역만 */
export async function boardPrayers(env, now = Date.now()) {
  const { prayers } = await prayerBoard(env, null, { now });
  return prayers.map(p => ({
    id: p.id, title: p.title, text: p.text, name: p.name, nameEn: p.nameEn,
    ...(p.trLang ? { tr: { lang: p.trLang, title: applyGlossary(p.trTitle, p.trLang), text: applyGlossary(p.trText, p.trLang) } } : {}),
  }));
}
