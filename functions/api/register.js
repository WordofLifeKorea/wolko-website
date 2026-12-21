/**
 * POST /api/register
 * Camp registration handler — stores in Cloudflare KV (as PENDING),
 * then fires email notification (Resend) + Google Sheets sync + admin notice in background.
 *
 * Registration is saved with confirmed: false.
 * Admin verifies the deposit → then the homepage gauge (KV count) fills (deposit or confirmed).
 *
 * Admin notice requires env vars: SOLAPI_API_KEY, SOLAPI_API_SECRET,
 * SOLAPI_SENDER_PHONE (등록된 발신번호), ADMIN_NOTIFY_PHONE (수신번호).
 * KAKAO_TEMPLATE_ADMIN_NOTIFY 알림톡 템플릿이 승인되어 있으면 알림톡으로,
 * 아니면(심사중/미설정) SMS로 자동 폴백.
 */
import { recountChurches } from '../lib/campChurches.js';
import { recountHeadcount } from '../lib/campHeadcount.js';
import { attachFormTranslation } from '../lib/formTranslate.js';
import { appendRow, appendRowsToTab } from '../lib/googleSheets.js';
import { sendSms, sendAlimtalk } from '../lib/solapi.js';
import { sendApplicantNotice } from '../lib/applicantNotice.js';
import { GENDER_CAPACITY, WINTER_CAMP_POLICY, birthYearCheck, countsOnSubmit, isUnionGroupCamp, registrationState, unityCampQuote, usesUnityCampPolicy, usesWinterCampPolicy, winterCampQuote, winterCamperScholarships } from '../lib/winterCampPolicy.js';
import { normalizePhone } from '../lib/phone.js';
import { personDupeKey } from '../lib/personDupe.js';
import { campCapacityFor } from '../lib/campCapacity.js';

const CORS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
};

// ── 이메일 HTML 빌더 ──────────────────────────────────────────────────────────

const WAITLIST_SIZE = 10;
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

function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function formatWon(amount) {
  return `${Math.max(0, parseInt(amount, 10) || 0).toLocaleString('ko-KR')}원`;
}

function normalizeScholarshipDiscounts(values, maxCount = 1) {
  const limit = Math.max(1, parseInt(maxCount, 10) || 1);
  if (Array.isArray(values)) {
    return values.reduce((acc, value) => {
      const key = String(value || '').trim();
      if (SCHOLARSHIP_DISCOUNTS[key]) acc[key] = 1;
      return acc;
    }, {});
  }
  if (!values || typeof values !== 'object') return {};
  return Object.entries(values).reduce((acc, [key, rawCount]) => {
    if (!SCHOLARSHIP_DISCOUNTS[key]) return acc;
    const count = Math.min(Math.max(parseInt(rawCount, 10) || 0, 0), limit);
    if (count > 0) acc[key] = count;
    return acc;
  }, {});
}

function scholarshipDiscountAmount(values) {
  const normalized = values && typeof values === 'object' && !Array.isArray(values)
    ? values
    : normalizeScholarshipDiscounts(values);
  return Object.entries(normalized).reduce((sum, [key, count]) => {
    return sum + ((SCHOLARSHIP_DISCOUNTS[key]?.amount || 0) * (parseInt(count, 10) || 0));
  }, 0);
}

function scholarshipDiscountText(values) {
  const normalized = values && typeof values === 'object' && !Array.isArray(values)
    ? values
    : normalizeScholarshipDiscounts(values);
  const entries = Object.entries(normalized).filter(([key, count]) => SCHOLARSHIP_DISCOUNTS[key] && (parseInt(count, 10) || 0) > 0);
  if (!entries.length) return '';
  return entries.map(([key, count]) => {
    const num = parseInt(count, 10) || 0;
    const item = SCHOLARSHIP_DISCOUNTS[key];
    return `${item.label} ${num}명 (${formatWon(item.amount * num)})`;
  }).join(', ');
}

function normalizeScholarshipDiscountDetails(details, discounts, { campOptional = false } = {}) {
  const source = details && typeof details === 'object' ? details : {};
  const normalized = {};

  if ((parseInt(discounts?.wolbi_syme, 10) || 0) > 0) {
    const wolbiSource = source.wolbi_syme && typeof source.wolbi_syme === 'object' ? source.wolbi_syme : {};
    const year = String(wolbiSource.year ?? '').trim();
    const participantName = String(wolbiSource.participantName ?? '').trim();
    if (!year || !participantName) {
      return { error: '월비 또는 SYME 참여 연도와 참여자 이름을 입력해주세요.' };
    }
    normalized.wolbi_syme = { year, participantName };
  }

  if ((parseInt(discounts?.sibling, 10) || 0) > 0) {
    const siblingSource = source.sibling && typeof source.sibling === 'object' ? source.sibling : {};
    const camperName = String(siblingSource.camperName ?? '').trim();
    const camp = String(siblingSource.camp ?? '').trim();
    if (campOptional) {
      if (!camperName) return { error: '함께 참여하는 분의 이름을 입력해주세요.' };
      if (camperName.length > 200) return { error: '함께 참여하는 분의 이름이 너무 깁니다.' };
    } else if (!camperName || !SIBLING_CAMP_LABELS[camp]) {
      return { error: '함께 참여하는 형제·자매 또는 친구 캠퍼 이름과 참여 캠프를 입력해주세요.' };
    }
    normalized.sibling = { camperName, camp: SIBLING_CAMP_LABELS[camp] ? camp : '' };
  }

  return { value: normalized };
}

function scholarshipDiscountDetailText(details) {
  const parts = [];
  if (details?.wolbi_syme) {
    parts.push(`월비/SYME 졸업자 및 참여자: ${details.wolbi_syme.participantName} (${details.wolbi_syme.year})`);
  }
  if (details?.sibling) {
    parts.push(`함께 참여: ${details.sibling.camperName}${details.sibling.camp ? ' / ' + (SIBLING_CAMP_LABELS[details.sibling.camp] || details.sibling.camp) : ''}`);
  }
  return parts.join(', ');
}

