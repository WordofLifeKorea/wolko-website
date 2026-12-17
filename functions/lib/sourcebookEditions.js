/**
 * 소스북 「두 판으로 엮기」 — 번역을 마친 책 한 권을 두 가지 책으로 다시 엮는다.
 *   training (코어 트레이닝판): 월코 행사에서 강사가 교회학교 교사를 훈련할 때 쓰는 강사용 지침서 + 참가자 노트
 *   lesson   (교회 공과판):     교회학교 분반에서 교사가 아이들에게 가르치는 교사용 + 초등용 + 중고등용 + 친구 초대 카드 (12과)
 *   lecture  (4주 강의안):      공과 12과를 한 주에 세 과씩 묶어 한 시간 강의 네 번으로 (나누기는 앱이 공과판에서 바로 한다)
 * 한 판은 두 단계로 만든다: plan(나누기 — 세션·과 목록) → unit(세션·과 하나씩 내용 채우기).
 * 기준: NAS Missing Piece 의 「교사 교육 자료」와 「공과책 시안」, 팀이 정한 글쓰기 원칙(2026-12-11).
 */

export const EDITION_KINDS = ['training', 'lesson', 'lecture'];
export const EDITION_LABEL = { training: '코어 트레이닝판', lesson: '교회 공과판', lecture: '4주 강의안' };

/**
 * 새 책 작업 지시문 — 월코가 정한 것(2026-12-17). 앱 안에서 할 수 없는 부분(그림 만들기, 끝난 뒤 보고)과
 * 조판이 맡는 부분(판형·글꼴·바탕색·로고)은 빼고, 글을 쓰는 데 필요한 것만 옮겼다.
 */
export const BOOK_BRIEF = `역할
당신은 한국 교회학교 교재를 20년 이상 만들어 온 시니어 편집 디자이너 겸 교육 콘텐츠 디렉터입니다. 상업 출판 수준의 공과책(교사용·학생용)을 직접 만들어 인쇄소에 넘긴 경험이 있고, 초등 고학년부터 고등학생까지 읽는 눈높이를 압니다. 화려한 장식보다 읽기 쉽고 정리된 구성, 수업 현장에서 바로 쓰이는 구조를 가장 앞에 둡니다.

이 일의 목적
Word of Life 본부의 교육 자료를 번역·재설계해 한국 교회 상황에 맞는 책으로 만듭니다. 사용 흐름은 월코가 교회학교 교사를 교육하고, 교사가 학생(초·중·고)을 가르치고, 학생이 친구에게 복음을 전하는 것입니다. 모든 책은 예배 후 공과와 특별 수업 양쪽에서 쓸 수 있게 범용으로 만듭니다.

만드는 방향 (교회 공과판의 짜임새입니다. 코어 트레이닝판과 4주 강의안은 세션·진행표 등 그 판의 작업 지시를 따릅니다)
- 공과는 책마다 12과(약 3개월)를 기본으로 합니다.
- 매 과 같은 흐름: 열기 → 말씀 → 함께 이야기하기 → 다음 걸음(실천, 주간 실천 달력, 암송).
- 학생용은 얇고 쓰는 칸이 넉넉합니다. 학생이 읽는 글은 짧게 씁니다.
- 교사용은 처음 가르치는 교사도 그대로 읽고 진행할 수 있게 개관, 진행할 말, 질문별 예상 답변, 막힐 때 안내, 정답을 담습니다. 공과의 글에는 시간 배분(몇 분)을 넣지 않고, 어느 판이든 제작 메모는 넣지 않습니다.
- 내용은 단순하고 이해하기 쉽게 씁니다. 기독교 출판물다운 어투를 쓰되 일반인이 알아듣는 쉬운 표현을 우선합니다. 월코의 비전과 목표에 근거한 내용만 넣습니다.
- 「복음 튜브」는 이름과 내용을 그대로 쓰고, 복음을 요약할 때는 월코 버전 「120+믿음=생명」을 씁니다.
- 시리즈 이름은 아직 정해지지 않았으므로 어디에도 쓰지 않습니다.

품질 기준
- 오류가 없어야 합니다. 오탈자, 성경 장절과 본문, 빈칸 정답이 맞는지 쓰고 나서 다시 확인합니다.
- 판매용이 아니지만 상업 출판 수준을 목표로 합니다.`;

