/**
 * NAS 책 폴더의 원고(source/) — 다 짠 책자를 앱에서 고치고 같은 디자인으로 다시 짜려고 읽는다 (포탈 계정 누구나, 읽기만)
 *   GET /api/sourcebook/modules/source?path=<책 폴더>            → { files: [{ path, size, mtime }] }
 *   GET /api/sourcebook/modules/source?path=<책 폴더>&file=<source 안 경로> → 파일 하나
 * 어떤 폴더에 원고가 있는지는 모듈 목록의 sources 에 있다. NAS 모듈 서비스가 같은 규칙으로 다시 확인한다.
 */
import { portalSession } from '../../../lib/hubAccounts.js';
import { libraryConfig, libraryRequest, cleanFolderPath, cleanSourceFile } from '../../../lib/sourcebookLibrary.js';
import { json, LOGIN, options } from '../../../lib/sourcebookHttp.js';

export const onRequestOptions = options('GET');

const str = (v, n) => String(v ?? '').normalize('NFC').slice(0, n);
const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : 0);

export async function onRequestGet({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  const params = new URL(request.url).searchParams;
  const folder = cleanFolderPath(params.get('path'));
  const wantFile = params.has('file');
  const file = wantFile ? cleanSourceFile(params.get('file')) : null;
  if (!folder || (wantFile && !file)) return json({ error: '받을 수 없는 원고예요.' }, 400);
  let config;
  try { config = libraryConfig(env); } catch { config = null; }
  if (!config) return json({ error: 'NAS 모듈 서비스가 연결되지 않았어요.' }, 503);
  // dir=html: WOLKO 책 HTML 규약 폴더(책 폴더/html/)에서
  const q = `path=${encodeURIComponent(folder)}` + (file ? `&file=${encodeURIComponent(file)}` : '') + (params.get('dir') === 'html' ? '&dir=html' : '');
  let res;
  try { res = await libraryRequest(config, `/source/${file ? 'file' : 'list'}?${q}`, { timeout: file ? 300000 : 60000 }); } catch { res = null; }
  if (!res) return json({ error: 'NAS 모듈 서비스에 닿지 못했어요. NAS가 켜져 있는지 확인해 주세요.' }, 502);
  if (res.status === 404) return json({ error: 'NAS에서 이 원고를 찾지 못했어요. NAS 모듈 서비스가 원고 읽기를 모르는 예전 판일 수도 있어요.' }, 404);
  if (res.status !== 200) return json({ error: 'NAS에서 원고를 받지 못했어요.' }, 502);
  if (!file) {
    let data;
    try { data = await res.json(); } catch { return json({ error: 'NAS 원고 목록을 읽지 못했어요.' }, 502); }
    const files = (Array.isArray(data?.files) ? data.files : [])
      .filter(f => f && cleanSourceFile(f.path))
      .map(f => ({ path: cleanSourceFile(f.path), size: num(f.size), mtime: str(f.mtime, 40) }))
      .slice(0, 600);
    return json({ files });
  }
  const headers = {
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.split('/').pop())}`,
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*', // 안드로이드 앱(웹뷰)이 받도록. 로그인 토큰이 있어야 하는 것은 그대로
  };
  const length = res.headers.get('content-length');
  if (length) headers['Content-Length'] = length;
  return new Response(res.body, { headers });
}
