/**
 * 차량 개인 사용 정산 — 개인용 운행 비용을 회계 담당자가 받았는지 확인하고 '정산 완료'로 닫는다.
 *
 * 흐름:  정산 대기(pending) → (운전자가 '보냈어요') 지불 확인 중(paid) → (회계 담당자가 입금 확인 후 '정산 완료') 정산 완료(settled)
 *        운전자가 누르지 않았어도 회계 담당자는 정산 대기에서 바로 정산 완료할 수 있다. 정산 완료는 회계 담당자가 되돌릴 수 있다.
 *
 * 저장: 버튼을 누를 때마다 CAMP_KV `car:settle:ev:{기록 id}:{시각}:{무작위}` 에 사건 { action, at, by, name, amountKrw } 하나를 새로 쓴다
 *        (값과 키 메타데이터 둘 다). 지금 상태는 사건들을 시각 순으로 따라가 만든다(foldEvents) — 동시에 눌러도 서로 덮어쓰지 않는다.
 *  - 운행 기록(car:usage:entry:*) 자체는 고치지 않는다. 사건이 없으면 '정산 대기'다.
 *  - 사건은 지우지 않는다. 되돌리기도 새 사건이라 누가 · 언제 · 무엇을 했는지 모두 남는다.
 *  - 정산 완료된 기록은 금액 · 사용 목적 · 날짜를 고칠 수 없다(functions/api/car/usage.js) — 회계 담당자가 되돌린 뒤 고친다.
 * 대상: 개인용이고, 운행 비용(합계)이 0원보다 크고, 운행 날짜가 SETTLE_FROM 이후인 기록(지금은 지난 기록 전부).
 * 권한: 정산 완료 · 되돌리기는 회계 담당자(ACCOUNTANT_EMAILS)만. '보냈어요'는 기록한 본인만. 일반 사용자는 자기 기록의 상태만 본다.
 */
import { ACCOUNTANT_EMAILS } from './expenses.js';
import { tripDateOf, withGapCharges } from './carCost.js';
import { listEntries } from './carUsage.js';

export const SETTLE_PREFIX = 'car:settle:ev:';   // + {기록 id}:{시각}:{무작위} — 한 번 누를 때마다 새 키(덮어쓰지 않는다)
const SUMMARY_KEY = 'car:settle-summary';           // 포탈 첫 화면 알림용 요약 캐시(1분)
/** 이 날짜(운행 날짜) 이후의 개인용 기록부터 정산 대상. 사용자 결정(2026-12-21): 지난 개인용 기록 전부 — 이미 낸 건은 회계 담당자가 정산 완료로 닫는다 */
export const SETTLE_FROM = '2020-01-01';

export const isAccountant = email => ACCOUNTANT_EMAILS.includes(String(email || '').trim().toLowerCase());

/** 정산 대상인 기록인가 (거리 없는 예전 기록은 withGapCharges 로 붙인 cost 를 쓴다) */
export const isSettleTarget = e => !!e && e.useType === 'personal' && Number(e.cost?.totalKrw) > 0 && tripDateOf(e) >= SETTLE_FROM;

/**
 * 누른 기록(사건)들을 시각 순으로 따라가 지금 상태를 만든다. 두 사람이 거의 동시에 눌러 서로 오래된 상태를 보고 저장했어도
 * 사건은 둘 다 남고, 그 순서에서 말이 되지 않는 사건(예: 정산 완료 뒤의 '보냈어요')은 상태를 바꾸지 않고 기록에만 남는다.
 */
export function foldEvents(events) {
  const rec = { status: 'pending', log: [] };
  [...events].sort((a, b) => String(a.at).localeCompare(String(b.at))).forEach(ev => {
    const cur = rec.status;
    let next = null;
    if (ev.action === 'paid' && cur === 'pending') { next = 'paid'; Object.assign(rec, { paidAt: ev.at, paidName: ev.name }); }
    else if (ev.action === 'unpaid' && cur === 'paid') { next = 'pending'; delete rec.paidAt; delete rec.paidName; }
    else if (ev.action === 'settle' && cur !== 'settled') { next = 'settled'; Object.assign(rec, { settledAt: ev.at, settledName: ev.name, settledKrw: ev.amountKrw }); }
    else if (ev.action === 'unsettle' && cur === 'settled') { next = rec.paidAt ? 'paid' : 'pending'; delete rec.settledAt; delete rec.settledName; delete rec.settledKrw; }
    if (next) rec.status = next;
    rec.log.push({ ...ev, from: cur, to: next || cur, ...(next ? {} : { ignored: true }) });
  });
  return rec;
}

const eventFromKey = async (env, k) => k.metadata?.action ? k.metadata : await env.CAMP_KV.get(k.name, 'json');

const LAST_PREFIX = 'car:settle:last:';   // + {기록 id} → 그 기록의 사건 전부(마지막으로 쓴 때 기준). 목록(list)은 최대 1분 늦게 보일 수 있어 직접 읽어 보탠다
const evKey = ev => `${ev.at}|${ev.action}|${ev.by}`;

/**
 * 정산 상태(id → 상태) — 사건은 키 메타데이터에 있어 목록 한 번으로 읽는다. id 를 주면 그 기록 것만.
 * fresh 에 준 기록들은 방금 쓴 사건이 목록에 아직 안 보일 수 있으니 last 키를 직접 읽어 합친다(버튼 처리 · 수정 잠금용).
 */
