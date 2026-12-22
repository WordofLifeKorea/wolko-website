/**
 * 차량 개인 사용 정산 (functions/lib/carSettle.js 참고)
 *  GET  /api/car/settle            → 회계 담당자: 정산 대상 전체 / 그 밖의 사람: 자기 기록만
 *       { canSettle, from, summary, items: [{ id, tripDate, vehicleName, userName, userEmail, km, splitCount, splitNote, settle }] }
 *  POST /api/car/settle { id, action }  action: paid · unpaid(기록한 본인) / settle · unsettle(회계 담당자)
 *  POST /api/car/settle { ids: [...], action: 'settle' }  여러 건 한꺼번에 정산 완료(회계 담당자, 50건까지)
 */
import { fileKV } from '../../lib/nasFileKV.js';
import { ENTRY_PREFIX, fail, listEntries, usageSession } from '../../lib/carUsage.js';
import { tripDateOf, withGapCharges } from '../../lib/carCost.js';
import { SETTLE_FROM, applySettleAction, isAccountant, isSettleTarget, readSettleRecords, saveSettleEvent, clearSettleSummary, settleSummary, settleTargets, settleView } from '../../lib/carSettle.js';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const MAX_BULK = 50;   // 한 건마다 KV 읽기 · 쓰기가 몇 번씩 — 요청 하나의 KV 한도(1000) 안에 넉넉히

const item = (e, rec) => ({
  id: e.id, tripDate: tripDateOf(e), vehicleId: e.vehicleId, vehicleName: e.vehicleName, userName: e.userName, userEmail: e.userEmail,   // userEmail: 회계 화면이 사람별로 묶는 기준(본인 · 회계 담당자에게만 나간다)
  km: e.tripKm ?? e.autoKm?.km ?? null, ...(e.splitNote ? { splitNote: e.splitNote, splitCount: e.cost?.splitCount || e.splitCount || 1 } : {}),
  settle: settleView(e, rec),
});

export async function onRequestGet({ env, request }) {
  const session = await usageSession(request, env);
  if (!session) return fail('포탈 로그인이 필요합니다.', 401);
  const canSettle = isAccountant(session.email);
  const [targets, records] = await Promise.all([settleTargets(env), readSettleRecords(env)]);
  const shown = canSettle ? targets : targets.filter(e => e.userEmail === session.email);
  const items = shown.map(e => item(e, records.get(e.id)))
    .sort((a, b) => b.tripDate.localeCompare(a.tripDate));
  return Response.json({ canSettle, from: SETTLE_FROM, summary: settleSummary(shown, records), items }, { headers: NO_STORE });
}

export async function onRequestPost({ env, request }) {
  const session = await usageSession(request, env);
  if (!session) return fail('포탈 로그인이 필요합니다.', 401);
  let body;
  try { body = await request.json(); } catch { return fail('잘못된 요청입니다.'); }
  // 여러 건 한꺼번에 정산 완료(회계 담당자만) — 이미 낸 지난 기록을 한 번에 닫을 때. 이미 정산 완료된 건은 건너뛴다
  if (Array.isArray(body?.ids)) {
    if (!isAccountant(session.email)) return fail('회계 담당자만 정산 완료를 처리할 수 있습니다.', 403);
    if (body.action !== 'settle') return fail('여러 건은 정산 완료만 할 수 있습니다.');
    const ids = [...new Set(body.ids.map(String))].filter(Boolean);
    if (!ids.length) return fail('정산할 기록을 골라 주세요.');
    if (ids.length > MAX_BULK) return fail(`한 번에 ${MAX_BULK}건까지 처리할 수 있습니다.`);
    // 고른 기록만 읽는다(전체 기록은 거리 없는 예전 기록의 금액을 계산할 때만 한 번)
    const records = await readSettleRecords(env, '', ids);
    let all = null;
    const items = [], skipped = [];
    for (const id of ids) {
      let entry = await fileKV(env).get(`${ENTRY_PREFIX}${id}`, 'json');
      if (entry && !entry.cost && entry.tripKm == null) { all = all || await listEntries(env); [entry] = await withGapCharges(env, all, [entry]); }
      if (!isSettleTarget(entry)) { skipped.push(id); continue; }
      const out = applySettleAction(entry, records.get(id), 'settle', session);
      if (out.error) { skipped.push(id); continue; }
      const event = { ...out.event, bulk: true };
      await saveSettleEvent(env, id, event, records.get(id));
      items.push(item(entry, out.rec));
    }
    if (items.length) await clearSettleSummary(env);
    return Response.json({ items, skipped }, { headers: NO_STORE });
  }
  const id = String(body?.id || '');
  const action = String(body?.action || '');
  let entry = id ? await fileKV(env).get(`${ENTRY_PREFIX}${id}`, 'json') : null;
  if (!entry) return fail('기록을 찾을 수 없습니다.', 404);
  // 다른 사람의 기록은 회계 담당자만 다룰 수 있다(무엇이 있는지도 알려 주지 않는다)
  if (entry.userEmail !== session.email && !isAccountant(session.email)) return fail('본인이 기록한 운행만 볼 수 있습니다.', 403);
  if (!entry.cost && entry.tripKm == null) [entry] = await withGapCharges(env, await listEntries(env), [entry]);
  if (!isSettleTarget(entry)) return fail('정산 대상인 개인용 운행이 아닙니다.', 409);
  const rec = (await readSettleRecords(env, id)).get(id);
  const out = applySettleAction(entry, rec, action, session);
  if (out.error) return fail(out.error, out.status);
  await saveSettleEvent(env, id, out.event, rec);
  await clearSettleSummary(env);
  return Response.json({ item: item(entry, out.rec) }, { headers: NO_STORE });
}
