/**
 * 캠프 신청 인원 세기 — 관리 화면(functions/api/admin/registrations.js)과 신청(functions/api/register.js)이 같은 기준을 쓴다.
 *
 * 연합캠프(countsOnSubmit)는 신청이 들어오자마자 센다:
 *  - 교회 단체는 학생 이름이 들어오기 전에도 적어 낸 인원(groupCount)만큼 센다. 이름이 더 많이 들어오면 이름 수.
 *  - 예약금 확인을 기다리지 않는다(연합캠프는 예약금이 없다).
 * 신청할 때마다 신청 기록 전체를 다시 세어 camp:<id>:submissions 에 둔다(예전 값이 어긋나 있어도 바로잡힌다).
 * KV 목록은 다른 곳에서 방금 쓴 기록이 잠깐(최대 1분쯤) 안 보일 수 있어, 거의 동시에 들어온 신청은 다음 신청이나
 * 관리 화면을 열 때까지 잠깐 덜 셀 수 있다(다음에 다시 셀 때 저절로 맞는다 — 카운터를 바닥값으로 붙잡으면 반대로 너무 큰 값이
 * 남아 신청으로는 다시 내려가지 않으므로 그렇게 하지 않는다). 지우기 · 되살리기 · 명단 고치기는 관리 화면이 같은 기준으로 다시 센다.
 * 공개 화면에는 인원 수만 나간다(이름 · 연락처는 나가지 않는다).
 */
import { countsOnSubmit } from './winterCampPolicy.js';

/** 이 기준으로 한 번이라도 다시 센 적이 있는지(배포 직후 첫 공개 조회 때 한 번 세려고) */
export const headcountMarkKey = campId => `camp:${campId}:headcount:v1`;

const toInt = v => Math.max(parseInt(v, 10) || 0, 0);

/** 신청 한 건이 차지하는 자리 { total, male, female } — 스태프 지원은 0 */
export function registrationSpots(reg) {
  if (!reg || reg.registrationType === 'staff') return { total: 0, male: 0, female: 0 };
  if (reg.registrationType === 'group') {
    const participants = Array.isArray(reg.participants) ? reg.participants : [];
    const named = participants.filter(p => p && String(p.name || '').trim());
    const namedMale = named.filter(p => p.gender === 'male').length;
    const namedFemale = named.filter(p => p.gender === 'female').length;
    // 다른 캠프의 단체 신청은 이름이 실제로 입력된 인원만 정원에 반영한다(명단 추후 제출은 이름이 들어올 때까지 0명)
    if (!countsOnSubmit(reg.campId)) return { total: named.length, male: namedMale, female: namedFemale };
    const total = Math.max(named.length, toInt(reg.groupCount));
    if (named.length >= total) return { total, male: namedMale, female: namedFemale };
    return { total, male: Math.max(namedMale, toInt(reg.maleCount)), female: Math.max(namedFemale, toInt(reg.femaleCount)) };
  }
  return { total: 1, male: reg.gender === 'male' ? 1 : 0, female: reg.gender === 'female' ? 1 : 0 };
}

/** 홈페이지 신청 현황에 반영되는 신청인지 — 보통은 예약금이 확인된 신청(예약금 수납 · 최종 확정), 연합캠프는 들어온 신청 모두 */
export function countsTowardGauge(reg) {
  if (!reg || reg.registrationType === 'staff') return false;
  if (countsOnSubmit(reg.campId)) return true;
  if (reg.status === 'deposit' || reg.status === 'confirmed') return true;
  return reg.status === undefined && reg.confirmed === true;
}

export function sumSpots(regs) {
  return regs.reduce((acc, reg) => {
    const s = registrationSpots(reg);
    acc.total += s.total; acc.male += s.male; acc.female += s.female;
    return acc;
  }, { total: 0, male: 0, female: 0 });
}

/**
 * 연합캠프 인원을 신청 기록 전체에서 다시 센다. KV 목록은 방금 쓴 값이 바로 안 보일 수 있으므로
 * upsert(방금 저장한 신청) · removeRegId(방금 지운 신청)로 알려 준다. 값이 바뀐 때만 쓴다(KV 쓰기 한도).
 */
export async function recountHeadcount(env, campId, { upsert = null, removeRegId = '' } = {}) {
  if (!countsOnSubmit(campId)) return null;
  const prefix = `camp:${campId}:reg:`;
  const keys = [];
  let cursor;
  do {
    const page = await env.CAMP_KV.list({ prefix, ...(cursor ? { cursor } : {}) });
    keys.push(...page.keys.map(k => k.name));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  const skip = new Set([removeRegId, upsert && upsert.regId].filter(Boolean).map(id => prefix + id));
  const regs = await Promise.all(keys.filter(k => !skip.has(k)).map(k => env.CAMP_KV.get(k, 'json').catch(() => null)));
  if (upsert && upsert.regId !== removeRegId) regs.push(upsert);
  const totals = sumSpots(regs.filter(Boolean).map(reg => ({ ...reg, campId: reg.campId || campId })));
  const want = {
    [`camp:${campId}:submissions`]: String(totals.total),
    [`camp:${campId}:submissions:male`]: String(totals.male),
    [`camp:${campId}:submissions:female`]: String(totals.female),
    [`camp:${campId}:count`]: String(totals.total),
    [`camp:${campId}:count:male`]: String(totals.male),
    [`camp:${campId}:count:female`]: String(totals.female),
    [headcountMarkKey(campId)]: '1',
  };
  await Promise.all(Object.entries(want).map(async ([key, value]) => {
    if (await env.CAMP_KV.get(key) !== value) await env.CAMP_KV.put(key, value);
  }));
  return totals;
}