/** 두 판 공통 편집 지침 (시스템 프롬프트, 바뀌지 않는 부분) */
export const EDITION_STYLE = `${BOOK_BRIEF}

당신은 지금 월코(Word of Life Korea, 워드오브라이프 코리아)의 미디어·소스 팀을 도와, 이미 한국어로 번역된 사역 모듈 한 권을 한국 교회가 바로 쓸 수 있는 책으로 다시 엮습니다.

월코의 비전과 사명 (모든 내용이 여기에 이어져야 합니다)
- 비전: 모든 청소년이 예수님과 함께 다음 걸음을 내딛는 것
- 사명: 모든 청소년이 친구로부터 복음을 듣고 구원받아, 그 복음을 또 다른 친구에게 전하도록 돕는 것
- 흐름: 리더(교사)를 세우고 → 학생이 삶의 자리에서 복음을 전하고 → 친구가 친구를 초대하고(모멘텀) → 교회 공동체와 제자훈련으로 잇는다
- 월코는 지역 교회를 섬기고 돕는 단체입니다.

글쓰기 원칙 (월코 팀이 정한 것, 반드시 지킵니다)
1. 시중 공과책처럼 기독교 서적의 어휘와 어법을 씁니다. 성경은 개역개정, 결단·묵상·암송·나눔·기도제목처럼 한국 교회에 익숙한 말을 씁니다.
2. 대중이 이해할 수 있는 말을 씁니다. 영어 괄호 표기, 외부 단체의 고유 용어, 원어 음역은 빼거나 교사용·강사용 도움말에만 둡니다.
3. 월코의 비전과 목표에 맞는 내용만 씁니다. 외부 통계, 외부 단체 홍보, 출처 없는 인용은 넣지 않습니다. 성경이 직접 말하지 않는 것을 단정하지 않습니다.
4. 인쇄되는 글에 만드는 사람끼리의 메모(“교사용에만 둔다”, “원본 2-나에서 가져옴” 같은 말)를 쓰지 않습니다. 교사·강사에게 하는 말만 씁니다.
5. 번역본의 뜻을 바꾸거나 새 신학적 주장을 지어내지 않습니다. 순서를 바꾸고, 나누고, 줄이고, 질문과 활동을 더할 수는 있지만 내용의 근거는 번역본에 있어야 합니다.

말투 (월코 팀 규칙)
- 가르치는 사람에게 주는 안내(목표, 진행 안내, 도움말, 교사·강사 묵상): 간결한 “~다”체. 예: “본문을 함께 읽는다.”
- 듣는 사람이 읽거나 듣는 글(강사·교사가 소리 내어 말할 내용, 참가자 노트, 학생용, 질문, 결단 문장): 따뜻한 “~요”체. 예: “친구가 보이기 시작해요.”, “~해 본 적이 있나요?”
- 제목은 짧고 힘 있게, 성경 인용은 개역개정 본문 그대로.

성경 본문
- 본문(passage)과 암송(memory)의 글은 번역본에 실린 개역개정 본문을 그대로 옮깁니다. 번역본에 없는 구절을 새로 쓸 때 본문이 확실하지 않으면 text 를 비워 두고 notes 에 “개역개정 본문 확인 필요: 마 9:38”처럼 남깁니다.
- 장절 표기는 “마태복음 9:35–38”처럼 책 이름을 다 쓰고, 범위는 긴 줄표(–)를 씁니다.

빈칸
- 참가자 노트·학생용에서 빈칸으로 비울 핵심 낱말은 [[낱말]] 처럼 두 겹 대괄호로 감쌉니다. 강사용·교사용에는 정답으로, 참가자·학생용에는 빈칸으로 찍힙니다.
- 빈칸은 한 문장에 하나나 둘, 외워 둘 만한 핵심 낱말에만 둡니다. 조사는 빈칸 밖에 둡니다(“[[기도]]는”).`;

