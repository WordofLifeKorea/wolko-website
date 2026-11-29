import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(new URL('../public/wolko-buttons.css', import.meta.url), 'utf8');

test('단추 3단계: 46/15 · 32/13 · 28/12, 모서리 8px — 입력칸과 그 옆 단추는 36px', () => {
  assert.match(css, /--wb-1-h: 46px; --wb-1-fs: 15px;/, '1단계 기본은 후원 페이지 단추 높이(2026-11-29)');
  assert.match(css, /--wb-in-h: 36px; --wb-in-fs: 14px;/);
  assert.match(css, /:root:root:root:root :is\(\n  \.cal-month-picker \.sc-btn,[\s\S]*?\.managers-add button,[\s\S]*?\.ex-tab-new,[\s\S]*?\n\) \{[\s\S]*?min-height: var\(--wb-in-h\) !important;/, '입력칸 옆 단추(자료실 관리자 추가 · 구절 불러오기 · 카운슬러 계정 · 경비 새 리포트 등)는 입력칸 높이');
  assert.match(css, /\.btn-confirm,   \/\*[^\n]*\n  \.btn-edit-mode/, '표 안의 확정 단추는 옆 단추와 같은 2단계');
  assert.match(css, /--wb-2-h: 32px; --wb-2-fs: 13px;/);
  assert.match(css, /--wb-3-h: 28px; --wb-3-fs: 12px;/);
  assert.match(css, /--wb-radius: 8px;/);
  assert.equal((css.match(/(?<!:root):root:root:root :is\(/g) || []).length, 4, '단계마다 한 묶음 + 입력칸 한 묶음');
  assert.equal((css.match(/:root:root:root:root :is\(/g) || []).length, 1, '입력칸 옆 단추 한 묶음');
  assert.match(css, /select, \.ip-cc, \.ct-dd-btn, \.staff-ms-btn\n\):not\([\s\S]*?\.wl-cal-sel[\s\S]*?\) \{[^\n]*\n  box-sizing: border-box;\n  height: var\(--wb-in-h\) !important;/, '입력칸은 36px(달력 머리 · 촘촘한 편집 칸은 빼고)');
});

test('단추 3단계: 포탈(캠프팀 제외)과 홈페이지 공통 틀이 모두 불러온다', () => {
  const root = new URL('../src/pages/portal/', import.meta.url).pathname;
  const pages = ['src/pages/portal.astro', 'src/layouts/BaseLayout.astro', 'src/pages/rsvp/thanksgiving.astro', 'src/pages/team-edit/[slug].astro'];
  for (const name of readdirSync(root)) {
    if (name === 'campteam') continue;
    const p = join(root, name);
    pages.push(statSync(p).isDirectory() ? join(p, 'index.astro') : p);
  }
  for (const p of pages) {
    const src = readFileSync(p.startsWith('/') ? p : new URL('../' + p, import.meta.url), 'utf8');
    const i = src.indexOf('wolko-buttons.css'), head = src.indexOf('</head>');
    assert.ok(i > 0 && i < head, p + ' 의 <head> 안에서 불러와야 한다');
  }
});
