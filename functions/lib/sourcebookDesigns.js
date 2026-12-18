/**
 * WOLKO Publisher(예전 월코 소스북) 「디자인 만들기」 — Claude 가 책 디자인 시안 3개를 만들고, 팀 디자인으로 모아 둔다.
 *
 * 디자인 하나 = 색 네 가지(#rrggbb) + 정해진 낱말 고르기. 임의 CSS·스크립트는 받지 않는다.
 * 새 책 작업 지시문(sourcebookBrief.js)을 따라 바탕은 크림 #F8F4EC 고정, 본문은 Pretendard 하나, 카드 같은 테두리 상자는 쓰지 않는다.
 * 거르는 규칙은 데스크톱 프로그램 desktop/sourcebook/src/lib/designs.js 와 같다 (tests/sourcebook-designs.test.mjs 가 둘이 같은지 본다).
 * 프로그램은 책에 입히기 전에 한 번 더 거른다.
 *
 * 저장: D1 env.DB 의 sourcebook_designs. 시안을 만들 때마다 3개가 같은 batch 로 들어간다. 고르지 않은 시안도 지우지 않고 남겨,
 * 팀원 누구나 나중에 다시 쓸 수 있다. 「지우기」는 deletedAt 만 적는다(책에 입힌 디자인은 책에 사본이 있어 그대로).
 * 표는 처음 쓸 때 만든다(camp-team/db/0046_sourcebook_designs.sql 과 같은 문장).
 */
import { displayName } from './sourcebookBooks.js';
import { NEW_BOOK_BRIEF } from './sourcebookBrief.js';

export const CHOICES = {
  layout: ['poster', 'block', 'column', 'quiet', 'numeral'],
  tone: ['color', 'paper'],
  align: ['top', 'bottom'],
  title: ['serif', 'sans', 'sans-light'],
  body: ['sans'],
  heading: ['band', 'rule', 'number', 'tab'],
  box: ['fill', 'rule'],
  corner: ['round', 'square'],
};
/** 새 책 바탕(쪽 바탕·밝은 표지) — 작업 지시문의 오프화이트 크림. 디자인마다 바꾸지 않는다 */
export const PAPER = '#f8f4ec';
export const DEFAULT = {
  name: '새 디자인', mood: '',
  colors: { main: '#1e5aa8', accent: '#f5b83d', paper: PAPER, ink: '#1b2633' },
  cover: { layout: 'poster', tone: 'color', align: 'bottom' },
  type: { title: 'sans', body: 'sans' },
  heading: 'band', box: 'fill', corner: 'round',
};
export const ID_RE = /^[a-z0-9-]{1,40}$/;
/** 표지 그림 설명 최대 글자 수, 그림 그린 때 꼴 */
export const ART_MAX = 700;
const ISO_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
/** 예전(앱 0.2.18 까지) 표지 짜임 → 새 짜임과 바탕. 예전 무늬(motif)는 버린다 (2026-12-18 「표지가 2000년대 초반 디자인 같다」) */
const OLD_LAYOUT = { solid: ['poster', 'color'], light: ['quiet', 'paper'], split: ['block', 'color'], frame: ['quiet', 'paper'], band: ['block', 'paper'] };
const HEX_RE = /^#[0-9a-f]{6}$/;
/** 한 사람이 한 시간에 시안을 만들 수 있는 횟수 (한 번 = 3개). Claude 를 부르기 전에 세므로 실패한 것도 센다 */
export const MAKE_PER_HOUR = 12;
export const LIST_LIMIT = 300;

