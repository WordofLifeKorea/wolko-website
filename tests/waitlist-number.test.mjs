// 관리자 목록을 다시 셀 때 「마지막으로 준 예비 번호」를 지금 남아 있는 예비 인원으로 맞춘다
// (취소 · 삭제 · 최종확정 뒤에도 번호가 계속 커지지 않게 — functions/api/admin/registrations.js syncSubmissionCounters)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as admin from '../functions/api/admin/registrations.js';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';

async function setup() {
  const store = new Map();
  const kv = {
    get: async (k, type) => { const v = store.get(k); if (v === undefined) return null; return type === 'json' ? JSON.parse(v) : v; },
    put: async (k, v) => { store.set(k, v); },
    delete: async k => { store.delete(k); },
    list: async ({ prefix }) => ({ keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }),
  };
  const env = { CAMP_KV: kv, ADMIN_PASSWORD: 'secret' };
  const token = await createHubSessionToken('secret', 'admin@wolko.org', 'master');
  const list = campId => admin.onRequestGet({ env, request: new Request(`https://x/api/admin/registrations${campId ? `?campId=${campId}` : ''}`, { headers: { Authorization: `Bearer ${token}` } }) });
  return { store, list };
}
const put = (store, campId, id, fields) => store.set(`camp:${campId}:reg:${id}`, JSON.stringify({ regId: id, campId, registrationType: 'individual', name: id, phone: '010', registeredAt: '2026-11-01T00:00:00Z', status: 'pending', ...fields }));

test('예비 번호 기록은 다시 셀 때 남아 있는 예비 인원(최종확정 · 스태프 제외)으로 맞춘다', async () => {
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
  put(store, camp, 'm1', { gender: 'male', isWaitlist: true });
  put(store, camp, 'm2', { gender: 'male', isWaitlist: true });
  put(store, camp, 'f1', { gender: 'female', isWaitlist: true });
  await list(camp);
  assert.equal(store.get(`camp:${camp}:waitlist:last:male`), '2');
  assert.equal(store.get(`camp:${camp}:waitlist:last:female`), '1');
  assert.equal(store.has(`camp:${camp}:waitlist:last`), false);
});
