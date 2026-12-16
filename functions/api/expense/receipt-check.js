/**
 * 영수증 정기 점검 (functions/lib/receiptIntegrity.js)
 *
 * GET  → 최근 점검 결과 { lastRunAt, lastFullAt, progress, nasUnreachable, repaired, problems:[...] } (CHECK_VIEWERS 계정만 — admin@wolko.org)
 * POST { force? } → 이어서 한 묶음을 점검하고 결과를 돌려준다.
 *      admin@wolko.org 로 포탈을 열 때 화면이 부른다(30분에 한 번, force 면 바로).
 *      예약 작업은 Authorization: Bearer {EXPENSE_CHECK_TOKEN} 으로 부를 수 있다(환경변수를 넣었을 때만).
 * 점검은 아무것도 지우지 않는다. 서버 기록이 빠진 영수증은 임시 키·영구 사본에서 참조를 복사해 고쳐 둔다.
 */
import { err, expenseSession } from '../../lib/expenses.js';
import { readState, runBatch, summary, DUE_MS, CHECK_VIEWERS } from '../../lib/receiptIntegrity.js';

const H = { 'Cache-Control': 'no-store' };

function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function isScheduler(request, env) {
  const token = env.EXPENSE_CHECK_TOKEN;
  if (!token || token.length < 32) return false;
  const auth = request.headers.get('Authorization') || '';
  return auth.startsWith('Bearer ') && sameSecret(auth.slice(7), token);
}

export async function onRequestGet({ env, request }) {
  const session = await expenseSession(request, env);
  if (!session) return err('포탈 로그인이 필요합니다.', 401);
  if (!CHECK_VIEWERS.includes(session.email)) return err('영수증 점검 결과는 관리자 계정만 볼 수 있습니다.', 403);
  return Response.json(summary(await readState(env)), { headers: H });
}

export async function onRequestPost({ env, request, fetchImpl }) {
  const scheduler = isScheduler(request, env);
  if (!scheduler) {
    const session = await expenseSession(request, env);
    if (!session) return err('포탈 로그인이 필요합니다.', 401);
    if (!CHECK_VIEWERS.includes(session.email)) return err('영수증 점검은 관리자 계정만 할 수 있습니다.', 403);
  }
  let body = {};
  try { body = await request.json(); } catch { /* 본문 없이 불러도 된다 */ }
  const state = await readState(env);
  const midPass = (state.cursor || 0) > 0;   // 한 바퀴 도는 중이면 이어서 본다
  const due = !state.lastRunAt || Date.now() - Date.parse(state.lastRunAt) > DUE_MS;
  if (!scheduler && !body?.force && !midPass && !due) return Response.json({ ...summary(state), ran: false }, { headers: H });
  const next = await runBatch(env, { fetcher: fetchImpl || fetch });
  return Response.json({ ...summary(next), ran: true, more: (next.cursor || 0) > 0 && !next.nasUnreachable }, { headers: H });
}