// ── 색 (desktop/sourcebook/src/lib/designs.js 와 같은 계산) ──
const hex = (v) => {
  const s = String(v ?? '').trim().toLowerCase();
  if (HEX_RE.test(s)) return s;
  const m = s.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/);
  return m ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}` : null;
};
const rgb = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const toHex = (c) => `#${c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
const mix = (a, b, t) => { const x = rgb(a); const y = rgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
const lum = (h) => {
  const [r, g, b] = rgb(h).map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
function push(color, toward, ok) {
  let c = color;
  for (let i = 0; i < 24 && !ok(c); i++) c = mix(c, toward, 0.12);
  return ok(c) ? c : toward;
}
export function fixColors(colors) {
  const c = { ...DEFAULT.colors };
  for (const k of Object.keys(c)) { const h = hex(colors?.[k]); if (h) c[k] = h; }
  c.paper = PAPER;
  c.main = push(c.main, '#000000', (x) => contrast(x, '#ffffff') >= 4.6 && contrast(x, c.paper) >= 4.2);
  c.ink = push(c.ink, '#000000', (x) => contrast(x, '#ffffff') >= 11 && contrast(x, c.paper) >= 9);
  return c;
}
const pick = (v, list, def) => (list.includes(v) ? v : def);
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** 표지 낱말 — 예전 짜임 이름이면 새 짜임으로, 예전 가운데 자리(center)는 아래로 (desktop 의 designs.js 와 같다) */
function coverOf(cover) {
  const old = Object.prototype.hasOwnProperty.call(OLD_LAYOUT, cover.layout) ? OLD_LAYOUT[cover.layout] : null;
  return {
    layout: old ? old[0] : pick(cover.layout, CHOICES.layout, DEFAULT.cover.layout),
    tone: pick(cover.tone, CHOICES.tone, old ? old[1] : DEFAULT.cover.tone),
    align: pick(cover.align, CHOICES.align, cover.align === 'center' && old && old[0] === 'quiet' ? 'top' : DEFAULT.cover.align),
  };
}

/** 들어온 디자인을 안전한 모양으로. 객체가 아니면 null */
export function normalizeDesign(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const cover = input.cover && typeof input.cover === 'object' ? input.cover : {};
  const type = input.type && typeof input.type === 'object' ? input.type : {};
  const out = {
    name: text(input.name, 24) || DEFAULT.name,
    mood: text(input.mood, 120),
    colors: fixColors(input.colors),
    cover: coverOf(cover),
    type: { title: pick(type.title, CHOICES.title, DEFAULT.type.title), body: DEFAULT.type.body },
    heading: pick(input.heading, CHOICES.heading, DEFAULT.heading),
    // 예전 테두리 상자(outline)는 카드처럼 보여 위아래 선(rule)으로 바꾼다
    box: input.box === 'outline' ? 'rule' : pick(input.box, CHOICES.box, DEFAULT.box),
    corner: pick(input.corner, CHOICES.corner, DEFAULT.corner),
  };
  // 표지 그림 (Gemini 가 그린다 — sourcebookArt.js). art = Claude 가 쓴 그림 설명(영어), artAt = 그림을 다 그린 때
  const art = text(input.art, ART_MAX);
  if (art) out.art = art;
  if (typeof input.artAt === 'string' && ISO_RE.test(input.artAt)) out.artAt = input.artAt;
  if (typeof input.id === 'string' && ID_RE.test(input.id)) out.id = input.id;
  return out;
}

/** 책 목록에 보일 디자인 요약 (책장 표지 그리기용, 설명 글은 뺀다). 책에 고른 디자인이 없으면 null */
export function bookDesignSummary(booklet) {
  const theme = booklet?.theme;
  if (typeof theme !== 'string' || !theme.startsWith('d-') || !ID_RE.test(theme.slice(2))) return null;
  const d = normalizeDesign(booklet.design);
  if (!d) return null;
  delete d.mood;
  return d;
}

// ── Claude 에게 보내는 지침·스키마 ─────────────────────────
const hexField = (what) => ({ type: 'string', description: `${what}. "#rrggbb" 꼴 16진 색` });
const enumField = (list, description) => ({ type: 'string', enum: list, description });
/** 디자인 하나의 값 꼴 (대화창도 이 설명으로 고를 수 있는 낱말을 알려 준다 — sourcebookChat.js) */
export const DESIGN_SCHEMA_ONE = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'mood', 'colors', 'cover', 'type', 'heading', 'box', 'corner', 'art'],
  properties: {
    name: { type: 'string', description: '디자인 이름. 한국어 2~8자 (예: 늦가을 편지, 새벽 들판)' },
    mood: { type: 'string', description: '이 디자인이 어떤 느낌이고 왜 이 책에 맞는지 한국어 한 문장 (40자 안팎)' },
    colors: {
      type: 'object', additionalProperties: false, required: ['main', 'accent', 'ink'],
      properties: {
        main: hexField('주색: 색 표지 바탕·색 면·세로 기둥, 장 머리, 소제목. 흰 글자와 크림 바탕(#F8F4EC) 위 글자로 또렷이 읽히는 짙은 색'),
        accent: hexField('강조색: 표지의 짧은 막대·가는 선·큰 숫자, 번호, 빈칸 정답 칠. 아껴 쓰는 한 점 색. 주색·크림 바탕과 어울리면서 눈에 띄는 색'),
        ink: hexField('본문 글자색: 검정에 가까운 짙은 색 (주색 기운을 조금 섞어도 좋음)'),
      },
    },
    cover: {
      type: 'object', additionalProperties: false, required: ['layout', 'tone', 'align'],
      properties: {
        layout: enumField(CHOICES.layout, '표지 짜임 (그림 무늬 없이 글자·색 면·여백으로만): poster=아주 큰 제목(60pt 안팎)과 강조색 짧은 막대, 포스터처럼 힘 있게. block=표지 아래 절반이 큰 색 면이고 제목이 그 면 위쪽에, 위 절반은 비워 둠. column=왼쪽에 세로 색 기둥(아래에 과 수 숫자), 제목은 오른쪽. quiet=넉넉한 여백에 차분한 중간 크기 제목과 가는 강조색 선 하나, 문학책처럼. numeral=과 수(12 등)를 아주 크고 가는 숫자로 오른쪽 위에, 제목은 아래'),
        tone: enumField(CHOICES.tone, '표지 바탕 (지침서·교사용 표지 기준, 노트·학생용은 늘 크림 바탕의 밝은 변형): color=주색 바탕에 흰 글자(block·column 은 색 면·기둥이 주색), paper=크림 바탕에 주색 글자(block·column 은 색 면·기둥이 옅은 주색)'),
        align: enumField(CHOICES.align, '제목 자리 (poster·quiet 에만): top=위쪽, bottom=아래쪽. block·column·numeral 은 자리가 정해져 있어 무시'),
      },
    },
    type: {
      type: 'object', additionalProperties: false, required: ['title'],
      properties: {
        title: enumField(CHOICES.title, '제목 글꼴 (본문은 Pretendard 로 정해져 있음): serif=본명조 굵게(차분·문학적), sans=Pretendard 아주 굵게 좁은 자간(힘 있고 현대적), sans-light=Pretendard 가늘고 크게(맑고 세련됨, numeral 이면 숫자도 가늘게)'),
      },
    },
    heading: enumField(CHOICES.heading, '세션·과·장 머리: band=주색 띠 상자에 흰 글자, rule=위에 굵은 주색 선, number=크고 가는 번호와 밑줄, tab=주색 작은 이름표 번호와 강조색 밑줄'),
    box: enumField(CHOICES.box, '성경 인용·암송·활동 상자 (카드처럼 보이는 테두리 상자는 없음): fill=크림에 주색을 아주 조금 섞은 옅은 면, rule=위아래 주색 선만'),
    corner: enumField(CHOICES.corner, '작은 것(이름표 번호·정답 칠·작은 카드)의 모서리: round=살짝 둥글게, square=각지게. 상자·장 머리 띠는 늘 각지게'),
    art: { type: 'string', description: '표지 그림 설명 (영어, 60~110 단어). 그림 생성 모델이 이 설명으로 글자 없는 표지 그림을 그리고, 프로그램이 그 위에 제목을 얹는다. 무엇을(책 주제에서 나온 하나의 분명한 장면이나 상징), 어떤 화풍으로(예: contemporary editorial illustration, risograph print, gouache, paper cut-out, soft architectural photography 중 이 디자인에 맞는 하나), 어떤 빛·질감으로 그릴지 구체적으로. 주색·강조색과 어울리는 절제된 색. 사람 얼굴 클로즈업·종교 상투 이미지(빛나는 십자가, 성경책 위 빛줄기)·만화풍·글자·로고는 빼세요. 제목 자리는 프로그램이 비워 두라고 따로 알리니 구도는 쓰지 않아도 됨' },
  },
};
/** 시안은 꼭 셋 (배열 길이 제한 대신 a·b·c 세 칸) */
export const DESIGN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['a', 'b', 'c'],
  properties: { a: DESIGN_SCHEMA_ONE, b: DESIGN_SCHEMA_ONE, c: DESIGN_SCHEMA_ONE },
};

