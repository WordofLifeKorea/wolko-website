/**
 * POST /api/sourcebook/translate
 * Headers: Authorization: Bearer <포탈 세션 토큰>   (월코 포탈 계정으로 로그인한 데스크톱 프로그램)
 * Body: { docTitle?, previous?, instruction?, segments: [{ id, type, text, current? }] }
 *   instruction — 편집자가 책 전체에 준 지시. current 가 있으면 번역 대신 지금 번역을 그 지시대로 다듬는다
 * 응답: { segments: [{ id, text }], notes: [string], model }
 *
 * 홈페이지와 같은 ANTHROPIC_API_KEY 를 서버에서만 쓴다 — 프로그램(설치 파일)에는 키가 들어가지 않는다.
 * Claude 호출·용어집은 functions/lib/sourcebookClaude.js
 */
import { portalSession } from '../../lib/hubAccounts.js';
import { askSourcebook } from '../../lib/sourcebookClaude.js';
import { TRANSLATION_SCHEMA, buildUserMessage } from '../../lib/sourcebookPrompt.js';

const CORS = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
const MAX_SEGMENTS = 80;
const MAX_CHARS = 40000;
const json = (body, status = 200) => Response.json(body, { status, headers: CORS });

export function validateSegments(segments) {
  if (!Array.isArray(segments) || !segments.length) return '번역할 문단이 없어요.';
  if (segments.length > MAX_SEGMENTS) return `한 번에 ${MAX_SEGMENTS}문단까지 보낼 수 있어요.`;
  let total = 0;
  const ids = new Set();
  for (const s of segments) {
    if (!s || typeof s.id !== 'string' || !s.id || typeof s.text !== 'string') return '문단 형식이 올바르지 않아요.';
    if (s.id.length > 64) return '문단 id 가 너무 길어요.';
    if (ids.has(s.id)) return '문단 id 가 겹쳐요.';
    ids.add(s.id);
    if (s.current !== undefined && typeof s.current !== 'string') return '문단 형식이 올바르지 않아요.';
    total += s.text.length + s.id.length + (s.current ? s.current.length : 0);
  }
  if (total > MAX_CHARS) return '한 번에 보내는 글이 너무 길어요. 더 작게 나눠 주세요.';
  return null;
}

export async function onRequestPost({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: '월코 포탈 계정으로 로그인해 주세요.' }, 401);

  let input;
  try { input = await request.json(); } catch { return json({ error: '잘못된 요청 형식이에요.' }, 400); }
  if (!Array.isArray(input?.segments)) return json({ error: '번역할 문단이 없어요.' }, 400);
  const segments = input.segments.map(x => ({ id: String(x?.id ?? ''), type: String(x?.type || 'paragraph'), text: typeof x?.text === 'string' ? x.text : x?.text, ...(x?.current !== undefined ? { current: x.current } : {}) }));
  const instruction = typeof input.instruction === 'string' ? input.instruction.slice(0, 2000).trim() : '';
  const bad = validateSegments(segments);
  if (bad) return json({ error: bad }, 400);

  // Opus 5.5 는 늘 생각하고 답하므로, 생각과 번역을 합쳐 16000 을 넘으면 답이 잘려 앱이 반으로 나눠 두 번 다시 보낸다(시간 세 배).
  // 넉넉히 두어 한 번에 끝나게 한다 (안 쓰는 몫은 요금이 들지 않는다)
  const r = await askSourcebook(env, { userText: buildUserMessage({ docTitle: input.docTitle, previous: input.previous, segments, instruction }), schema: TRANSLATION_SCHEMA, maxTokens: 32000 });
  if (!r.ok) return json({ error: r.error, retrySmaller: r.retrySmaller, retryAfter: r.retryAfter }, r.status);
  const parsed = r.data;

  const want = new Set(segments.map(x => x.id));
  const out = (parsed.segments || []).filter(x => want.has(x.id)).map(x => ({ id: x.id, text: String(x.text || '') }));
  if (out.length !== want.size) return json({ error: '일부 문단 번역이 빠졌어요. 다시 시도해 주세요.', partial: out }, 500);  // 502 는 Cloudflare 가 본문을 자기 오류 화면으로 바꾼다
  return json({ segments: out, notes: Array.isArray(parsed.translator_notes) ? parsed.translator_notes.map(String).slice(0, 50) : [], model: r.model });
}

export async function onRequestOptions() {
  return new Response(null, { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' } });
}
