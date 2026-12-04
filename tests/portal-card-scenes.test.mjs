import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

// 첫 화면 키친 · 차량 카드 장면(portal.astro 의 KITCHEN_DECO · CAR_DECO)
async function sceneSource() {
  const src = await read('src/pages/portal.astro');
  const start = src.indexOf('const KITCHEN_SIDES');
  const end = src.indexOf('const KC_BASE');
  assert.ok(start > 0 && end > start, '장면 코드를 찾지 못함');
  return { src, scene: src.slice(start, end) };
}

test('카드 장면이 쓰는 --kc 변수는 모두 기본값이 있다(없으면 검게 칠해진다)', async () => {
  const { src, scene } = await sceneSource();
  const used = new Set([...scene.matchAll(/var\((--kc-[\w-]+)\)/g)].map(m => m[1]));
  const base = src.slice(src.indexOf('const KC_BASE'), src.indexOf('am:', src.indexOf('const KC_STATES')));
  const day = src.slice(src.indexOf('day:', src.indexOf('const KC_STATES')), src.indexOf('dusk:', src.indexOf('const KC_STATES')));
  const defined = new Set([...(base + day).matchAll(/'(--kc-[\w-]+)'/g)].map(m => m[1]));
  const missing = [...used].filter(v => !defined.has(v));
  assert.deepEqual(missing, [], '기본값 없는 변수: ' + missing.join(', '));
  assert.ok(used.size >= 20, '장면이 변수를 거의 쓰지 않음 — 시험이 엉뚱한 곳을 읽는 것 같다');
});

test('카드 장면의 SVG id 는 서로 겹치지 않는다', async () => {
  const { scene } = await sceneSource();
  const ids = [...scene.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  assert.ok(ids.length >= 6);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
});

test('구름 · 새(kc-day)는 해가 보일 때만 나온다', async () => {
  const { scene } = await sceneSource();
  const css = await read('public/hub.css');
  assert.ok(scene.includes('class="kc-day'), '장면에 kc-day 가 없음');
  assert.match(css, /\.hub-dash :is\([^)]*\.kc-day[^)]*\) \{ display: none; \}/);
  assert.match(css, /\.hub-dash\[data-kc-sun="1"\] \.kc-day/);
});