export const DESIGN_STYLE = `${NEW_BOOK_BRIEF}

[이번 일: 디자인 시안]
위 작업 지시문을 따르는 책의 디자인 시안을 만듭니다. 이번 일은 색·모양 고르기와 표지 그림 설명(art) 쓰기입니다. 그림은 그 설명으로 그림 생성 모델이 그리고, 보고는 사람이 따로 하니 신경 쓰지 마세요.

책자는 두 판으로 나옵니다.
- 코어 트레이닝판: 교회학교 교사 훈련용. 강사용 지침서 + 참가자 노트 (4×6배판).
- 교회 공과판: 교사가 아이들과 쓰는 공과. 교사용 + 학생용(쓰는 칸) + 친구 초대 카드 (4×6배판).
같은 책을 A5 읽기용 책자로도 찍습니다. 지침서·교사용은 색 표지, 노트·학생용은 같은 디자인의 밝은 변형으로 찍힙니다.

디자인은 정해진 낱말과 색 세 가지(주색·강조색·본문 글자색), 표지 그림 설명으로 정합니다. 프로그램이 이 값으로 표지 짜임·장 머리·상자·제목 글꼴을 그리고, 그림을 표지 바탕에 깝니다.
이미 정해져 있어 고르지 않는 것: 쪽 바탕은 크림 #F8F4EC, 본문 글꼴은 Pretendard, 판형과 재단 여백, 상자는 카드처럼 보이는 테두리 없이 옅은 면이나 위아래 선.
월코가 기준으로 삼는 책자: 미싱피스(Missing Piece) 소책자, 리소스 팀의 12과 공과책(파랑·노랑, 굵은 고딕, 색 띠 과 머리), 교사교육자료(청록·노랑·크림). 현대적이고 정갈하며 읽기 쉬운 책이 기준입니다. 그 품질을 지키되 책마다 개성이 달라야 합니다.

원칙
- 표지는 요즘 상업 출판 표지처럼: 큰 타이포그래피, 절제된 색(주색 하나 + 강조색 한 점), 넉넉한 여백, 정돈된 격자. 클립아트 같은 장식은 없습니다.
- 시안 셋은 서로 분명히 달라야 합니다. 표지 짜임(layout)은 셋 모두 다르게, 색 계열·표지 바탕(tone)·제목 글꼴·장 머리 모양도 되도록 겹치지 않게 고르세요. 하나는 차분하게, 하나는 힘 있게, 하나는 뜻밖이지만 책에 어울리게.
- 이미 팀이 만든 디자인 목록이 주어지면, 그것들과도 색과 짜임이 겹치지 않게 하세요.
- 책 제목·내용·읽는 사람(교사, 청소년, 초등학생)에 맞추세요. 주제가 주는 이미지(예: 추수=들판·볏빛, 빛=새벽, 친구=따뜻함)는 색과 짜임의 분위기로 살리되 유치하지 않게.
- 화려한 장식보다 읽기 쉬움이 먼저입니다. 본문 쪽은 장 머리와 상자 모양으로 차분하게 정돈하세요.
- 강조색은 넓게 칠하지 않고 한 점으로만 쓰입니다(짧은 막대, 가는 선, 큰 숫자). 그래서 주색보다 밝고 따뜻하거나 맑은 색이 잘 어울립니다.
- 원하는 느낌이 주어지면 셋 모두 그 느낌 안에서 서로 다르게 만드세요.
- 색은 인쇄용이고 크림 바탕 위에 찍힙니다. 형광·네온·채도가 너무 높은 색은 피하세요. 주색은 흰 글자가 읽히게 짙게, 본문 글자색은 검정에 가깝게.
- 강조색은 주색 위에서도 크림 바탕 위에서도 눈에 띄되 주색과 어울려야 합니다.
- 표지에는 그림이 크게 들어갑니다(art 설명으로 그림 생성 모델이 그림). 시중 출판사의 좋은 교재·에세이 표지처럼 한 장면이나 상징 하나가 분명하고, 색이 주색·강조색과 어울리고, 여백이 있는 그림을 설명하세요. 시안 셋의 그림은 화풍과 소재가 서로 달라야 합니다. 청소년·어린이 책이어도 유치한 만화풍은 피하고, 따뜻하고 세련된 일러스트로.
- 시리즈 이름은 정해지지 않았으니 디자인 이름에도 넣지 마세요. 이름은 한국어로 짧고 시적으로, 설명은 한 문장으로.
JSON 으로만 답하세요.`;

