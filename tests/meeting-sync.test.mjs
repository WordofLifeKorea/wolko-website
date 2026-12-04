// 모임 기록 → 첫 화면 공지 · 기도제목 반영 규칙 (functions/lib/meetingSync.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { MEETING_NAME, meetingBase, isLatestMeeting, buildMeetingNotices, nextNotices, nextPrayers, syncMeeting, unsyncMeeting } from '../functions/lib/meetingSync.js';
import { viewPrayers } from '../functions/lib/prayers.js';

const NOW = Date.parse('2026-12-04T03:00:00Z');
const KO = '## 광고\n- 수련회 신청\n## 일정\n- 12/9(화) 운영위원회\n## 할 일\n- [ ] 영수증\n## 기도제목\n- 제주 캠프\n- 건강';
const EN = '## Announcements\n- Retreat sign-up\n## Schedule\n- 12/9 (Tue) board\n## To-do\n- [ ] Receipts\n## Prayer\n- Jeju camp\n- Health';
const rec = (o = {}) => ({ id: 'd1', date: '2026-12-02', notes: KO, en: { notes: EN }, campus: 'wolko', ...o });

function kv(seed = {}) {
  const store = new Map(Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)]));
  return { store, env: { CAMP_KV: { async get(k, t) { const v = store.get(k); return v == null ? null : (t === 'json' ? JSON.parse(v) : v); }, async put(k, v) { store.set(k, v); } } }, read: k => JSON.parse(store.get(k) || 'null') };
}

test('원문 구역마다 공지, 같은 순번 영어판은 tr(human)', () => {
  const n = buildMeetingNotices(rec(), { now: NOW, byEmail: 'hkim3@wol.org' });
  assert.equal(n.length, 3);
  assert.deepEqual(n.map(x => x.title), ['광고', '일정', '할 일']);
  assert.deepEqual(n[0].tr, { lang: 'en', title: 'Announcements', text: '- Retreat sign-up', human: true });
  assert.equal(n[2].body, '☐ 영수증');
  for (const x of n) {
    assert.equal(x.by, MEETING_NAME.ko);
    assert.equal(x.pinned, false);
    assert.equal(x.dueDate, '');
    assert.equal(x.campus, 'wolko');
    assert.equal(x.weekStart, '2026-11-30');
    assert.equal(x.byEmail, 'hkim3@wol.org');
    assert.equal(x.source.devotionId, 'd1');
  }
});

test('짝이 없는 소제목은 tr 없이', () => {
  const n = buildMeetingNotices(rec({ en: { notes: '## Announcements\n- a\n## Schedule\n- b' } }), { now: NOW });
  assert.ok(n[1].tr);
  assert.equal(n[2].tr, undefined);
});

test('영어만 있는 기록은 영어가 원문', () => {
  const item = rec({ notes: '', en: { notes: '## Announcements\n- a\n## Prayer\n- b' } });
  assert.equal(meetingBase(item).lang, 'en');
  const n = buildMeetingNotices(item, { now: NOW });
  assert.deepEqual(n.map(x => [x.title, x.body, x.tr]), [['Announcements', '- a', undefined]]);
  const { list, action } = nextPrayers([], item, { now: NOW });
  assert.equal(action, 'added');
  assert.equal(list[0].title, 'Staff meeting prayer requests · Dec 2');
  assert.equal(list[0].text, '- b');
  assert.equal(list[0].tr, undefined);
});

test('교체: 그 소속 + all 의 고정 안 된 공지만 빠진다', () => {
  const old = [
    { id: 'a', campus: 'wolko', pinned: true, body: 'x' }, { id: 'b', campus: 'wolko', body: 'x' }, { id: 'c', campus: 'all', body: 'x' },
    { id: 'j', campus: 'jeju', body: 'x' }, { id: 'o', body: 'x' }, { id: 'jp', campus: 'jeju', pinned: true, body: 'x' },
  ];
  const fresh = [{ id: 'n1', body: 'new' }];
  assert.deepEqual(nextNotices(old, rec(), { replaceBoard: true, fresh }).map(n => n.id), ['n1', 'a', 'j', 'jp']);
  assert.deepEqual(nextNotices(old, rec({ campus: 'jeju' }), { replaceBoard: true, fresh }).map(n => n.id), ['n1', 'a', 'b', 'o', 'jp']);
});

