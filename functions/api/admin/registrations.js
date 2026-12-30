/**
 * GET  /api/admin/registrations        — list all registrations
 * GET  /api/admin/registrations?campId — filter by camp
 * DELETE /api/admin/registrations?regId=&campId= — 신청을 휴지통으로 이동 (30일 보관 후 자동 삭제) (관리자/마스터 + 신청자 목록 편집 담당)
 * GET  /api/admin/registrations?trash=1 — 휴지통 목록 (관리자/마스터 + 신청자 목록 편집 담당)
 * POST /api/admin/registrations         — 휴지통 복원 (관리자/마스터 + 신청자 목록 편집 담당) / 영구 삭제 (관리자/마스터만)
 *   body: { action: 'restore'|'purge', regId, campId }
 * PATCH /api/admin/registrations       — 예약금 수납 or 최종 확정
 *   body: { regId, campId, action: 'deposit'|'confirm', campTitleKo, campDateKo }
 *
 * Status 흐름:
 *   pending → deposit (예약금 수납, 알림톡 ①)
 *           → confirmed (최종 확정, 알림톡 ②)
 *   홈페이지 신청 현황 게이지(KV count)는 예약금 수납(deposit) 이상인 신청부터 채워진다.
 *
 * 구 데이터 호환: status 없는 데이터는 confirmed 필드로 판단
 */
import { recountChurches } from '../../lib/campChurches.js';
import { countsTowardGauge, registrationSpots } from '../../lib/campHeadcount.js';
import { sendAlimtalk } from '../../lib/solapi.js';
import { sendApplicantNotice } from '../../lib/applicantNotice.js';
import { parseHubSessionToken, portalSession } from '../../lib/hubAccounts.js';
import { ACCOUNTANT_EMAILS } from '../../lib/expenses.js';
import { isCampRegistrationEditor } from '../../lib/campRegistrationAccess.js';

const CORS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
};

import { personDupeKey } from '../../lib/personDupe.js';
import { activeStaffRegId, staffEmailKey } from '../../lib/staffCrew.js';

const TRASH_TTL_SECONDS = 30 * 24 * 60 * 60;
const trashKey = (campId, regId) => `trash:camp:${campId}:reg:${regId}`;

import { GENDER_CAPACITY, UNITY_CAMP_POLICY, WINTER_CAMP_POLICY, unityCampQuote, winterCampQuote } from '../../lib/winterCampPolicy.js';
import { backfillFormTranslations, campBackfillItems } from '../../lib/formTranslate.js';

function winterQuoteForRegistration(reg, values, spots) {
  // 연합캠프는 1인 참가비가 달라, 신청할 때와 같은 요금(접수 시각 기준 할인)으로 다시 계산하고 관리자가 준 장학금도 그대로 뺀다
  if (reg.scholarshipPolicyVersion === UNITY_CAMP_POLICY.version) {
    const quote = unityCampQuote(spots, reg.registeredAt), extra = normalizeScholarshipDiscounts(values, spots);
    const discount = Math.min(quote.campFeeBase, quote.scholarshipDiscountAmount + scholarshipDiscountAmount(extra));
    return {
      ...quote,
      scholarshipDiscounts: { ...quote.scholarshipDiscounts, ...extra },
      scholarshipDiscountAmount: discount,
      scholarshipDiscountText: [quote.scholarshipDiscountText, scholarshipDiscountText(extra)].filter(Boolean).join(', '),
      campFeeFinal: quote.campFeeBase - discount,
    };
  }
  if (reg.scholarshipPolicyVersion !== WINTER_CAMP_POLICY.version) return null;
  const quote = winterCampQuote(values, spots, reg.registeredAt);
  return {
    ...quote,
    scholarshipDiscountDetails: {
      sibling: quote.scholarshipDiscounts.sibling ? reg.scholarshipDiscountDetails?.sibling || null : null,
      bestCamperEligible: Boolean(quote.scholarshipDiscounts.excellent_camper),
    },
    scholarshipDeferredRewardStatus: quote.scholarshipDeferredReward === reg.scholarshipDeferredReward
      ? reg.scholarshipDeferredRewardStatus || quote.scholarshipDeferredRewardStatus
      : quote.scholarshipDeferredRewardStatus,
  };
}

const CAMP_BASE_FEE = 499000;
const SCHOLARSHIP_DISCOUNTS = {
  wolbi_syme: { amount: 50000, label: '월비 또는 SYME 졸업자 및 프로그램 참여자의 자녀 또는 추천·소개' },
  sibling: { amount: 50000, label: '형제·자매 또는 친구 동반 참여' },
  excellent_camper: { amount: 150000, label: '지난 캠프 우수 캠퍼' },
};
const SIBLING_CAMP_LABELS = {
  wolko: '월코 캠프',
  jeju: '제주 캠프',
};

/** 캠프 관리자는 별도 토큰 없이 포탈 세션을 그대로 쓴다 — 로그인한(승인된) 포탈 멤버 누구나 보기·수정 가능. */
async function verifyToken(request, env) {
  return !!(await portalSession(request, env));
}

/** 대기중 → 예약금 확인 → 최종확정(그리고 되돌리기)은 회계 담당자만 처리한다 — 관리자·마스터도 회계 담당 목록에 없으면 처리할 수 없다. */
async function verifyProcessor(request, env) {
  const s = await portalSession(request, env);
  return !!s && ACCOUNTANT_EMAILS.includes(s.email);
}

