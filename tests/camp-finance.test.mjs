// 캠프 관리자 「재정」 탭: 참가비 수입 · 장학금 · 경비 리포트 · 직접 입력 계산과 권한, 그리고 경비 자료를 건드리지 않는지
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../public/wolko-camp-finance.js';
import * as Fin from '../functions/api/admin/camp-finance.js';
import * as Reports from '../functions/api/expense/reports.js';
import * as Admin from '../functions/api/admin/registrations.js';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';
import { ACCOUNTANT_EMAILS, EXPENSE_ADMIN_EMAILS, bustReportCache } from '../functions/lib/expenses.js';
import { unityCampQuote } from '../functions/lib/winterCampPolicy.js';

const { compute } = globalThis.WolkoCampFinance;
const policies = {
  basic: { discounts: { sibling: 50000, excellent_camper: 150000 } },
  W: { fee: 550000, discounts: { early_bird: 50000, sibling: 50000, james_memory: 0 } },
  U: { fee: 90000, early: { until: '2026-12-14T23:59:59.999+09:00', amount: 10000 } },
};
const winter = { id: 'w', fee: 550000, deposit: 50000 };
const reg = (over = {}) => ({ campId: 'w', registrationType: 'individual', status: 'confirmed', scholarshipPolicyVersion: 'W', campFeeBase: 550000, scholarshipDiscountAmount: 0, depositAmount: 50000, ...over });
const run = (camp, regs, expenses = [], entries = []) => compute(camp, { regs, expenses, entries, policies });

test('지금까지: 확정은 할인 뺀 참가비, 예약금 확인은 예약금만 · 최종 합계: 예비를 뺀 신청 모두 완납', () => {
  const c = run(winter, [
    reg({ scholarshipDiscountAmount: 100000, scholarshipDiscounts: { early_bird: 1, sibling: 1, james_memory: 1 }, scholarshipDeferredReward: 100000 }),
    reg({ status: 'deposit' }), reg({ status: 'pending' }),
    reg({ status: 'pending', isWaitlist: true }), reg({ status: 'deposit', isWaitlist: true }),
    reg({ registrationType: 'staff' }), reg({ campId: 'other' }),
  ]);
  assert.deepEqual([c.now.base, c.now.discount, c.now.deposit, c.now.income], [550000, 100000, 100000, 550000]);
  assert.deepEqual([c.all.base, c.all.discount, c.all.income, c.all.heads], [1650000, 100000, 1550000, 3]);
  assert.equal(c.parts.early_bird.now, 50000);
  assert.equal(c.parts.sibling.all, 50000);
  assert.equal(c.notes.reward, 100000);
  assert.equal(c.notes.waitDeposit, 50000);
});

test('지출: 송금 완료만 지금까지, 승인된 경비는 최종 합계에 · 직접 입력한 수입과 지출은 양쪽 · 지운 내역은 빼고 센다', () => {
  const c = run(winter, [reg()], [
    { campId: 'w', amount: 200000, paid: true }, { campId: 'w', amount: 300000, paid: false }, { campId: '', amount: 999, paid: true },
  ], [
    { campId: 'w', kind: 'expense', amount: 400000 }, { campId: 'w', kind: 'income', amount: 10000 }, { campId: 'w', kind: 'expense', amount: 7, deleted: true },
  ]);
  assert.deepEqual([c.now.income, c.now.spent, c.now.net], [560000, 600000, -40000]);
  assert.deepEqual([c.all.income, c.all.spent, c.all.net], [560000, 900000, -340000]);
});

test('참가비를 알 수 없는 기록(기본 499,000원이 적힌 캠프)은 넣지 않고 몇 건인지 알린다', () => {
  const c = run({ id: 'w', fee: null }, [reg({ scholarshipPolicyVersion: undefined, campFeeBase: 499000 })]);
  assert.equal(c.now.income, 0);
  assert.equal(c.notes.unknownFee, 1);
  assert.equal(run({ id: 'w', fee: 90000 }, [reg({ scholarshipPolicyVersion: undefined, campFeeBase: 499000 })]).notes.unknownFee, 1);
});

