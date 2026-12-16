'use strict';
// 책자·정리 시험용 예시 프로젝트 (가상의 내용)
module.exports = () => ({
  id: 'sample-1', title: '복음을 전하는 용기', sourceName: 'Dare to Share Module 1.docx',
  booklet: { subtitle: '청소년과 함께하는 다섯 번의 전도 훈련', series: 'DARE TO SHARE 한국어판', originalCredit: 'Dare 2 Share Ministries / Word of Life' },
  sections: [
    { id: 's1', title: 'Why Share?', blocks: [
      { id: 's1-b1', type: 'heading', src: 'Why Share?', ko: '왜 복음을 전해야 할까요?', status: 'translated' },
      { id: 's1-b2', type: 'paragraph', src: 'x', ko: '우리가 복음을 전하는 이유는 단순합니다. 하나님께서 먼저 우리를 사랑하셨고, 그 사랑을 받은 사람은 가만히 있을 수 없기 때문입니다. 친구에게 좋은 소식을 알려 주고 싶은 마음처럼, 복음은 **나누어질 때** 더 분명해집니다.', status: 'translated' },
      { id: 's1-b3', type: 'paragraph', src: 'x', ko: '많은 청소년이 전도를 어렵게 느낍니다. 무슨 말을 해야 할지 모르고, 친구와 사이가 어색해질까 걱정합니다. 이 과에서는 그런 두려움을 솔직하게 꺼내 놓고, 하나님께서 우리에게 주신 용기를 함께 살펴봅니다.', status: 'translated' },
      { id: 's1-b4', type: 'scripture', src: 'x', ko: '"하나님이 세상을 이처럼 사랑하사 독생자를 주셨으니 이는 그를 믿는 자마다 멸망하지 않고 영생을 얻게 하려 하심이라" (요 3:16)', status: 'translated' },
      { id: 's1-b5', type: 'subheading', src: 'x', ko: '복음은 소식입니다', status: 'translated' },
      { id: 's1-b6', type: 'paragraph', src: 'x', ko: '복음은 우리가 지켜야 할 규칙이 아니라, 이미 일어난 일을 알리는 소식입니다. 예수님께서 우리 죄를 대신 지시고 십자가에서 죽으셨다가 다시 살아나셨습니다.', status: 'translated' },
      { id: 's1-b7', type: 'list', src: 'x', ko: '하나님은 우리를 사랑하십니다.', status: 'translated' },
      { id: 's1-b8', type: 'list', src: 'x', ko: '우리는 죄 때문에 하나님과 멀어졌습니다.', status: 'translated' },
      { id: 's1-b9', type: 'list', src: 'x', ko: '예수님께서 그 길을 다시 여셨습니다.', status: 'translated' },
      { id: 's1-b10', type: 'note', src: 'x', ko: '인도자 노트: 학생들이 자기 경험을 편하게 이야기하도록 먼저 리더의 이야기를 짧게 나누어 주세요.', status: 'translated' },
      { id: 's1-b11', type: 'question', src: 'x', ko: '복음을 전하려다 망설였던 적이 있나요? 그때 무엇이 가장 걱정되었나요?', status: 'translated' },
      { id: 's1-b12', type: 'question', src: 'x', ko: '요한복음 3장 16절에서 가장 마음에 와닿는 단어는 무엇인가요?', status: 'translated' },
    ] },
    { id: 's2', title: 'The Message', blocks: [
      { id: 's2-b1', type: 'heading', src: 'The Message', ko: '우리가 전할 메시지', status: 'translated' },
      { id: 's2-b2', type: 'paragraph', src: 'x', ko: '이번 과에서는 복음의 핵심을 친구에게 쉽게 설명하는 방법을 배웁니다.', status: 'translated' },
    ] },
  ],
});
