/**
 * GET /api/sourcebook/modules — NAS Translations 폴더의 모듈 목록 (포탈 계정 누구나)
 *   응답 { configured, modules: [{ name, path, file, files: [{ path, name, size, mtime }], bytes, mtime }], scannedAt }
 *   NAS 모듈 서비스가 아직 설정되지 않았으면 { configured: false, modules: [] } — 프로그램은 그 칸을 숨긴다.
 * 자세한 것은 functions/lib/sourcebookLibrary.js
 */
import { portalSession } from '../../../lib/hubAccounts.js';
import { libraryConfig, libraryRequest, cleanModules } from '../../../lib/sourcebookLibrary.js';
import { json, LOGIN, options } from '../../../lib/sourcebookHttp.js';

export const onRequestOptions = options('GET');

export async function onRequestGet({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  let config;
  try { config = libraryConfig(env); } catch { return json({ error: 'NAS 모듈 서비스 설정이 올바르지 않아요.' }, 500); }
  if (!config) return json({ configured: false, modules: [] });
  let res;
  try { res = await libraryRequest(config, '/modules'); } catch { res = null; }
  if (!res || res.status !== 200) return json({ error: 'NAS 모듈 서비스에 닿지 못했어요. NAS가 켜져 있는지 확인해 주세요.' }, 502);
  let data;
  try { data = await res.json(); } catch { return json({ error: 'NAS 모듈 목록을 읽지 못했어요.' }, 502); }
  return json({ configured: true, ...cleanModules(data) });
}