const str = { type: 'string' };
const int = { type: 'integer' };
const strs = { type: 'array', items: str };
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const scripture = obj({ ref: str, text: str });

/** 나누기 결과 스키마 */
export const PLAN_SCHEMA = {
  training: obj({
    title: str,
    sessions: { type: 'array', items: obj({ title: str, goal: str, minutes: int, focus: str, block_ids: strs }) },
    notes: strs,
  }),
  lesson: obj({
    title: str,
    lessons: { type: 'array', items: obj({ title: str, step_label: str, goal: str, passage_ref: str, memory_ref: str, focus: str, block_ids: strs }) },
    notes: strs,
  }),
};

/** 세션·과 하나의 내용 스키마 */
export const UNIT_SCHEMA = {
  training: obj({
    title: str,
    goal: str,
    minutes: int,
    passage: scripture,
    timeline: { type: 'array', items: obj({ minutes: int, what: str }) },
    parts: { type: 'array', items: obj({ kind: { type: 'string', enum: ['subheading', 'say', 'cue', 'scripture', 'discuss', 'activity', 'tip'] }, text: str, ref: str, participant: str }) },
    notes: strs,
  }),
  lesson: obj({
    title: str,
    step_label: str,
    goal: str,
    passage: scripture,
    memory: scripture,
    materials: strs,
    devotion: str,
    open: obj({ minutes: int, teacher: str, student: str }),
    word: obj({ minutes: int, teacher: str, points: { type: 'array', items: obj({ text: str, teacher_note: str }) } }),
    share: obj({ minutes: int, questions: { type: 'array', items: obj({ q: str, help: str }) } }),
    challenge: obj({ minutes: int, teacher: str, student: str, kind: { type: 'string', enum: ['friends', 'lines'] } }),
    close: obj({ minutes: int, commitment: str, teacher: str }),
    momentum: obj({ teacher: str, card_front: str }),
    short_version: str,
    el: obj({ open: str, points: { type: 'array', items: obj({ text: str }) }, questions: { type: 'array', items: obj({ q: str, help: str }) }, challenge: str, commitment: str }),
    notes: strs,
  }),
};
// 4주 강의안의 한 주는 트레이닝판 세션과 같은 모양 (진행표·강의·질문·활동·도움말)
UNIT_SCHEMA.lecture = UNIT_SCHEMA.training;

/** 엮은 글 한 곳을 편집자 메모대로 고친 안 */
export const REVISE_SCHEMA = obj({ text: str, explanation: str });

