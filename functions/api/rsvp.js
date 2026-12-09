/**
 * POST   /api/rsvp            — 이벤트 참석 신청 접수
 * GET    /api/rsvp?eventId=   — 신청 목록 (포탈 멤버 누구나)
 * DELETE /api/rsvp?eventId=&rsvpId= — 관리자용 신청 삭제
 *
 * KV: rsvp:{eventId}:{rsvpId}          신청 한 건
 *     rsvp:{eventId}:email:{email}     같은 이메일 중복 신청 방지
 */
import { parseHubSessionToken, portalSession } from '../lib/hubAccounts.js';
import { normalizePhone } from '../lib/phone.js';
import { canAddRsvp } from '../lib/rsvpAccess.js';
import { attachFormTranslation, backfillFormTranslations } from '../lib/formTranslate.js';

const CORS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
};

export const EVENTS = {
  'thanksgiving-night': { ko: '감사의 밤', en: 'Night of Thanksgiving', closed: true },   // 2026-11-26 행사를 마쳐 참석 신청을 닫았다(2026-11-28). 목록 보기 · 관리자 수동 추가는 그대로
  // 2027년 봄(4월 15일 예정) 평택의 목사님 · 전도사님 · 교회학교 선생님 · 봉사자 초청(초대장 /rsvp/spring/) — 소속 교회(단체)와 섬기는 자리를 꼭 받는다
  'spring-companion': { ko: '봄날의 동행', en: 'Spring WOLKO Banquet', requireChurch: true },
};

// 섬기는 자리 — 초대장의 고르기 칸과 같은 값만 받는다
export const RSVP_ROLES = ['목사', '전도사', '교회학교 선생님', '봉사자', '기타'];

const MAX_PARTY_SIZE = 200;

function clean(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

function escHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function isAdmin(request, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return false;
  const session = await parseHubSessionToken(env.ADMIN_PASSWORD, token);
  return !!session && (session.role === 'admin' || session.role === 'master');
}

function buildEmailHtml(rsvp) {
  const kstTime = new Date(rsvp.createdAt).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  });
  const row = (label, value) => `
        <tr>
          <td style="padding:8px 0;color:#5a6f79;font-size:13px;width:130px;">${label}</td>
          <td style="padding:8px 0;font-size:14px;font-weight:600;">${value}</td>
        </tr>`;

  return `<!DOCTYPE html>
<html lang="ko">
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#f4f8fb;font-family:'Apple SD Gothic Neo',Arial,sans-serif;">
  <div style="max-width:600px;margin:40px auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,79,104,0.08);">
    <div style="background:linear-gradient(135deg,#004f68 0%,#007ea1 100%);padding:32px 36px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:rgba(115,209,245,0.9);margin-bottom:8px;">WOLKO Event RSVP</div>
      <div style="font-size:22px;font-weight:700;color:#fff;">${escHtml(rsvp.eventTitleKo)} 참석 신청이 접수되었습니다</div>
    </div>
    <div style="padding:32px 36px;">
      <table style="width:100%;border-collapse:collapse;">
        ${row('이름', escHtml(rsvp.name))}
        ${rsvp.church ? row('소속 교회', escHtml(rsvp.church)) : ''}
        ${rsvp.role ? row('섬기는 자리', escHtml(rsvp.role)) : ''}
        ${row('연락처', escHtml(rsvp.phone))}
        ${row('이메일', `<a href="mailto:${escHtml(rsvp.email)}" style="color:#007ea1;text-decoration:none;">${escHtml(rsvp.email)}</a>`)}
        ${row('참석 인원', `${rsvp.partySize}명 (본인 포함)`)}
        ${rsvp.notes ? `
        <tr>
          <td colspan="2" style="padding:12px 0 4px;color:#5a6f79;font-size:13px;">남기신 말씀</td>
        </tr>
        <tr>
          <td colspan="2" style="padding:8px 16px;background:#f4f8fb;border-radius:10px;font-size:14px;line-height:1.7;white-space:pre-wrap;">${escHtml(rsvp.notes)}</td>
        </tr>` : ''}
      </table>
    </div>
    <div style="padding:20px 36px;background:#f4f8fb;border-top:1px solid rgba(0,79,104,0.1);font-size:12px;color:#5a6f79;line-height:1.6;">
      신청 시각: ${kstTime} (KST) &nbsp;·&nbsp; 신청 ID: ${escHtml(rsvp.rsvpId)}
    </div>
  </div>
</body>
</html>`;
}