/** 신청 삭제는 관리자/마스터만. */
async function verifyAdmin(request, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return false;
  const session = await parseHubSessionToken(env.ADMIN_PASSWORD, token);
  return !!session && (session.role === 'admin' || session.role === 'master');
}

/** 신청 삭제(휴지통 이동)·휴지통 보기·복원: 관리자/마스터, 또는 신청자 목록 편집 담당(functions/lib/campRegistrationAccess.js). 영구 삭제는 verifyAdmin 만. */
async function verifyEditor(request, env) {
  if (await verifyAdmin(request, env)) return true;
  const session = await portalSession(request, env);
  return !!session && isCampRegistrationEditor(session.email);
}

// 신청 현황 게이지 · 정원에 반영하는 기준(countsTowardGauge · registrationSpots)은 functions/lib/campHeadcount.js —
// 신청(register.js)도 같은 기준을 쓴다. 연합캠프는 신청이 들어오자마자 적어 낸 인원만큼 센다.

function formatWon(amount) {
  return `${Math.max(0, parseInt(amount, 10) || 0).toLocaleString('ko-KR')}원`;
}

function normalizeScholarshipDiscounts(values, maxCount = 1) {
  const limit = Math.max(1, parseInt(maxCount, 10) || 1);
  if (!values || typeof values !== 'object' || Array.isArray(values)) return {};
  return Object.entries(values).reduce((acc, [key, rawCount]) => {
    if (!SCHOLARSHIP_DISCOUNTS[key]) return acc;
    const count = Math.min(Math.max(parseInt(rawCount, 10) || 0, 0), limit);
    if (count > 0) acc[key] = count;
    return acc;
  }, {});
}

function scholarshipDiscountAmount(values) {
  return Object.entries(values || {}).reduce((sum, [key, count]) => {
    return sum + ((SCHOLARSHIP_DISCOUNTS[key]?.amount || 0) * (parseInt(count, 10) || 0));
  }, 0);
}

function scholarshipDiscountText(values) {
  const entries = Object.entries(values || {}).filter(([key, count]) => SCHOLARSHIP_DISCOUNTS[key] && (parseInt(count, 10) || 0) > 0);
  if (!entries.length) return '';
  return entries.map(([key, count]) => {
    const num = parseInt(count, 10) || 0;
    const item = SCHOLARSHIP_DISCOUNTS[key];
    return `${item.label} ${num}명 (${formatWon(item.amount * num)})`;
  }).join(', ');
}

function normalizeScholarshipDiscountDetailsForAdmin(details, discounts) {
  const source = details && typeof details === 'object' && !Array.isArray(details) ? details : {};
  const normalized = {};

  if ((parseInt(discounts?.wolbi_syme, 10) || 0) > 0 && source.wolbi_syme && typeof source.wolbi_syme === 'object') {
    const year = String(source.wolbi_syme.year ?? '').trim();
    const participantName = String(source.wolbi_syme.participantName ?? '').trim();
    if (year || participantName) normalized.wolbi_syme = { year, participantName };
  }

  if ((parseInt(discounts?.sibling, 10) || 0) > 0 && source.sibling && typeof source.sibling === 'object') {
    const camperName = String(source.sibling.camperName ?? '').trim();
    const camp = String(source.sibling.camp ?? '').trim();
    if (camperName || camp) normalized.sibling = { camperName, camp };
  }

  return normalized;
}

function scholarshipDiscountDetailText(details) {
  const parts = [];
  if (details?.wolbi_syme) {
    const info = [details.wolbi_syme.participantName, details.wolbi_syme.year].filter(Boolean).join(' · ');
    if (info) parts.push(`월비/SYME 졸업자 및 참여자: ${info}`);
  }
  if (details?.sibling) {
    const campLabel = SIBLING_CAMP_LABELS[details.sibling.camp] || details.sibling.camp;
    const info = [details.sibling.camperName, campLabel].filter(Boolean).join(' / ');
    if (info) parts.push(`형제·자매 또는 친구: ${info}`);
  }
  return parts.join(', ');
}

async function listCampRegistrations(env, campId) {
  const registrations = [];
  const prefix = `camp:${campId}:reg:`;
  let cursor;
  do {
    const result = await env.CAMP_KV.list({ prefix, ...(cursor ? { cursor } : {}), limit: 1000 });
    const regs = await Promise.all(result.keys.map(k => env.CAMP_KV.get(k.name, 'json')));
    registrations.push(...regs.filter(Boolean));
    cursor = result.list_complete ? null : result.cursor;
  } while (cursor);
  return registrations;
}

function replaceRegistration(registrations, updatedReg) {
  let replaced = false;
  const next = registrations.map(reg => {
    if (reg.regId !== updatedReg.regId) return reg;
    replaced = true;
    return updatedReg;
  });
  if (!replaced) next.push(updatedReg);
  return next;
}

/** 공개 정원 그래프용 KV 카운터를 최종확정 신청 기준으로 동기화 */
async function syncConfirmedCounters(env, campId, registrations) {
  const counts = registrations.reduce((acc, row) => {
    const reg = row && !row.campId ? { ...row, campId } : row;   // 연합캠프 기준을 고르려면 캠프 ID가 있어야 한다
    if (!countsTowardGauge(reg)) return acc;
    const spots = registrationSpots(reg);
    acc.count += spots.total;
    acc.countMale += spots.male;
    acc.countFemale += spots.female;
    return acc;
  }, { count: 0, countMale: 0, countFemale: 0 });

  await Promise.all([
    env.CAMP_KV.put(`camp:${campId}:count`, String(counts.count)),
    env.CAMP_KV.put(`camp:${campId}:count:male`, String(counts.countMale)),
    env.CAMP_KV.put(`camp:${campId}:count:female`, String(counts.countFemale)),
  ]);
  return counts;
}

