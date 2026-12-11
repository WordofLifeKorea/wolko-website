/**
 * GET /api/board/state[?rev=…] — 사무실 공용 대시보드(/dashboard)가 15초마다 부른다. 전용 열쇠(X-Board-Key)로만 열린다.
 *   rev 가 지금 도장과 같으면 { same: true, rev, version, now } 만 — 바뀐 게 없다는 뜻(서버 읽기 1~2번).
 *   다르거나 없으면 화면 데이터 한 벌(functions/lib/officeBoard.js 의 buildBoard) + rev.
 */
import { BOARD_VERSION, boardAuth, buildBoard } from '../../lib/officeBoard.js';
import { readBoardRev } from '../../lib/boardRev.js';

const H = { 'Cache-Control': 'no-store' };

export async function onRequestGet(context) {
  const { env, request } = context;
  if (!(await boardAuth(request, env))) return Response.json({ error: '이 화면 전용 열쇠가 필요합니다.', code: 'key' }, { status: 401, headers: H });
  const now = Date.now();
  // 도장을 먼저 읽는다 — 읽는 사이에 바뀌면 다음 물음에서 한 번 더 통째로 읽게 되어 놓치지 않는다
  const rev = await readBoardRev(env, now);
  const have = new URL(request.url).searchParams.get('rev');
  if (have && have === rev) return Response.json({ same: true, rev, version: BOARD_VERSION, now: new Date(now).toISOString() }, { headers: H });
  // 새 일정의 번역은 응답 뒤에 한다(화면이 기다리지 않게) — waitUntil 이 없는 곳에서는 기다렸다가 붙인다
  const defer = typeof context.waitUntil === 'function' ? p => context.waitUntil(p) : undefined;
  return Response.json({ ...(await buildBoard(env, now, { defer, request })), rev }, { headers: H });
}