function buildRegistrationEmailHtml(reg) {
  const isGroup = reg.registrationType === 'group';
  const hasDeferredParticipants = isGroup && reg.participantDetailsDeferred;

  const typeLabel = isGroup ? '단체 신청' : '개인 신청';
  const typeBadgeColor = isGroup ? '#007ea1' : '#004f68';

  const genderLabel = reg.gender === 'male' ? '남' : reg.gender === 'female' ? '여' : '';

  const individualRows = !isGroup ? `
    <tr>
      <td style="padding:8px 0;color:#5a6f79;font-size:13px;width:120px;">학년</td>
      <td style="padding:8px 0;font-size:14px;font-weight:600;">${reg.grade ?? '—'}</td>
    </tr>
    <tr>
      <td style="padding:8px 0;color:#5a6f79;font-size:13px;">성별</td>
      <td style="padding:8px 0;font-size:14px;font-weight:600;">${genderLabel || '—'}</td>
    </tr>
    <tr>
      <td style="padding:8px 0;color:#5a6f79;font-size:13px;">학교</td>
      <td style="padding:8px 0;font-size:14px;">${reg.school || '—'}</td>
    </tr>
    <tr>
      <td style="padding:8px 0;color:#5a6f79;font-size:13px;">비상연락처</td>
      <td style="padding:8px 0;font-size:14px;">${reg.emergency || '—'}</td>
    </tr>` : '';

  const participantList = isGroup && reg.participants?.length
    ? `<ol style="margin:6px 0 0;padding-left:20px;">${reg.participants.map(participant => `
        <li style="padding:3px 0;">${escapeHtml(participant.name)} <span style="color:#5a6f79;">(${participant.gender === 'male' ? '남' : '여'})</span></li>`).join('')}
      </ol>`
    : (hasDeferredParticipants ? '추후 제출 예정' : '—');
  const groupCountText = hasDeferredParticipants
    ? `${reg.groupCount}명 (참가 학생 명단 추후 제출)`
    : `${reg.groupCount}명 (남 ${reg.maleCount} / 여 ${reg.femaleCount})`;
  const groupCountLabel = hasDeferredParticipants ? '인원' : '인원 (남/여)';
  // 월코 캠프를 알게 된 경로 — 개인 · 단체 모두
  const referralRow = reg.referralSource ? `
    <tr>
      <td style="padding:8px 0;color:#5a6f79;font-size:13px;width:120px;">알게 된 경로</td>
      <td style="padding:8px 0;font-size:14px;">${escapeHtml(reg.referralSource)}</td>
    </tr>` : '';
  const groupRows = isGroup ? `
    <tr>
      <td style="padding:8px 0;color:#5a6f79;font-size:13px;width:120px;">${groupCountLabel}</td>
      <td style="padding:8px 0;font-size:14px;font-weight:600;">${groupCountText}</td>
    </tr>
    <tr>
      <td style="padding:8px 0;color:#5a6f79;font-size:13px;width:120px;vertical-align:top;">참가 학생</td>
      <td style="padding:8px 0;font-size:14px;">${participantList}</td>
    </tr>
` : '';
  const refundRows = `
    <tr>
      <td style="padding:8px 0;color:#5a6f79;font-size:13px;width:120px;">환불 계좌</td>
      <td style="padding:8px 0;font-size:14px;">${escapeHtml(reg.refundBank || '—')} · ${escapeHtml(reg.refundAccount || '—')} · 예금주 ${escapeHtml(reg.refundHolder || '—')}</td>
    </tr>`;
  const mediaRow = `
    <tr>
      <td style="padding:8px 0;color:#5a6f79;font-size:13px;width:120px;">사진·영상 공유</td>
      <td style="padding:8px 0;font-size:14px;">${reg.mediaConsent === 'yes' ? '동의' : reg.mediaConsent === 'no' ? '동의 안 함' : '—'}</td>
    </tr>`;
  const scholarshipRows = `
    <tr>
      <td style="padding:8px 0;color:#5a6f79;font-size:13px;width:120px;">장학금/할인</td>
      <td style="padding:8px 0;font-size:14px;">${reg.scholarshipDiscountText ? escapeHtml(reg.scholarshipDiscountText) : '해당 없음'}</td>
    </tr>
    ${reg.scholarshipDiscountDetailText ? `
    <tr>
      <td style="padding:8px 0;color:#5a6f79;font-size:13px;width:120px;">할인 상세</td>
      <td style="padding:8px 0;font-size:14px;">${escapeHtml(reg.scholarshipDiscountDetailText)}</td>
    </tr>` : ''}
    <tr>
      <td style="padding:8px 0;color:#5a6f79;font-size:13px;width:120px;">총 납입금</td>
      <td style="padding:8px 0;font-size:14px;font-weight:700;">${formatWon(reg.campFeeFinal ?? CAMP_BASE_FEE)} <span style="font-size:12px;color:#5a6f79;font-weight:500;">(기본 ${formatWon(reg.campFeeBase ?? CAMP_BASE_FEE)} · 할인 ${formatWon(reg.scholarshipDiscountAmount || 0)})</span></td>
    </tr>`;

  const kstTime = new Date(reg.registeredAt).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  });

  return `<!DOCTYPE html>
<html lang="ko">
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#f4f8fb;font-family:'Apple SD Gothic Neo',Arial,sans-serif;">
  <div style="max-width:600px;margin:40px auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,79,104,0.08);">
    <div style="background:linear-gradient(135deg,#004f68 0%,#007ea1 100%);padding:32px 36px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:rgba(115,209,245,0.9);margin-bottom:8px;">WOLKO Camp Registration</div>
      <div style="font-size:22px;font-weight:700;color:#fff;">새 캠프 신청이 접수되었습니다</div>
    </div>
    <div style="padding:32px 36px;">
      <table style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="padding:8px 0;color:#5a6f79;font-size:13px;width:120px;">신청 유형</td>
          <td style="padding:8px 0;">
            <span style="display:inline-block;padding:3px 10px;background:${typeBadgeColor};border-radius:999px;font-size:12px;font-weight:700;color:#fff;">${typeLabel}</span>
          </td>
        </tr>
        <tr>
          <td style="padding:8px 0;color:#5a6f79;font-size:13px;">캠프 ID</td>
          <td style="padding:8px 0;font-size:14px;font-weight:600;">${reg.campId}</td>
        </tr>
        <tr><td colspan="2"><div style="border-top:1px solid rgba(0,79,104,0.1);margin:4px 0;"></div></td></tr>
        <tr>
          <td style="padding:8px 0;color:#5a6f79;font-size:13px;">이름</td>
          <td style="padding:8px 0;font-size:14px;font-weight:600;">${reg.name}</td>
        </tr>
        <tr>
          <td style="padding:8px 0;color:#5a6f79;font-size:13px;">이메일</td>
          <td style="padding:8px 0;font-size:14px;">${reg.email ? `<a href="mailto:${reg.email}" style="color:#007ea1;text-decoration:none;">${reg.email}</a>` : '—'}</td>
        </tr>
        <tr>
          <td style="padding:8px 0;color:#5a6f79;font-size:13px;">연락처</td>
          <td style="padding:8px 0;font-size:14px;">${reg.phone}</td>
        </tr>
        <tr>
          <td style="padding:8px 0;color:#5a6f79;font-size:13px;">교회</td>
          <td style="padding:8px 0;font-size:14px;">${reg.church || '—'}</td>
        </tr>
        ${individualRows}
        ${groupRows}
        ${referralRow}
        ${refundRows}
        ${mediaRow}
        ${scholarshipRows}
        <tr><td colspan="2"><div style="border-top:1px solid rgba(0,79,104,0.1);margin:4px 0;"></div></td></tr>
        ${reg.notes ? `
        <tr>
          <td colspan="2" style="padding:4px 0;color:#5a6f79;font-size:13px;">메모</td>
        </tr>
        <tr>
          <td colspan="2" style="padding:8px 16px;background:#f4f8fb;border-radius:10px;font-size:15px;line-height:1.75;color:#0d1b24;white-space:pre-wrap;">${reg.notes.replace(/</g,'&lt;').replace(/>/g,'&gt;')}</td>
        </tr>` : ''}
      </table>
    </div>
    <div style="padding:20px 36px;background:#f4f8fb;border-top:1px solid rgba(0,79,104,0.08);font-size:12px;color:#5a6f79;line-height:1.6;">
      ${reg.isWaitlist ? `<div style="margin-bottom:8px;padding:6px 12px;background:rgba(217,119,6,0.10);border-radius:8px;color:#b45309;font-weight:700;">⚠ 예비 신청 — ${reg.waitlistNumber}순위</div>` : ''}
      신청 시각: ${kstTime} (KST) &nbsp;·&nbsp; 신청 ID: ${reg.regId}<br>
      입금 확인 후 <a href="https://wolko.org/portal/wolkoadmin" style="color:#007ea1;">관리자 패널</a>에서 확정해주세요.
    </div>
  </div>
</body>
</html>`;
}

