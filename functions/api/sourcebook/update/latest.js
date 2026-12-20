/**
 * GET /api/sourcebook/update/latest?platform=win|mac|android — NAS 「월코 소스북 설치파일」에서 이 운영체제의 가장 새 버전 (포탈 계정 누구나)
 *   응답 { configured, installer: { version, name, size, sha512 } | null }
 *   NAS 서비스가 설정되지 않았으면 { configured: false } — 프로그램은 예전처럼 NAS 폴더만 본다.
 */
import { portalSession } from '../../../lib/hubAccounts.js';
import { libraryConfig, libraryRequest, cleanInstaller, UPDATE_PLATFORMS } from '../../../lib/sourcebookLibrary.js';
import { json, LOGIN, options } from '../../../lib/sourcebookHttp.js';

export const onRequestOptions = options('GET');

export async function onRequestGet({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  const platform = new URL(request.url).searchParams.get('platform');
  if (!UPDATE_PLATFORMS[platform]) return json({ error: '운영체제를 알 수 없어요.' }, 400);
  let config;
  try { config = libraryConfig(env); } catch { return json({ error: 'NAS 서비스 설정이 올바르지 않아요.' }, 500); }
  if (!config) return json({ configured: false, installer: null });
  let res;
  try { res = await libraryRequest(config, `/updates/latest?platform=${platform}`); } catch { res = null; }
  if (!res) return json({ error: 'NAS에 닿지 못했어요. NAS가 켜져 있는지 확인해 주세요.' }, 502);
  // 예전 NAS 서비스에는 이 길이 없다 (404) — 서비스 파일을 새로 바꿔야 한다
  if (res.status === 404) return json({ error: 'NAS 서비스가 아직 업데이트 받기를 모르는 예전 판이에요. NAS의 server.mjs 를 새로 바꿔 주세요.' }, 502);
  if (res.status !== 200) return json({ error: 'NAS에서 업데이트 정보를 받지 못했어요.' }, 502);
  let data;
  try { data = await res.json(); } catch { return json({ error: 'NAS 업데이트 정보를 읽지 못했어요.' }, 502); }
  return json({ configured: true, installer: cleanInstaller(data, platform) });
}