/**
 * 신규 신청 정원 게이트(register.js)가 참조하는 submissions 카운터를
 * 실제 등록 데이터(이름 입력된 인원 기준, 연합캠프는 적어 낸 인원 기준) 로 동기화한다.
 * staff 신청은 정원 집계에서 제외.
 */
async function syncSubmissionCounters(env, campId, registrations) {
  const totals = registrations.reduce((acc, row) => {
    if (row.registrationType === 'staff') return acc;
    const spots = registrationSpots(row && !row.campId ? { ...row, campId } : row);
    acc.total += spots.total;
    acc.male += spots.male;
    acc.female += spots.female;
    return acc;
  }, { total: 0, male: 0, female: 0 });

  // 마지막으로 준 예비 번호(register.js 가 같은 번호를 다시 주지 않으려고 남긴다)를 지금 남아 있는 예비가 가진 가장 큰 번호로 맞춘다 —
  // 그 번호들은 다시 주지 않고, 취소 · 삭제 · 최종확정으로 큰 번호가 빠지면 기록도 작아진다(번호가 끝없이 커지지 않게).
  // 남아 있는 예비 = 예비로 접수됐고 최종확정 전(public/wolko-waitlist.js 와 같은 기준). 인원 수가 아니라 번호를 쓰는 까닭: 앞 번호가 빠지면 수가 줄어 남은 번호와 겹친다
  const activeWaitlist = registrations.filter(reg => reg && reg.registrationType !== 'staff' && reg.isWaitlist === true
    && (reg.status || (reg.confirmed === true ? 'confirmed' : 'pending')) !== 'confirmed');
  const topNumber = list => list.reduce((m, reg) => Math.max(m, parseInt(reg.waitlistNumber, 10) || 0), 0);
  const waitlistLast = GENDER_CAPACITY[campId]
    ? { [`camp:${campId}:waitlist:last:male`]: topNumber(activeWaitlist.filter(reg => reg.gender === 'male')),
        [`camp:${campId}:waitlist:last:female`]: topNumber(activeWaitlist.filter(reg => reg.gender === 'female')) }
    : { [`camp:${campId}:waitlist:last`]: topNumber(activeWaitlist) };

  await Promise.all([
    env.CAMP_KV.put(`camp:${campId}:submissions`, String(totals.total)),
    env.CAMP_KV.put(`camp:${campId}:submissions:male`, String(totals.male)),
    env.CAMP_KV.put(`camp:${campId}:submissions:female`, String(totals.female)),
    // 목록을 열 때마다 돌므로 값이 바뀐 때만 쓴다(KV 쓰기 횟수 아끼기)
    ...Object.entries(waitlistLast).map(async ([key, n]) => { if (await env.CAMP_KV.get(key) !== String(n)) await env.CAMP_KV.put(key, String(n)); }),
  ]);
  return totals;
}

async function onRequestGetBase(context) {
  const { env, request } = context;
  if (!await verifyToken(request, env)) {
    return Response.json({ error: '인증이 필요합니다.' }, { status: 401, headers: CORS });
  }

  const url = new URL(request.url);
  const campId = url.searchParams.get('campId');

  if (url.searchParams.get('trash')) {
    if (!await verifyEditor(request, env)) {
      return Response.json({ error: '휴지통은 관리자만 볼 수 있습니다.' }, { status: 403, headers: CORS });
    }
    try {
      const items = [];
      let cursor;
      do {
        const result = await env.CAMP_KV.list({ prefix: 'trash:camp:', ...(cursor ? { cursor } : {}), limit: 1000 });
        const entries = await Promise.all(result.keys.map(k => env.CAMP_KV.get(k.name, 'json')));
        items.push(...entries.filter(e => e && e.reg));
        cursor = result.list_complete ? null : result.cursor;
      } while (cursor);
      items.sort((a, b) => new Date(b.deletedAt) - new Date(a.deletedAt));
      return Response.json({ trash: items, retentionDays: 30 }, { headers: CORS });
    } catch (e) {
      console.error('admin trash list error:', e);
      return Response.json({ error: '서버 오류가 발생했습니다.' }, { status: 500, headers: CORS });
    }
  }

  try {
    let allRegs = [];
    if (campId) {
      const prefix = `camp:${campId}:reg:`;
      let cursor;
      do {
        const result = await env.CAMP_KV.list({ prefix, ...(cursor ? { cursor } : {}), limit: 1000 });
        const regs = await Promise.all(result.keys.map(k => env.CAMP_KV.get(k.name, 'json')));
        allRegs.push(...regs.filter(Boolean));
        cursor = result.list_complete ? null : result.cursor;
      } while (cursor);
    } else {
      let cursor;
      do {
        const result = await env.CAMP_KV.list({ prefix: 'camp:', ...(cursor ? { cursor } : {}), limit: 1000 });
        const regKeys = result.keys.filter(k => /^camp:[^:]+:reg:/.test(k.name));
        const regs = await Promise.all(regKeys.map(k => env.CAMP_KV.get(k.name, 'json')));
        allRegs.push(...regs.filter(Boolean));
        cursor = result.list_complete ? null : result.cursor;
      } while (cursor);
    }

    if (campId) {
      await Promise.all([
        syncConfirmedCounters(env, campId, allRegs),
        syncSubmissionCounters(env, campId, allRegs),
      ]);
    } else {
      const regsByCamp = new Map();
      allRegs.forEach(reg => {
        if (!reg.campId) return;
        if (!regsByCamp.has(reg.campId)) regsByCamp.set(reg.campId, []);
        regsByCamp.get(reg.campId).push(reg);
      });
      await Promise.all(
        Array.from(regsByCamp, ([id, regs]) => Promise.all([
          syncConfirmedCounters(env, id, regs),
          syncSubmissionCounters(env, id, regs),
        ]))
      );
    }

    allRegs.sort((a, b) => new Date(b.registeredAt) - new Date(a.registeredAt));
    // 자동 번역 전에 들어온 신청서(캠프 · 스태프)는 목록을 열 때마다 몇 건씩 뒤에서 번역한다(응답은 기다리지 않는다)
    if (context.waitUntil) context.waitUntil(backfillFormTranslations(env, campBackfillItems(allRegs)));
    return Response.json({ registrations: allRegs }, { headers: CORS });
  } catch (e) {
    console.error('admin registrations error:', e);
    return Response.json({ error: '서버 오류가 발생했습니다.' }, { status: 500, headers: CORS });
  }
}

