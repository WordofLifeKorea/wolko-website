import assert from 'node:assert/strict';
import test from 'node:test';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';
import { periodFor, shiftPeriod, todayKst, isDefaultClosedDay } from '../functions/lib/carDrive.js';
import * as D from '../functions/api/car/drive.js';
import * as RM from '../functions/api/car/drive-reminders.js';

function memoryEnv(extra = {}) {
  const values = new Map();
  return {
    ADMIN_PASSWORD: 'test-secret',
    CAMP_KV: {
      async get(key, type) { const v = values.get(key); if (v === undefined) return null; return type === 'json' ? JSON.parse(v) : v; },
      async put(key, value) { values.set(key, value); },
      async delete(key) { values.delete(key); },
      async list({ prefix = '' } = {}) { return { keys: [...values.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }; },
    },
    ...extra,
  };
}
async function addAccount(env, email, name, extra = {}) {
  await env.CAMP_KV.put(`hub:account:${email}`, JSON.stringify({ email, name, status: 'approved', phone: '010-1234-5678', campus: 'wolko', ...extra }));
  return createHubSessionToken(env.ADMIN_PASSWORD, email, extra.role || 'counselor');
}
const req = (method, path, token, body) => new Request('https://t.co' + path, {
  method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
});
const plusDays = (dateStr, n) => { const d = new Date(dateStr + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nextWeekday = () => { // 오늘 이후 가장 가까운 화요일
  const d = new Date(todayKst() + 'T00:00:00Z');
  do { d.setUTCDate(d.getUTCDate() + 1); } while (d.getUTCDay() !== 2);
  return d.toISOString().slice(0, 10);
};

test('2주 구간: 월요일 시작, 월~일 × 2주 = 14일, 앞뒤로 14일씩 이동', () => {
  const p = periodFor('2026-10-08');
  assert.equal(p.start, '2026-10-05');
  assert.equal(p.end, '2026-10-18');
  assert.equal(p.days.length, 14);
  assert.deepEqual([p.days[0], p.days[6], p.days[7], p.days[13]], ['2026-10-05', '2026-10-11', '2026-10-12', '2026-10-18']);
  assert.equal(periodFor('2026-10-19').start, '2026-10-19');
  assert.equal(periodFor('2026-10-04').start, '2026-09-21', '기준일 이전도 14일 단위');
  assert.equal(shiftPeriod('2026-10-05', 1), '2026-10-19');
  assert.equal(isDefaultClosedDay('2026-10-11'), true, '일요일은 기본 닫힘');
  assert.equal(isDefaultClosedDay('2026-10-10'), true, '토요일은 기본 닫힘');
  assert.equal(isDefaultClosedDay('2026-10-12'), true, '월요일은 기본 닫힘');
  assert.equal(isDefaultClosedDay('2026-10-13'), false, '화요일은 기본 열림');
});

test('평택센터 멤버만 신청할 수 있고, 제주 소속은 거절된다', async () => {
  const env = memoryEnv();
  const pt = await addAccount(env, 'pt@wol.org', '평택 멤버');
  const jj = await addAccount(env, 'jj@wol.org', '제주 멤버', { campus: 'jeju' });
  const jeremy = await addAccount(env, 'jeremyrodgers@wol.org', 'Jeremy');
  assert.equal((await D.onRequestGet({ env, request: req('GET', '/api/car/drive', pt) })).status, 200);
  assert.equal((await D.onRequestGet({ env, request: req('GET', '/api/car/drive', jj) })).status, 403);
  assert.equal((await D.onRequestGet({ env, request: req('GET', '/api/car/drive', jeremy) })).status, 403, 'Jeremy는 제주로 고정');
  assert.equal((await D.onRequestGet({ env, request: req('GET', '/api/car/drive', 'bad') })).status, 401);
});

test('칸 신청 · 중복 거절 · 본인만 취소 · 휴대폰 번호 필요', async () => {
  const env = memoryEnv();
  const a = await addAccount(env, 'a@wol.org', '가나다');
  const b = await addAccount(env, 'b@wol.org', '라마바', { phone: '' });
  const admin = await createHubSessionToken(env.ADMIN_PASSWORD, 'admin@wolko.org', 'master');
  const date = nextWeekday();
  const post = (token, body) => D.onRequestPost({ env, request: req('POST', '/api/car/drive', token, body) });
  assert.equal((await post(a, { date, slot: 'pickup' })).status, 201);
  assert.equal((await post(b, { date, slot: 'pickup', phone: '010-9999-0000' })).status, 409, '이미 찬 칸');
  assert.equal((await post(b, { date, slot: 'pickup' })).status, 400, '번호가 없으면 오전 픽업 신청 불가');
  assert.equal((await post(b, { date, slot: 'dropoff' })).status, 201, '드롭오프는 번호 없이도 가능');
  assert.equal((await post(a, { date: '2020-01-06', slot: 'pickup' })).status, 400, '지난 날짜');
  assert.equal((await post(a, { date: plusDays(date, 5), slot: 'pickup' })).status, 409, '일요일은 기본 닫힘');
  assert.equal((await post(a, { date: plusDays(date, 4), slot: 'pickup' })).status, 409, '토요일은 기본 닫힘');
  const get = async token => (await D.onRequestGet({ env, request: req('GET', `/api/car/drive?start=${date}`, token) })).json();
  const view = await get(b);
  assert.deepEqual(view.slots[`${date}:pickup`], { name: '가나다', mine: false });
  assert.equal(JSON.stringify(view).includes('010-'), view.me.phone ? true : false, '다른 사람 번호는 목록에 나가지 않는다');
  const del = (token, slot) => D.onRequestDelete({ env, request: req('DELETE', `/api/car/drive?date=${date}&slot=${slot}`, token) });
  assert.equal((await del(b, 'pickup')).status, 403);
  assert.equal((await del(a, 'pickup')).status, 200);
  assert.equal((await post(b, { date, slot: 'pickup', phone: '010-9999-0000' })).status, 201, '취소 후 다시 신청 가능');
  assert.equal((await del(admin, 'pickup')).status, 200, '마스터는 누구든 취소');
});

test('/api/hub/me 는 로그인한 계정의 이름과 이메일을 돌려준다', async () => {
  const { onRequestGet } = await import('../functions/api/hub/me.js');
  const env = memoryEnv();
  const token = await addAccount(env, 'a@wol.org', '김환규');
  const ok = await onRequestGet({ env, request: req('GET', '/api/hub/me', token) });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { name: '김환규', email: 'a@wol.org', role: 'counselor', phone: '010-1234-5678', campus: 'wolko', tools: null, deniedTools: ['/portal/work-status'], mustChangePassword: false, isAccountant: false, canViewCampFinance: false, canAcceptStaff: false });
  assert.equal((await onRequestGet({ env, request: req('GET', '/api/hub/me', 'bad') })).status, 401);
});

test('지정된 표시 이름(hkim3 → 김환규)이 신청 칸과 문자에 쓰인다 — 이미 저장된 신청도 이름으로 보인다', async () => {
  const env = memoryEnv();
  const token = await addAccount(env, 'hkim3@wol.org', 'hkim3');
  const date = nextWeekday();
  await env.CAMP_KV.put(`drive:slot:${date}:pickup`, JSON.stringify({ date, slot: 'pickup', email: 'hkim3@wol.org', name: 'hkim3', phone: '010-1234-5678' }));
  const view = await (await D.onRequestGet({ env, request: req('GET', `/api/car/drive?start=${date}`, token) })).json();
  assert.equal(view.slots[`${date}:pickup`].name, '김환규');
  const ok = await D.onRequestPost({ env, request: req('POST', '/api/car/drive', token, { date, slot: 'dropoff' }) });
  assert.equal((await ok.json()).slot.name, '김환규');
  assert.equal(RM.reminderText('김환규', date).includes('김환규님'), true);
});

test('내 정보 수정: 이름과 휴대폰만 바꿀 수 있고, 바꾼 이름이 곧바로 쓰인다', async () => {
  const { onRequestGet, onRequestPatch } = await import('../functions/api/hub/me.js');
  const env = memoryEnv();
  const token = await addAccount(env, 'hkim3@wol.org', 'hkim3', { campus: 'wolko' });
  const get = async () => (await onRequestGet({ env, request: req('GET', '/api/hub/me', token) })).json();
  assert.equal((await get()).name, '김환규', '이름이 이메일 앞부분뿐이면 지정된 표시 이름');
  const patch = body => onRequestPatch({ env, request: req('PATCH', '/api/hub/me', token, body) });
  assert.equal((await patch({ name: '', phone: '010-1111-2222' })).status, 400);
  assert.equal((await patch({ name: 'a@b.c' })).status, 400);
  assert.equal((await patch({ name: 'Hwankyu Kim', phone: 'abc' })).status, 400);
  const ok = await patch({ name: 'Hwankyu Kim', phone: '010-9999-8888', campus: 'jeju', role: 'master', email: 'x@y.z' });
  assert.equal(ok.status, 200);
  const me = await ok.json();
  assert.deepEqual([me.name, me.phone, me.campus, me.email, me.role], ['Hwankyu Kim', '010-9999-8888', 'wolko', 'hkim3@wol.org', 'admin'], '소속 · 역할 · 이메일은 바뀌지 않는다(역할은 코드의 관리자 목록 기준)');
  assert.equal((await get()).name, 'Hwankyu Kim', '직접 고친 이름이 표시 이름보다 우선');
  const date = nextWeekday();
  const slot = await (await D.onRequestPost({ env, request: req('POST', '/api/car/drive', token, { date, slot: 'pickup' }) })).json();
  assert.equal(slot.slot.name, 'Hwankyu Kim');
});

test('가입 때 등급(관리자/일반 멤버)을 고르고, 관리자는 wolko.org·wol.org 이메일만 신청할 수 있다', async () => {
  const S = await import('../functions/api/hub/signup.js');
  const env = memoryEnv({ RESEND_API_KEY: 'x' });
  globalThis.fetch = async () => ({ ok: true, json: async () => ({}), text: async () => '' });
  const signup = body => S.onRequestPost({ env, request: new Request('https://t.co/api/hub/signup', { method: 'POST', body: JSON.stringify({ phone: '010-1111-2222', password: 'Passw0rd!x', campus: 'wolko', ...body }) }) });
  const get = async email => JSON.parse(await env.CAMP_KV.get(`hub:account:${email}`));
  const bad = await signup({ name: '가', email: 'a@gmail.com', requestedRole: 'admin' });
  assert.equal(bad.status, 400, '관리자 신청은 wolko.org / wol.org 이메일만');
  // 다른 도메인은 이제 가입할 수 있지만 마스터 승인이 필요하다(도메인은 끝까지 정확히 일치해야 자동 가입 대상)
  assert.equal((await signup({ name: '가', email: 'a@wolko.org.evil.com' })).status, 200);
  assert.equal((await get('a@wolko.org.evil.com')).status, 'pending', '비슷한 도메인은 자동 가입 대상이 아니다');
  assert.equal((await signup({ name: '가', email: 'a@wolko.org', requestedRole: 'admin' })).status, 200, 'wolko.org도 관리자 신청 가능');
  const admin = await signup({ name: '나', email: 'b@wol.org', requestedRole: 'admin' });
  assert.equal(admin.status, 200);
  assert.equal((await signup({ name: '다', email: 'c@gmail.com' })).status, 200, '외부 도메인 일반 가입은 승인 대기');
  assert.equal((await get('c@gmail.com')).status, 'pending');
  const member = await signup({ name: '다', email: 'c@wolko.org' });
  assert.equal(member.status, 200);
  assert.deepEqual([(await get('b@wol.org')).requestedRole, (await get('b@wol.org')).role, (await get('b@wol.org')).status], ['admin', null, 'pending'], '신청일 뿐 승인 전에는 권한이 없다');
  assert.equal((await get('c@wolko.org')).requestedRole, 'member');
  assert.equal((await get('c@wolko.org')).status, 'unverified', 'wolko.org 일반 멤버는 메일 인증 후 바로 가입(승인 대기가 아니다)');
});

test('등급은 코드의 목록이 기준: 마스터 admin@wolko.org · 관리자 4명 · 나머지는 일반 멤버, 승인에서도 목록 밖은 관리자로 못 올린다', async () => {
  const H = await import('../functions/lib/hubAccounts.js');
  assert.deepEqual(H.MASTER_EMAILS, ['admin@wolko.org']);
  for (const e of ['hkim3@wol.org', 'samuelsong@wol.org', 'jeremyrodgers@wol.org']) assert.equal(H.effectiveRole(e, 'counselor'), 'admin', e);
  assert.equal(H.effectiveRole('admin@wolko.org', 'counselor'), 'master');
  // Jacob Morse 는 마스터와 같은 권한(역할이 master) — 하지만 마스터 전용 특례(가입 화면 우회 등)는 admin@wolko.org 에만 있다
  assert.deepEqual(H.MASTER_EQUIVALENT_EMAILS, ['jacobmorse@wol.org', 'wolkorea1@gmail.com']);
  assert.equal(H.effectiveRole('jacobmorse@wol.org', 'counselor'), 'master');
  assert.equal(H.effectiveRole('JacobMorse@wol.org', 'admin'), 'master');
  assert.equal(H.isMasterEmail('jacobmorse@wol.org'), false, 'isMasterEmail(가입 우회·계정 없이 로그인)은 admin@wolko.org 전용');
  assert.equal(H.effectiveRole('someone@wol.org', 'admin'), 'counselor', '예전에 admin이던 계정도 목록에 없으면 일반 멤버');
  assert.equal(H.effectiveRole('someone@wol.org', 'master'), 'counselor');
  const env = memoryEnv();
  const token = await H.createHubSessionToken(env.ADMIN_PASSWORD, 'someone@wol.org', 'admin');
  assert.equal((await H.parseHubSessionToken(env.ADMIN_PASSWORD, token)).role, 'counselor');
  const { onRequestPost: approve } = await import('../functions/api/hub/approve.js');
  const master = await createHubSessionToken(env.ADMIN_PASSWORD, 'admin@wolko.org', 'master');
  await env.CAMP_KV.put('hub:account:someone@wol.org', JSON.stringify({ email: 'someone@wol.org', name: 's', status: 'pending', requestedRole: 'admin' }));
  const post = body => approve({ env, request: new Request('https://t.co/api/hub/approve', { method: 'POST', headers: { Authorization: `Bearer ${master}` }, body: JSON.stringify(body) }) });
  assert.equal((await post({ email: 'someone@wol.org', action: 'approve', role: 'admin' })).status, 400, '목록 밖 관리자 승인 거절');
  globalThis.fetch = async () => ({ ok: true, json: async () => ({}), text: async () => '' });
  env.RESEND_API_KEY = 'x';
  assert.equal((await post({ email: 'someone@wol.org', action: 'approve', role: 'counselor' })).status, 200, '일반 멤버로는 승인');
});

test('운행 스케줄 관리자는 라이드가 필요 없는 칸을 닫고 열 수 있다', async () => {
  const env = memoryEnv();
  const estelle = await addAccount(env, 'esooy@wol.org', 'Estelle Sooy');
  const a = await addAccount(env, 'a@wol.org', '가나다');
  const date = nextWeekday();
  const put = (token, body) => D.onRequestPut({ env, request: req('PUT', '/api/car/drive', token, body) });
  const post = (token, body) => D.onRequestPost({ env, request: req('POST', '/api/car/drive', token, body) });
  const get = async token => (await D.onRequestGet({ env, request: req('GET', `/api/car/drive?start=${date}`, token) })).json();

  assert.equal((await get(a)).me.isManager, false);
  assert.equal((await get(estelle)).me.isManager, true);
  assert.equal((await put(a, { date, slot: 'pickup', closed: true })).status, 403, '일반 멤버는 닫을 수 없다');

  assert.equal((await post(a, { date, slot: 'pickup' })).status, 201);
  const closed = await put(estelle, { date, slot: 'pickup', closed: true });
  assert.equal(closed.status, 200);
  assert.deepEqual((await closed.json()).cancelled, [{ slot: 'pickup', name: '가나다' }], '이미 신청한 사람의 신청은 취소된다');
  const view = await get(a);
  assert.equal(view.closed[`${date}:pickup`], true);
  assert.equal(view.slots[`${date}:pickup`], undefined);
  assert.equal((await post(a, { date, slot: 'pickup' })).status, 409, '닫힌 칸은 신청할 수 없다');
  assert.equal((await post(a, { date, slot: 'dropoff' })).status, 201, '다른 칸은 그대로');

  assert.equal((await put(estelle, { date, slot: 'pickup', closed: false })).status, 200);
  assert.equal((await post(a, { date, slot: 'pickup' })).status, 201, '다시 열면 신청할 수 있다');

  const all = await put(estelle, { date, slot: 'all', closed: true });
  assert.equal((await all.json()).cancelled.length, 2, '하루 전체를 닫으면 두 칸의 신청이 모두 취소된다');
  const day = await get(a);
  assert.ok(day.closed[`${date}:pickup`] && day.closed[`${date}:dropoff`]);
  assert.equal((await put(estelle, { date: '2020-01-06', slot: 'pickup', closed: true })).status, 409, '지난 날짜는 바꿀 수 없다');
});

test('월·토·일은 기본으로 닫혀 있고, 관리자가 열면 신청할 수 있다 (예전 신청이 있는 칸은 그대로)', async () => {
  const env = memoryEnv();
  const estelle = await addAccount(env, 'esooy@wol.org', 'Estelle Sooy');
  const a = await addAccount(env, 'a@wol.org', '가나다');
  const future = (weekday) => { const d = new Date(todayKst() + 'T00:00:00Z'); do { d.setUTCDate(d.getUTCDate() + 1); } while (d.getUTCDay() !== weekday); return d.toISOString().slice(0, 10); };
  const mon = future(1); // 다음 월요일 — 보이는 두 주 창이 그 월요일부터 시작하므로 같은 주의 토·일·수를 쓴다
  const [sat, sun, wed] = [plusDays(mon, 5), plusDays(mon, 6), plusDays(mon, 2)];
  const get = async (token, d) => (await D.onRequestGet({ env, request: req('GET', `/api/car/drive?start=${d}`, token) })).json();
  const post = (token, body) => D.onRequestPost({ env, request: req('POST', '/api/car/drive', token, body) });
  const put = (token, body) => D.onRequestPut({ env, request: req('PUT', '/api/car/drive', token, body) });

  const v = await get(a, mon);
  for (const d of [mon, sat, sun]) assert.ok(v.closed[`${d}:pickup`] && v.closed[`${d}:dropoff`], `${d} 기본 닫힘`);
  assert.ok(!v.closed[`${wed}:pickup`], '수요일은 열림');
  assert.equal((await post(a, { date: sat, slot: 'pickup' })).status, 409);
  assert.equal((await put(a, { date: sat, slot: 'pickup', closed: false })).status, 403, '일반 멤버는 열 수 없다');

  assert.equal((await put(estelle, { date: sat, slot: 'all', closed: false })).status, 200, '관리자가 토요일을 연다');
  const opened = await get(a, sat);
  assert.ok(!opened.closed[`${sat}:pickup`] && !opened.closed[`${sat}:dropoff`]);
  assert.equal((await post(a, { date: sat, slot: 'pickup' })).status, 201, '열린 날은 신청된다');

  // 다시 닫으면 신청은 취소되고 기본(닫힘)으로 돌아간다
  const closed = await put(estelle, { date: sat, slot: 'pickup', closed: true });
  assert.deepEqual((await closed.json()).cancelled, [{ slot: 'pickup', name: '가나다' }]);
  assert.ok((await get(a, sat)).closed[`${sat}:pickup`]);

  // 화~금의 닫기·열기는 그대로
  assert.equal((await put(estelle, { date: wed, slot: 'dropoff', closed: true })).status, 200);
  assert.ok((await get(a, wed)).closed[`${wed}:dropoff`]);
  assert.equal((await put(estelle, { date: wed, slot: 'dropoff', closed: false })).status, 200);
  assert.ok(!(await get(a, wed)).closed[`${wed}:dropoff`]);

  // 예전에 받은 신청이 있는 기본 닫힘 칸은 닫히지 않는다
  await env.CAMP_KV.put(`drive:slot:${sun}:pickup`, JSON.stringify({ date: sun, slot: 'pickup', email: 'a@wol.org', name: '가나다', phone: '010-1234-5678' }));
  const withRecord = await get(a, sun);
  assert.ok(!withRecord.closed[`${sun}:pickup`], '신청이 있는 칸은 열려 있다');
  assert.ok(withRecord.closed[`${sun}:dropoff`], '비어 있는 다른 칸은 닫힘');
});

// ── 운행 알림 (카카오 알림톡 우선 · 문자 대체 · 시각 설정) ──
const seedSlot = (env, date, slot, email, name, phone, at = '2026-01-01T00:00:00Z') =>
  env.CAMP_KV.put(`drive:slot:${date}:${slot}`, JSON.stringify({ date, slot, email, name, phone, at }));
const remEnv = (extra = {}) => memoryEnv({ DRIVE_REMINDER_SECRET: 'cron-secret', SOLAPI_API_KEY: 'k', SOLAPI_API_SECRET: 's', SOLAPI_SENDER_PHONE: '010-0000-1111', KAKAO_PF_ID: 'KA01PF', KAKAO_TEMPLATE_DRIVE_PICKUP: 'tp-am', KAKAO_TEMPLATE_DRIVE_DROPOFF: 'tp-pm', ...extra });
const remRun = (env, query, secret = 'cron-secret') => RM.onRequestPost({ env, request: new Request('https://t.co/api/car/drive-reminders?' + query, { method: 'POST', headers: { Authorization: `Bearer ${secret}` } }) });
const captureSolapi = (okFor = () => true) => { const sent = []; globalThis.fetch = async (url, o) => { const m = JSON.parse(o.body).message; sent.push(m); return okFor(m) ? { ok: true, json: async () => ({}) } : { ok: false, text: async () => 'template error' }; }; return sent; };
const MON = '2026-10-12', TUE = '2026-10-13', FRI = '2026-10-16', SAT = '2026-10-17';

test('unsubmitted reminders are not marked done, and another slot can still send', async () => {
  const env = remEnv();
  const sent = captureSolapi();
  await seedSlot(env, TUE, 'pickup', 'a@wol.org', 'Invalid', '123');
  await seedSlot(env, TUE, 'dropoff', 'b@wol.org', 'Valid', '010-3333-4444');
  const result = await (await remRun(env, `date=${TUE}&force=1`)).json();
  assert.equal(result.results[0].sent, 0);
  assert.ok(result.results[0].error);
  assert.equal(result.results[1].sent, 1);
  assert.equal(sent.length, 1);
  assert.equal(await env.CAMP_KV.get(`drive:sms:${TUE}`, 'json'), null);
  await seedSlot(env, TUE, 'pickup', 'a@wol.org', 'Corrected', '010-1111-2222');
  const retried = await (await remRun(env, `date=${TUE}&force=1&slot=pickup`)).json();
  assert.equal(retried.sent, 1);
  assert.equal(sent.length, 2);
});

test('provider failures retain retry eligibility and do not stop other slots', async () => {
  const env = remEnv();
  captureSolapi(m => m.to !== '01011112222');
  await seedSlot(env, TUE, 'pickup', 'a@wol.org', 'Fails', '010-1111-2222');
  await seedSlot(env, TUE, 'dropoff', 'b@wol.org', 'Succeeds', '010-3333-4444');
  const result = await (await remRun(env, `date=${TUE}&force=1`)).json();
  assert.equal(result.results[0].sent, 0);
  assert.ok(result.results[0].error);
  assert.equal(result.results[1].sent, 1);
  assert.equal(await env.CAMP_KV.get(`drive:sms:${TUE}`, 'json'), null);
  captureSolapi();
  assert.equal((await (await remRun(env, `date=${TUE}&force=1&slot=pickup`)).json()).sent, 1);
});

test('오전 알림: 요일과 상관없이 신청이 있는 날 오전 8시에 알림톡(+문자 대체)으로 한 번만', async () => {
  const env = remEnv();
  const sent = captureSolapi();
  for (const d of [MON, SAT]) await seedSlot(env, d, 'pickup', 'a@wol.org', '가나다', '010-1111-2222');
  assert.equal((await remRun(env, `date=${MON}&time=07:30&slot=pickup`, 'wrong')).status, 401);
  const early = await (await remRun(env, `date=${MON}&time=07:30&slot=pickup`)).json();
  assert.equal(early.results[0].skipped, 'not-yet');
  assert.equal(sent.length, 0, '8시 전에는 보내지 않는다');
  for (const d of [MON, SAT]) {   // 토요일에 신청이 남아 있어도 보낸다
    const res = await (await remRun(env, `date=${d}&time=08:00&slot=pickup`)).json();
    assert.equal(res.sent, 1, d);
  }
  const m = sent[0];
  assert.equal(m.to, '01011112222');
  assert.equal(m.kakaoOptions.templateId, 'tp-am');
  assert.equal(m.kakaoOptions.pfId, 'KA01PF');
  assert.equal(m.kakaoOptions.disableSms, false);
  assert.equal(m.kakaoOptions.variables['#{담당자}'], '가나다');
  assert.equal(m.kakaoOptions.variables['#{이름}'], undefined);
  assert.match(m.kakaoOptions.variables['#{날짜}'], /^10\/12 월$/);
  assert.equal(m.from, '01000001111');
  assert.match(m.text, /가나다님.*오전 픽업/);
  assert.equal((await (await remRun(env, `date=${MON}&time=08:30&slot=pickup`)).json()).results[0].alreadySent, true, '같은 날 두 번 보내지 않는다');
  assert.equal(sent.length, 2);
  assert.equal((await (await remRun(env, `date=${MON}&time=15:00&slot=pickup`)).json()).results[0].skipped, 'too-late', '시각이 한참 지난 뒤에는 보내지 않는다');
});

test('오후 알림: 화~목 17:00, 금 12:00, 월요일은 보내지 않는다 (기본값)', async () => {
  const env = remEnv();
  const sent = captureSolapi();
  for (const d of [MON, TUE, FRI]) await seedSlot(env, d, 'dropoff', 'b@wol.org', '라마바', '010-3333-4444');
  const at = async (date, time) => (await (await remRun(env, `date=${date}&time=${time}&slot=dropoff`)).json()).results[0];
  assert.equal((await at(TUE, '16:30')).skipped, 'not-yet');
  assert.equal((await at(TUE, '17:00')).sent, 1);
  assert.equal((await at(FRI, '11:30')).skipped, 'not-yet');
  assert.equal((await at(FRI, '12:00')).sent, 1);
  assert.equal((await at(MON, '17:00')).skipped, 'no-time-set', '월요일은 시간이 없어 보내지 않는다');
  assert.equal(sent.length, 2);
  assert.equal(sent[0].kakaoOptions.templateId, 'tp-pm');
  assert.match(sent[0].text, /라마바님.*권사님 오후 라이드 담당입니다\. 감사합니다!/);
  assert.equal((await at(TUE, '17:30')).alreadySent, true);
});

test('알림 시각 이후에 신청한 사람에게는 보내지 않고, 알림톡 요청이 거절되면 문자로 다시 보낸다', async () => {
  const env = remEnv();
  const sent = captureSolapi(m => !m.kakaoOptions);   // 알림톡 요청은 거절
  await seedSlot(env, TUE, 'pickup', 'a@wol.org', '가나다', '010-1111-2222', '2026-10-12T22:30:00Z'); // 한국 시간 10/13 07:30 신청
  await seedSlot(env, TUE, 'dropoff', 'b@wol.org', '라마바', '010-3333-4444', '2026-10-13T08:30:00Z'); // 한국 시간 17:30 신청 (17:00 이후)
  const am = (await (await remRun(env, `date=${TUE}&time=08:00&slot=pickup`)).json()).results[0];
  assert.equal(am.firstChannel, 'sms');
  assert.equal(sent.length, 2, '알림톡 거절 → 문자 재발송');
  assert.ok(!sent[1].kakaoOptions && sent[1].text);
  const pm = (await (await remRun(env, `date=${TUE}&time=17:00&slot=dropoff`)).json()).results[0];
  assert.equal(pm.skipped, 'signed-up-after');
  assert.equal(sent.length, 2);
});

test('발송 시각 설정: 관리자만 보고 바꾸고, 바꾼 시각대로 보낸다', async () => {
  const S = await import('../functions/api/car/drive-settings.js');
  const env = remEnv();
  const sent = captureSolapi();
  const estelle = await addAccount(env, 'esooy@wol.org', 'Estelle Sooy');
  const a = await addAccount(env, 'a@wol.org', '가나다', { phone: '010-1111-2222' });
  const call = (fn, token, body) => fn({ env, request: req(body ? 'PUT' : 'GET', '/api/car/drive-settings', token, body) });
  assert.equal((await call(S.onRequestGet, a)).status, 403, '일반 멤버는 볼 수 없다');
  assert.equal((await call(S.onRequestPut, a, { pickup: '09:00', dropoff: {} })).status, 403);
  const got = await (await call(S.onRequestGet, estelle)).json();
  assert.equal(got.settings.pickup, '08:00');
  assert.deepEqual(got.settings.dropoff, { 0: null, 1: null, 2: '17:00', 3: '17:00', 4: '17:00', 5: '12:00', 6: null });
  assert.equal((await call(S.onRequestPut, estelle, { pickup: '08:15', dropoff: {} })).status, 400, '30분 단위만');
  assert.equal((await call(S.onRequestPut, estelle, { pickup: '09:00', dropoff: { 1: '16:00', 2: '18:30', 3: null, 4: '17:00', 5: '12:00' } })).status, 200);
  await seedSlot(env, MON, 'pickup', 'a@wol.org', '가나다', '010-1111-2222');
  await seedSlot(env, MON, 'dropoff', 'a@wol.org', '가나다', '010-1111-2222');
  await seedSlot(env, TUE, 'dropoff', 'a@wol.org', '가나다', '010-1111-2222');
  const r = async (date, time, slot) => (await (await remRun(env, `date=${date}&time=${time}&slot=${slot}`)).json()).results[0];
  assert.equal((await r(MON, '08:00', 'pickup')).skipped, 'not-yet', '오전은 9시로 바뀜');
  assert.equal((await r(MON, '09:00', 'pickup')).sent, 1);
  assert.equal((await r(MON, '16:00', 'dropoff')).sent, 1, '월요일 오후 알림을 새로 켬');
  assert.equal((await r(TUE, '17:00', 'dropoff')).skipped, 'not-yet', '화요일은 18:30으로 바뀜');
  assert.equal((await r(TUE, '18:30', 'dropoff')).sent, 1);
});

test('관리자(Estelle·마스터)는 사람을 직접 배정하고 해제할 수 있고, 닫힌 칸은 열면서 배정된다', async () => {
  const M = await import('../functions/api/car/drive-members.js');
  const env = memoryEnv();
  const estelle = await addAccount(env, 'esooy@wol.org', 'Estelle Sooy');
  const a = await addAccount(env, 'a@wol.org', '가나다', { phone: '010-1111-2222' });
  await addAccount(env, 'nophone@wol.org', '번호없음', { phone: '' });
  await addAccount(env, 'jeju@wol.org', '제주', { campus: 'jeju' });
  const master = await createHubSessionToken(env.ADMIN_PASSWORD, 'admin@wolko.org', 'master');
  const sat = (() => { const d = new Date(todayKst() + 'T00:00:00Z'); do { d.setUTCDate(d.getUTCDate() + 1); } while (d.getUTCDay() !== 6); return d.toISOString().slice(0, 10); })();
  const patch = (token, body) => D.onRequestPatch({ env, request: req('PATCH', '/api/car/drive', token, body) });
  const view = async token => (await D.onRequestGet({ env, request: req('GET', `/api/car/drive?start=${sat}`, token) })).json();

  assert.equal((await patch(a, { date: sat, slot: 'pickup', email: 'a@wol.org' })).status, 403, '일반 멤버는 배정할 수 없다');
  assert.equal((await M.onRequestGet({ env, request: req('GET', '/api/car/drive-members', a) })).status, 403);
  const members = (await (await M.onRequestGet({ env, request: req('GET', '/api/car/drive-members', estelle) })).json()).members;
  assert.ok(members.some(m => m.email === 'a@wol.org'));
  assert.ok(!members.some(m => m.email === 'jeju@wol.org'), '제주 소속은 목록에 없다');
  assert.ok(!JSON.stringify(members).includes('010-1111'), '전화번호는 내려가지 않는다');

  const ok = await patch(estelle, { date: sat, slot: 'pickup', email: 'a@wol.org' }); // 토요일(기본 닫힘)에 배정 → 열리면서 배정
  assert.equal(ok.status, 200);
  const v = await view(a);
  assert.equal(v.slots[`${sat}:pickup`].name, '가나다');
  assert.ok(!v.closed[`${sat}:pickup`], '배정하면서 열렸다');
  assert.ok(v.closed[`${sat}:dropoff`], '다른 칸은 그대로 닫힘');
  const saved = JSON.parse((await env.CAMP_KV.get(`drive:slot:${sat}:pickup`)));
  assert.equal(saved.phone, '010-1111-2222', '계정의 번호가 알림용으로 저장된다');
  assert.equal(saved.assignedBy, 'esooy@wol.org');

  const swap = await (await patch(master, { date: sat, slot: 'pickup', email: 'nophone@wol.org' })).json();
  assert.equal(swap.replaced, '가나다');
  assert.equal(swap.noPhone, true);
  assert.equal((await patch(master, { date: sat, slot: 'pickup', email: 'ghost@wol.org' })).status, 404);
  assert.equal((await patch(master, { date: sat, slot: 'pickup', email: 'jeju@wol.org' })).status, 400);
  assert.equal((await patch(estelle, { date: sat, slot: 'pickup', email: null })).status, 200, '배정 해제');
  assert.equal((await view(a)).slots[`${sat}:pickup`], undefined);
  assert.equal((await patch(estelle, { date: '2020-01-06', slot: 'pickup', email: 'a@wol.org' })).status, 409, '지난 날짜는 안 된다');
});

import { currentWeekStart, rollingWindow } from '../functions/lib/carDrive.js';

test('새 주는 일요일에 시작한다: 일요일이 되면 다음 주가 맨 위로 올라오고 지난 주는 빠진다', () => {
  assert.equal(currentWeekStart('2026-10-12'), '2026-10-12', '월요일');
  assert.equal(currentWeekStart('2026-10-13'), '2026-10-12', '화요일');
  assert.equal(currentWeekStart('2026-10-17'), '2026-10-12', '토요일은 아직 그 주');
  assert.equal(currentWeekStart('2026-10-18'), '2026-10-19', '일요일부터 다음 주');
  const sunday = rollingWindow(undefined, '2026-10-18');
  assert.equal(sunday.start, '2026-10-19');
  assert.equal(sunday.days.length, 14);
  assert.equal(sunday.days[0], '2026-10-19');
  assert.ok(!sunday.days.includes('2026-10-18'), '지난 주 일요일은 보이지 않는다');
  assert.equal(sunday.prev, null, '지난 주로는 돌아갈 수 없다');
  assert.equal(sunday.next, '2026-10-26');
  assert.equal(sunday.isCurrent, true);
});

test('지난 주를 요청해도 이번 주로 맞춰지고, 너무 먼 주는 마지막 주로 맞춰진다', () => {
  assert.equal(rollingWindow('2026-09-01', '2026-10-13').start, '2026-10-12');
  const far = rollingWindow('2027-12-01', '2026-10-13');
  assert.equal(far.next, null);
  const mid = rollingWindow('2026-10-26', '2026-10-13');
  assert.equal(mid.prev, '2026-10-19');
  assert.equal(mid.isCurrent, false);
});
