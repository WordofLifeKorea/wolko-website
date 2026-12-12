/**
 * 빠진 영수증 찾기 (회계 담당 전용)
 *
 * 리포트에 영수증이 붙지 않은 채 저장되었을 때, 제출자가 올렸지만 어느 리포트에도 붙지 않은 영수증을 찾아 다시 붙인다.
 * (예전 제출 코드는 첫 제출 시도가 중간에 실패하면 임시 영수증을 이미 지운 뒤라, 다시 낸 리포트에서 영수증이 말없이 빠졌다.
 *  그 파일들은 저장되지 못한 리포트 번호 아래에 남아 있거나, 제출자의 임시 영수증으로 남아 있다.)
 *
 * GET  ?reportId=                                   → { report: {id, rows:[{when,item,amountKrw,receipts}]}, candidates: [{ src, srcReport, fid, name, type, at }] }
 * GET  ?reportId=&src=&srcReport=&fid=&file=1       → 후보 파일(미리보기)
 * POST { reportId, row(0부터), src, srcReport, fid, auto? } → 그 항목에 영수증을 붙인다(리포트 기록에 남는다, 자동 맞추기로 붙였으면 auto)
 * POST { action: 'scan', reportId, src, srcReport, fid } → 그 영수증의 날짜·금액을 읽는다(영수증 자동 인식과 같은 기능, 결과는 30일 보관)
 * POST { action: 'match', reportId } → 읽어 둔 결과로 후보 영수증과 영수증이 없는 항목을 날짜·금액으로 대조한다(붙이지는 않는다)
 *       → { sure: [{ src, srcReport, fid, row, reading }], maybe: [...], unmatched: [...], unscanned: [fid...] }
 *   화면은 대조 결과를 보여 주고, 「일치한 것 모두 붙이기」를 누르면 확실한 짝만 하나씩 붙인다.
 *
 * src: 'tmp'    = 제출자의 임시 영수증  expense:receipt:tmp:{email}:{fid}
 *      'orphan' = 저장되지 않은 리포트 번호 아래의 영수증  expense:receipt:{srcReport}:{fid}
 * 후보는 메타데이터의 올린 사람(owner)이 그 리포트의 제출자인 것만 — 다른 사람의 파일은 보이지도 붙지도 않는다.
 */
import { fileKV } from '../../lib/nasFileKV.js';
import { scanReceipt, scanConfigured, scannable } from '../../lib/receiptScan.js';
import { matchReceipts } from '../../lib/receiptMatch.js';
import {
  REPORT_PREFIX, RECEIPT_PREFIX, MAX_RECEIPTS_PER_ROW, err, clip, expenseSession, listReports, bustReportCache, copyReceiptEntry,
} from '../../lib/expenses.js';

const H = { 'Cache-Control': 'no-store' };
const FID = /^[0-9a-f-]{36}$/;
const REPORT_ID = /^exp-[A-Za-z0-9-]{4,60}$/;
const TEMP_TTL = 60 * 60 * 24 * 60;   // receipt.js 와 같은 값 — 만료 시각에서 올린 시각을 거꾸로 구한다
const SCAN_TTL = 60 * 60 * 24 * 30;   // 읽은 결과 보관 — 다시 맞춰 봐도 또 읽지 않게
export const DAILY_RECOVER_SCANS = 150;   // 회계 담당 한 사람이 하루에 읽을 수 있는 장 수(비용 보호)
const scanKey = fid => `expense:recover-scan:${fid}`;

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
    canScan: scanConfigured(env),
  }, { headers: H });
}

async function sourceEntry(env, report, body) {
  const fid = clip(body?.fid, 64);
  const key = sourceKey(body?.src, clip(body?.srcReport, 80), fid, report.submitterEmail);
  if (!key) return { error: err('잘못된 요청입니다.') };
  const raw = await env.CAMP_KV.getWithMetadata(key, 'stream');
  await raw.value?.cancel?.();
  if (raw.value == null || (raw.metadata?.owner || '') !== report.submitterEmail) return { error: err('파일을 찾을 수 없습니다.', 404) };
  return { key, fid, metadata: raw.metadata };
}