/**
 * 사용자 메시지 — 책 정보, 원하는 느낌, 이미 있는 디자인(겹치지 않게)
 * 시리즈 이름은 작업 지시문에 따라 넣지 않는다 (앱이 보내도 쓰지 않음).
 * @param {{ title, subtitle?, outline?: string[], sample?: string, hint?: string, avoid?: {name, colors, cover, type, heading}[] }} p
 */
export function buildDesignMessage({ title, subtitle = '', outline = [], sample = '', hint = '', avoid = [] }) {
  const lines = [`책 제목: ${title}`];
  if (subtitle) lines.push(`부제: ${subtitle}`);
  if (outline.length) lines.push(`차례(일부):\n${outline.map((t, i) => `${i + 1}. ${t}`).join('\n')}`);
  if (sample) lines.push(`본문 맛보기:\n${sample}`);
  lines.push(hint ? `원하는 느낌: ${hint}` : '원하는 느낌: 따로 없음 (책 내용을 보고 정하세요)');
  if (avoid.length) {
    lines.push(`이미 팀이 만든 디자인 (이것들과 겹치지 않게):\n${avoid.map(d => `- ${d.name}: 주색 ${d.colors.main}, 강조 ${d.colors.accent}, 표지 ${d.cover.layout}/${d.cover.tone}, 제목 ${d.type.title}, 장 머리 ${d.heading}`).join('\n')}`);
  }
  lines.push('이 책에 맞는 디자인 시안 셋(a, b, c)을 만들어 주세요.');
  return lines.join('\n\n');
}

