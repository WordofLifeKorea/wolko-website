// 디보션 · 스태프 모임 기록 (functions/api/portal/devotions.js, functions/lib/devotions.js, functions/lib/devotionArchive.js)
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as api from '../functions/api/portal/devotions.js';
import { parseDevotionInput, devotionBoard, DEVOTIONS_KEY, DAILY_LIMIT, LIMITS } from '../functions/lib/devotions.js';
import { DEVOTION_ARCHIVE } from '../functions/lib/devotionArchive.js';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';

function setup() {
  const store = new Map();
  const CAMP_KV = { async get(k, t) { const v = store.get(k); return v == null ? null : (t === 'json' ? JSON.parse(v) : v); }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } };
  const env = { CAMP_KV, ADMIN_PASSWORD: 'secret' };
  const acc = (email, role = 'counselor', name = '') => store.set(`hub:account:${email}`, JSON.stringify({ email, name: name || email, role, status: 'approved' }));
  const call = async (method, who, { query = '', body } = {}) => {
    const headers = { 'Content-Type': 'application/json' };
    if (who) headers.Authorization = 'Bearer ' + await createHubSessionToken('secret', who[0], who[1]);
    const request = new Request(`https://t.co/api/portal/devotions${query}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
    const res = await { GET: api.onRequestGet, POST: api.onRequestPost, DELETE: api.onRequestDelete }[method]({ env, request });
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
    ['speaker', 'title', 'intro', 'closing', 'note'].forEach(k => both(r[k], `${r.id}.${k}`));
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
  // 정리한 글 그리기: 소제목 · 목록 · 할 일
  const rich = new Function('esc', 'linkify', js.slice(js.indexOf('  var SUB_RE'), js.indexOf('  /** 올린 기록의 칸')) + '; return rich;')(s => String(s).replace(/</g, '&lt;'), s => s);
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
    const texts = [r.intro, r.closing, ...r.points.map(p => p.text)].map(v => v.ko);
    for (const tx of texts) assert.doesNotMatch(tx, /(어요|에요|예요|해요)[.\s]*$/m, `해요체 문장: ${tx.slice(0, 30)}`);
  }
});
