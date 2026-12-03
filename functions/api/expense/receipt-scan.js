/**
 * POST /api/expense/receipt-scan   body: { id }  — 방금 올린 내 임시 영수증(/api/expense/receipt)을 읽어
 *   → { receipts: [{ date, amount, currency, item }] }  (사진 한 장에 영수증이 여러 장 찍혀 있으면 여러 개, 모르는 칸은 null —
 *     화면은 빈 칸만 채우고 "확인 필요"로 표시한다)
 * 로그인한 포탈 사용자만, 내가 올린 임시 파일만(키에 내 이메일이 들어 있다). 남용 방지로 사용자당 하루 80장까지.
 */
import { fileKV } from '../../lib/nasFileKV.js';
import { RECEIPT_PREFIX, err, clip, expenseSession } from '../../lib/expenses.js';
import { scanReceipt, scanConfigured, scannable } from '../../lib/receiptScan.js';

export const DAILY_SCAN_LIMIT = 80;
const H = { 'Cache-Control': 'no-store' };

export async function onRequestPost({ env, request, fetchImpl }) {
  const session = await expenseSession(request, env);
  if (!session) return err('포탈 로그인이 필요합니다.', 401);
  if (!scanConfigured(env)) return Response.json({ error: '영수증 자동 인식이 설정되지 않았어요. 직접 입력해 주세요.', manual: true }, { status: 503, headers: H });
  let body;
  try { body = await request.json(); } catch { return err('잘못된 요청입니다.'); }
  const id = clip(body?.id, 64);
  if (!/^[0-9a-f-]{36}$/.test(id)) return err('영수증을 찾을 수 없어요.', 404);
  const file = await fileKV(env).getWithMetadata(`${RECEIPT_PREFIX}tmp:${session.email}:${id}`, 'arrayBuffer');
  if (!file.value) return err('영수증을 찾을 수 없어요.', 404);
  const type = file.metadata?.type || '';
  if (!scannable(type)) return Response.json({ error: '이 형식(HEIC 등)은 자동으로 읽을 수 없어요. 직접 입력해 주세요.', manual: true }, { status: 415, headers: H });

  const day = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const countKey = `expense:scan:${session.email}:${day}`;
  const used = parseInt(await env.CAMP_KV.get(countKey), 10) || 0;
  if (used >= DAILY_SCAN_LIMIT) return Response.json({ error: '오늘 영수증 자동 인식 한도를 다 썼어요. 직접 입력해 주세요.', manual: true }, { status: 429, headers: H });
  await env.CAMP_KV.put(countKey, String(used + 1), { expirationTtl: 60 * 60 * 36 });

  try {
    const result = await scanReceipt(env, new Uint8Array(file.value), type, fetchImpl || fetch);
    return Response.json(result, { headers: H });
  } catch (e) {
    console.error('receipt scan failed:', e.code, e.status, e.detail);
    return Response.json({ error: e.code === 'unsupported' ? e.message : '영수증을 읽지 못했어요. 직접 입력해 주세요.', manual: true }, { status: e.code === 'unsupported' ? 415 : 502, headers: H });
  }
}
