import { fileKV } from './nasFileKV.js';
/**
 * 경비 리포트(Expense Report) 공용 헬퍼.
 *
 * 흐름:  submitted(제출) → approved(승인 + 카테고리 확정) → processed(송금 완료)
 *                       ↘ rejected(반려)
 *
 * 권한 (경비 리포트 전용 — 포탈 계정의 role(master/admin/counselor)과는 무관하며, 아래 목록으로만 결정):
 *  - 제출자   : 승인된 포탈 계정이면 누구나 (본인 리포트만 조회/철회)
 *  - 승인자   : EXPENSE_ADMIN_EMAILS 의 '관리자' 등급만 (본인이 제출한 건은 승인 불가).
 *               Developer / Owner / Member 등급은 승인도, 다른 사람 리포트 조회도 할 수 없다.
 *  - 회계담당 : 아래 ACCOUNTANT_EMAILS 목록의 계정. 화면에서 지정하지 않고,
 *               관리자가 Claude에게 요청하면 이 목록을 코드에서 수정해 배포한다.
 *               송금 완료 처리를 하고 승인 알림 메일을 받는다.
 *  - 전체 조회 : 승인자(master/admin)와 회계담당만 모든 사람의 리포트를 볼 수 있다.
 *               그 외 계정은 본인 리포트만 조회 가능.
 *
 * 저장소(CAMP_KV):
 *  - expense:report:{id}            리포트 JSON
 *  - expense:receipt:{id}:{fileId}  영수증 바이너리 (메타데이터에 파일명/타입)
 */
import {
  parseHubSessionToken, getAccount, normalizeEmail,
} from './hubAccounts.js';

/**
 * 경비 '관리자' 등급 — 리포트 승인 + 모든 사람의 리포트 조회 권한 (소문자 이메일).
 * 등급 변경은 관리자가 Claude에게 요청 → 이 목록을 수정해 배포한다.
 *   관리자 : 사무엘(samuelsong) · Jacob Morse · Jeremy Rodgers · 손진영(회계 겸임)
 *   임시  : Owner(admin@wolko.org) — 홈페이지 개발이 끝날 때까지 회계 관리자 권한 (끝나면 제거)
 *   그 외  : Developer(hkim3) · Member(ychae, joemin, peterchae …) → 본인 것만
 */
export const EXPENSE_ADMIN_EMAILS = [
  'samuelsong@wol.org',
  'jacobmorse@wol.org',
  'jeremyrodgers@wol.org',
  'jennyson@wol.org',
  'admin@wolko.org', // 임시: 홈페이지 개발 종료 시 제거
];

/** 장부 회계 담당 포탈 로그인 이메일(소문자). 예: 손진영(Jenny) */
export const ACCOUNTANT_EMAILS = [
  'jennyson@wol.org',
  'ylee7@wol.org', // 이예영(Rose) — 회계 담당만(경비 승인 권한 없음)
  'admin@wolko.org', // 임시: 홈페이지 개발 종료 시 제거
];

export const REPORT_PREFIX = 'expense:report:';
export const RECEIPT_PREFIX = 'expense:receipt:';
export const TRASH_PREFIX = 'expense:trash:';          // 회계 담당이 삭제한 리포트의 백업(복구 가능, 만료 없음)
export const TRASH_FILE_PREFIX = 'expense:trashfile:'; // 삭제된 리포트의 영수증 파일 백업
export const CORS = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' };

export const MAX_ROWS = 30;
export const MAX_RECEIPTS_PER_ROW = 5;
export const MAX_RECEIPT_BYTES = 8 * 1024 * 1024;
export const ALLOWED_RECEIPT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];

export function err(message, status = 400) {
  return Response.json({ error: message }, { status, headers: CORS });
}

