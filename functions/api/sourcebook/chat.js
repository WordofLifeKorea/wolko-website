/**
 * POST /api/sourcebook/chat — WOLKO Publisher 오른쪽 「Claude 대화」 (포탈 계정 누구나)
 * Headers: Authorization: Bearer <포탈 세션 토큰>
 * Body: { messages: [{ role: 'user'|'assistant', content }], context?: 지금 앱 화면(책·과·고칠 수 있는 글) }
 * 응답: 성공하면 application/x-ndjson 스트림 (한 줄에 하나: text · thinking · ping · reset · done · error — functions/lib/sourcebookChat.js)
 *       실패하면 JSON { error, retryAfter? } 와 상태 코드.
 * 한 사람이 한 시간에 CHAT_PER_HOUR 번까지. 키는 서버 비밀값에만 있다.
 */
import { portalSession } from '../../lib/hubAccounts.js';
import { json, LOGIN, options } from '../../lib/sourcebookHttp.js';
import { CHAT_PER_HOUR, validateChat, claimChat, streamChat } from '../../lib/sourcebookChat.js';

export const onRequestOptions = options('POST');

export async function onRequestPost({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  let b;
  try { b = await request.json(); } catch { return json({ error: '잘못된 요청 형식이에요.' }, 400); }
  const input = validateChat(b);
  if (input.error) return json({ error: input.error }, 400);
  if (!env.ANTHROPIC_API_KEY) return json({ error: '서버에 Claude 키가 아직 설정되지 않았어요.' }, 503);
  // 횟수 자리부터 잡는다 (보낸 뒤 세면 한꺼번에 보낸 것을 막지 못한다)
  let claimed;
  try { claimed = await claimChat(env, s.email); } catch { return json({ error: '서버가 잠시 답하지 못했어요. 조금 뒤 다시 보내 주세요.' }, 503); }
  if (!claimed) {
    return json({ error: `Claude 대화는 한 사람이 한 시간에 ${CHAT_PER_HOUR}번까지 보낼 수 있어요. 잠시 뒤 다시 보내 주세요.`, retryAfter: 600 }, 429);
  }
  const r = await streamChat(env, input);
  if (!r.ok) return json({ error: r.error, retryAfter: r.retryAfter }, r.status);
  return new Response(r.stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', 'X-Accel-Buffering': 'no' },
  });
}
