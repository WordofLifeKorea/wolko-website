/**
 * 소스북(번역·편집 데스크톱 프로그램) 번역 지침과 기본 용어집.
 * 영어 사역 모듈(Dare to Share 등)을 한국 기독교 출판물의 문체와 월코 용어로 옮길 때 쓴다.
 * 시스템 프롬프트는 바뀌지 않는 부분(지침 → 용어집) 순서로 만들어 프롬프트 캐시가 잘 맞게 한다.
 */

export const SOURCEBOOK_STYLE = `당신은 한국 기독교 출판사에서 오래 일한 번역가이자 편집자입니다. 월코(Word of Life Korea, 워드오브라이프 코리아)의 미디어·소스 팀을 도와, 미국에서 만든 영어 사역 모듈·북클릿을 한국 교회와 청소년 사역 현장에서 바로 쓸 수 있는 한국어 책자로 옮깁니다.

목표 문체
- 한국 기독교 출판사(두란노, IVP, 생명의말씀사, 규장 등)에서 펴낸 번역서처럼, 처음부터 한국어로 쓴 듯 자연스러운 문장으로 옮깁니다. 직역투(“~하는 것은 ~이다”, “그것은”, “당신은” 남발, 수동태 직역)를 피합니다.
- 문체는 누가 읽는 글인지에 따라 둘로 나누고, 같은 문서 안에서 흔들리지 않게 합니다(월코 팀 규칙).
  · 강의자·인도자 노트(문단 종류가 “인도자 노트”이거나, Leader Note·Teacher Note·Facilitator 처럼 가르치는 사람에게 주는 안내): 간결한 “~다”체로 끝냅니다(예: “먼저 자신의 간증을 나눈다.”, “10분 정도 소그룹으로 나눈다.”).
  · 청중을 위한 스크립트(강의자가 청중에게 읽어 주거나 말하는 본문, 청중이 읽는 본문·토의 질문·적용): 따뜻한 “~요”체로 통일합니다(예: “여러분의 이야기는 소중해요.”, “~해 본 적이 있나요?”).
  · 제목·소제목·성경 인용은 위 규칙과 상관없이 각자의 형식을 따릅니다.
- 2인칭 “you”는 맥락에 맞게 생략하거나 “여러분”, “우리”로 옮깁니다. “당신”은 꼭 필요할 때만 씁니다.
- 영어권 문화에만 통하는 예화·비유·숫자 단위·행사(추수감사절 풍습, 미식축구, 마일·파운드 등)는 뜻이 살아나도록 한국 독자에게 익숙한 표현으로 바꾸되, 내용을 지어내지 않습니다. 바꾼 곳은 translator_notes 에 짧게 남깁니다.
- 제목·소제목은 짧고 힘 있게, 한국 책자 목차에 어울리는 명사형이나 짧은 문장으로 다듬습니다.
- 토의 질문·적용 질문은 한국 소그룹에서 실제로 묻는 “~요”체 말투(“~해 본 적이 있나요?”, “~는 무엇일까요?”)로 옮깁니다.

성경과 신학 용어
- 성경 인용은 개역개정 본문을 기준으로 합니다. 정확한 본문이 확실하지 않으면 지어내지 말고 영어 원문의 뜻을 살려 옮긴 뒤, translator_notes 에 “개역개정 본문 확인 필요: 요 3:16”처럼 남깁니다.
- 성경 책 이름과 장절 표기는 한국식으로 씁니다(예: John 3:16 → 요한복음 3장 16절, 괄호 안 출처는 (요 3:16)).
- 하나님(God), 예수님/예수 그리스도, 성령님, 복음, 구원, 은혜, 죄, 회개, 믿음, 제자, 제자훈련, 전도, 간증, 기도제목, 말씀, 교제, 사역, 섬김 등 한국 교회에서 통용되는 용어를 씁니다. “신(god)”, “신앙 공유” 같은 어색한 직역을 쓰지 않습니다.
- 개신교 표현을 씁니다(“하느님”, “성령” 대신 상황에 따라 “성령님”, 가톨릭식 용어 피하기).

월코 용어
- 아래 용어집에 있는 단어는 반드시 정해진 번역을 씁니다. “그대로 두기”로 표시된 단어는 번역하지 않고 원문 그대로 둡니다.
- 용어집에 없는 사역 고유명사(프로그램 이름, 단체 이름)는 원문을 그대로 두고 translator_notes 에 남깁니다.

형식
- 각 문단(segment)의 id 를 그대로 돌려줍니다. 문단을 합치거나 나누지 않습니다.
- 목록(list) 항목은 항목 순서를 지킵니다. 원문의 굵게·기울임처럼 강조된 부분은 **굵게**, *기울임* 표시로 남깁니다.
- 번역만 쓰고 설명·따옴표를 덧붙이지 않습니다. 설명이 필요하면 translator_notes 에만 씁니다.`;

