import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../functions/api/report-stats.js';
import { currentMonthKst, reportMonth, shiftMonth } from '../functions/lib/gospelStats.js';
import rehypeReportFigures from '../src/lib/rehypeReportFigures.mjs';

function kvStore() {
  const store = new Map();
  return {
    store,
    async get(k, t) { const v = store.get(k); if (v == null) return null; return t === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { store.set(k, v); },
    async delete(k) { store.delete(k); },
    async list({ prefix }) { return { keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }; },
  };
}
const call = (env, query) => R.onRequestGet({ env, request: new Request(`https://t.co/api/report-stats${query}`) });

test('분기 → 보고할 수 있게 된 달만(지난달까지, 2026년 1월부터)', () => {
  assert.deepEqual(R.quarterMonths('2026-q4', '2026-12'), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(R.quarterMonths('2026-q4', '2026-11'), ['2026-10', '2026-11'], '12월에는 12월 보고가 아직 없다');
  assert.deepEqual(R.quarterMonths('2027-q1', '2026-11'), []);
  assert.deepEqual(R.quarterMonths('1990-q1', '2026-11'), [], '포탈 보고가 없던 옛 분기는 받지 않는다');
  assert.deepEqual(R.quarterMonths('2025-q4', '2026-11'), []);
  assert.equal(R.quarterMonths('2026-Q5', '2026-12'), null);
  assert.equal(R.quarterMonths('../x', '2026-12'), null);
});

test('한 달 숫자: 도달 = 개인 전도 + 캠프 참석 + 행사 참석 + 전도지 + SNS, 구원·헌신은 세 곳을 더한다', () => {
  const row = R.monthRow('2026-10', { preEvangelism: 99, evangelism: 10, campAttendance: 20, eeAttendance: 5, literature: 3, social: 2, salvation: 1, campSalvations: 4, eeSalvations: 2, dedication: 1, campDedications: 2, eeDedications: 0 });
  assert.deepEqual(row, { month: '2026-10', reach: 40, salvations: 7, dedications: 3 });
});

test('공개 창구: 숫자만 내고, 이름·이메일·교회 이름은 내보내지 않으며 최근 두 달 집계는 KV 에 쓰지 않는다', async () => {
  const kv = kvStore();
  const puts = [];
  const put = kv.put.bind(kv);
  kv.put = async (k, v, o) => { puts.push(k); return put(k, v, o); };
  const month = reportMonth();                 // 보고가 들어오는 달(지난달)
  const current = currentMonthKst();
  const quarterOf = m => `${m.slice(0, 4)}-q${Math.floor((Number(m.slice(5)) - 1) / 3) + 1}`;
  const q = quarterOf(month);
  await put(`gospel:rep:${month}:a1`, JSON.stringify({ month, scope: 'team', location: 'mainland', reporterName: '비밀 이름', reporterEmail: 'secret@wol.org', values: { evangelism: 7, salvation: 2, dedication: 1 }, churchEntries: [{ name: '비밀교회', students: 3, salvations: 1, dedications: 0 }] }));
  await put(`gospel:rep:${current}:c3`, JSON.stringify({ month: current, scope: 'individual', location: 'mainland', values: { evangelism: 999 } }));
  const env = { CAMP_KV: kv };
  const res = await call(env, `?quarter=${q}`);
  if (month < R.FIRST_MONTH) { assert.equal(res.status, 404); return; }
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control') || '', /public/);
  const text = await res.text();
  for (const secret of ['비밀', 'secret@', 'reporter']) assert.ok(!text.includes(secret), `${secret} 가 새어 나갔다`);
  const body = JSON.parse(text);
  assert.equal(body.quarter, q);
  assert.equal(body.partial, true, '지난달 보고는 아직 들어오는 중');
  assert.ok(!body.months.some(r => r.month === current), '이번 달은 빼고 그린다');
  assert.deepEqual(body.months.find(r => r.month === month), { month, reach: 10, salvations: 3, dedications: 1 }, '교회 행사 기록(3명·구원 1)도 행사 참석·구원에 더한다');
  assert.equal(body.totals.reach, 10);
  assert.deepEqual(Object.keys(body).sort(), ['months', 'partial', 'quarter', 'totals', 'updatedAt']);
  const older = shiftMonth(current, -2);
  assert.deepEqual(puts.filter(k => !k.startsWith('gospel:agg:') || k.slice(11) > older), [], '최근 두 달 집계와 다른 키는 저장하지 않는다');
  assert.deepEqual(puts, body.months.map(r => r.month).filter(m => m <= older).map(m => `gospel:agg:${m}`), '두 달 넘게 지난 달만 6시간 캐시로 저장한다');
});

test('공개 창구는 읽기만 한다: 캠프 자동 집계·예전 보고 바꿔 저장을 하지 않고, 집계 저장이 막혀도 숫자는 낸다', async () => {
  const { resetScheduleCache } = await import('../functions/lib/gospelCamps.js');
  resetScheduleCache();
  const kv = kvStore();
  const writes = [];
  const put = kv.put.bind(kv);
  kv.put = async (k, v, o) => { writes.push(`put ${k}`); if (k.startsWith('gospel:agg:')) throw new Error('429 too many writes'); return put(k, v, o); };
  kv.delete = async k => { writes.push(`delete ${k}`); };
  const month = reportMonth();
  if (month < R.FIRST_MONTH) return;
  const q = `${month.slice(0, 4)}-q${Math.floor((Number(month.slice(5)) - 1) / 3) + 1}`;
  await put(`gospel:rep:${month}:legacy`, JSON.stringify({ month, scope: 'individual', location: 'mainland', email: 'old@wol.org', name: '옛 이름', values: { evangelism: 4 } }));
  await put('camp:c1:reg:1', JSON.stringify({ status: 'confirmed', registrationType: 'individual', name: '캠퍼' }));
  const env = { CAMP_KV: kv, ADMIN_PASSWORD: 'x', ASSETS: { fetch: async () => Response.json([{ id: 'c1', startDate: `${month}-02`, endDate: `${month}-03` }]) } };
  const res = await call(env, `?quarter=${q}`);
  assert.equal(res.status, 200, '집계 저장이 막혀도 503 이 아니다');
  const text = await res.text();
  assert.ok(!text.includes('old@') && !text.includes('옛 이름'));
  assert.ok(JSON.parse(text).months.find(r => r.month === month).reach >= 4, '예전 형식 보고도 센다');
  assert.deepEqual(writes.filter(w => !w.startsWith('put gospel:agg:')), [], '캠프 자동 집계 저장·예전 보고 바꿔 저장·지우기가 없다');
  resetScheduleCache();
});

test('KV 를 못 읽으면 503 (캐시하지 않는다)', async () => {
  const kv = kvStore();
  kv.list = async () => { throw new Error('kv down'); };
  kv.get = async () => { throw new Error('kv down'); };
  const m = reportMonth();
  const q = `${m.slice(0, 4)}-q${Math.floor((Number(m.slice(5)) - 1) / 3) + 1}`;
  if (m < R.FIRST_MONTH) return;
  const res = await call({ CAMP_KV: kv }, `?quarter=${q}`);
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('잘못된 분기 400, 아직 오지 않은 분기 404', async () => {
  const env = { CAMP_KV: kvStore() };
  assert.equal((await call(env, '?quarter=abc')).status, 400);
  assert.equal((await call(env, '')).status, 400);
  const next = Number(currentMonthKst().slice(0, 4)) + 1;
  assert.equal((await call(env, `?quarter=${next}-q1`)).status, 404);
});

test('기사 마크다운의 <!-- gospel-stats --> → 분기가 적힌 숨은 차트 자리', () => {
  const tree = { type: 'root', children: [{ type: 'raw', value: '<!-- gospel-stats -->' }] };
  rehypeReportFigures()(tree, { path: '/x/src/content/report_articles/2026-q4/ko.md', data: { astro: { frontmatter: {} } } });
  const sec = tree.children[0];
  assert.equal(sec.tagName, 'section');
  assert.deepEqual(sec.properties.className, ['rf-live']);
  assert.equal(sec.properties.dataQuarter, '2026-q4');
  assert.equal(sec.properties.hidden, true);
});
