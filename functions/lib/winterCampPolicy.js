export const WINTER_CAMP_POLICY = {
  campId: '2027-wolko-winter',
  campIds: ['2027-wolko-winter'],
  version: 'winter-2027-v1',
  fee: 550000,
  deposit: 50000,
  earlyBirdUntil: '2026-11-04T23:59:59.999+09:00',
  discounts: {
    early_bird: { amount: 50000, ko: 'Early Bird · 1차 신청기간(10월 15일 – 11월 4일)에만 적용', en: 'Early Bird · Round 1 only (Oct 15 – Nov 4)' },
    sibling: { amount: 50000, ko: '친구 · 지인 · 가족과 함께 참여', en: 'Joining with a friend or family member' },
    james_memory: { amount: 0, reward: 100000, ko: '야고보서 1–5장 전체 암송', en: 'Memorize James 1–5', note_ko: '성경 암송 테스트 통과시 10만원 환급 또는 10만원 상당 선물', note_en: 'Pass the Bible memorization test and get KRW 100,000 back (or a gift worth the same!)' },
    excellent_camper: { amount: 200000, ko: '베스트 캠퍼', en: 'Best Camper', note_ko: '바로 직전 캠프의 베스트 캠퍼만 해당됩니다.', note_en: 'Just for the Best Camper of the camp right before this one.' },
  },
};

/**
 * 신청자 알림톡/문자에 쓰는 캠프 정보. 캠프 일정 데이터는 빌드 때만 쓰이고 서버에서는 읽지 못하므로, 접수 알림톡처럼
 * 서버가 직접 보내는 안내에 필요한 값만 여기에 둔다. 해마다 얼리버드 잔금 기한(balanceDueEarlyBird)만 바꾸면 된다.
 */
export const APPLICANT_NOTICE_INFO = {
  '2027-wolko-winter': {
    titleKo: '2027 겨울 월코 영어 캠프',
    dateKo: '2027년 1월 11일(월) – 16일(토)',
    locationKo: '경기도 평택시 경기대로 1407, 2층 월코센터',
    balanceDueEarlyBird: '2026-11-17',
  },
};

/**
 * 신청창(접수 가능 시간) — 캠프별로 열리는 구간. 구간 밖에는 신청 버튼을 숨기고 서버도 접수하지 않는다. 시각은 모두 한국 시간.
 * to 가 null 이면 캠프 시작 전 또는 접수 마감(정원 · 캠프 상태)까지 계속 열려 있다.
 * 2027 겨울 월코 영어캠프: 1차(얼리버드) 10/15 오전 10시 – 11/4, 공백 기간(11/5 – 11/17)은 닫고, 2차(일반) 11/18 오전 10시부터.
 */
export const REGISTRATION_WINDOWS = {
  '2027-wolko-winter': [
    { round: 1, from: '2026-10-15T10:00:00+09:00', to: '2026-11-04T23:59:59.999+09:00' },
    { round: 2, from: '2026-11-18T10:00:00+09:00', to: null },
  ],
  // 2026 제주 캠퍼스데이: 접수 중이다가 10월 21일 오후 2시에 마감 (외부 신청서이므로 버튼만 닫는다)
  '2026-jeju-campus-day': [
    { round: 1, from: null, to: '2026-10-21T14:00:00+09:00' },
  ],
  // 2027 겨울 연합캠프: 12월 23일에 닫았다가 2027-01-01 사용자 요청으로 다시 연다. 1월 22일(금) 밤까지 받는다
  // (1월 23일 교역자·교사 구원 상담 교육이 필수라 그 전날까지). 이 시각이 지나면 서버가 새 신청을 받지 않고 카드도 '마감'으로 바뀐다.
  // 카드를 닫을 때는 캠프 일정의 status 를 'closed' 로 바꾸고(서버는 status 를 보지 않는다) 이 줄도 함께 바꾼다.
  '2027-unity-winter': [
    { round: 1, from: null, to: '2027-01-22T23:59:59+09:00' },
  ],
};

/**
 * 개인 신청 지원 연령(출생연도 기준, 양 끝 포함). 범위가 있는 캠프는 생년월일을 받아 범위 밖이면 신청을 막고 문의로 안내한다.
 * 2027 겨울 월코 영어캠프: 예비 초6(2015년생) – 예비 고1(2011년생).
 */
export const BIRTH_YEAR_RANGES = {
  '2027-wolko-winter': { min: 2011, max: 2015 },
};