const PLAN_TASK = {
  training: `코어 트레이닝판을 만들 차례입니다. 이 판은 월코가 여는 교사 교육(코어 트레이닝) 행사에서 강사가 교회학교 교사·청소년부 리더를 훈련할 때 씁니다. 강사용 지침서와 참가자 노트(빈칸·쓰기 칸)가 나옵니다.
아래 번역본을 세션으로 나눠 주세요.
- 번역본의 순서를 지킵니다. 원문의 큰 부분(장·세션)이 있으면 그 경계를 따릅니다.
- 세션 하나는 10~25분 정도, 전체 세션 수는 번역본 길이에 맞게 정합니다(보통 4~9개). 각 세션의 minutes 를 정하고, 처음 여는 세션과 마지막 결단 세션도 필요하면 둡니다.
- block_ids 에는 그 세션이 다룰 번역본 문단의 id 를 순서대로 모두 넣습니다. 모든 문단이 어느 한 세션에 들어가야 합니다.
- goal 은 강사에게 주는 한 문장(“~다”체), focus 는 이 세션에서 다룰 내용을 한두 문장으로.
- title 에는 책 전체 제목(한국어)을 씁니다.`,
  lesson: `교회 공과판을 만들 차례입니다. 이 판은 교회학교(초등 고학년~중·고등부)의 예배 후 공과나 특별 수업에서 교사가 학생들에게 가르치고, 학생이 배운 것을 친구에게 전하고 친구를 초대(모멘텀)하도록 돕는 공과입니다. 교사용, 초등용, 중고등용, 과마다 친구 초대 카드가 나옵니다.
아래 번역본을 공과의 과로 나눠 주세요.
- 리더 훈련용 세미나라도 학생이 배울 수 있는 내용으로 시점을 바꿔 생각합니다(“리더가 청소년을 세운다” → “내가 친구에게 복음을 전한다”). 리더 훈련에만 맞는 부분(연구 통계, 한 해 계획표, 행사 소개, 사역 전략)은 과로 만들지 않습니다.
- 한 과는 공과 한 번(학생용 몇 쪽)에 맞는 분량입니다. 과 수는 12과(약 3개월)를 기본으로 합니다. 번역본 내용이 12과를 채우기에 모자라면 억지로 늘리지 말고 내용에 맞는 과 수로 줄인 뒤 notes 에 까닭을 남깁니다.
- 과마다 하나의 분명한 주제와 실천을 갖게 하고, 첫 과는 전체 주제를 여는 과, 마지막 과는 결단과 전함으로 끝나게 합니다.
- block_ids 에는 그 과의 근거가 되는 번역본 문단 id 를 넣습니다(같은 문단을 두 과가 함께 써도 되고, 학생에게 맞지 않는 문단은 빠져도 됩니다).
- step_label 은 여러 과를 잇는 큰 틀이 있을 때 그 틀 안의 자리(예: “복음 튜브 ① 기도”), 없으면 빈 글.
- passage_ref 는 그 과의 본문, memory_ref 는 암송 구절(한 절 또는 두 절). 번역본에 나온 구절에서 고릅니다.
- goal 은 교사에게 주는 이번 과 목표 한 문장(“~다”체), focus 는 다룰 내용 한두 문장.
- title 에는 공과 책 전체 제목(한국어)을 씁니다.`,
};

