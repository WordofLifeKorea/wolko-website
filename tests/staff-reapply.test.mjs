// 스태프로 잘못 지원한 사람: 관리자가 지원서를 지우면 같은 이메일로 크루로 다시 지원할 수 있어야 한다
import test from 'node:test';
import assert from 'node:assert/strict';
import * as register from '../functions/api/staff-register.js';
import * as admin from '../functions/api/admin/registrations.js';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';

const campId = '2027-wolko-winter';
const email = 'student@example.com';
const emailKey = `camp:${campId}:staff:email:${email}`;
const staffForm = {
  role: 'staff', name: '김학생', phone: '010-2222-3333', email, gender: 'female', birthDate: '2010-05-05',
  introduction: '안녕하세요', faithStory: '교회에서', church: '평택교회', cultHistory: 'no', englishAbility: '3', mediaTech: '2',
  previousCamp: 'no', team1: '프로그램', availableCamps: [campId], availableCampNames: ['겨울 월코 영어 캠프'], sensitiveConsent: true,
};
const crewForm = { ...staffForm, role: 'crew', guardianName: '김엄마', guardianRelation: '모', guardianPhone: '010-4444-5555', crewPledge: true };

async function setup(t) {
  const store = new Map();
  const env = {
    ADMIN_PASSWORD: 'secret',
    CAMP_KV: {
      get: async (k, type) => { const v = store.get(k); if (v === undefined) return null; return type === 'json' ? JSON.parse(v) : v; },
      put: async (k, v) => { store.set(k, v); },
      delete: async k => { store.delete(k); },
      list: async ({ prefix }) => ({ keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }),
    },
  };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true }));
  const headers = { Authorization: `Bearer ${await createHubSessionToken('secret', 'admin@wolko.org', 'master')}`, 'Content-Type': 'application/json' };
  const call = async (fn, url, init) => {
    const waits = [];
    const res = await fn({ env, request: new Request(url, { headers, ...init }), waitUntil: p => waits.push(p) });
    await Promise.all(waits);
    return { status: res.status, body: await res.json() };
  };
  return {
    store,
    apply: form => call(register.onRequestPost, 'https://x/api/staff-register', { method: 'POST', body: JSON.stringify(form) }),
    remove: regId => call(admin.onRequestDelete, `https://x/api/admin/registrations?regId=${regId}&campId=${campId}`, { method: 'DELETE' }),
    restore: regId => call(admin.onRequestPost, 'https://x/api/admin/registrations', { method: 'POST', body: JSON.stringify({ action: 'restore', regId, campId }) }),
    regs: () => [...store].filter(([k]) => k.startsWith(`camp:${campId}:reg:`)).map(([, v]) => JSON.parse(v)),
  };
}

test('지원서가 남아 있으면 같은 이메일은 막고, 삭제하면 크루로 다시 지원할 수 있다', async t => {
  const s = await setup(t);
  assert.equal((await s.apply(staffForm)).status, 200);
  assert.equal((await s.apply(crewForm)).status, 409);
  const [old] = s.regs();
  assert.equal((await s.remove(old.regId)).status, 200);
  assert.equal(s.store.has(emailKey), false);
  assert.equal((await s.apply(crewForm)).status, 200);
  assert.deepEqual(s.regs().map(r => r.role), ['crew']);
  assert.equal((await s.apply(crewForm)).status, 409, '다시 지원한 뒤에는 또 막는다');
});

test('고치기 전에 지워서 이메일 표시만 남은 사람도 다시 지원할 수 있다', async t => {
  const s = await setup(t);
  s.store.set(emailKey, 'staff-old-1');
  assert.equal((await s.apply(crewForm)).status, 200);
});

test('새 지원서가 있으면 예전 지원서는 복원할 수 없고, 예전 표시가 새 지원서 표시를 지우지 않는다', async t => {
  const s = await setup(t);
  await s.apply(staffForm);
  const [old] = s.regs();
  await s.remove(old.regId);
  await s.apply(crewForm);
  const [crew] = s.regs();
  assert.equal((await s.restore(old.regId)).status, 409);
  assert.equal(s.store.get(emailKey), crew.regId);

  s.store.set(`camp:${campId}:reg:${old.regId}`, JSON.stringify(old));
  await s.remove(old.regId);
  assert.equal(s.store.get(emailKey), crew.regId);
});

test('복원하면 이메일 중복 표시도 돌아온다', async t => {
  const s = await setup(t);
  await s.apply(staffForm);
  const [old] = s.regs();
  await s.remove(old.regId);
  assert.equal((await s.restore(old.regId)).status, 200);
  assert.equal(s.store.get(emailKey), old.regId);
  assert.equal((await s.apply(crewForm)).status, 409);
});
