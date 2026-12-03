/**
 * GET /api/bulletpoint/verse?ref=<요 3:16> — 설교 슬라이드에 넣을 성경 구절(개역한글 + 영어)
 * 응답 { ref, ko, en, koVersion, enVersion }. 못 찾으면 400 { error: '<안내 글>' }.
 */
import { bpJson, requireSession } from '../../lib/bulletpointAuth.js';
import { lookupVerse } from '../../lib/bibleLookup.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireSession(request, env);
  if (auth.response) return auth.response;
  const ref = (new URL(request.url).searchParams.get('ref') || '').trim().slice(0, 80);
  if (!ref) return bpJson({ error: '구절 주소를 입력해 주세요.' }, 400);
  try {
    return bpJson(await lookupVerse(env, ref));
  } catch (e) {
    return bpJson({ error: e instanceof Error && e.message ? e.message : '성경 구절을 찾지 못했어요.' }, 400);
  }
}
