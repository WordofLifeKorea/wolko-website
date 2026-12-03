/**
 * POST /api/bulletpoint/classify — 불렛포인트 앱이 가져오는 파워포인트·PDF의 장 목록을 AI가 덩어리로 다시 나눈다.
 * 몸: { fileName, source, pages, rules, libraryTitles } (그림·영상 파일 없음)
 * 응답 200 { blocks, skip } · 400 { error } 요청 틀림 · 401 로그인 · 422 { code: 'bad_answer' } AI 답이 맞지 않음
 *      · 502 { code: 'ai_error' } AI 서버 실패 · 503 { code: 'ai_off' } 키 없음
 * 슬라이드 글은 저장하지 않는다. 기록은 계정·장 수·성공 여부만.
 */
import { bpJson, requireSession } from '../../lib/bulletpointAuth.js';
import { classifyWithClaude, cleanRequest } from '../../lib/bulletpointClassify.js';

const MAX_BYTES = 1_500_000;

export async function onRequestPost({ request, env }) {
  const auth = await requireSession(request, env);
  if (auth.response) return auth.response;
  if (!String(env.ANTHROPIC_API_KEY || '').trim()) return bpJson({ code: 'ai_off' }, 503);

  // 큰 몸은 읽기 전에 막는다
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > MAX_BYTES) return bpJson({ error: 'too-large' }, 400);
  const raw = await request.text();
  if (raw.length > MAX_BYTES) return bpJson({ error: 'too-large' }, 400);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return bpJson({ error: 'bad-request' }, 400);
  }
  const { req, error } = cleanRequest(body);
  if (error) return bpJson({ error }, 400);

  const r = await classifyWithClaude(env, req);
  console.log(JSON.stringify({ event: 'bulletpoint_classify', account: auth.session.email, pages: req.pages.length, ok: r.ok, code: r.ok ? null : r.code }));
  if (r.ok) return bpJson(r.answer);
  return bpJson({ code: r.code }, r.code === 'bad_answer' ? 422 : 502);
}
