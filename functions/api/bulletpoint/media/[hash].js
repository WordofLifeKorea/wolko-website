/**
 * POST /api/bulletpoint/media/<hash> — 미디어 파일 올리기를 시작하거나 이어 간다. 본문 { ext, kind, size }
 *   → { complete: true } | { complete: false, partSize, received }
 * GET  /api/bulletpoint/media/<hash> — 받는 맥이 조각 수를 알려고 부른다 → { complete, size, partSize, ext, received } | 404
 */
import { bpJson, requireSession } from '../../../lib/bulletpointAuth.js';
import { mediaInfo, mediaNas, startMedia, validateStart } from '../../../lib/bulletpointMedia.js';

export async function onRequestPost({ request, env, params }) {
  const auth = await requireSession(request, env);
  if (auth.response) return auth.response;
  const { session } = auth;
  if (!mediaNas(env)) return bpJson({ error: 'media-unavailable' }, 503);
  let body = null;
  try { body = await request.json(); } catch { body = null; }
  const checked = validateStart(String(params.hash || ''), body);
  if (!checked) return bpJson({ error: 'bad-request' }, 400);
  return bpJson(await startMedia(env.DB, session, checked));
}

export async function onRequestGet({ request, env, params }) {
  const auth = await requireSession(request, env);
  if (auth.response) return auth.response;
  const found = await mediaInfo(env.DB, String(params.hash || ''));
  return found ? bpJson(found) : bpJson({ error: 'not-found' }, 404);
}
