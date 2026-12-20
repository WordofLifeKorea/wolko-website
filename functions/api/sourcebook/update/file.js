/**
 * GET /api/sourcebook/update/file?version=<버전>&name=<설치 파일 이름> — NAS 의 설치 파일을 받는다 (포탈 계정 누구나)
 * 설치 파일은 수백 MB 라 그대로 흘려보낸다 (서버에 쌓지 않는다). 프로그램이 latest*.yml 의 sha512 로 확인한다.
 */
import { portalSession } from '../../../lib/hubAccounts.js';
import { libraryConfig, libraryRequest, cleanInstallerRequest } from '../../../lib/sourcebookLibrary.js';
import { json, LOGIN, options } from '../../../lib/sourcebookHttp.js';

export const onRequestOptions = options('GET');

export async function onRequestGet({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  const q = new URL(request.url).searchParams;
  const want = cleanInstallerRequest(q.get('version'), q.get('name'));
  if (!want) return json({ error: '받을 수 없는 설치 파일이에요.' }, 400);
  let config;
  try { config = libraryConfig(env); } catch { config = null; }
  if (!config) return json({ error: 'NAS 서비스가 연결되지 않았어요.' }, 503);
  let res;
  // NAS 가 답하기 시작할 때까지만 기다린다. 몸통은 느린 인터넷에서 오래 걸려도 끊지 않는다 (프로그램이 멈춘 연결을 따로 살핀다)
  try { res = await libraryRequest(config, `/updates/file?version=${encodeURIComponent(want.version)}&name=${encodeURIComponent(want.name)}`, { timeout: 60000, untilHeaders: true }); } catch { res = null; }
  if (!res) return json({ error: 'NAS에 닿지 못했어요. NAS가 켜져 있는지 확인해 주세요.' }, 502);
  if (res.status === 404) return json({ error: 'NAS에서 이 설치 파일을 찾지 못했어요.' }, 404);
  if (res.status !== 200) return json({ error: 'NAS에서 설치 파일을 받지 못했어요.' }, 502);
  const headers = {
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${want.name}"`,
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*', // 안드로이드 앱이 앱 안에서 받는다
  };
  const length = res.headers.get('content-length');
  if (length && /^\d+$/.test(length)) headers['Content-Length'] = length;
  return new Response(res.body, { headers });
}
