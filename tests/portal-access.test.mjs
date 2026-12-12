import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as H from '../functions/lib/hubAccounts.js';
import { allowedTools, canUseTool, toolOfApi, JEJU_MEMBER_TOOLS, FULL_ACCESS_EMAILS } from '../functions/lib/portalAccess.js';
import { onRequest as middleware } from '../functions/api/_middleware.js';
import * as Me from '../functions/api/hub/me.js';
import * as Dash from '../functions/api/portal/dashboard.js';
import { reporterRoster } from '../functions/lib/gospelReminder.js';

function setup() {
  const store = new Map();
  const kv = {
    async get(k, t) { const v = store.get(k); if (v == null) return null; return t === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); },
    async list({ prefix }) { return { keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }; },
  };
  const env = { CAMP_KV: kv, ADMIN_PASSWORD: 'secret' };
  const acc = (email, campus, role = 'counselor', name = email.split('@')[0]) => kv.put(`hub:account:${email}`, JSON.stringify({ email, name, role, campus, status: 'approved', phone: '010-1234-5678' }));
  const bearer = async (email, role = 'counselor') => ({ Authorization: 'Bearer ' + await H.createHubSessionToken('secret', email, role) });
  return { env, acc, bearer };
}
const ALL_TOOLS = ['/portal/schedule', '/portal/crs', '/portal/wolkoevents', '/portal/resource', '/portal/gospel-stats', '/portal/devotion', '/portal/bulletpoint', '/portal/wolkoadmin', '/portal/campstaff', '/portal/camp-resources', '/portal/campteam', '/portal/expense', '/portal/car-drive', '/portal/kitchen', '/portal/tasks', '/portal/mypage'];
// 메뉴 · 첫 화면에서는 뺐지만 주소로는 여는 도구(불렛포인트 웹 편집, 2026-12)
const MENU_HIDDEN = ['/portal/bulletpoint'];

test('제주팀 일반 멤버는 CRS · Resource & Media · 복음 통계 · 기도제목 · 캠프 관리자 · 경비 리포트 · 업무관리 · 내 페이지만', () => {
  assert.deepEqual(JEJU_MEMBER_TOOLS, ['/portal/crs', '/portal/resource', '/portal/wolkoevents', '/portal/gospel-stats', '/portal/devotion', '/portal/bulletpoint', '/portal/wolkoadmin', '/portal/expense', '/portal/tasks', '/portal/mypage']);
  assert.deepEqual(allowedTools({ role: 'counselor', campus: 'jeju', email: 'a@wol.org' }), JEJU_MEMBER_TOOLS);
  for (const campus of ['wolko', undefined, '']) assert.equal(allowedTools({ role: 'counselor', campus, email: 'a@wol.org' }), null, `평택(${campus})은 전체 메뉴`);
  for (const role of ['admin', 'master']) assert.equal(allowedTools({ role, campus: 'jeju', email: 'a@wol.org' }), null, `제주 ${role} 는 전체 메뉴`);
  assert.ok(JEJU_MEMBER_TOOLS.every(t => ALL_TOOLS.includes(t)), '목록의 주소가 실제 도구 주소다');
  const blocked = ALL_TOOLS.filter(t => !JEJU_MEMBER_TOOLS.includes(t));
  assert.deepEqual(blocked.sort(), ['/portal/campstaff', '/portal/camp-resources', '/portal/campteam', '/portal/car-drive', '/portal/kitchen', '/portal/schedule'].sort());
  assert.equal(canUseTool(null, '/portal/kitchen'), true); assert.equal(canUseTool(JEJU_MEMBER_TOOLS, '/portal/kitchen'), false);
});

test('제주팀 매니저급(FULL_ACCESS_EMAILS)은 관리자가 아니어도 전체 메뉴', () => {
  FULL_ACCESS_EMAILS.push('Dean@WOL.org');
  try {
    assert.equal(allowedTools({ role: 'counselor', campus: 'jeju', email: 'dean@wol.org' }), null);
    assert.deepEqual(allowedTools({ role: 'counselor', campus: 'jeju', email: 'other@wol.org' }), JEJU_MEMBER_TOOLS);
  } finally { FULL_ACCESS_EMAILS.pop(); }
});

