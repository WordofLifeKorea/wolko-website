// 봄날의 동행(2027년 4월 15일 예정, 목사님 · 전도사님 · 교회학교 선생님 초청) — 초대장 · 신청 API · 이벤트 관리
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as rsvp from '../functions/api/rsvp.js';
import * as manual from '../functions/api/rsvp-manual.js';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');

function kv() {
  const store = new Map();
  return {
    store,
    CAMP_KV: {
      async get(k, type) { const v = store.has(k) ? store.get(k) : null; return v != null && type === 'json' ? JSON.parse(v) : v; },
      async put(k, v) { store.set(k, v); },
      async delete(k) { store.delete(k); },
      async list({ prefix }) { return { keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }; },
    },
  };
}
const post = async (env, body) => {
  const res = await rsvp.onRequestPost({ env, request: new Request('https://t.co/api/rsvp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), waitUntil() {} });
  return { status: res.status, body: await res.json() };
};
const base = { eventId: 'spring-companion', name: '김목사', church: '평택소망교회', role: '목사', phone: '010-1234-5678', email: 'pastor@example.com', partySize: 2 };

test('봄날의 동행 신청: 소속 교회 · 섬기는 자리를 꼭 받고 함께 저장한다', async () => {
  const { store, CAMP_KV } = kv();
  const env = { CAMP_KV };
  assert.equal(rsvp.EVENTS['spring-companion'].ko, '봄날의 동행');
  assert.equal((await post(env, { ...base, church: '' })).status, 400, '교회가 없으면 거절');
  assert.equal((await post(env, { ...base, role: '' })).status, 400, '섬기는 자리가 없으면 거절');
  assert.equal((await post(env, { ...base, role: '장로<script>' })).status, 400, '목록에 없는 자리는 거절');
  const ok = await post(env, base);
  assert.equal(ok.status, 200);
  const saved = [...store.entries()].find(([k]) => k.startsWith('rsvp:spring-companion:rsvp-'));
  assert.ok(saved);
  const r = JSON.parse(saved[1]);
  assert.equal(r.church, '평택소망교회');
  assert.equal(r.role, '목사');
  assert.equal(r.eventTitleKo, '봄날의 동행');
  assert.equal((await post(env, base)).status, 409, '같은 이메일은 한 번만');
});

test('감사의 밤 신청은 그대로 닫혀 있고, 교회 칸이 없어도 다른 행사 규칙은 바뀌지 않는다', async () => {
  const { CAMP_KV } = kv();
  const res = await post({ CAMP_KV }, { ...base, eventId: 'thanksgiving-night', church: '', role: '' });
  assert.equal(res.status, 410);
});

test('이벤트 관리에서 직접 추가할 때도 소속 교회 · 섬기는 자리를 저장한다', async () => {
  const { store, CAMP_KV } = kv();
  store.set('hub:account:hkim3@wol.org', JSON.stringify({ email: 'hkim3@wol.org', name: 'h', role: 'admin', status: 'approved' }));
  const env = { CAMP_KV, ADMIN_PASSWORD: 'secret' };
  const token = await createHubSessionToken('secret', 'hkim3@wol.org', 'admin');
  const res = await manual.onRequestPost({ env, request: new Request('https://t.co/api/rsvp-manual', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ eventId: 'spring-companion', name: '이선생', church: '새빛교회', role: '교회학교 선생님' }) }), waitUntil() {} });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.rsvp.church, '새빛교회');
  assert.equal(body.rsvp.role, '교회학교 선생님');
});

test('초대장: 봄 꽃잎 · 흔들리는 벚꽃나무 두 그루 · 교회 칸 · 확정 전 검색 제외', async () => {
  const page = await read('src/pages/rsvp/spring.astro');
  assert.match(page, /id: 'spring-companion'/);
  assert.match(page, /<main class="sp">/);
  assert.match(page, /id="invForm"/);
  assert.match(page, /id="invChurch"/);
  assert.match(page, /id="invRole"/);
  assert.match(page, /class="sp-petals"/, '화면 전체에 흩날리는 꽃잎');
  assert.match(page, /sp-tree sp-tree--\$\{t\.side\}/, '화면 위쪽 양옆에서 튀어나오는 벚꽃 가지');
  assert.match(page, /TREE_SPECS = \{\n  l: \{[\s\S]*?\n  r: \{/, '두 나무는 모양을 따로 정한다');
  assert.match(page, /@keyframes sp-sway/, '가지가 살랑 흔들린다');
  assert.match(page, /prefers-reduced-motion: reduce\)[\s\S]*?\.sp-petals \{ display:none; \}/, '움직임 줄이기에서는 꽃잎을 끈다');
  assert.match(page, /평택/);
  assert.match(page, /\{event\.draft && <meta name="robots" content="noindex">\}/);
  assert.match(page, /rsvp-spring-share\.png/);
  assert.doesNotMatch(page, /rsvp-fireworks/, '불꽃놀이는 가을 초대장에만');
  // 고르기 칸의 값은 서버가 받는 값과 같아야 한다
  for (const role of rsvp.RSVP_ROLES) assert.match(page, new RegExp(`<option value="${role}">`));
});

test('초대장: 크게 쓴 날짜(연 · 월.일 · 요일)는 전체 날짜 문구와 같다 · 벚꽃 그림은 떨어지는 꽃잎과 클래스를 나눠 쓴다', async () => {
  const page = await read('src/pages/rsvp/spring.astro');
  const field = name => (page.match(new RegExp(`${name}:\\s*'([^']*)'`)) || [])[1];
  const [m, d] = field('dateMD').split('.');
  const days = { MON: '월', TUE: '화', WED: '수', THU: '목', FRI: '금', SAT: '토', SUN: '일' };
  assert.ok(field('date').startsWith(`${field('dateYear')}년 ${m}월 ${d}일(${days[field('dateDay')]})`), '날짜를 바꾸면 dateYear · dateMD · dateDay 도 함께 바꾼다');
  assert.equal(new Date(Date.UTC(+field('dateYear'), +m - 1, +d)).getUTCDay(), Object.keys(days).indexOf(field('dateDay')) === 6 ? 0 : Object.keys(days).indexOf(field('dateDay')) + 1, '요일이 날짜와 맞는다');
  assert.match(page, /<span class="sp-sr">\{event\.date\}<\/span>/, '화면 읽기 프로그램은 전체 날짜를 읽는다');
  assert.doesNotMatch(page, /<path class="sp-petal"/, '벚꽃잎 그림에 떨어지는 꽃잎(.sp-petal) 클래스를 쓰지 않는다');
});

test('목록 · 이벤트 관리: 날짜 확정 전에는 /rsvp/ 목록에 걸지 않고, 관리 화면에는 카드가 있다', async () => {
  const [listing, admin] = await Promise.all([read('src/pages/rsvp/index.astro'), read('src/pages/portal/wolkoevents.astro')]);
  assert.match(listing, /invite: '\/rsvp\/spring\/'/);
  assert.match(listing, /draft: true/);
  assert.match(listing, /const events = allEvents\.filter\(\(event\) => !event\.draft\);/);
  assert.match(admin, /id: 'spring-companion'/);
  assert.match(admin, /events-church/);
  assert.match(admin, /id="addChurch"/);
});