async function onRequestDeleteBase(context) {
  const { env, request } = context;
  if (!await verifyEditor(request, env)) {
    return Response.json({ error: '인증이 필요합니다.' }, { status: 401, headers: CORS });
  }

  const url = new URL(request.url);
  const regId = url.searchParams.get('regId');
  const campId = url.searchParams.get('campId');
  if (!regId || !campId) {
    return Response.json({ error: 'regId와 campId가 필요합니다.' }, { status: 400, headers: CORS });
  }

  try {
    const regKey = `camp:${campId}:reg:${regId}`;
    const reg = await env.CAMP_KV.get(regKey, 'json');
    if (!reg) {
      return Response.json({ error: '해당 신청을 찾을 수 없습니다.' }, { status: 404, headers: CORS });
    }

    const dupeKey = `camp:${campId}:email:${reg.email}`;
    const campRegs = await listCampRegistrations(env, campId);

    // 완전 삭제하지 않고 휴지통으로 옮긴다 — 30일 뒤 KV 만료로 자동 삭제.
    const personKey = personDupeKey(campId, reg);
    // 스태프 · 크루 지원서는 이메일 중복 표시도 함께 지워야 같은 이메일로 다시 지원할 수 있다(그 사이 새 지원서의 표시로 바뀌었으면 그대로 둔다)
    const staffKey = reg.registrationType === 'staff' && reg.email ? staffEmailKey(campId, reg.email) : null;
    const clearStaffKey = !!staffKey && await env.CAMP_KV.get(staffKey) === regId;
    // 같은 이메일의 지원서가 또 남아 있으면(동시에 두 번 접수된 경우) 표시를 지우지 않고 그 지원서로 옮긴다
    const otherStaff = clearStaffKey && campRegs.find(r => r.regId !== regId && r.registrationType === 'staff' && r.email === reg.email);
    await env.CAMP_KV.put(trashKey(campId, regId), JSON.stringify({ campId, regId, deletedAt: new Date().toISOString(), reg }), { expirationTtl: TRASH_TTL_SECONDS });
    await Promise.all([
      env.CAMP_KV.delete(regKey),
      reg.email ? env.CAMP_KV.delete(dupeKey) : Promise.resolve(),
      personKey ? env.CAMP_KV.delete(personKey) : Promise.resolve(),
      otherStaff ? env.CAMP_KV.put(staffKey, otherStaff.regId) : clearStaffKey ? env.CAMP_KV.delete(staffKey) : Promise.resolve(),
    ]);

    const remainingRegs = campRegs.filter(item => item.regId !== regId);
    const [counts] = await Promise.all([
      syncConfirmedCounters(env, campId, remainingRegs),
      syncSubmissionCounters(env, campId, remainingRegs),
    ]);
    return Response.json({ success: true, newCount: counts.count }, { headers: CORS });
  } catch (e) {
    console.error('admin delete error:', e);
    return Response.json({ error: '서버 오류가 발생했습니다.' }, { status: 500, headers: CORS });
  }
}

/**
 * POST /api/admin/registrations
 * Body: { action: 'restore'|'purge', regId, campId }
 *
 * restore — 휴지통에서 신청을 되살린다 (같은 이름·전화번호, 스태프 · 크루는 같은 이메일로 새 신청이 이미 있으면 409)
 * purge   — 휴지통에서 즉시 영구 삭제
 */
