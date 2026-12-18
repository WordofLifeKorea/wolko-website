/**
 * 월코 소스북 공유 책장 (포탈 계정 누구나)
 * GET  /api/sourcebook/books            — { books: [{ id, rev, title, bookTitle, theme, total, translated, …, updatedBy, run, viewers }], me }
 * POST /api/sourcebook/books            — body { project } 새 책. 같은 id 가 있으면 409 { exists, rev }
 * 저장·충돌 규칙은 functions/lib/sourcebookBooks.js
 */
import { portalSession } from '../../../lib/hubAccounts.js';
import { listBooks, createBook, checkProject, bodyText } from '../../../lib/sourcebookBooks.js';
import { json, LOGIN, options } from '../../../lib/sourcebookHttp.js';

export const onRequestOptions = options('GET, POST');

export async function onRequestGet({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  return json({ books: await listBooks(env), me: s.email });
}

export async function onRequestPost({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  let input;
  try { input = await request.json(); } catch { return json({ error: '잘못된 요청 형식이에요.' }, 400); }
  const project = input?.project;
  const bad = checkProject(project?.id, project);
  if (bad) return json({ error: bad }, 400);
  if (bodyText(project).tooBig) return json({ error: '책이 너무 커서 서버에 올리지 못했어요. 문서를 나눠서 올려 주세요.' }, 413);
  const r = await createBook(env, s, project, Date.now(), { auto: input.auto === true });
  if (r.exists) return json({ error: '같은 책이 이미 책장에 있어요.', exists: true, rev: r.rev, deleted: r.deleted }, 409);
  return json(r, 201);
}