/** 앱이 보낸 요청 검사. 잘못이면 오류 문장 */
export function validateDesignRequest(b) {
  if (!b || typeof b !== 'object') return '잘못된 요청 형식이에요.';
  if (typeof b.title !== 'string' || !b.title.trim()) return '책 제목이 필요해요.';
  if (b.bookId != null && (typeof b.bookId !== 'string' || !/^[a-z0-9-]{1,64}$/.test(b.bookId))) return '책 id 가 올바르지 않아요.';
  if (b.outline != null && !Array.isArray(b.outline)) return '차례 형식이 올바르지 않아요.';
  return null;
}

// ── D1 ────────────────────────────────────────────────
const CREATE = [
  `CREATE TABLE IF NOT EXISTS sourcebook_designs (id TEXT PRIMARY KEY, batch TEXT NOT NULL, spec TEXT NOT NULL,
    bookId TEXT, bookTitle TEXT, hint TEXT, createdBy TEXT, createdName TEXT, createdAt TEXT NOT NULL, deletedBy TEXT, deletedAt TEXT)`,
  'CREATE INDEX IF NOT EXISTS sourcebook_designs_live ON sourcebook_designs (deletedAt, createdAt)',
  'CREATE INDEX IF NOT EXISTS sourcebook_designs_by ON sourcebook_designs (createdBy, createdAt)',
  // 만들기 시도 (Claude 를 부르기 전에 적는다 — 한꺼번에 여러 번 눌러도 한 시간 횟수를 넘지 않게)
  'CREATE TABLE IF NOT EXISTS sourcebook_design_runs (id TEXT PRIMARY KEY, createdBy TEXT NOT NULL, createdAt TEXT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS sourcebook_design_runs_by ON sourcebook_design_runs (createdBy, createdAt)',
];
async function withTables(env, fn) {
  try { return await fn(); }
  catch (e) {
    if (!/no such table/i.test(String(e?.message || e))) throw e;
    for (const sql of CREATE) await env.DB.prepare(sql).run();
    return fn();
  }
}
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const rowOut = (r) => {
  const spec = normalizeDesign(parse(r.spec));
  if (!spec) return null;
  return { ...spec, id: r.id, batch: r.batch, bookId: r.bookId || null, bookTitle: r.bookTitle || '', hint: r.hint || '', createdBy: r.createdBy || '', createdName: r.createdName || '', createdAt: r.createdAt };
};

