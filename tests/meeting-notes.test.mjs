// 모임 기록 광고 · 기도제목 나누기 규칙 (functions/lib/meetingNotes.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitSections, hasNoticeZone, noticesFromNotes, prayerTextFromNotes, meetingPrayerTitle, PRAYER_HEADING } from '../functions/lib/meetingNotes.js';

const NOTES = '첫 줄 광고\n## 일정\n- 12/9(화) 운영위원회\n\n## 할 일\n- [ ] 영수증 내기\n- [x] 차량 반납\n## 기도제목\n- 제주 캠프 준비\n- 건강';

test('소제목마다 구역, 기도/pray 소제목은 기도 구역, 소제목 전 줄은 광고', () => {
  const s = splitSections(NOTES);
  assert.deepEqual(s.map(x => [x.heading, x.kind]), [['광고', 'notice'], ['일정', 'notice'], ['할 일', 'notice'], ['기도제목', 'prayer']]);
  assert.equal(splitSections('x', 'en')[0].heading, 'Announcements');
  assert.equal(splitSections('## Prayer Requests\n- a')[0].kind, 'prayer');
  assert.ok(PRAYER_HEADING.test('PRAY'));
  assert.deepEqual(splitSections('## 빈 칸\n\n## 일정\n- a').map(x => x.heading), ['일정'], '줄이 없는 구역은 버린다');
  assert.deepEqual(splitSections(''), []);
});

test('공지: 소제목 하나 = 공지 하나, 할 일은 ☐/☑, 길이 제한', () => {
  const n = noticesFromNotes(NOTES, 'ko');
  assert.equal(n.length, 3);
  assert.deepEqual(n[0], { title: '광고', body: '첫 줄 광고' });
  assert.deepEqual(n[2], { title: '할 일', body: '☐ 영수증 내기\n☑ 차량 반납' });
  const long = noticesFromNotes('## ' + '가'.repeat(80) + '\n' + '나'.repeat(700), 'ko')[0];
  assert.equal(long.title.length, 60);
  assert.equal(long.body.length, 600);
});

test('기도제목: 기도 구역 항목을 「- 항목」 줄로, 없으면 빈 글', () => {
  assert.equal(prayerTextFromNotes(NOTES), '- 제주 캠프 준비\n- 건강');
  assert.equal(prayerTextFromNotes('## 기도\n- [ ] 가\n나'), '- 가\n- 나');
  assert.equal(prayerTextFromNotes('## 광고\n- x'), '');
  assert.equal(hasNoticeZone('## 기도\n- a'), false);
  assert.equal(hasNoticeZone(NOTES), true);
  assert.equal(hasNoticeZone(''), false);
});

test('모임 기도제목 제목', () => {
  assert.equal(meetingPrayerTitle('2026-12-02', 'ko'), '12월 2일 스태프 모임 기도제목');
  assert.equal(meetingPrayerTitle('2026-12-02', 'en'), 'Staff meeting prayer requests · Dec 2');
});

test('들여 쓴 줄(항목 아래 번역 줄 등)은 위 항목에 붙는다 — 공지는 들여쓰기 그대로, 기도제목은 같은 항목 안', () => {
  const notes = '## 광고\n- 수련회 신청\n  Retreat sign-up\n## 기도제목\n- 건강\n  Health\n  - 하위 항목';
  assert.equal(noticesFromNotes(notes, 'ko')[0].body, '- 수련회 신청\n  Retreat sign-up');
  assert.equal(prayerTextFromNotes(notes), '- 건강\n  Health\n  - 하위 항목');
  assert.equal(splitSections('  ## 일정\n- a')[0].heading, '일정', '들여 쓴 소제목도 소제목');
});

test('붙여 넣은 「■ 」 줄과 # · ### 소제목도 화면과 똑같이 구역으로 나눈다', () => {
  const s = splitSections('■ 일정\n- 12/9 회의\n### 기도제목\n- 건강\n# 할 일\n- 포스터');
  assert.deepEqual(s.map(x => [x.heading, x.kind]), [['일정', 'notice'], ['기도제목', 'prayer'], ['할 일', 'notice']]);
  assert.deepEqual(splitSections('##일정\n- a').map(x => x.heading), ['광고'], '빈칸 없는 「##일정」은 화면처럼 소제목이 아니다');
});

test('감사제목은 기도제목 구역(행사 소제목은 광고), 감사제목이 섞이면 첫 화면 기도제목에 소제목 줄', () => {
  for (const h of ['감사제목', '감사 제목', '감사나눔', '감사', '감사:', '감사한 일', '감사한 것', '감사할 일', '감사거리', '감사함', '감사해요', '감사 내용', 'Thanksgiving', 'Thanksgiving:', 'Thanksgiving items', 'Thanksgiving Sharing', 'Thanks', 'Gratitude', 'Things we are grateful for', 'Prayer & Thanks']) assert.ok(PRAYER_HEADING.test(h), h);
  for (const h of ['추수감사절 식사', 'Thanksgiving dinner', '회계 감사', '회계 감사 내용', '감사 내용 보고', '광고', 'Schedule']) assert.ok(!PRAYER_HEADING.test(h), h);
  assert.equal(prayerTextFromNotes('## 감사제목\n- 캠프\n## 기도제목\n- 건강'), '감사제목\n- 캠프\n기도제목\n- 건강');
  assert.equal(prayerTextFromNotes('## 감사\n- 캠프'), '감사\n- 캠프');
  assert.equal(prayerTextFromNotes('## 기도제목\n- 건강'), '- 건강', '기도 구역 하나면 소제목 줄 없이 그대로');
  assert.deepEqual(noticesFromNotes('## 광고\n- a\n## 감사제목\n- b').map(n => n.title), ['광고']);
});
