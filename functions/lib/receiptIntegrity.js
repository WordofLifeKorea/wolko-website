/**
 * 영수증 정기 점검 — 모든 리포트의 영수증마다 (1) 서버 기록(KV 참조)이 있는지, (2) NAS 에 실제 파일이 있는지 확인한다.
 *
 * - 한 번에 BATCH 장씩 이어서 본다(요청당 외부 호출 제한 때문). 어디까지 봤는지는 STATE_KEY 에 남긴다.
 * - 서버 기록이 없는데 제출자의 임시 키나 영구 사본이 남아 있으면 참조를 복사해 고쳐 둔다(지우는 일은 하지 않는다).
 * - 고칠 수 없는 것만 문제로 남긴다: 'ref-missing'(서버 기록 없음), 'nas-missing'(NAS 에 파일 없음).
 * - NAS 가 응답하지 않으면 문제로 적지 않고 거기서 멈춘다(다음 점검 때 이어서).
 * - 이 점검은 아무것도 지우지 않는다.
 */
import { nasStorageConfig, nasFileRequest, PRIVATE_NAS_FILE_KEY } from './teachNasStorage.js';
import { privateMigrationKey } from './nasFileKV.js';
import { RECEIPT_PREFIX, listReports, copyReceiptEntry, tempReceiptKey, keepReceiptKey } from './expenses.js';

export const STATE_KEY = 'expense:receipt-check:state';
export const BATCH = 25;
/** 영수증 분실 알림을 보는 계정(사용자 결정 2026-12-15: admin@wolko.org 만) */
export const CHECK_VIEWERS = ['admin@wolko.org'];
export const DUE_MS = 30 * 60 * 1000;   // 화면에서 부를 때는 30분에 한 번만 새로 본다

/** 점검할 영수증 목록(리포트·파일마다 한 줄, 같은 사진을 여러 항목이 쓰면 항목 번호를 모은다) */
export function receiptEntries(reports) {
  const map = new Map();
  for (const r of reports) {
    (r.rows || []).forEach((row, i) => {
      for (const f of row.receipts || []) {
        const k = `${r.id}:${f.id}`;
        const e = map.get(k) || { reportId: r.id, submitter: r.submitterEmail, submitterName: r.submitterName || r.submitterEmail, submittedAt: r.submittedAt || '', fid: f.id, name: f.name || '', rows: [], items: [] };
        e.rows.push(i + 1); e.items.push(row.item || '');
        map.set(k, e);
      }
    });
  }
  return [...map.values()].sort((a, b) => (a.reportId + a.fid).localeCompare(b.reportId + b.fid));
}

async function nasStatus(config, nasKey, fetcher) {
  if (!PRIVATE_NAS_FILE_KEY.test(nasKey || '')) return 'nas-missing';
  try {
    const res = await nasFileRequest(config, nasKey, { method: 'GET', headers: { Range: 'bytes=0-0' } }, fetcher);
    await res.body?.cancel?.();
    if (res.status === 200 || res.status === 206) return 'ok';
    if (res.status === 404 || res.status === 410) return 'nas-missing';
    return 'unreachable';
  } catch { return 'unreachable'; }
}

/** 영수증 하나 → 'ok' | 'repaired' | 'ref-missing' | 'nas-missing' | 'unreachable' */
export async function checkEntry(env, e, fetcher = fetch) {
  const key = `${RECEIPT_PREFIX}${e.reportId}:${e.fid}`;
  const raw = await env.CAMP_KV.getWithMetadata(key, 'stream');
  if (raw.value == null) {
    if (await copyReceiptEntry(env, tempReceiptKey(e.submitter, e.fid), key) || await copyReceiptEntry(env, keepReceiptKey(e.submitter, e.fid), key)) return 'repaired';
    return 'ref-missing';
  }
  const config = nasStorageConfig(env);
  if (raw.metadata?.nasFileReference === 1) {
    const rec = await new Response(raw.value).json().catch(() => ({}));
    return config ? nasStatus(config, rec.nasKey, fetcher) : 'ok';
  }
  await raw.value?.cancel?.();
  const moved = config ? await env.CAMP_KV.get(privateMigrationKey(key), 'json') : null;   // 예전 바이너리를 NAS 로 옮긴 것
  return moved ? nasStatus(config, moved.nasKey, fetcher) : 'ok';
}

const problemOf = (e, kind, at) => ({ reportId: e.reportId, submitterName: e.submitterName, submittedAt: e.submittedAt, rows: e.rows, items: e.items, fid: e.fid, name: e.name, kind, at });
const dedupe = list => [...new Map(list.map(p => [`${p.reportId}:${p.fid}`, p])).values()];

export async function readState(env) {
  return (await env.CAMP_KV.get(STATE_KEY, 'json')) || { cursor: 0, total: 0, problems: [], lastProblems: [], repaired: 0 };
}
export const currentProblems = state => dedupe([...(state.lastProblems || []), ...(state.problems || [])])
  .sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)));

/** 이어서 한 묶음을 본다. → 갱신된 상태 */
export async function runBatch(env, { limit = BATCH, fetcher = fetch } = {}) {
  const state = await readState(env);
  const entries = receiptEntries(await listReports(env));
  const now = new Date().toISOString();
  let cursor = Math.min(state.cursor || 0, entries.length);
  const problems = state.problems || [];
  let repaired = 0, unreachable = false;
  for (const e of entries.slice(cursor, cursor + limit)) {
    const s = await checkEntry(env, e, fetcher);
    if (s === 'unreachable') { unreachable = true; break; }   // NAS 가 안 되면 여기서 멈추고 다음에 이어서
    if (s === 'repaired') repaired++;
    if (s === 'ref-missing' || s === 'nas-missing') problems.push(problemOf(e, s, now));
    cursor++;
  }
  const next = { ...state, cursor, total: entries.length, problems: dedupe(problems), repaired: (state.repaired || 0) + repaired, lastRunAt: now, nasUnreachable: unreachable };
  if (cursor >= entries.length && !unreachable) {   // 한 바퀴 끝 — 이번 결과가 최신 결과가 된다
    Object.assign(next, { cursor: 0, lastProblems: next.problems, problems: [], lastFullAt: now });
  }
  await env.CAMP_KV.put(STATE_KEY, JSON.stringify(next));
  return next;
}

export function summary(state) {
  return {
    lastRunAt: state.lastRunAt || null, lastFullAt: state.lastFullAt || null,
    progress: state.total ? { checked: state.cursor || 0, total: state.total } : null,
    nasUnreachable: !!state.nasUnreachable, repaired: state.repaired || 0,
    problems: currentProblems(state),
  };
}