test('도구 목록의 주소는 레일(wolko-rail.js)과 포탈 첫 화면(portal.astro)의 도구 주소와 같다', () => {
  const rail = readFileSync(new URL('../public/wolko-rail.js', import.meta.url), 'utf8');
  const home = readFileSync(new URL('../src/pages/portal.astro', import.meta.url), 'utf8');
  for (const href of ALL_TOOLS) {
    if (MENU_HIDDEN.includes(href)) { assert.ok(!rail.includes(`href: '${href}'`), `rail 에서 뺀 ${href}`); assert.ok(!home.includes(`href: '${href}'`), `home 에서 뺀 ${href}`); continue; }
    assert.ok(rail.includes(`href: '${href}'`), `rail ${href}`); assert.ok(home.includes(`href: '${href}'`), `home ${href}`);
  }
});

test('/api/hub/me 와 대시보드가 쓸 수 있는 도구를 알려 준다', async () => {
  const t = setup();
  await t.acc('jj@wol.org', 'jeju'); await t.acc('pt@wol.org', 'wolko'); await t.acc('samuelsong@wol.org', 'jeju', 'admin'); await t.acc('jacobmorse@wol.org', 'jeju', 'admin');
  const me = async email => (await (await Me.onRequestGet({ env: t.env, request: new Request('https://t.co/api/hub/me', { headers: await t.bearer(email) }) })).json());
  assert.deepEqual((await me('jj@wol.org')).tools, JEJU_MEMBER_TOOLS);
  assert.equal((await me('pt@wol.org')).tools, null);
  assert.equal((await me('samuelsong@wol.org')).tools, null, '관리자는 제주팀이어도 전체');
  assert.equal((await me('jacobmorse@wol.org')).tools, null, 'Jacob(마스터와 같은 권한)도 전체');
  const dash = async email => (await (await Dash.onRequestGet({ env: t.env, request: new Request('https://t.co/api/portal/dashboard', { headers: await t.bearer(email) }) })).json());
  const d = await dash('jj@wol.org');
  assert.deepEqual(d.tools, JEJU_MEMBER_TOOLS);
  for (const key of ['kitchen', 'car', 'events']) assert.ok(d.hidden.includes(key), `${key} 칸은 숨긴다`);
  assert.equal(d.kitchen, null); assert.equal(d.car, null); assert.equal(d.events, null);
  assert.deepEqual([d.me.kitchen, d.me.car], [[], []], '알림에도 쓸 수 없는 도구 항목이 없다');
  assert.equal(d.me.gospelPending, true, '복음 통계는 쓸 수 있으므로 보고 알림이 뜬다');
  const wolko = await dash('pt@wol.org');
  assert.equal(wolko.tools, null); assert.ok(!wolko.hidden.includes('events'));
});

test('서버: 제한된 도구의 API 는 제주팀 일반 멤버에게 403, 나머지는 그대로 통과', async () => {
  const t = setup();
  await t.acc('jj@wol.org', 'jeju'); await t.acc('pt@wol.org', 'wolko'); await t.acc('samuelsong@wol.org', 'jeju', 'admin'); await t.acc('pending@wol.org', 'jeju');
  await t.env.CAMP_KV.put('hub:account:pending@wol.org', JSON.stringify({ email: 'pending@wol.org', campus: 'jeju', status: 'pending' }));
  const run = async (path, headers = {}) => {
    let passed = false;
    const res = await middleware({ env: t.env, request: new Request('https://t.co' + path, { headers }), next: async () => { passed = true; return new Response('ok'); } });
    return { passed, status: res.status };
  };
  const jj = await t.bearer('jj@wol.org');
  for (const path of ['/api/car/drive', '/api/kitchen/duty', '/api/schedule/events', '/api/campteam/members', '/api/camp-progress/data', '/api/teach/camps']) {
    const r = await run(path, jj); assert.deepEqual([path, r.passed, r.status], [path, false, 403]);
  }
  for (const path of ['/api/portal/resources', '/api/portal/gospel-stats', '/api/portal/gospel-reporters', '/api/portal/prayers', '/api/portal/dashboard', '/api/expense/reports', '/api/admin/registrations', '/api/hub/me', '/api/newsletter/profile', '/api/geocode', '/api/rsvp', '/api/portal/notices']) {
    assert.equal((await run(path, jj)).passed, true, path);
  }
  assert.equal((await run('/api/car/drive', await t.bearer('pt@wol.org'))).passed, true, '평택은 통과');
  assert.equal((await run('/api/car/drive', await t.bearer('samuelsong@wol.org', 'admin'))).passed, true, '제주 관리자는 통과');
  assert.equal((await run('/api/car/drive')).passed, true, '토큰이 없으면 각 API 의 원래 인증에 맡긴다');
  assert.equal((await run('/api/car/drive', { Authorization: 'Bearer nonsense' })).passed, true, '포탈 토큰이 아니면 통과');
  assert.equal((await run('/api/campteam/members', { Authorization: 'Bearer camp.token.value' })).passed, true, '캠프팀 별도 로그인 토큰');
  assert.equal(toolOfApi('/api/portal/resource-file'), null);
  const body = await (await middleware({ env: t.env, request: new Request('https://t.co/api/car/drive', { headers: jj }), next: async () => new Response('x') })).json();
  assert.equal(body.code, 'tool_not_allowed');
});