async function onRequestPostBase(context) {
  const { env, request } = context;
  if (!await verifyEditor(request, env)) {
    return Response.json({ error: '인증이 필요합니다.' }, { status: 401, headers: CORS });
  }

  try {
    const { action, regId, campId } = await request.json();
    if (!regId || !campId || !['restore', 'purge'].includes(action)) {
      return Response.json({ error: 'action, regId, campId가 필요합니다.' }, { status: 400, headers: CORS });
    }
    if (action === 'purge' && !await verifyAdmin(request, env)) {
      return Response.json({ error: '영구 삭제는 관리자만 할 수 있습니다.' }, { status: 403, headers: CORS });
    }
    const tKey = trashKey(campId, regId);
    const trashed = await env.CAMP_KV.get(tKey, 'json');
    if (!trashed?.reg) {
      return Response.json({ error: '휴지통에서 해당 신청을 찾을 수 없습니다.' }, { status: 404, headers: CORS });
    }

    if (action === 'purge') {
      await env.CAMP_KV.delete(tKey);
      return Response.json({ success: true }, { headers: CORS });
    }

    const reg = trashed.reg;
    const personKey = personDupeKey(campId, reg);
    if (personKey && await env.CAMP_KV.get(personKey)) {
      return Response.json({ error: '같은 이름·전화번호로 이미 새 신청이 있어 복원할 수 없습니다.' }, { status: 409, headers: CORS });
    }

    const isStaff = reg.registrationType === 'staff' && !!reg.email;
    if (isStaff) {
      const activeId = await activeStaffRegId(env, campId, reg.email);
      if (activeId && activeId !== regId) {
        return Response.json({ error: '같은 이메일로 이미 새 지원서가 있어 복원할 수 없습니다.' }, { status: 409, headers: CORS });
      }
    }

    await env.CAMP_KV.put(`camp:${campId}:reg:${regId}`, JSON.stringify(reg));
    if (personKey) await env.CAMP_KV.put(personKey, regId);
    if (isStaff) await env.CAMP_KV.put(staffEmailKey(campId, reg.email), regId);
    await env.CAMP_KV.delete(tKey);

    // KV 목록은 방금 쓴 값이 바로 안 보일 수 있어, 복원한 신청을 직접 넣어 집계한다.
    const campRegs = replaceRegistration(await listCampRegistrations(env, campId), reg);
    await Promise.all([
      syncConfirmedCounters(env, campId, campRegs),
      syncSubmissionCounters(env, campId, campRegs),
    ]);
    return Response.json({ success: true, reg }, { headers: CORS });
  } catch (e) {
    console.error('admin trash action error:', e);
    return Response.json({ error: '서버 오류가 발생했습니다.' }, { status: 500, headers: CORS });
  }
}

/**
 * PATCH /api/admin/registrations
 * Body: { regId, campId, action: 'deposit'|'confirm', campTitleKo, campDateKo }
 *
 * deposit  — 예약금 수납 확인: 예약금 알림톡
 * confirm  — 최종 확정: KV 카운트 증가 + 최종확정 알림톡
 */
export async function onRequestPatch(context) {
  const { env, request } = context;
  if (!await verifyProcessor(request, env)) {
    const signedIn = await verifyToken(request, env);
    return Response.json({ error: signedIn ? '예약금 확인과 최종 확정은 회계 담당자만 처리할 수 있습니다.' : '인증이 필요합니다.' }, { status: signedIn ? 403 : 401, headers: CORS });
  }

  try {
    const { regId, campId, action = 'confirm', campTitleKo, campDateKo } = await request.json();
    if (!regId || !campId) {
      return Response.json({ error: 'regId와 campId가 필요합니다.' }, { status: 400, headers: CORS });
    }

    const regKey = `camp:${campId}:reg:${regId}`;
    const reg = await env.CAMP_KV.get(regKey, 'json');
    if (!reg) {
      return Response.json({ error: '해당 신청을 찾을 수 없습니다.' }, { status: 404, headers: CORS });
    }

    const campName = campTitleKo || campId;
    const campDate = campDateKo || '';
    const isGroup  = reg.registrationType === 'group';

    // ── 예약금 수납 ──────────────────────────────────────────────────────────────
    if (action === 'deposit') {
      if (reg.status === 'deposit' || reg.status === 'confirmed') {
        return Response.json({ error: '이미 예약금이 수납된 신청입니다.' }, { status: 409, headers: CORS });
      }

      const updatedReg = {
        ...reg,
        status: 'deposit',
        confirmed: false,
        depositConfirmedAt: new Date().toISOString(),
      };

      const campRegs = await listCampRegistrations(env, campId);
      await env.CAMP_KV.put(regKey, JSON.stringify(updatedReg));
      const nextRegs = replaceRegistration(campRegs, updatedReg);
      const [counts] = await Promise.all([
        syncConfirmedCounters(env, campId, nextRegs),
        syncSubmissionCounters(env, campId, nextRegs),
      ]);

      // 예약금 수납 알림톡 — 새 템플릿(얼리버드형/일반형)이 설정돼 있으면 그것으로, 아니면 예전 템플릿으로 보낸다.
      context.waitUntil((async () => {
        if (await sendApplicantNotice(env, updatedReg, 'deposit')) return;
        if (isGroup) {
          await sendAlimtalk(env, reg.phone, env.KAKAO_TEMPLATE_DEPOSIT_GROUP, {
            '#{담당자}': reg.name,
            '#{캠프명}': campName,
            '#{일정}':   campDate,
            '#{인원}':   `남학생 ${reg.maleCount}명 · 여학생 ${reg.femaleCount}명 (총 ${reg.groupCount}명)`,
            '#{교회명}': reg.church || '—',
          });
        } else {
          await sendAlimtalk(env, reg.phone, env.KAKAO_TEMPLATE_DEPOSIT_INDIVIDUAL, {
            '#{이름}':   reg.name,
            '#{캠프명}': campName,
            '#{일정}':   campDate,
          });
        }
      })().catch(e => console.error('deposit alimtalk failed:', e)));

      return Response.json({
        success: true,
        ...counts,
        reg: updatedReg,
      }, { headers: CORS });
    }

    // ── 최종 확정 ────────────────────────────────────────────────────────────────
    if (action === 'confirm') {
      if (reg.status === 'confirmed' || reg.confirmed === true) {
        return Response.json({ error: '이미 최종 확정된 신청입니다.' }, { status: 409, headers: CORS });
      }

      const updatedReg = {
        ...reg,
        status: 'confirmed',
        confirmed: true,
        confirmedAt: new Date().toISOString(),
      };

      const campRegs = await listCampRegistrations(env, campId);
      await env.CAMP_KV.put(regKey, JSON.stringify(updatedReg));
      const nextRegs = replaceRegistration(campRegs, updatedReg);
      const [counts] = await Promise.all([
        syncConfirmedCounters(env, campId, nextRegs),
        syncSubmissionCounters(env, campId, nextRegs),
      ]);

      // 최종 확정 알림톡 — 새 템플릿(얼리버드형/일반형)이 설정돼 있으면 그것으로, 아니면 예전 템플릿으로 보낸다.
      context.waitUntil((async () => {
        if (await sendApplicantNotice(env, updatedReg, 'confirm')) return;
        if (isGroup) {
          await sendAlimtalk(env, reg.phone, env.KAKAO_TEMPLATE_GROUP, {
            '#{담당자}': reg.name,
            '#{캠프명}': campName,
            '#{일정}':   campDate,
            '#{인원}':   `남학생 ${reg.maleCount}명 · 여학생 ${reg.femaleCount}명 (총 ${reg.groupCount}명)`,
            '#{교회명}': reg.church || '—',
          });
        } else {
          await sendAlimtalk(env, reg.phone, env.KAKAO_TEMPLATE_INDIVIDUAL, {
            '#{이름}':   reg.name,
            '#{캠프명}': campName,
            '#{일정}':   campDate,
          });
        }
      })().catch(e => console.error('confirm alimtalk failed:', e)));

      return Response.json({
        success: true,
        ...counts,
        reg: updatedReg,
      }, { headers: CORS });
    }

    // ── 확정 → 예약금 되돌리기 ──────────────────────────────────────────────────
    if (action === 'revert') {
      const isConfirmed = reg.status === 'confirmed' || (reg.status === undefined && reg.confirmed === true);
      if (!isConfirmed) {
        return Response.json({ error: '최종확정 상태가 아닙니다.' }, { status: 409, headers: CORS });
      }

      const updatedReg = {
        ...reg,
        status: 'deposit',
        confirmed: false,
        revertedAt: new Date().toISOString(),
      };
      delete updatedReg.confirmedAt;

      const campRegs = await listCampRegistrations(env, campId);
      await env.CAMP_KV.put(regKey, JSON.stringify(updatedReg));
      const revertRegs = replaceRegistration(campRegs, updatedReg);
      const [counts] = await Promise.all([
        syncConfirmedCounters(env, campId, revertRegs),
        syncSubmissionCounters(env, campId, revertRegs),
      ]);
      return Response.json({
        success: true,
        ...counts,
        reg: updatedReg,
      }, { headers: CORS });
    }

    return Response.json({ error: `알 수 없는 action: ${action}` }, { status: 400, headers: CORS });

  } catch (e) {
    console.error('admin patch error:', e);
    return Response.json({ error: '서버 오류가 발생했습니다.' }, { status: 500, headers: CORS });
  }
}

