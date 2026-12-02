import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';

// 사이트맵의 섬기는이 소개 주소가 실제로 있는 페이지와 같은지 — 사역을 마친 사람(active: false)은 페이지가 없어 404 가 된다
test('사이트맵: 섬기는이 소개는 active 인 사람만, 빠짐없이', () => {
  const dir = new URL('../src/content/team/', import.meta.url);
  const active = readdirSync(dir)
    .filter((f) => f.endsWith('.md') && !f.startsWith('map-order'))
    .filter((f) => !/^active:\s*false\s*$/m.test(readFileSync(new URL(f, dir), 'utf8')))
    .map((f) => f.replace(/\.md$/, ''))
    .sort();
  const sitemap = readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8');
  const listed = [...sitemap.matchAll(/<loc>https:\/\/wolko\.org\/team\/([^/<]+)\/<\/loc>/g)].map((m) => m[1]).sort();
  assert.deepEqual(listed, active);
  assert.match(sitemap, /<loc>https:\/\/wolko\.org\/privacy\/<\/loc>/);
});
