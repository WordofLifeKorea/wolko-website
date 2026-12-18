/**
 * HTML 책 올리기 — 리소스 개발 쪽이 만든 HTML 책(WOLKO 책 HTML 규약) 파일을 홈페이지를 거쳐 NAS 책 폴더의 html/ 에 쓴다.
 * 작업자 컴퓨터가 NAS 에 직접 붙지 않아도 된다 (사용자 결정 2026-12-18: 「NAS 직결 말고 홈페이지를 거쳐」).
 *   PUT /api/sourcebook/modules/upload?path=<책 폴더>&file=<html 안 경로>   몸통 = 파일 바이트 → { ok, file }
 * 파일 하나씩 보낸다 (25MB 까지). 포탈 계정 누구나 (책장 책을 고칠 수 있는 사람과 같다). NAS 모듈 서비스가 같은 규칙으로 다시 확인한다.
 */
import { portalSession } from '../../../lib/hubAccounts.js';
import { libraryConfig, libraryRequest, cleanFolderPath, cleanUploadName, UPLOAD_MAX_BYTES } from '../../../lib/sourcebookLibrary.js';
import { json, LOGIN, options } from '../../../lib/sourcebookHttp.js';

export const onRequestOptions = options('PUT');

export async function onRequestPut({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  const params = new URL(request.url).searchParams;
  const folder = cleanFolderPath(params.get('path'));
  const file = cleanUploadName(params.get('file'));
  if (!folder || folder.split('/').length > 4 || !file) return json({ error: '올릴 수 없는 파일이에요.' }, 400);
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > UPLOAD_MAX_BYTES) return json({ error: '파일이 너무 커요 (25MB 까지).' }, 413);
  let bytes;
  try { bytes = await request.arrayBuffer(); } catch { return json({ error: '보낸 파일을 읽지 못했어요.' }, 400); }
  if (!bytes.byteLength) return json({ error: '빈 파일이에요.' }, 400);
  if (bytes.byteLength > UPLOAD_MAX_BYTES) return json({ error: '파일이 너무 커요 (25MB 까지).' }, 413);
  let config;
  try { config = libraryConfig(env); } catch { config = null; }
  if (!config) return json({ error: 'NAS 모듈 서비스가 연결되지 않았어요.' }, 503);
  let res;
  const q = `path=${encodeURIComponent(folder)}&file=${encodeURIComponent(file)}`;
  try { res = await libraryRequest(config, `/upload?${q}`, { method: 'PUT', bytes, timeout: 300000 }); } catch { res = null; }
  if (!res) return json({ error: 'NAS 모듈 서비스에 닿지 못했어요. NAS가 켜져 있는지 확인해 주세요.' }, 502);
  if (res.status === 403) return json({ error: 'NAS 모듈 서비스의 쓰기가 꺼져 있어요 (NAS 설정 LIBRARY_WRITE=1 이 필요해요).' }, 503);
  if (res.status === 405 || (res.status === 404 && !(res.headers.get('content-type') || '').includes('json'))) {
    return json({ error: 'NAS 모듈 서비스가 아직 책 올리기를 모르는 예전 판이에요.' }, 501);
  }
  if (res.status === 409) return json({ error: 'NAS 의 그 자리에 같은 이름의 다른 것이 있어 쓰지 못했어요.' }, 409);
  if (res.status !== 200) return json({ error: 'NAS 에 파일을 쓰지 못했어요.' }, 502);
  return json({ ok: true, file });
}