export function clip(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

/** 포탈 계정에 이름이 등록되지 않은 사용자의 표시 이름 (이름이 등록되면 계정 값이 우선) */
export const DISPLAY_NAMES = { 'hkim3@wol.org': '김환규' };

/** 화면에 보일 이름: 계정에 제대로 된 이름이 있으면 그것, 이메일/이메일 앞부분뿐이면 지정된 표시 이름, 그것도 없으면 이메일 앞부분 */
export function pickName(email, accountName) {
  const e = String(email || '').toLowerCase();
  const local = e.split('@')[0];
  const n = String(accountName || '').trim();
  if (n && !n.includes('@') && n.toLowerCase() !== local) return n;
  return DISPLAY_NAMES[e] || n || local;
}

/** 요청의 포탈 토큰 → { email, name, role, isApprover, isAccountant } 또는 null */
export async function expenseSession(request, env) {
  if (!env.CAMP_KV || !env.ADMIN_PASSWORD) return null;
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return null;
  const session = await parseHubSessionToken(env.ADMIN_PASSWORD, token);
  if (!session) return null;

  const account = await getAccount(env, session.email);
  const isMaster = session.role === 'master';
  // master는 하드코딩 계정이라 KV 계정이 없을 수 있다(제출은 가능, 승인/전체조회는 위 목록에 있어야만)
  if (!isMaster && (!account || account.status !== 'approved')) return null;

  return {
    email: normalizeEmail(session.email),
    campus: account?.campus,
    name: (account?.name && !account.name.includes('@')) || DISPLAY_NAMES[normalizeEmail(session.email)] ? pickName(session.email, account?.name) : (account?.name || session.email),
    role: session.role,
    isApprover: EXPENSE_ADMIN_EMAILS.includes(normalizeEmail(session.email)),
    isAccountant: ACCOUNTANT_EMAILS.includes(normalizeEmail(session.email)),
  };
}

/** 새 리포트(제출·재제출) 알림을 받을 사람들 — 승인 권한자와는 별개로 관리한다 */
export const NEW_REPORT_NOTIFY_EMAILS = ['samuelsong@wol.org', 'jacobmorse@wol.org', 'jeremyrodgers@wol.org'];
/** 알림 메일에서 답장을 받을 주소 (발신은 인증된 wolko.org 도메인) */
/** 새 리포트(제출·재제출) 메일은 켜져 있다 — 위 NEW_REPORT_NOTIFY_EMAILS 로만 간다 */
export const NEW_REPORT_EMAIL_ENABLED = true;
/** 제출자에게 가는 결과 메일(승인됨 · 반려됨 · 송금 처리 완료)도 켜져 있다 */
export const SUBMITTER_EMAIL_ENABLED = true;
/** 그 밖의 메일(회계 담당자에게 가는 송금 요청, 되돌림 알림 등)은 일단 중지 — 포탈 알림(배지)만 사용. 다시 켜려면 true */
export const EXPENSE_EMAIL_ENABLED = false;

export const EXPENSE_REPLY_TO = 'wolkorea1@gmail.com';
export async function approverEmails() {
  return [...NEW_REPORT_NOTIFY_EMAILS];
}

/** 회계 승인 알림을 받을 사람들 */
export async function accountantEmails() {
  return [...ACCOUNTANT_EMAILS];
}

// KV list/read 횟수를 줄이기 위해 같은 워커 인스턴스 안에서는 목록을 잠깐(6초) 재사용한다. 쓰기가 일어나면 바로 비운다.
let reportCache = { at: 0, promise: null };
export function bustReportCache() { reportCache = { at: 0, promise: null }; }
export function listReports(env) {
  const now = Date.now();
  if (reportCache.promise && now - reportCache.at < 6000) return reportCache.promise.then(items => items.map(r => ({ ...r })));
  const promise = loadReports(env);
  reportCache = { at: now, promise };
  promise.catch(() => { if (reportCache.promise === promise) bustReportCache(); });
  return promise.then(items => items.map(r => ({ ...r })));
}
async function loadReports(env) {
  const items = [];
  let cursor;
  do {
    const result = await fileKV(env).list({ prefix: REPORT_PREFIX, ...(cursor ? { cursor } : {}), limit: 1000 });
    const values = await Promise.all(result.keys.map(k => fileKV(env).get(k.name, 'json')));
    items.push(...values.filter(Boolean));
    cursor = result.list_complete ? null : result.cursor;
  } while (cursor);
  return items.sort((a, b) => new Date(b.submittedAt || 0) - new Date(a.submittedAt || 0));
}

export function totalOf(rows) {
  return Math.round(rows.reduce((sum, r) => sum + (Number(r.amountKrw) || 0), 0));
}

export function formatKrw(amount) {
  return '₩' + Math.round(Number(amount) || 0).toLocaleString('ko-KR');
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** 알림 메일 공통 본문 */
export function reportEmailHtml({ heading, intro, report, url, ctaLabel }) {
  const rows = (report.rows || []).map(r => `
    <tr>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;">${esc(r.account || r.source)}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;"><strong>${esc(r.item || '')}</strong>${r.item ? '<br>' : ''}<span style="color:#5a7585;">${esc(r.ministryPurpose)}</span></td>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right;">${formatKrw(r.amountKrw)}</td>
    </tr>`).join('');
  return `
    <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;">
      <h2 style="color:#004f68;margin:0 0 12px;">${esc(heading)}</h2>
      <p style="margin:0 0 16px;">${intro}</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:8px;">
        <tr><td style="color:#5a7585;width:110px;padding:4px 0;">제출자</td><td>${esc(report.submitterName)} (${esc(report.submitterEmail)})</td></tr>
        <tr><td style="color:#5a7585;padding:4px 0;">설명</td><td>${esc(report.description || '—')}</td></tr>
        <tr><td style="color:#5a7585;padding:4px 0;">합계</td><td><strong>${formatKrw(report.total)}</strong></td></tr>
      </table>
      <table style="width:100%;border-collapse:collapse;font-size:13px;">${rows}</table>
      <p style="margin:24px 0;">
        <a href="${url}" style="background:#004f68;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:700;display:inline-block;">${esc(ctaLabel)}</a>
      </p>
    </div>`;
}

/**
 * 제출/수정 시점에 임시 영수증(3일 만료)을 리포트 소유의 영구 키로 옮긴다.
 * 이미 영구 키에 있는 파일은 그대로 두고, 어디에도 없는 id는 목록에서 제거한다.
 */
export async function finalizeReceipts(env, report) {
  // 한 사진에 영수증이 여러 장 찍혀 여러 항목이 같은 파일을 쓰면, 이미 옮긴 파일은 다시 찾지 않는다
  // (KV 가 방금 쓴 키를 잠시 "없음"으로 보여 줄 수 있어, 두 번째 항목의 영수증이 빠지는 것을 막는다)
  const moved = new Set();
  for (const row of report.rows) {
    const kept = [];
    for (const f of row.receipts) {
      if (moved.has(f.id)) { kept.push(f); continue; }
      const finalKey = `${RECEIPT_PREFIX}${report.id}:${f.id}`;
      const tmpKey = `${RECEIPT_PREFIX}tmp:${report.submitterEmail}:${f.id}`;
      const already = await fileKV(env).getWithMetadata(finalKey, 'arrayBuffer');
      if (already.value) { moved.add(f.id); kept.push(f); continue; }
      const tmp = await fileKV(env).getWithMetadata(tmpKey, 'arrayBuffer');
      if (!tmp.value) continue;
      await fileKV(env).put(finalKey, tmp.value, { metadata: tmp.metadata });
      await fileKV(env).delete(tmpKey);
      moved.add(f.id);
      kept.push(f);
    }
    row.receipts = kept;
  }
}

/**
 * 리포트를 삭제하되 복구할 수 있게 통째로 백업한다.
 * 순서: 백업 기록·영수증 복사 → 원본 영수증 삭제 → 원본 리포트 삭제 (중간에 실패해도 데이터가 사라지지 않게)
 */
export async function trashReport(env, report, by) {
  const files = [];
  for (const row of report.rows) {
    for (const f of row.receipts || []) {
      const src = await fileKV(env).getWithMetadata(`${RECEIPT_PREFIX}${report.id}:${f.id}`, 'arrayBuffer');
      if (!src.value) continue;
      await fileKV(env).put(`${TRASH_FILE_PREFIX}${report.id}:${f.id}`, src.value, { metadata: src.metadata });
      files.push(f.id);
    }
  }
  const record = { report, files, deletedAt: new Date().toISOString(), deletedBy: by.email, deletedByName: by.name };
  await fileKV(env).put(`${TRASH_PREFIX}${report.id}`, JSON.stringify(record));
  await Promise.all(files.map(fid => fileKV(env).delete(`${RECEIPT_PREFIX}${report.id}:${fid}`)));
  await fileKV(env).delete(`${REPORT_PREFIX}${report.id}`);
  return record;
}

/** 삭제된 리포트를 원래대로 되살린다(영수증 포함). 이미 같은 ID의 리포트가 있으면 null. */
export async function restoreReport(env, id, by) {
  const record = await fileKV(env).get(`${TRASH_PREFIX}${id}`, 'json');
  if (!record) return { error: 'notfound' };
  if (await fileKV(env).get(`${REPORT_PREFIX}${id}`)) return { error: 'exists' };
  for (const fid of record.files || []) {
    const src = await fileKV(env).getWithMetadata(`${TRASH_FILE_PREFIX}${id}:${fid}`, 'arrayBuffer');
    if (src.value) await fileKV(env).put(`${RECEIPT_PREFIX}${id}:${fid}`, src.value, { metadata: src.metadata });
  }
  const report = record.report;
  report.log = [...(report.log || []), { at: new Date().toISOString(), by: by.email, action: 'restore' }];
  await fileKV(env).put(`${REPORT_PREFIX}${id}`, JSON.stringify(report));
  await Promise.all([
    fileKV(env).delete(`${TRASH_PREFIX}${id}`),
    ...(record.files || []).map(fid => fileKV(env).delete(`${TRASH_FILE_PREFIX}${id}:${fid}`)),
  ]);
  return { report };
}

export async function listTrash(env) {
  const items = [];
  let cursor;
  do {
    const result = await fileKV(env).list({ prefix: TRASH_PREFIX, ...(cursor ? { cursor } : {}), limit: 1000 });
    const values = await Promise.all(result.keys.map(k => fileKV(env).get(k.name, 'json')));
    items.push(...values.filter(Boolean));
    cursor = result.list_complete ? null : result.cursor;
  } while (cursor);
  return items.sort((a, b) => new Date(b.deletedAt || 0) - new Date(a.deletedAt || 0));
}
