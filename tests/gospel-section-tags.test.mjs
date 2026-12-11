// 복음 통계 — 캠프·전도 행사 칸 아래 "어느 교회 · 어떤 캠프(행사)" (선택) 칸
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as H from '../functions/lib/hubAccounts.js';
import * as G from '../functions/api/portal/gospel-stats.js';
import { cleanSectionTags, sectionsOfFields, allowedFieldIds, tagText, reportMonth } from '../functions/lib/gospelStats.js';
import { buildGospelXlsx } from '../functions/lib/gospelReport.js';

function setup() {
  const store = new Map();
  const kv = {
    async get(k, t) { const v = store.get(k); if (v == null) return null; return t === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { store.set(k, v); },
    async delete(k) { store.delete(k); },
    async list({ prefix }) { return { keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }; },
  };
  const env = { CAMP_KV: kv, ADMIN_PASSWORD: 'secret' };
  const acc = (email, role = 'counselor', extra = {}) => kv.put(`hub:account:${email}`, JSON.stringify({ email, name: email.split('@')[0], role, status: 'approved', ...extra }));
  const call = async (method, who, { query = '', body } = {}) => {
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await H.createHubSessionToken('secret', who[0], who[1]) };
    const request = new Request(`https://t.co/api/portal/gospel-stats${query}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
    const res = await (method === 'GET' ? G.onRequestGet : G.onRequestPost)({ env, request });
    return { status: res.status, ...(await res.json()) };
  };
  return { store, acc, call };
}
const month = reportMonth();

test('정리: 쓸 수 있는 구역만, 빈 칸은 빼고, 80자까지', () => {
  const raw = { camps: { church: '  하늘땅교회 ', name: '겨울 수련회' }, events: { church: '', name: '' }, personal: { church: 'x' } };
  assert.deepEqual(cleanSectionTags(raw), { camps: { church: '하늘땅교회', name: '겨울 수련회' } });
  assert.deepEqual(cleanSectionTags(raw, ['events']), {}, '캠프를 쓸 수 없으면 캠프 글은 버린다');
  assert.equal(cleanSectionTags({ events: { name: 'a'.repeat(200) } }).events.name.length, 80);
  assert.deepEqual(cleanSectionTags(null), {});
  assert.equal(tagText({ church: 'A교회', name: '' }), 'A교회');
  assert.equal(tagText({ church: 'A교회', name: '집회' }), 'A교회 · 집회');
  assert.equal(tagText({ church: '평택중앙교회, 송탄교회', name: '전도 집회, 여름 성경학교' }), '평택중앙교회 · 전도 집회, 송탄교회 · 여름 성경학교', '같은 수면 짝을 짓는다');
  assert.equal(tagText({ church: 'A교회, B교회', name: '연합 집회' }), 'A교회, B교회 · 연합 집회');
  const js = readFileSync(new URL('../public/gospel-stats.js', import.meta.url), 'utf8');
  assert.doesNotMatch(js, /마스터와 일부 관리자의 제출 현황에서 구분돼요/, '이제 통계 표에서 모두에게 보인다고 안내');
  assert.match(js, /모두에게 보여요/);
});

test('구역 권한: 평택 일반은 개인 전도만, 제주 멤버는 전도 행사까지, 담당자는 캠프까지', () => {
  assert.deepEqual(sectionsOfFields(allowedFieldIds('individual', false, false)), ['personal']);
  assert.deepEqual(sectionsOfFields(allowedFieldIds('individual', false, true)), ['personal', 'events']);
  assert.deepEqual(sectionsOfFields(allowedFieldIds('individual', true, true)), ['personal', 'camps', 'events']);
});

test('저장 → 내 보고에 남고, 마스터 제출 현황에 보고자와 함께 보인다. 쓸 수 없는 구역 글은 버린다', async () => {
  const t = setup();
  await t.acc('admin@wolko.org', 'master'); await t.acc('jeju@wol.org', 'counselor', { campus: 'jeju' }); await t.acc('pt@wol.org', 'counselor', { campus: 'wolko' });
  const tags = { camps: { church: '하늘땅교회', name: '겨울 캠프' }, events: { church: '제주중앙교회', name: '전도 집회' } };
  const r1 = await t.call('POST', ['jeju@wol.org', 'counselor'], { body: { month, scope: 'individual', location: 'jeju', values: { eeAttendance: 40 }, sectionTags: tags } });
  assert.equal(r1.status, 200);
  assert.deepEqual(r1.report.sectionTags, { events: { church: '제주중앙교회', name: '전도 집회' } }, '제주 멤버는 캠프 칸을 못 쓰므로 캠프 글은 버린다');
  const r2 = await t.call('POST', ['pt@wol.org', 'counselor'], { body: { month, scope: 'individual', location: 'mainland', values: { evangelism: 3 }, sectionTags: tags } });
  assert.deepEqual(r2.report.sectionTags, {}, '평택 일반 멤버는 개인 전도만');
  const mine = await t.call('GET', ['jeju@wol.org', 'counselor'], { query: `?month=${month}` });
  assert.deepEqual(mine.mine[0].sectionTags, r1.report.sectionTags, '다시 열면 적은 글이 채워진다');
  assert.equal(mine.submission, undefined, '일반 계정은 제출 현황을 못 본다');
  const m = await t.call('GET', ['admin@wolko.org', 'master'], { query: `?month=${month}` });
  const row = m.submission.reports.find(r => r.email === 'jeju@wol.org');
  assert.equal(row.name, 'jeju');
  assert.deepEqual(row.tags, { events: { church: '제주중앙교회', name: '전도 집회' } });
});

test('엑셀 보고 목록: 교회·이름 열은 제출 현황을 볼 수 있는 계정(withTags)의 파일에만', () => {
  const args = { month, summary: { all: {}, mainland: {}, jeju: {}, counts: {} }, reports: [{ scope: 'individual', location: 'jeju', values: { campCount: 1 }, sectionTags: { camps: { church: '하늘땅교회', name: '겨울 캠프' } } }] };
  const dec = b => new TextDecoder().decode(b);   // 압축하지 않은 zip 이라 글자를 그대로 찾을 수 있다
  const withTags = dec(buildGospelXlsx({ ...args, withTags: true }));
  assert.match(withTags, /캠프 — 교회·이름/);
  assert.match(withTags, /하늘땅교회 · 겨울 캠프/);
  const plain = dec(buildGospelXlsx(args));
  assert.doesNotMatch(plain, /하늘땅교회|캠프 — 교회·이름/, '기본은 익명 그대로');
  assert.match(readFileSync(new URL('../functions/api/portal/gospel-stats.js', import.meta.url), 'utf8'), /withTags: canSeeSubmission\(session\)/);
});

test('사역 현황에 갔다 와도 적던 교회·이름이 남는다(초안은 숨은 구역도 담는다)', () => {
  const js = readFileSync(new URL('../public/gospel-stats.js', import.meta.url), 'utf8');
  assert.match(js, /sectionTags: tagsFromForm\(true\) \}/);
  assert.match(js, /if \(!includeHidden && sec && sec\.hidden\) return;/);
  assert.match(js, /tags: tagsFromForm\(true\) \}; buildForm\(editing\);[^\n]*fillTags\(keep\.tags\)/, '언어를 바꿔도 남는다');
});

test('화면: 캠프·전도 행사 구역에 선택 칸, 저장·초안·불러오기에 같이 실린다', () => {
  const js = readFileSync(new URL('../public/gospel-stats.js', import.meta.url), 'utf8');
  assert.match(js, /var TAG_SECS = \['camps', 'events'\]/);
  assert.match(js, /sectionTags: scope === 'ministry' \? \{\} : tagsFromForm\(\)/);
  assert.match(js, /fillForm\(match\.values, match\.location, match\.churchEntries, match\.sectionTags\)/);
  assert.match(js, /gs-rep-where/, '제출 현황에 보인다');
  const page = readFileSync(new URL('../src/pages/portal/gospel-stats/index.astro', import.meta.url), 'utf8');
  assert.match(page, /gospel-stats\.js\?v=\d+/);
});

test('통계 표 목록: 같은 교회·이름끼리 더하고, 위치별로 나누고, 보고자는 넣지 않는다', async () => {
  const { tagBreakdown, mergeTagBreakdowns } = await import('../functions/lib/gospelStats.js');
  const reports = [
    { scope: 'individual', location: 'mainland', owner: 'o1', values: { campCount: 1, campAttendance: 22, campSalvations: 2 }, sectionTags: { camps: { church: '하늘땅교회', name: '겨울 캠프' } } },
    { scope: 'team', location: 'jeju', owner: 'o2', reporterName: 'Ben', values: { campAttendance: 21, campSalvations: 5, eeAttendance: 100 }, sectionTags: { camps: { church: '하늘땅교회', name: '겨울 캠프' }, events: { church: '제주중앙교회', name: '' } } },
    { scope: 'individual', location: 'jeju', values: { eeAttendance: 1 }, sectionTags: { events: { church: '', name: '' } } },
    { scope: 'individual', location: 'jeju', values: { campCount: 0 }, sectionTags: { camps: { church: '빈교회' } } },   // 숫자가 없으면 빠진다
    { scope: 'ministry', location: 'jeju', values: {}, sectionTags: { camps: { church: 'x' } } },
  ];
  const out = tagBreakdown(reports);
  assert.deepEqual(out.map(r => [r.sec, r.label]), [['events', '제주중앙교회'], ['camps', '하늘땅교회 · 겨울 캠프']], '이름 순서');
  const camp = out.find(r => r.sec === 'camps');
  assert.deepEqual(camp.all, { campCount: 1, campAttendance: 43, campSalvations: 7 });
  assert.deepEqual(camp.mainland, { campCount: 1, campAttendance: 22, campSalvations: 2 });
  assert.deepEqual(camp.jeju, { campAttendance: 21, campSalvations: 5 });
  assert.equal(camp.all.eeAttendance, undefined, '캠프 목록에는 캠프 항목만');
  assert.doesNotMatch(JSON.stringify(out), /Ben|o1|o2/, '보고자 정보는 없다');
  const year = mergeTagBreakdowns([out, out]);
  assert.equal(year.find(r => r.sec === 'camps').all.campAttendance, 86);
});

test('통계 화면: 항목 바로 아래 줄로 보인다(달·연간 응답 모두)', () => {
  const api = readFileSync(new URL('../functions/api/portal/gospel-stats.js', import.meta.url), 'utf8');
  const agg = readFileSync(new URL('../functions/lib/gospelAggregate.js', import.meta.url), 'utf8');   // 달별 집계는 대시보드와 함께 쓰려고 여기로 옮겼다
  assert.match(agg, /tagBreakdown: tagBreakdown\(list\)/);
  assert.match(api, /tagBreakdown: mergeTagBreakdowns\(memo\.map/);
  assert.match(api, /tagBreakdown: selected\.tagBreakdown \|\| \[\]/);
  const js = readFileSync(new URL('../public/gospel-stats.js', import.meta.url), 'utf8');
  assert.match(js, /<tr class="gs-subrow"><td><span class="gs-subname">' \+ esc\(b\.label\)/);
});