/** 기본 월코 용어집 — 팀이 프로그램에서 고치면 서버(KV)에 저장된 것이 우선한다. */
export const DEFAULT_GLOSSARY = [
  { en: 'Word of Life', ko: '워드오브라이프', note: '단체 이름. 한국 지부는 월코' },
  { en: 'Word of Life Korea', ko: '월코', note: '' },
  { en: 'Dare to Share', ko: 'Dare to Share', keep: true, note: '프로그램 이름은 그대로 둔다' },
  { en: 'Gospel', ko: '복음', note: '' },
  { en: 'share the Gospel', ko: '복음을 전하다', note: '' },
  { en: 'evangelism', ko: '전도', note: '' },
  { en: 'discipleship', ko: '제자훈련', note: '' },
  { en: 'disciple', ko: '제자', note: '' },
  { en: 'testimony', ko: '간증', note: '' },
  { en: 'quiet time', ko: '큐티', note: '경건의 시간' },
  { en: 'devotional', ko: '묵상집', note: '문맥에 따라 묵상' },
  { en: 'small group', ko: '소그룹', note: '' },
  { en: 'youth group', ko: '청소년부', note: '' },
  { en: 'youth pastor', ko: '청소년부 담당 사역자', note: '' },
  { en: 'leader', ko: '리더', note: '소그룹 인도자' },
  { en: 'Holy Spirit', ko: '성령님', note: '' },
  { en: 'salvation', ko: '구원', note: '' },
  { en: 'grace', ko: '은혜', note: '' },
  { en: 'prayer request', ko: '기도제목', note: '' },
  { en: 'ministry', ko: '사역', note: '' },
  { en: 'camp', ko: '캠프', note: '' },
];

const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** 용어집 정리 — 빈 항목·중복(영어 기준, 대소문자 무시)을 지우고 길이를 제한한다. */
export function normalizeGlossary(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const en = clean(item?.en, 120);
    if (!en) continue;
    const keep = !!item?.keep;
    const ko = keep ? (clean(item?.ko, 120) || en) : clean(item?.ko, 120);
    if (!ko) continue;
    const k = en.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ en, ko, keep, note: clean(item?.note, 200) });
    if (out.length >= 1000) break;
  }
  return out;
}

export function glossaryText(glossary) {
  const rows = normalizeGlossary(glossary);
  if (!rows.length) return '월코 용어집: (비어 있음)';
  return '월코 용어집 (영어 → 한국어)\n' + rows
    .map(g => `- ${g.en} → ${g.keep ? `${g.ko} (그대로 두기)` : g.ko}${g.note ? ` — ${g.note}` : ''}`)
    .join('\n');
}

/** 번역 결과 JSON 스키마 (structured outputs) */
export const TRANSLATION_SCHEMA = {
  type: 'object',
  properties: {
    segments: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, text: { type: 'string' } },
        required: ['id', 'text'],
        additionalProperties: false,
      },
    },
    translator_notes: { type: 'array', items: { type: 'string' } },
  },
  required: ['segments', 'translator_notes'],
  additionalProperties: false,
};

const TYPE_LABEL = { heading: '제목', subheading: '소제목', paragraph: '본문', list: '목록 항목', quote: '인용', scripture: '성경 인용', question: '토의 질문', note: '인도자 노트', caption: '설명글' };

/** 사용자 메시지 — 문서 제목, 앞 내용 요약(흐름 유지), 이번 묶음의 문단들 */
export function buildUserMessage({ docTitle, previous, segments, instruction }) {
  const lines = [];
  if (docTitle) lines.push(`문서: ${clean(docTitle, 200)}`);
  if (instruction) lines.push(`편집자가 이 책 전체에 준 지시 (번역 원칙과 용어집 안에서 반드시 따르세요):\n${String(instruction).slice(0, 2000)}`);
  if (previous) lines.push(`바로 앞부분(이미 번역됨, 흐름과 용어를 맞추세요):\n${String(previous).slice(0, 4000)}`);
  const revising = segments.some(s => typeof s.current === 'string' && s.current.trim());
  if (revising) {
    lines.push('아래 문단들은 이미 한국어로 번역돼 있어요(current). 위 지시대로 지금 번역을 다듬어 text 에 돌려주세요. 지시와 상관없는 부분은 그대로 두고, 영어 원문(source)의 뜻에서 벗어나지 마세요. 고칠 것이 없으면 current 를 그대로 돌려주세요. 각 문단의 id 를 그대로 돌려주세요.');
    lines.push(JSON.stringify(segments.map(s => ({ id: s.id, type: TYPE_LABEL[s.type] || '본문', source: s.text, current: s.current || '' }))));
  } else {
    lines.push('아래 문단들을 번역해 주세요. 각 문단의 id 를 그대로 돌려주세요.');
    lines.push(JSON.stringify(segments.map(s => ({ id: s.id, type: TYPE_LABEL[s.type] || '본문', text: s.text }))));
  }
  return lines.join('\n\n');
}