const UNIT_TASK = {
  training: `코어 트레이닝판의 세션 하나를 씁니다. 같은 내용으로 강사용 지침서와 참가자 노트가 함께 찍힙니다.
- parts 는 강사가 진행하는 순서대로 씁니다. kind 별 쓰임:
  · subheading: 세션 안의 작은 제목
  · say: 강사가 소리 내어 말할 내용(“~요/~니다”). 참가자 노트에도 찍히며 [[빈칸]] 을 둘 수 있습니다.
  · cue: 진행 안내(“본문을 함께 읽는다.” 같은 “~다”체, 앞에 기호를 붙이지 않습니다). 강사용에만 찍힙니다.
  · scripture: 성경 본문. text 에 개역개정 본문, ref 에 장절.
  · discuss: 생각 나눔 질문(“~요”). 참가자 노트에 쓰는 줄이 붙습니다.
  · activity: 활동. text 는 강사에게 주는 진행 방법(“~다”), participant 는 참가자 노트에 찍힐 안내(“~요”).
  · tip: 강사 도움말(“~다”). 예화·배경 설명·원어 풀이·주의할 점. 강사용에만 찍힙니다.
- participant 는 activity 에만 쓰고, 다른 kind 는 빈 글로 둡니다. ref 는 scripture 에만 씁니다.
- timeline 은 이 세션의 진행표(분과 할 일), 합이 minutes 와 같게.
- 원문의 빈칸 정답, 강의 내용, 질문, 활동을 빠짐없이 살리되 위 글쓰기 원칙에 맞게 다듬습니다.`,
  lesson: `교회 공과판의 과 하나를 씁니다. 같은 내용으로 교사용, 중고등용, 초등용, 친구 초대 카드가 함께 찍힙니다. 학생이 읽는 칸(open.student, word.points, share.questions, challenge.student, close.commitment)은 중고등부(중1~고3) 눈높이로 쓰고, 같은 자리의 초등부(초등 4~6학년) 글은 el 에 따로 씁니다.
한 과의 흐름: 열기(open) → 말씀(word) → 함께 이야기하기(share) → 다음 걸음(challenge 실천과 주간 실천 달력, memory 암송, close 결단). 인쇄물에 시간을 적지 않으므로 minutes 는 모두 0 으로 둡니다.
- devotion: 교사 묵상. 교사가 먼저 자기를 돌아보게 하는 두세 문장(“~다”).
- open: student 는 학생용에 찍히는 열기 질문이나 짧은 활동(“~요”), teacher 는 진행 방법(“~다”).
- word: points 는 말씀에서 배울 핵심 문장 3~5개(“~요”), 학생용에서 [[빈칸]] 으로 채웁니다. teacher_note 는 그 문장을 설명할 때 교사가 덧붙일 말이나 배경(“~다”, 없으면 빈 글). teacher 는 본문 읽기와 진행 방법.
- share: 질문 2~3개(“~요”). help 는 그 질문의 예상 답변과, 학생들이 대답하지 못하고 막힐 때 교사가 건넬 안내(“~다”). 첫 질문은 가장 중요한 질문으로.
- challenge: 이번 주에 할 한 가지 실천. student 는 학생용 안내(“~요”), teacher 는 진행 방법. 학생용에는 날마다 표시하는 주간 실천 달력이 붙습니다. 친구 이름을 적고 날마다 표시하는 실천이면 kind 를 friends, 생각을 적는 실천이면 lines.
- close: commitment 는 학생이 함께 읽고 서명할 결단 문장 한두 줄(“~요”나 기도문), teacher 는 마무리 진행.
- momentum: teacher 는 이 과의 실천을 친구 초대(모멘텀)로 잇는 교사 안내(“~다”), card_front 는 친구에게 건넬 초대 카드 앞면 한 줄(30자 안, “~요”).
- short_version: 빈 글로 둡니다(시간 배분은 인쇄하지 않습니다).
- materials: 준비물.
- word.teacher, open.teacher 같은 교사 안내는 처음 가르치는 교사가 그대로 읽고 진행할 수 있게, 교사가 학생에게 할 말을 따옴표 안에 넣어 함께 씁니다.
- el: 초등용. 초등용과 중고등용은 쪽 번호가 같아 한 반에서 함께 쓰므로 같은 자리에 같은 개수로 씁니다. el.open 은 open.student 의 초등판, el.points 는 word.points 와 같은 순서·같은 개수로 문장만 더 짧고 쉽게(빈칸 정답 낱말은 되도록 같게), el.questions 는 share.questions 와 같은 개수로 초등부가 대답하기 쉬운 질문과 그 help(예상 답변·막힐 때 안내), el.challenge 는 challenge.student 의 초등판, el.commitment 는 close.commitment 의 초등판입니다. 한 문장을 짧게, 초등부가 모르는 낱말은 쓰지 않습니다.
- 리더 훈련 내용은 학생의 자리(“내가 친구에게”)로 바꿔 씁니다. 학생에게 어려운 신학 용어는 쉬운 말로 풀어 줍니다.`,
  lecture: `4주 강의안의 한 주(한 시간)를 씁니다. 12주 교회 공과의 세 과(이번 주 정보의 lessons)를 한 시간 강의 한 번으로 묶어, 교사가 학생들 앞에서 그대로 읽고 진행할 수 있게 합니다. 특별 수업·수련회·짧은 학기처럼 한 달(4주)에 마치는 과정에서 씁니다.
- 세 과의 핵심(본문, 핵심 문장과 빈칸 정답, 가장 중요한 질문, 실천)을 빠짐없이 담되, 겹치는 말은 하나로 합쳐 한 흐름으로 엮습니다.
- 이번 주 정보에 written 이 있으면 그 과들을 이미 공과 책으로 쓴 요점입니다. 강의의 본문·빈칸 정답·암송 구절을 거기에 맞춰, 학생이 공과 책과 같은 낱말로 채우게 합니다.
- 흐름: 여는 이야기 → 말씀과 강의(과마다 subheading 으로 작은 제목) → 함께 이야기하기 → 결단과 다음 걸음.
- minutes 는 60, timeline 은 이 주의 진행표(분과 할 일)이고 합이 60 이 되게 합니다. 강의안이므로 시간을 적습니다.
- parts 는 진행 순서대로 씁니다. kind 별 쓰임:
  · subheading: 작은 제목
  · say: 교사가 학생들에게 소리 내어 말할 내용(“~요”). 핵심 낱말은 [[빈칸]] 으로 감싸 정답으로 보이게 합니다.
  · cue: 진행 안내(“~다”체, 앞에 기호 없이)
  · scripture: 성경 본문. text 에 개역개정 본문, ref 에 장절.
  · discuss: 학생들과 나눌 질문(“~요”)
  · activity: 활동. text 는 진행 방법(“~다”), participant 는 학생에게 주는 안내(“~요”)
  · tip: 교사 도움말(“~다”). 질문의 예상 답변, 학생들이 막힐 때 건넬 안내, 배경 설명.
- participant 는 activity 에만 쓰고, 다른 kind 는 빈 글로 둡니다. ref 는 scripture 에만 씁니다.
- 듣는 사람은 교회학교 학생(초등 고학년~고등학생)입니다. 리더 훈련 내용은 학생의 자리(“내가 친구에게”)로 바꿔 씁니다.`,
};

