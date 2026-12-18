/**
 * 디자인의 표지 그림 (포탈 계정 누구나)
 * GET  /api/sourcebook/designs/:id/art          — 그려 둔 그림 (image/png·jpeg·webp). 없으면 404
 * POST /api/sourcebook/designs/:id/art          — 아직 없으면 Gemini 로 그려 저장하고 그림을 돌려준다. 있으면 있는 그림
 * POST /api/sourcebook/designs/:id/art?again=1  — 다시 그린다 (예전 그림은 바뀐다 — 이미 받아 둔 앱 사본은 그대로)
 * 그리기는 sourcebookArt.js, 그림 설명(design.art)은 디자인을 만들 때 Claude 가 쓴다. 키는 서버 비밀값 GEMINI_API_KEY 에만.
 */
import { portalSession } from '../../../../lib/hubAccounts.js';
import { json, LOGIN, options } from '../../../../lib/sourcebookHttp.js';
import { ID_RE, getDesign, markArt } from '../../../../lib/sourcebookDesigns.js';
import { ART_PER_HOUR, artKey, claimArt, drawArt } from '../../../../lib/sourcebookArt.js';

export const onRequestOptions = options('GET, POST');

const image = (bytes, mime) => new Response(bytes, { headers: { 'Content-Type': mime, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
async function stored(env, id) {
  const r = await env.CAMP_KV.getWithMetadata(artKey(id), 'arrayBuffer');
  return r && r.value ? { bytes: r.value, mime: r.metadata?.mime || 'image/png' } : null;
}

export async function onRequestGet({ env, request, params }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  const id = String(params?.id || '');
  if (!ID_RE.test(id)) return json({ error: '디자인 id 가 올바르지 않아요.' }, 400);
  const got = await stored(env, id);
  return got ? image(got.bytes, got.mime) : json({ error: '아직 그린 그림이 없어요.' }, 404);
}

export async function onRequestPost({ env, request, params }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  const id = String(params?.id || '');
  if (!ID_RE.test(id)) return json({ error: '디자인 id 가 올바르지 않아요.' }, 400);
  const again = new URL(request.url).searchParams.get('again') === '1';
  if (!again) { const got = await stored(env, id); if (got) return image(got.bytes, got.mime); }
  const design = await getDesign(env, id);
  if (!design) return json({ error: '지워졌거나 없는 디자인이에요.' }, 404);
  if (!design.art) return json({ error: '이 디자인에는 그림 설명이 없어요. 새 시안을 만들면 그림이 함께 나와요.' }, 409);
  if (!await claimArt(env, s.email)) return json({ error: `표지 그림은 한 사람이 한 시간에 ${ART_PER_HOUR}장까지 그릴 수 있어요. 잠시 뒤 다시 해 주세요.`, retryAfter: 600 }, 429);
  const r = await drawArt(env, design);
  if (!r.ok) return json({ error: r.error, retryAfter: r.retryAfter }, r.status);
  // 저장하지 못해도 그린 그림은 돌려준다 (앱이 받아 둔다). 다른 컴퓨터에서는 다시 그려야 한다
  try {
    await env.CAMP_KV.put(artKey(id), r.bytes, { metadata: { mime: r.mime, model: r.model, by: s.email, at: new Date().toISOString() } });
    await markArt(env, id, new Date().toISOString());
  } catch (e) { console.error('sourcebook art save', id, String(e?.message || e)); }
  return image(r.bytes, r.mime);
}