export async function readSettleRecords(env, id = '', fresh = id ? [id] : []) {
  const byId = new Map();
  const add = (eid, ev) => {
    if (!ev?.action) return;
    if (!byId.has(eid)) byId.set(eid, new Map());
    byId.get(eid).set(evKey(ev), ev);
  };
  let cursor;
  do {
    const page = await env.CAMP_KV.list({ prefix: SETTLE_PREFIX + (id ? `${id}:` : ''), limit: 1000, ...(cursor ? { cursor } : {}) });
    const events = await Promise.all(page.keys.map(k => eventFromKey(env, k)));
    page.keys.forEach((k, i) => add(k.name.slice(SETTLE_PREFIX.length).split(':')[0], events[i]));
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  const lasts = await Promise.all(fresh.map(eid => env.CAMP_KV.get(LAST_PREFIX + eid, 'json').catch(() => null)));
  fresh.forEach((eid, i) => (Array.isArray(lasts[i]) ? lasts[i] : []).forEach(ev => add(eid, ev)));
  return new Map([...byId].map(([eid, evs]) => [eid, foldEvents([...evs.values()])]));
}

/** 한 기록의 지금 정산 상태(pending · paid · settled) */
export const settleStatusOf = async (env, id) => (await readSettleRecords(env, id)).get(id)?.status || 'pending';

/** 사건 한 건 저장(새 키 — 이전 사건은 그대로) + 그 기록의 last 키. rec 는 저장 전 상태(readSettleRecords 결과).
 *  첫 화면 요약 캐시는 여기서 비우지 않는다 — 여러 건이면 끝난 뒤 clearSettleSummary 를 한 번 부른다 */
export async function saveSettleEvent(env, entryId, ev, rec) {
  const key = `${SETTLE_PREFIX}${entryId}:${ev.at}:${crypto.randomUUID().slice(0, 8)}`;
  await env.CAMP_KV.put(key, JSON.stringify(ev), { metadata: ev });
  const past = (rec?.log || []).map(({ from, to, ignored, ...e }) => e);
  await env.CAMP_KV.put(LAST_PREFIX + entryId, JSON.stringify([...past, ev]));
}
export const clearSettleSummary = env => env.CAMP_KV.delete(SUMMARY_KEY).catch(() => {});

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
 * 누를 수 있는지 확인하고 저장할 사건을 만든다 — action: paid(본인) · unpaid(본인) · settle(회계) · unsettle(회계)
 * 돌려주는 값: { event, rec(사건을 더한 뒤 상태) } 또는 { error, status }
 */
export function applySettleAction(entry, rec, action, session, now = new Date().toISOString()) {
  const cur = rec?.status === 'paid' || rec?.status === 'settled' ? rec.status : 'pending';
  const own = entry.userEmail === session.email;
  const acct = isAccountant(session.email);
  if (action === 'paid' || action === 'unpaid') {
    if (!own) return { error: '본인이 기록한 운행만 표시할 수 있습니다.', status: 403 };
    if (action === 'paid' && cur !== 'pending') return { error: cur === 'settled' ? '이미 정산이 끝난 기록입니다.' : '이미 보냈다고 표시했어요.', status: 409 };
    if (action === 'unpaid' && cur !== 'paid') return { error: '보냈다고 표시한 기록만 취소할 수 있습니다.', status: 409 };
  } else if (action === 'settle' || action === 'unsettle') {
    if (!acct) return { error: '회계 담당자만 정산 완료를 처리할 수 있습니다.', status: 403 };
    if (action === 'settle' && cur === 'settled') return { error: '이미 정산 완료된 기록입니다.', status: 409 };
    if (action === 'unsettle' && cur !== 'settled') return { error: '정산 완료된 기록만 되돌릴 수 있습니다.', status: 409 };
  } else return { error: '잘못된 요청입니다.', status: 400 };
  const past = (rec?.log || []).map(({ from, to, ignored, ...ev }) => ev);
  // 시각은 늘 앞 사건보다 뒤 — 같은 순간에 눌렀거나 서버 시계가 조금 달라도 순서가 바뀌거나 한 건으로 합쳐지지 않게
  const last = past.reduce((max, ev) => Math.max(max, Date.parse(ev.at) || 0), 0);
  const at = Date.parse(now) > last ? now : new Date(last + 1).toISOString();
  const event = { action, at, by: session.email, name: session.name || session.email, amountKrw: Number(entry.cost?.totalKrw) || 0 };
  return { event, rec: foldEvents([...past, event]) };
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

/** 포탈 첫 화면 알림 — 회계 담당자에게만 { count, totalKrw, paid }, 정산할 건이 없거나 회계 담당자가 아니면 null.
 *  운행 기록 전체를 읽어야 해서 요약을 1분 캐시한다(정산 버튼을 누르면 바로 비운다) */
export async function settleAlertFor(env, email) {
  if (!isAccountant(email)) return null;
  let sum = await env.CAMP_KV.get(SUMMARY_KEY, 'json').catch(() => null);
  if (!sum) {
    const [targets, records] = await Promise.all([settleTargets(env), readSettleRecords(env)]);
    sum = settleSummary(targets, records);
    await env.CAMP_KV.put(SUMMARY_KEY, JSON.stringify(sum), { expirationTtl: 60 }).catch(() => {});   // 1분(KV 최소값) — 목록이 늦게 보여도 오래 남지 않게
  }
  return sum.count ? sum : null;
}
