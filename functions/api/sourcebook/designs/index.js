/**
 * 「디자인 만들기」 — 팀 디자인 (포탈 계정 누구나)
 * GET  /api/sourcebook/designs   — { designs: [{ id, batch, name, mood, colors, cover, type, heading, box, corner, bookTitle, createdName, createdAt, … }] } 새것부터
 * POST /api/sourcebook/designs   — body { bookId?, title, subtitle?, series?, outline?: [장 제목], sample?, hint?, current? }
 *   Claude 가 이 책에 맞는 시안 셋을 만들어 모두 저장하고 { designs: [a, b, c], batch, model } 을 돌려준다.
 *   지금까지 팀이 만든 디자인(최근 것)과 겹치지 않게 하라고 함께 보낸다. 한 사람이 한 시간에 MAKE_PER_HOUR 번까지.
 * 디자인 값·거르는 규칙·저장은 functions/lib/sourcebookDesigns.js, Claude 호출은 sourcebookClaude.js (키는 서버 비밀값에만)
 */
import { portalSession } from '../../../lib/hubAccounts.js';
import { askSourcebook } from '../../../lib/sourcebookClaude.js';
import { json, LOGIN, options } from '../../../lib/sourcebookHttp.js';
import { DESIGN_STYLE, DESIGN_SCHEMA, MAKE_PER_HOUR, buildDesignMessage, validateDesignRequest, normalizeDesign, listDesigns, claimMake, saveBatch } from '../../../lib/sourcebookDesigns.js';

export const onRequestOptions = options('GET, POST');

/** 번역용으로 쓴 오류 말을 디자인에 맞게 */
function designError(r) {
  if (r.retrySmaller) return '시안 답이 길어 끝까지 받지 못했어요. 다시 만들어 주세요.';
  if (r.status === 422) return '이번 요청은 AI 가 처리를 거절했어요. 바라는 느낌을 바꿔 다시 만들어 주세요.';
  return String(r.error || '시안을 만들지 못했어요.').replace(/번역 (서버|키)/g, 'Claude $1');
}
const str = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export async function onRequestGet({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  return json({ designs: await listDesigns(env), me: s.email });
}

export async function onRequestPost({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  let b;
  try { b = await request.json(); } catch { return json({ error: '잘못된 요청 형식이에요.' }, 400); }
  const bad = validateDesignRequest(b);
  if (bad) return json({ error: bad }, 400);
  // 횟수 자리부터 잡는다 (Claude 를 부르는 데 1분쯤 걸리므로, 끝난 뒤 세면 한꺼번에 누른 것을 막지 못한다)
  if (!await claimMake(env, s.email)) {
    return json({ error: `디자인 시안은 한 사람이 한 시간에 ${MAKE_PER_HOUR}번까지 만들 수 있어요. 잠시 뒤 다시 해 주세요.`, retryAfter: 600 }, 429);
  }
  const hint = str(b.hint, 300);
  const title = str(b.title, 200);
  // 겹치지 않게 보여 줄 디자인: 최근 것 20개 (지금 책에 입힌 디자인이 있으면 맨 앞에)
  const saved = await listDesigns(env, 20);
  const current = normalizeDesign(b.current);
  const avoid = [...(current ? [current] : []), ...saved].slice(0, 20);
  const userText = buildDesignMessage({
    title, subtitle: str(b.subtitle, 200), // 시리즈 이름은 작업 지시문에 따라 쓰지 않는다
    outline: (b.outline || []).map(t => str(t, 120)).filter(Boolean).slice(0, 16),
    sample: typeof b.sample === 'string' ? b.sample.slice(0, 1500) : '', hint, avoid,
  });
  const r = await askSourcebook(env, {
    style: DESIGN_STYLE, glossary: false, userText, schema: DESIGN_SCHEMA,
    effort: env.SOURCEBOOK_DESIGN_EFFORT || 'medium', maxTokens: 16000,
  });
  if (!r.ok) return json({ error: designError(r), retryAfter: r.retryAfter }, r.status);
  const drafts = ['a', 'b', 'c'].map(k => r.data?.[k]).filter(d => d && typeof d === 'object');
  if (drafts.length < 3) return json({ error: '시안을 다 받지 못했어요. 다시 시도해 주세요.' }, 500);
  const designs = await saveBatch(env, s, drafts, { bookId: b.bookId || null, bookTitle: title, hint });
  return json({ designs, batch: designs[0].batch, model: r.model }, 201);
}
