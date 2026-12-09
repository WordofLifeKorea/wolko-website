/**
 * 사무실 공용 대시보드에서 이름을 눌러 신청/취소 — 전용 열쇠(X-Board-Key)로만.
 *   POST   /api/board/signup  { kind: 'kitchen' | 'drive', date, slot, member }   → 201 { ok, name, noPhone }
 *   DELETE /api/board/signup?kind=…&date=…&slot=…&member=…                        → 200 { ok, removed }
 * member 는 화면 데이터의 번호표(id). 평택센터의 승인된 멤버만 넣을 수 있고, 오늘 이후 · 화면에 보이는 두 주 안의 열린 칸만 된다.
 * 실패하면 { error, code } — code: closed · full · dup · taken · past · range · member · race · input
 */
import { boardAuth, boardCancel, boardSignUp } from '../../lib/officeBoard.js';

const H = { 'Cache-Control': 'no-store' };
const denied = () => Response.json({ error: '이 화면 전용 열쇠가 필요합니다.', code: 'key' }, { status: 401, headers: H });

export async function onRequestPost({ env, request }) {
  if (!(await boardAuth(request, env))) return denied();
  let body;
  try { body = await request.json(); } catch { return Response.json({ error: '잘못된 요청입니다.', code: 'input' }, { status: 400, headers: H }); }
  const result = await boardSignUp(env, body);
  return Response.json(result.body, { status: result.status, headers: H });
}

export async function onRequestDelete({ env, request }) {
  if (!(await boardAuth(request, env))) return denied();
  const q = new URL(request.url).searchParams;
  const result = await boardCancel(env, { kind: q.get('kind'), date: q.get('date'), slot: q.get('slot'), member: q.get('member') });
  return Response.json(result.body, { status: result.status, headers: H });
}
