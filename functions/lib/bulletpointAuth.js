/** 불렛포인트 동기화 창구 공통: 포털 로그인 확인과 JSON 응답 */
import { portalSession } from './hubAccounts.js';

export function bpJson(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

/**
 * 승인된 포털 계정이면 { session: { email, name } } (이름이 없으면 이메일).
 * 아니면 { response: 401 }. 계정 저장소(KV)가 잠깐 오류를 내면 { response: 503 } —
 * 401을 주면 앱이 "로그인이 풀렸습니다"로 로그아웃하므로, 일시 오류는 서버 오류로 알린다.
 */
export async function requireSession(request, env) {
  let session;
  try {
    session = await portalSession(request, env);
  } catch {
    return { response: bpJson({ error: 'unavailable' }, 503) };
  }
  if (!session) return { response: bpJson({ error: 'unauthorized' }, 401) };
  return { session: { email: session.email, name: session.name || session.email } };
}
