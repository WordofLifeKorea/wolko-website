/**
 * GET /api/report-stats?quarter=YYYY-qN — 선교보고 웹 기사의 "복음 성과" 차트에 쓰는 분기 숫자 (로그인 없이 누구나)
 *
 * 포탈 복음 통계(/api/portal/gospel-stats)와 같은 달별 집계(보고 + 끝난 캠프 + 교회 행사, 평택·제주 합계)를 그대로 쓴다.
 * 밖으로는 달마다 세 숫자만 낸다 — 이름 · 이메일 · 교회 · 캠프 이름 같은 것은 내보내지 않는다.
 *   reach       복음 도달 인원(functions/lib/gospelGoals.js 의 정의: 개인 전도 + 캠프 참석 + 행사 참석 + 전도지 + SNS)
 *   salvations  구원(개인 전도 + 캠프 + 전도 행사)
 *   dedications 헌신(개인 전도 + 캠프 + 전도 행사)
 * 아직 오지 않은 달은 빼고, 진행 중인 달이 들어 있으면 partial: true. 10분 동안 캐시한다.
 */
import { aggregateOf } from './portal/gospel-stats.js';
import { currentMonthKst } from '../lib/gospelStats.js';
import { reachOf } from '../lib/gospelGoals.js';

const QUARTER_RE = /^(\d{4})-q([1-4])$/;
const CACHE_SECONDS = 600;
const sum = (totals, ids) => ids.reduce((n, id) => n + (Number(totals?.[id]) || 0), 0);

/** 한 달 집계(summary.all) → 차트 한 칸 */
export function monthRow(month, totals) {
  return {
    month,
    reach: reachOf(totals),
    salvations: sum(totals, ['salvation', 'campSalvations', 'eeSalvations']),
    dedications: sum(totals, ['dedication', 'campDedications', 'eeDedications']),
  };
}

/** 'YYYY-qN' → 그 분기의 달 가운데 이미 시작한 달 */
export function quarterMonths(quarter, current) {
  const m = QUARTER_RE.exec(String(quarter || ''));
  if (!m) return null;
  const first = (Number(m[2]) - 1) * 3 + 1;
  return [0, 1, 2].map(i => `${m[1]}-${String(first + i).padStart(2, '0')}`).filter(month => month <= current);
}

export async function onRequestGet({ env, request, waitUntil }) {
  const url = new URL(request.url);
  const quarter = String(url.searchParams.get('quarter') || '').toLowerCase();
  const current = currentMonthKst();
  const months = quarterMonths(quarter, current);
  if (!months) return Response.json({ error: 'quarter 는 2026-q4 꼴로 적어 주세요.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  if (!months.length) return Response.json({ error: '아직 오지 않은 분기예요.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });

  const cache = globalThis.caches?.default;
  const cacheKey = new Request(`${url.origin}/api/report-stats?quarter=${quarter}`);
  const hit = cache && await cache.match(cacheKey).catch(() => null);
  if (hit) return hit;

  const aggs = await Promise.all(months.map(month => aggregateOf(env, request, month, current)));
  const rows = aggs.map(a => monthRow(a.month, a.summary?.all));
  const totals = rows.reduce((t, r) => ({ reach: t.reach + r.reach, salvations: t.salvations + r.salvations, dedications: t.dedications + r.dedications }), { reach: 0, salvations: 0, dedications: 0 });
  const res = Response.json(
    { quarter, months: rows, totals, partial: months.length < 3 || months.includes(current), updatedAt: new Date().toISOString() },
    { headers: { 'Cache-Control': `public, max-age=${CACHE_SECONDS}` } },
  );
  if (cache) {
    const put = cache.put(cacheKey, res.clone()).catch(() => {});
    if (typeof waitUntil === 'function') waitUntil(put); else await put;
  }
  return res;
}
