/** 불렛포인트 동기화 창구 공통: 포털 로그인 확인과 JSON 응답 */
import { portalSession } from './hubAccounts.js';

/** 승인된 포털 계정이면 { email, name } (이름이 없으면 이메일), 아니면 null */
export async function bpSession(request, env) {
  let session = null;
  try { session = await portalSession(request, env); } catch { session = null; }
  if (!session) return null;
  return { email: session.email, name: session.name || session.email };
}

export function bpJson(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export const unauthorized = () => bpJson({ error: 'unauthorized' }, 401);
