/**
 * /api/today/newmail — "WOLKO Today" 앱의 "브리핑 뒤 새 메일" 목록을 계정별로 잠깐(24시간) 맡아 두는 곳.
 * 메일 루틴이 도는 아이맥의 앱이 읽은 목록을 올리면, 같은 계정으로 로그인한 다른 컴퓨터의 앱이 받아서 보여 준다.
 * 맡는 것은 계정 짧은 이름, 보낸 사람, 제목, 받은 시각, 깃발·대량 표시뿐이다. 본문·미리보기·메일 id는 받아도 버린다.
 *
 * PUT  본문 { readAt, accounts: [{ name, since, error? }], messages: [{ account, from, subject, date, flagged, bulk }] } → { ok: true, savedAt }
 * GET  → { readAt, accounts, messages, savedAt } (저장된 것이 없으면 { messages: [], accounts: [], readAt: null, savedAt: null })
 *
 * 로그인은 브리핑 창구와 같다: 로그인 안 됨 401, 계정 저장소 오류 503.
 * 저장 키는 항상 로그인한 계정의 이메일로 만든다 — 요청에서 이메일이나 키를 받지 않는다.
 */
import { bpJson, requireSession } from '../../lib/bulletpointAuth.js';
import { normalizeEmail } from '../../lib/hubAccounts.js';
import { readLimited } from './briefing.js';

// 메일 200통 × 글자 칸 셋(한글 300자 = 900바이트)이면 540KB쯤이라 넉넉히 1MB
export const MAX_REQUEST_BYTES = 1024 * 1024;
export const MAX_MESSAGES = 200;
export const MAX_ACCOUNTS = 10;
export const MAX_TEXT = 300;
export const TTL_SECONDS = 86400;   // 24시간

// ISO 8601 날짜·시각 (예: 2026-12-09T05:02:00.000Z)
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/;
const isIso = v => typeof v === 'string' && ISO_RE.test(v) && !Number.isNaN(Date.parse(v));
const isText = v => typeof v === 'string' && v.length <= MAX_TEXT;
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const EMPTY = { messages: [], accounts: [], readAt: null, savedAt: null };

export const newMailKey = email => `today:newmail:${normalizeEmail(email)}`;

/** 본문 글자를 검사해 정리된 { readAt, accounts, messages } 를 돌려준다. 모양이 틀리거나 한도를 넘으면 null. 정해진 칸 말고는 버린다. */
export function parseNewMail(text) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (!isObject(data) || !isIso(data.readAt)) return null;
  if (!Array.isArray(data.accounts) || data.accounts.length > MAX_ACCOUNTS) return null;
  if (!Array.isArray(data.messages) || data.messages.length > MAX_MESSAGES) return null;
  const accounts = [];
  for (const a of data.accounts) {
    if (!isObject(a) || !isText(a.name) || !a.name || !isIso(a.since)) return null;
    if (a.error !== undefined && !isText(a.error)) return null;
    accounts.push(a.error ? { name: a.name, since: a.since, error: a.error } : { name: a.name, since: a.since });
  }
  const messages = [];
  for (const m of data.messages) {
    if (!isObject(m) || !isText(m.account) || !isText(m.from) || !isText(m.subject) || !isIso(m.date)) return null;
    messages.push({ account: m.account, from: m.from, subject: m.subject, date: m.date, flagged: m.flagged === true, bulk: m.bulk === true });
  }
  return { readAt: data.readAt, accounts, messages };
}

async function handlePut(request, env, session) {
  // 먼저 머리글의 길이로 거르고, 실제로 읽은 본문 길이로 한 번 더 거른다 (머리글은 없거나 틀릴 수 있다)
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) return bpJson({ error: 'too-large' }, 413);
  const text = await readLimited(request, MAX_REQUEST_BYTES);
  if (text === null) return bpJson({ error: 'too-large' }, 413);
  const parsed = parseNewMail(text);
  if (!parsed) return bpJson({ error: 'bad-request' }, 400);
  const savedAt = new Date().toISOString();
  await env.CAMP_KV.put(newMailKey(session.email), JSON.stringify({ ...parsed, savedAt }), { expirationTtl: TTL_SECONDS });
  return bpJson({ ok: true, savedAt });
}

async function handleGet(env, session) {
  const stored = await env.CAMP_KV.get(newMailKey(session.email), 'json');
  if (!isObject(stored) || !Array.isArray(stored.messages) || !Array.isArray(stored.accounts) || !stored.savedAt) return bpJson(EMPTY);
  return bpJson({ readAt: stored.readAt ?? null, accounts: stored.accounts, messages: stored.messages, savedAt: stored.savedAt });
}

// 메서드별 함수를 따로 내보내지 않고 여기서 나눈다 — 나머지 메서드에 405를 확실히 주기 위해
export async function onRequest({ request, env }) {
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'PUT') {
    return Response.json({ error: 'method-not-allowed' }, { status: 405, headers: { 'Cache-Control': 'no-store', Allow: 'GET, PUT' } });
  }
  const auth = await requireSession(request, env);
  if (auth.response) return auth.response;
  try {
    return method === 'PUT' ? await handlePut(request, env, auth.session) : await handleGet(env, auth.session);
  } catch {
    // 저장소(KV)가 잠깐 오류를 내면 503 — 앱이 다음 읽기 때 다시 올리면 된다
    return bpJson({ error: 'unavailable' }, 503);
  }
}