/**
 * PUT /api/admin/registrations
 * Body: { regId, campId, field, value }
 * 개별 필드 업데이트 (gender 등)
 */
export async function onRequestPut(context) {
  const { env, request } = context;
  if (!await verifyToken(request, env)) {
    return Response.json({ error: '인증이 필요합니다.' }, { status: 401, headers: CORS });
  }

  try {
    const { regId, campId, field, value, participantIndex, action } = await request.json();
    if (!regId || !campId) {
      return Response.json({ error: 'regId, campId가 필요합니다.' }, { status: 400, headers: CORS });
    }

    // ── 단체 학생 명단에서 특정 학생 삭제 (뒤 순번 자동 당김) ──
    if (action === 'removeParticipant') {
      const regKey = `camp:${campId}:reg:${regId}`;
      const reg = await env.CAMP_KV.get(regKey, 'json');
      if (!reg) {
        return Response.json({ error: '해당 신청을 찾을 수 없습니다.' }, { status: 404, headers: CORS });
      }
      if (reg.registrationType !== 'group') {
        return Response.json({ error: '단체 신청의 학생만 삭제할 수 있습니다.' }, { status: 400, headers: CORS });
      }
      const index = Number(participantIndex);
      const slotCount = Math.max(parseInt(reg.groupCount, 10) || 0, Array.isArray(reg.participants) ? reg.participants.length : 0);
      if (!Number.isInteger(index) || index < 0 || index >= slotCount) {
        return Response.json({ error: '학생 정보가 올바르지 않습니다.' }, { status: 400, headers: CORS });
      }
      if (slotCount <= 1) {
        return Response.json({ error: '마지막 학생은 삭제할 수 없습니다. 신청 전체를 삭제해주세요.' }, { status: 400, headers: CORS });
      }

      // 전체 슬롯 배열을 만든 뒤 해당 인덱스를 제거 → 뒤 학생이 자동으로 앞으로 당겨짐
      const slots = Array.from({ length: slotCount }, (_, i) => ({ ...(reg.participants?.[i] || {}) }));
      slots.splice(index, 1);

      const named = slots.filter(p => p && String(p.name || '').trim());
      const nextGroupCount = slots.length;
      const nextMaleCount = named.filter(p => p.gender === 'male').length;
      const nextFemaleCount = named.filter(p => p.gender === 'female').length;

      // 정원(슬롯) 감소 → 예약금/잔금 재계산 및 장학금 한도 재정규화
      const spots = Math.max(1, nextGroupCount);
      const resizedDiscounts = Object.fromEntries(Object.entries(reg.scholarshipDiscounts || {}).map(([key, count]) => [key, Math.min(count, spots)]));
      const winterQuote = winterQuoteForRegistration(reg, resizedDiscounts, spots);
      const normalizedScholarshipDiscounts = normalizeScholarshipDiscounts(reg.scholarshipDiscounts, spots);
      const normalizedScholarshipDiscountAmount = scholarshipDiscountAmount(normalizedScholarshipDiscounts);
      const normalizedScholarshipDiscountDetails = normalizeScholarshipDiscountDetailsForAdmin(
        reg.scholarshipDiscountDetails,
        normalizedScholarshipDiscounts
      );
      const campFeeBase = CAMP_BASE_FEE * spots;

      const updatedReg = {
        ...reg,
        participants: slots,
        groupCount: nextGroupCount,
        maleCount: nextMaleCount,
        femaleCount: nextFemaleCount,
        scholarshipDiscounts: normalizedScholarshipDiscounts,
        scholarshipDiscountDetails: normalizedScholarshipDiscountDetails,
        scholarshipDiscountText: scholarshipDiscountText(normalizedScholarshipDiscounts),
        scholarshipDiscountDetailText: scholarshipDiscountDetailText(normalizedScholarshipDiscountDetails),
        scholarshipDiscountAmount: normalizedScholarshipDiscountAmount,
        campFeeBase,
        campFeeFinal: Math.max(0, campFeeBase - normalizedScholarshipDiscountAmount),
        ...(winterQuote || {}),
      };

      await env.CAMP_KV.put(regKey, JSON.stringify(updatedReg));
      const campRegs = await listCampRegistrations(env, campId);
      const nextRegs = replaceRegistration(campRegs, updatedReg);
      await Promise.all([
        syncConfirmedCounters(env, campId, nextRegs),
        syncSubmissionCounters(env, campId, nextRegs),
      ]);

      return Response.json({ success: true, reg: updatedReg }, { headers: CORS });
    }

    if (!field) {
      return Response.json({ error: 'field가 필요합니다.' }, { status: 400, headers: CORS });
    }

    const ALLOWED_FIELDS = ['gender', 'phone', 'notes', 'serviceArea', 'counselorRegId', 'teacherName', 'counselorMemo', 'testimony', 'saved', 'savedTiming', 'dedicated', 'scholarshipDiscounts'];
    const PARTICIPANT_FIELDS = ['name', 'gender', 'birthDate', 'grade', 'parentInfo', 'refundAccount', 'counselorRegId', 'teacherName', 'counselorMemo', 'testimony', 'saved', 'savedTiming', 'dedicated'];
    const allowedFields = participantIndex === undefined ? ALLOWED_FIELDS : PARTICIPANT_FIELDS;
    if (!allowedFields.includes(field)) {
      return Response.json({ error: '업데이트할 수 없는 필드입니다.' }, { status: 400, headers: CORS });
    }

    const regKey = `camp:${campId}:reg:${regId}`;
    const reg = await env.CAMP_KV.get(regKey, 'json');
    if (!reg) {
      return Response.json({ error: '해당 신청을 찾을 수 없습니다.' }, { status: 404, headers: CORS });
    }

    if ((field === 'saved' || field === 'dedicated') && typeof value !== 'boolean') {
      return Response.json({ error: '영적 상태 값이 올바르지 않습니다.' }, { status: 400, headers: CORS });
    }
    if (field === 'savedTiming' && !['', 'before', 'after'].includes(value)) {
      return Response.json({ error: '구원 시점 값이 올바르지 않습니다.' }, { status: 400, headers: CORS });
    }
    // savedTiming(캠프 전/후 구원)을 설정하면 하위 호환을 위해 saved(boolean)도 함께 파생시킨다
    // — saved만 보는 기존 집계/필터 코드는 그대로 동작하고, 시점 구분은 savedTiming에서 읽는다.
    const derivedFields = field === 'savedTiming' ? { saved: value !== '' } : {};
    if (field === 'counselorRegId' && value) {
      const counselor = await env.CAMP_KV.get(`camp:${campId}:reg:${value}`, 'json');
      const counselorTeams = String(counselor?.serviceArea || counselor?.notes || '').split(',').map(team => team.trim());
      if (!counselor || counselor.registrationType !== 'staff' || !counselorTeams.includes('상담자')) {
        return Response.json({ error: '같은 캠프의 상담자 팀 스태프만 카운슬러로 지정할 수 있습니다.' }, { status: 400, headers: CORS });
      }
    }

    let updatedReg;
    if (participantIndex === undefined && field === 'scholarshipDiscounts') {
      if (reg.registrationType === 'staff') {
        return Response.json({ error: '스태프 신청에는 장학금을 적용할 수 없습니다.' }, { status: 400, headers: CORS });
      }
      const spots = Math.max(1, registrationSpots(reg).total || 1);
      let winterQuote;
      try {
        winterQuote = winterQuoteForRegistration(reg, value, spots);
      } catch (error) {
        return Response.json({ error: error.message }, { status: 400, headers: CORS });
      }
      const normalizedScholarshipDiscounts = normalizeScholarshipDiscounts(value, spots);
      const normalizedScholarshipDiscountAmount = scholarshipDiscountAmount(normalizedScholarshipDiscounts);
      const normalizedScholarshipDiscountDetails = normalizeScholarshipDiscountDetailsForAdmin(
        reg.scholarshipDiscountDetails,
        normalizedScholarshipDiscounts
      );
      const campFeeBase = parseInt(reg.campFeeBase, 10) || (CAMP_BASE_FEE * spots);
      updatedReg = {
        ...reg,
        scholarshipDiscounts: normalizedScholarshipDiscounts,
        scholarshipDiscountDetails: normalizedScholarshipDiscountDetails,
        scholarshipDiscountText: scholarshipDiscountText(normalizedScholarshipDiscounts),
        scholarshipDiscountDetailText: scholarshipDiscountDetailText(normalizedScholarshipDiscountDetails),
        scholarshipDiscountAmount: normalizedScholarshipDiscountAmount,
        campFeeBase,
        campFeeFinal: Math.max(0, campFeeBase - normalizedScholarshipDiscountAmount),
        ...(winterQuote || {}),
      };
    } else if (participantIndex !== undefined) {
      if (reg.registrationType !== 'group') {
        return Response.json({ error: '단체 신청의 학생 정보만 수정할 수 있습니다.' }, { status: 400, headers: CORS });
      }
      const index = Number(participantIndex);
      const groupCount = Math.max(parseInt(reg.groupCount) || 0, Array.isArray(reg.participants) ? reg.participants.length : 0);
      if (!Number.isInteger(index) || index < 0 || index >= groupCount) {
        return Response.json({ error: '학생 정보가 올바르지 않습니다.' }, { status: 400, headers: CORS });
      }
      if (field === 'gender' && value && !['male', 'female'].includes(value)) {
        return Response.json({ error: '학생 성별 값이 올바르지 않습니다.' }, { status: 400, headers: CORS });
      }
      const participants = Array.from({ length: groupCount }, (_, participantPosition) =>
        participantPosition === index
          ? { ...(reg.participants?.[participantPosition] || {}), [field]: typeof value === 'string' ? value.trim() : value, ...derivedFields }
          : { ...(reg.participants?.[participantPosition] || {}) }
      );
      const allGendersEntered = participants.every(participant => ['male', 'female'].includes(participant.gender));
      const nextMaleCount = allGendersEntered ? participants.filter(participant => participant.gender === 'male').length : (reg.maleCount || 0);
      const nextFemaleCount = allGendersEntered ? participants.filter(participant => participant.gender === 'female').length : (reg.femaleCount || 0);
      updatedReg = { ...reg, participants, maleCount: nextMaleCount, femaleCount: nextFemaleCount };

      // 참가자 이름/성별이 바뀌면 정원 카운터(신청 게이트 + 확정 인원)를 실제 명단 기준으로 즉시 재계산
      if (field === 'name' || field === 'gender') {
        const campRegs = await listCampRegistrations(env, campId);
        const nextRegs = replaceRegistration(campRegs, updatedReg);
        await Promise.all([
          syncConfirmedCounters(env, campId, nextRegs),
          syncSubmissionCounters(env, campId, nextRegs),
        ]);
      }
    } else {
      updatedReg = { ...reg, [field]: value, ...derivedFields };
    }
    await env.CAMP_KV.put(regKey, JSON.stringify(updatedReg));
    return Response.json({ success: true, reg: updatedReg }, { headers: CORS });
  } catch (e) {
    console.error('admin update field error:', e);
    return Response.json({ error: '서버 오류가 발생했습니다.' }, { status: 500, headers: CORS });
  }
}

