import { fileKV } from '../../lib/nasFileKV.js';
/**
 * POST /api/expense/receipt   body: { name, type, data(base64 dataURL) }
 *      → 영수증을 KV에 임시 저장하고 { id } 반환. 리포트 제출 시 rows[].receipts 에 이 id를 담는다.
 *        (리포트 id가 아직 없으므로 업로더 이메일 아래에 임시 키로 저장 → 제출 때 리포트 키로 옮김)
 * GET  /api/expense/receipt?reportId=&fileId=   → 영수증 파일 (제출자 / 승인자 / 회계담당만)
 * GET  /api/expense/receipt?draft=1&fileId=      → 아직 제출하지 않은 내 임시 영수증 (작성 중인 리포트를 다시 열었을 때 미리보기용, 본인만)
 *
 * 화면에서 이미지를 미리 줄여서 올리므로 대부분 수백 KB 수준이다.
 */
import {
  RECEIPT_PREFIX, REPORT_PREFIX, MAX_RECEIPT_BYTES, ALLOWED_RECEIPT_TYPES,
  err, clip, expenseSession, copyReceiptEntry, tempReceiptKey, keepReceiptKey,
} from '../../lib/expenses.js';

const tempKey = tempReceiptKey;
const finalKey = (reportId, id) => `${RECEIPT_PREFIX}${reportId}:${id}`;
const TEMP_TTL = 60 * 60 * 24 * 60; // 제출되지 못한 임시 파일은 60일 뒤 자동 삭제 (임시저장 초안 보관 기간과 같다)

function base64ToBytes(dataUrl) {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function onRequestPost({ env, request }) {
  const session = await expenseSession(request, env);
  if (!session) return err('포탈 로그인이 필요합니다.', 401);

  let body;
  try { body = await request.json(); } catch { return err('잘못된 요청입니다.'); }

  const type = clip(body.type, 60);
  const name = clip(body.name, 160) || 'receipt';
  if (!ALLOWED_RECEIPT_TYPES.includes(type)) return err('이미지(JPG/PNG/WebP/HEIC) 또는 PDF만 첨부할 수 있습니다.');
  if (typeof body.data !== 'string' || !body.data.includes(',')) return err('파일 데이터가 올바르지 않습니다.');

  let bytes;
  try { bytes = base64ToBytes(body.data); } catch { return err('파일을 읽을 수 없습니다.'); }
  if (bytes.length > MAX_RECEIPT_BYTES) return err('영수증 파일은 8MB 이하만 첨부할 수 있습니다.');

  const id = crypto.randomUUID();
  await fileKV(env).put(tempKey(session.email, id), bytes, {
    expirationTtl: TEMP_TTL,
    metadata: { name, type, owner: session.email, at: new Date().toISOString() },
  });
  // 영구 사본(참조만 복사, 만료 없음) — 임시 키가 60일 뒤 만료되거나 리포트에서 빠져도 파일을 다시 찾을 수 있다
  await copyReceiptEntry(env, tempKey(session.email, id), keepReceiptKey(session.email, id));
  return Response.json({ ok: true, id, name, type }, { headers: { 'Access-Control-Allow-Origin': '*' } });
}

/**
 * 리포트 영구 키에서 읽고, 없으면(아주 예전 리포트) 제출자의 임시 키에 남아 있는지 보고 영구 키로 참조를 복사해 둔다.
 * 임시 키는 지우지 않는다 — 60일 뒤 저절로 만료된다.
 */
async function loadReceipt(env, report, fileId) {
  const final = await fileKV(env).getWithMetadata(finalKey(report.id, fileId), 'arrayBuffer');
  if (final.value) return final;
  if (!await copyReceiptEntry(env, tempKey(report.submitterEmail, fileId), finalKey(report.id, fileId))
    && !await copyReceiptEntry(env, keepReceiptKey(report.submitterEmail, fileId), finalKey(report.id, fileId))) return null;
  const moved = await fileKV(env).getWithMetadata(finalKey(report.id, fileId), 'arrayBuffer');
  return moved.value ? moved : null;
}

export async function onRequestGet({ env, request }) {
  const session = await expenseSession(request, env);
  if (!session) return err('포탈 로그인이 필요합니다.', 401);

  const url = new URL(request.url);
  const reportId = clip(url.searchParams.get('reportId'), 80);
  const fileId = clip(url.searchParams.get('fileId'), 64);

  if (url.searchParams.get('draft') === '1') {
    // 내가 올린 임시 파일만 — 키에 내 이메일이 들어 있어 남의 것은 읽을 수 없다
    let tmp = fileId ? await fileKV(env).getWithMetadata(tempKey(session.email, fileId), 'arrayBuffer') : { value: null };
    if (!tmp.value && fileId) tmp = await fileKV(env).getWithMetadata(keepReceiptKey(session.email, fileId), 'arrayBuffer');   // 임시 키가 만료됐어도 영구 사본으로
    if (!tmp.value) return err('임시 저장 기간(60일)이 지나 파일이 사라졌습니다. 다시 첨부해 주세요.', 404);
    const meta = tmp.metadata || {};
    return new Response(tmp.value, { headers: {
      'Content-Type': meta.type || 'application/octet-stream',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(meta.name || 'receipt')}`,
      'Cache-Control': 'private, max-age=300',
    } });
  }

  const report = reportId ? await fileKV(env).get(`${REPORT_PREFIX}${reportId}`, 'json') : null;
  if (!report) return err('리포트를 찾을 수 없습니다.', 404);

  const isOwner = report.submitterEmail === session.email;
  const canSee = isOwner || session.isApprover || session.isAccountant; // 승인자·회계담당은 모든 리포트의 영수증 열람 가능
  if (!canSee) return err('열람 권한이 없습니다.', 403);

  const known = report.rows.some(r => r.receipts.some(f => f.id === fileId));
  if (!known) return err('영수증을 찾을 수 없습니다.', 404);

  const file = await loadReceipt(env, report, fileId);
  if (!file) return err('영수증 파일이 없습니다.', 404);

  const meta = file.metadata || {};
  return new Response(file.value, {
    headers: {
      'Content-Type': meta.type || 'application/octet-stream',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(meta.name || 'receipt')}`,
      'Cache-Control': 'private, max-age=300',
    },
  });
}

export async function onRequestOptions() {
  return new Response(null, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}
