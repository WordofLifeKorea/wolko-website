/**
 * 빠진 영수증 찾기 (회계 담당 전용)
 *
 * 리포트에 영수증이 붙지 않은 채 저장되었을 때, 제출자가 올렸지만 어느 리포트에도 붙지 않은 영수증을 찾아 다시 붙인다.
 * (예전 제출 코드는 첫 제출 시도가 중간에 실패하면 임시 영수증을 이미 지운 뒤라, 다시 낸 리포트에서 영수증이 말없이 빠졌다.
 *  그 파일들은 저장되지 못한 리포트 번호 아래에 남아 있거나, 제출자의 임시 영수증으로 남아 있다.)
 *
 * GET  ?reportId=                                   → { report: {id, rows:[{when,item,amountKrw,receipts}]}, candidates: [{ src, srcReport, fid, name, type, at }] }
 * GET  ?reportId=&src=&srcReport=&fid=&file=1       → 후보 파일(미리보기)
 * POST { reportId, row(0부터), src, srcReport, fid } → 그 항목에 영수증을 붙인다(리포트 기록에 남는다)
 *
 * src: 'tmp'    = 제출자의 임시 영수증  expense:receipt:tmp:{email}:{fid}
 *      'orphan' = 저장되지 않은 리포트 번호 아래의 영수증  expense:receipt:{srcReport}:{fid}
 * 후보는 메타데이터의 올린 사람(owner)이 그 리포트의 제출자인 것만 — 다른 사람의 파일은 보이지도 붙지도 않는다.
 */
import { fileKV } from '../../lib/nasFileKV.js';
import {
  REPORT_PREFIX, RECEIPT_PREFIX, MAX_RECEIPTS_PER_ROW, err, clip, expenseSession, listReports, bustReportCache, copyReceiptEntry,
} from '../../lib/expenses.js';

const H = { 'Cache-Control': 'no-store' };
const FID = /^[0-9a-f-]{36}$/;
const REPORT_ID = /^exp-[A-Za-z0-9-]{4,60}$/;
const TEMP_TTL = 60 * 60 * 24 * 60;   // receipt.js 와 같은 값 — 만료 시각에서 올린 시각을 거꾸로 구한다

