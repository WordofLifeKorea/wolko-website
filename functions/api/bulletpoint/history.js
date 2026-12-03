/**
 * GET /api/bulletpoint/history?kind=<song|service|media>&id=<id> — 한 문서의 지금 판과 지난 판 목록(내용 없이, 새것부터 50개)
 * GET /api/bulletpoint/history?hid=<번호> — 지난 판 하나의 내용. 되살리기는 화면이 이 내용을 새 판으로 올린다(push).
 */
import { bpJson, requireSession } from '../../lib/bulletpointAuth.js';
import { historyBody, historyOf, isDocId, KINDS } from '../../lib/bulletpointSync.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireSession(request, env);
  if (auth.response) return auth.response;
  const q = new URL(request.url).searchParams;
  if (q.has('hid')) {
    const raw = q.get('hid') || '';
    if (!/^\d{1,15}$/.test(raw)) return bpJson({ error: 'bad-request' }, 400);
    const found = await historyBody(env.DB, Number(raw));
    return found ? bpJson(found) : bpJson({ error: 'not-found' }, 404);
  }
  const kind = q.get('kind') || '';
  const id = q.get('id') || '';
  if (!KINDS.includes(kind) || !isDocId(id)) return bpJson({ error: 'bad-request' }, 400);
  return bpJson(await historyOf(env.DB, kind, id));
}
