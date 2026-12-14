// 업무 진행상황 → 업무관리의 '진행상황' 탭으로 합친 것(2026-12): 메뉴 · 옛 주소 · 탭 · 볼 수 있는 사람
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('진행상황: 따로 있던 메뉴는 빠지고 옛 주소는 업무관리의 진행상황 탭으로 넘어간다', () => {
  assert.ok(!read('public/wolko-rail.js').includes("href: '/portal/work-status'"), '왼쪽 메뉴에서 뺐다');
  assert.ok(!read('src/pages/portal.astro').includes("href: '/portal/work-status'"), '포탈 첫 화면 도구에서 뺐다');
  assert.match(read('src/pages/portal.astro'), /'\/portal\/tasks': \['업무', '진행상황'/, '첫 화면 검색에서 진행상황으로 찾으면 업무관리');
  const redirects = read('public/_redirects');
  assert.match(redirects, /^\/portal\/work-status \/portal\/tasks\/\?view=status 301$/m);
  assert.match(redirects, /^\/portal\/work-status\/ \/portal\/tasks\/\?view=status 301$/m);
  assert.match(read('src/pages/portal/work-status/index.astro'), /location\.replace\('\/portal\/tasks\/\?view=status'\)/, '_redirects 가 안 걸려도 페이지에서 넘긴다');
});

test('진행상황: 업무관리 화면에 탭(처음엔 숨김)과 화면이 있고, 탭 스크립트를 업무관리보다 먼저 부른다', () => {
  const page = read('src/pages/portal/tasks/index.astro');
  assert.match(page, /<button[^>]*data-mode="status"[^>]*id="statusTab"[^>]*hidden/);
  assert.match(page, /id="statusPane" hidden/);
  for (const id of ['wsLoad', 'wsError', 'wsErrorTitle', 'wsErrorText', 'wsRetry', 'wsApp', 'wsSub', 'wsRefresh', 'wsStale', 'wsCalTitle', 'wsCalSummary', 'wsToday', 'wsPrev', 'wsNext', 'wsCalBody', 'wsDayDetail', 'wsKey', 'wsTodoTitle', 'wsTodoCount', 'wsTodoList', 'wsAreas', 'wsFoot']) {
    assert.equal(page.split(`id="${id}"`).length - 1, 1, id);
  }
  assert.ok(page.indexOf('/work-status.js?v=') < page.indexOf('/tasks.js?v='), 'WolkoWorkStatus 가 먼저 있어야 한다');
  assert.match(page, /\/work-status\.css\?v=\d+/);
  const js = read('public/tasks.js');
  assert.match(js, /if \(mode === 'status'\) return;   \/\/ 진행상황/, '진행상황에서는 보드 단축키를 막는다');
  assert.match(js, /document\.addEventListener\('paste', \(e\) => \{\n    if \(mode === 'status'\) return;/, '진행상황에서 붙여넣기로 노드가 생기지 않는다');
  // 로그인 전에 옛 주소로 들어와도: ?view=status 를 지우지 않고, 로그인한 뒤(어느 길로든) 탭을 다시 확인한다
  assert.match(js, /if \(!ok && wantStatus && signedIn\) syncViewParam\('canvas'\);/);
  assert.match(js, /else \{ await initStore\(\); \}\n      initStatusTab\(\);\n      if \(mode === 'status' && window\.WolkoWorkStatus\) window\.WolkoWorkStatus\.open\(\);/);
});

test('진행상황: 탭은 /api/hub/me 가 막지 않은 계정에게만 보인다', () => {
  const win = {};
  vm.runInNewContext(read('public/work-status.js'), { window: win, document: {}, localStorage: { getItem: () => null }, sessionStorage: { getItem: () => '' } });
  const { canSee } = win.WolkoWorkStatus;
  assert.equal(canSee({ tools: null, deniedTools: [] }), true);
  assert.equal(canSee({ tools: null, deniedTools: ['/portal/work-status'] }), false, '정해진 분이 아니면');
  assert.equal(canSee({ tools: ['/portal/tasks'], deniedTools: [] }), false, '제주팀 일반 멤버(도구 목록에 없음)');
  assert.equal(canSee({ tools: ['/portal/tasks', '/portal/work-status'], deniedTools: [] }), true);
  assert.equal(canSee(null), false, '모르면 보이지 않는다');
});
