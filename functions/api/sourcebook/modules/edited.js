/**
 * 앱에서 고친 원고를 NAS 책 폴더 안 「앱 수정본」 폴더에 쓴다 (NAS 원본은 그대로, 리소스 개발 프로젝트가 가져가 보도록)
 *   POST /api/sourcebook/modules/edited  { path: <책 폴더>, files: [{ name: '고친 곳.md' | 'source/<파일>.py', text }] }
 *   → { ok, written }   보낸 것으로 앱 수정본을 통째로 바꾼다 (NAS 모듈 서비스가 같은 규칙으로 다시 확인한다)
 * 포탈 계정 누구나 (책장 책을 고칠 수 있는 사람과 같다).
 */
import { portalSession } from '../../../lib/hubAccounts.js';
import { libraryConfig, libraryRequest, cleanFolderPath, cleanEditedName } from '../../../lib/sourcebookLibrary.js';
import { json, LOGIN, options } from '../../../lib/sourcebookHttp.js';

export const onRequestOptions = options('POST');

const MAX_FILES = 60;
const MAX_TOTAL = 16 * 1024 * 1024;

export async function onRequestPost({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: LOGIN }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ error: '보낸 내용을 읽지 못했어요.' }, 400); }
  const folder = cleanFolderPath(body && body.path);
  const list = Array.isArray(body && body.files) ? body.files : [];
  if (!folder || !list.length || list.length > MAX_FILES) return json({ error: '쓸 수 없는 원고예요.' }, 400);
  let total = 0;
  const files = [];
  for (const f of list) {
    const name = cleanEditedName(f && f.name);
    if (!name || typeof f.text !== 'string') return json({ error: '쓸 수 없는 파일 이름이에요.' }, 400);
    total += f.text.length * 3;
    files.push({ name, text: f.text });
  }
  if (total > MAX_TOTAL * 2) return json({ error: '고친 원고가 너무 커요.' }, 413);
  let config;
  try { config = libraryConfig(env); } catch { config = null; }
  if (!config) return json({ error: 'NAS 모듈 서비스가 연결되지 않았어요.' }, 503);
  let res;
  try { res = await libraryRequest(config, '/edited', { method: 'POST', json: { path: folder, files }, timeout: 120000 }); } catch { res = null; }
  if (!res) return json({ error: 'NAS 모듈 서비스에 닿지 못했어요. NAS가 켜져 있는지 확인해 주세요.' }, 502);
  if (res.status === 403 || res.status === 405 || (res.status === 404 && !(res.headers.get('content-type') || '').includes('json'))) {
    return json({ error: 'NAS 모듈 서비스가 아직 고친 원고 쓰기를 모르는 예전 판이에요.' }, 501);
  }
  if (res.status === 404) return json({ error: 'NAS에서 이 책 폴더(source/build.py)를 찾지 못했어요.' }, 404);
  if (res.status !== 200) return json({ error: 'NAS에 고친 원고를 쓰지 못했어요.' }, 502);
  let data;
  try { data = await res.json(); } catch { data = {}; }
  const written = (Array.isArray(data.written) ? data.written : []).map(cleanEditedName).filter(Boolean);
  return json({ ok: true, written });
}
