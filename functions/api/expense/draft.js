/**
 * 경비 리포트 임시저장 — 브라우저(localStorage)가 아니라 로그인한 계정에 귀속된다.
 *   GET    /api/expense/draft   → { draft: { form, updatedAt, client? } | null, deletedAt? }
 *   PUT    /api/expense/draft   body: { form, base?, client?, force? }  → { ok, updatedAt }   (계정마다 1개)
 *          base = 화면이 마지막으로 받은(또는 저장한) 초안의 updatedAt, client = 기기(브라우저)마다 하나인 표시.
 *          - 서버 초안이 base 보다 새롭고 다른 기기(client)가 저장한 것이면 덮어쓰지 않고 409 { conflict: true, draft }.
 *            같은 기기의 저장끼리는(앞선 저장이 아직 응답 전일 때 등) 충돌로 보지 않는다.
 *          - base 뒤에 다른 기기에서 제출 · 지웠으면 409 { conflict: true, gone: true, draft: null }.
 *          force 면 그대로 덮어쓴다. base 를 보내지 않는 예전 화면은 예전처럼 마지막 저장이 이긴다.
 *   DELETE /api/expense/draft?base=&client=  → { ok }   (제출 완료 · 빈 화면 · "작성 내용 지우기")
 *          base 를 주면 PUT 과 같은 규칙으로, 그 뒤에 다른 기기가 저장한 초안은 지우지 않고 409.
 *          지울 때는 키를 없애지 않고 { deletedAt } 표시를 남겨, 다른 기기가 "제출 · 지워짐"을 알 수 있게 한다.
 * KV 는 읽고 쓰는 사이가 원자적이지 않고 지역 간 반영이 늦을 수 있어, 충돌 확인은 최선의 노력이다(드물게 놓칠 수 있다).
 * 다른 기기·다른 브라우저에서 로그인해도 같은 초안을 이어서 쓸 수 있다. 임시 영수증 파일(receipt.js)과 같은 60일 동안 보관한다.
 */
import { MAX_ROWS, MAX_RECEIPTS_PER_ROW, err, clip, expenseSession } from '../../lib/expenses.js';

export const DRAFT_PREFIX = 'expense:draft:';
export const DRAFT_TTL = 60 * 60 * 24 * 60;
const MAX_DRAFT_BYTES = 200 * 1024;
const JSON_HEADERS = { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
const draftKey = email => `${DRAFT_PREFIX}${email}`;

/** 화면이 보낸 초안을 안전한 모양으로 정리한다 — 줄 수·영수증 수·글자 수 제한, 수정 중인 리포트는 저장하지 않는다. */
export function sanitizeDraft(form) {
  if (!form || typeof form !== 'object' || !Array.isArray(form.rows) || !form.rows.length) return null;
  const rows = form.rows.slice(0, MAX_ROWS).map(row => {
    const r = row && typeof row === 'object' ? { ...row } : {};
    r.receipts = (Array.isArray(r.receipts) ? r.receipts : []).slice(0, MAX_RECEIPTS_PER_ROW)
      .filter(f => f && typeof f === 'object')
      .map(f => ({ ...f, id: clip(f.id, 80), fid: clip(f.fid || f.id, 80), name: clip(f.name, 160), type: clip(f.type, 60) }));
    return r;
  });
  // 작성 중 지운 고정 지출 회차('템플릿id:YYYY-MM') — 이 초안에는 다시 자동으로 넣지 않는다(리포트에 담기 전까지 다음 리포트로 이월된다)
  const skippedRecurring = (Array.isArray(form.skippedRecurring) ? form.skippedRecurring : []).slice(0, 200).map(k => clip(k, 80)).filter(Boolean);
  const out = { editingId: null, description: clip(form.description, 500), project: clip(form.project, 200), rows, skippedRecurring };
  if (typeof form.projectAuto === 'boolean') out.projectAuto = form.projectAuto;   // 제목을 직접 고쳤는지 — 다른 기기에서 날짜 제목으로 되돌리지 않게
  return out;
}

/** base(화면이 아는 초안 시각) 뒤에 다른 기기가 저장했거나 제출 · 지웠으면 409 응답을, 아니면 null 을 돌려준다. */
async function draftClash(env, email, base, client, deleting = false) {
  const cur = await env.CAMP_KV.get(draftKey(email), 'json');
  if (!cur) return null;
  const mine = client && cur.client === client;
  if (cur.form) {
    if (Number(cur.updatedAt) > base && !mine) return Response.json({ conflict: true, draft: cur }, { status: 409, headers: JSON_HEADERS });
    return null;
  }
  // 지워진 표시: 이 화면이 알던 초안(base) 뒤에 다른 기기에서 제출 · 지웠다 — 지우려던 것이면 이미 지워졌으니 괜찮다
  if (!deleting && base > 0 && Number(cur.deletedAt) > base && !mine) return Response.json({ conflict: true, gone: true, draft: null }, { status: 409, headers: JSON_HEADERS });
  return null;
}

export async function onRequestGet({ env, request }) {
  const session = await expenseSession(request, env);
  if (!session) return err('포탈 로그인이 필요합니다.', 401);
  const draft = await env.CAMP_KV.get(draftKey(session.email), 'json');
  const out = { draft: draft && draft.form ? draft : null };
  if (draft && !draft.form && Number(draft.deletedAt)) out.deletedAt = Number(draft.deletedAt);
  return Response.json(out, { headers: JSON_HEADERS });
}

export async function onRequestPut({ env, request }) {
  const session = await expenseSession(request, env);
  if (!session) return err('포탈 로그인이 필요합니다.', 401);
  let body;
  try { body = await request.json(); } catch { return err('잘못된 요청입니다.'); }
  const form = sanitizeDraft(body?.form);
  if (!form) return err('저장할 내용이 없습니다.');
  const client = clip(body?.client, 40);
  if (Number.isFinite(body?.base) && !body?.force) {
    const clash = await draftClash(env, session.email, body.base, client);
    if (clash) return clash;
  }
  const updatedAt = Date.now();
  const text = JSON.stringify(client ? { form, updatedAt, client } : { form, updatedAt });
  if (new TextEncoder().encode(text).length > MAX_DRAFT_BYTES) return err('임시저장 내용이 너무 큽니다.', 413);
  await env.CAMP_KV.put(draftKey(session.email), text, { expirationTtl: DRAFT_TTL });
  return Response.json({ ok: true, updatedAt }, { headers: JSON_HEADERS });
}

export async function onRequestDelete({ env, request }) {
  const session = await expenseSession(request, env);
  if (!session) return err('포탈 로그인이 필요합니다.', 401);
  const url = new URL(request.url);
  const client = clip(url.searchParams.get('client'), 40);
  const baseRaw = url.searchParams.get('base');
  if (baseRaw !== null && baseRaw !== '' && Number.isFinite(Number(baseRaw))) {
    const clash = await draftClash(env, session.email, Number(baseRaw), client, true);
    if (clash) return clash;
  }
  const cur = await env.CAMP_KV.get(draftKey(session.email), 'json');
  if (cur && cur.form) await env.CAMP_KV.put(draftKey(session.email), JSON.stringify({ deletedAt: Date.now(), client }), { expirationTtl: DRAFT_TTL });
  return Response.json({ ok: true }, { headers: JSON_HEADERS });
}

export async function onRequestOptions() {
  return new Response(null, { headers: {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  } });
}