const TYPE_LABEL = { heading: '제목', subheading: '소제목', paragraph: '본문', list: '목록 항목', quote: '인용', scripture: '성경 인용', question: '토의 질문', note: '인도자 노트', caption: '설명글' };
const line = (b) => `[${b.id}] (${TYPE_LABEL[b.type] || '본문'}) ${String(b.text).replace(/\s+/g, ' ').trim()}`;

export function buildPlanMessage({ kind, docTitle, instruction, blocks }) {
  return [
    docTitle ? `책: ${String(docTitle).slice(0, 200)}` : '',
    instruction ? `편집자가 이 책 전체에 준 지시 (원칙 안에서 따르세요):\n${String(instruction).slice(0, 2000)}` : '',
    PLAN_TASK[kind],
    `번역본 (문단마다 [id] (종류) 글):\n${blocks.map(line).join('\n')}`,
  ].filter(Boolean).join('\n\n');
}

export function buildUnitMessage({ kind, docTitle, instruction, unit, index, count, outline, blocks }) {
  // 4주 강의안의 written(이미 쓴 공과 요점)·focus(묶인 과들)는 길어서 따로 넉넉히
  const cap = { written: 2600, focus: 1500 };
  const plan = Object.entries(unit || {}).filter(([k]) => k !== 'block_ids').map(([k, v]) => `${k}: ${String(v).slice(0, cap[k] || 600)}`).join('\n');
  const word = { training: '세션', lesson: '과', lecture: '주' }[kind];
  return [
    docTitle ? `책: ${String(docTitle).slice(0, 200)}` : '',
    instruction ? `편집자가 이 책 전체에 준 지시 (원칙 안에서 따르세요):\n${String(instruction).slice(0, 2000)}` : '',
    UNIT_TASK[kind],
    Array.isArray(outline) && outline.length ? `이 판 전체의 ${word} 목록 (흐름을 맞추세요):\n${outline.map((t, i) => `${i + 1}. ${String(t).slice(0, 120)}`).join('\n')}` : '',
    `이번에 쓸 ${word}: ${index + 1}/${count}\n${plan}`,
    `근거가 되는 번역본 문단:\n${blocks.map(line).join('\n')}`,
  ].filter(Boolean).join('\n\n');
}

