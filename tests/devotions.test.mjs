// 디보션 · 스태프 모임 기록 (functions/api/portal/devotions.js, functions/lib/devotions.js, functions/lib/devotionArchive.js)
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as api from '../functions/api/portal/devotions.js';
import { parseDevotionInput, devotionBoard, retryPendingDevotions, DEVOTIONS_KEY, DAILY_LIMIT, LIMITS } from '../functions/lib/devotions.js';
import { DEVOTION_ARCHIVE } from '../functions/lib/devotionArchive.js';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';

function setup() {
  const store = new Map();
  const CAMP_KV = { async get(k, t) { const v = store.get(k); return v == null ? null : (t === 'json' ? JSON.parse(v) : v); }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } };
  const env = { CAMP_KV, ADMIN_PASSWORD: 'secret' };
  const acc = (email, role = 'counselor', name = '') => store.set(`hub:account:${email}`, JSON.stringify({ email, name: name || email, role, status: 'approved' }));
  const call = async (method, who, { query = '', body, waitUntil } = {}) => {
    const headers = { 'Content-Type': 'application/json' };
    if (who) headers.Authorization = 'Bearer ' + await createHubSessionToken('secret', who[0], who[1]);
    const request = new Request(`https://t.co/api/portal/devotions${query}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
    const res = await { GET: api.onRequestGet, POST: api.onRequestPost, DELETE: api.onRequestDelete }[method]({ env, request, ...(waitUntil ? { waitUntil } : {}) });
    return { status: res.status, ...(await res.json()) };
  };
  return { store, env, acc, call };
}
const anna = ['anna@wol.org', 'counselor'], ben = ['ben@wol.org', 'counselor'], admin = ['hkim3@wol.org', 'admin'];
const posts = r => r.devotions.filter(d => d.kind === 'post');

test('모임 기록 입력: 날짜 확인, 앞날 막기, 디보션이나 모임 기록 중 하나는 필수, 길이 제한', () => {
  const today = '2026-12-03';
  assert.equal(parseDevotionInput({ body: 'x' }, today).value.date, today, '날짜를 비우면 오늘');
  assert.ok(parseDevotionInput({ date: '2026-02-30', body: 'x' }, today).error, '없는 날짜');
  assert.ok(parseDevotionInput({ date: '12/02', body: 'x' }, today).error, '모양이 다른 날짜');
  assert.ok(parseDevotionInput({ date: '2026-12-04', body: 'x' }, today).error, '앞으로 올 날짜');
  assert.ok(parseDevotionInput({ date: today, title: '제목만' }, today).error, '내용이 없으면 안 된다');
  assert.equal(parseDevotionInput({ date: today, notes: '광고만' }, today).value.notes, '광고만');
  const long = parseDevotionInput({ date: today, title: 'x'.repeat(200), body: 'a'.repeat(9000), verseText: 'v\n\n\n\nw' }, today).value;
  assert.equal(long.title.length, LIMITS.title); assert.equal(long.body.length, LIMITS.body); assert.equal(long.verseText, 'v\n\nw');
  // 붙여 넣은 목록의 하위 줄 들여쓰기는 남고, 줄 안 빈칸 · 줄 끝 빈칸 · 빈칸만 있는 줄은 정리된다
  const notes = parseDevotionInput({ date: today, notes: '\n\n■ 할 일  \r\n- 보고서   올리기\n  Submit report\n\t· 탭 하위 줄\n      A    deep line\n   \n\n\n\n■ 일정\n' }, today).value.notes;
  assert.equal(notes, '■ 할 일\n- 보고서 올리기\n  Submit report\n  · 탭 하위 줄\n      A deep line\n\n■ 일정');
  assert.equal(parseDevotionInput({ date: today, notes: ' '.repeat(40) + 'x' }, today).value.notes, ' '.repeat(16) + 'x', '들여쓰기는 16칸까지');
  assert.equal(parseDevotionInput({ date: today, notes: '- a\n  - b  c' }, today).value.notes, '- a\n  - b c', '웹에서 복사한 줄바꿈 없는 빈칸도 들여쓰기로');
});

test('정리본: 두 언어가 다 있고, 칸 이름이 화면이 아는 것뿐', () => {
  const both = (v, where) => { assert.ok(v && typeof v.ko === 'string' && v.ko && typeof v.en === 'string' && v.en, `${where} 에 ko · en 이 다 있어야 한다`); };
  const ids = new Set();
  for (const r of DEVOTION_ARCHIVE) {
    assert.match(r.id, /^meeting-\d{4}-\d{2}-\d{2}$/); assert.ok(!ids.has(r.id), `겹친 id ${r.id}`); ids.add(r.id);
    assert.equal(r.id, 'meeting-' + r.date);
    ['speaker', 'title', 'closing', 'note'].forEach(k => both(r[k], `${r.id}.${k}`));
    if (r.intro) both(r.intro, `${r.id}.intro`);   // 도입 요약은 선택
    both(r.verse.ref, `${r.id}.verse.ref`); both(r.verse.text, `${r.id}.verse.text`);
    r.points.forEach((p, i) => { both(p.title, `${r.id}.points[${i}].title`); both(p.refs, `${r.id}.points[${i}].refs`); both(p.text, `${r.id}.points[${i}].text`); });
    assert.deepEqual(Object.keys(r).filter(k => !['id', 'date', 'speaker', 'title', 'verse', 'intro', 'points', 'closing', 'note'].includes(k)), [], `${r.id} 에 디보션 말고 다른 칸이 있다`);
  }
  assert.ok(ids.has('meeting-2026-12-02'), '12월 2일 모임 정리본');
});

test('정리본은 공개 저장소에 있으므로 광고 · 기도제목 같은 모임 기록을 담지 않는다', () => {
  // 사람 이름과 병 · 집 사정 같은 내용은 포탈의 「기록 올리기」(KV, 로그인한 스태프만)로만 올린다
  const text = JSON.stringify(DEVOTION_ARCHIVE);
  for (const word of ['기도 제목', '기도제목', '감사 제목', 'Prayer request', 'prayer request', '병원', 'hospital', '이식', 'transplant', '백혈병', 'leukemia', 'KATUSA']) {
    assert.ok(!text.includes(word), `정리본에 "${word}" 가 들어 있다 — 모임 기록은 포탈로 올려야 한다`);
  }
});

test('모임 기록: 로그인 필요, 올리기 · 보기 · 본인만 고치기와 지우기', async () => {
  const t = setup(); t.acc(anna[0], 'counselor', 'Anna Lee'); t.acc(ben[0], 'counselor', 'Ben Kim'); t.acc(admin[0], 'admin', 'Admin');
  assert.equal((await t.call('GET', null)).status, 401);
  assert.equal((await t.call('POST', null, { body: { body: 'x' } })).status, 401);
  assert.equal((await t.call('DELETE', null, { query: '?id=x' })).status, 401);

  const first = await t.call('GET', anna);
  assert.equal(first.status, 200); assert.equal(first.devotions.length, DEVOTION_ARCHIVE.length, '처음에는 정리본만');
  assert.ok(first.devotions.every(d => d.kind === 'record' && !d.canEdit && !d.canDelete), '정리본은 화면에서 고칠 수 없다');

  assert.equal((await t.call('POST', anna, { body: { date: '2020-01-01', title: '내용 없음' } })).status, 400);
  const posted = await t.call('POST', anna, { body: { date: '2020-01-01', title: '새해', speaker: 'Peter', verseRef: '시 1:1', body: '복 있는 사람은', notes: '광고: 1월 캠프' } });
  assert.equal(posted.status, 201);
  const mine = posts(posted)[0];
  assert.equal(mine.name, undefined, '올린 사람은 화면에 보내지 않는다'); assert.equal(mine.mine, true); assert.equal(mine.canEdit, true); assert.equal(mine.notes, '광고: 1월 캠프');
  assert.equal(JSON.parse(t.store.get(DEVOTIONS_KEY))[0].owner.length > 0, true, '올린 사람은 표식으로 저장');
  assert.ok(!('owner' in mine) && !JSON.stringify(posted).includes('anna@wol.org'), '이메일과 표식은 화면에 나가지 않는다');

  const asBen = posts(await t.call('GET', ben))[0];
  assert.equal(asBen.mine, false); assert.equal(asBen.canEdit, false); assert.equal(asBen.canDelete, false);
  assert.equal((await t.call('POST', ben, { body: { action: 'edit', id: mine.id, date: '2020-01-01', body: '바꿈' } })).status, 403);
  assert.equal((await t.call('DELETE', ben, { query: '?id=' + mine.id })).status, 403);
  assert.equal((await t.call('DELETE', admin, { query: '?id=' + mine.id })).status, 403, '관리자도 남의 기록은 못 지운다');
  assert.equal((await t.call('POST', anna, { body: { action: 'edit', id: 'nope', date: '2020-01-01', body: 'x' } })).status, 404);

  const edited = await t.call('POST', anna, { body: { action: 'edit', id: mine.id, date: '2020-01-02', body: '고친 내용' } });
  assert.equal(edited.status, 200);
  const after = posts(edited)[0];
  assert.equal(after.body, '고친 내용'); assert.equal(after.date, '2020-01-02'); assert.equal(after.notes, '', '비운 칸은 비워진다'); assert.ok(after.editedAt);

  const removed = await t.call('DELETE', anna, { query: '?id=' + mine.id });
  assert.equal(removed.status, 200); assert.equal(posts(removed).length, 0);
});

test('모임 기록: 하루에 올리는 수 제한', async () => {
  const t = setup(); t.acc(anna[0]);
  for (let i = 0; i < DAILY_LIMIT; i++) assert.equal((await t.call('POST', anna, { body: { date: '2020-01-01', body: 'x' + i } })).status, 201);
  assert.equal((await t.call('POST', anna, { body: { date: '2020-01-01', body: 'too many' } })).status, 429);
});

test('보드 순서: 모임 날짜 최신순, 같은 날이면 정리본 먼저, 그다음 늦게 올린 것', async () => {
  const t = setup();
  const archive = [{ id: 'meeting-2026-12-02', date: '2026-12-02' }];
  t.store.set(DEVOTIONS_KEY, JSON.stringify([
    { id: 'a', date: '2026-12-02', body: 'x', createdAt: '2026-12-02T01:00:00Z' },
    { id: 'b', date: '2026-12-09', body: 'x', createdAt: '2026-12-09T01:00:00Z' },
    { id: 'c', date: '2026-12-02', body: 'x', createdAt: '2026-12-02T05:00:00Z' },
    { id: 'd', date: '2026-11-25', body: 'x', createdAt: '2026-11-25T01:00:00Z' },
  ]));
  const out = await devotionBoard(t.env, null, { archive });
  assert.deepEqual(out.devotions.map(d => d.id), ['b', 'meeting-2026-12-02', 'c', 'a', 'd']);
});

test('디보션 페이지: 메뉴 · 포탈 홈 · 접근 목록에 같은 주소로 들어 있다', () => {
  const rail = readFileSync(new URL('../public/wolko-rail.js', import.meta.url), 'utf8');
  const hub = readFileSync(new URL('../src/pages/portal.astro', import.meta.url), 'utf8');
  const access = readFileSync(new URL('../functions/lib/portalAccess.js', import.meta.url), 'utf8');
  assert.match(rail, /href: '\/portal\/devotion'/, '레일 메뉴');
  assert.match(rail, /'\/portal\/devotion': '</, '레일 메뉴 그림(없으면 아이콘 함수가 멈춘다)');
  assert.match(hub, /href: '\/portal\/devotion'/, '포탈 홈 도구 목록');
  assert.match(access, /'\/portal\/devotion'/, '제주팀 멤버도 볼 수 있다');
  const page = readFileSync(new URL('../src/pages/portal/devotion/index.astro', import.meta.url), 'utf8');
  assert.match(page, /devotion-page\.js\?v=\d+/); assert.match(page, /devotion-page\.css\?v=\d+/);
  assert.doesNotMatch(page, /fonts\.googleapis\.com/, '글꼴은 wolko-site.css 의 Pretendard · G마켓 산스만 쓴다');
  // 개수가 들어가는 제목(listTitle 은 함수)에 data-t 를 붙이면 applyText 가 개수 없이 그려 "모임 기록 (undefined)" 가 된다
  assert.doesNotMatch(page, /id="listTitle"[^>]*data-t=/, '목록 제목은 render() 만 그린다');
});

test('영어판(en): 따로 저장되고, 영어판만 있어도 올릴 수 있다', async () => {
  const { parseDevotionInput } = await import('../functions/lib/devotions.js');
  const today = '2026-12-04';
  const both = parseDevotionInput({ date: '2026-12-02', notes: '## 일정\n- 회의', en: { notes: '## Schedule\n- Meeting', title: 'T' } }, today).value;
  assert.equal(both.notes, '## 일정\n- 회의'); assert.equal(both.en.notes, '## Schedule\n- Meeting'); assert.equal(both.en.title, 'T');
  assert.equal(parseDevotionInput({ date: '2026-12-02', notes: 'x' }, today).value.en, null, '영어판이 비면 null');
  assert.ok(parseDevotionInput({ date: '2026-12-02', en: { notes: 'only en' } }, today).value, '영어판만 있어도 된다');
  assert.ok(parseDevotionInput({ date: '2026-12-02', en: { title: '제목만' } }, today).error);
});

test('화면: 날짜별 한 칸(연도 · 월), 거르기는 전체 · 디보션 · 광고 · 기도제목, 올린 사람 표시 없음', () => {
  const js = readFileSync(new URL('../public/devotion-page.js', import.meta.url), 'utf8');
  const page = readFileSync(new URL('../src/pages/portal/devotion/index.astro', import.meta.url), 'utf8');
  assert.match(page, /data-filter="devotion"/); assert.match(page, /data-filter="notes"/);
  assert.doesNotMatch(page, /data-filter="mine"/, '「내가 올린 것」 거르기는 없앴다');
  assert.doesNotMatch(js, /postedBy/, '올린 사람은 보여 주지 않는다');
  assert.match(js, /function groupsOf\(list\)/); assert.match(js, /dv-year-title/); assert.match(js, /dv-month-title/);
  assert.match(page, /id="formEn"/); assert.match(page, /id="eNotes"/);
  // 언어는 포탈 맨 위 KO · EN 하나로 — 양식 안에 따로 언어 탭을 두지 않고, 양식 칸은 화면 언어를 따른다
  assert.doesNotMatch(page, /data-flang=/); assert.doesNotMatch(js, /formLang/);
  assert.match(js, /\$\('formEn'\)\.hidden = lang !== 'en'/);
  // 정리한 글 그리기: 소제목 · 목록 · 할 일
  const rich = new Function('esc', 'linkify', js.slice(js.indexOf('  /** 줄 맨 앞이 날짜 꼴'), js.indexOf('  /* 광고 · 기도제목 칸 끝 */')) + '; return rich;')(s => String(s).replace(/</g, '&lt;'), s => s);
  const out = rich('## 할 일\n- [ ] 포스터 — 지은(?)\n- [x] 예약\n## 일정\n- 12/9 회의\n그 밖의 문장');
  assert.match(out, /<h5 class="dv-sub">할 일<\/h5><ul class="dv-todo">/);
  assert.match(out, /<li class="is-done">/);
  assert.match(out, /<ul class="dv-ul"><li>12\/9 회의<\/li><\/ul><p class="dv-p">그 밖의 문장<\/p>/);
  // 들여쓰기: 들여 쓴 목록은 안쪽 항목, 항목 아래 들여 쓴 줄은 그 항목에 붙고, 문단의 들여 쓴 줄은 안쪽으로
  const nested = rich('- 카드 보내기\n  Send cards\n  · 미국은 목요일\n    U.S. on Thu\n\n첫 줄\n둘째 줄\n  들여 쓴 줄\n끝 줄');
  assert.equal(nested, '<ul class="dv-ul"><li>카드 보내기<span class="dv-line">Send cards</span></li><li class="dv-ind1">미국은 목요일<span class="dv-line">U.S. on Thu</span></li></ul>'
    + '<p class="dv-p">첫 줄<br>둘째 줄<span class="dv-line dv-ind1">들여 쓴 줄</span>끝 줄</p>');
  assert.equal(rich('■ 할 일 · To do\n- 보고서'), '<h5 class="dv-sub">할 일 · To do</h5><ul class="dv-ul"><li>보고서</li></ul>', '붙여 넣은 「■ 」 줄도 소제목');
  assert.match(readFileSync(new URL('../public/devotion-page.css', import.meta.url), 'utf8'), /:is\([^)]*\.dv-sub\)\s*\{\s*font-family: var\(--dv-serif\) !important/, '소제목은 G마켓 산스');
  assert.match(rich('- [ ] 할 일\n  설명'), /<span>할 일<span class="dv-line">설명<\/span><\/span>/, '할 일 아래 들여 쓴 줄');
});

test('정리본은 말하듯이가 아니라 정보로 정리한다(해요체로 끝나지 않는다)', () => {
  for (const r of DEVOTION_ARCHIVE) {
    const texts = [r.intro, r.closing, ...r.points.map(p => p.text)].filter(Boolean).map(v => v.ko);
    for (const tx of texts) assert.doesNotMatch(tx, /(어요|에요|예요|해요)[.\s]*$/m, `해요체 문장: ${tx.slice(0, 30)}`);
  }
});

// ── 모임 기록 → 첫 화면 공지 · 기도제목 반영 (functions/lib/meetingSync.js) ──
const MEET = { date: '2026-12-02', notes: '## 광고\n- 수련회 신청\n## 일정\n- 12/9(화) 운영위원회\n## 기도제목\n- 제주 캠프\n- 건강' };
const notices = t => JSON.parse(t.store.get('portal:notices') || '[]');
const prayers = t => JSON.parse(t.store.get('portal:prayers') || '[]');
function meetSetup() {
  const t = setup(); t.acc(anna[0], 'counselor', 'Anna Lee'); t.acc(admin[0], 'admin', 'Admin');
  t.store.set('portal:notices', JSON.stringify([{ id: 'pinA', title: '고정', body: 'x', pinned: true, campus: 'wolko', weekStart: '2026-11-23' }, { id: 'B', body: 'y', campus: 'wolko', weekStart: '2026-11-30' }]));
  return t;
}

test('공지 권한 있는 사람의 최근 모임 기록은 고정 안 된 공지를 교체하고 고정 공지는 남긴다', async () => {
  const t = meetSetup();
  const r = await t.call('POST', admin, { body: MEET });
  assert.equal(r.status, 201);
  assert.deepEqual(r.sync, { notices: 2, prayers: 'added' });
  const n = notices(t);
  assert.deepEqual(n.map(x => x.id === 'pinA' ? 'pinA' : x.title), ['광고', '일정', 'pinA']);
  assert.equal(n[0].by, '스태프 모임');
  const p = prayers(t);
  assert.equal(p.length, 1);
  assert.equal(p[0].name, '스태프 모임');
  assert.equal(p[0].owner, undefined);
  assert.equal(p[0].title, '12월 2일 스태프 모임 기도제목');
});

test('미팅 기록: 미팅만 있어도 올라가고, 영어판이 따로 저장되고, 첫 화면 공지 · 기도제목에는 반영하지 않는다', async () => {
  const t = meetSetup();
  const meeting = '## 정한 것\n- 겨울 캠프 날짜\n## 기도제목\n- 이건 미팅 안의 글이라 첫 화면에 올라가지 않는다';
  const r = await t.call('POST', admin, { body: { date: '2026-12-02', title: '캘린더 미팅', meeting, en: { title: 'Calendar meeting', meeting: '## Decided\n- Winter camp dates' } } });
  assert.equal(r.status, 201);
  const p = posts(r)[0];
  assert.equal(p.meeting, meeting); assert.equal(p.en.meeting, '## Decided\n- Winter camp dates'); assert.equal(p.notes, '');
  assert.deepEqual(notices(t).map(x => x.id), ['pinA', 'B'], '공지판은 그대로');
  assert.equal(prayers(t).length, 0, '기도제목도 더하지 않는다');
  assert.equal(parseDevotionInput({ date: '2026-12-02', title: '제목만' }, '2026-12-03').error ? 1 : 0, 1, '제목만으로는 안 된다');
  assert.equal(parseDevotionInput({ date: '2026-12-02', meeting: 'x'.repeat(9000) }, '2026-12-03').value.meeting.length, LIMITS.meeting);
  // 화면: 「미팅」 탭과 양식 칸이 있다
  const page = readFileSync(new URL('../src/pages/portal/devotion/index.astro', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/devotion-page.js', import.meta.url), 'utf8');
  assert.match(page, /data-filter="meeting"/); assert.match(page, /id="fMeeting"/); assert.match(page, /id="eMeeting"/);
  assert.match(js, /fMeeting: 'meeting'/); assert.match(js, /eMeeting: 'meeting'/); assert.match(js, /filter === 'meeting' \? groupHasMeeting\(g\)/);
});

test('일반 스태프 기록은 공지를 건드리지 않고 기도제목만 더한다', async () => {
  const t = meetSetup();
  const r = await t.call('POST', anna, { body: MEET });
  assert.deepEqual(r.sync, { notices: 0, prayers: 'added' });
  assert.deepEqual(notices(t).map(x => x.id), ['pinA', 'B']);
  assert.equal(prayers(t).length, 1);
});

test('지난 날짜 기록은 공지를 바꾸지 않는다', async () => {
  const t = meetSetup();
  await t.call('POST', admin, { body: MEET });
  const r = await t.call('POST', admin, { body: { ...MEET, date: '2026-11-25', notes: '## 광고\n- 옛 광고\n## 기도\n- 옛 기도' } });
  assert.equal(r.sync.notices, 0);
  assert.deepEqual(notices(t).map(x => x.title || x.id), ['광고', '일정', '고정']);
  assert.equal(prayers(t).length, 2, '지난 모임 기도제목도 남긴다');
});

test('고쳐도 기도제목은 하나 · 두 번째 고침은 공지판을 다시 비우지 않는다', async () => {
  const t = meetSetup();
  const { id } = await t.call('POST', admin, { body: MEET });
  const ps = prayers(t); ps[0].prayedBy = ['x']; t.store.set('portal:prayers', JSON.stringify(ps));
  t.store.set('portal:notices', JSON.stringify([{ id: 'C', body: '따로 올린 공지', campus: 'wolko', weekStart: '2026-11-30' }, ...notices(t)]));
  const r = await t.call('POST', admin, { body: { action: 'edit', id, ...MEET, notes: MEET.notes.replace('수련회 신청', '수련회 마감') } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.sync, { notices: 2, prayers: 'updated' });
  const n = notices(t);
  assert.ok(n.some(x => x.id === 'C'), '따로 올린 공지는 남는다');
  assert.equal(n.filter(x => x.source?.devotionId === id).length, 2);
  assert.equal(n.find(x => x.title === '광고').body, '- 수련회 마감');
  const p = prayers(t);
  assert.equal(p.length, 1);
  assert.deepEqual(p[0].prayedBy, ['x']);
});

test('제주 기록은 평택 공지를 건드리지 않는다', async () => {
  const t = meetSetup();
  t.store.set('hub:account:' + admin[0], JSON.stringify({ email: admin[0], name: 'Admin', role: 'admin', status: 'approved', campus: 'jeju' }));   // 관리자 권한은 이메일 목록으로 정해진다 — 소속만 제주로
  t.store.set('portal:notices', JSON.stringify([...notices(t), { id: 'J', body: 'z', campus: 'jeju', weekStart: '2026-11-30' }, { id: 'ALL', body: 'a', campus: 'all', weekStart: '2026-11-30' }]));
  const r = await t.call('POST', admin, { body: MEET });
  assert.equal(r.sync.notices, 2);
  const n = notices(t);
  assert.deepEqual(n.filter(x => !x.source).map(x => x.id), ['pinA', 'B']);
  assert.ok(n.filter(x => x.source).every(x => x.campus === 'jeju'));
});

test('지우면 그 기록에서 나온 공지 · 기도제목만 지운다', async () => {
  const t = meetSetup();
  const { id } = await t.call('POST', admin, { body: MEET });
  await t.call('POST', anna, { body: { ...MEET, notes: '## 기도\n- 안나 기도' } });
  const r = await t.call('DELETE', admin, { query: '?id=' + id });
  assert.equal(r.status, 200);
  assert.deepEqual(r.sync, { notices: 2, prayers: 'removed' });
  assert.deepEqual(notices(t).map(x => x.id), ['pinA']);
  assert.equal(prayers(t).length, 1);
});

test('반영 실패해도 저장은 성공', async () => {
  const t = meetSetup();
  const put = t.env.CAMP_KV.put;
  t.env.CAMP_KV.put = async (k, v) => { if (k === 'portal:notices') throw new Error('kv down'); return put(k, v); };
  const r = await t.call('POST', admin, { body: MEET });
  assert.equal(r.status, 201);
  assert.ok(r.sync.error);
  assert.equal(posts(r).length, 1);
});

test('번역 키가 없으면 다른 쪽은 비고 trPending, GET 이 waitUntil 로 다시 시도한다', async () => {
  const t = meetSetup();
  await t.call('POST', admin, { body: MEET });
  const saved = JSON.parse(t.store.get(DEVOTIONS_KEY))[0];
  assert.deepEqual(saved.trPending, { en: ['notes'], ko: [] });
  assert.equal(saved.en, undefined);
  const bg = [];
  const r = await t.call('GET', anna, { waitUntil: p => bg.push(p) });
  assert.equal(posts(r)[0].trPending, true);
  assert.equal(bg.length, 1);
  await Promise.allSettled(bg);
  // 키와 가짜 번역기로 다시 시도 → 영어판이 채워지고 기도제목 · 공지에 번역이 붙는다
  t.env.ANTHROPIC_API_KEY = 'k';
  const sse = text => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text } })}\n\n`)); c.close(); } }), { status: 200 });
  const fetchImpl = async () => sse(JSON.stringify({ notes: '## Announcements\n- Retreat\n## Schedule\n- 12/9 board\n## Prayer\n- Jeju camp\n- Health' }));
  assert.equal(await retryPendingDevotions(t.env, { fetchImpl }), 0, '방금 실패한 기록은 10분 동안 다시 시도하지 않는다');
  assert.equal(await retryPendingDevotions(t.env, { fetchImpl, now: Date.now() + 601000 }), 1);
  const after = JSON.parse(t.store.get(DEVOTIONS_KEY))[0];
  assert.equal(after.trPending, undefined);
  assert.match(after.en.notes, /Announcements/);
  assert.deepEqual(after.auto, { en: ['notes'], ko: [] });
  assert.equal(prayers(t)[0].tr.text, '- Jeju camp\n- Health');
  assert.equal(notices(t).find(x => x.title === '광고').tr.title, 'Announcements', '이미 반영된 기록이라 자기 공지에 번역을 붙인다');
  assert.deepEqual(notices(t).map(x => x.id === 'pinA' ? 'pinA' : x.title), ['광고', '일정', 'pinA']);
  const v = posts(await t.call('GET', anna))[0];
  assert.deepEqual(v.auto, { en: ['notes'], ko: [] });
});

