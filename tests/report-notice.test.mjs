// 선교보고 카카오톡 채널 발송 도우미 — 문구가 카카오 한도(300자) 안에 들고, 밤 시간을 바르게 가리고, 기록 API가 직원만 쓰게 돼 있는지
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { createHubSessionToken, ADMIN_EMAILS } from '../functions/lib/hubAccounts.js';
import { buildReportNotice, isKakaoQuietHours, BODY_LIMIT, reportUrl, charCount } from '../functions/lib/reportNotice.js';
import { onRequestGet, onRequestPost } from '../functions/api/portal/report-notice.js';

// report_articles/<분기>/ko.md 앞머리에서 한 줄짜리 값만 읽는다
function frontmatter(file) {
  const src = fs.readFileSync(file, 'utf8');
  const fm = src.match(/^---\n([\s\S]*?)\n---/)?.[1] || '';
  const get = k => (fm.match(new RegExp(`^${k}:\\s*(.*)$`, 'm'))?.[1] || '').replace(/^["']|["']$/g, '').trim();
  return { issue: get('issue'), title: get('title'), summary: get('summary') };
}

test('모든 선교보고의 문구가 300자 안에 들고, 기사 주소가 잘리지 않고 끝에 들어간다', () => {
  const dir = 'src/content/report_articles';
  const slugs = fs.readdirSync(dir).filter(s => fs.existsSync(path.join(dir, s, 'ko.md')));
  assert.ok(slugs.length >= 9);
  for (const slug of slugs) {
    const n = buildReportNotice({ slug, ...frontmatter(path.join(dir, slug, 'ko.md')) });
    assert.ok(n.length <= BODY_LIMIT, `${slug}: ${n.length}자`);
    assert.ok(n.text.endsWith(reportUrl(slug)), slug);
    assert.match(n.text, /^\[월코 선교보고\] /);
  }
});

test('요약이 길면 요약부터 줄이고, 제목이 아주 길어도 주소는 남긴다', () => {
  const long = '가'.repeat(600);
  const a = buildReportNotice({ slug: '2027-q1', issue: '2027년 1분기', title: '제목', summary: long });
  assert.ok(a.length <= BODY_LIMIT);
  assert.match(a.text, /…/);
  const b = buildReportNotice({ slug: '2027-q1', issue: '2027년 1분기', title: long, summary: long });
  assert.ok(b.length <= BODY_LIMIT, String(b.length));
  assert.ok(b.text.endsWith('https://wolko.org/mission-report/2027-q1/'));
  const d = buildReportNotice({ slug: '2027-q1', issue: 'x'.repeat(280), title: long, summary: long });
  assert.ok(d.length <= BODY_LIMIT, String(d.length));
  assert.ok(d.text.endsWith('https://wolko.org/mission-report/2027-q1/'));
  const c = buildReportNotice({ slug: '2027-q1' });
  assert.match(c.text, /새 선교보고가 올라왔어요/);
  assert.equal(charCount('🙏가'), 2);
});

test('카카오 밤 시간은 한국 시간 20:50 ~ 08:00', () => {
  const kst = (h, m) => new Date(Date.UTC(2026, 11, 20, h - 9, m));   // 한국 시간 h:m
  assert.equal(isKakaoQuietHours(kst(20, 49)), false);
  assert.equal(isKakaoQuietHours(kst(20, 50)), true);
  assert.equal(isKakaoQuietHours(kst(23, 30)), true);
  assert.equal(isKakaoQuietHours(kst(7, 59)), true);
  assert.equal(isKakaoQuietHours(kst(8, 0)), false);
  assert.equal(isKakaoQuietHours(kst(13, 0)), false);
});

function envWith() {
  const values = new Map();
  return {
    ADMIN_PASSWORD: 'test-secret',
    CAMP_KV: {
      async get(k, type) { const v = values.get(k) ?? null; return v && type === 'json' ? JSON.parse(v) : v; },
      async put(k, v) { values.set(k, v); },
      async delete(k) { values.delete(k); },
    },
  };
}
const req = (token, body, qs = '') => new Request('https://example.com/api/portal/report-notice' + qs, {
  method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
});

test('발송 기록은 마스터·관리자만 보고 남길 수 있다', async () => {
  const env = envWith();
  await env.CAMP_KV.put('hub:account:other@wol.org', JSON.stringify({ email: 'other@wol.org', name: 'x', status: 'approved' }));
  const member = await createHubSessionToken(env.ADMIN_PASSWORD, 'other@wol.org', 'admin');
  assert.equal((await onRequestGet({ env, request: req('bad', null, '?slugs=2026-q4') })).status, 401);
  assert.equal((await onRequestGet({ env, request: req(member, null, '?slugs=2026-q4') })).status, 403);
  assert.equal((await onRequestPost({ env, request: req(member, { slug: '2026-q4', action: 'mark' }) })).status, 403);
  // 코드 목록에 있는 관리자는 쓸 수 있다
  const adminEmail = ADMIN_EMAILS[0];
  await env.CAMP_KV.put(`hub:account:${adminEmail}`, JSON.stringify({ email: adminEmail, name: '관리자', status: 'approved' }));
  const admin = await createHubSessionToken(env.ADMIN_PASSWORD, adminEmail, 'admin');
  assert.equal((await onRequestGet({ env, request: req(admin, null, '?slugs=2026-q4') })).status, 200);
});

test('보냈어요 → 기록이 보이고, 기록 지우기 → 사라진다. 잘못된 분기 이름은 거절한다', async () => {
  const env = envWith();
  const master = await createHubSessionToken(env.ADMIN_PASSWORD, 'admin@wolko.org', 'master');
  let r = await onRequestGet({ env, request: req(master, null, '?slugs=2026-q4,2026-q3,../x') });
  let data = await r.json();
  assert.equal(r.status, 200);
  assert.deepEqual(data.sent, {});
  assert.equal(typeof data.quietHours, 'boolean');

  assert.equal((await onRequestPost({ env, request: req(master, { slug: '../x', action: 'mark' }) })).status, 400);
  assert.equal((await onRequestPost({ env, request: req(master, { slug: '2026-q4', action: 'send' }) })).status, 400);

  r = await onRequestPost({ env, request: req(master, { slug: '2026-q4', action: 'mark' }) });
  assert.equal(r.status, 200);
  data = await (await onRequestGet({ env, request: req(master, null, '?slugs=2026-q4,2026-q3') })).json();
  assert.ok(data.sent['2026-q4'].at);
  assert.equal(data.sent['2026-q3'], undefined);

  // 이미 기록이 있으면 다시 기록하지 않고 409 로 먼저 남긴 기록을 돌려준다(두 사람이 같은 보고를 보내지 않게)
  const first = data.sent['2026-q4'].at;
  r = await onRequestPost({ env, request: req(master, { slug: '2026-q4', action: 'mark' }) });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).sent.at, first);
  r = await onRequestPost({ env, request: req(master, { slug: '2026-q4', action: 'mark', force: true }) });
  assert.equal(r.status, 200);

  await onRequestPost({ env, request: req(master, { slug: '2026-q4', action: 'unmark' }) });
  data = await (await onRequestGet({ env, request: req(master, null, '?slugs=2026-q4') })).json();
  assert.deepEqual(data.sent, {});
});

test('도우미는 메시지를 직접 보내지 않는다(솔라피 호출 없음)', () => {
  const api = fs.readFileSync('functions/api/portal/report-notice.js', 'utf8');
  assert.doesNotMatch(api, /solapi|fetch\(/i);
});
