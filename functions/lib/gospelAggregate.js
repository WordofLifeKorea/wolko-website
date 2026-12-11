/**
 * 복음 통계의 달별 집계 — 포탈 복음 통계(/api/portal/gospel-stats)와 사무실 대시보드(/dashboard)가 같은 숫자를 쓴다.
 * 집계에는 개인정보 없이 숫자만 담는다. 한 번 계산하면 KV(gospel:agg:<달>)에 잠깐 맡겨 둔다.
 */
import { monthCamps, addCampsToSummary } from './gospelCamps.js';
import { ministryFromCrs } from './crsMinistry.js';
import { loadSlimChurches } from '../api/portal/gospel-ministry.js';
import { GOSPEL_SECTIONS, LOCATIONS, reportMonth, tagBreakdown, churchEvents, loadMonth, summarize, AGG_KEY, AGG_VERSION, aggTtlSeconds } from './gospelStats.js';

/**
 * 열린 달(보고하는 달 · 이번 달)의 사역 현황은 저장된 값이 아니라 CRS 의 지금 값(교회 등급 A/B/C · 그 달 리더십 훈련)으로 센다 —
 * CRS 에서 등급을 바꾸면 보고를 다시 저장하지 않아도 통계에 바로 반영된다. 지난 달은 저장해 둔 값을 그대로 쓴다(CRS 에는 등급 이력이 없어서
 * 지난 달까지 바꾸면 이미 낸 본부 보고 숫자가 달라진다). CRS 를 못 읽으면 저장된 값을 쓴다.
 */
export async function withLiveCrs(env, list, month, current) {
  if (month !== current && month !== reportMonth()) return list;
  let slim;
  try { slim = await loadSlimChurches(env); } catch { return list; }
  if (!slim) return list;
  const live = ministryFromCrs(slim, month);
  const ids = GOSPEL_SECTIONS.flatMap(sec => sec.fields).filter(f => f.crs).map(f => f.id);
  const out = list.map(r => ({ ...r }));
  for (const location of LOCATIONS) {
    const patch = Object.fromEntries(ids.map(id => [id, live[location]?.[id] || 0]));
    const saved = out.filter(r => r.scope === 'ministry' && r.location === location);
    if (saved.length) saved.forEach(r => { r.values = { ...r.values, ...patch }; });
    else if (ids.some(id => patch[id])) out.push({ scope: 'ministry', location, values: patch, churchEntries: [] });   // 아직 사역 현황 보고가 없어도 CRS 숫자는 센다
  }
  return out;
}

/** 한 달의 집계(합계 + 끝난 캠프 + 교회 행사) — 저장해 둔 값이 있으면 그것을, 없으면 새로 계산해서 저장한다. fresh 면 저장값을 쓰지 않는다.
 *  store: false 면 새로 계산한 값을 저장하지 않는다(대시보드 — 보고를 고칠 때 지운 저장값을 낡은 값으로 다시 채우지 않게)
 *  liveCrs: false 면 CRS 를 부르지 않는다 · readOnly: 캠프 자동 집계와 예전 보고 바꿔 저장을 하지 않고, 집계 저장이 실패해도 숫자는 돌려준다
 *  (둘 다 로그인 없이 부르는 /api/report-stats 용 — 밖에서 부른 요청이 KV 를 고쳐 쓰지 않게, 쓰지 않는 CRS 숫자는 건너뛴다) */
export async function aggregateOf(env, request, month, current, { fresh = false, reports = null, camps = null, store = true, liveCrs = true, readOnly = false } = {}) {
  if (!fresh) {
    const cached = await env.CAMP_KV.get(AGG_KEY(month), 'json');
    if (cached && cached.v === AGG_VERSION) return cached;
  }
  const list = reports || await loadMonth(env, month, { migrate: !readOnly });
  const monthCampList = camps || await monthCamps(env, request, month, undefined, { store: !readOnly });
  const agg = { v: AGG_VERSION, month, summary: addCampsToSummary(summarize(liveCrs ? await withLiveCrs(env, list, month, current) : list), monthCampList), camps: monthCampList, churchEvents: churchEvents(list), tagBreakdown: tagBreakdown(list), at: new Date().toISOString() };
  if (store) {
    try { await env.CAMP_KV.put(AGG_KEY(month), JSON.stringify(agg), { expirationTtl: aggTtlSeconds(month, current) }); }
    catch (error) { if (!readOnly) throw error; }   // 공개 창구: 한꺼번에 몰려 같은 키 쓰기가 막혀도 숫자는 보여 준다
  }
  return agg;
}

