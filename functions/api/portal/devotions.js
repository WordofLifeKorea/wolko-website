/**
 * 디보션 · 스태프 모임 기록 — 포탈에 로그인한 계정이면 누구나
 *   GET    /api/portal/devotions                       → { devotions: [...], total } (정리본 + 스태프가 올린 기록, 모임 날짜 최신순)
 *   POST   /api/portal/devotions  { date, title?, speaker?, verseRef?, verseText?, body?, notes?, meeting?, en? } → 기록 올리기(meeting: 미팅 기록 — 첫 화면에는 반영하지 않는다)
 *   POST   /api/portal/devotions  { action:'edit', id, ...같은 칸 }  → 내가 올린 것 고치기 (본인만)
 *   DELETE /api/portal/devotions?id=…                  → 내가 올린 것 지우기 (본인만)
 * 올리기 · 고치기 · 지우기 응답에는 첫 화면 공지 · 기도제목 반영 결과 sync: { notices, prayers, error? } 가 붙는다(반영이 실패해도 저장은 성공).
 */
import { portalSession } from '../../lib/hubAccounts.js';
import { addDevotion, devotionBoard, editDevotion, removeDevotion, retryPendingDevotions } from '../../lib/devotions.js';

const H = { 'Cache-Control': 'no-store' };
const fail = (error, status = 400) => Response.json({ error }, { status, headers: H });

async function need(request, env) {
  const session = await portalSession(request, env);
  return session ? { session } : { response: fail('포탈 로그인이 필요합니다.', 401) };
}

export async function onRequestGet({ env, request, waitUntil }) {
  const { session, response } = await need(request, env);
  if (response) return response;
  const board = await devotionBoard(env, session);
  // 번역하지 못한 칸이 있으면 뒤에서 다시 번역한다(다음에 열 때 채워져 있다)
  if (waitUntil && board.devotions.some(d => d.trPending)) waitUntil(retryPendingDevotions(env).catch(() => 0));
  return Response.json(board, { headers: H });
}

export async function onRequestPost({ env, request }) {
  const { session, response } = await need(request, env);
  if (response) return response;
  let body;
  try { body = await request.json(); } catch { return fail('잘못된 요청입니다.'); }
  if (body?.action === 'edit') {
    const out = await editDevotion(env, session, String(body.id || ''), body);
    return out.error ? fail(out.error, out.status) : Response.json({ ok: true, sync: out.sync, ...(await devotionBoard(env, session)) }, { headers: H });
  }
  const out = await addDevotion(env, session, body);
  return out.error ? fail(out.error, out.status) : Response.json({ ok: true, id: out.item.id, sync: out.sync, ...(await devotionBoard(env, session)) }, { status: 201, headers: H });
}

export async function onRequestDelete({ env, request }) {
  const { session, response } = await need(request, env);
  if (response) return response;
  const out = await removeDevotion(env, session, new URL(request.url).searchParams.get('id') || '');
  return out.error ? fail(out.error, out.status) : Response.json({ ok: true, sync: out.sync, ...(await devotionBoard(env, session)) }, { headers: H });
}
