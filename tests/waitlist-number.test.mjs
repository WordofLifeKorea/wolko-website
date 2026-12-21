// 관리자 목록을 다시 셀 때 「마지막으로 준 예비 번호」를 지금 남아 있는 예비 인원으로 맞춘다
// (취소 · 삭제 · 최종확정 뒤에도 번호가 계속 커지지 않게 — functions/api/admin/registrations.js syncSubmissionCounters)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as admin from '../functions/api/admin/registrations.js';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';
import { onRequestPost as register } from '../functions/api/register.js';
import { resetCampCapacityCache } from '../functions/lib/campCapacity.js';
import { fakeAssets } from './helpers/campSchedulesAssets.mjs';

async function setup() {
  const store = new Map();
  const kv = {
    get: async (k, type) => { const v = store.get(k); if (v === undefined) return null; return type === 'json' ? JSON.parse(v) : v; },
    put: async (k, v) => { store.set(k, v); },
    delete: async k => { store.delete(k); },
    list: async ({ prefix }) => ({ keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }),
  };
  const env = { CAMP_KV: kv, ADMIN_PASSWORD: 'secret', ASSETS: fakeAssets({ list: [{ id: '2027-unity-winter', capacity: 2 }, { id: 'test-waitlist-camp', capacity: 2 }] }) };
  const token = await createHubSessionToken('secret', 'admin@wolko.org', 'master');
  const list = campId => admin.onRequestGet({ env, request: new Request(`https://x/api/admin/registrations${campId ? `?campId=${campId}` : ''}`, { headers: { Authorization: `Bearer ${token}` } }) });
  const signup = async fields => {
    resetCampCapacityCache();
    const payload = { registrationType: 'individual', campId: '2027-unity-winter', email: 't@example.com', grade: '6', gender: 'male', church: '교회',
      refundBank: '은행', refundAccount: '1', refundHolder: '홍', mediaConsent: 'yes', ...fields };
    const realNow = Date.now; Date.now = () => Date.parse('2026-11-20T12:00:00+09:00');
    const bg = [];
    try { return await (await register({ env, request: new Request('https://x/api/register', { method: 'POST', body: JSON.stringify(payload) }), waitUntil: t => bg.push(t) })).json(); }
    finally { Date.now = realNow; await Promise.allSettled(bg); }
  };
  return { store, list, signup };
}
const put = (store, campId, id, fields) => store.set(`camp:${campId}:reg:${id}`, JSON.stringify({ regId: id, campId, registrationType: 'individual', name: id, phone: '010', registeredAt: '2026-11-01T00:00:00Z', status: 'pending', ...fields }));

test('예비 번호 기록은 다시 셀 때 남아 있는 예비(최종확정 · 스태프 제외)가 가진 가장 큰 번호로 맞춘다', async () => {
  const { store, list } = await setup();
  const camp = '2027-unity-winter';
  store.set(`camp:${camp}:waitlist:last`, '15');
  put(store, camp, 'a', { gender: 'male' });
  put(store, camp, 'w1', { gender: 'male', isWaitlist: true, waitlistNumber: 1 });
  put(store, camp, 'w2', { registrationType: 'group', participants: [], participantDetailsDeferred: true, groupCount: 20, isWaitlist: true, waitlistNumber: 2 });
  put(store, camp, 'w3', { gender: 'female', isWaitlist: true, waitlistNumber: 3, status: 'confirmed' });
  for (const campId of [camp, '']) {
    store.set(`camp:${camp}:waitlist:last`, '15');
    assert.equal((await list(campId)).status, 200);
    assert.equal(store.get(`camp:${camp}:waitlist:last`), '2', `campId=${campId || '(전체)'}`);
  }
});

test('성별 정원 캠프는 남녀 예비 번호 기록을 따로 맞춘다', async () => {
  const { store, list } = await setup();
  const camp = '2027-wolko-winter';
  store.set(`camp:${camp}:waitlist:last:male`, '9');
  store.set(`camp:${camp}:waitlist:last:female`, '9');
  put(store, camp, 'm1', { gender: 'male', isWaitlist: true, waitlistNumber: 1 });
  put(store, camp, 'm2', { gender: 'male', isWaitlist: true, waitlistNumber: 2 });
  put(store, camp, 'f1', { gender: 'female', isWaitlist: true, waitlistNumber: 1 });
  await list(camp);
  assert.equal(store.get(`camp:${camp}:waitlist:last:male`), '2');
  assert.equal(store.get(`camp:${camp}:waitlist:last:female`), '1');
  assert.equal(store.has(`camp:${camp}:waitlist:last`), false);
});

test('관리자 목록을 연 뒤에도 남아 있는 예비 번호를 다시 주지 않는다(앞 번호가 최종확정돼 예비 수가 줄어도)', async () => {
  const { store, list, signup } = await setup();
  // 명단 추후 제출 단체를 0명으로 세는 보통 캠프(연합캠프는 적어 낸 인원을 바로 센다 — camp-headcount.test.mjs)
  const camp = 'test-waitlist-camp';   // 정원 2
  put(store, camp, 'p1', { gender: 'male' }); put(store, camp, 'p2', { gender: 'female' });
  store.set(`camp:${camp}:submissions`, '2');
  assert.equal((await signup({ campId: camp, name: 'A', phone: '01011110001' })).waitlistNumber, 1);
  assert.equal((await signup({ campId: camp, name: '단체', phone: '01011110002', registrationType: 'group', groupCount: 20, participants: [], participantDetailsDeferred: true })).waitlistNumber, 2);
  assert.equal((await signup({ campId: camp, name: 'B', phone: '01011110003' })).waitlistNumber, 3);
  // A 가 최종확정 → 남은 예비는 단체 · B 둘이지만 B 는 3번을 가지고 있다
  const aKey = [...store.keys()].find(k => k.includes(':reg:') && JSON.parse(store.get(k)).name === 'A');
  store.set(aKey, JSON.stringify({ ...JSON.parse(store.get(aKey)), status: 'confirmed' }));
  await list(camp);
  assert.equal((await signup({ campId: camp, name: 'C', phone: '01011110004' })).waitlistNumber, 4);
});