async function listAll(env, prefix) {
  const keys = [];
  let cursor;
  do {
    const page = await env.CAMP_KV.list({ prefix, limit: 1000, ...(cursor ? { cursor } : {}) });
    keys.push(...page.keys);
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return keys;
}

function sourceKey(src, srcReport, fid, owner) {
  if (!FID.test(fid || '')) return null;
  if (src === 'tmp') return `${RECEIPT_PREFIX}tmp:${owner}:${fid}`;
  if (src === 'orphan' && REPORT_ID.test(srcReport || '')) return `${RECEIPT_PREFIX}${srcReport}:${fid}`;
  return null;
}

/** 제출자가 올렸지만 지금 있는 리포트 어디에도 붙어 있지 않은 영수증 */
async function candidatesFor(env, report) {
  const owner = report.submitterEmail;
  const reports = await listReports(env);
  const liveIds = new Set(reports.map(r => r.id));
  const attached = new Set(reports.filter(r => r.submitterEmail === owner).flatMap(r => (r.rows || []).flatMap(x => (x.receipts || []).map(f => f.id))));
  const out = [], seen = new Set();
  for (const k of await listAll(env, `${RECEIPT_PREFIX}tmp:${owner}:`)) {
    const fid = k.name.slice(k.name.lastIndexOf(':') + 1);
    if (!FID.test(fid) || attached.has(fid) || seen.has(fid)) continue;
    seen.add(fid);
    out.push({ src: 'tmp', srcReport: '', fid, name: k.metadata?.name || '', type: k.metadata?.type || '',
      at: k.expiration ? new Date((k.expiration - TEMP_TTL) * 1000).toISOString() : '' });
  }
  for (const k of await listAll(env, `${RECEIPT_PREFIX}exp-`)) {
    const rest = k.name.slice(RECEIPT_PREFIX.length), cut = rest.lastIndexOf(':');
    const srcReport = rest.slice(0, cut), fid = rest.slice(cut + 1);
    if (liveIds.has(srcReport) || !REPORT_ID.test(srcReport) || !FID.test(fid)) continue;
    if ((k.metadata?.owner || '') !== owner || attached.has(fid) || seen.has(fid)) continue;
    seen.add(fid);
    const ts = Number(srcReport.split('-')[1]);
    out.push({ src: 'orphan', srcReport, fid, name: k.metadata?.name || '', type: k.metadata?.type || '', at: ts ? new Date(ts).toISOString() : '' });
  }
  return out.sort((a, b) => String(a.at).localeCompare(String(b.at)) || a.name.localeCompare(b.name));
}

async function load(request, env, reportId) {
  const session = await expenseSession(request, env);
  if (!session) return { error: err('포탈 로그인이 필요합니다.', 401) };
  if (!session.isAccountant) return { error: err('회계 담당자만 사용할 수 있습니다.', 403) };
  const report = REPORT_ID.test(reportId || '') ? await env.CAMP_KV.get(`${REPORT_PREFIX}${reportId}`, 'json') : null;
  if (!report) return { error: err('리포트를 찾을 수 없습니다.', 404) };
  return { session, report };
}

export async function onRequestGet({ env, request }) {
  const url = new URL(request.url);
  const { error, report } = await load(request, env, clip(url.searchParams.get('reportId'), 80));
  if (error) return error;

  if (url.searchParams.get('file') === '1') {
    const key = sourceKey(url.searchParams.get('src'), clip(url.searchParams.get('srcReport'), 80), clip(url.searchParams.get('fid'), 64), report.submitterEmail);
    if (!key) return err('잘못된 요청입니다.');
    const raw = await env.CAMP_KV.getWithMetadata(key, 'stream');
    await raw.value?.cancel?.();
    if (raw.value == null || (raw.metadata?.owner || '') !== report.submitterEmail) return err('파일을 찾을 수 없습니다.', 404);
    const file = await fileKV(env).getWithMetadata(key, 'arrayBuffer');
    if (!file.value) return err('파일을 찾을 수 없습니다.', 404);
    return new Response(file.value, { headers: { 'Content-Type': file.metadata?.type || 'application/octet-stream', 'Cache-Control': 'private, max-age=300' } });
  }

  return Response.json({
    report: { id: report.id, rows: report.rows.map(r => ({ when: r.when || '', item: r.item || '', amountKrw: r.amountKrw || 0, receipts: (r.receipts || []).length })) },
    candidates: await candidatesFor(env, report),
  }, { headers: H });
}

export async function onRequestPost({ env, request }) {
  let body;
  try { body = await request.json(); } catch { return err('잘못된 요청입니다.'); }
  const { error, session, report } = await load(request, env, clip(body?.reportId, 80));
  if (error) return error;
  const i = Number(body?.row);
  const row = Number.isInteger(i) ? report.rows[i] : null;
  if (!row) return err('항목을 고르세요.');
  row.receipts = row.receipts || [];
  if (row.receipts.length >= MAX_RECEIPTS_PER_ROW) return err(`한 항목에는 영수증을 ${MAX_RECEIPTS_PER_ROW}장까지 붙일 수 있습니다.`);
  const fid = clip(body?.fid, 64);
  if (report.rows.some(r => (r.receipts || []).some(f => f.id === fid))) return err('이미 이 리포트에 붙어 있는 영수증입니다.', 409);
  const src = sourceKey(body?.src, clip(body?.srcReport, 80), fid, report.submitterEmail);
  if (!src) return err('잘못된 요청입니다.');
  const raw = await env.CAMP_KV.getWithMetadata(src, 'stream');
  await raw.value?.cancel?.();
  if (raw.value == null || (raw.metadata?.owner || '') !== report.submitterEmail) return err('파일을 찾을 수 없습니다.', 404);

  if (!await copyReceiptEntry(env, src, `${RECEIPT_PREFIX}${report.id}:${fid}`)) return err('파일을 찾을 수 없습니다.', 404);
  row.receipts.push({ id: fid, name: clip(raw.metadata?.name, 160) || 'receipt', type: clip(raw.metadata?.type, 60) });
  report.log = [...(report.log || []), { at: new Date().toISOString(), by: session.email, action: 'attach-receipt', row: i + 1, fid }];
  await env.CAMP_KV.put(`${REPORT_PREFIX}${report.id}`, JSON.stringify(report));
  bustReportCache();
  return Response.json({ ok: true, row: i, receipts: row.receipts }, { headers: H });
}