/**
 * 성별 정원(남·여 따로) — 확정 정원과 예비 인원을 성별마다 따로 센다.
 * 2027 겨울 월코 영어캠프: 남 25 + 여 25 (전체 50), 예비는 남 5 + 여 5.
 * 정원이 차면 그 성별의 다음 신청은 예비로 접수되고, 예비까지 차면 그 성별 접수가 마감된다. 예비 순위는 예약금 확인 순서로 관리한다(관리자 화면).
 */
export const GENDER_CAPACITY = {
  '2027-wolko-winter': { male: 25, female: 25, waitlist: 5 },
};

/** 생년월일(YYYY-MM-DD) 검사: { ok, reason: 'none'|'missing'|'invalid'|'out-of-range', range } */
export function birthYearCheck(campId, birthDate) {
  const range = BIRTH_YEAR_RANGES[campId];
  if (!range) return { ok: true, reason: 'none', range: null };
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(birthDate || '').trim());
  if (!m) return { ok: false, reason: birthDate ? 'invalid' : 'missing', range };
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const real = new Date(Date.UTC(year, month - 1, day));
  if (real.getUTCFullYear() !== year || real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day) return { ok: false, reason: 'invalid', range };
  if (year < range.min || year > range.max) return { ok: false, reason: 'out-of-range', range };
  return { ok: true, reason: 'ok', range };
}

/** 지금 접수 상태: { state: 'none'|'open'|'before'|'gap', nextOpenAt } — none 은 신청창이 따로 없는 캠프 */
export function registrationState(campId, now = Date.now()) {
  const windows = REGISTRATION_WINDOWS[campId];
  if (!windows) return { state: 'none', nextOpenAt: null };
  const times = windows.map(w => ({ from: w.from ? Date.parse(w.from) : -Infinity, to: w.to ? Date.parse(w.to) : Infinity }));
  if (times.some(w => now >= w.from && now <= w.to)) return { state: 'open', nextOpenAt: null };
  const next = times.filter(w => w.from > now).sort((a, b) => a.from - b.from)[0];
  if (!next) return { state: 'gap', nextOpenAt: null };
  return { state: now < times[0].from ? 'before' : 'gap', nextOpenAt: new Date(next.from).toISOString() };
}

export function usesWinterCampPolicy(campId) {
  return WINTER_CAMP_POLICY.campIds.includes(campId);
}

/**
 * 2027 겨울 월코·교회 연합 캠프(공문 기준): 1인 90,000원(지도교사 포함), 12월 15일 전 등록 시 1인 10,000원 할인, 예약금 없음.
 * 장학금은 없고, 교회가 단체로 신청하면 담당자가 개별 연락해 참가비 납부를 안내한다.
 */
export const UNITY_CAMP_POLICY = {
  campIds: ['2027-unity-winter'],
  version: 'unity-winter-2027-v1',
  fee: 90000,
  deposit: 0,
  earlyDiscount: 10000,
  earlyUntil: '2026-12-14T23:59:59.999+09:00',
  earlyKo: '12월 15일 전 등록 할인',
  earlyEn: 'Registered before Dec 15',
  // 참여 교회가 이 수 이상 모여야 캠프를 진행한다(기한까지). 캠프 신청 카드에 '참여 교회 n / 3'과 안내를 보여 준다
  minChurches: 3,
  minChurchesBy: '2026-12-18',
  minChurchesByKo: '12월 18일',
  minChurchesByEn: 'Dec 18',
  // 접수가 마감된 뒤 캠프 신청 카드의 단추 글자와 그 아래 안내
  closedKo: '캠프 신청이 마감되었습니다',
  closedEn: 'Camp registration is closed',
  closedNoteKo: '이미 신청하신 교회는 월코에서 곧 연락드리겠습니다.',
  closedNoteEn: 'If your church has already applied, WOLKO will contact you soon.',
};

export function usesUnityCampPolicy(campId) {
  return UNITY_CAMP_POLICY.campIds.includes(campId);
}

/**
 * 신청이 들어오자마자 인원을 세는 캠프(연합캠프). 교회가 적어 낸 인원(groupCount)을 학생 명단을 받기 전에도 바로 센다.
 * 예약금이 없어 '예약금 확인 뒤 반영' 기준으로는 숫자가 늘지 않기 때문. 지난 연합캠프(2026-inland-union)는 기록을 그대로 둔다.
 */
export function countsOnSubmit(campId) {
  return usesUnityCampPolicy(campId);
}

/** 교회 연합캠프는 교회 단체로만 받고, 학생 명단은 신청 뒤에 받는다. */
export function isUnionGroupCamp(campId) {
  return campId === '2026-inland-union' || usesUnityCampPolicy(campId);
}

