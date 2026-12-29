import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../public/wolkoadmin.css', import.meta.url), 'utf8');

test('캠프 신청 · 스태프 명단에는 왼쪽 색 막대가 없고, 이름 앞 동그라미는 남는다', () => {
  assert.doesNotMatch(css, /inset [1-9]\d*px 0 0/);
  assert.doesNotMatch(css, /\.(?:registration|staff)-summary-row\.camp-tint[^{},]*(?<! td)::before/);
  assert.doesNotMatch(css.match(/\n\.detail-participant-item \{[^}]*\}/)[0], /border-left/);
  assert.match(css, /\.reg-type-dot-individual \{ background/);
  assert.match(css, /\.reg-type-dot-group \{ background/);
});

test('캠프 신청 목록은 상태를 점 대신 띠로 나누고, 같은 말을 줄마다 되풀이하지 않는다', async () => {
  const page = await readFile(new URL('../src/pages/portal/wolkoadmin.astro', import.meta.url), 'utf8');
  assert.doesNotMatch(page + css, /camp-status-dot/);
  for (const status of ['confirmed', 'deposit', 'pending']) assert.match(page, new RegExp(`camp-status-group" data-status="${status}"`));
  assert.match(page, /byCamp\.size > 1 \? `&nbsp;<span class="camp-section-count">/);
  // 휴대폰: 상태 이름은 숨기되 예비 순위 · 처리 단추가 든 칸(td:nth-child(2))은 숨기지 않는다
  assert.match(css, /\.registration-summary-row \.reg-status-badge,[\s\S]{0,160}display: none !important/);
  assert.doesNotMatch(css, /td:nth-child\(2\)[^{}]*\{[^}]*display: none/);
});
