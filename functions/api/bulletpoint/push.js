/**
 * POST /api/bulletpoint/push — 불렛포인트 앱이 고친 문서(곡·예배 순서·미디어 정보)를 올린다.
 * 본문 { schema: 1, docs: [{ kind, id, baseSeq, overrode?, updatedAt, deleted, body }] }
 * 응답 { results: [{ kind, id, result: 'saved', seq } | { kind, id, result: 'conflict', doc }] }
 */
import { bpJson, requireSession } from '../../lib/bulletpointAuth.js';
import { pushDocs, validatePush } from '../../lib/bulletpointSync.js';

const MAX_REQUEST_BYTES = 4_000_000;

export async function onRequestPost({ request, env }) {
  const auth = await requireSession(request, env);
  if (auth.response) return auth.response;
  const { session } = auth;
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_REQUEST_BYTES) return bpJson({ error: 'too-large' }, 400);
  const checked = validatePush(text);
  if (!checked.ok) return bpJson({ error: checked.error }, 400);
  const results = await pushDocs(env.DB, session, checked.docs);
  return bpJson({ results });
}