test('제주팀 일반 멤버도 복음 통계를 쓰므로 보고 대상(알림·미제출 명단)에 들어간다', async () => {
  const t = setup();
  await t.acc('jj@wol.org', 'jeju'); await t.acc('pt@wol.org', 'wolko'); await t.acc('samuelsong@wol.org', 'jeju', 'admin');
  const emails = (await reporterRoster(t.env)).map(p => p.email).sort();
  assert.deepEqual(emails, ['jj@wol.org', 'pt@wol.org', 'samuelsong@wol.org']);
});

test('화면 스크립트(wolko-access.js): 허용 목록 밖의 /portal 도구 주소는 하위 주소까지 막고, 첫 화면·포탈 밖은 연다', async () => {
  const vm = await import('node:vm');
  const src = readFileSync(new URL('../public/wolko-access.js', import.meta.url), 'utf8');
  const tools = [...JEJU_MEMBER_TOOLS];
  const store = { 'wolko-hub-token': 'tok-1234567890abcdefgh', ['wolko-hub-me:' + 'tok-1234567890abcdefgh'.slice(-16)]: JSON.stringify({ tools }) };
  const window = {};
  const document = { documentElement: { lang: 'ko' }, body: null, querySelectorAll: () => [], getElementById: () => null, addEventListener() {} };
  vm.runInNewContext(src, { window, document, sessionStorage: { getItem: k => store[k] ?? null, setItem() {} }, location: { pathname: '/portal/crs' }, fetch: async () => ({ ok: false }), setTimeout });
  const A = window.WolkoAccess;
  assert.equal(JSON.stringify(A.tools()), JSON.stringify(tools));
  for (const ok of ['/portal', '/portal/', '/portal/crs', '/portal/crs/', '/portal/expense/report', '/portal/gospel-stats', '/portal/gospel-stats/mric', '/portal/mypage', '/', '/camp/summer', '/api/hub/me']) assert.equal(A.allows(ok), true, ok);
  for (const no of ['/portal/car-drive', '/portal/car', '/portal/car-log', '/portal/kitchen', '/portal/schedule', '/portal/campstaff', '/portal/camp-resources', '/portal/campteam', '/portal/campteam/budget', '/portal/serve-applications', '/portal/notify-check', '/portal/crsx']) assert.equal(A.allows(no), false, no);
  // tools 가 null(제한 없음)이면 전부 연다
  const open = {}; vm.runInNewContext(src, { window: open, document, sessionStorage: { getItem: k => (k === 'wolko-hub-token' ? 'tok-1234567890abcdefgh' : k.startsWith('wolko-hub-me:') ? JSON.stringify({ tools: null }) : null), setItem() {} }, location: { pathname: '/portal/kitchen' }, fetch: async () => ({ ok: false }), setTimeout });
  assert.equal(open.WolkoAccess.allows('/portal/kitchen'), true);
});

