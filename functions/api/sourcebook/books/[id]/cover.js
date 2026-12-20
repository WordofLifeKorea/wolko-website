/**
 * HTML 책 표지 그림 (포탈 계정 누구나) — Gemini 로 글자 없는 그림을 그린다. 키는 서버 비밀값 GEMINI_API_KEY 에만.
 * POST /api/sourcebook/books/:id/cover  body { title, subtitle, lessons:[], wish, colors:{main,accent,paper}, count(1~3) }
 *      → { candidates: [{ c }] }  그린 후보 (60일 둔다)
 * POST /api/sourcebook/books/:id/cover  body { keep: c } → 고른 후보를 기한 없이 둔다
 * GET  /api/sourcebook/books/:id/cover?c=<후보> → 그림 (image/png·jpeg·webp)
 */
import { portalSession } from '../../../../lib/hubAccounts.js';
import { json, LOGIN, options } from '../../../../lib/sourcebookHttp.js';
import { ID_RE } from '../../../../lib/sourcebookBooks.js';
import { ART_PER_HOUR, COVER_RE, COVER_TTL, buildCoverPrompt, claimArt, coverKey, drawArt } from '../../../../lib/sourcebookArt.js';

export const onRequestOptions = options('GET, POST');
const BAD = '책 id 가 올바르지 않아요.';

export async function onRequestGet({ env, request, params }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  const id = String(params?.id || '');
  const c = new URL(request.url).searchParams.get('c') || '';
  if (!ID_RE.test(id) || !COVER_RE.test(c)) return json({ error: BAD }, 400);
  const r = await env.CAMP_KV.getWithMetadata(coverKey(id, c), 'arrayBuffer');
  if (!r || !r.value) return json({ error: '표지 그림을 찾지 못했어요.' }, 404);
  return new Response(r.value, { headers: { 'Content-Type': r.metadata?.mime || 'image/png', 'Cache-Control': 'private, max-age=86400', 'Access-Control-Allow-Origin': '*' } });
}

export async function onRequestPost({ env, request, params }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  const id = String(params?.id || '');
  if (!ID_RE.test(id)) return json({ error: BAD }, 400);
  let input;
  try { input = await request.json(); } catch { return json({ error: '잘못된 요청 형식이에요.' }, 400); }
  if (input && input.keep !== undefined) {
    const c = String(input.keep);
    if (!COVER_RE.test(c)) return json({ error: BAD }, 400);
    const r = await env.CAMP_KV.getWithMetadata(coverKey(id, c), 'arrayBuffer');
    if (!r || !r.value) return json({ error: '표지 그림을 찾지 못했어요. 다시 그려 주세요.' }, 404);
    await env.CAMP_KV.put(coverKey(id, c), r.value, { metadata: { ...(r.metadata || {}), kept: true } });
    return json({ ok: true });
  }
  if (!env.GEMINI_API_KEY) return json({ error: '그림 키(GEMINI_API_KEY)가 아직 서버에 없어요. Cloudflare Pages 설정의 비밀값에 GEMINI_API_KEY 를 넣어 주세요.' }, 503);
  const count = Math.min(3, Math.max(1, Number(input?.count) || 1));
  const prompt = buildCoverPrompt(input || {});
  let claimed = 0;
  for (let i = 0; i < count; i++) if (await claimArt(env, s.email)) claimed++;
  if (!claimed) return json({ error: `표지 그림은 한 사람이 한 시간에 ${ART_PER_HOUR}장까지 그릴 수 있어요. 잠시 뒤 다시 해 주세요.`, retryAfter: 600 }, 429);
  const drawn = await Promise.all(Array.from({ length: claimed }, () => drawArt(env, null, { prompt, aspectRatio: '4:3' })));
  const candidates = [];
  for (const r of drawn) {
    if (!r.ok) continue;
    const c = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    await env.CAMP_KV.put(coverKey(id, c), r.bytes, { expirationTtl: COVER_TTL, metadata: { mime: r.mime, model: r.model, by: s.email, at: new Date().toISOString() } });
    candidates.push({ c });
  }
  if (!candidates.length) { const r = drawn[0]; return json({ error: r.error, retryAfter: r.retryAfter }, r.status || 502); }
  return json({ candidates });
}