async function sendRsvpEmail(env, rsvp) {
  if (!env.RESEND_API_KEY) return;
  await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: 'WOLKO <contact@wolko.org>',
      to: ['wolkorea1@gmail.com'],
      reply_to: rsvp.email,
      subject: `[참석 신청] ${rsvp.name}${rsvp.church ? ` (${rsvp.church})` : ''} · ${rsvp.eventTitleKo} (${rsvp.partySize}명)`,
      html: buildEmailHtml(rsvp),
    }),
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const data = await request.json();
    const eventId = clean(data.eventId, 60);
    const event = EVENTS[eventId];
    const name = clean(data.name, 60);
    const phone = normalizePhone(clean(data.phone, 30));
    const email = clean(data.email, 120).toLowerCase();
    const partySize = Number(data.partySize);
    const notes = clean(data.notes, 1000);
    const church = clean(data.church, 80);
    const role = RSVP_ROLES.includes(clean(data.role, 20)) ? clean(data.role, 20) : '';

    if (event && event.closed) {
      return Response.json({ error: '참석 신청이 마감되었습니다. 함께해 주셔서 감사합니다.' }, { status: 410, headers: CORS });
    }
    if (!event || !name || !phone || !email) {
      return Response.json({ error: '필수 항목을 모두 입력해주세요.' }, { status: 400, headers: CORS });
    }
    if (event.requireChurch && !church) {
      return Response.json({ error: '소속 교회를 입력해주세요.' }, { status: 400, headers: CORS });
    }
    if (event.requireChurch && !role) {
      return Response.json({ error: '섬기는 자리를 선택해주세요.' }, { status: 400, headers: CORS });
    }
    if (!Number.isInteger(partySize) || partySize < 1 || partySize > MAX_PARTY_SIZE) {
      return Response.json({ error: '참석 인원을 다시 선택해주세요.' }, { status: 400, headers: CORS });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return Response.json({ error: '이메일 주소 형식이 올바르지 않습니다.' }, { status: 400, headers: CORS });
    }

    const dupeKey = `rsvp:${eventId}:email:${email}`;
    if (await env.CAMP_KV.get(dupeKey)) {
      return Response.json({ error: '이미 신청하신 이메일 주소입니다. 변경이 필요하시면 연락해주세요.' }, { status: 409, headers: CORS });
    }

    const rsvpId = `rsvp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const rsvp = {
      rsvpId,
      eventId,
      eventTitleKo: event.ko,
      eventTitleEn: event.en,
      name,
      ...(church ? { church } : {}),
      ...(role ? { role } : {}),
      phone,
      email,
      partySize,
      notes,
      createdAt: new Date().toISOString(),
    };

    await Promise.all([
      env.CAMP_KV.put(`rsvp:${eventId}:${rsvpId}`, JSON.stringify(rsvp)),
      env.CAMP_KV.put(dupeKey, rsvpId),
    ]);

    context.waitUntil(sendRsvpEmail(env, rsvp).catch(e => console.error('rsvp email failed:', e)));
    // 남기신 말씀은 한↔영 자동 번역을 옆에 붙인다(응답 뒤 백그라운드 · 실패해도 신청은 그대로)
    context.waitUntil(attachFormTranslation(env, 'rsvp', `rsvp:${eventId}:${rsvpId}`, rsvp));

    return Response.json({ success: true }, { headers: CORS });

  } catch (e) {
    console.error('rsvp error:', e);
    return Response.json({ error: '서버 오류가 발생했습니다. 잠시 후 다시 시도해주세요.' }, { status: 500, headers: CORS });
  }
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const session = await portalSession(request, env);
  if (!session) {
    return Response.json({ error: 'Unauthorized' }, { status: 401, headers: CORS });
  }

  const eventId = clean(new URL(request.url).searchParams.get('eventId') || 'thanksgiving-night', 60);
  const rsvps = [], backfill = [];
  try {
    const list = await env.CAMP_KV.list({ prefix: `rsvp:${eventId}:` });
    const keys = list.keys.map(k => k.name).filter(name => !name.includes(':email:'));
    // 한 건씩 차례로 읽으면 신청이 늘수록 느려져서(20건에 3초 이상) 한꺼번에 읽는다
    const raws = await Promise.all(keys.map(name => env.CAMP_KV.get(name)));
    raws.forEach((raw, i) => {
      if (!raw) return;
      try { const r = JSON.parse(raw); rsvps.push(r); backfill.push({ kind: 'rsvp', key: keys[i], record: r }); } catch (e) { /* 손상된 값은 건너뛴다 */ }
    });
  } catch (e) {
    return Response.json({ error: '신청 목록을 지금 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.' }, { status: 503, headers: CORS });
  }
  // 자동 번역 전에 들어온 메모는 목록을 열 때마다 몇 건씩 뒤에서 번역한다(응답은 기다리지 않는다)
  if (context.waitUntil) context.waitUntil(backfillFormTranslations(env, backfill));
  rsvps.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const totalGuests = rsvps.reduce((sum, r) => sum + (Number(r.partySize) || 0), 0);

  return Response.json({ eventId, rsvps, totalRsvps: rsvps.length, totalGuests, canAdd: canAddRsvp(session), canDelete: await isAdmin(request, env) }, { headers: CORS });
}

export async function onRequestDelete(context) {
  const { request, env } = context;
  if (!await isAdmin(request, env)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401, headers: CORS });
  }

  const params = new URL(request.url).searchParams;
  const eventId = clean(params.get('eventId'), 60);
  const rsvpId = clean(params.get('rsvpId'), 80);
  if (!eventId || !rsvpId) {
    return Response.json({ error: 'eventId와 rsvpId가 필요합니다.' }, { status: 400, headers: CORS });
  }

  const raw = await env.CAMP_KV.get(`rsvp:${eventId}:${rsvpId}`);
  if (raw) {
    try {
      const rsvp = JSON.parse(raw);
      if (rsvp.email) await env.CAMP_KV.delete(`rsvp:${eventId}:email:${rsvp.email}`);
    } catch (e) { /* 이메일 중복 키가 없으면 그대로 진행 */ }
  }
  await env.CAMP_KV.delete(`rsvp:${eventId}:${rsvpId}`);

  return Response.json({ success: true }, { headers: CORS });
}

export async function onRequestOptions() {
  return new Response(null, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}
