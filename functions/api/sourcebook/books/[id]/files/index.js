/**
 * POST /api/sourcebook/books/:id/files — 원본 문서나 만든 책자 PDF 를 NAS 에 올린다 (포탈 계정 누구나)
 *   본문 = 파일 그대로, 머리글 X-Wolko-Filename(인코딩한 이름), X-Sourcebook-Kind('source'|'pdf'), Content-Length
 *   응답 201 { key, kind, name, size, at, by } — 프로그램이 이것을 책의 files 목록에 적는다
 * 보관 방식은 functions/lib/sourcebookFiles.js
 */
import { portalSession } from '../../../../../lib/hubAccounts.js';
import { ID_RE, withTables, displayName } from '../../../../../lib/sourcebookBooks.js';
import { fileStore, newFileKey, isAllowedName, MAX_FILE_BYTES, FILE_KINDS } from '../../../../../lib/sourcebookFiles.js';
import { json, LOGIN, options } from '../../../../../lib/sourcebookHttp.js';

export const onRequestOptions = options('POST');

export async function onRequestPost({ env, request, params }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  if (!ID_RE.test(String(params.id))) return json({ error: '책장에 없는 책이에요.' }, 404);
  let store;
  try { store = fileStore(env); } catch { store = null; }
  if (!store) return json({ error: 'NAS 파일 보관소가 연결되지 않아 파일은 올리지 못했어요. 책 내용은 저장돼 있어요.' }, 503);
  let name = '';
  try { name = decodeURIComponent(request.headers.get('X-Wolko-Filename') || '').normalize('NFC').replace(/[\\/\x00-\x1f]/g, '_').trim().slice(0, 200); } catch { /* 잘못된 인코딩 */ }
  if (!name || !isAllowedName(name)) return json({ error: 'Word·PDF·글 파일만 올릴 수 있어요.' }, 400);
  const kind = request.headers.get('X-Sourcebook-Kind');
  if (!FILE_KINDS.includes(kind)) return json({ error: '잘못된 요청이에요.' }, 400);
  const size = Number(request.headers.get('Content-Length') || 0);
  if (!size || !request.body) return json({ error: '파일이 비어 있어요.' }, 400);
  if (size > MAX_FILE_BYTES) return json({ error: '파일이 너무 커요(95MB까지).' }, 413);
  const book = await withTables(env, () => env.DB.prepare('SELECT id FROM sourcebook_books WHERE id = ?1 AND deletedAt IS NULL').bind(params.id).first());
  if (!book) return json({ error: '책장에 없는 책이에요. 다른 분이 지웠을 수 있어요.' }, 404);
  const key = newFileKey(name);
  try { await store.put(key, request.body, { name, size }); }
  catch { return json({ error: 'NAS에 저장하지 못했어요. NAS 연결과 남은 용량을 확인해 주세요.' }, 503); }
  return json({ key, kind, name, size, at: new Date().toISOString(), by: { email: s.email, name: displayName(s) } }, 201);
}
