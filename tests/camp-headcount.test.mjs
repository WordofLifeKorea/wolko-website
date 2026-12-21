// 연합캠프: 신청이 들어오자마자 인원(교회가 적어 낸 인원)을 센다 — functions/lib/campHeadcount.js
// 참여 교회가 최소 수를 채우면 조건 문구에 줄을 긋고 '진행될 예정' 안내를 띄운다 — src/pages/camp-register/index.astro
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as admin from '../functions/api/admin/registrations.js';
import { onRequestPost as register } from '../functions/api/register.js';
import { onRequestGet as capacity } from '../functions/api/capacity/[campId].js';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';
import { resetCampCapacityCache } from '../functions/lib/campCapacity.js';
import { registrationSpots, countsTowardGauge, recountHeadcount, headcountMarkKey } from '../functions/lib/campHeadcount.js';
import { fakeAssets } from './helpers/campSchedulesAssets.mjs';

const UNITY = '2027-unity-winter';

async function setup() {
  const store = new Map();
  const kv = {
    get: async (k, type) => { const v = store.get(k); if (v === undefined) return null; return type === 'json' ? JSON.parse(v) : v; },
    put: async (k, v) => { store.set(k, v); },
    delete: async k => { store.delete(k); },
    list: async ({ prefix }) => ({ keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }),
  };
  const env = { CAMP_KV: kv, ADMIN_PASSWORD: 'secret', ASSETS: fakeAssets({ list: [{ id: UNITY, capacity: 70 }, { id: '2027-wolko-winter', capacity: 40 }] }) };
  const token = await createHubSessionToken('secret', 'admin@wolko.org', 'master');
  const auth = { Authorization: `Bearer ${token}` };
  const bg = [];
  const ctx = request => ({ env, request, waitUntil: t => bg.push(t) });
  const signup = async fields => {
    resetCampCapacityCache();
    const payload = { registrationType: 'group', campId: UNITY, participants: [], email: 't@example.com', phone: '01012345678', name: '담당자',
      refundBank: '은행', refundAccount: '1', refundHolder: '홍', mediaConsent: 'yes', referralSource: '교회', ...fields };
    const realNow = Date.now; Date.now = () => Date.parse('2026-12-16T12:00:00+09:00');
    try { return await register(ctx(new Request('https://x/api/register', { method: 'POST', body: JSON.stringify(payload) }))); }
    finally { Date.now = realNow; }
  };
  // 응답 직후(뒤에서 하는 일을 기다리지 않고) 공개 신청 현황을 읽는다
  const pub = async campId => (await capacity({ params: { campId }, env })).json();
  const settle = () => Promise.allSettled(bg.splice(0));
  const list = campId => admin.onRequestGet(ctx(new Request(`https://x/api/admin/registrations?campId=${campId}`, { headers: auth })));
  const remove = (campId, regId) => admin.onRequestDelete(ctx(new Request(`https://x/api/admin/registrations?campId=${campId}&regId=${regId}`, { method: 'DELETE', headers: auth })));
  return { store, env, signup, pub, settle, list, remove };
}
const regsOf = (store, campId) => [...store.entries()].filter(([k]) => k.startsWith(`camp:${campId}:reg:`)).map(([, v]) => JSON.parse(v));

test('연합캠프: 교회 단체 신청이 들어오자마자 적어 낸 인원만큼 신청 현황과 참여 교회 수가 늘어난다', async () => {
  const { store, signup, pub, settle } = await setup();
  assert.equal((await signup({ church: '평택교회', groupCount: 12, maleCount: 5, femaleCount: 7 })).status, 200);
  let now = await pub(UNITY);
  assert.equal(now.count, 12, '응답 직후 바로 12명');
  assert.equal(now.submissions, 12);
  assert.equal(now.churches, 1);
  assert.equal((await signup({ church: '새빛교회', groupCount: 8 })).status, 200);
  assert.equal((await signup({ church: '빛의 교회', groupCount: 5 })).status, 200);
  now = await pub(UNITY);
  assert.deepEqual([now.count, now.churches], [25, 3]);
  // 공개 응답에는 숫자만 — 이름 · 연락처 · 교회 이름은 나가지 않는다
  const body = JSON.stringify(now);
  for (const secret of ['담당자', '01012345678', 't@example.com', '평택']) assert.ok(!body.includes(secret), secret);
  await settle();
  assert.equal(store.get(`camp:${UNITY}:submissions`), '25');
});