test('화면 스크립트: 저장해 둔 옛 도구 목록이 막아도 서버에 다시 물어보고, 새로 열린 도구면 막지 않는다', async () => {
  const vm = await import('node:vm');
  const src = readFileSync(new URL('../public/wolko-access.js', import.meta.url), 'utf8');
  const visit = fresh => new Promise(resolve => {
    let denied = false;
    const tok = 'tok-1234567890abcdefgh', store = { 'wolko-hub-token': tok, ['wolko-hub-me:' + tok.slice(-16)]: JSON.stringify({ tools: ['/portal/crs'] }) };
    const el = () => ({ style: {}, setAttribute() {}, append() {}, appendChild() {} });
    const document = { documentElement: { lang: 'ko' }, body: el(), querySelectorAll: () => [], getElementById: () => null, createElement: el, addEventListener() {} };
    const window = {};
    vm.runInNewContext(src, { window, document, sessionStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } }, location: { pathname: '/portal/gospel-stats/', replace() { denied = true; } }, fetch: async () => ({ ok: true, json: async () => ({ tools: fresh }) }), setTimeout: f => f() });
    setTimeout(() => resolve({ denied, cached: JSON.parse(store['wolko-hub-me:' + tok.slice(-16)]).tools }), 20);
  });
  const opened = await visit(['/portal/crs', '/portal/gospel-stats']);
  assert.equal(opened.denied, false, '새로 열린 도구는 막지 않는다');
  assert.deepEqual(opened.cached, ['/portal/crs', '/portal/gospel-stats'], '저장값도 새 목록으로 바뀐다');
  assert.equal((await visit(['/portal/crs'])).denied, true, '서버도 막으면 그때 막는다');
});

test('제한된 도구 페이지를 쓰는 모든 포탈 페이지에 접근 스크립트가 연결돼 있다(레일 또는 직접)', () => {
  const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  assert.match(read('public/wolko-rail.js'), /wolko-access\.js\?v=\d+/);
  assert.match(read('src/layouts/CampTeamLayout.astro'), /wolko-access\.js/, '캠프팀 모든 페이지');
  for (const page of ['src/pages/portal/gospel-stats/mric/index.astro', 'src/pages/portal/serve-applications/index.astro', 'src/pages/portal/serve-inquiries/index.astro', 'src/pages/portal/notify-check/index.astro']) assert.match(read(page), /wolko-access\.js/, page);
  for (const page of ['schedule/index', 'wolkoevents', 'gospel-stats/index', 'campstaff/index', 'camp-resources/index', 'car-drive/index', 'kitchen/index']) assert.match(read(`src/pages/portal/${page}.astro`), /wolko-rail\.js\?v=\d+/, page);
});