// ── 이메일 발송 ───────────────────────────────────────────────────────────────

async function sendRegistrationEmail(env, reg) {
  if (!env.RESEND_API_KEY) return;

  const isGroup = reg.registrationType === 'group';
  const genderLabel = reg.gender === 'male' ? '남' : '여';
  const waitlistTag = reg.isWaitlist ? `[예비${reg.waitlistNumber}순위] ` : '';
  const subject = isGroup
    ? `${waitlistTag}[캠프 신청] 단체 — ${reg.name} (${reg.groupCount}명) · ${reg.campId}`
    : `${waitlistTag}[캠프 신청] 개인 — ${reg.name} (${reg.grade || (reg.birthDate ? String(reg.birthDate).slice(0, 4) + '년생' : '—')} / ${genderLabel}) · ${reg.campId}`;

  await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: 'WOLKO Camp <contact@wolko.org>',
      to: ['camp@wolko.org'],   // 캠프팀 그룹 메일(팀원 모두에게 전달)
      ...(reg.email ? { reply_to: reg.email } : {}),
      subject,
      html: buildRegistrationEmailHtml(reg),
    }),
  });
}

// ── 관리자 알림 (알림톡 우선, 미승인/실패 시 SMS 폴백) ──────────────────────────

function adminNotifyFields(reg) {
  const isGroup = reg.registrationType === 'group';
  const typeLabel = isGroup ? `단체 (${reg.groupCount}명)` : '개인';
  const waitlistTag = reg.isWaitlist ? `[예비${reg.waitlistNumber}순위] ` : '';
  const kstTime = new Date(reg.registeredAt).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  return { typeLabel, waitlistTag, kstTime };
}

function buildAdminSmsText(reg) {
  const { typeLabel, waitlistTag, kstTime } = adminNotifyFields(reg);
  return `[월코 캠프 신청 접수]
${waitlistTag}${reg.name}님이 ${reg.campId} 캠프 신청서를 작성하였습니다.

신청유형: ${typeLabel}
연락처: ${reg.phone}
접수일시: ${kstTime}

관리자: https://wolko.org/portal/wolkoadmin`;
}

function buildAdminAlimtalkVariables(reg) {
  const { typeLabel, kstTime } = adminNotifyFields(reg);
  return {
    '#{이름}':     reg.name,
    '#{캠프명}':   reg.campId,
    '#{유형}':     typeLabel,
    '#{연락처}':   reg.phone,
    '#{접수일시}': kstTime,
  };
}

async function notifyAdmin(env, reg) {
  if (!env.ADMIN_NOTIFY_PHONE) return;

  if (env.KAKAO_TEMPLATE_ADMIN_NOTIFY) {
    try {
      await sendAlimtalk(env, env.ADMIN_NOTIFY_PHONE, env.KAKAO_TEMPLATE_ADMIN_NOTIFY, buildAdminAlimtalkVariables(reg));
      return;
    } catch (e) {
      console.error('admin alimtalk failed, falling back to SMS:', e);
    }
  }

  await sendSms(env, env.ADMIN_NOTIFY_PHONE, buildAdminSmsText(reg));
}

// ── Google Sheets 동기화 ──────────────────────────────────────────────────────

