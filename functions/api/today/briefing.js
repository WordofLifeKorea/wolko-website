/**
 * /api/today/briefing — "WOLKO Today" 앱의 오늘 메일 브리핑을 계정별로 잠깐(3일) 맡아 두는 곳.
 * Mac 앱이 Mail.app에서 읽은 브리핑을 올리면, 같은 계정으로 로그인한 Windows 앱이 받아서 보여 준다.
 *
 * PUT  본문 { briefings: [{ subject, receivedAt, body, messageId, verified }] } → { ok: true, savedAt }
 * GET  → { briefings, savedAt } (저장된 것이 없으면 { briefings: [], savedAt: null })
 *
 * 로그인은 불렛포인트 동기화 창구와 같다: 로그인 안 됨 401, 계정 저장소 오류 503.
 * 저장 키는 항상 로그인한 계정의 이메일로 만든다 — 요청에서 이메일이나 키를 받지 않는다.
 */
import { bpJson, requireSession } from '../../lib/bulletpointAuth.js';
import { normalizeEmail } from '../../lib/hubAccounts.js';

export const MAX_REQUEST_BYTES = 256 * 1024;
export const MAX_BRIEFINGS = 20;
export const TTL_SECONDS = 259200;   // 3일

// ISO 8601 날짜·시각 (예: 2026-12-08T09:30:00.000Z, 2026-12-08T18:30:00+09:00)
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/;

export const briefingKey = email => `today:briefing:${normalizeEmail(email)}`;

/** 본문 글자를 검사해 정리된 브리핑 배열을 돌려준다. 모양이 틀리면 null. 정해진 칸 말고는 버린다. */
export function parseBriefings(text) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const list = data.briefings;
  if (!Array.isArray(list) || list.length > MAX_BRIEFINGS) return null;
  const out = [];
  for (const b of list) {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
    const { subject, receivedAt, body, messageId, verified } = b;
    if (typeof subject !== 'string' || typeof body !== 'string' || typeof messageId !== 'string') return null;
    if (typeof verified !== 'boolean') return null;
    if (typeof receivedAt !== 'string' || !ISO_RE.test(receivedAt) || Number.isNaN(Date.parse(receivedAt))) return null;
    out.push({ subject, receivedAt, body, messageId, verified });
  }
  return out;
}

/**
 * 본문을 바이트 수를 세며 읽는다. 한도를 넘으면 그 자리에서 읽기를 멈추고 null.
 * (Content-Length 없이 흘려 보내는 본문을 통째로 메모리에 올리지 않기 위해)
 */
export async function readLimited(request, maxBytes) {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { bytes.set(c, at); at += c.byteLength; }
  return new TextDecoder().decode(bytes);
}

async function handlePut(request, env, session) {
  // 먼저 머리글의 길이로 거르고, 실제로 읽은 본문 길이로 한 번 더 거른다 (머리글은 없거나 틀릴 수 있다)
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) return bpJson({ error: 'too-large' }, 413);
  const text = await readLimited(request, MAX_REQUEST_BYTES);
  if (text === null) return bpJson({ error: 'too-large' }, 413);
  const briefings = parseBriefings(text);
  if (!briefings) return bpJson({ error: 'bad-request' }, 400);
  const savedAt = new Date().toISOString();
  await env.CAMP_KV.put(briefingKey(session.email), JSON.stringify({ briefings, savedAt }), { expirationTtl: TTL_SECONDS });
  return bpJson({ ok: true, savedAt });
}

async function handleGet(env, session) {
  const stored = await env.CAMP_KV.get(briefingKey(session.email), 'json');
  if (!stored || !Array.isArray(stored.briefings)) return bpJson({ briefings: [], savedAt: null });
  return bpJson({ briefings: stored.briefings, savedAt: stored.savedAt ?? null });
}

// 메서드별 함수(onRequestGet 등)를 따로 내보내지 않고 여기서 나눈다 — 나머지 메서드에 405를 확실히 주기 위해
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
    // 브리핑 저장소(KV)가 잠깐 오류를 내면 503 — 앱이 다시 시도하면 된다
    return bpJson({ error: 'unavailable' }, 503);
  }
}
