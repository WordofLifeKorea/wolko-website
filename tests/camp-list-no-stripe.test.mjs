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
