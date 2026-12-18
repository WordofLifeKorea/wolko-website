/**
 * WOLKO Publisher 「디자인 만들기」 표지 그림 — Gemini 그림 API 로 글자 없는 표지 그림을 그린다 (2026-12-19 사용자 결정).
 *
 * 디자인마다 Claude 가 쓴 그림 설명(design.art)에 색·구도(제목 자리 비우기)·글자 없음 조건을 붙여 보낸다.
 * 제목·판 이름·로고는 데스크톱 프로그램이 그림 위에 얹는다 (그림 모델은 한글을 자주 틀린다).
 * 키는 Pages 비밀값 GEMINI_API_KEY 에만 둔다. 모델은 SOURCEBOOK_IMAGE_MODEL(쉼표로 여러 개, 앞에서부터 시도), 크기는 SOURCEBOOK_IMAGE_SIZE.
 * 그린 그림은 CAMP_KV 의 sbart:<디자인 id> 에 둔다 (한 장 몇 MB, KV 한 값 25MB 까지). 그림 수는 한 사람 한 시간 ART_PER_HOUR 장.
 */
export const ART_PER_HOUR = 30;
export const DEFAULT_MODELS = ['gemini-3.1-flash-image', 'gemini-2.5-flash-image'];
const API = 'https://generativelanguage.googleapis.com';
export const artKey = (id) => `sbart:${id}`;

/** 표지 짜임마다 제목이 놓이는 자리 → 그림에서 비워 둘 곳 */
function emptyZone(cover) {
  const { layout, align } = cover || {};
  if (layout === 'block') return 'The lower half will be covered by a solid color panel, so place the whole subject in the upper half and keep the lower half simple.';
  if (layout === 'column') return 'The left fifth will be covered by a solid vertical color band and the title sits in the lower right, so keep the left edge and the lower 40% calm, with the subject in the upper right.';
  if ((layout === 'poster' || layout === 'quiet') && align === 'top') return 'The title sits in the top 40%, so keep the top 40% as calm, plain, uncluttered background (sky, wall, paper or soft gradient) and place the subject in the lower part.';
  return 'The title sits in the bottom 40%, so keep the bottom 40% as calm, plain, uncluttered background and place the subject in the upper part.';
}

/** Gemini 에 보낼 글 */
export function buildArtPrompt(design) {
  const c = design.colors || {};
  return [
    'Book cover illustration for a modern Korean church Bible-study book. Portrait format.',
    String(design.art || '').trim(),
    `Color palette: restrained, built around the deep main color ${c.main} with a single small accent of ${c.accent}, on warm cream ${c.paper || '#f8f4ec'} tones. Print-friendly, not neon, not oversaturated.`,
    emptyZone(design.cover),
    'Strictly no text: no letters, words, numbers, typography, logos, signatures or watermarks anywhere in the image. No borders or frames. Full-bleed image.',
    'Quality of a contemporary commercial publisher cover: one clear focal subject, generous negative space, refined composition, high detail.',
  ].filter(Boolean).join('\n\n');
}

const models = (env) => String(env.SOURCEBOOK_IMAGE_MODEL || '').split(',').map(s => s.trim()).filter(Boolean).concat(DEFAULT_MODELS)
  .filter((m, i, a) => /^[a-z0-9.-]{3,60}$/.test(m) && a.indexOf(m) === i);

/** base64 → Uint8Array */
function fromB64(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * 그림 한 장 → { ok, bytes, mime, model } 또는 { ok:false, status, error }
 * 모델이 없다(404)·이 크기를 못 받는다(400)면 다음 모델로. 그 밖 실패는 바로 돌려준다
 */
export async function drawArt(env, design, { fetchImpl = fetch } = {}) {
  if (!env.GEMINI_API_KEY) return { ok: false, status: 503, error: '그림 키(GEMINI_API_KEY)가 아직 서버에 없어요.' };
  const prompt = buildArtPrompt(design);
  const size = /^(1K|2K|4K)$/.test(String(env.SOURCEBOOK_IMAGE_SIZE || '')) ? env.SOURCEBOOK_IMAGE_SIZE : '2K';
  let last = { ok: false, status: 502, error: '그림을 받지 못했어요.' };
  for (const model of models(env)) {
    for (const withSize of [true, false]) {
      const imageConfig = { aspectRatio: '3:4', ...(withSize ? { imageSize: size } : {}) };
      let res;
      try {
        res = await fetchImpl(`${API}/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig } }),
        });
      } catch { last = { ok: false, status: 502, error: '그림 서버에 닿지 못했어요.' }; break; }
      let data = null;
      try { data = await res.json(); } catch { /* 빈 답 */ }
      if (res.ok) {
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const img = parts.map(p => p.inlineData || p.inline_data).find(d => d && /^image\/(png|jpeg|webp)$/.test(d.mimeType || d.mime_type || '') && d.data);
        if (img) return { ok: true, bytes: fromB64(img.data), mime: img.mimeType || img.mime_type, model };
        const why = data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason || '';
        return { ok: false, status: 422, error: why ? `그림 모델이 이 설명으로는 그리지 않았어요(${why}). 다시 그려 보세요.` : '그림 모델이 그림을 돌려주지 않았어요. 다시 그려 보세요.' };
      }
      const msg = String(data?.error?.message || '').slice(0, 200);
      if (res.status === 404) { last = { ok: false, status: 502, error: `그림 모델(${model})을 찾지 못했어요.` }; break; }
      if (res.status === 400 && withSize && /size|imageSize|image_size/i.test(msg)) continue; // 크기를 못 받는 모델 — 크기 없이 다시
      if (res.status === 400 && /model/i.test(msg)) { last = { ok: false, status: 502, error: `그림 모델(${model})을 쓸 수 없어요.` }; break; }
      if (res.status === 401 || res.status === 403) return { ok: false, status: 502, error: '그림 키가 맞지 않아요. 서버의 GEMINI_API_KEY 를 확인해 주세요.' };
      if (res.status === 429) return { ok: false, status: 429, error: '그림 API 사용량이 다 찼어요. 잠시 뒤 다시 그려 주세요.', retryAfter: 60 };
      return { ok: false, status: 502, error: `그림을 그리지 못했어요 (${res.status}${msg ? `: ${msg}` : ''}).` };
    }
  }
  return last;
}

/** 그림 그리기 한 번을 자리 잡는다 (한 사람 한 시간 ART_PER_HOUR 장) */
export async function claimArt(env, email, now = Date.now()) {
  const run = () => env.DB.prepare(`INSERT INTO sourcebook_art_runs (id, createdBy, createdAt)
    SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM sourcebook_art_runs WHERE createdBy = ?2 AND createdAt > ?4) < ?5`)
    .bind(`a${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`, email, new Date(now).toISOString(), new Date(now - 3600 * 1000).toISOString(), ART_PER_HOUR).run();
  let r;
  try { r = await run(); } catch (e) {
    if (!/no such table/i.test(String(e?.message || e))) throw e;
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS sourcebook_art_runs (id TEXT PRIMARY KEY, createdBy TEXT NOT NULL, createdAt TEXT NOT NULL)').run();
    await env.DB.prepare('CREATE INDEX IF NOT EXISTS sourcebook_art_runs_by ON sourcebook_art_runs (createdBy, createdAt)').run();
    r = await run();
  }
  return Number(r?.meta?.changes || 0) === 1;
}