test('연합캠프: 신청 인원 × 참가비, 12월 14일까지 접수했으면 인원마다 할인', () => {
  const g = { campId: 'w', registrationType: 'group', groupCount: 10, participants: [], scholarshipPolicyVersion: 'U', status: 'confirmed' };
  const c = run({ id: 'w' }, [{ ...g, registeredAt: '2026-12-10T00:00:00Z' }, { ...g, registeredAt: '2026-12-16T00:00:00Z' }]);
  assert.deepEqual([c.now.base, c.now.discount, c.now.income, c.now.heads], [1800000, 100000, 1700000, 20]);
  // 관리자가 장학금을 준 기록은 기록된 할인을 그대로 쓴다
  const staff = run({ id: 'w' }, [{ ...g, registeredAt: '2026-12-10T00:00:00Z', campFeeBase: 900000, scholarshipDiscountAmount: 250000, scholarshipDiscounts: { early_registration: 10, sibling: 3 } }]);
  assert.deepEqual([staff.now.income, staff.parts.sibling.now, staff.parts.early_registration.now], [650000, 150000, 100000]);
});

function setup() {
  bustReportCache();
  const store = new Map();
  const kv = {
    get: async (k, type) => { const v = store.get(k); return v ? (type === 'json' ? JSON.parse(v.value) : v.value) : null; },
    put: async (k, value, o = {}) => { store.set(k, { value, metadata: o.metadata }); },
    delete: async k => { store.delete(k); },
    list: async ({ prefix }) => ({ keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name, metadata: store.get(name).metadata })), list_complete: true }),
  };
  const env = { CAMP_KV: kv, ADMIN_PASSWORD: 'secret' };
  const call = async (fn, email, body, method = body ? 'POST' : 'GET', url = 'https://x/api') => {
    store.set(`hub:account:${email}`, { value: JSON.stringify({ email, name: '예시', role: 'counselor', status: 'approved' }) });
    const token = await createHubSessionToken('secret', email, 'counselor');
    const res = await fn({ env, waitUntil: p => p, request: new Request(url, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }) });
    return { status: res.status, ...(await res.json()) };
  };
  const report = (id, status, rows, submittedAt = '2026-12-31T00:00:00.000Z') => store.set(`expense:report:${id}`, { value: JSON.stringify({ id, status, submitterName: '예시', submitterEmail: 'a@wol.org', submittedAt, rows }) });
  return { store, env, call, report };
}
const camp = 'Junior Camp (8040)';
const accountant = ACCOUNTANT_EMAILS[0], approver = EXPENSE_ADMIN_EMAILS.find(e => !ACCOUNTANT_EMAILS.includes(e));

test('권한: 경비 승인자는 보기만, 회계 담당은 고치기까지, 다른 사람은 볼 수도 없다', async () => {
  const { call } = setup();
  assert.equal((await call(Fin.onRequestGet, 'someone@wol.org')).status, 403);
  assert.equal((await call(Fin.onRequestPost, 'someone@wol.org', { action: 'add' })).status, 403);
  assert.equal((await call(Fin.onRequestGet, approver)).canEdit, false);
  assert.equal((await call(Fin.onRequestPost, approver, { action: 'add' })).status, 403);
  assert.equal((await call(Fin.onRequestGet, accountant)).canEdit, true);
});

test('경비를 캠프에 넣고 빼도 경비 리포트와 영수증은 그대로이고, 승인 전 · 반려 경비는 나오지 않는다', async () => {
  const { store, call, report } = setup();
  const receipts = [{ id: 'f1', name: 'a.jpg' }];
  report('r1', 'processed', [{ account: camp, item: '간식', amountKrw: 5000, receipts, withdrawAccount: 'junior-camp' }, { account: 'Meals', item: '저녁', amountKrw: 700, campId: '' }]);
  report('r2', 'approved', [{ account: camp, item: '버스', amountKrw: 9000, campId: 'camp-a' }]);
  report('r3', 'submitted', [{ account: camp, item: 'x', amountKrw: 1 }]);
  report('r4', 'rejected', [{ account: camp, item: 'y', amountKrw: 1 }]);
  const before = store.get('expense:report:r1').value;
  const rows = async () => Object.fromEntries((await call(Fin.onRequestGet, accountant)).expenses.map(x => [`${x.reportId}:${x.row}`, x]));
  let got = await rows();
  assert.deepEqual(Object.keys(got).sort(), ['r1:0', 'r1:1', 'r2:0']);
  assert.equal(got['r1:0'].campExpense, true); assert.equal(got['r1:0'].campId, ''); assert.equal(got['r1:1'].campExpense, false);
  assert.equal(got['r2:0'].campId, 'camp-a'); assert.equal(got['r2:0'].paid, false);
  assert.doesNotMatch(JSON.stringify(got), /receipts|a@wol\.org|junior-camp/, '영수증 · 이메일 · 출금 계좌는 내보내지 않는다');

  assert.equal((await call(Fin.onRequestPost, accountant, { action: 'assign', reportId: 'r1', row: 0, campId: 'camp-b' })).status, 200);
  assert.equal((await call(Fin.onRequestPost, accountant, { action: 'assign', reportId: 'r2', row: 0, campId: '' })).status, 200);
  got = await rows();
  assert.equal(got['r1:0'].campId, 'camp-b'); assert.equal(got['r2:0'].campId, '');
  assert.equal(store.get('expense:report:r1').value, before, '경비 리포트는 한 글자도 바뀌지 않는다');
  assert.equal((await call(Fin.onRequestPost, accountant, { action: 'assign', reportId: 'r3', row: 0, campId: 'camp-b' })).status, 404);
  assert.equal((await call(Fin.onRequestPost, accountant, { action: 'assign', reportId: 'r1', row: 9, campId: 'camp-b' })).status, 404);
});