test('교체 아님: 같은 출처 공지만 바뀐다', () => {
  const old = [{ id: 's', source: { devotionId: 'd1' }, body: 'x' }, { id: 'b', campus: 'wolko', body: 'x' }, { id: 'o2', source: { devotionId: 'd2' }, body: 'x' }];
  assert.deepEqual(nextNotices(old, rec(), { replaceBoard: false, fresh: [{ id: 'n1' }] }).map(n => n.id), ['n1', 'b', 'o2']);
});

test('가장 최근 판정: 같은 소속 · 광고 구역 있는 기록만, 같은 날은 최근', () => {
  const item = rec();
  const list = [item,
    { id: 'j', date: '2026-12-03', notes: '## 광고\n- a', campus: 'jeju' },
    { id: 'p', date: '2026-12-03', notes: '## 기도\n- a', campus: 'wolko' },
    { id: 's', date: '2026-12-02', notes: '## 광고\n- a' },             // 소속 없음 = 평택, 같은 날
    { id: 'old', date: '2026-11-25', notes: '## 광고\n- a', campus: 'wolko' }];
  assert.equal(isLatestMeeting(list, item), true);
  assert.equal(isLatestMeeting([...list, { id: 'n', date: '2026-12-03', notes: '', en: { notes: '- a' }, campus: 'wolko' }], item), false, '영어 광고만 있는 더 새 기록');
  assert.equal(isLatestMeeting(list, rec({ notes: '## 기도\n- a', en: null })), false, '광고 구역 없음');
});

test('기도제목: 고치면 prayedBy · createdAt 유지, 기도 구역이 없어지면 removed', () => {
  const first = nextPrayers([{ id: 'other', title: 't', createdAt: 'x' }], rec(), { now: NOW });
  assert.equal(first.action, 'added');
  const p = first.list[0];
  assert.equal(p.title, '12월 2일 스태프 모임 기도제목');
  assert.equal(p.text, '- 제주 캠프\n- 건강');
  assert.deepEqual(p.tr, { lang: 'en', title: 'Staff meeting prayer requests · Dec 2', text: '- Jeju camp\n- Health', human: true });
  assert.equal(p.name, '스태프 모임');
  assert.equal(p.owner, undefined);
  assert.deepEqual(p.prayedBy, []);
  p.prayedBy = ['someone'];
  const created = p.createdAt;
  const again = nextPrayers(first.list, rec({ notes: KO.replace('건강', '평안'), en: null }), { now: NOW + 86400000 });
  assert.equal(again.action, 'updated');
  assert.equal(again.list.length, 2);
  assert.equal(again.list[0].text, '- 제주 캠프\n- 평안');
  assert.equal(again.list[0].tr, undefined, '영어판이 없어지면 번역도 뺀다');
  assert.deepEqual(again.list[0].prayedBy, ['someone']);
  assert.equal(again.list[0].createdAt, created);
  const gone = nextPrayers(again.list, rec({ notes: '## 광고\n- a', en: null }), { now: NOW });
  assert.equal(gone.action, 'removed');
  assert.deepEqual(gone.list.map(x => x.id), ['other']);
  assert.equal(nextPrayers([], rec({ notes: '## 광고\n- a', en: null }), { now: NOW }).action, 'none');
});

test('viewPrayers: 모임 기도제목은 nameEn · trHuman', () => {
  const { list } = nextPrayers([], rec(), { now: NOW });
  const v = viewPrayers([...list, { id: 'x', title: 't', text: '', name: '안나', createdAt: '2026-12-01', tr: { lang: 'en', title: 'T', text: '' } }], 'owner', false);
  assert.equal(v[0].nameEn, 'Staff meeting');
  assert.equal(v[0].trHuman, true);
  assert.equal(v[0].canEdit, false);
  assert.equal(v[1].nameEn, '');
  assert.equal(v[1].trHuman, false);
});

