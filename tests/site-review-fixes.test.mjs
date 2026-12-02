import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('열린 행사가 없으면 메뉴 · 바닥글의 "이벤트 참석 신청" 을 숨긴다', async () => {
  const { events, hasOpenEvent } = await import('../src/data/events.js');
  assert.equal(hasOpenEvent, events.some((e) => e.open));
  const layout = read('src/layouts/BaseLayout.astro');
  const links = layout.match(/<a href="\/rsvp">/g) || [];
  const guarded = layout.match(/\{hasOpenEvent && <(?:li><)?a href="\/rsvp">/g) || [];
  assert.equal(links.length, 3);
  assert.equal(guarded.length, links.length, '세 곳(상단 · 모바일 · 바닥글) 모두 hasOpenEvent 로 감싼다');
});

test('사역보고 링크: https:// 가 빠진 외부 주소는 붙여서 읽고 저장한다', () => {
  // config.ts 의 zod transform 과 update.js 의 저장 보정이 같은 규칙인지
  const rule = (u) => { const v = (u ?? '').trim(); if (!v) return u; return /^(https?:)?\/\//i.test(v) || v.startsWith('/') ? v : 'https://' + v; };
  assert.equal(rule('gracew.kit.com/join'), 'https://gracew.kit.com/join');
  assert.equal(rule('/reports/x.pdf'), '/reports/x.pdf');
  assert.equal(rule('https://mailchi.mp/a'), 'https://mailchi.mp/a');
  assert.equal(rule(''), '');
  assert.match(read('src/content/config.ts'), /report_url: z\.string\(\)\.optional\(\)\.transform/);
  assert.match(read('functions/api/team/update.js'), /safeFields\.report_url = u && !\/\^\(https\?:\)\?\\\/\\\/\/i\.test\(u\) && !u\.startsWith\('\/'\) \? 'https:\/\/' \+ u : u;/);
  assert.doesNotMatch(read('src/content/team/grace.md'), /report_url: "gracew/);
});

test('외부 핫링크 사진(위키미디어 · 사무실 NAS · 아임웹)을 공개 페이지에서 쓰지 않는다', () => {
  for (const p of ['src/pages/wolbi-jeju/index.astro', 'src/pages/youth/index.astro', 'src/pages/ministry/index.astro', 'src/pages/camp/index.astro', 'src/pages/endorsements/index.astro']) {
    assert.doesNotMatch(read(p), /commons\.wikimedia\.org|wolko\.synology\.me|cdn\.imweb\.me/, p);
  }
});