function regToSheetRow(reg) {
  const isGroup = reg.registrationType === 'group';
  const namedParticipants = isGroup && Array.isArray(reg.participants)
    ? reg.participants.filter(p => String(p?.name || '').trim())
    : [];
  // 참가 학생 명단은 별도 '참가자명단' 탭에 학생 1명당 1행으로 저장한다.
  // 여기(요약 행)에는 뭉쳐 넣지 않고 한 줄 안내만 남겨 셀을 깔끔하게 유지.
  const participantNote = isGroup
    ? (reg.participantDetailsDeferred
        ? '참가 학생 명단: 추후 제출 예정'
        : `참가 학생 ${namedParticipants.length}명 → '참가자명단' 시트 참고`)
    : '';
  const notes = [
    participantNote,
    reg.refundAccount ? `환불 계좌: ${reg.refundBank || ''} ${reg.refundAccount} (예금주: ${reg.refundHolder || ''})`.trim() : '',
    `사진·영상 공유(네이버 카페·유튜브): ${reg.mediaConsent === 'yes' ? '동의' : reg.mediaConsent === 'no' ? '동의 안 함' : '—'}`,
    reg.scholarshipDiscountText ? `장학금/할인: ${reg.scholarshipDiscountText}` : '',
    reg.scholarshipDiscountDetailText ? `할인 상세: ${reg.scholarshipDiscountDetailText}` : '',
    `총 납입금: ${formatWon(reg.campFeeFinal ?? CAMP_BASE_FEE)} (기본 ${formatWon(reg.campFeeBase ?? CAMP_BASE_FEE)} / 할인 ${formatWon(reg.scholarshipDiscountAmount || 0)})`,
    reg.referralSource ? `알게 된 경로: ${reg.referralSource}` : '',
    reg.notes || '',
  ].filter(Boolean).join('\n\n');
  return [
    reg.registeredAt,                                                           // A 신청일시
    reg.regId,                                                                  // B 신청ID
    reg.campId,                                                                 // C 캠프ID
    isGroup ? '단체' : '개인',                                                  // D 유형
    reg.name,                                                                   // E 이름
    reg.email,                                                                  // F 이메일
    reg.phone,                                                                  // G 연락처
    reg.church || '',                                                           // H 교회
    reg.school || '',                                                           // I 학교 (개인)
    reg.grade  || '',                                                           // J 학년 (개인)
    reg.gender === 'male' ? '남' : reg.gender === 'female' ? '여' : '',        // K 성별 (개인)
    isGroup ? reg.maleCount   : (reg.gender === 'male'   ? 1 : 0),            // L 남성수
    isGroup ? reg.femaleCount : (reg.gender === 'female' ? 1 : 0),            // M 여성수
    isGroup ? reg.groupCount  : 1,                                             // N 총인원
    reg.emergency || '',                                                        // O 비상연락처 (개인)
    notes,                                                                      // P 메모
    reg.isWaitlist ? `예비-${reg.waitlistNumber}순위` : '대기중',              // Q 확정여부
    '',                                                                         // R 확정일시
  ];
}

const ROSTER_TAB = '참가자명단';
const ROSTER_RANGE = '참가자명단!A:I';
const ROSTER_HEADERS = ['신청일시', '신청ID', '캠프ID', '단체/담당자', '순번', '학생이름', '성별', '교회/단체', '담당자연락처'];

/** 단체 신청의 참가 학생을 학생 1명당 1행으로 변환 (이름 있는 학생만) */
function groupRosterRows(reg) {
  if (reg.registrationType !== 'group' || !Array.isArray(reg.participants)) return [];
  return reg.participants.reduce((rows, participant, index) => {
    const studentName = String(participant?.name || '').trim();
    if (!studentName) return rows;
    rows.push([
      reg.registeredAt,                                                   // A 신청일시
      reg.regId,                                                          // B 신청ID (요약 행과 매칭용)
      reg.campId,                                                         // C 캠프ID
      reg.name || '',                                                     // D 단체/담당자명
      index + 1,                                                          // E 순번
      studentName,                                                       // F 학생이름
      participant.gender === 'male' ? '남' : participant.gender === 'female' ? '여' : '', // G 성별
      reg.church || '',                                                  // H 교회/단체
      reg.phone || '',                                                    // I 담당자 연락처
    ]);
    return rows;
  }, []);
}

async function syncToSheet(env, reg) {
  if (!env.GOOGLE_SERVICE_ACCOUNT_JSON || !env.GOOGLE_SHEET_ID) return;

  // 1) 요약 행 (신청 1건 = 1행) — 기존 '시트1' 그대로. 실패해도 명단 저장에 영향 없도록 격리.
  try {
    await appendRow({
      serviceAccountJson: env.GOOGLE_SERVICE_ACCOUNT_JSON,
      sheetId: env.GOOGLE_SHEET_ID,
      range: '시트1!A:R',
      row: regToSheetRow(reg),
    });
  } catch (e) {
    console.error('sheets summary sync failed:', e);
  }

  // 2) 단체 참가 학생 명단 — 학생 1명당 1행으로 '참가자명단' 탭에 저장 (없으면 자동 생성).
  try {
    const rosterRows = groupRosterRows(reg);
    if (rosterRows.length) {
      await appendRowsToTab({
        serviceAccountJson: env.GOOGLE_SERVICE_ACCOUNT_JSON,
        sheetId: env.GOOGLE_SHEET_ID,
        tabTitle: ROSTER_TAB,
        range: ROSTER_RANGE,
        headers: ROSTER_HEADERS,
        rows: rosterRows,
      });
    }
  } catch (e) {
    console.error('sheets roster sync failed:', e);
  }
}