export async function onRequestOptions() {
  return new Response(null, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, PATCH, PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}

// 신청을 지우거나 되살린 뒤 연합캠프의 참여 교회 수를 다시 센다(성공한 응답일 때만, 응답은 기다리지 않음).
// 고치기(PUT)는 교회 이름을 바꾸지 않으므로 세지 않는다. 관리 화면을 열 때(GET)도 한 번 세어 어긋난 수를 바로잡는다.
function withChurchRecount(handler) {
  return async (context) => {
    const { request, env } = context;
    const q = new URL(request.url).searchParams;
    let campId = q.get('campId') || '', regId = q.get('regId') || '', action = '';
    if (request.method === 'POST') { try { const b = await request.clone().json(); campId = campId || b?.campId || ''; regId = regId || b?.regId || ''; action = b?.action || ''; } catch (e) { /* 본문 없음 */ } }
    const res = await handler(context);
    if (!res || !res.ok) return res;
    let jobs = [];
    if (request.method === 'GET') jobs = (campId ? [campId] : UNION_CAMP_IDS).map(id => recountChurches(env, id));
    else if (campId && action !== 'purge') {
      // 되살리기는 응답에 담긴 기록을 쓴다(방금 지웠다 되살린 키는 KV 가 잠깐 '없음'을 돌려줄 수 있다)
      const restored = request.method === 'POST' ? await res.clone().json().then(d => d && d.reg).catch(() => null) : null;
      const opts = request.method === 'DELETE' ? { removeRegId: regId } : { upsert: restored || await env.CAMP_KV.get(`camp:${campId}:reg:${regId}`, 'json').catch(() => null) };
      jobs = [recountChurches(env, String(campId), opts)];
    }
    if (jobs.length) {
      const job = Promise.all(jobs).catch(e => console.error('church recount failed:', e));
      if (context.waitUntil) context.waitUntil(job); else await job;
    }
    return res;
  };
}
const UNION_CAMP_IDS = ['2027-unity-winter'];
export const onRequestDelete = withChurchRecount(onRequestDeleteBase);
export const onRequestPost = withChurchRecount(onRequestPostBase);
export const onRequestGet = withChurchRecount(onRequestGetBase);
