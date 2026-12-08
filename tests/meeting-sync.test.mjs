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
import { backfillMeetingSync, devotionOwner, BACKFILL_DONE_KEY, addDevotion, editDevotion } from '../functions/lib/devotions.js';
import { isRecentPrayer } from '../functions/lib/prayers.js';

/** 같은 키를 1초 안에 두 번 쓰면 실패하는 KV(Cloudflare KV 규칙) + 계정 목록(list) */
function strictKv(seed = {}, accounts = []) {
  const t = kv(seed);
  for (const a of accounts) t.store.set(`hub:account:${a.email}`, JSON.stringify(a));
  const put = t.env.CAMP_KV.put, written = new Set(), puts = [];
  t.env.CAMP_KV.put = async (k, v) => { if (written.has(k)) throw new Error('KV PUT failed: 429 Too Many Requests'); written.add(k); puts.push(k); return put(k, v); };
  t.env.CAMP_KV.list = async ({ prefix }) => ({ keys: [...t.store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true });
  t.env.ADMIN_PASSWORD = 'test-secret';
  t.puts = puts;
  t.nextSecond = () => written.clear();
  return t;
}
const ADMIN = 'hkim3@wol.org', STAFF = 'staff@wol.org', JEJU = 'jejustaff@wol.org';
const ACCOUNTS = [{ email: ADMIN, campus: 'wolko' }, { email: STAFF, campus: 'wolko' }, { email: JEJU, campus: 'jeju' }];
const owner = email => devotionOwner({ ADMIN_PASSWORD: 'test-secret' }, email);
const oldRec = async (o, email = ADMIN) => { const r = rec({ createdAt: '2026-12-02T02:00:00Z', ...o, owner: await owner(email) }); delete r.campus; if (o.campus) r.campus = o.campus; return r; };

test('소급 반영: 여러 기록을 한 번에(같은 키는 한 번씩만 쓴다), 최근 모임 공지(공지판은 그대로) · 기도제목, synced 표시, 끝나면 표시 키만 읽는다', async () => {
  const d1 = await oldRec({ id: 'd1' });
  const d0 = await oldRec({ id: 'd0', date: '2026-11-25', createdAt: '2026-11-25T12:00:00Z' });
  const dm = await oldRec({ id: 'dm', date: '2026-11-18', createdAt: '2026-11-18T12:00:00Z' });
  const fresh = rec({ id: 'd2', date: '2026-12-04', campus: 'jeju', createdAt: '2026-12-04T05:00:00Z', notes: '## 기도\n- 새 기록', synced: 2 });
  const t = strictKv({ 'portal:devotions': [fresh, d1, d0, dm], 'portal:notices': [{ id: 'b', campus: 'wolko', body: 'x', weekStart: '2026-11-30' }] }, ACCOUNTS);
  assert.equal(await backfillMeetingSync(t.env, { now: NOW }), 3);
  assert.deepEqual(t.puts.sort(), ['portal:devotions', 'portal:notices', 'portal:prayers']);
  const notices = t.read('portal:notices');
  assert.deepEqual(notices.map(n => n.title || n.id), ['광고', '일정', '할 일', 'b'], '가장 최근 모임 공지만, 있던 공지는 지우지 않는다');
  assert.ok(notices.slice(0, 3).every(n => n.source.devotionId === 'd1' && n.weekStart === '2026-11-30' && n.campus === 'wolko'));
  const prayers = t.read('portal:prayers'), p = id => prayers.find(x => x.source.devotionId === id);
  assert.deepEqual(prayers.map(x => x.source.devotionId).sort(), ['d0', 'd1', 'dm'], '지금 규칙으로 반영한 기록(synced: 2)은 건드리지 않는다');
  assert.equal(p('d1').createdAt, '2026-12-02T02:00:00.000Z', '올린 시각은 기록을 올린 시각');
  assert.equal(isRecentPrayer(p('d1'), NOW), true);
  assert.equal(isRecentPrayer(p('d0'), NOW), false, '1주일 지난 모임 기도제목은 첫 화면에 안 나온다');
  const list = t.read('portal:devotions');
  assert.deepEqual(list.map(d => [d.id, !!d.synced, !!d.boardReplaced, d.campus]), [['d2', true, false, 'jeju'], ['d1', true, true, 'wolko'], ['d0', true, false, 'wolko'], ['dm', true, false, 'wolko']]);
  t.nextSecond(); t.puts.length = 0;
  assert.equal(await backfillMeetingSync(t.env, { now: NOW }), 0);
  assert.deepEqual(t.puts, [BACKFILL_DONE_KEY]);
  t.nextSecond(); t.puts.length = 0;
  const get = t.env.CAMP_KV.get, reads = [];
  t.env.CAMP_KV.get = async (k, ty) => { reads.push(k); return get(k, ty); };
  assert.equal(await backfillMeetingSync(t.env, { now: NOW }), 0);
  assert.deepEqual([reads, t.puts], [[BACKFILL_DONE_KEY], []], '끝난 뒤로는 작은 키 하나만 읽는다');
});

test('소급 반영: 기록이 limit 개보다 많아도 가장 최근 모임부터', async () => {
  const recs = [];
  for (let i = 0; i < 5; i++) recs.push(await oldRec({ id: 'x' + i, date: `2026-11-2${i}`, createdAt: `2026-11-2${i}T12:00:00Z` }));
  recs.push(await oldRec({ id: 'last' }));
  const t = strictKv({ 'portal:devotions': recs }, ACCOUNTS);
  assert.equal(await backfillMeetingSync(t.env, { now: NOW, limit: 2 }), 2);
  assert.deepEqual(t.read('portal:prayers').map(x => x.source.devotionId).sort(), ['last', 'x4']);
  assert.ok(t.read('portal:notices').every(n => n.source.devotionId === 'last'));
});

test('소급 반영: 공지 권한이 없는 사람 · 못 찾은 사람의 기록은 기도제목만, 옛 제주 기록은 제주 소속으로, 1주일 지난 모임은 공지 없음', async () => {
  const t = strictKv({ 'portal:devotions': [await oldRec({ id: 's' }, STAFF)] }, ACCOUNTS);
  await backfillMeetingSync(t.env, { now: NOW });
  assert.equal(t.read('portal:notices'), null);
  assert.equal(t.read('portal:prayers').length, 1);
  const u = strictKv({ 'portal:devotions': [rec({ id: 'n', createdAt: '2026-12-02T02:00:00Z', owner: 'unknown' })] }, ACCOUNTS);
  await backfillMeetingSync(u.env, { now: NOW });
  assert.equal(u.read('portal:notices'), null);
  assert.equal(u.read('portal:prayers').length, 1);
  // 제주 계정이 올린 옛 기록: 소속을 계정에서 찾는다(공지 권한은 없으니 기도제목만, 소속만 채운다)
  const j = strictKv({ 'portal:devotions': [await oldRec({ id: 'j' }, JEJU), await oldRec({ id: 'w', date: '2026-12-01' })] }, ACCOUNTS);
  await backfillMeetingSync(j.env, { now: NOW });
  assert.deepEqual(j.read('portal:devotions').map(d => d.campus), ['jeju', 'wolko']);
  assert.ok(j.read('portal:notices').every(n => n.source.devotionId === 'w' && n.campus === 'wolko'), '제주 기록이 평택 「가장 최근 모임」을 가로채지 않는다');
  const o = strictKv({ 'portal:devotions': [await oldRec({ id: 'o', date: '2026-11-26', createdAt: '2026-11-26T12:00:00Z' })] }, ACCOUNTS);
  await backfillMeetingSync(o.env, { now: NOW });
  assert.equal(o.read('portal:notices'), null);
  assert.equal(o.read('portal:prayers').length, 1);
});

test('소급 반영: 반영에 실패하면 표시하지 않아 다음에 다시', async () => {
  const t = strictKv({ 'portal:devotions': [await oldRec({ id: 'd1' })] }, ACCOUNTS);
  const put = t.env.CAMP_KV.put; t.env.CAMP_KV.put = async (k, v) => { if (k === 'portal:prayers') throw new Error('kv down'); return put(k, v); };
  assert.equal(await backfillMeetingSync(t.env, { now: NOW }), 0);
  assert.equal(t.read('portal:devotions')[0].synced, undefined);
  assert.equal(t.store.get(BACKFILL_DONE_KEY), undefined);
});

test('올리기 · 고치기: 반영 표시까지 붙여 모임 기록 목록을 한 번만 쓴다(같은 키 두 번 쓰기 없음)', async () => {
  const fetchImpl = async () => { throw new Error('offline'); };
  const t = strictKv({}, ACCOUNTS);
  const session = { email: ADMIN, role: 'admin', name: 'Admin' };
  const { item, sync } = await addDevotion(t.env, session, { date: '2026-12-03', notes: '## 광고\n- 새 공지' }, NOW, { fetchImpl });
  assert.equal(sync.error, undefined);
  assert.equal(t.read('portal:devotions')[0].boardReplaced, true);
  assert.equal(t.read('portal:notices').length, 1);
  // 기능 전에 올린 기록을 고치면 synced 도 같이(한 번에) 저장된다
  const u = strictKv({ 'portal:devotions': [await oldRec({ id: 'd1' }, STAFF)] }, ACCOUNTS);
  const out = await editDevotion(u.env, { email: STAFF, role: 'counselor', name: 'S' }, 'd1', { date: '2026-12-02', notes: KO }, NOW, { fetchImpl });
  assert.equal(out.ok, true);
  assert.equal(u.read('portal:devotions')[0].synced, 2);
  assert.equal(u.read('portal:notices'), null, '공지 권한이 없으면 고쳐도 공지는 그대로');
  assert.ok(item.id);
});

test('소급 반영: 소속을 모르는 옛 기록(올린 사람을 못 찾음)은 평택 「가장 최근 모임」 판단에서 빠진다', async () => {
  const unknown = rec({ id: 'u', date: '2026-12-03', createdAt: '2026-12-03T02:00:00Z', owner: 'gone' }); delete unknown.campus;
  const t = strictKv({ 'portal:devotions': [unknown, await oldRec({ id: 'w' })] }, ACCOUNTS);
  assert.equal(await backfillMeetingSync(t.env, { now: NOW }), 2);
  assert.ok(t.read('portal:notices').length && t.read('portal:notices').every(n => n.source.devotionId === 'w'));
  assert.equal(t.read('portal:prayers').length, 2);
});

test('규칙 버전: 감사제목을 공지로 반영했던 기록(synced: true)은 한 번 다시 — 감사 공지는 빠지고 기도제목에 소제목 줄로, 「함께 기도해요」 · 올린 시각은 그대로', async () => {
  const notes = '## 광고\n- 수련회\n## 감사제목\n- 캠프 무사히\n## 기도제목\n- 건강';
  const d = { ...(await oldRec({ id: 'd1', notes })), en: { notes: '## Announcements\n- Retreat\n## Thanksgiving\n- Camp went well\n## Prayer\n- Health' }, synced: true, boardReplaced: true, campus: 'wolko' };
  const old = [{ id: 'n1', title: '광고', body: '- 수련회', weekStart: '2026-11-30', campus: 'wolko', source: { devotionId: 'd1', heading: '광고' } },
    { id: 'n2', title: '감사제목', body: '- 캠프 무사히', weekStart: '2026-11-30', campus: 'wolko', source: { devotionId: 'd1', heading: '감사제목' } },
    { id: 'b', campus: 'wolko', body: 'x', weekStart: '2026-11-30' }];
  const prayer = { id: 'p1', title: '12월 2일 스태프 모임 기도제목', text: '- 건강', name: '스태프 모임', createdAt: '2026-12-02T03:00:00.000Z', prayedBy: ['x'], source: { devotionId: 'd1' } };
  const t = strictKv({ 'portal:devotions': [d], 'portal:notices': old, 'portal:prayers': [prayer] }, ACCOUNTS);
  assert.equal(await backfillMeetingSync(t.env, { now: NOW }), 1);
  assert.deepEqual(t.read('portal:notices').map(n => n.id), ['n1', 'b'], '감사 공지만 빠지고, 다른 공지는 새로 만들지 않고 그대로');
  const [p] = t.read('portal:prayers');
  assert.equal(p.text, '감사제목\n- 캠프 무사히\n기도제목\n- 건강');
  assert.equal(p.tr.text, 'Thanksgiving\n- Camp went well\nPrayer\n- Health');
  assert.deepEqual([p.id, p.prayedBy, p.createdAt], ['p1', ['x'], '2026-12-02T03:00:00.000Z']);
  assert.equal(t.read('portal:devotions')[0].synced, 2);
});

test('규칙 버전: 1주일 지난 기록은 다시 반영해도 지난 공지를 이번 주로 되살리지 않는다', async () => {
  const d = { ...(await oldRec({ id: 'd1', date: '2026-11-20', createdAt: '2026-11-20T03:00:00Z' })), synced: true, boardReplaced: true, campus: 'wolko' };
  const t = strictKv({ 'portal:devotions': [d], 'portal:notices': [{ id: 'n', title: '광고', weekStart: '2026-11-16', campus: 'wolko', source: { devotionId: 'd1', heading: '광고' } }] }, ACCOUNTS);
  await backfillMeetingSync(t.env, { now: NOW });
  assert.deepEqual(t.read('portal:notices').map(n => n.weekStart), ['2026-11-16']);
});

test('규칙 버전: 감사제목이 없는 기록 · 기능 뒤에 올린 기록은 다시 반영하지 않는다(사람이 지운 공지를 되살리지 않게)', async () => {
  const a = { ...(await oldRec({ id: 'a' })), synced: true, boardReplaced: true, campus: 'wolko' };
  const b = rec({ id: 'b', createdAt: '2026-12-04T05:00:00Z', boardReplaced: true });
  const t = strictKv({ 'portal:devotions': [b, a], 'portal:notices': [{ id: 'kept', title: '광고', campus: 'wolko', weekStart: '2026-11-30', source: { devotionId: 'b', heading: '광고' } }] }, ACCOUNTS);
  assert.equal(await backfillMeetingSync(t.env, { now: NOW }), 0);
  assert.deepEqual(t.puts, [BACKFILL_DONE_KEY]);
});

test('원문 구역 종류를 번역판이 따른다: 한/영 소제목 판정이 달라도 공지 번역 · 기도제목 번역이 엇갈리지 않는다', () => {
  const item = rec({ notes: '## 광고\n- a\n## 감사한 일\n- 캠프\n## 일정\n- b\n## 기도제목\n- 건강', en: { notes: '## Announcements\n- a\n## Things we are thankful for\n- camp\n## Schedule\n- b\n## Prayer requests\n- health' } });
  const n = buildMeetingNotices(item, { now: NOW });
  assert.deepEqual(n.map(x => [x.title, x.tr?.title]), [['광고', 'Announcements'], ['일정', 'Schedule']]);
  const { list: [p] } = nextPrayers([], item, { now: NOW });
  assert.equal(p.text, '감사한 일\n- 캠프\n기도제목\n- 건강');
  assert.equal(p.tr.text, 'Things we are thankful for\n- camp\nPrayer requests\n- health');
  const holiday = rec({ notes: '## 추수감사절\n- 식사\n## 일정\n- b', en: { notes: '## Thanksgiving\n- dinner\n## Schedule\n- b' } });
  assert.deepEqual(buildMeetingNotices(holiday, { now: NOW }).map(x => [x.title, x.tr?.title]), [['추수감사절', 'Thanksgiving'], ['일정', 'Schedule']]);
});

test('소급 반영: 공지는 기록을 올린 주로 들어간다(다음 주에 처음 돌아도 이번 주 공지로 올라오지 않는다)', async () => {
  const t = strictKv({ 'portal:devotions': [await oldRec({ id: 'd1' })] }, ACCOUNTS);
  await backfillMeetingSync(t.env, { now: Date.parse('2026-12-07T03:00:00Z') });
  assert.ok(t.read('portal:notices').every(n => n.weekStart === '2026-11-30'));
});