/** 지우지 않은 디자인, 새것부터 */
export async function listDesigns(env, limit = LIST_LIMIT) {
  return withTables(env, async () => {
    const { results } = await env.DB.prepare('SELECT * FROM sourcebook_designs WHERE deletedAt IS NULL ORDER BY createdAt DESC, id DESC LIMIT ?1').bind(limit).all();
    return (results || []).map(rowOut).filter(Boolean);
  });
}

/**
 * 만들기 한 번을 자리 잡는다. 지난 한 시간에 이 사람이 MAKE_PER_HOUR 번 넘게 시도했으면 false.
 * 세기와 적기를 한 문장으로 해서, 동시에 여러 요청이 와도 횟수를 넘지 않는다.
 */
export async function claimMake(env, email, now = Date.now()) {
  return withTables(env, async () => {
    const id = `r${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const r = await env.DB.prepare(`INSERT INTO sourcebook_design_runs (id, createdBy, createdAt)
      SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM sourcebook_design_runs WHERE createdBy = ?2 AND createdAt > ?4) < ?5`)
      .bind(id, email, new Date(now).toISOString(), new Date(now - 3600 * 1000).toISOString(), MAKE_PER_HOUR).run();
    return Number(r?.meta?.changes || 0) === 1;
  });
}

const newId = (now) => `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
/** 시안 셋을 같은 batch 로 저장하고, 저장한 모양 그대로 돌려준다 */
export async function saveBatch(env, s, drafts, { bookId = null, bookTitle = '', hint = '' } = {}, now = Date.now()) {
  const batch = `b${newId(now)}`;
  const at = new Date(now).toISOString();
  const rows = drafts.map((d, i) => {
    const spec = normalizeDesign(d);
    delete spec.id;
    // 같은 시각에 셋이 들어가므로 순서(a·b·c)를 id 끝 글자와 시각 밀리초로 지킨다
    return { id: `d${newId(now)}${i}`, spec, createdAt: new Date(now + (drafts.length - 1 - i)).toISOString() };
  });
  return withTables(env, async () => {
    await env.DB.batch(rows.map(r => env.DB.prepare('INSERT INTO sourcebook_designs (id, batch, spec, bookId, bookTitle, hint, createdBy, createdName, createdAt) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)')
      .bind(r.id, batch, JSON.stringify(r.spec), bookId, String(bookTitle).slice(0, 200), String(hint).slice(0, 300), s.email, displayName(s), r.createdAt)));
    return rows.map(r => ({ ...r.spec, id: r.id, batch, bookId, bookTitle: String(bookTitle).slice(0, 200), hint: String(hint).slice(0, 300), createdBy: s.email, createdName: displayName(s), createdAt: r.createdAt }));
  });
}

export async function removeDesign(env, s, id, now = Date.now()) {
  return withTables(env, async () => {
    const r = await env.DB.prepare('UPDATE sourcebook_designs SET deletedAt = ?2, deletedBy = ?3 WHERE id = ?1 AND deletedAt IS NULL').bind(id, new Date(now).toISOString(), s.email).run();
    return { removed: !!r.meta?.changes };
  });
}

/** 지우지 않은 디자인 하나 (그림 그리기용). 없으면 null */
export async function getDesign(env, id) {
  return withTables(env, async () => {
    const r = await env.DB.prepare('SELECT * FROM sourcebook_designs WHERE id = ?1 AND deletedAt IS NULL').bind(id).first();
    return r ? rowOut(r) : null;
  });
}
/** 표지 그림을 다 그렸다고 디자인에 적는다 (목록·책 사본이 그림이 있는지 안다) */
export async function markArt(env, id, at) {
  return withTables(env, async () => {
    const r = await env.DB.prepare('SELECT spec FROM sourcebook_designs WHERE id = ?1').bind(id).first();
    const spec = r && parse(r.spec);
    if (!spec) return;
    spec.artAt = at;
    await env.DB.prepare('UPDATE sourcebook_designs SET spec = ?2 WHERE id = ?1').bind(id, JSON.stringify(spec)).run();
  });
}
