/**
 * 월코 소스북 공유 책장 — 책 한 권 (포탈 계정 누구나)
 * GET    /api/sourcebook/books/:id[?ifRev=N] — { rev, project, updatedBy, updatedAt, run, viewers }. ifRev 가 지금 rev 와 같으면 본문 없이 { same: true }
 * PUT    /api/sourcebook/books/:id           — body { rev, project }. rev 가 지금과 다르면 409 { conflict, rev, project } (프로그램이 지금 판에 다시 얹어 저장)
 * DELETE /api/sourcebook/books/:id           — 책장에서 뺀다(서버에는 지운 표시만)
 */
import { portalSession } from '../../../lib/hubAccounts.js';
import { getBook, saveBook, removeBook, checkProject, bodyText, ID_RE } from '../../../lib/sourcebookBooks.js';
import { json, LOGIN, options } from '../../../lib/sourcebookHttp.js';

export const onRequestOptions = options('GET, PUT, DELETE');
const NOT_FOUND = '책장에 없는 책이에요. 다른 분이 지웠을 수 있어요.';

export async function onRequestGet({ env, request, params }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  if (!ID_RE.test(String(params.id))) return json({ error: NOT_FOUND }, 404);
  const ifRev = new URL(request.url).searchParams.get('ifRev');
  const r = await getBook(env, params.id, ifRev === null ? {} : { ifRev });
  return r ? json(r) : json({ error: NOT_FOUND }, 404);
}

export async function onRequestPut({ env, request, params }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  let input;
  try { input = await request.json(); } catch { return json({ error: '잘못된 요청 형식이에요.' }, 400); }
  const bad = checkProject(params.id, input?.project);
  if (bad) return json({ error: bad }, 400);
  if (!Number.isInteger(input.rev) || input.rev < 1) return json({ error: '책 판 번호가 없어요.' }, 400);
  if (bodyText(input.project).tooBig) return json({ error: '책이 너무 커서 저장하지 못했어요.' }, 413);
  const r = await saveBook(env, s, params.id, input.rev, input.project);
  if (r.missing) return json({ error: NOT_FOUND }, 404);
  if (r.conflict) return json({ error: '그사이 다른 분이 이 책을 고쳤어요.', ...r }, 409);
  return json(r);
}

export async function onRequestDelete({ env, request, params }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  if (!ID_RE.test(String(params.id))) return json({ error: NOT_FOUND }, 404);
  // ?reason=nas-gone: NAS 책 폴더가 사라져 앱이 스스로 내리는 것 (폴더가 다시 오면 자동으로 되살아난다)
  const nasGone = new URL(request.url).searchParams.get('reason') === 'nas-gone';
  return json(await removeBook(env, s, params.id, Date.now(), { nasGone }));
}