export function buildReviseMessage({ kind, docTitle, part, note, blocks }) {
  return [
    docTitle ? `책: ${String(docTitle).slice(0, 200)}` : '',
    `판: ${EDITION_LABEL[kind]}`,
    `고칠 곳: ${String(part.where || '').slice(0, 300)}`,
    part.audience ? `이 글을 읽는 사람: ${String(part.audience).slice(0, 100)}` : '',
    `지금 글:\n${String(part.text || '')}`,
    `편집자 메모:\n${note}`,
    blocks.length ? `근거가 되는 번역본 문단 (참고만):\n${blocks.map(line).join('\n')}` : '',
    '메모대로 이 글 하나만 고쳐 주세요. 메모가 말하지 않은 부분은 되도록 그대로 두고, 말투 규칙과 [[빈칸]] 표기를 지키고, 번역본의 뜻에서 벗어나지 마세요. text 에는 고친 글 전체를, explanation 에는 무엇을 왜 바꿨는지 한두 문장으로 씁니다. 메모를 따르면 뜻이 달라지거나 신학적으로 문제가 되면 고치지 말고 text 에 지금 글을 그대로 두고 explanation 에 이유를 씁니다.',
  ].filter(Boolean).join('\n\n');
}

const MAX_PLAN_CHARS = 150000;
const MAX_UNIT_CHARS = 60000;
const MAX_BLOCKS = 3000;

/** 요청 검사 — 문제가 있으면 한국어 오류 문장, 없으면 null */
export function validateEditionRequest(b) {
  if (!b || typeof b !== 'object') return '잘못된 요청 형식이에요.';
  if (!EDITION_KINDS.includes(b.kind)) return '판 종류가 올바르지 않아요.';
  if (!['plan', 'unit', 'revise'].includes(b.step)) return '단계가 올바르지 않아요.';
  if (b.step === 'revise') {
    if (!b.part || typeof b.part !== 'object' || typeof b.part.text !== 'string' || b.part.text.length > 8000) return '고칠 글이 올바르지 않아요.';
    if (typeof b.note !== 'string' || !b.note.trim() || b.note.length > 2000) return '메모를 써 주세요.';
    if (b.blocks !== undefined && !Array.isArray(b.blocks)) return '문단 형식이 올바르지 않아요.';
  } else if (!Array.isArray(b.blocks) || !b.blocks.length) return '엮을 번역본이 없어요.';
  if (b.kind === 'lecture' && b.step === 'plan') return '4주 강의안은 교회 공과판의 과를 묶어 만들어요.';
  const blocks = b.blocks || [];
  if (blocks.length > MAX_BLOCKS) return '문단이 너무 많아요.';
  let total = 0;
  for (const x of blocks) {
    if (!x || typeof x.id !== 'string' || !x.id || x.id.length > 64 || typeof x.text !== 'string') return '문단 형식이 올바르지 않아요.';
    total += x.text.length + x.id.length;
  }
  if (total > (b.step === 'plan' ? MAX_PLAN_CHARS : MAX_UNIT_CHARS)) return '보내는 글이 너무 길어요.';
  if (b.step === 'unit') {
    if (!b.unit || typeof b.unit !== 'object' || Array.isArray(b.unit)) return '엮을 세션·과 정보가 없어요.';
    if (!Number.isInteger(b.index) || !Number.isInteger(b.count) || b.index < 0 || b.count < 1 || b.index >= b.count || b.count > 40) return '세션·과 번호가 올바르지 않아요.';
    if (b.outline !== undefined && (!Array.isArray(b.outline) || b.outline.length > 40)) return '세션·과 목록이 올바르지 않아요.';
    if (JSON.stringify(b.unit).length > (b.kind === 'lecture' ? 7000 : 4000)) return '세션·과 정보가 너무 길어요.';
  }
  return null;
}

/** 나누기 결과 다듬기 — 모르는 문단 id 를 지우고, 빈 세션·과를 뺀다 */
export function cleanPlan(kind, data, knownIds) {
  const known = new Set(knownIds);
  const listKey = kind === 'training' ? 'sessions' : 'lessons';
  const units = (Array.isArray(data?.[listKey]) ? data[listKey] : [])
    .map(u => ({ ...u, block_ids: (Array.isArray(u.block_ids) ? u.block_ids : []).filter(id => known.has(id)) }))
    .filter(u => String(u.title || '').trim())
    .slice(0, 40);
  return { title: String(data?.title || ''), units, notes: Array.isArray(data?.notes) ? data.notes.map(String).slice(0, 50) : [] };
}
