/**
 * POST /api/sourcebook/revise
 * Headers: Authorization: Bearer <포탈 세션 토큰>
 * Body: { docTitle?, type, source, current, note, before?, after? }
 *   source  — 영어 원문, current — 지금 번역, note — 책자 미리보기에서 남긴 메모, before/after — 앞뒤 문단(흐름)
 * 응답: { text, explanation }
 * 책자를 보며 찍어 둔 메모대로 그 문단 하나만 고친 안을 돌려준다. 반영 여부는 프로그램에서 사람이 정한다.
 */
import { portalSession } from '../../lib/hubAccounts.js';
import { askSourcebook } from '../../lib/sourcebookClaude.js';

const CORS = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
const json = (body, status = 200) => Response.json(body, { status, headers: CORS });
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

export const REVISE_SCHEMA = {
  type: 'object',
  properties: { text: { type: 'string' }, explanation: { type: 'string' } },
  required: ['text', 'explanation'],
  additionalProperties: false,
};

export function buildReviseMessage(i) {
  return [
    i.docTitle ? `문서: ${i.docTitle}` : '',
    `문단 종류: ${i.type || '본문'}`,
    `영어 원문:\n${i.source}`,
    `지금 한국어 번역:\n${i.current}`,
    i.before ? `바로 앞 문단(참고만):\n${i.before}` : '',
    i.after ? `바로 뒤 문단(참고만):\n${i.after}` : '',
    `편집자 메모:\n${i.note}`,
    '메모대로 이 문단 하나만 고쳐 주세요. 메모가 말하지 않은 부분은 되도록 그대로 두고, 원문의 뜻에서 벗어나지 마세요. text 에는 고친 문단 전체를, explanation 에는 무엇을 왜 바꿨는지 한두 문장으로 써 주세요. 메모를 따르면 원문의 뜻이 달라지거나 신학적으로 문제가 되면 고치지 말고 text 에 지금 번역을 그대로 두고 explanation 에 이유를 쓰세요.',
  ].filter(Boolean).join('\n\n');
}

export async function onRequestPost({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: '월코 포탈 계정으로 로그인해 주세요.' }, 401);
  let b;
  try { b = await request.json(); } catch { return json({ error: '잘못된 요청 형식이에요.' }, 400); }
  const input = {
    docTitle: str(b?.docTitle, 200), type: str(b?.type, 40), source: str(b?.source, 8000), current: str(b?.current, 8000),
    note: str(b?.note, 2000).trim(), before: str(b?.before, 3000), after: str(b?.after, 3000),
  };
  if (!input.note) return json({ error: '메모를 써 주세요.' }, 400);
  if (!input.current.trim() && !input.source.trim()) return json({ error: '고칠 문단이 비어 있어요.' }, 400);

  const r = await askSourcebook(env, { userText: buildReviseMessage(input), schema: REVISE_SCHEMA });
  if (!r.ok) return json({ error: r.error, retryAfter: r.retryAfter }, r.status);
  return json({ text: String(r.data.text || ''), explanation: String(r.data.explanation || ''), model: r.model });
}

export async function onRequestOptions() {
  return new Response(null, { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' } });
}
