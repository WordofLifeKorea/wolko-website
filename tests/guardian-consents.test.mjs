// 부모님(보호자) 동의 현황 — /api/portal/guardian-consents 와 /portal/guardian-consents/ 화면, 캠프 관리자의 버튼
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as register from '../functions/api/staff-register.js';
import * as consent from '../functions/api/staff-consent.js';
import * as api from '../functions/api/portal/guardian-consents.js';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';
import { CONSENT_TERMS, CONSENT_CONFIRM_KO, CONSENT_TERMS_VERSION } from '../functions/lib/staffCrew.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

function setup() {
  const store = new Map();
  const kv = {
    get: async (k, type) => { const v = store.get(k); if (v === undefined) return null; return type === 'json' ? JSON.parse(v) : v; },
    put: async (k, v) => { store.set(k, v); },
    delete: async (k) => { store.delete(k); },
    list: async ({ prefix }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const env = { CAMP_KV: kv, ADMIN_PASSWORD: 'secret', SOLAPI_API_KEY: 'k', SOLAPI_API_SECRET: 's', RESEND_API_KEY: 'r' };
  const ctx = (request) => ({ env, request, waitUntil: () => {} });
  const account = (email, status = 'approved') => store.set('hub:account:' + email, JSON.stringify({ email, name: email, role: 'counselor', status }));
  const get = (url, token) => api.onRequestGet({ env, request: new Request('https://x' + url, { headers: token ? { Authorization: `Bearer ${token}` } : {} }) });
  return { store, env, ctx, account, get, restore: () => { globalThis.fetch = realFetch; } };
}

const post = (url, body) => new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const crew = (over = {}) => ({
  name: '김크루', phone: '010-2222-3333', email: 'crew@example.com', gender: 'female', birthDate: '2010-05-05',
  introduction: '안녕하세요', faithStory: '교회에서', church: '평택교회', cultHistory: 'no', englishAbility: '3', mediaTech: '2',
  previousCamp: 'no', team1: '프로그램', availableCamps: ['2027-wolko-winter'], availableCampNames: ['겨울 월코 영어 캠프'],
  sensitiveConsent: true, role: 'crew', guardianName: '김엄마', guardianRelation: '모', guardianPhone: '010-4444-5555', guardianEmail: 'mom@example.com',
  crewPledge: true, referral: '네이버 카페', ...over,
});
const tokenOf = (store, applicationId) => store.get('staff-consent-app:' + applicationId);

test('보호자 동의 내용(CONSENT_TERMS)은 보호자가 보는 동의 화면의 글과 한 글자도 다르지 않다', () => {
  const page = read('../src/pages/camp-register/consent/index.astro');
  for (const t of CONSENT_TERMS) {
    assert.ok(page.includes(`<span class="wl-ko">${t.ko}</span>`), `화면에 있어야 한다: ${t.ko}`);
    assert.ok(page.includes(`<span class="wl-en">${t.en}</span>`), `화면에 있어야 한다: ${t.en}`);
  }
  assert.equal((page.match(/<li><span class="wl-ko">/g) || []).length, CONSENT_TERMS.length, '화면에 항목이 더 생기면 여기도 넣는다');
  assert.ok(page.includes(`<span class="wl-ko">${CONSENT_CONFIRM_KO}</span>`));
});

test('부모님 서명 현황: 크루 지원 → 아직(동의 링크 발송 경로 포함) → 보호자 동의 → 서명 완료(보호자 성함 · 시각), 스태프 지원은 없다', async () => {
  const t = setup();
  try {
    const a = await (await register.onRequestPost(t.ctx(post('https://x/api/staff-register', crew({ availableCamps: ['2027-wolko-winter', '2027-jeju-winter'], availableCampNames: ['겨울 월코 영어 캠프', '겨울 제주 캠프'] }))))).json();
    await register.onRequestPost(t.ctx(post('https://x/api/staff-register', crew({ name: '이크루', email: 'crew2@example.com', phone: '010-7777-8888', guardianName: '이아빠', guardianRelation: '부', guardianPhone: '010-9999-0000', guardianEmail: '' }))));
    await register.onRequestPost(t.ctx(post('https://x/api/staff-register', crew({ role: 'staff', name: '박스태프', email: 'staff@example.com', phone: '010-1212-3434', birthDate: '2000-01-01' }))));
    const admin = await createHubSessionToken('secret', 'admin@wolko.org', 'admin');

    let body = await (await t.get('/api/portal/guardian-consents', admin)).json();
    assert.equal(body.items.length, 2, '크루 지원만(스태프는 보호자 동의가 없다), 여러 캠프에 지원해도 한 줄');
    assert.deepEqual(body.terms, CONSENT_TERMS.map((x) => x.ko));
    const kim = body.items.find((i) => i.name === '김크루');
    assert.equal(kim.status, 'pending'); assert.equal(kim.signerName, ''); assert.equal(kim.agreedAt, null);
    assert.deepEqual(kim.camps.map((c) => c.title), ['겨울 월코 영어 캠프', '겨울 제주 캠프']);
    assert.equal(kim.guardianName, '김엄마'); assert.equal(kim.guardianRelation, '모'); assert.equal(kim.guardianEmail, 'mom@example.com');
    assert.deepEqual([...kim.sentVia].sort(), ['email', 'sms']);
    assert.equal(kim.roleLabel, '크루');

    await consent.onRequestPost(t.ctx(post('https://x/api/staff-consent', { t: tokenOf(t.store, kim.id), agree: true, signerName: '김엄마(서명)' })));
    body = await (await t.get('/api/portal/guardian-consents', admin)).json();
    const after = body.items.find((i) => i.name === '김크루');
    assert.equal(after.status, 'agreed'); assert.equal(after.signerName, '김엄마(서명)'); assert.ok(Date.parse(after.agreedAt));
    assert.equal(after.termsVersion, CONSENT_TERMS_VERSION, '어떤 문구에 동의했는지 남는다');
    assert.ok(Object.values(Object.fromEntries([...t.store].filter(([k]) => k.includes(':reg:')))).some((v) => JSON.parse(v).parentConsent?.termsVersion === CONSENT_TERMS_VERSION), '지원서에 저장');
    assert.equal(body.termsVersion, CONSENT_TERMS_VERSION);

    // 실제 KV 처럼 여러 키를 한 번에 읽으면(Map) 그 길로 — 결과는 같다
    const single = t.env.CAMP_KV.get; let bulk = 0;
    t.env.CAMP_KV.get = async (k, type) => { if (Array.isArray(k)) { bulk++; assert.ok(k.length <= 100); const m = new Map(); for (const x of k) m.set(x, await single(x, type)); return m; } return single(k, type); };
    const viaBulk = await (await t.get('/api/portal/guardian-consents', admin)).json();
    t.env.CAMP_KV.get = single;
    assert.ok(bulk >= 2, '링크 정보와 지원서를 묶어서 읽는다'); assert.deepEqual(viaBulk.items, body.items);
    assert.equal(body.items[0].name, '이크루', '아직 서명하지 않은 지원이 먼저');

    // 지원서가 모두 지워지면(취소) 목록에서도 빠진다
    for (const k of [...t.store.keys()]) if (k.startsWith('camp:') && k.includes(':reg:') && JSON.parse(t.store.get(k)).name === '이크루') t.store.delete(k);
    body = await (await t.get('/api/portal/guardian-consents', admin)).json();
    assert.deepEqual(body.items.map((i) => i.name), ['김크루']);
    assert.ok(a.success !== false);
  } finally { t.restore(); }
});

test('부모님 서명 현황은 서약서 서명 기록과 같은 사람만 본다 — 관리자 · 캠프팀 명단 · 신청자 목록 담당, 나머지는 막힌다', async () => {
  const t = setup();
  try {
    await register.onRequestPost(t.ctx(post('https://x/api/staff-register', crew())));
    const roster = { 'camp@wolko.org': 'member' };
    t.env.DB = { prepare: (sql) => ({ bind: (email) => ({ first: async () => (/camp_members/.test(sql) && roster[email] ? { role: roster[email] } : null), all: async () => ({ results: [] }) }) }) };
    ['camp@wolko.org', 'member@wolko.org', 'hlim@wol.org'].forEach((e) => t.account(e));
    const camp = await createHubSessionToken('secret', 'camp@wolko.org', 'counselor');
    const member = await createHubSessionToken('secret', 'member@wolko.org', 'counselor');
    const editor = await createHubSessionToken('secret', 'hlim@wol.org', 'counselor');
    const admin = await createHubSessionToken('secret', 'admin@wolko.org', 'admin');

    assert.deepEqual(await (await t.get('/api/portal/guardian-consents?access=1', admin)).json(), { ok: true });
    assert.equal((await t.get('/api/portal/guardian-consents?access=1', camp)).status, 200, '캠프팀 명단');
    assert.equal((await (await t.get('/api/portal/guardian-consents', camp)).json()).items.length, 1);
    assert.equal((await t.get('/api/portal/guardian-consents', editor)).status, 200, '신청자 목록 담당');
    const denied = await t.get('/api/portal/guardian-consents', member);
    assert.equal(denied.status, 403, '명단 밖 멤버');
    assert.equal((await denied.json()).error, '부모님 동의 기록은 관리자와 캠프팀만 볼 수 있습니다.');
    assert.equal((await t.get('/api/portal/guardian-consents?access=1', member)).status, 403);
    assert.equal((await t.get('/api/portal/guardian-consents?access=1')).status, 401, '로그인 없이');
    t.account('camp@wolko.org', 'revoked');
    assert.equal((await t.get('/api/portal/guardian-consents', camp)).status, 403, '명단에 있어도 계정이 막히면');
    assert.equal(api.onRequestDelete, undefined, '보기 전용 — 지우는 길이 없다');
    assert.equal(api.onRequestPost, undefined);
  } finally { t.restore(); }
});

test('캠프 관리자 스태프 목록에 \'부모님 서명 현황\' 버튼 — 처음엔 숨기고 서버에 물어 보인다, 화면은 보기 전용', () => {
  const admin = read('../src/pages/portal/wolkoadmin.astro');
  assert.match(admin, /id="guardianConsentsLink" href="\/portal\/guardian-consents\/" style="display:none;/);
  assert.match(admin, /fetch\('\/api\/portal\/guardian-consents\?access=1'/);
  assert.match(admin, /guardianConsentsView:'부모님 서명 현황'/);
  assert.match(admin, /guardianConsentsView:'Guardian consents'/);
  const page = read('../src/pages/portal/guardian-consents/index.astro');
  assert.match(page, /fetch\('\/api\/portal\/guardian-consents'/);
  assert.doesNotMatch(page, /method: 'DELETE'/, '지우는 단추가 없다');
  assert.match(page, /아직 서명하지 않은 사람만/);
  assert.match(page, /엑셀\(CSV\)로 받기/);
  assert.match(page, /noindex, nofollow/);
});