async function handleScan(env, session, report, body, fetchImpl) {
  const src = await sourceEntry(env, report, body);
  if (src.error) return src.error;
  const cached = await env.CAMP_KV.get(scanKey(src.fid), 'json');
  if (cached) return Response.json({ ...cached, cached: true }, { headers: H });
  const type = src.metadata?.type || '';
  if (!scannable(type)) return Response.json({ error: '이 형식(HEIC 등)은 자동으로 읽을 수 없어요.', manual: true }, { status: 415, headers: H });
  if (!scanConfigured(env)) return Response.json({ error: '영수증 자동 인식이 설정되지 않았어요.', manual: true }, { status: 503, headers: H });
  const day = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const quotaKey = `expense:recover-quota:${session.email}:${day}`;
  const used = parseInt(await env.CAMP_KV.get(quotaKey), 10) || 0;
  if (used >= DAILY_RECOVER_SCANS) return Response.json({ error: '오늘 읽을 수 있는 영수증 수를 다 썼어요. 내일 다시 하거나 직접 고르세요.', manual: true }, { status: 429, headers: H });
  await env.CAMP_KV.put(quotaKey, String(used + 1), { expirationTtl: 60 * 60 * 36 });
  const file = await fileKV(env).getWithMetadata(src.key, 'arrayBuffer');
  if (!file.value) return err('파일을 찾을 수 없습니다.', 404);
  let result;
  try { result = await scanReceipt(env, new Uint8Array(file.value), type, fetchImpl || fetch); }
  catch (e) {
    console.error('recover scan failed:', e.code, e.status, e.detail);
    return Response.json({ error: '영수증을 읽지 못했어요. 직접 고르세요.', manual: true }, { status: 502, headers: H });
  }
  const readings = (result.receipts || []).map(r => ({ date: r.date || null, amount: r.amount || null, currency: r.currency || null, item: r.item || null }));
  await env.CAMP_KV.put(scanKey(src.fid), JSON.stringify({ readings }), { expirationTtl: SCAN_TTL });
  return Response.json({ readings }, { headers: H });
}

async function handleMatch(env, report) {
  const candidates = await candidatesFor(env, report);
  const files = [], unscanned = [];
  for (const c of candidates) {
    const got = await env.CAMP_KV.get(scanKey(c.fid), 'json');
    if (!got) { unscanned.push(c.fid); continue; }
    files.push({ key: c, readings: got.readings || [] });
  }
  const res = matchReceipts(report.rows, files);
  const flat = x => ({ src: x.key.src, srcReport: x.key.srcReport, fid: x.key.fid, name: x.key.name, reading: x.reading, ...(x.row != null ? { row: x.row } : {}) });
  return Response.json({ sure: res.sure.map(flat), maybe: res.maybe.map(flat), unmatched: res.unmatched.map(flat), unscanned }, { headers: H });
}

export async function onRequestPost({ env, request, fetchImpl }) {
  let body;
  try { body = await request.json(); } catch { return err('잘못된 요청입니다.'); }
  const { error, session, report } = await load(request, env, clip(body?.reportId, 80));
  if (error) return error;
  if (body?.action === 'scan') return handleScan(env, session, report, body, fetchImpl);
  if (body?.action === 'match') return handleMatch(env, report);

  const i = Number(body?.row);
  const row = Number.isInteger(i) ? report.rows[i] : null;
  if (!row) return err('항목을 고르세요.');
  row.receipts = row.receipts || [];
  if (row.receipts.length >= MAX_RECEIPTS_PER_ROW) return err(`한 항목에는 영수증을 ${MAX_RECEIPTS_PER_ROW}장까지 붙일 수 있습니다.`);
  const src = await sourceEntry(env, report, body);
  if (src.error) return src.error;
  const { fid, metadata } = src;
  // 영수증 여러 장이 찍힌 사진 한 장은 여러 항목에 붙을 수 있다 — 같은 항목에 두 번만 막는다
  if (row.receipts.some(f => f.id === fid)) return err('이미 이 항목에 붙어 있는 영수증입니다.', 409);
  const finalKey = `${RECEIPT_PREFIX}${report.id}:${fid}`;
  const already = await env.CAMP_KV.getWithMetadata(finalKey, 'stream');
  await already.value?.cancel?.();
  if (already.value == null && !await copyReceiptEntry(env, src.key, finalKey)) return err('파일을 찾을 수 없습니다.', 404);
  row.receipts.push({ id: fid, name: clip(metadata?.name, 160) || 'receipt', type: clip(metadata?.type, 60) });
  report.log = [...(report.log || []), { at: new Date().toISOString(), by: session.email, action: 'attach-receipt', row: i + 1, fid, ...(body?.auto ? { auto: true } : {}) }];
  await env.CAMP_KV.put(`${REPORT_PREFIX}${report.id}`, JSON.stringify(report));
  bustReportCache();
  return Response.json({ ok: true, row: i, receipts: row.receipts }, { headers: H });
}
