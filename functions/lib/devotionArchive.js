/**
 * 디보션 정리본 — 스태프 모임 녹음에서 디보션(말씀) 부분만 정리한 기록. 「디보션」 페이지(/portal/devotion)에 스태프가 올린 기록과 함께 보인다.
 * 새 모임은 맨 위에 하나씩 더한다. 글은 모두 { ko, en } 두 언어로 적는다(화면 언어에 맞춰 보인다).
 *
 * ⚠ 이 저장소는 공개(GitHub)다. 광고 · 일정 · 기도제목 · 감사 제목처럼 사람 이름과 사정이 담긴 모임 기록은 여기에 넣지 말고,
 *   포탈의 「기록 올리기」로 올린다(서버 KV 에만 저장되고 로그인한 스태프에게만 보인다).
 *
 *   id        'meeting-YYYY-MM-DD' (겹치지 않게)
 *   date      모임 날짜 'YYYY-MM-DD'
 *   speaker   디보션을 전한 사람
 *   title     디보션 제목
 *   verse     { ref, text } 본문 말씀 (영어 본문은 ESV)
 *   intro     디보션 도입 요약
 *   points    [{ title, refs, text }] 디보션 요점
 *   closing   마무리 말
 *   note      정리하면서 붙인 안내
 */
export const DEVOTION_ARCHIVE = [
  {
    id: 'meeting-2026-12-02',
    date: '2026-12-02',
    speaker: { ko: 'Mr. Samuel', en: 'Mr. Samuel' },
    title: { ko: '주여, 사람이 무엇이기에', en: 'What is man, that You think of him?' },
    verse: {
      ref: { ko: '시편 144:3', en: 'Psalm 144:3' },
      text: {
        ko: '여호와여 사람이 무엇이기에 주께서 그를 알아 주시며, 인생이 무엇이기에 그를 생각하시나이까',
        en: 'O LORD, what is man that you regard him, or the son of man that you think of him?',
      },
    },
    // 말하듯이 옮겨 적지 않고, 무엇을 나눴는지 정보로 정리한다(줄마다 "- " 로 시작하면 목록으로 보인다). 확실하지 않은 이름 옆에는 (?)
    intro: {
      ko: '- 계기: 환규 형제가 만든 영상을 보다가 떠올린 말씀\n- 30년 동안의 복음 사역도, 월코 합류도 계획한 일이 아님 — 돌아보면 하나님이 미리 준비하신 길(엡 2:8–10)\n- 물음: "사무엘이 무엇이기에, 월코 팀이 무엇이기에 주께서 우리를 생각하시나이까?"\n- 하나님이 하신 일 다섯 가지를 나눔',
      en: '- Prompt: a verse that came to mind while watching the video Hwankyu made\n- Neither 30 years of gospel ministry nor joining WOLKO was planned; looking back, it was a path God prepared (Eph 2:8–10)\n- Question: "What is Samuel, what is the WOLKO team, that You think of us?"\n- Five things God has done',
    },
    points: [
      {
        title: { ko: '하나님이 나를 지으셨다', en: 'The Lord designed me' },
        refs: { ko: '시편 139:13–14', en: 'Psalm 139:13–14' },
        text: {
          ko: '부모가 낳았지만, 크게 보면 하나님이 지으심. 세포 하나에서 뼈 · 눈 · 신경이 제자리를 찾아감. 로봇은 혼과 영을 가질 수 없음 — 신묘막측하게 지음 받음.',
          en: 'Born of parents, yet in the big picture made by God. From one cell, bone, eyes and nerves each find their place. A robot cannot have a soul and spirit; we are fearfully and wonderfully made.',
        },
      },
      {
        title: { ko: '하나님이 나를 구원하시려고 택하셨다', en: 'God chose me to be saved' },
        refs: { ko: '살후 2:13 · 고전 1:27–28 · 요 15:16', en: '2 Thess 2:13 · 1 Cor 1:27–28 · John 15:16' },
        text: {
          ko: '믿은 것은 나지만, 큰 그림에서는 하나님이 택하심. 세상의 미련하고 약한 것을 택하심. 교회를 싫어했으나 군대에서 복음을 듣고 거절할 수 없었음 — 하나님이 하신 일.',
          en: 'I believed, but in the big picture God chose. He chooses what is foolish and weak in the world. Disliked church, yet heard the gospel in the army and could not resist; it was God’s work.',
        },
      },
      {
        title: { ko: '하나님이 우리를 사람 낚는 어부로 만드신다', en: 'He makes us fishers of men' },
        refs: { ko: '마 4:19', en: 'Matt 4:19' },
        text: {
          ko: '"내가 너희를 만들리라" — 스스로 전도자가 된 것이 아님. 복음을 전하려는 마음도 주께서 주심. 월코는 하나님의 일.',
          en: '"I will make you": we did not make ourselves evangelists. Even the desire to share the gospel comes from Him. WOLKO is God’s work.',
        },
      },
      {
        title: { ko: '살아갈 이유와 목적을 주셨다', en: 'He gave us a reason and purpose for living' },
        refs: { ko: '고후 5:15', en: '2 Cor 5:15' },
        text: {
          ko: '구원 전에는 눈을 떴으니 살았음. 지금은 나를 위해 죽고 다시 사신 분을 위해 일어남. 억만장자도 동전 하나 가져가지 못하지만, 우리에게는 그리스도와 영원히 함께할 영혼들이 있음.',
          en: 'Before salvation, living simply because of waking up. Now, waking up for Him who died and rose for us. A billionaire takes nothing with him; we have Christ and the souls who will be with us forever.',
        },
      },
      {
        title: { ko: '주님이 나를 사랑하시고 영원히 함께하신다', en: 'The Lord loves me and will be with me forever' },
        refs: { ko: '갈 2:20 · 살전 4:17', en: 'Gal 2:20 · 1 Thess 4:17' },
        text: {
          ko: '아버지 하나님은 아들을, 아들은 자기 목숨을 나를 위해 주심 — 조건 없는 사랑. 항상 주와 함께 있게 됨.',
          en: 'The Father gave His Son, and the Son gave Himself for me: unconditional love. We will always be with the Lord.',
        },
      },
    ],
    closing: {
      ko: '정리: 월코 팀은 하나님의 일. "내가 너희를 만들리라" — 우리는 그 안에 있을 뿐.',
      en: 'Summary: the WOLKO team is God’s work. "I will make you"; we are simply in Him.',
    },
    note: {
      ko: '녹음에서 디보션 부분만 정리함. 같은 날 광고와 나눔은 이 날짜 아래에 함께 있음.',
      en: 'Devotion part only, summarized from the recording. That day’s announcements and sharing are under the same date.',
    },
  },
];