test('캠프 칸이 생기기 전에 낸 캠프 경비는 월코 영어 캠프로 세고, 직접 고른 캠프와 빼기 · 넣기가 먼저다', async () => {
  const { store, call, report } = setup(), before = '2026-12-20T00:00:00.000Z';
  report('old', 'processed', [{ account: camp, item: '간식', amountKrw: 1 }, { account: 'Meals', item: '저녁', amountKrw: 2 }, { account: 'Meals', item: '물', amountKrw: 3, withdrawAccount: 'junior-camp' }, { account: camp, item: '버스', amountKrw: 4, campId: 'camp-a' }, { account: camp, item: '공통', amountKrw: 5, campId: 'undecided' }, { account: 'Meals', item: '바뀜', amountKrw: 8, campId: 'camp-a' }], before);
  report('wait', 'submitted', [{ account: camp, item: '대기', amountKrw: 6 }], before);
  report('new', 'approved', [{ account: camp, item: '나중', amountKrw: 7 }]);
  const kept = store.get('expense:report:old').value;
  const rows = async () => Object.fromEntries((await call(Fin.onRequestGet, accountant)).expenses.map(x => [`${x.reportId}:${x.row}`, x.campId]));
  assert.deepEqual(await rows(), { 'old:0': '2027-wolko-winter', 'old:1': '', 'old:2': '2027-wolko-winter', 'old:3': 'camp-a', 'old:4': 'undecided', 'old:5': '', 'new:0': '' });
  await call(Fin.onRequestPost, accountant, { action: 'assign', reportId: 'old', row: 0, campId: '' });
  await call(Fin.onRequestPost, accountant, { action: 'assign', reportId: 'old', row: 2, campId: 'camp-b' });
  const got = await rows();
  assert.deepEqual([got['old:0'], got['old:2']], ['', 'camp-b']);
  assert.equal(store.get('expense:report:old').value, kept);
  report('wait', 'approved', [{ account: camp, item: '대기', amountKrw: 6 }], before); bustReportCache();   // 기다리던 리포트가 나중에 승인돼도 같다
  assert.equal((await rows())['wait:0'], '2027-wolko-winter');
});

test('경비 리포트: 캠프 고르는 칸은 카테고리 바로 다음이고, 고르지 않으면 낼 수 없다', () => {
  const page = readFileSync(new URL('../src/pages/portal/expense/index.astro', import.meta.url), 'utf8');
  assert.match(page, /data-f="account"[\s\S]{0,500}data-campline[\s\S]{0,900}ex-fld-item/);
  assert.match(page, /isCampRow\(r\) && !r\.campId\)[\s\S]{0,120}\n\s*if \(noCamp >= 0\) \{ toast/);
});

