/**
 * POST /api/sourcebook/books/:id/run — body { action: 'start'|'beat'|'end', kind: 'translate'|'revise', device }
 * 한 책을 두 컴퓨터가 동시에 번역·다듬지 않게 자리를 잡는다. 다른 컴퓨터가 잡고 있으면 409 { busy: { name, kind, at } }
 * 번역하는 컴퓨터는 30초마다 beat 를 보내고, 2분 넘게 소식이 없으면 끝난 것으로 본다.
 */
import { portalSession } from '../../../../lib/hubAccounts.js';
import { runLock, ID_RE, DEVICE_RE } from '../../../../lib/sourcebookBooks.js';
import { json, LOGIN, options } from '../../../../lib/sourcebookHttp.js';

export const onRequestOptions = options('POST');

export async function onRequestPost({ env, request, params }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  let input;
  try { input = await request.json(); } catch { return json({ error: '잘못된 요청 형식이에요.' }, 400); }
  if (!ID_RE.test(String(params.id))) return json({ error: '책장에 없는 책이에요.' }, 404);
  if (!['start', 'beat', 'end'].includes(input?.action) || !DEVICE_RE.test(String(input?.device || ''))) return json({ error: '잘못된 요청이에요.' }, 400);
  const r = await runLock(env, s, params.id, { action: input.action, kind: input.kind, device: input.device });
  if (r.missing) return json({ error: '책장에 없는 책이에요. 다른 분이 지웠을 수 있어요.' }, 404);
  if (r.busy) return json({ error: `${r.busy.name || '다른 분'} 님 컴퓨터에서 이 책을 ${r.busy.kind === 'revise' ? '다듬고' : '번역하고'} 있어요.`, busy: r.busy }, 409);
  return json(r);
}
