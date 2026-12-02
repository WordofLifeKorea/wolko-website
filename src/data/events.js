// 월코 행사(이벤트 참석 신청) 목록 — /rsvp 페이지와 상단 · 바닥 메뉴가 함께 쓴다.
// 참석 신청이 열린(open: true) 행사가 하나도 없으면 메뉴에서 "이벤트 참석 신청" 줄을 숨긴다(/rsvp 주소는 그대로 열린다).
// 예정된 이벤트. 새 이벤트가 생기면 이 목록에 추가한다.
// invite: 카카오톡 등으로 공유하는 전용 초대장 페이지 경로. 이 목록 페이지에서는
// 카드만 간단히 보여주고, "참석 신청하기"를 누르면 이 경로로 이동한다.
export const events = [
  {
    id: 'thanksgiving-night',
    title_ko: '감사의 밤',
    title_en: 'Night of Thanksgiving',
    date_ko: '2026년 11월 26일(목) 오후 6시',
    date_en: 'Thursday, November 26, 2026 · 6:00 PM',
    theme_ko: '함께한 한 해를 돌아보며 감사를 나누는 저녁',
    theme_en: 'An evening to reflect and give thanks together',
    note_ko: '월코 사역에 참여하고 동참해 주신 분들께 감사를 전하는 자리입니다.',
    note_en: 'An evening to thank everyone who has taken part in and partnered with the ministry of WOLKO.',
    open: false,   // 2026-11-26 행사를 마쳐 참석 신청을 닫았다(2026-11-28)
    invite: '/rsvp/thanksgiving/',
  },
];

/** 참석 신청이 열린 행사가 있는지 — 메뉴에 "이벤트 참석 신청" 을 보일지 정한다 */
export const hasOpenEvent = events.some((e) => e.open);
