/**
 * GET  /api/sourcebook/glossary   — 포탈 계정 누구나: { items, updatedAt, updatedBy, isDefault }
 * PUT  /api/sourcebook/glossary   — 포탈 계정 누구나(작업하며 쌓아 가는 팀 용어집): body { items: [{ en, ko, keep?, note? }] }
 * 고친 사람·시각을 남기고, 바로 앞 판은 sourcebook:glossary:prev 에 보관해 실수로 지워도 되살릴 수 있다.
 * 소스북 프로그램의 월코 용어집. 팀 전체가 같은 용어집을 쓰도록 서버(CAMP_KV)에 둔다.
 */
import { portalSession } from '../../lib/hubAccounts.js';
import { DEFAULT_GLOSSARY, normalizeGlossary } from '../../lib/sourcebookPrompt.js';
import { GLOSSARY_KEY } from '../../lib/sourcebookClaude.js';

const CORS = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
const json = (body, status = 200) => Response.json(body, { status, headers: CORS });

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
  const items = normalizeGlossary(body?.items);
  const record = { items, updatedAt: new Date().toISOString(), updatedBy: s.email };
  const prev = await env.CAMP_KV.get(GLOSSARY_KEY);
  if (prev) await env.CAMP_KV.put(`${GLOSSARY_KEY}:prev`, prev);
  await env.CAMP_KV.put(GLOSSARY_KEY, JSON.stringify(record));
  return json({ ...record, isDefault: false, canEdit: true });
}

export async function onRequestOptions() {
  return new Response(null, { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' } });
}
