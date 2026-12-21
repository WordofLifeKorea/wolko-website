/**
 * 차량 개인 사용 정산 — 개인용 운행 비용을 회계 담당자가 받았는지 확인하고 '정산 완료'로 닫는다.
 *
 * 흐름:  정산 대기(pending) → (운전자가 '보냈어요') 지불 확인 중(paid) → (회계 담당자가 입금 확인 후 '정산 완료') 정산 완료(settled)
 *        운전자가 누르지 않았어도 회계 담당자는 정산 대기에서 바로 정산 완료할 수 있다. 정산 완료는 회계 담당자가 되돌릴 수 있다.
 *
 * 저장: CAMP_KV `car:settle:{기록 id}` = { status, paidAt, paidBy, paidName, settledAt, settledBy, settledName, settledKrw, log[] }
 *  - 운행 기록(car:usage:entry:*) 자체는 고치지 않는다. 정산 기록이 없으면 '정산 대기'다.
 *  - 정산 기록은 지우지 않는다. 되돌리기도 상태만 바꾸고 log 에 누가 · 언제 · 무엇을 했는지 남긴다(지난 50번까지).
 * 대상: 개인용이고, 운행 비용(합계)이 0원보다 크고, 운행 날짜가 SETTLE_FROM 이후인 기록(지금은 지난 기록 전부).
 * 권한: 정산 완료 · 되돌리기는 회계 담당자(ACCOUNTANT_EMAILS)만. '보냈어요'는 기록한 본인만. 일반 사용자는 자기 기록의 상태만 본다.
 */
import { ACCOUNTANT_EMAILS } from './expenses.js';
import { tripDateOf, withGapCharges } from './carCost.js';
import { listEntries } from './carUsage.js';

export const SETTLE_PREFIX = 'car:settle:';
/** 이 날짜(운행 날짜) 이후의 개인용 기록부터 정산 대상. 사용자 결정(2026-12-21): 지난 개인용 기록 전부 — 이미 낸 건은 회계 담당자가 정산 완료로 닫는다 */
export const SETTLE_FROM = '2020-01-01';
const MAX_LOG = 50;

export const isAccountant = email => ACCOUNTANT_EMAILS.includes(String(email || '').trim().toLowerCase());

/** 정산 대상인 기록인가 (거리 없는 예전 기록은 withGapCharges 로 붙인 cost 를 쓴다) */
export const isSettleTarget = e => !!e && e.useType === 'personal' && Number(e.cost?.totalKrw) > 0 && tripDateOf(e) >= SETTLE_FROM;