test('Joe Chapman(제주팀)은 제주로 내려가기 전까지 평택에서 지내므로 평택으로 본다 — 전체 메뉴 · 주방 보조 · 차량 명단, 경비는 원래 소속(2026-12-02)', async () => {
  const { workCampus, STAYING_IN_PYEONGTAEK } = await import('../functions/lib/campus.js');
  assert.ok(STAYING_IN_PYEONGTAEK.includes('jkchapman@wolko.org'));
  assert.equal(workCampus('JKChapman@wolko.org', 'jeju'), 'wolko');
  assert.equal(allowedTools({ role: 'counselor', campus: workCampus('jkchapman@wolko.org', 'jeju'), email: 'jkchapman@wolko.org' }), null, '전체 메뉴');
  assert.equal(workCampus('other@wol.org', 'jeju'), 'jeju', '다른 제주팀은 그대로');
  assert.equal(workCampus('jeremyrodgers@wol.org', 'wolko'), 'jeju', '코드로 정한 예외(CAMPUS_OVERRIDES)도 그대로');
  const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  for (const f of ['functions/api/kitchen/duty.js', 'functions/api/kitchen/members.js', 'functions/api/car/drive.js', 'functions/api/car/drive-members.js', 'functions/lib/carDrive.js', 'functions/api/hub/me.js']) {
    assert.match(read(f), /workCampus\(/, f + ' — 주방 · 차량 명단 · 메뉴가 같은 기준');
  }
  assert.doesNotMatch(read('functions/api/expense/reports.js'), /workCampus|STAYING_IN_PYEONGTAEK/, '경비 리포트는 원래 소속(제주)');
  const gs = read('functions/api/portal/gospel-stats.js');
  assert.doesNotMatch(gs, /campusOf\(/, '복음 통계(전도·교회 행사 기록)는 원래 소속(제주) 기준 — 평택 체류로 줄어들면 안 된다');
  assert.match(gs, /ownCampus\(env, session\) === 'jeju'/);
});

test('정해진 사람만 보는 도구(업무 진행상황): 세 사람 말고는 관리자·마스터도 메뉴에서 빠지고 API 가 막힌다', async () => {
  const t = setup();
  await t.acc('hkim3@wol.org', 'wolko', 'admin'); await t.acc('jacobmorse@wol.org', 'jeju', 'admin'); await t.acc('samuelsong@wol.org', 'jeju', 'admin');
  await t.acc('jeremyrodgers@wol.org', 'wolko', 'admin'); await t.acc('pt@wol.org', 'wolko');
  const me = async email => (await (await Me.onRequestGet({ env: t.env, request: new Request('https://t.co/api/hub/me', { headers: await t.bearer(email) }) })).json());
  for (const e of ['hkim3@wol.org', 'jacobmorse@wol.org', 'samuelsong@wol.org']) assert.deepEqual((await me(e)).deniedTools, [], e);
  for (const e of ['jeremyrodgers@wol.org', 'pt@wol.org']) assert.deepEqual((await me(e)).deniedTools, ['/portal/work-status'], e);
  const dash = async email => (await (await Dash.onRequestGet({ env: t.env, request: new Request('https://t.co/api/portal/dashboard', { headers: await t.bearer(email) }) })).json());
  assert.deepEqual((await dash('pt@wol.org')).deniedTools, ['/portal/work-status']);
  assert.deepEqual((await dash('samuelsong@wol.org')).deniedTools, []);
  const run = async (email, role = 'admin') => {
    let passed = false;
    const res = await middleware({ env: t.env, request: new Request('https://t.co/api/portal/work-status', { headers: await t.bearer(email, role) }), next: async () => { passed = true; return new Response('ok'); } });
    return { passed, status: res.status, code: passed ? '' : (await res.json()).code };
  };
  for (const e of ['hkim3@wol.org', 'jacobmorse@wol.org', 'samuelsong@wol.org']) assert.equal((await run(e)).passed, true, e);
  for (const [e, role] of [['jeremyrodgers@wol.org', 'admin'], ['pt@wol.org', 'counselor'], ['admin@wolko.org', 'master']]) assert.deepEqual(await run(e, role), { passed: false, status: 403, code: 'tool_viewers_only' }, e);
});

test('화면 스크립트: deniedTools 의 도구는 전체 메뉴 계정에서도 막는다', async () => {
  const vm = await import('node:vm');
  const src = readFileSync(new URL('../public/wolko-access.js', import.meta.url), 'utf8');
  const tok = 'tok-1234567890abcdefgh';
  const window = {};
  const document = { documentElement: { lang: 'ko' }, body: null, querySelectorAll: () => [], getElementById: () => null, addEventListener() {} };
  const store = { 'wolko-hub-token': tok, ['wolko-hub-me:' + tok.slice(-16)]: JSON.stringify({ tools: null, deniedTools: ['/portal/work-status'] }) };
  vm.runInNewContext(src, { window, document, sessionStorage: { getItem: k => store[k] ?? null, setItem() {} }, location: { pathname: '/portal/crs' }, fetch: async () => ({ ok: false }), setTimeout });
  for (const no of ['/portal/work-status', '/portal/work-status/']) assert.equal(window.WolkoAccess.allows(no), false, no);
  for (const ok of ['/portal/kitchen', '/portal', '/portal/work-statusx']) assert.equal(window.WolkoAccess.allows(ok), true, ok);
});

test('업무 진행상황에 이름이 있는 계정은 제주팀 일반 멤버여도 그 도구를 연다(다른 제주 제한은 그대로)', async () => {
  const t = setup();
  await t.acc('jacobmorse@wol.org', 'jeju', 'counselor');
  const tools = allowedTools({ role: 'counselor', campus: 'jeju', email: 'JacobMorse@wol.org' });
  assert.deepEqual(tools, [...JEJU_MEMBER_TOOLS, '/portal/work-status']);
  assert.ok(!tools.includes('/portal/kitchen'));
  assert.deepEqual(allowedTools({ role: 'counselor', campus: 'jeju', email: 'jj@wol.org' }), JEJU_MEMBER_TOOLS);
  let passed = false;
  await middleware({ env: t.env, request: new Request('https://t.co/api/portal/work-status', { headers: await t.bearer('jacobmorse@wol.org', 'counselor') }), next: async () => { passed = true; return new Response('ok'); } });
  assert.equal(passed, true);
});
