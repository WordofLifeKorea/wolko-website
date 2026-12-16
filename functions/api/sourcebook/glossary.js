/**
 * GET  /api/sourcebook/glossary   — 포탈 계정 누구나: { items, updatedAt, updatedBy, isDefault }
 * PUT  /api/sourcebook/glossary   — 포탈 계정 누구나(작업하며 쌓아 가는 팀 용어집): body { items: [{ en, ko, keep?, note? }], base? }
 *   base = 이 사람이 열었을 때의 목록. 있으면 base 와 items 의 차이(더함·고침·뺌)만 지금 서버 목록에 얹어,
 *   그사이 다른 사람이 더한 단어가 사라지지 않게 한다.
 * 고친 사람·시각을 남기고, 바로 앞 판은 sourcebook:glossary:prev 에 보관해 실수로 지워도 되살릴 수 있다.
 * 소스북 프로그램의 월코 용어집. 팀 전체가 같은 용어집을 쓰도록 서버(CAMP_KV)에 둔다.
 */
import { portalSession } from '../../lib/hubAccounts.js';
import { DEFAULT_GLOSSARY, normalizeGlossary } from '../../lib/sourcebookPrompt.js';
import { GLOSSARY_KEY } from '../../lib/sourcebookClaude.js';

const CORS = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
const json = (body, status = 200) => Response.json(body, { status, headers: CORS });

const key = (g) => g.en.toLowerCase();
const same = (a, b) => a.ko === b.ko && a.keep === b.keep && a.note === b.note;

/** base 가 없으면 items 그대로. 있으면 base→items 변화만 current 에 적용한다. */
export function mergeGlossary(current, base, items) {
  const mine = normalizeGlossary(items);
  if (!Array.isArray(base)) return mine;
  const before = new Map(normalizeGlossary(base).map(g => [key(g), g]));
  const after = new Map(mine.map(g => [key(g), g]));
  const out = new Map(current.map(g => [key(g), g]));
  for (const [k, g] of before) if (!after.has(k)) out.delete(k);
  for (const [k, g] of after) if (!before.has(k) || !same(before.get(k), g)) out.set(k, g);
  return normalizeGlossary([...out.values()]);
}

export async function onRequestGet({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: '월코 포탈 계정으로 로그인해 주세요.' }, 401);
  const saved = await env.CAMP_KV.get(GLOSSARY_KEY, 'json');
  const items = normalizeGlossary(saved?.items);
  if (!items.length) return json({ items: normalizeGlossary(DEFAULT_GLOSSARY), isDefault: true, canEdit: true });
  return json({ items, updatedAt: saved.updatedAt || null, updatedBy: saved.updatedBy || null, isDefault: false, canEdit: true });
}

export async function onRequestPut({ env, request }) {
  const s = await portalSession(request, env);
  if (!s) return json({ error: '월코 포탈 계정으로 로그인해 주세요.' }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ error: '잘못된 요청 형식이에요.' }, 400); }
  if (!Array.isArray(body?.items)) return json({ error: '용어 목록이 비어 있어요.' }, 400);
  const prev = await env.CAMP_KV.get(GLOSSARY_KEY);
  const current = normalizeGlossary(JSON.parse(prev || 'null')?.items);
  const items = mergeGlossary(current, body.base, body.items);
  // 실수(빈 목록, 잘못된 요청)로 팀 용어집이 통째로 사라지지 않게: 절반 넘게 줄면 거절
  if (current.length >= 6 && items.length < current.length / 2) return json({ error: `용어가 ${current.length}개에서 ${items.length}개로 크게 줄어요. 실수가 아닌지 확인해 주세요.` }, 409);
  const record = { items, updatedAt: new Date().toISOString(), updatedBy: s.email };
  try {
    // 바로 앞 판은 내용이 바뀔 때만 보관해, 같은 저장이 겹쳐도 되살릴 판이 남게 한다
    if (prev && JSON.stringify(current) !== JSON.stringify(items)) await env.CAMP_KV.put(`${GLOSSARY_KEY}:prev`, prev);
    await env.CAMP_KV.put(GLOSSARY_KEY, JSON.stringify(record));
  } catch {
    return json({ error: '저장이 겹쳤어요. 잠시 뒤 다시 저장해 주세요.' }, 503);
  }
  return json({ ...record, isDefault: false, canEdit: true });
}

export async function onRequestOptions() {
  return new Response(null, { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' } });
}