/** 연합캠프 참가비 — 접수 시각이 12월 14일(한국 시간)까지면 인원마다 할인한다. 신청 기록에 그대로 덧붙인다. */
export function unityCampQuote(spots = 1, appliedAt = Date.now()) {
  const policy = UNITY_CAMP_POLICY;
  const count = Math.max(1, parseInt(spots, 10) || 1);
  const early = new Date(appliedAt).getTime() <= Date.parse(policy.earlyUntil);
  const discount = early ? policy.earlyDiscount * count : 0;
  return {
    scholarshipPolicyVersion: policy.version,
    scholarshipDiscounts: early ? { early_registration: count } : {},
    scholarshipDiscountAmount: discount,
    scholarshipDiscountText: early ? `${policy.earlyKo} ${count}명 (${discount.toLocaleString('ko-KR')}원 할인)` : '',
    campFeeBase: policy.fee * count,
    campFeeFinal: policy.fee * count - discount,
    depositAmount: 0,
  };
}

export function winterCampQuote(values, spots = 1, appliedAt = Date.now(), { perCamper = false } = {}) {
  const policy = WINTER_CAMP_POLICY;
  const counts = {};
  const entries = Array.isArray(values) ? values.map(key => [key, 1]) : Object.entries(values || {});
  for (const [key, value] of entries) {
    const count = Number(value);
    if (!Number.isInteger(count) || count < 0 || count > spots) throw new Error('장학금 적용 인원을 확인해주세요.');
    if (!count) continue;
    if (!Object.hasOwn(policy.discounts, key)) throw new Error('지원하지 않는 장학금 항목입니다.');
    counts[key] = count;
  }
  // perCamper: 단체 신청에서 학생마다 장학금을 고른 경우 — 두 개 제한은 학생별로 따로 검사한다(winterCamperScholarships).
  if (!perCamper && Object.keys(counts).filter(key => key !== 'excellent_camper').length > 2) throw new Error('장학금은 최대 두 항목만 선택할 수 있습니다.');
  if (counts.early_bird && (!Number.isFinite(new Date(appliedAt).getTime()) || new Date(appliedAt).getTime() > Date.parse(policy.earlyBirdUntil))) {
    throw new Error('Early Bird 신청 기한은 1차 신청기간(2026년 11월 4일)까지입니다.');
  }
  const discount = Object.entries(counts).reduce((sum, [key, count]) => sum + policy.discounts[key].amount * count, 0);
  return {
    scholarshipPolicyVersion: policy.version,
    scholarshipDiscounts: counts,
    scholarshipDiscountAmount: discount,
    scholarshipDiscountText: Object.entries(counts).map(([key, count]) => {
      const item = policy.discounts[key];
      const payment = item.reward ? '선차감 없음 · 종료 후 확인하여 지급' : `${(item.amount * count).toLocaleString('ko-KR')}원 할인`;
      return `${item.ko} ${count}명 (${payment})`;
    }).join(', '),
    scholarshipDeferredReward: (counts.james_memory || 0) * 100000,
    scholarshipDeferredRewardStatus: counts.james_memory ? 'pending_verification' : null,
    campFeeBase: policy.fee * spots,
    campFeeFinal: Math.max(0, policy.fee * spots - discount),
    depositAmount: policy.deposit * spots,
  };
}

/**
 * 단체 신청: 학생별 장학금 선택을 검사하고 항목별 인원수로 합산한다.
 * 각 캠퍼는 베스트 캠퍼를 제외하고 최대 2개까지 선택할 수 있다.
 * @param {Array<{scholarships?: string[]}>} participants
 * @returns {Record<string, number>} 항목별 적용 인원
 */
export function winterCamperScholarships(participants) {
  const counts = {};
  (participants || []).forEach((participant, index) => {
    const keys = Array.isArray(participant?.scholarships) ? participant.scholarships : [];
    const unique = [...new Set(keys)];
    if (unique.length !== keys.length) throw new Error(`학생 ${index + 1}: 같은 장학금을 중복해서 선택할 수 없습니다.`);
    for (const key of unique) {
      if (!Object.hasOwn(WINTER_CAMP_POLICY.discounts, key)) throw new Error('지원하지 않는 장학금 항목입니다.');
      counts[key] = (counts[key] || 0) + 1;
    }
    if (unique.filter(key => key !== 'excellent_camper').length > 2) {
      throw new Error(`학생 ${index + 1}: 장학금은 한 명당 최대 두 개까지 선택할 수 있습니다. (베스트 캠퍼는 별도)`);
    }
  });
  return counts;
}