test('syncMeeting: 권한 + 최근이면 공지판 교체(KV 한 번씩), boardReplaced', async () => {
  const t = kv({ 'portal:notices': [{ id: 'p', pinned: true, campus: 'wolko', body: 'x' }, { id: 'b', campus: 'wolko', body: 'x' }] });
  const puts = [];
  const put = t.env.CAMP_KV.put; t.env.CAMP_KV.put = async (k, v) => { puts.push(k); return put(k, v); };
  const item = rec();
  const out = await syncMeeting(t.env, { item, list: [item], canReplace: true, byEmail: 'a@wol.org', now: NOW });
  assert.deepEqual(out, { notices: 3, prayers: 'added', boardReplaced: true });
  assert.deepEqual(t.read('portal:notices').map(n => n.title || n.id), ['광고', '일정', '할 일', 'p']);
  assert.deepEqual(puts.sort(), ['portal:notices', 'portal:prayers']);
});

test('syncMeeting: 권한 없으면 기도제목만, 이미 반영된 기록은 권한 없이도 자기 공지만 다시 맞춘다', async () => {
  const t = kv({ 'portal:notices': [{ id: 'b', campus: 'wolko', body: 'x' }, { id: 's', source: { devotionId: 'd1' }, campus: 'wolko', body: 'old' }] });
  const item = rec();
  assert.deepEqual(await syncMeeting(t.env, { item, list: [item], canReplace: false, now: NOW }), { notices: 0, prayers: 'added' });
  assert.equal(t.read('portal:notices').length, 2);
  item.boardReplaced = true;
  const out = await syncMeeting(t.env, { item, list: [item], canReplace: false, now: NOW });
  assert.equal(out.notices, 3);
  assert.equal(out.prayers, 'updated');
  assert.equal(out.boardReplaced, undefined, '공지판을 다시 비우지 않았다');
  assert.deepEqual(t.read('portal:notices').map(n => n.id).slice(3), ['b']);
});

test('syncMeeting: KV 오류는 던지지 않고 error', async () => {
  const t = kv();
  t.env.CAMP_KV.put = async () => { throw new Error('kv down'); };
  const out = await syncMeeting(t.env, { item: rec(), list: [rec()], canReplace: true, now: NOW });
  assert.equal(out.error, '첫 화면 반영에 실패했어요.');
});

test('unsyncMeeting: 같은 출처 공지 · 기도제목만 지운다', async () => {
  const t = kv({ 'portal:notices': [{ id: 's', source: { devotionId: 'd1' }, body: 'x' }, { id: 'b', body: 'x' }], 'portal:prayers': [{ id: 'mp', title: 't', source: { devotionId: 'd1' } }, { id: 'q', title: 'q' }] });
  assert.deepEqual(await unsyncMeeting(t.env, 'd1'), { notices: 1, prayers: 'removed' });
  assert.deepEqual(t.read('portal:notices').map(n => n.id), ['b']);
  assert.deepEqual(t.read('portal:prayers').map(n => n.id), ['q']);
  assert.deepEqual(await unsyncMeeting(t.env, 'none'), { notices: 0, prayers: 'none' });
});

test('검토: 영어로만 쓰고 한국어가 자동 번역된 기록은 영어가 원문', () => {
  const item = rec({ notes: '## 광고\n- 기계 번역', en: { notes: '## Announcements\n- written' }, auto: { en: [], ko: ['notes'] } });
  assert.equal(meetingBase(item).lang, 'en');
  const n = buildMeetingNotices(item, { now: NOW });
  assert.equal(n[0].title, 'Announcements');
  assert.deepEqual(n[0].tr, { lang: 'ko', title: '광고', text: '- 기계 번역', human: true });
});

test('검토: 손으로 제목을 바꾼 모임 공지도 같은 소제목으로 겹쳐 만들지 않는다(source.heading)', async () => {
  const item = rec();
  assert.equal(buildMeetingNotices(item, { now: NOW })[1].source.heading, '일정');
  const t = kv({ 'portal:notices': [{ id: 'r', title: '12월 일정', body: 'x', editedAt: 'y', campus: 'wolko', source: { devotionId: 'd1', heading: '일정' } }] });
  item.boardReplaced = true;
  await syncMeeting(t.env, { item, list: [item], canReplace: true, now: NOW });
  assert.deepEqual(t.read('portal:notices').map(n => n.title), ['광고', '할 일', '12월 일정']);
});

