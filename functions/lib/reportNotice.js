/**
 * 선교보고 카카오톡 채널 발송 도우미 — 보낼 문구를 만들고, 카카오가 홍보 메시지를 막는 밤 시간을 판단한다.
 * 페이지(src/pages/portal/report-notice)는 빌드할 때 이 함수로 문구를 만들고, API(functions/api/portal/report-notice.js)는 밤 시간 판단에 쓴다.
 *
 * 카카오톡 채널 관리자센터의 「기본 텍스트형」 메시지에 맞춘다: 이미지를 붙이면 본문 300자까지, 버튼 2개까지.
 * 솔라피 API로는 '채널 친구 전체'에게 번호 없이 보낼 수 없어서(2026년 브랜드 메시지는 전화번호로만 발송),
 * 사람이 관리자센터에 붙여 넣어 보낸다.
 */

export const SITE = 'https://wolko.org';
export const BODY_LIMIT = 300;            // 이미지 붙인 기본 텍스트형 본문 한도
export const BUTTON_LABEL = '선교보고 읽기';
export const KAKAO_ADMIN_URL = 'https://center-pf.kakao.com/';

/** 기사 주소 — /mission-report/<분기>/ */
export function reportUrl(slug) {
  return `${SITE}/mission-report/${encodeURIComponent(String(slug || ''))}/`;
}

/** 이미지 주소의 ?v= 같은 꼬리를 떼지 않고 절대 주소로 바꾼다 */
export function absoluteUrl(path) {
  const p = String(path || '');
  if (!p) return '';
  if (/^https?:\/\//.test(p)) return p;
  return SITE + (p.startsWith('/') ? p : '/' + p);
}

const clean = s => String(s || '').replace(/\s+/g, ' ').trim();

/** 글자 수는 카카오처럼 한 글자(코드포인트)씩 센다 */
export const charCount = s => Array.from(String(s || '')).length;

function cut(s, max) {
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  if (max <= 1) return chars.slice(0, Math.max(0, max)).join('');
  return chars.slice(0, max - 1).join('').replace(/[\s,.·]+$/, '') + '…';
}

/**
 * 보낼 문구를 만든다.
 * @param {{slug:string, issue?:string, title?:string, summary?:string}} r - report_articles/<분기>/ko.md 의 앞머리 값
 * @returns {{text:string, url:string, buttonLabel:string, length:number}}
 *   text 맨 끝에 기사 주소가 들어가 있다(버튼 없이 보내도 눌러서 열 수 있게). 한도를 넘으면 요약부터 줄인다.
 */
export function buildReportNotice(r) {
  const url = reportUrl(r.slug);
  const issue = cut(clean(r.issue), 40);   // 호 이름이 아주 길어도 첫 줄이 한도를 다 먹지 않게
  const title = clean(r.title);
  const head = `[월코 선교보고] ${issue ? issue + ' 소식이' : '새 선교보고가'} 올라왔어요.`;
  const tail = `기도와 후원으로 함께해 주셔서 감사합니다.\n\n읽기: ${url}`;
  const parts = [head];
  if (title) parts.push(title);
  const fixed = parts.join('\n\n') + '\n\n' + '\n\n' + tail;
  let summary = clean(r.summary);
  const room = BODY_LIMIT - charCount(fixed);
  if (summary && room < 20) summary = '';      // 요약을 거의 못 넣을 만큼 좁으면 빼 버린다
  else if (summary) summary = cut(summary, room);
  if (summary) parts.push(summary);
  parts.push(tail);
  let text = parts.join('\n\n');
  // 제목이 아주 길어 그래도 넘치면 제목을 줄인다(주소는 절대 자르지 않는다)
  if (charCount(text) > BODY_LIMIT && title) {
    const over = charCount(text) - BODY_LIMIT;
    parts[1] = cut(title, Math.max(10, charCount(title) - over));
    text = parts.join('\n\n');
  }
  return { text, url, buttonLabel: BUTTON_LABEL, length: charCount(text) };
}

/**
 * 카카오가 채널 홍보 메시지를 보내지 않는 밤 시간인가 — 한국 시간 20:50 ~ 다음 날 08:00.
 * (정보통신망법은 21시~8시 광고 전송에 따로 동의를 받게 하고, 카카오는 20시 50분에 발송을 닫는다)
 */
export function isKakaoQuietHours(now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 3600000);
  const minutes = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  return minutes >= 20 * 60 + 50 || minutes < 8 * 60;
}

/** 발송 기록 KV 키 — 분기 이름은 2026-q4 처럼만 받는다 */
export const SLUG_RE = /^\d{4}-q[1-4]$/;
export const sentKey = slug => `report-notice:sent:${slug}`;
