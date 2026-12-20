/**
 * 캠프 서명 기록을 볼 수 있는 사람 — 서약서 서명 기록(/api/portal/agreements)과 부모님(보호자) 동의 현황(/api/portal/guardian-consents)이 같이 쓴다.
 *   포탈 admin/master → 보기 + 삭제(admin: true)
 *   캠프팀(2026-12-17 사용자: 캠프 관리자에서 캠프팀도 보게) → 보기만(admin: false)
 *     = 승인된 포탈 계정이면서 캠프 & 아웃리치 팀 명단(camp_members, 활성 · 역할 무관 — 고정 관리자 포함)에 있거나 신청자 목록 담당(isCampRegistrationEditor)
 *   그 밖에는 { res: 401/403 응답 }
 */
import { sessionFor, canWrite, error } from './portalResources.js';
import { campSession } from './campteamAuth.js';
import { portalSession } from './hubAccounts.js';
import { isCampRegistrationEditor } from './campRegistrationAccess.js';

export async function campRecordsGuard(env, request, { label = '서명 기록', tag = 'camp-records' } = {}) {
  if (!env.CAMP_KV) return { res: error('서버 설정이 필요합니다.', 500) };
  const session = await sessionFor(request, env);
  if (!session) return { res: error('포탈 로그인이 필요합니다.', 401) };
  if (canWrite(session)) return { session, admin: true };
  // 관리자가 아니면 승인된 포탈 계정인지 먼저 본다(토큰만 맞고 계정이 막힌 사람은 여기서 걸러진다)
  const member = await portalSession(request, env);
  if (member && isCampRegistrationEditor(member.email)) return { session, admin: false };
  const camp = member && env.DB ? await campSession(request, env).catch((e) => { console.error(`${tag}: camp_members lookup failed`, e); return null; }) : null;   // 캠프팀 명단(D1)
  if (camp && camp.campRole) return { session, admin: false };
  return { res: error(`${label}은 관리자와 캠프팀만 볼 수 있습니다.`, 403) };
}