test('직접 입력: 더하기 · 고치기 · 지우기 · 되살리기, 지워도 기록과 고친 이력이 남는다', async () => {
  const { store, call } = setup();
  const post = body => call(Fin.onRequestPost, accountant, body);
  const value = { campId: 'camp-a', kind: 'expense', date: '2026-12-01', title: '가'.repeat(80), amount: 12000, note: '나'.repeat(200) };
  const { entry } = await post({ action: 'add', ...value });
  assert.equal(entry.title.length, 50);
  const key = `campfinance:entry:${entry.id}`;
  assert.ok(new TextEncoder().encode(JSON.stringify(store.get(key).metadata)).length <= 1024, 'KV 메타데이터 한도');
  const seen = () => JSON.parse(store.get(key).value).updatedAt;
  assert.equal((await post({ action: 'edit', id: entry.id, seen: 'old', ...value })).status, 409, '다른 곳에서 바뀐 내역은 덮어쓰지 않는다');
  assert.equal((await post({ action: 'edit', id: entry.id, seen: seen(), ...value, title: '식재료', amount: 13000 })).entry.amount, 13000);
  assert.equal((await post({ action: 'remove', id: entry.id, seen: seen() })).entry.deleted, true);
  assert.equal((await call(Fin.onRequestGet, accountant)).entries[0].deleted, true);
  assert.equal((await post({ action: 'restore', id: entry.id, seen: seen() })).entry.deleted, false);
  const saved = JSON.parse(store.get(key).value);
  assert.deepEqual(saved.log.map(l => l.action), ['add', 'edit', 'remove', 'restore']);
  assert.equal(saved.log[1].before.amount, 12000);
  for (const bad of [{ amount: 0 }, { amount: 1.5 }, { amount: 'x' }, { title: ' ' }, { date: '2026-02-31' }, { campId: '../x' }]) assert.equal((await post({ action: 'add', ...value, ...bad })).status, 400, JSON.stringify(bad));
});

test('경비 리포트를 낼 때 고른 캠프는 캠프 경비에만 저장된다', async () => {
  const { call, report, store } = setup();
  const realFetch = globalThis.fetch; globalThis.fetch = async () => Response.json({});
  try {
    const row = { source: 'Camp', currency: 'KRW', amount: 1000, item: '간식', when: '2026-12-01', receipts: [], noReceiptReason: '분실', campId: 'camp-a' };
    const out = await call(Reports.onRequestPost, 'member@wol.org', { description: 'Dec', rows: [{ ...row, account: camp }, { ...row, account: 'Meals Expenditure (5435)' }, { ...row, account: camp, campId: '<b>' }] });
    assert.equal(out.status, 200, out.error);
    assert.deepEqual(out.report.rows.map(r => r.campId), ['camp-a', undefined, undefined]);
  } finally { globalThis.fetch = realFetch; }
});

test('연합캠프 신청에서 학생을 빼도 1인 참가비가 그대로다(499,000원으로 바뀌지 않는다)', async () => {
  const { call, store } = setup();
  const id = '2027-unity-winter', registeredAt = '2026-12-10T00:00:00.000Z';
  const participants = Array.from({ length: 10 }, (_, i) => ({ name: `학생${i}`, gender: 'male' }));
  store.set(`camp:${id}:reg:u1`, { value: JSON.stringify({ regId: 'u1', campId: id, registrationType: 'group', status: 'pending', groupCount: 10, participants, registeredAt, ...unityCampQuote(10, registeredAt) }) });
  const out = await call(Admin.onRequestPut, 'admin@wolko.org', { action: 'removeParticipant', regId: 'u1', campId: id, participantIndex: 0 }, 'PUT');
  assert.equal(out.status, 200, out.error);
  const saved = JSON.parse(store.get(`camp:${id}:reg:u1`).value);
  assert.deepEqual([saved.campFeeBase, saved.scholarshipDiscountAmount, saved.campFeeFinal], [810000, 90000, 720000]);
  const edit = await call(Admin.onRequestPut, 'admin@wolko.org', { regId: 'u1', campId: id, field: 'scholarshipDiscounts', value: { sibling: 3 } }, 'PUT');
  assert.equal(edit.status, 200, edit.error);
  assert.deepEqual([edit.reg.campFeeBase, edit.reg.campFeeFinal, edit.reg.scholarshipDiscounts], [810000, 570000, { early_registration: 9, sibling: 3 }], '미리 등록 할인도, 관리자가 준 장학금도 남는다');
});

test('화면: 재정 탭은 서버가 허락한 계정에만 켜진다', () => {
  const page = readFileSync(new URL('../src/pages/portal/wolkoadmin.astro', import.meta.url), 'utf8');
  assert.match(page, /id="admViews" hidden/);
  assert.match(page, /if \(me\.canViewCampFinance\) setupFinance\(\);/);
});
