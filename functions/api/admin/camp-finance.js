/**
 * GET  /api/admin/camp-finance — 캠프 재정: 경비 리포트 항목(승인 · 송금 완료)과 직접 입력한 내역
 * POST /api/admin/camp-finance — 회계 담당만
 *   { action: 'add', campId, kind: 'expense'|'income', date, title, amount, note }
 *   { action: 'edit', id, seen, …같은 값 } · { action: 'remove'|'restore', id, seen }  seen = 화면이 본 updatedAt  (지워도 기록은 남는다)
 *   { action: 'assign', reportId, row, campId }  경비 한 줄을 캠프에 넣기 · campId 를 비우면 빼기 (경비 리포트는 고치지 않는다)
 * 권한과 저장 방식은 functions/lib/campFinance.js
 */
import { clip, expenseSession, listReports, REPORT_PREFIX } from '../../lib/expenses.js';
import { CAMP_ID, ENTRY_PREFIX, LINK_PREFIX, canEditCampFinance, canViewCampFinance, cleanEntry, entryView, expenseRows, listMeta, rowPrint, saveEntry } from '../../lib/campFinance.js';

const H = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
const ok = body => Response.json(body, { headers: H });
const fail = (error, status = 400) => Response.json({ error }, { status, headers: H });

export async function onRequestGet({ env, request }) {
  const session = await expenseSession(request, env);
  if (!session) return fail('포탈 로그인이 필요합니다.', 401);
  if (!canViewCampFinance(session.email)) return fail('캠프 재정은 경비 승인자와 회계 담당자만 볼 수 있습니다.', 403);
  try {
    const [reports, links, entries] = await Promise.all([listReports(env), listMeta(env, LINK_PREFIX), listMeta(env, ENTRY_PREFIX)]);
    return ok({ canEdit: canEditCampFinance(session.email), expenses: expenseRows(reports, new Map(links)), entries: entries.map(([id, m]) => entryView(id, m)) });
  } catch (e) {
    console.error('camp finance load failed:', e);
    return fail('재정 자료를 불러오지 못했습니다.', 500);
  }
}

export async function onRequestPost({ env, request }) {
  const session = await expenseSession(request, env);
  if (!session) return fail('포탈 로그인이 필요합니다.', 401);
  if (!canEditCampFinance(session.email)) return fail('회계 담당자만 고칠 수 있습니다.', 403);
  let body;
  try { body = await request.json(); } catch { return fail('잘못된 요청입니다.'); }
  const at = new Date().toISOString(), byName = clip(session.name, 30);

  try {
    if (body?.action === 'assign') {
      const reportId = clip(body.reportId, 80), row = Number(body.row), campId = String(body.campId || '');
      if (campId && !CAMP_ID.test(campId)) return fail('캠프를 확인해 주세요.');
      const report = reportId ? await env.CAMP_KV.get(REPORT_PREFIX + reportId, 'json') : null;
      const target = Number.isInteger(row) ? report?.rows?.[row] : null;
      if (!target || (report.status !== 'approved' && report.status !== 'processed')) return fail('승인된 경비 항목을 찾을 수 없습니다. 새로고침해 주세요.', 404);
      const key = `${LINK_PREFIX}${reportId}:${row}`;
      const before = await env.CAMP_KV.get(key, 'json');
      const meta = { c: campId, p: rowPrint(target) };
      await env.CAMP_KV.put(key, JSON.stringify({ campId, print: meta.p, log: [...(before?.log || []), { at, by: session.email, campId }] }), { metadata: meta });
      return ok({ ok: true, reportId, row, campId });
    }

    if (body?.action === 'add') {
      const cleaned = cleanEntry(body);
      if (cleaned.error) return fail(cleaned.error);
      const id = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      return ok({ ok: true, entry: await saveEntry(env, { id, ...cleaned.value, by: session.email, byName, createdAt: at, updatedAt: at, log: [{ at, by: session.email, action: 'add' }] }) });
    }

    if (['edit', 'remove', 'restore'].includes(body?.action)) {
      const id = clip(body.id, 60);
      const entry = id ? await env.CAMP_KV.get(ENTRY_PREFIX + id, 'json') : null;
      if (!entry) return fail('내역을 찾을 수 없습니다. 잠시 뒤 다시 해 주세요.', 404);
      // 화면이 본 값과 저장된 값이 다르면(다른 사람이 방금 고쳤거나 저장소가 아직 옛 값을 주면) 덮어쓰지 않는다
      if (entry.updatedAt !== body.seen) return fail('이 내역이 방금 다른 곳에서 바뀌었습니다. 목록에서 바뀐 값을 확인하고 다시 해 주세요.', 409);
      const { campId, kind, date, title, amount, note } = entry;
      const log = [...(entry.log || []), { at, by: session.email, action: body.action, ...(body.action === 'edit' ? { before: { campId, kind, date, title, amount, note } } : {}) }];
      let next = { ...entry, updatedAt: at, log };
      if (body.action === 'edit') {
        const cleaned = cleanEntry(body);
        if (cleaned.error) return fail(cleaned.error);
        next = { ...next, ...cleaned.value };
      } else if (body.action === 'remove') next.deletedAt = at;
      else delete next.deletedAt;
      return ok({ ok: true, entry: await saveEntry(env, next) });
    }
  } catch (e) {
    console.error('camp finance save failed:', e);
    return fail('저장하지 못했습니다. 잠시 뒤 다시 해 주세요.', 500);
  }
  return fail('알 수 없는 작업입니다.');
}
