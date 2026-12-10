import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../functions/api/report-stats.js';
import { currentMonthKst, shiftMonth } from '../functions/lib/gospelStats.js';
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

test('분기 → 이미 시작한 달만', () => {
  assert.deepEqual(R.quarterMonths('2026-q4', '2026-12'), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(R.quarterMonths('2026-q4', '2026-11'), ['2026-10', '2026-11']);
  assert.deepEqual(R.quarterMonths('2027-q1', '2026-12'), []);
  assert.equal(R.quarterMonths('2026-Q5', '2026-12'), null);
  assert.equal(R.quarterMonths('../x', '2026-12'), null);
});

test('한 달 숫자: 도달 = 개인 전도 + 캠프 참석 + 행사 참석 + 전도지 + SNS, 구원·헌신은 세 곳을 더한다', () => {
  const row = R.monthRow('2026-10', { preEvangelism: 99, evangelism: 10, campAttendance: 20, eeAttendance: 5, literature: 3, social: 2, salvation: 1, campSalvations: 4, eeSalvations: 2, dedication: 1, campDedications: 2, eeDedications: 0 });
  assert.deepEqual(row, { month: '2026-10', reach: 40, salvations: 7, dedications: 3 });
});

test('공개 창구: 숫자만 내고, 이름·이메일·교회 이름은 내보내지 않는다', async () => {
  const kv = kvStore();
  const month = currentMonthKst();
  const prev = shiftMonth(month, -1);
  const quarterOf = m => `${m.slice(0, 4)}-q${Math.floor((Number(m.slice(5)) - 1) / 3) + 1}`;
  const q = quarterOf(month);
  const sameQ = quarterOf(prev) === q;
  await kv.put(`gospel:rep:${month}:a1`, JSON.stringify({ month, scope: 'team', location: 'mainland', reporterName: '비밀 이름', reporterEmail: 'secret@wol.org', values: { evangelism: 7, salvation: 2, dedication: 1 }, churchEntries: [{ name: '비밀교회', students: 3, salvations: 1, dedications: 0 }] }));
  if (sameQ) await kv.put(`gospel:rep:${prev}:b2`, JSON.stringify({ month: prev, scope: 'individual', location: 'jeju', values: { evangelism: 4, campAttendance: 0 } }));
  const env = { CAMP_KV: kv };
  const res = await call(env, `?quarter=${q}`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control') || '', /public/);
  const text = await res.text();
  for (const secret of ['비밀', 'secret@', 'reporter']) assert.ok(!text.includes(secret), `${secret} 가 새어 나갔다`);
  const body = JSON.parse(text);
  assert.equal(body.quarter, q);
  assert.equal(body.partial, true, '진행 중인 달이 있으면 partial');
  const cur = body.months.find(r => r.month === month);
  assert.deepEqual(cur, { month, reach: 10, salvations: 3, dedications: 1 }, '교회 행사 기록(3명·구원 1)도 행사 참석·구원에 더한다');
  assert.equal(body.totals.reach, 10 + (sameQ ? 4 : 0));
  assert.deepEqual(Object.keys(body).sort(), ['months', 'partial', 'quarter', 'totals', 'updatedAt']);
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
