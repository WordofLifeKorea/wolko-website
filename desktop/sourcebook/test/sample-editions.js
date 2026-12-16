'use strict';
// 두 판 시험용 서버 답 (가상의 내용 — 실제 책은 서버가 번역본으로 엮는다)
const trainingPlan = {
  title: '놓치고 있는 한 조각',
  units: [
    { title: '친구가 보이기 시작한다', goal: '교사가 학생의 친구를 위해 기도하는 자리로 초대한다.', minutes: 20, focus: '기도', block_ids: ['s1-b1', 's1-b2', 's1-b4', 'nope'] },
    { title: '복음을 소식으로 전하기', goal: '복음을 짧게 설명하는 법을 익힌다.', minutes: 15, focus: '메시지', block_ids: ['s2-b1', 's2-b2'] },
  ],
  notes: ['세션 2 의 예화는 한국 상황에 맞게 바꿨어요.'],
};
const trainingUnit = {
  title: '친구가 보이기 시작한다',
  goal: '교사가 학생의 친구를 위해 기도하는 자리로 초대한다.',
  minutes: 20,
  passage: { ref: '마태복음 9:36–38', text: '무리를 보시고 불쌍히 여기시니 이는 그들이 목자 없는 양과 같이 고생하며 기진함이라' },
  timeline: [{ minutes: 5, what: '마음 열기와 본문 읽기' }, { minutes: 10, what: '강의: 예수님의 눈으로 보기' }, { minutes: 5, what: '기도 명단 쓰기' }],
  parts: [
    { kind: 'subheading', text: '예수님의 눈', ref: '', participant: '' },
    { kind: 'say', text: '예수님은 무리를 [[보셨습니다]]. 그리고 그들이 목자 없는 양처럼 [[보입니다]].', ref: '', participant: '' },
    { kind: 'cue', text: '본문을 함께 소리 내어 읽는다.', ref: '', participant: '' },
    { kind: 'discuss', text: '우리 반 학생의 친구 중 누가 떠오르나요?', ref: '', participant: '' },
    { kind: 'activity', text: '세 명의 이름을 쓰게 하고 짝과 함께 기도하게 한다.', ref: '', participant: '기도할 친구 세 명의 이름을 [[적어]] 보세요.' },
    { kind: 'tip', text: '‘불쌍히 여기다’는 속이 [[아프다]]는 뜻의 말이다. 감정이 아니라 행동으로 이어지는 마음이다.', ref: '', participant: '' },
  ],
  notes: ['개역개정 본문 확인 필요: 마 9:38'],
};
const lessonPlan = {
  title: '놓치고 있는 한 조각',
  units: [
    { title: '친구가 보이기 시작한다', step_label: '복음 튜브 ① 기도', goal: '학생이 친구를 위해 기도하게 한다.', passage_ref: '마태복음 9:35–38', memory_ref: '마태복음 9:38', focus: '기도', block_ids: ['s1-b2', 's1-b4'] },
    { title: '복음은 소식이에요', step_label: '복음 튜브 ② 전함', goal: '복음을 한 문장으로 말하게 한다.', passage_ref: '요한복음 3:16', memory_ref: '요한복음 3:16', focus: '메시지', block_ids: ['s1-b6'] },
  ],
  notes: [],
};
const lessonUnit = {
  title: '친구가 보이기 시작한다',
  step_label: '복음 튜브 ① 기도',
  goal: '학생이 친구를 위해 날마다 기도하기로 결단하게 한다.',
  passage: { ref: '마태복음 9:35–38', text: '예수께서 모든 도시와 마을에 두루 다니사 … 그러므로 추수하는 주인에게 청하여 추수할 일꾼들을 보내 주소서 하라 하시니라' },
  memory: { ref: '마태복음 9:38', text: '그러므로 추수하는 주인에게 청하여 추수할 일꾼들을 보내 주소서 하라 하시니라' },
  materials: ['기도 카드', '필기도구'],
  devotion: '나는 학생들의 친구를 위해 기도한 적이 있는가. 먼저 내 마음을 돌아본다.',
  open: { minutes: 7, teacher: '짝을 지어 질문에 답하게 한다.', student: '요즘 가장 자주 만나는 친구는 누구인가요?' },
  word: { minutes: 15, teacher: '본문을 돌아가며 읽는다.', points: [
    { text: '예수님은 무리를 [[보셨어요]].', teacher_note: '‘보다’는 지나치지 않고 멈추어 바라보는 것이다.' },
    { text: '예수님은 그들을 [[불쌍히]] 여기셨어요.', teacher_note: '' },
    { text: '일꾼을 보내 달라고 [[기도]]하라고 하셨어요.', teacher_note: '' },
  ] },
  share: { minutes: 10, questions: [{ q: '친구를 위해 기도해 본 적이 있나요?', help: '교사가 먼저 짧게 나눈다.' }, { q: '기도하고 싶은 친구는 누구인가요?', help: '' }] },
  challenge: { minutes: 8, teacher: '이름을 적은 카드를 걷지 않고 각자 가져가게 한다.', student: '이번 주에 기도할 친구 세 명의 이름을 적고, 기도한 날에 표시해요.', kind: 'friends' },
  close: { minutes: 5, commitment: '저는 이번 주 친구를 위해 날마다 [[기도]]할게요.', teacher: '결단 문장을 함께 읽고 기도로 마친다.' },
  momentum: { teacher: '기도하는 친구에게 다음 주 모임 초대 카드를 건네게 한다.', card_front: '누군가 당신을 위해 기도하고 있어요' },
  short_version: '열기를 줄이고 나누기 질문을 하나만 한다.',
  notes: [],
};
module.exports = { trainingPlan, trainingUnit, lessonPlan, lessonUnit };
