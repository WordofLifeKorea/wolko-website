/**
 * GET /api/sourcebook/modules/file?path=<Translations 아래 경로> — NAS 모듈의 파일 하나를 받는다 (포탈 계정 누구나)
 * 목록에 보이는 파일(PDF·Word·md·txt)만 받을 수 있다 — NAS 모듈 서비스가 같은 규칙으로 다시 확인한다.
 */
import { portalSession } from '../../../lib/hubAccounts.js';
import { libraryConfig, libraryRequest, cleanLibraryPath } from '../../../lib/sourcebookLibrary.js';
import { json, LOGIN, options } from '../../../lib/sourcebookHttp.js';

export const onRequestOptions = options('GET');

const TYPES = new Set(['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/markdown; charset=utf-8', 'text/plain; charset=utf-8']);

export async function onRequestGet({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  const path = cleanLibraryPath(new URL(request.url).searchParams.get('path'));
  if (!path) return json({ error: '받을 수 없는 파일이에요.' }, 400);
  let config;
  try { config = libraryConfig(env); } catch { config = null; }
  if (!config) return json({ error: 'NAS 모듈 서비스가 연결되지 않았어요.' }, 503);
  let res;
  try { res = await libraryRequest(config, `/file?path=${encodeURIComponent(path)}`, { timeout: 600000 }); } catch { res = null; }
  if (!res) return json({ error: 'NAS 모듈 서비스에 닿지 못했어요. NAS가 켜져 있는지 확인해 주세요.' }, 502);
  if (res.status === 404) return json({ error: 'NAS에서 이 파일을 찾지 못했어요. 옮겼거나 지웠을 수 있어요.' }, 404);
  if (res.status !== 200) return json({ error: 'NAS에서 파일을 받지 못했어요.' }, 502);
  const type = res.headers.get('content-type') || '';
  const name = path.split('/').pop();
  const headers = {
    'Content-Type': TYPES.has(type) ? type : 'application/octet-stream',
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  };
  const length = res.headers.get('content-length');
  if (length) headers['Content-Length'] = length;
  return new Response(res.body, { headers });
}
