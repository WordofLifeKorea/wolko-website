/**
 * 사무실 공용 대시보드의 전용 열쇠 — 포탈의 마스터·관리자만.
 *   GET  /api/board/key  → { key | null, createdAt, log[] }   지금 열쇠와, 화면에서 넣고 뺀 최근 기록
 *   POST /api/board/key  → { key, createdAt }                 열쇠를 새로 만든다(예전 열쇠로 켜 둔 화면은 바로 끊긴다)
 * 화면(/dashboard)은 관리자가 포탈에 로그인한 기기에서 한 번 "이 기기를 대시보드로 쓰기"를 누르면 열쇠를 받아 기기에 저장한다.
 */
import { portalSession } from '../../lib/hubAccounts.js';
import { issueBoardKey, readBoardKey, readBoardLog } from '../../lib/officeBoard.js';

const H = { 'Cache-Control': 'no-store' };
const fail = (error, status) => Response.json({ error }, { status, headers: H });

async function adminOnly(request, env) {
  const session = await portalSession(request, env);
  if (!session) return { res: fail('포탈 로그인이 필요합니다.', 401) };
  if (session.role !== 'master' && session.role !== 'admin') return { res: fail('포탈 관리자만 사용할 수 있습니다.', 403) };
  return { session };
}

export async function onRequestGet({ env, request }) {
  const g = await adminOnly(request, env);
  if (g.res) return g.res;
  const record = await readBoardKey(env);
  return Response.json({ key: record?.key || null, createdAt: record?.createdAt || null, log: await readBoardLog(env) }, { headers: H });
}

export async function onRequestPost({ env, request }) {
  const g = await adminOnly(request, env);
  if (g.res) return g.res;
  const record = await issueBoardKey(env, g.session.email);
  return Response.json({ key: record.key, createdAt: record.createdAt }, { status: 201, headers: H });
}