/** 정산 기록 전부 (id → 기록) */
export async function readSettleRecords(env) {
  const out = new Map();
  let cursor;
  do {
    const page = await env.CAMP_KV.list({ prefix: SETTLE_PREFIX, limit: 1000, ...(cursor ? { cursor } : {}) });
    const values = await Promise.all(page.keys.map(k => env.CAMP_KV.get(k.name, 'json')));
    page.keys.forEach((k, i) => { if (values[i]) out.set(k.name.slice(SETTLE_PREFIX.length), values[i]); });
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return out;
}

/** 화면에 보낼 정산 상태 */
export function settleView(entry, rec) {
  const status = rec?.status === 'paid' || rec?.status === 'settled' ? rec.status : 'pending';
  const amountKrw = Number(entry.cost?.totalKrw) || 0;
  return {
    status, amountKrw,
    ...(rec?.paidAt && status !== 'pending' ? { paidAt: rec.paidAt, paidName: rec.paidName || '' } : {}),
    ...(status === 'settled' ? { settledAt: rec.settledAt, settledName: rec.settledName || '', settledKrw: rec.settledKrw ?? amountKrw, ...(rec.settledKrw != null && rec.settledKrw !== amountKrw ? { amountChanged: true } : {}) } : {}),
  };
}

/**
 * 상태 바꾸기 — action: paid(본인) · unpaid(본인) · settle(회계) · unsettle(회계)
 * 돌려주는 값: { rec } 또는 { error, status }
 */
export function applySettleAction(entry, rec, action, session, now = new Date().toISOString()) {
  const cur = rec?.status === 'paid' || rec?.status === 'settled' ? rec.status : 'pending';
  const own = entry.userEmail === session.email;
  const acct = isAccountant(session.email);
  let next;
  if (action === 'paid' || action === 'unpaid') {
    if (!own) return { error: '본인이 기록한 운행만 표시할 수 있습니다.', status: 403 };
    if (action === 'paid' && cur !== 'pending') return { error: cur === 'settled' ? '이미 정산이 끝난 기록입니다.' : '이미 보냈다고 표시했어요.', status: 409 };
    if (action === 'unpaid' && cur !== 'paid') return { error: '보냈다고 표시한 기록만 취소할 수 있습니다.', status: 409 };
    next = action === 'paid' ? 'paid' : 'pending';
  } else if (action === 'settle' || action === 'unsettle') {
    if (!acct) return { error: '회계 담당자만 정산 완료를 처리할 수 있습니다.', status: 403 };
    if (action === 'settle' && cur === 'settled') return { error: '이미 정산 완료된 기록입니다.', status: 409 };
    if (action === 'unsettle' && cur !== 'settled') return { error: '정산 완료된 기록만 되돌릴 수 있습니다.', status: 409 };
    next = action === 'settle' ? 'settled' : (rec?.paidAt ? 'paid' : 'pending');
  } else return { error: '잘못된 요청입니다.', status: 400 };
  const amountKrw = Number(entry.cost?.totalKrw) || 0;
  const name = session.name || session.email;
  const out = { ...(rec || {}), status: next };
  if (action === 'paid') Object.assign(out, { paidAt: now, paidBy: session.email, paidName: name });
  if (action === 'unpaid') { delete out.paidAt; delete out.paidBy; delete out.paidName; }
  if (action === 'settle') Object.assign(out, { settledAt: now, settledBy: session.email, settledName: name, settledKrw: amountKrw });
  if (action === 'unsettle') { delete out.settledAt; delete out.settledBy; delete out.settledName; delete out.settledKrw; }
  out.log = [...(Array.isArray(rec?.log) ? rec.log : []), { at: now, by: session.email, name, action, from: cur, to: next, amountKrw }].slice(-MAX_LOG);
  return { rec: out };
}

/** 회계 담당자에게 보일 요약 — 아직 정산 완료되지 않은 건수 · 금액 (운전자가 보냈다고 한 건수 따로) */
export function settleSummary(targets, records) {
  let count = 0, totalKrw = 0, paid = 0;
  targets.forEach(e => {
    const st = settleView(e, records.get(e.id)).status;
    if (st === 'settled') return;
    count += 1; totalKrw += Number(e.cost.totalKrw) || 0;
    if (st === 'paid') paid += 1;
  });
  return { count, totalKrw, paid };
}

/** 정산 대상 기록(거리 없는 예전 기록은 앞뒤 계기판으로 계산한 금액까지 붙여서) */
export async function settleTargets(env, all = null) {
  const entries = all || await listEntries(env);
  const maybe = entries.filter(e => e.useType === 'personal' && tripDateOf(e) >= SETTLE_FROM);
  if (!maybe.length) return [];
  return (await withGapCharges(env, entries, maybe)).filter(isSettleTarget);
}

/** 포탈 첫 화면 알림 — 회계 담당자에게만 { count, totalKrw, paid }, 정산할 건이 없거나 회계 담당자가 아니면 null */
export async function settleAlertFor(env, email) {
  if (!isAccountant(email)) return null;
  const [targets, records] = await Promise.all([settleTargets(env), readSettleRecords(env)]);
  const sum = settleSummary(targets, records);
  return sum.count ? sum : null;
}