test('연합캠프: 지우기 · 명단 입력 · 스태프 · 중복 신청에도 숫자가 틀어지지 않는다', async () => {
  const { store, env, signup, pub, settle, list, remove } = await setup();
  await signup({ church: '평택교회', groupCount: 10 });
  await signup({ church: '평택 교회', groupCount: 4, phone: '01099998888' });   // 같은 교회가 한 번 더(인원은 더하고 교회는 한 곳)
  await settle();
  let now = await pub(UNITY);
  assert.deepEqual([now.count, now.churches], [14, 1]);

  // 스태프 지원 기록은 세지 않는다
  store.set(`camp:${UNITY}:reg:staff1`, JSON.stringify({ regId: 'staff1', campId: UNITY, registrationType: 'staff', church: '다른교회' }));
  // 명단이 적어 낸 인원보다 많이 들어오면 이름 수로 센다
  const [first] = regsOf(store, UNITY).filter(r => r.groupCount === 4);
  store.set(`camp:${UNITY}:reg:${first.regId}`, JSON.stringify({ ...first, participants: Array.from({ length: 6 }, (_, i) => ({ name: `학생${i}`, gender: i % 2 ? 'female' : 'male' })) }));
  assert.equal((await list(UNITY)).status, 200);
  await settle();
  now = await pub(UNITY);
  assert.equal(now.count, 16, '10 + 이름 6명(스태프 제외)');
  assert.equal(now.submissions, 16, '공개 숫자와 정원 게이트가 같은 값');

  // 한 교회 신청을 지우면 바로 줄어든다
  assert.equal((await remove(UNITY, first.regId)).status, 200);
  await settle();
  now = await pub(UNITY);
  assert.deepEqual([now.count, now.churches], [10, 1]);

  // 어긋난 카운터(예전 값)는 다음 신청 때 기록 전체에서 다시 센다
  store.set(`camp:${UNITY}:submissions`, '2');
  const late = await signup({ church: '새빛교회', groupCount: 3, phone: '01077776666' });
  assert.equal(late.status, 200, JSON.stringify(await late.clone().json()));
  assert.equal((await pub(UNITY)).count, 13);
  assert.equal(await recountHeadcount(env, '2027-wolko-winter'), null, '다른 캠프는 이 방식으로 세지 않는다');
});

test('배포 직후: 이 기준으로 센 적이 없으면 첫 공개 조회 때 한 번 세어 둔다', async () => {
  const { store, pub } = await setup();
  store.set(`camp:${UNITY}:reg:a`, JSON.stringify({ regId: 'a', campId: UNITY, registrationType: 'group', groupCount: 9, participants: [], church: '가' }));
  store.set(`camp:${UNITY}:submissions`, '0');
  store.set(`camp:${UNITY}:count`, '0');
  assert.equal((await pub(UNITY)).count, 9);
  assert.equal(store.get(headcountMarkKey(UNITY)), '1');
});

test('다른 캠프는 그대로: 명단 추후 제출 단체는 이름이 들어올 때까지 0명, 게이지는 예약금 확인 뒤', () => {
  const deferred = { campId: '2027-wolko-winter', registrationType: 'group', groupCount: 10, participants: [], status: 'pending' };
  assert.equal(registrationSpots(deferred).total, 0);
  assert.equal(countsTowardGauge(deferred), false);
  assert.equal(countsTowardGauge({ ...deferred, status: 'deposit' }), true);
  const unity = { ...deferred, campId: UNITY, maleCount: 4, femaleCount: 6 };
  assert.deepEqual(registrationSpots(unity), { total: 10, male: 4, female: 6 });
  assert.equal(countsTowardGauge(unity), true);
  assert.equal(countsTowardGauge({ ...unity, registrationType: 'staff' }), false);
});

