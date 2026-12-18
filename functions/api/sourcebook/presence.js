/**
 * POST /api/sourcebook/presence — body { device, bookId|null, editing?: 지금 고치는 글 열쇠 }
 * 소스북 프로그램이 30초마다 "지금 이 책을 보고 있어요"를 알린다. 책장 표지와 편집 화면에 함께 보는 사람이 보인다.
 */
import { portalSession } from '../../lib/hubAccounts.js';
import { touchPresence, ID_RE, DEVICE_RE } from '../../lib/sourcebookBooks.js';
import { json, LOGIN, options } from '../../lib/sourcebookHttp.js';

export const onRequestOptions = options('POST');

export async function onRequestPost({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  let input;
  try { input = await request.json(); } catch { return json({ error: '잘못된 요청 형식이에요.' }, 400); }
  if (!DEVICE_RE.test(String(input?.device || ''))) return json({ error: '잘못된 요청이에요.' }, 400);
  const bookId = input.bookId && ID_RE.test(String(input.bookId)) ? input.bookId : null;
  const editing = typeof input.editing === 'string' && /^[^\x00-\x1f\x7f]{1,200}$/.test(input.editing) ? input.editing : null;
  return json(await touchPresence(env, s, input.device, bookId, Date.now(), editing));
}
