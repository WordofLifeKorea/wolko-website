/**
 * 소스북 Claude 호출 — 번역(translate)과 메모 반영(revise)이 함께 쓴다.
 * 키는 서버 비밀값(ANTHROPIC_API_KEY)에서만 읽고, 용어집은 CAMP_KV sourcebook:glossary (없으면 기본).
 * 선택 환경변수: SOURCEBOOK_MODEL (기본 claude-opus-5-5), SOURCEBOOK_EFFORT (기본 high)
 */
import { anthropicRoute } from './anthropicRoute.js';
import { SOURCEBOOK_STYLE, DEFAULT_GLOSSARY, glossaryText, normalizeGlossary } from './sourcebookPrompt.js';

export const GLOSSARY_KEY = 'sourcebook:glossary';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export async function loadGlossary(env) {
  const saved = env.CAMP_KV ? await env.CAMP_KV.get(GLOSSARY_KEY, 'json') : null;
  const list = normalizeGlossary(saved?.items);
  return list.length ? list : normalizeGlossary(DEFAULT_GLOSSARY);
}

/** Claude 메시지 API 로 보낸다. withFallback 이면 거절됐을 때 서버가 다른 모델로 이어 쓰게 한다 (대화창도 쓴다) */
export async function postClaude(env, body, withFallback) {
  const { url, extraHeaders } = anthropicRoute(env);
  const headers = { 'x-api-key': String(env.ANTHROPIC_API_KEY).trim(), 'anthropic-version': '2023-06-01', 'content-type': 'application/json', ...extraHeaders };
  const payload = { ...body };
  if (withFallback) { headers['anthropic-beta'] = FALLBACK_BETA; payload.fallbacks = 'default'; }
  return fetch(url || 'https://api.anthropic.com/v1/messages', { method: 'POST', headers, body: JSON.stringify(payload) });
}

/**
 * 지침(style, 기본은 번역 지침)·용어집(glossary: false 면 뺌)을 시스템 프롬프트(캐시)로 두고, user 메시지 하나를 보내 JSON(schema) 답을 받는다.
 * effort 를 주면 SOURCEBOOK_EFFORT 대신 그것을 쓴다.
 * @returns {{ ok: true, data, model } | { ok: false, status, error, retrySmaller?, retryAfter? }}
 */
export async function askSourcebook(env, { userText, schema, extraSystem = '', style = SOURCEBOOK_STYLE, maxTokens = 16000, glossary = true, effort }) {
  if (!env.ANTHROPIC_API_KEY) return { ok: false, status: 503, error: '서버에 번역 키가 아직 설정되지 않았어요.' };
  // 용어집은 번역·엮기에만 붙인다 (디자인 만들기는 지침만)
  const system = glossary
    ? [{ type: 'text', text: style }, { type: 'text', text: glossaryText(await loadGlossary(env)), cache_control: { type: 'ephemeral' } }]
    : [{ type: 'text', text: style, cache_control: { type: 'ephemeral' } }];
  if (extraSystem) system.push({ type: 'text', text: extraSystem });
  const body = {
    model: env.SOURCEBOOK_MODEL || 'claude-opus-5-5',
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: userText }],
    output_config: { effort: effort || env.SOURCEBOOK_EFFORT || 'high', format: { type: 'json_schema', schema } },
  };
  let res;
  try {
    res = await postClaude(env, body, true);
    // 대체 모델(fallbacks)을 받지 않는 경로(중계 등)면 한 번만 그것 없이 다시 보낸다
    if (res.status === 400 && /fallback/i.test(await res.clone().text())) res = await postClaude(env, body, false);
  } catch {
    return { ok: false, status: 500, error: '번역 서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.' };
  }
  if (res.status === 429) return { ok: false, status: 429, error: '요청이 많아 잠시 쉬어야 해요. 1분 뒤 다시 시도해 주세요.', retryAfter: Number(res.headers.get('retry-after')) || 60 };
  if (!res.ok) return { ok: false, status: 500, error: `번역 서버 오류 (${res.status})` };
  const data = await res.json();
  if (data.stop_reason === 'refusal') return { ok: false, status: 422, error: '이 부분은 AI 가 처리를 거절했어요. 직접 고쳐 주세요.' };
  if (data.stop_reason === 'max_tokens') return { ok: false, status: 422, error: '답이 길어 끝까지 받지 못했어요. 더 작게 나눠 주세요.', retrySmaller: true };
  // 대체 모델이 이어받았으면 앞 모델이 쓰다 만 글은 버리고, 마지막 fallback 블록 뒤의 글만 읽는다
  const content = data.content || [];
  let from = 0;
  content.forEach((b, i) => { if (b.type === 'fallback') from = i + 1; });
  const text = content.slice(from).filter(b => b.type === 'text').map(b => b.text).join('');
  try { return { ok: true, data: JSON.parse(text), model: data.model }; }
  catch { return { ok: false, status: 500, error: '답을 읽지 못했어요. 다시 시도해 주세요.' }; }
}
