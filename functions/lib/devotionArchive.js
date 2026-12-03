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
    intro: {
      ko: '환규 형제가 만든 영상을 보다가 울면서 이 말씀을 떠올렸어요. 30년 동안 복음을 전하게 될 줄도, 월코에 들어오게 될 줄도 계획하지 않았지만, 돌아보니 모두 하나님이 미리 준비하신 길이었어요(엡 2:8–10). "사무엘이 무엇이기에, 월코 팀이 무엇이기에 주께서 우리를 생각하시나이까?" 그리고 하나님이 내 삶에 하신 일 다섯 가지를 나눴어요.',
      en: 'Watching the video Hwankyu made, Samuel cried and thought of this verse. He never planned to preach the gospel for 30 years or to join Word of Life Korea, but looking back, it was the path God prepared (Eph 2:8–10). "What is Samuel, what is the WOLKO team, that You think of us?" Then he shared five things God has done.',
    },
    points: [
      {
        title: { ko: '하나님이 나를 지으셨다', en: 'The Lord designed me' },
        refs: { ko: '시편 139:13–14', en: 'Psalm 139:13–14' },
        text: {
          ko: '작게 보면 부모님이 나를 낳았지만, 크게 보면 하나님이 나를 지으셨어요. 세포 하나에서 시작해 뼈로, 눈으로, 신경으로 제자리를 찾아가요. 로봇은 영혼과 영을 가질 수 없어요. 나는 신묘막측하게 지음 받았어요.',
          en: 'In the small picture my parents made me; in the big picture God made me. From one cell, each cell finds its place: bone, eye, nerves. A robot cannot have a soul and spirit. I am fearfully and wonderfully made.',
        },
      },
      {
        title: { ko: '하나님이 나를 구원하시려고 택하셨다', en: 'God chose me to be saved' },
        refs: { ko: '살후 2:13 · 고전 1:27–28 · 요 15:16', en: '2 Thess 2:13 · 1 Cor 1:27–28 · John 15:16' },
        text: {
          ko: '내가 믿었지만, 큰 그림에서는 하나님이 택하셨어요. 세상의 미련한 것과 약한 것을 택하셨어요. 교회도 싫어하던 내가 군대에서 복음을 듣고 마음이 움직여 거절할 수 없었어요. 나중에 보니 하나님이 하신 일이었어요.',
          en: 'I believed, but in the big picture He chose. He chose what is foolish and weak in the world. I didn’t even like church, but in the army the gospel moved my heart and I could not resist. Later I saw it was God’s work.',
        },
      },
      {
        title: { ko: '하나님이 우리를 사람 낚는 어부로 만드신다', en: 'He makes us fishers of men' },
        refs: { ko: '마 4:19', en: 'Matt 4:19' },
        text: {
          ko: '"내가 너희를 만들리라." 우리가 스스로 전도자가 된 게 아니에요. 복음을 전하고 싶은 마음의 불도 주님이 주셨어요. 월코는 하나님의 일이에요.',
          en: '"I will make you." We did not make ourselves evangelists. Even the fire to share the gospel is from Him. WOLKO is God’s work.',
        },
      },
      {
        title: { ko: '살아갈 이유와 목적을 주셨다', en: 'He gave us a reason and purpose for living' },
        refs: { ko: '고후 5:15', en: '2 Cor 5:15' },
        text: {
          ko: '구원받기 전에는 눈을 떴으니 살았어요. 이제는 아침마다 왜 일어나는지 알아요. 나를 위해 죽고 다시 사신 분을 위해서예요. 억만장자도 동전 하나 가져가지 못하지만, 우리에게는 그리스도와 영원히 함께할 영혼들이 있어요.',
          en: 'Before salvation I lived just because I woke up. Now I know why I wake up: for Him who died and rose for me. A billionaire can’t take a dime with him, but we have Christ and the souls who will be with us forever.',
        },
      },
      {
        title: { ko: '주님이 나를 사랑하시고 영원히 함께하신다', en: 'The Lord loves me and will be with me forever' },
        refs: { ko: '갈 2:20 · 살전 4:17', en: 'Gal 2:20 · 1 Thess 4:17' },
        text: {
          ko: '자녀를 위해 시간과 마음을 다 쏟는 아버지들처럼, 아버지 하나님은 아들을 주셨고 아들은 나를 위해 자기 목숨을 주셨어요. 그 사랑은 조건이 없어요. 그리고 우리는 항상 주와 함께 있을 거예요.',
          en: 'Like fathers who give everything for their children, God the Father gave His Son, and the Son gave Himself for me. His love is unconditional, and we will always be with the Lord.',
        },
      },
    ],
    closing: {
      ko: '월코 팀은 하나님의 일입니다. "내가 너희를 만들리라" 하셨고, 우리는 그 안에 있을 뿐입니다.',
      en: 'The WOLKO team is His work. He said, "I will make you." We are just in Him.',
    },
    note: {
      ko: '녹음으로 정리한 디보션이에요. 이날 광고와 나눔은 같은 날짜의 스태프 기록에 있어요.',
      en: 'Summarized from the recording. That day’s announcements and sharing are in the staff notes with the same date.',
    },
  },
];