// ── 검토 반영 ──
const sseT = text => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text } })}\n\n`)); c.close(); } }), { status: 200 });

test('검토: 자동 번역 뒤 아무것도 안 고치고 저장하면 Claude 를 부르지 않고 한국어를 그대로 둔다(번역도 입력과 같은 정리)', async () => {
  const t = meetSetup();
  t.env.ANTHROPIC_API_KEY = 'k';
  const calls = [];
  const fetchImpl = async (u, o) => { const req = JSON.parse(JSON.parse(o.body).messages[0].content); calls.push(req.to); return sseT(JSON.stringify(req.to === 'en' ? { notes: '## Schedule\n- Board meeting.  Bring receipts.  \n\n\n\n- Next' } : { notes: '역번역' })); };
  const { addDevotion, editDevotion } = await import('../functions/lib/devotions.js');
  const session = { email: admin[0], role: 'admin', name: 'Admin' };
  await addDevotion(t.env, session, { date: '2026-12-03', notes: '## 일정\n- 운영위원회. 영수증 지참\n- 다음' }, Date.now(), { fetchImpl });
  const saved = JSON.parse(t.store.get(DEVOTIONS_KEY))[0];
  assert.equal(saved.en.notes, '## Schedule\n- Board meeting. Bring receipts.\n\n- Next', '저장된 번역도 입력과 같은 정리');
  assert.deepEqual(calls, ['en']);
  const same = { date: saved.date, title: '', speaker: '', verseRef: '', verseText: '', body: '', notes: saved.notes, en: saved.en };
  await editDevotion(t.env, session, saved.id, same, Date.now(), { fetchImpl });
  const after = JSON.parse(t.store.get(DEVOTIONS_KEY))[0];
  assert.equal(after.notes, '## 일정\n- 운영위원회. 영수증 지참\n- 다음');
  assert.deepEqual(calls, ['en'], '다시 번역하지 않는다');
});

test('검토: 번역을 기다리는 사이 다른 사람이 올린 기록이 없어지지 않는다', async () => {
  const t = meetSetup();
  t.env.ANTHROPIC_API_KEY = 'k';
  const { addDevotion, editDevotion } = await import('../functions/lib/devotions.js');
  const session = { email: admin[0], role: 'admin', name: 'Admin' };
  const other = (id) => { const list = JSON.parse(t.store.get(DEVOTIONS_KEY) || '[]'); list.unshift({ id, date: '2026-12-01', notes: 'x', owner: 'o', createdAt: new Date().toISOString() }); t.store.set(DEVOTIONS_KEY, JSON.stringify(list)); };
  let n = 0;
  const fetchImpl = async (u, o) => { other('other' + (++n)); const req = JSON.parse(JSON.parse(o.body).messages[0].content); return sseT(JSON.stringify(Object.fromEntries(Object.keys(req.fields).map(k => [k, 'EN ' + k])))); };
  const { item } = await addDevotion(t.env, session, { date: '2026-12-03', notes: '광고' }, Date.now(), { fetchImpl });
  let ids = JSON.parse(t.store.get(DEVOTIONS_KEY)).map(d => d.id);
  assert.ok(ids.includes('other1') && ids.includes(item.id), '올리기 중 끼어든 기록');
  await editDevotion(t.env, session, item.id, { date: '2026-12-03', notes: '광고 2', en: { notes: 'EN notes' } }, Date.now(), { fetchImpl });
  ids = JSON.parse(t.store.get(DEVOTIONS_KEY)).map(d => d.id);
  assert.ok(ids.includes('other2'), '고치기 중 끼어든 기록');
  assert.equal(JSON.parse(t.store.get(DEVOTIONS_KEY)).find(d => d.id === item.id).notes, '광고 2');
});

test('검토: 모임 공지를 고정하거나 손으로 고치면 기록을 고치거나 지워도 남는다', async () => {
  const t = meetSetup();
  const { id } = await t.call('POST', admin, { body: MEET });
  const ns = notices(t).map(n => (n.title === '일정' ? { ...n, pinned: true, editedAt: '2026-12-04T00:00:00Z' } : n));
  t.store.set('portal:notices', JSON.stringify(ns));
  const pinnedId = ns.find(n => n.title === '일정').id;
  await t.call('POST', admin, { body: { action: 'edit', id, ...MEET, notes: MEET.notes.replace('수련회 신청', '수련회 마감') } });
  let after = notices(t);
  assert.equal(after.filter(n => n.title === '일정').length, 1, '고정한 공지와 겹치는 새 공지를 만들지 않는다');
  assert.equal(after.find(n => n.title === '일정').id, pinnedId);
  assert.equal(after.find(n => n.title === '광고').body, '- 수련회 마감');
  await t.call('DELETE', admin, { query: '?id=' + id });
  after = notices(t);
  assert.deepEqual(after.map(n => n.id).sort(), [pinnedId, 'pinA'].sort());
});

test('검토: 뒤에서 다시 번역하는 사이 날짜만 고친 것을 되돌리지 않는다(번역 칸만 넣는다)', async () => {
  const t = meetSetup();
  await t.call('POST', admin, { body: MEET });                        // 키가 없어 trPending
  const id = JSON.parse(t.store.get(DEVOTIONS_KEY))[0].id;
  t.env.ANTHROPIC_API_KEY = 'k';
  const fetchImpl = async () => {
    const list = JSON.parse(t.store.get(DEVOTIONS_KEY)); list[0].date = '2026-12-01'; t.store.set(DEVOTIONS_KEY, JSON.stringify(list));   // 그사이 날짜만 고침
    return sseT(JSON.stringify({ notes: '## Announcements\n- a' }));
  };
  assert.equal(await retryPendingDevotions(t.env, { fetchImpl, now: Date.now() + 601000 }), 1);
  const d = JSON.parse(t.store.get(DEVOTIONS_KEY)).find(x => x.id === id);
  assert.equal(d.date, '2026-12-01');
  assert.equal(d.en.notes, '## Announcements\n- a');
});

test('화면에서 복사해 온 줄 바꿈 금지 문자(U+2060)는 저장하지 않는다', () => {
  const today = '2026-12-04';
  const r = parseDevotionInput({ date: today, title: '제목⁠(1)', notes: '- 금⁠(⁠12/3⁠)⁠에' }, today);
  assert.equal(r.value.title, '제목(1)');
  assert.equal(r.value.notes, '- 금(12/3)에');
});

test('뒤에서 다시 번역: 두 기록을 채워도 기도제목은 한 번에 쓴다(같은 키 1초에 한 번)', async () => {
  const store = new Map(), written = [];
  const env = { ADMIN_PASSWORD: 'x', CAMP_KV: { async get(k, t) { const v = store.get(k); return v == null ? null : (t === 'json' ? JSON.parse(v) : v); }, async put(k, v) { if (written.includes(k)) throw new Error('429'); written.push(k); store.set(k, v); } } };
  const mk = id => ({ id, date: '2026-12-03', notes: '## 기도제목\n- ' + id, campus: 'wolko', createdAt: '2026-12-04T05:00:00Z', trPending: ['notes'] });
  store.set(DEVOTIONS_KEY, JSON.stringify([mk('a'), mk('b')]));
  const fetchImpl = async () => new Response(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ notes: '## Prayer\n- x' }) }] }), { status: 200 });
  await retryPendingDevotions(env, { now: Date.parse('2026-12-04T06:00:00Z'), fetchImpl });
  const prayers = JSON.parse(store.get('portal:prayers') || '[]');
  assert.deepEqual(prayers.map(p => p.source.devotionId).sort(), ['a', 'b']);
});