// ── 메인 핸들러 ───────────────────────────────────────────────────────────────

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const data = await request.json();
    const {
      registrationType = 'individual',
      campId,
      name, phone, email,
      grade, church, school, emergency,
      gender, birthDate,
      maleCount, femaleCount,
      groupCount, participants,
      participantDetailsDeferred,
      refundBank, refundAccount, refundHolder,
      payOnSite,
      mediaConsent,
      sensitiveConsent,
      referralSource,
      scholarshipDiscounts: scholarshipDiscountsInput,
      scholarshipDiscountDetails: scholarshipDiscountDetailsInput,
      notes,
    } = data;
    let scholarshipDiscounts = scholarshipDiscountsInput;
    let scholarshipDiscountDetails = scholarshipDiscountDetailsInput;
    // 연합캠프는 장학금이 없다 — 참가비 할인은 접수 시각으로만 정한다(unityCampQuote)
    const unityCamp = usesUnityCampPolicy(campId);
    if (unityCamp) { scholarshipDiscounts = {}; scholarshipDiscountDetails = {}; }

    // campId 는 문자열만 받는다(배열 등을 보내 캠프별 정책 검사를 피하지 못하게)
    if (typeof campId !== 'string' || !campId || !name?.trim() || !phone?.trim()) {
      return Response.json({ error: '필수 항목을 모두 입력해주세요.' }, { status: 400, headers: CORS });
    }
    // 신청 유형은 개인 · 단체 둘뿐이다 — 다른 값은 개인으로 저장되면서 성별 · 생년월일 · 성별 정원 검사를 건너뛰므로 받지 않는다
    if (registrationType !== 'individual' && registrationType !== 'group') {
      return Response.json({ error: '신청 유형(개인 · 단체)을 다시 선택해 주세요.', code: 'bad-registration-type' }, { status: 400, headers: CORS });
    }
    // 정원은 서버가 캠프 일정(camp_schedules)에서 정한다 — 요청 본문의 capacity 는 쓰지 않는다(lib/campCapacity.js)
    const capacityLookup = await campCapacityFor(env, request, campId);
    if (!capacityLookup.ok) {
      return capacityLookup.reason === 'unknown-camp'
        ? Response.json({ error: '신청할 수 없는 캠프입니다. 캠프 일정을 다시 확인해 주세요.', code: 'unknown-camp' }, { status: 400, headers: CORS })
        : Response.json({ error: '잠시 후 다시 시도해 주세요.', code: 'capacity-unavailable' }, { status: 503, headers: CORS });
    }
    const campCapacity = capacityLookup.capacity;
    const refundBankNorm = String(refundBank ?? '').trim();
    const refundAccountNorm = String(refundAccount ?? '').trim();
    const refundHolderNorm = String(refundHolder ?? '').trim();
    // 현금·현장 결제를 고르면 환불 계좌 없이도 신청할 수 있다(해외 거주자 등 한국 계좌가 없는 경우).
    const payOnSiteNorm = payOnSite === true;
    if (!payOnSiteNorm && (!refundBankNorm || !refundAccountNorm || !refundHolderNorm)) {
      return Response.json({ error: '환불을 위한 은행명, 계좌번호, 예금주를 모두 입력해주세요.' }, { status: 400, headers: CORS });
    }

    if (mediaConsent !== 'yes' && mediaConsent !== 'no') {
      return Response.json({ error: '사진·영상 공유 동의 여부를 선택해주세요.' }, { status: 400, headers: CORS });
    }

    const emailNorm = String(email ?? '').trim().toLowerCase();

    // 개인 신청의 '특이사항'은 건강 상태 · 알레르기 · 복용약을 적으라고 안내하는 칸이라 민감정보다 — 글을 적었으면 별도 동의가 있어야 한다.
    // (개인정보 동의와 따로 받는다. 칸을 비우면 동의는 필요 없다.)
    const sensitiveNotes = registrationType === 'individual' && !!String(notes ?? '').trim();   // 개인 신청만(신청 유형은 위에서 개인 · 단체로 걸렀다)
    if (sensitiveNotes && sensitiveConsent !== true) {
      return Response.json({ error: '특이사항에 적은 내용(건강·알레르기·복용약 등)의 수집·이용에 별도로 동의해 주세요. 화면을 새로고침하면 동의 칸이 보입니다. 동의하지 않으시면 특이사항 칸을 비워 주세요.', code: 'sensitive-consent-required' }, { status: 400, headers: CORS });
    }

    if (registrationType === 'individual') {
      const birthCheck = birthYearCheck(campId, birthDate);
      if (!birthCheck.ok) {
        const range = birthCheck.range;
        const msg = birthCheck.reason === 'out-of-range'
          ? `이 캠프의 지원 연령(${range.min}년생 ~ ${range.max}년생)에 해당하지 않습니다. 문의를 남겨 주세요.`
          : '생년월일을 정확히 입력해 주세요.';
        return Response.json({ error: msg, code: birthCheck.reason === 'out-of-range' ? 'age-out-of-range' : 'birth-required' }, { status: 400, headers: CORS });
      }
      if (!gender || !['male', 'female'].includes(gender)) {
        return Response.json({ error: '성별을 선택해주세요.' }, { status: 400, headers: CORS });
      }
    }

    let spotsNeeded, spotsM, spotsF;
    let normalizedParticipants = [];
    let deferParticipantDetails = false;
    if (registrationType === 'group') {
      const isUnionDefer = isUnionGroupCamp(campId);
      const requestedGroupCount = parseInt(groupCount, 10) || 0;
      // 연합캠프는 항상 명단 추후 제출 가능, 그 외 캠프는 신청자가 '추후 제출'을 명시적으로 체크한 경우에만 허용한다.
      const shouldDeferParticipantDetails = isUnionDefer
        ? (!Array.isArray(participants) || participants.length === 0 || participantDetailsDeferred)
        : (participantDetailsDeferred === true && campId !== WINTER_CAMP_POLICY.campId);

      if (shouldDeferParticipantDetails) {
        deferParticipantDetails = true;
        if (requestedGroupCount < 2) {
          return Response.json({ error: '단체 신청은 2명 이상이어야 합니다.' }, { status: 400, headers: CORS });
        }
        spotsNeeded = requestedGroupCount;
        spotsM = Math.max(parseInt(maleCount, 10) || 0, 0);
        spotsF = Math.max(parseInt(femaleCount, 10) || 0, 0);
      } else {
        if (!Array.isArray(participants)) {
          return Response.json({ error: '참가 학생 명단을 입력해주세요.' }, { status: 400, headers: CORS });
        }
        const perCamperScholarships = campId === WINTER_CAMP_POLICY.campId;
        normalizedParticipants = participants.map(participant => ({
          name: String(participant?.name || '').trim(),
          gender: participant?.gender,
          birthDate: /^\d{4}-\d{2}-\d{2}$/.test(String(participant?.birthDate || '').trim()) ? String(participant.birthDate).trim() : '',
          ...(perCamperScholarships ? {
            scholarships: Array.isArray(participant?.scholarships) ? participant.scholarships.map(String) : [],
            ...(participant?.siblingName ? { siblingName: String(participant.siblingName).trim().slice(0, 100) } : {}),
          } : {}),
        }));
        if (normalizedParticipants.some(participant => !participant.name || !['male', 'female'].includes(participant.gender))) {
          return Response.json({ error: '모든 참가 학생의 이름과 성별을 입력해주세요.' }, { status: 400, headers: CORS });
        }
        // 지원 연령이 정해진 캠프는 학생마다 생년월일이 연령 범위 안이어야 한다.
        for (let i = 0; i < normalizedParticipants.length; i++) {
          const check = birthYearCheck(campId, normalizedParticipants[i].birthDate);
          if (check.ok) continue;
          const range = check.range;
          const msg = check.reason === 'out-of-range'
            ? `학생 ${i + 1}의 출생연도가 이 캠프의 지원 연령(${range.min}년생 ~ ${range.max}년생)에 해당하지 않습니다. 문의를 남겨 주세요.`
            : `학생 ${i + 1}의 생년월일을 정확히 입력해 주세요.`;
          return Response.json({ error: msg, code: check.reason === 'out-of-range' ? 'age-out-of-range' : 'birth-required' }, { status: 400, headers: CORS });
        }
        spotsNeeded = normalizedParticipants.length;
        spotsM = normalizedParticipants.filter(participant => participant.gender === 'male').length;
        spotsF = normalizedParticipants.filter(participant => participant.gender === 'female').length;
        if (spotsNeeded < 2) {
          return Response.json({ error: '단체 신청은 2명 이상이어야 합니다.' }, { status: 400, headers: CORS });
        }
      }
    } else {
      spotsNeeded = 1;
      spotsM = gender === 'male' ? 1 : 0;
      spotsF = gender === 'female' ? 1 : 0;
    }

    // 참가자 명단을 추후 제출하는 단체 신청은 이름이 아직 입력되지 않았으므로
    // 정원 카운터에는 0명으로 반영한다 (관리자가 이후 이름을 입력할 때마다
    // functions/api/admin/registrations.js 에서 실제 인원만큼 다시 계산됨).
    const spotsForCapacity  = deferParticipantDetails ? 0 : spotsNeeded;
    const spotsMForCapacity = deferParticipantDetails ? 0 : spotsM;
    const spotsFForCapacity = deferParticipantDetails ? 0 : spotsF;
    // 연합캠프(countsOnSubmit)는 신청이 들어오자마자 적어 낸 인원을 센다(functions/lib/campHeadcount.js).
    // 교회를 인원 때문에 돌려보내지는 않는다: 예비 자리가 남아 있으면 받고, 다 들어가지 못하는 교회는 예비로 받는다.
    const headcountCamp = countsOnSubmit(campId);

    // 한 학부모가 같은 이메일로 자녀 여럿을 신청할 수 있으므로 이메일만으로는 막지 않는다.
    // 개인 신청은 이름과 전화번호가 모두 같을 때만 중복으로 본다.
    const dupeKey = personDupeKey(campId, { registrationType, name, phone });
    if (dupeKey && await env.CAMP_KV.get(dupeKey)) {
      return Response.json({ error: '같은 이름과 전화번호로 이미 신청되어 있습니다. 수정이 필요하면 문의해 주세요.' }, { status: 409, headers: CORS });
    }

    // 정원 및 예비 인원 체크 (campCapacity 는 위에서 캠프 일정으로 정했다)
    const subKey  = `camp:${campId}:submissions`;
    const subKeyM = `camp:${campId}:submissions:male`;
    const subKeyF = `camp:${campId}:submissions:female`;
    const currentSubs = parseInt(await env.CAMP_KV.get(subKey) || '0');

    if (registrationType === 'group' && !deferParticipantDetails && !headcountCamp && currentSubs + spotsForCapacity > campCapacity) {
      const remaining = Math.max(0, campCapacity - currentSubs);
      return Response.json({
        error: `현재 잔여 정원은 ${remaining}명입니다. 참여 인원을 줄여주세요.`,
      }, { status: 409, headers: CORS });
    }

    // 명단 추후 제출 단체는 0명으로 세므로, 정원과 예비가 이미 모두 찼으면 따로 마감 처리한다(0명이라 위 셈을 늘 통과하던 문제)
    const waitlistFull = currentSubs >= campCapacity + WAITLIST_SIZE;
    if ((!headcountCamp && currentSubs + spotsForCapacity > campCapacity + WAITLIST_SIZE) || ((deferParticipantDetails || headcountCamp) && waitlistFull)) {
      return Response.json({
        error: '신청이 마감되었습니다. 정원과 예비 인원이 모두 찼습니다.',
      }, { status: 409, headers: CORS });
    }

    // 성별 정원이 있는 캠프: 남·여를 따로 세어 정원이 차면 그 성별은 예비로, 예비까지 차면 그 성별은 마감
    const genderCap = GENDER_CAPACITY[campId];
    const curSubsMale = genderCap ? (parseInt(await env.CAMP_KV.get(subKeyM) || '0')) : 0;
    const curSubsFemale = genderCap ? (parseInt(await env.CAMP_KV.get(subKeyF) || '0')) : 0;
    if (genderCap) {
      const maleOver = spotsMForCapacity > 0 && curSubsMale + spotsMForCapacity > genderCap.male + genderCap.waitlist;
      const femaleOver = spotsFForCapacity > 0 && curSubsFemale + spotsFForCapacity > genderCap.female + genderCap.waitlist;
      if (maleOver || femaleOver) {
        return Response.json({
          error: `${maleOver ? '남학생' : '여학생'} 정원과 예비 인원이 모두 찼습니다. 문의를 남겨 주세요.`,
          code: maleOver ? 'male-full' : 'female-full',
        }, { status: 409, headers: CORS });
      }
      if (registrationType === 'group') {
        const maleLeft = Math.max(0, genderCap.male - curSubsMale), femaleLeft = Math.max(0, genderCap.female - curSubsFemale);
        if (spotsMForCapacity > maleLeft || spotsFForCapacity > femaleLeft) {
          return Response.json({
            error: `단체 신청은 정원 안에서만 가능합니다. 현재 잔여 정원은 남학생 ${maleLeft}명, 여학생 ${femaleLeft}명입니다.`,
            code: 'group-over-gender-capacity',
          }, { status: 409, headers: CORS });
        }
      }
    }
    const isWaitlist = headcountCamp ? currentSubs + spotsNeeded > campCapacity
      : genderCap
      ? ((spotsMForCapacity > 0 && curSubsMale >= genderCap.male) || (spotsFForCapacity > 0 && curSubsFemale >= genderCap.female))
      : currentSubs >= campCapacity;
    // 예비 번호: 인원으로 센 자리 순번. 단, 이미 준 번호는 다시 주지 않는다 — 명단 추후 제출 단체는 0명으로 세서
    // 인원 순번이 그대로라 다음 신청자가 같은 번호를 받았다. 마지막으로 준 번호를 캠프(성별 정원 캠프는 성별)마다 남겨 둔다.
    const waitlistLastKey = !isWaitlist ? null
      : `camp:${campId}:waitlist:last` + (genderCap ? (spotsMForCapacity > 0 ? ':male' : ':female') : '');
    const lastWaitlistNumber = waitlistLastKey ? (parseInt(await env.CAMP_KV.get(waitlistLastKey) || '0', 10) || 0) : 0;
    // 연합캠프는 인원으로 세면 번호가 크게 뛰므로 예비로 받은 순서대로 번호를 준다
    const waitlistNumber = !isWaitlist ? null
      : headcountCamp ? lastWaitlistNumber + 1
      : Math.max(lastWaitlistNumber + 1, genderCap
        ? (spotsMForCapacity > 0 ? curSubsMale - genderCap.male + 1 : curSubsFemale - genderCap.female + 1)
        : (currentSubs - campCapacity + 1));

    const windowState = registrationState(campId);
    if (windowState.state !== 'none' && windowState.state !== 'open') {
      return Response.json({ error: windowState.state === 'before' ? '아직 신청이 시작되지 않았습니다. 신청은 안내된 시작 시각부터 가능합니다.' : '지금은 신청 기간이 아닙니다. 다음 신청 일정을 확인해 주세요.' }, { status: 403, headers: CORS });
    }
    const regId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let winterQuote;
    if (usesWinterCampPolicy(campId)) {
      try {
        const perCamper = registrationType === 'group' && campId === WINTER_CAMP_POLICY.campId;
        if (perCamper) {
          // 학생별 선택이 기준이다. 각 학생은 베스트 캠퍼를 제외하고 최대 2개.
          scholarshipDiscounts = winterCamperScholarships(normalizedParticipants);
          const siblingMissing = normalizedParticipants.findIndex(p => p.scholarships.includes('sibling') && !p.siblingName);
          if (siblingMissing >= 0) throw new Error(`학생 ${siblingMissing + 1}의 함께 참여하는 친구·지인·가족 이름을 입력해주세요.`);
          const siblingNames = normalizedParticipants.map((p, i) => p.siblingName ? `학생${i + 1}: ${p.siblingName}` : '').filter(Boolean).join(', ');
          if (siblingNames) scholarshipDiscountDetails = { ...(scholarshipDiscountDetails || {}), sibling: { camperName: siblingNames, camp: '' } };
        }
        winterQuote = winterCampQuote(scholarshipDiscounts, spotsNeeded, Date.now(), { perCamper });
        if (winterQuote.scholarshipDiscounts.excellent_camper && scholarshipDiscountDetails?.bestCamperEligible !== true) {
          throw new Error('바로 지난 캠프의 Best Camper 수상자인지 확인해주세요. 그 이전 캠프 수상자는 제외됩니다.');
        }
      } catch (error) {
        return Response.json({ error: error.message }, { status: 400, headers: CORS });
      }
    }
    const normalizedScholarshipDiscounts = normalizeScholarshipDiscounts(
      scholarshipDiscounts,
      registrationType === 'group' ? spotsNeeded : 1
    );
    const normalizedScholarshipDiscountAmount = scholarshipDiscountAmount(normalizedScholarshipDiscounts);
    const scholarshipText = scholarshipDiscountText(normalizedScholarshipDiscounts);
    const normalizedScholarshipDetailsResult = normalizeScholarshipDiscountDetails(
      scholarshipDiscountDetails,
      normalizedScholarshipDiscounts,
      { campOptional: usesWinterCampPolicy(campId) }
    );
    if (normalizedScholarshipDetailsResult.error) {
      return Response.json({ error: normalizedScholarshipDetailsResult.error }, { status: 400, headers: CORS });
    }
    const normalizedScholarshipDiscountDetails = normalizedScholarshipDetailsResult.value;
    const scholarshipDetailText = scholarshipDiscountDetailText(normalizedScholarshipDiscountDetails);
    const campFeeBase = CAMP_BASE_FEE * spotsNeeded;
    const campFeeFinal = Math.max(0, campFeeBase - normalizedScholarshipDiscountAmount);

    const reg = registrationType === 'group'
      ? {
          regId, campId,
          registrationType: 'group',
          name: name.trim(), phone: normalizePhone(phone), email: emailNorm,
          maleCount: spotsM, femaleCount: spotsF, groupCount: spotsNeeded,
          participants: normalizedParticipants,
          participantDetailsDeferred: deferParticipantDetails,
          mediaConsent,
          refundBank: refundBankNorm,
          refundAccount: refundAccountNorm,
          refundHolder: refundHolderNorm,
          payOnSite: payOnSiteNorm,
          referralSource: String(referralSource ?? '').trim().slice(0, 120),
          scholarshipDiscounts: normalizedScholarshipDiscounts,
          scholarshipDiscountDetails: normalizedScholarshipDiscountDetails,
          scholarshipDiscountText: scholarshipText,
          scholarshipDiscountDetailText: scholarshipDetailText,
          scholarshipDiscountAmount: normalizedScholarshipDiscountAmount,
          campFeeBase,
          campFeeFinal,
          church: church?.trim() || '',
          notes: notes?.trim() || '',
          registeredAt: new Date().toISOString(),
          confirmed: false,
          confirmedAt: null,
          isWaitlist, waitlistNumber,
        }
      : {
          regId, campId,
          registrationType: 'individual',
          name: name.trim(), phone: normalizePhone(phone), email: emailNorm,
          grade, gender,
          ...(birthDate ? { birthDate: String(birthDate).trim() } : {}),
          church: church?.trim() || '',
          school: school?.trim() || '',
          referralSource: String(referralSource ?? '').trim().slice(0, 120),
          emergency: emergency?.trim() || '',
          mediaConsent,
          refundBank: refundBankNorm,
          refundAccount: refundAccountNorm,
          refundHolder: refundHolderNorm,
          payOnSite: payOnSiteNorm,
          scholarshipDiscounts: normalizedScholarshipDiscounts,
          scholarshipDiscountDetails: normalizedScholarshipDiscountDetails,
          scholarshipDiscountText: scholarshipText,
          scholarshipDiscountDetailText: scholarshipDetailText,
          scholarshipDiscountAmount: normalizedScholarshipDiscountAmount,
          campFeeBase,
          campFeeFinal,
          notes: notes?.trim() || '',
          ...(sensitiveNotes ? { sensitiveConsent: true, sensitiveConsentAt: new Date().toISOString() } : {}),
          registeredAt: new Date().toISOString(),
          confirmed: false,
          confirmedAt: null,
          isWaitlist, waitlistNumber,
        };

    if (winterQuote) {
      Object.assign(reg, winterQuote);
      reg.scholarshipDiscountDetails.bestCamperEligible = scholarshipDiscountDetails?.bestCamperEligible === true;
    }
    const unityQuote = unityCamp ? unityCampQuote(spotsNeeded) : null;
    if (unityQuote) Object.assign(reg, unityQuote);

    // submissions 카운터 증가 (신청 접수 즉시)
    const [curSubsM, curSubsF] = await Promise.all([
      env.CAMP_KV.get(subKeyM).then(v => parseInt(v || '0')),
      env.CAMP_KV.get(subKeyF).then(v => parseInt(v || '0')),
    ]);
    await Promise.all([
      env.CAMP_KV.put(`camp:${campId}:reg:${regId}`, JSON.stringify(reg)),
      dupeKey ? env.CAMP_KV.put(dupeKey, regId) : Promise.resolve(),
      env.CAMP_KV.put(subKey, String(currentSubs + spotsForCapacity)),
      spotsMForCapacity > 0 ? env.CAMP_KV.put(subKeyM, String(curSubsM + spotsMForCapacity)) : Promise.resolve(),
      spotsFForCapacity > 0 ? env.CAMP_KV.put(subKeyF, String(curSubsF + spotsFForCapacity)) : Promise.resolve(),
      waitlistLastKey ? env.CAMP_KV.put(waitlistLastKey, String(waitlistNumber)) : Promise.resolve(),
    ]);

    // 연합캠프: 신청이 들어오자마자 인원(교회가 적어 낸 인원)과 참여 교회 수를 다시 센다 — 응답 전에 끝내서
    // 신청 직후 카드를 다시 불러오면 바로 늘어난 숫자가 보이게 한다(실패해도 신청은 그대로).
    if (countsOnSubmit(campId)) {
      await Promise.all([
        recountHeadcount(env, campId, { upsert: reg, floor: { total: currentSubs + spotsNeeded, male: curSubsM + spotsM, female: curSubsF + spotsF } }).catch(e => console.error('headcount recount failed:', e)),
        recountChurches(env, campId, { upsert: reg }).catch(e => console.error('church recount failed:', e)),
      ]);
    }

    // KV 저장 완료 후 이메일·시트·SMS는 백그라운드에서 실행 (응답 속도에 영향 없음)
    context.waitUntil(
      Promise.allSettled([
        // 교회 · 학교 · 메모 · 알게 된 경로(기타)를 한↔영 자동 번역해 기록에 붙인다(실패해도 신청은 그대로)
        attachFormTranslation(env, 'camp', `camp:${campId}:reg:${regId}`, reg),
        // 연합캠프는 참여 교회 수를 다시 센다(신청 카드의 '참여 교회' 표시) — 지금 정책 캠프는 위에서 이미 셌다
        countsOnSubmit(campId) ? Promise.resolve() : recountChurches(env, campId, { upsert: reg }).catch(e => console.error('church recount failed:', e)),
        sendRegistrationEmail(env, reg).catch(e => console.error('registration email failed:', e)),
        syncToSheet(env, reg).catch(e => console.error('sheets sync failed:', e)),
        notifyAdmin(env, reg).catch(e => console.error('admin notify failed:', e)),
        // 신청자에게 접수 안내(알림톡 → 실패 시 LMS). 예비 대기자는 예약금 안내 대상이 아니라 보내지 않는다.
        (reg.isWaitlist ? Promise.resolve(false) : sendApplicantNotice(env, reg, 'receipt')).catch(e => console.error('receipt notice failed:', e)),
      ])
    );

    const pricing = winterQuote || unityQuote;
    return Response.json({ success: true, pending: true, isWaitlist, waitlistNumber, ...(pricing ? { pricing } : {}) }, { headers: CORS });

  } catch (e) {
    console.error('register error:', e);
    return Response.json({ error: '서버 오류가 발생했습니다. 잠시 후 다시 시도해주세요.' }, { status: 500, headers: CORS });
  }
}

export async function onRequestOptions() {
  return new Response(null, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
}
