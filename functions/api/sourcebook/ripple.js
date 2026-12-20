/**
 * POST /api/sourcebook/ripple
 * Headers: Authorization: Bearer <포탈 세션 토큰>
 * Body: { before, after, candidates: [{ i, t }] }
 *   before/after — 편집자가 한 곳에서 고친 글(고치기 전·뒤), candidates — 다른 판·다른 책에서 고를 만한 글들
 * 응답: { matches: [{ i, next, why }] }
 * 같은 내용을 다른 말로 쓴 글을 찾아, 같은 고침을 얹은 안을 돌려준다 (2026-12-20). 바꿀지는 프로그램에서 사람이 하나씩 고른다.
 * Claude 키는 서버(Pages 비밀값 ANTHROPIC_API_KEY)에만 있다
 */
import { portalSession } from '../../lib/hubAccounts.js';
import { askSourcebook } from '../../lib/sourcebookClaude.js';

const CORS = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
const json = (body, status = 200) => Response.json(body, { status, headers: CORS });
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
export const MAX_CANDIDATES = 80;

export const RIPPLE_SCHEMA = {
  type: 'object',
  properties: {
    matches: {
      type: 'array',
      items: {
        type: 'object',
        properties: { i: { type: 'integer' }, next: { type: 'string' }, why: { type: 'string' } },
        required: ['i', 'next', 'why'],
        additionalProperties: false,
      },
    },
  },
  required: ['matches'],
  additionalProperties: false,
};

export function buildRippleMessage({ before, after, candidates }) {
  return [
    '편집자가 공과책의 한 곳을 아래처럼 고쳤습니다.',
    `고치기 전:\n${before}`,
    `고친 뒤:\n${after}`,
    '아래 글들은 같은 책의 다른 판(교사용·학생용, 12과·4과)이나 같은 시리즈의 다른 책에 있는 글입니다.',
    candidates.map(c => `[${c.i}] ${c.t}`).join('\n'),
    [
      '이 가운데 같은 내용·같은 표현을 담고 있어서 같은 고침을 해야 하는 글만 고르세요.',
      '- 어순이나 조사, 말투가 조금 달라도 같은 뜻이면 고릅니다. 주제만 비슷하고 고친 부분과 관계없는 글은 고르지 않습니다.',
      '- next 에는 그 글 전체를 쓰되, 고친 부분에 해당하는 곳만 같은 방향으로 바꾸고 나머지 말과 말투는 그대로 둡니다.',
      '- why 에는 고른 까닭을 한국어 한 줄로 씁니다.',
      '- 고를 글이 없으면 matches 를 빈 배열로 둡니다.',
    ].join('\n'),
  ].join('\n\n');
}

export async function onRequestPost({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: '월코 포탈 계정으로 로그인해 주세요.' }, 401);
  let b;
  try { b = await request.json(); } catch { return json({ error: '잘못된 요청 형식이에요.' }, 400); }
  const before = str(b?.before, 3000).trim(), after = str(b?.after, 3000).trim();
  if (!before || !after || before === after) return json({ error: '고치기 전과 뒤의 글이 있어야 해요.' }, 400);
  const seen = new Set();
  const candidates = (Array.isArray(b?.candidates) ? b.candidates : [])
    .filter(c => c && Number.isInteger(c.i) && c.i >= 0 && typeof c.t === 'string' && c.t.trim() && !seen.has(c.i) && seen.add(c.i))
    .slice(0, MAX_CANDIDATES).filter(c => !/\n/.test(c.t)) // 줄을 바꾼 글은 보내지 않는다 (줄바꿈이 사라진 안이 오면 그 글의 줄바꿈을 잃는다)
    .map(c => ({ i: c.i, t: c.t.slice(0, 1500).replace(/[ \t]+/g, ' ').trim() }));
  if (!candidates.length) return json({ matches: [] });
  const r = await askSourcebook(env, { userText: buildRippleMessage({ before, after, candidates }), schema: RIPPLE_SCHEMA, maxTokens: 8000 });
  if (!r.ok) return json({ error: r.error, retryAfter: r.retryAfter }, r.status);
  const by = new Map(candidates.map(c => [c.i, c.t]));
  const matches = (r.data.matches || [])
    .filter(m => by.has(m.i) && typeof m.next === 'string' && m.next.trim() && !/\n/.test(m.next.trim()) && m.next.trim() !== by.get(m.i))
    .map(m => ({ i: m.i, next: m.next.trim().slice(0, 5000), why: String(m.why || '').slice(0, 200) }));
  return json({ matches, model: r.model });
}

export async function onRequestOptions() {
  return new Response(null, { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' } });
}
