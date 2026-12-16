/**
 * GET /api/sourcebook/books/:id/files/:key — 책에 딸린 원본·책자 PDF 를 NAS 에서 받는다 (포탈 계정 누구나)
 * 그 책의 files 목록에 적힌 파일만 준다.
 */
import { portalSession } from '../../../../../lib/hubAccounts.js';
import { ID_RE, getBook } from '../../../../../lib/sourcebookBooks.js';
import { fileStore, FILE_KEY_RE, contentType, disposition } from '../../../../../lib/sourcebookFiles.js';
import { json, LOGIN, options } from '../../../../../lib/sourcebookHttp.js';

export const onRequestOptions = options('GET');

export async function onRequestGet({ env, request, params }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  if (!ID_RE.test(String(params.id)) || !FILE_KEY_RE.test(String(params.key))) return json({ error: '파일을 찾지 못했어요.' }, 404);
  const book = await getBook(env, params.id);
  const entry = book?.project && Array.isArray(book.project.files) ? book.project.files.find(f => f && f.key === params.key) : null;
  if (!entry) return json({ error: '파일을 찾지 못했어요.' }, 404);
  let store;
  try { store = fileStore(env); } catch { store = null; }
  if (!store) return json({ error: 'NAS 파일 보관소가 연결되지 않았어요.' }, 503);
  const file = await store.get(params.key);
  if (!file) return json({ error: 'NAS에서 파일을 찾지 못했어요.' }, 404);
  const headers = { 'Content-Type': contentType(params.key), 'Content-Disposition': disposition(String(entry.name || params.key)), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (file.size) headers['Content-Length'] = String(file.size);
  return new Response(file.body, { headers });
}
