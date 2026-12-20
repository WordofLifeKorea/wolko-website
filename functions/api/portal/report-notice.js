/**
 * 선교보고 카카오톡 채널 발송 도우미 — 마스터·관리자 전용.
 *   GET  /api/portal/report-notice?slugs=2026-q4,2026-q3  → 각 분기의 발송 기록과 지금이 밤 시간(20:50~08:00)인지
 *   POST /api/portal/report-notice { slug, action, force }  → 'mark' 발송함으로 표시 / 'unmark' 표시 지우기
 *     이미 기록이 있으면 'mark'는 409 와 그 기록을 돌려준다(다른 사람이 먼저 보냈을 수 있다). force: true 면 다시 기록한다.
 * 메시지는 여기서 보내지 않는다. 카카오톡 채널 관리자센터에서 사람이 보낸 뒤 '보냈어요'를 눌러 기록만 남긴다(같은 보고를 두 번 보내지 않게).
 */
import { portalSession } from '../../lib/hubAccounts.js';
import { isKakaoQuietHours, SLUG_RE, sentKey } from '../../lib/reportNotice.js';

const H = { 'Cache-Control': 'no-store' };
const fail = (error, status = 400) => Response.json({ error }, { status, headers: H });

async function staffOnly(request, env) {
  const session = await portalSession(request, env);
  if (!session) return { res: fail('포탈 로그인이 필요합니다.', 401) };
  if (session.role !== 'master' && session.role !== 'admin') return { res: fail('마스터·관리자만 사용할 수 있습니다.', 403) };
  return { session };
}

export async function onRequestGet({ env, request }) {
  const g = await staffOnly(request, env);
  if (g.res) return g.res;
  const slugs = String(new URL(request.url).searchParams.get('slugs') || '')
    .split(',').map(s => s.trim()).filter(s => SLUG_RE.test(s)).slice(0, 20);
  const sent = {};
  await Promise.all(slugs.map(async slug => {
    const rec = await env.CAMP_KV.get(sentKey(slug), 'json');
    if (rec) sent[slug] = { at: rec.at, by: rec.by };
  }));
  return Response.json({ sent, quietHours: isKakaoQuietHours() }, { headers: H });
}

export async function onRequestPost({ env, request }) {
  const g = await staffOnly(request, env);
  if (g.res) return g.res;
  let body;
  try { body = await request.json(); } catch { return fail('잘못된 요청입니다.'); }
  const slug = String(body?.slug || '');
  if (!SLUG_RE.test(slug)) return fail('알 수 없는 분기입니다.');
  if (body?.action === 'unmark') {
    await env.CAMP_KV.delete(sentKey(slug));
    return Response.json({ ok: true, slug, sent: null }, { headers: H });
  }
  if (body?.action !== 'mark') return fail('알 수 없는 요청입니다.');
  const existing = await env.CAMP_KV.get(sentKey(slug), 'json');
  if (existing && body?.force !== true) {
    return Response.json({ ok: false, error: '이미 보냈다고 기록된 보고입니다.', slug, sent: { at: existing.at, by: existing.by } }, { status: 409, headers: H });
  }
  const rec = { at: new Date().toISOString(), by: g.session.name || g.session.email };
  await env.CAMP_KV.put(sentKey(slug), JSON.stringify(rec));
  return Response.json({ ok: true, slug, sent: rec }, { headers: H });
}
