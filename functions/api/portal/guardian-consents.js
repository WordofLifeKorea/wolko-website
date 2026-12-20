/**
 * 부모님(보호자) 동의 현황 — 캠프 크루(미성년자) 지원서마다 보호자 동의 링크를 보냈는지, 보호자가 언제 누구 이름으로 동의(서명)했는지.
 *   보호자 동의는 지원할 때 보호자에게 문자 · 이메일로 간 링크(/camp-register/consent/?t=…)에서 보호자 성함을 서명으로 적고 동의한다(손 서명 그림은 없다).
 *   기록은 CAMP_KV 의 지원서(camp:<캠프>:reg:<지원ID>) 안 parentConsent 에 있고, 지원 한 건마다 staff-consent:<토큰> 이 하나 있다(functions/lib/staffCrew.js).
 * 볼 수 있는 사람: 서약서 서명 기록과 같다(관리자 · 마스터 · 캠프팀, functions/lib/campRecordsAccess.js). 이 API 는 보기만 한다 — 고치거나 지우는 길이 없다.
 *   (동의 링크 다시 보내기 · 수락은 캠프 관리자의 스태프 목록에서, 지원서 삭제는 신청자 목록의 휴지통에서 한다)
 * GET /api/portal/guardian-consents?access=1   볼 수 있는지만 — { ok } (캠프 관리자의 버튼 표시용)
 * GET /api/portal/guardian-consents            목록 — { items: [...], truncated, terms }
 */
import { campRecordsGuard } from '../../lib/campRecordsAccess.js';
import { CONSENT_TERMS, CONSENT_CONFIRM_KO, CONSENT_TERMS_VERSION, ROLE_LABEL } from '../../lib/staffCrew.js';

const H = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
const CONSENT_PREFIX = 'staff-consent:';   // 'staff-consent-app:' 는 ':' 앞이 달라 걸리지 않는다

/** 지원 한 건(여러 캠프에 나뉘어 저장된 지원서들)을 목록의 한 줄로 */
export function consentRow(info, regs) {
  const live = regs.filter(Boolean);
  if (!live.length) return null;   // 지원서가 모두 지워졌으면(취소 등) 동의 링크처럼 목록에서도 뺀다
  // 동의는 모든 지원서에 같이 기록되지만, 하나라도 동의로 되어 있으면 그 기록을 쓴다
  const signed = live.find((r) => r.parentConsent?.status === 'agreed');
  const r0 = signed || live[0];
  const c = r0.parentConsent || {};
  return {
    id: String(r0.applicationId || info.applicationId || ''),
    role: r0.role || 'crew',
    roleLabel: ROLE_LABEL[r0.role || 'crew'] || '크루',
    name: r0.name || info.applicantName || '',
    email: r0.email || '',
    phone: r0.phone || '',
    birthDate: r0.birthDate || '',
    gender: r0.gender || '',
    camps: live.map((r) => ({ id: r.campId || '', title: r.campTitleKo || r.campId || '', accepted: !!r.accepted })),
    guardianName: r0.guardianName || info.guardianName || '',
    guardianRelation: r0.guardianRelation || '',
    guardianPhone: r0.guardianPhone || '',
    guardianEmail: r0.guardianEmail || '',
    status: signed ? 'agreed' : 'pending',
    requestedAt: c.requestedAt || info.createdAt || r0.registeredAt || null,
    sentVia: Array.isArray(c.sentVia) ? c.sentVia : [],
    lastSentAt: c.lastSentAt || null,
    agreedAt: signed ? c.agreedAt || null : null,
    signerName: signed ? c.signerName || '' : '',
    termsVersion: signed ? c.termsVersion || CONSENT_TERMS_VERSION : '',   // 버전 저장 전 동의는 첫 버전(그때까지 문구가 그대로였다)
    registeredAt: r0.registeredAt || null,
  };
}

/** 여러 키를 한 번에 읽는다 — KV 묶음 읽기(최대 100개씩, 한 번의 작업으로 센다). 묶음 읽기를 못 하는 저장소(테스트의 가짜 KV 등)면 하나씩 */
async function getMany(kv, keys) {
  const out = new Map();
  for (let i = 0; i < keys.length; i += 100) {
    const chunk = keys.slice(i, i + 100);
    let got = null;
    try { got = await kv.get(chunk, 'json'); } catch (e) { got = null; }
    if (got instanceof Map) { for (const k of chunk) out.set(k, got.get(k) ?? null); continue; }
    const vals = await Promise.all(chunk.map((k) => kv.get(k, 'json')));
    chunk.forEach((k, j) => out.set(k, vals[j]));
  }
  return out;
}

async function listConsents(env) {
  const items = [];
  let cursor, complete = false;
  for (let page = 0; page < 50; page++) {
    const res = await env.CAMP_KV.list({ prefix: CONSENT_PREFIX, cursor, limit: 1000 });
    // 지원 한 건마다 링크 정보 1개 + 캠프별 지원서 — 크루 지원이 쌓여도 한 요청의 KV 작업 수가 넘치지 않게 묶어서 읽는다
    const infos = await getMany(env.CAMP_KV, (res.keys || []).map((k) => k.name));
    const regKey = (ref) => `camp:${ref.campId}:reg:${ref.regId}`;
    const list = [...infos.values()].filter((info) => info && Array.isArray(info.regs));
    const regs = await getMany(env.CAMP_KV, [...new Set(list.flatMap((info) => info.regs.map(regKey)))]);
    for (const info of list) {
      const row = consentRow(info, info.regs.map((ref) => regs.get(regKey(ref))));
      if (row) items.push(row);
    }
    if (res.list_complete || !res.cursor) { complete = true; break; }
    cursor = res.cursor;
  }
  // 아직 동의하지 않은 지원을 먼저, 그 안에서는 최근 지원부터
  items.sort((a, b) => (a.status === b.status ? 0 : a.status === 'pending' ? -1 : 1) || String(b.registeredAt || '').localeCompare(String(a.registeredAt || '')));
  return { items, truncated: !complete };
}

export async function onRequestGet({ env, request }) {
  const g = await campRecordsGuard(env, request, { label: '부모님 동의 기록', tag: 'guardian-consents' });
  if (g.res) return g.res;
  const url = new URL(request.url);
  if (url.searchParams.get('access')) return Response.json({ ok: true }, { headers: H });
  const { items, truncated } = await listConsents(env);
  return Response.json({ items, truncated, terms: CONSENT_TERMS.map((t) => t.ko), termsVersion: CONSENT_TERMS_VERSION, confirm: CONSENT_CONFIRM_KO }, { headers: H });
}
