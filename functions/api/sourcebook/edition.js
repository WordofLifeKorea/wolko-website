/**
 * POST /api/sourcebook/edition
 * Headers: Authorization: Bearer <포탈 세션 토큰>
 * Body (나누기): { kind: 'training'|'lesson', step: 'plan', docTitle?, instruction?, blocks: [{ id, type, text }] }
 * Body (한 세션·과): { kind, step: 'unit', docTitle?, instruction?, unit, index, count, outline?: [제목], blocks: [{ id, type, text }] }
 *   blocks — 번역을 마친 한국어 문단 (text 는 한국어 번역)
 * 응답 (나누기): { title, units: [...], notes, model }
 * 응답 (한 세션·과): { unit: {...}, model }
 * Body (한 곳 고치기): { kind, step: 'revise', docTitle?, part: { where, audience?, text }, note, blocks?: [근거 문단] }
 * 응답 (한 곳 고치기): { text, explanation, model }
 *
 * 번역본 한 권을 코어 트레이닝판(강사용 지침서·참가자 노트)과 교회 공과판(교사용·초등용·중고등용·초대 카드),
 * 4주 강의안(공과 세 과를 한 시간 강의로, 나누기는 앱이 한다)으로 다시 엮는다.
 * 지침·스키마는 functions/lib/sourcebookEditions.js, Claude 호출은 sourcebookClaude.js (키는 서버에만)
 */
import { portalSession } from '../../lib/hubAccounts.js';
import { askSourcebook } from '../../lib/sourcebookClaude.js';
import { json, LOGIN, options } from '../../lib/sourcebookHttp.js';
import { EDITION_STYLE, PLAN_SCHEMA, UNIT_SCHEMA, REVISE_SCHEMA, buildPlanMessage, buildUnitMessage, buildReviseMessage, validateEditionRequest, cleanPlan } from '../../lib/sourcebookEditions.js';

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

export async function onRequestPost({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  let b;
  try { b = await request.json(); } catch { return json({ error: '잘못된 요청 형식이에요.' }, 400); }
  const bad = validateEditionRequest(b);
  if (bad) return json({ error: bad }, 400);
  const blocks = (b.blocks || []).map(x => ({ id: x.id, type: text(x.type, 20) || 'paragraph', text: x.text }));
  const common = { kind: b.kind, docTitle: text(b.docTitle, 200), instruction: text(b.instruction, 2000).trim(), blocks };

  if (b.step === 'revise') {
    const part = { where: text(b.part.where, 300), audience: text(b.part.audience, 100), text: b.part.text };
    const r = await askSourcebook(env, { style: EDITION_STYLE, userText: buildReviseMessage({ kind: b.kind, docTitle: common.docTitle, part, note: b.note.trim(), blocks }), schema: REVISE_SCHEMA });
    if (!r.ok) return json({ error: r.error, retryAfter: r.retryAfter }, r.status);
    return json({ text: String(r.data.text || ''), explanation: String(r.data.explanation || ''), model: r.model });
  }

  // 나누기·한 세션은 생각과 답이 길 수 있어 답 길이를 넉넉히 둔다
  if (b.step === 'plan') {
    const r = await askSourcebook(env, { style: EDITION_STYLE, userText: buildPlanMessage(common), schema: PLAN_SCHEMA[b.kind], maxTokens: 32000 });
    if (!r.ok) return json({ error: r.error, retryAfter: r.retryAfter }, r.status);
    const plan = cleanPlan(b.kind, r.data, blocks.map(x => x.id));
    if (!plan.units.length) return json({ error: '나누기 결과가 비었어요. 다시 시도해 주세요.' }, 500);
    return json({ ...plan, model: r.model });
  }

  const outline = Array.isArray(b.outline) ? b.outline.map(t => text(t, 120)) : [];
  const r = await askSourcebook(env, { style: EDITION_STYLE, userText: buildUnitMessage({ ...common, unit: b.unit, index: b.index, count: b.count, outline }), schema: UNIT_SCHEMA[b.kind], maxTokens: 32000 });
  if (!r.ok) return json({ error: r.error, retryAfter: r.retryAfter }, r.status);
  return json({ unit: r.data, model: r.model });
}

export const onRequestOptions = options('POST');
