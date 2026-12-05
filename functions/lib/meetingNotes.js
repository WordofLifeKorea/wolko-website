/**
 * 모임 기록의 광고 · 기도제목 칸(notes) 나누기 — 첫 화면 공지 · 기도제목 반영(meetingSync.js)이 쓴다.
 * notes 형식: `## 소제목`(또는 `■ 소제목`), `- 항목`, `- [ ] 할 일`, `- [x] 한 일` (public/devotion-page.js 의 rich() 와 같다).
 *  - 소제목에 「기도」나 pray(대소문자 무관)가 들어가거나 감사제목(감사 나눔, Thanksgiving, Thanks, Gratitude 등)이면 기도제목 구역,
 *    나머지는 광고 구역(광고 · 일정 · 할 일 · 그 밖). 「추수감사절 식사」, Thanksgiving dinner 같은 행사 소제목은 광고로 둔다.
 *  - 소제목 없이 시작하는 줄은 「광고」(영어판은 Announcements) 구역.
 * public/devotion-page.js 도 같은 PRAYER_HEADING 규칙을 쓴다(tests/devotion-page.test.mjs 가 둘이 같은지 본다).
 */
export const PRAYER_HEADING = /기도|감사\s*(?:제목|나눔|한\s*(?:일|것)|할\s*일|거리)|^감사(?:\s*내용|함|해요)?\s*[:：]?$|pray|thank(?:s\b|ful|sgiving(?:\s*(?:items?|topics?|points?|notes?|list|sharing|subjects?))?\s*[:：]?\s*$)|gratitude|grateful/i;
const PLAIN_PRAYER = /기도|pray/i;   // 이 소제목만 있으면 첫 화면 기도제목에 소제목 줄을 넣지 않는다(prayerTextFromNotes)
/** 소제목 줄 — 「## 일정」, 「# 일정」, 「### 일정」, 붙여 넣은 「■ 일정」 (public/devotion-page.js 의 SUB_RE 와 같다) */
export const SUB_RE = /^\s*(?:#{1,3}|■)\s+(.+)$/;
const NOTICE_TITLE_MAX = 60, NOTICE_BODY_MAX = 600, PRAYER_TEXT_MAX = 600;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 구역 목록 — [{ heading, kind: 'notice'|'prayer', lines }]. 빈 줄은 버리고 줄이 없는 구역도 버린다.
 *  kinds: 원문에서 정한 구역 종류(순서대로) — 번역판은 구역 수가 같으면 소제목 대신 이것을 따른다(한/영 소제목 판정이 어긋나 번역이 엇갈리지 않게) */
export function splitSections(notes, lang = 'ko', kinds = null) {
  const out = [];
  let cur = { heading: lang === 'en' ? 'Announcements' : '광고', lines: [] };
  const push = () => { if (cur.lines.length) out.push({ ...cur, kind: PRAYER_HEADING.test(cur.heading) ? 'prayer' : 'notice' }); };
  for (const raw of String(notes ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\s+$/, '');   // 줄 앞 들여쓰기(항목 아래 번역 줄 · 하위 항목)는 남긴다
    const h = SUB_RE.exec(line);
    if (h) { push(); cur = { heading: h[1].trim(), lines: [] }; continue; }
    if (line.trim()) cur.lines.push(line);
  }
  push();
  return kinds && kinds.length === out.length ? out.map((x, i) => ({ ...x, kind: kinds[i] })) : out;
}

/** 원문의 구역 종류 목록 — 번역판 나누기(kinds)에 넘긴다 */
export const sectionKinds = (notes, lang = 'ko') => splitSections(notes, lang).map(s => s.kind);

export const hasNoticeZone = notes => splitSections(notes).some(s => s.kind === 'notice');

/** 할 일 표시를 글로 — `- [ ] x` → `☐ x`, `- [x] x` → `☑ x`, 나머지 줄은 그대로(들여쓰기 포함) */
const todoText = line => line.replace(/^(\s*)-\s*\[\s\]\s*/, '$1☐ ').replace(/^(\s*)-\s*\[[xX]\]\s*/, '$1☑ ');

/** 광고 구역 하나 = 공지 하나 { title, body } */
export function noticesFromNotes(notes, lang = 'ko', kinds = null) {
  return splitSections(notes, lang, kinds).filter(s => s.kind === 'notice').map(s => ({
    title: s.heading.slice(0, NOTICE_TITLE_MAX),
    body: s.lines.map(todoText).join('\n').slice(0, NOTICE_BODY_MAX),
  }));
}

/** 기도 구역(감사제목 포함)의 모든 항목을 「- 항목」 줄로 (없으면 ''). 들여 쓴 줄은 바로 위 항목에 딸린 줄로 그대로 둔다.
 *  구역이 둘 이상이거나 감사제목 구역이 있으면 구역마다 소제목 줄(예: 「감사제목」)을 앞에 넣는다.
 *  번역판은 원문의 kinds(구역 종류)와 heads(소제목 줄을 넣는지)를 넘겨 원문과 같은 모양으로 만든다 */
export const prayerHeads = (notes, lang = 'ko') => {
  const secs = splitSections(notes, lang).filter(s => s.kind === 'prayer');
  return secs.length > 1 || secs.some(s => !PLAIN_PRAYER.test(s.heading));
};
export function prayerTextFromNotes(notes, { lang = 'ko', kinds = null, heads = null } = {}) {
  const secs = splitSections(notes, lang, kinds).filter(s => s.kind === 'prayer');
  const withHeads = heads ?? (secs.length > 1 || secs.some(s => !PLAIN_PRAYER.test(s.heading)));
  return secs.flatMap(s => [...(withHeads ? [s.heading] : []), ...s.lines.map(l => (/^\s/.test(l) ? l : '- ' + l.replace(/^[-*•]\s*(\[[ xX]\]\s*)?/, '').trim()))])
    .join('\n').slice(0, PRAYER_TEXT_MAX);
}

/** 「12월 2일 스태프 모임 기도제목」 / 「Staff meeting prayer requests · Dec 2」 */
export function meetingPrayerTitle(date, lang = 'ko') {
  const m = Number(String(date).slice(5, 7)), d = Number(String(date).slice(8, 10));
  return lang === 'en' ? `Staff meeting prayer requests · ${MONTHS[m - 1] || ''} ${d}` : `${m}월 ${d}일 스태프 모임 기도제목`;
}