test('신청 카드: 최소 교회 수를 채우면 조건 문구에 줄을 긋고 진행 안내를 띄운다(한/영)', () => {
  const page = readFileSync(new URL('../src/pages/camp-register/index.astro', import.meta.url), 'utf8');
  assert.match(page, /data-church-min=\{churchMinimum\(s\.id\)\.min\}/);
  assert.match(page, /\$\{churchMinimum\(s\.id\)\.min\}개 이상 교회가 참여하여 연합캠프가 진행될 예정입니다\./);
  assert.match(page, /or more churches have joined, so the Unity Camp will go ahead\./);
  assert.match(page, /\.crp-churches\.is-met \.crp-church-note \{[^}]*text-decoration: line-through/);
  assert.match(page, /\.crp-church-met \{ display: none;/);
  assert.match(page, /churchBox\.classList\.toggle\('is-met', churchMin > 0 && data\.churches >= churchMin\)/);
  assert.match(page, /loadCrpCapacities\(\); \/\/ 방금 신청한 인원/, '신청 직후 카드 숫자를 다시 불러온다');
});

test('연합캠프 정원 · 예비: 교회는 인원 때문에 돌려보내지 않고, 다 들어가지 못하면 예비 · 예비 자리까지 차면 마감', async () => {
  const { store, signup, pub } = await setup();
  store.set(`camp:${UNITY}:reg:old`, JSON.stringify({ regId: 'old', campId: UNITY, registrationType: 'group', groupCount: 55, participants: [], church: '가' }));
  assert.equal((await pub(UNITY)).count, 55);
  const fit = await (await signup({ church: '나', groupCount: 15 })).json();
  assert.deepEqual([fit.success, fit.isWaitlist], [true, false], '55 + 15 = 70, 정원 안');
  const wait = await (await signup({ church: '다', groupCount: 12, phone: '01000000002' })).json();
  assert.deepEqual([wait.success, wait.isWaitlist, wait.waitlistNumber], [true, true, 1], '남은 자리보다 많아도 예비로 받는다');
  assert.equal((await pub(UNITY)).count, 82);
  const closed = await signup({ church: '라', groupCount: 3, phone: '01000000003' });
  assert.equal(closed.status, 409, '예비 자리(70 + 10)까지 차면 마감');
  assert.match((await closed.json()).error, /마감/);
  assert.equal((await pub(UNITY)).count, 82, '거절된 신청은 세지 않는다');
  const page = readFileSync(new URL('../src/pages/camp-register/index.astro', import.meta.url), 'utf8');
  assert.match(page, /else if \(!crpIsUnionCampMode\(\) && currentRegisteredCount !== null && gTotal > gRemaining\)/, '신청서도 연합캠프는 남은 자리로 막지 않는다');
});

test('신청 화면: 연합캠프 예비 접수를 알리고, 사전 안내에는 인원으로 센 예비 번호를 보이지 않는다', () => {
  const page = readFileSync(new URL('../src/pages/camp-register/index.astro', import.meta.url), 'utf8');
  assert.match(page, /\+ crpUnityWaitlistLine\(data, isEn\)/);
  assert.match(page, /function crpUnityWaitlistLine\(data, isEn\) \{\n  if \(!data \|\| !data\.isWaitlist\) return '';/);
  assert.match(page, /if \(crpIsUnionCampId\(campId\)\) \{\n\s+\/\/ 연합캠프는 예비로 받은 순서대로 번호를 주므로/);
  assert.match(page, /if \(waitlistNotice\) \{ waitlistNotice\.hidden = true; crpResetWaitlistLines\(waitlistNotice\); \}/, '다른 캠프(성별 정원 캠프 포함)를 열면 번호 문구를 되돌린다');
});
