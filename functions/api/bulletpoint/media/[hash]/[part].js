/**
 * PUT /api/bulletpoint/media/<hash>/<n> — 조각 n의 바이트(Content-Length 필수) → { received, complete }
 * GET /api/bulletpoint/media/<hash>/<n> — 다 모인 파일의 조각 n
 */
import { bpJson, requireSession } from '../../../../lib/bulletpointAuth.js';
import { getPart, mediaNas, putPart } from '../../../../lib/bulletpointMedia.js';

export async function onRequestPut({ request, env, params }) {
  const auth = await requireSession(request, env);
  if (auth.response) return auth.response;
  const nas = mediaNas(env);
  if (!nas) return bpJson({ error: 'media-unavailable' }, 503);
  const r = await putPart(env.DB, nas, String(params.hash || ''), params.part, request);
  return bpJson(r.body, r.status);
}

export async function onRequestGet({ request, env, params }) {
  const auth = await requireSession(request, env);
  if (auth.response) return auth.response;
  const nas = mediaNas(env);
  if (!nas) return bpJson({ error: 'media-unavailable' }, 503);
  const r = await getPart(env.DB, nas, String(params.hash || ''), params.part);
  return r.response ?? bpJson(r.body, r.status);
}
