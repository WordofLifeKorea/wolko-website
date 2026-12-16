import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

// 포탈 홈(2026-12): 컴퓨터는 숫자 칸 + 패널, 휴대폰은 위젯 · 앱 아이콘 · 아래 고정 바
test('portal home keeps the launch, widgets, apps and dock markup the script fills', async () => {
  const page = await read('src/pages/portal.astro');
  for (const id of ['phLaunch', 'phKpis', 'phWidgets', 'phApps', 'phDock', 'phDockSearch', 'phSearchBox', 'phSearch', 'phSearchClose', 'phSearchBackdrop', 'phToday', 'phWeek', 'phComm', 'hubWx', 'hubKicker']) {
    assert.match(page, new RegExp(`id="${id}"`), `portal.astro must keep #${id}`);
  }
  assert.match(page, /data-bell-slot="m"/, 'the phone bell slot lives in the dock');
  assert.match(page, /\/portal-home\.css\?v=\d+/, 'portal-home.css is cache-busted');
});

test('every new portal home string exists in Korean and English', async () => {
  const page = await read('src/pages/portal.astro');
  const start = page.indexOf('const HUB_T = {');
  const ko = page.slice(page.indexOf('ko: {', start), page.indexOf('en: {', start));
  const en = page.slice(page.indexOf('en: {', start), page.indexOf('\n    };', start));
  for (const key of ['greet', 'kpiTasks', 'kpiNotices', 'kpiEvents', 'kpiPrayers', 'kpiGo', 'wxHiLoShort', 'wxNone', 'tasksMore', 'tasksNone', 'dockLabel', 'dockSearch', 'dockCal', 'dockMe', 'searchClose']) {
    assert.match(ko, new RegExp(`\\b${key}:`), `ko string ${key}`);
    assert.match(en, new RegExp(`\\b${key}:`), `en string ${key}`);
  }
});

test('tools panel default and one-time layout migration use their own keys', async () => {
  const page = await read('src/pages/portal.astro');
  assert.match(page, /const TOOLS_KEY = 'wolko-portal-tools-a'/);
  assert.match(page, /matchMedia\('\(min-width: 1100px\)'\)/, 'panel starts open only on wide screens');
  assert.match(page, /localStorage\.getItem\('wolko-ph-a-v1'\)/, 'saved block placement is cleared once');
});

test('weather scene respects reduced motion and number tiles hide with their card', async () => {
  const css = await read('public/portal-home.css');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[^{]*\{[^}]*\.wx-scene/, 'weather animation stops under reduced motion');
  for (const key of ['tasks', 'notices', 'events', 'prayers']) {
    assert.ok(css.includes(`[data-wl-card="${key}"].wl-cz-off) .ph-kpi[data-goto="${key}"]`), `tile for ${key} hides with its card`);
  }
  assert.doesNotMatch(css, /grid-(column|row)[^;]*!important/, 'customize placement must not be overridden with !important');
});
