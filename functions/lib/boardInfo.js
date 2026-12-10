/**
 * 사무실 대시보드(/dashboard)의 돌아가는 칸 — 다가오는 일정 다음에 5초씩 번갈아 보여 줄 것들.
 *   · 사역 현황: 이번 달 · 올해(1월부터 이번 달까지) 복음 통계 합계 — 숫자만(평택·제주 전체). 올해는 복음 도달 목표와 함께.
 *   · 기도제목: 포탈 첫 화면과 같은 것(최근 1주일, 최근 10개). 익명으로 올린 것은 이름 없이.
 *   · 공지사항: 포탈 첫 화면의 이번 주 공지 중 평택(wolko)에게 보이는 것.
 * 기도제목 · 공지의 내용은 KV 에만 있고 저장소(코드)에는 들어가지 않는다.
 * 사역 현황 계산은 무거워서 board:ministry 에 15분 맡겨 두고, 지나면 화면 응답 뒤에 새로 계산한다.
 */
import { aggregateOf } from './gospelAggregate.js';
import { currentMonthKst, mergeSummaries } from './gospelStats.js';
import { REACH_GOALS, REACH_PARTIAL_YEARS, reachOf } from './gospelGoals.js';
import { noticesForCampus, noticesForWeek, readNotices } from './portalDashboard.js';
import { currentWeekStart } from './carDrive.js';
import { prayerBoard } from './prayers.js';
import { applyGlossary, fixTranslation } from './prayerTranslate.js';

export const MINISTRY_KV = 'board:ministry';
export const MINISTRY_FRESH_MS = 15 * 60000;
export const BOARD_NOTICES = 8;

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

/** 이번 달 · 올해 합계를 새로 계산한다 */
export async function computeMinistry(env, request, now = Date.now()) {
  const month = currentMonthKst(now);
  const year = month.slice(0, 4);
  const last = Number(month.slice(5));
  const months = Array.from({ length: last }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const memo = await Promise.all(months.map(m => aggregateOf(env, request, m, month)));
  const yearTotals = mergeSummaries(memo.map(x => x.summary)).all;
  const goal = num(REACH_GOALS.mainland?.[year]) + num(REACH_GOALS.jeju?.[year]);
  return {
    month, year: Number(year),
    thisMonth: ministryNumbers(memo[memo.length - 1].summary.all),
    thisYear: ministryNumbers(yearTotals),
    goal, partial: REACH_PARTIAL_YEARS.includes(Number(year)),
  };
}

/** 맡겨 둔 사역 현황 — 15분이 지났거나 달이 바뀌었으면 새로 계산한다(defer 가 있으면 지난 값을 먼저 주고 뒤에서) */
export async function boardMinistry(env, request, now = Date.now(), { defer } = {}) {
  const saved = await env.CAMP_KV.get(MINISTRY_KV, 'json');
  const month = currentMonthKst(now);
  const usable = saved && saved.data && saved.data.month === month;
  if (usable && now - Date.parse(saved.at) < MINISTRY_FRESH_MS) return saved.data;
  const refresh = async () => {
    const data = await computeMinistry(env, request, now);
    await env.CAMP_KV.put(MINISTRY_KV, JSON.stringify({ at: new Date(now).toISOString(), data }), { expirationTtl: 86400 });
    return data;
  };
  if (usable && defer) { defer(refresh().catch(error => console.error('board ministry failed:', error.message))); return saved.data; }
  try { return await refresh(); } catch (error) { if (usable) return saved.data; throw error; }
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
