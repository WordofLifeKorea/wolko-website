/**
 * DELETE /api/sourcebook/designs/:id — 팀 디자인 목록에서 지운다 (포탈 계정 누구나, 책장의 책 지우기와 같은 규칙).
 * 지운 줄은 deletedAt 만 적어 남는다. 이 디자인을 입힌 책은 책 안의 사본으로 그대로 찍힌다.
 */
import { portalSession } from '../../../lib/hubAccounts.js';
import { json, LOGIN, options } from '../../../lib/sourcebookHttp.js';
import { ID_RE, removeDesign } from '../../../lib/sourcebookDesigns.js';

export const onRequestOptions = options('DELETE');

export async function onRequestDelete({ env, request, params }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  const id = String(params?.id || '');
  if (!ID_RE.test(id)) return json({ error: '디자인 id 가 올바르지 않아요.' }, 400);
  const r = await removeDesign(env, s, id);
  if (!r.removed) return json({ error: '이미 지워졌거나 없는 디자인이에요.' }, 404);
  return json({ ok: true });
}