// 반영 기능이 들어가기 전에 올린 기록 — 첫 화면을 열 때 한 번 소급 반영(backfillMeetingSync)
import { backfillMeetingSync } from '../functions/lib/devotions.js';
import { isRecentPrayer } from '../functions/lib/prayers.js';

test('소급 반영: 기능 전에 올린 기록은 공지(공지판은 그대로) · 기도제목이 한 번 들어가고 synced 표시, 두 번째부터는 읽기만', async () => {
  const old = rec({ createdAt: '2026-12-02T12:00:00Z' });
  const older = rec({ id: 'd0', date: '2026-11-25', createdAt: '2026-11-25T12:00:00Z' });
  const fresh = rec({ id: 'd2', date: '2026-12-04', campus: 'jeju', createdAt: '2026-12-04T05:00:00Z', notes: '## 기도\n- 새 기록' });
  const t = kv({ 'portal:devotions': [fresh, old, older], 'portal:notices': [{ id: 'b', campus: 'wolko', body: 'x', weekStart: '2026-11-30' }] });
  assert.equal(await backfillMeetingSync(t.env, { now: NOW }), 2);
  const notices = t.read('portal:notices');
  assert.deepEqual(notices.map(n => n.title || n.id), ['광고', '일정', '할 일', 'b'], '가장 최근 모임 공지만, 있던 공지는 지우지 않는다');
  assert.ok(notices.slice(0, 3).every(n => n.source.devotionId === 'd1' && n.weekStart === '2026-11-30'));
  const prayers = t.read('portal:prayers');
  assert.deepEqual(prayers.map(p => p.source.devotionId).sort(), ['d0', 'd1'], '기능 뒤에 올린 기록은 건드리지 않는다');
  assert.equal(prayers.find(p => p.source.devotionId === 'd1').createdAt, '2026-12-02T12:00:00.000Z', '올린 시각은 기록을 올린 시각');
  assert.equal(isRecentPrayer(prayers.find(p => p.source.devotionId === 'd1'), NOW), true);
  assert.equal(isRecentPrayer(prayers.find(p => p.source.devotionId === 'd0'), NOW), false, '1주일 지난 모임 기도제목은 첫 화면에 안 나온다');
  const list = t.read('portal:devotions');
  assert.deepEqual(list.map(d => [d.id, !!d.synced, !!d.boardReplaced]), [['d2', false, false], ['d1', true, true], ['d0', true, false]]);
  const puts = [];
  const put = t.env.CAMP_KV.put; t.env.CAMP_KV.put = async (k, v) => { puts.push(k); return put(k, v); };
  assert.equal(await backfillMeetingSync(t.env, { now: NOW }), 0);
  assert.deepEqual(puts, [], '두 번째는 쓰지 않는다');
});

test('소급 반영: 1주일이 지난 모임은 가장 최근이어도 공지를 올리지 않는다, 반영 실패면 표시하지 않아 다음에 다시', async () => {
  const t = kv({ 'portal:devotions': [rec({ date: '2026-11-26', createdAt: '2026-11-26T12:00:00Z' })] });
  assert.equal(await backfillMeetingSync(t.env, { now: NOW }), 1);
  assert.equal(t.read('portal:notices'), null);
  assert.equal(t.read('portal:prayers').length, 1);
  const u = kv({ 'portal:devotions': [rec({ createdAt: '2026-12-02T12:00:00Z' })] });
  const put = u.env.CAMP_KV.put; u.env.CAMP_KV.put = async (k, v) => { if (k !== 'portal:devotions') throw new Error('kv down'); return put(k, v); };
  assert.equal(await backfillMeetingSync(u.env, { now: NOW }), 0);
  assert.equal(u.read('portal:devotions')[0].synced, undefined);
});
