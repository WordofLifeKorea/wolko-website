// 포탈 첫 화면 공지 — 모임 기록에서 온 번역 표시, 모임 기도제목 이름, 공지 속 포탈 도구 바로가기 (src/pages/portal.astro)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../src/pages/portal.astro', import.meta.url), 'utf8');
const between = (from, to) => { const a = SRC.indexOf(from); const b = SRC.indexOf(to, a); assert.ok(a >= 0 && b > a, `${from} … ${to}`); return SRC.slice(a, b + to.length); };
/** TOOLS 목록과 바로가기 함수만 잘라서 실행한다 */
function load({ lang = 'ko', open = () => true } = {}) {
  const code = between('const TOOLS = [', '\n    ];') + '\n' + between('const TOOL_ALIASES', '/* 바로가기 끝 */');
  return new Function('hubLang', 'toolOpen', code + '\nreturn noticeToolLinks;')(lang, open);
}

test('공지에 나온 도구 이름 → 바로가기', () => {
  assert.deepEqual(load()('복음 통계 자료 내 주세요'), [{ href: '/portal/gospel-stats', label: '복음 통계' }]);
  assert.deepEqual(load({ lang: 'en' })('복음 통계 자료 내 주세요'), [{ href: '/portal/gospel-stats', label: 'Gospel Stats' }]);
  assert.deepEqual(load()('Please update Gospel Stats'), [{ href: '/portal/gospel-stats', label: '복음 통계' }]);
});

test('다른 이름(키친 듀티 · 경비 · 업무)도 찾고, 같은 도구는 한 번, 최대 3개, 글에 나온 순서', () => {
  const f = load();
  assert.deepEqual(f('키친 듀티 신청').map(x => x.href), ['/portal/kitchen']);
  assert.deepEqual(f('경비 리포트 내기, 경비 정산').map(x => x.href), ['/portal/expense']);
  assert.deepEqual(f('업무관리 확인 후 CRS 와 복음 통계, 차량 신청').map(x => x.href), ['/portal/tasks', '/portal/crs', '/portal/gospel-stats']);
  assert.deepEqual(f('내 페이지에서 바꾸세요'), [], '내 페이지는 바로가기를 달지 않는다');
});

test('영어 이름은 낱말로만 찾는다 · 쓸 수 없는 도구는 빠진다', () => {
  assert.deepEqual(load()('scrsx'), []);
  assert.deepEqual(load({ open: h => h !== '/portal/gospel-stats' })('복음 통계와 CRS').map(x => x.href), ['/portal/crs']);
});

test('모임 기록에서 온 번역은 「자동 번역」 표시를 달지 않는다 · 모임 기도제목 영어 이름', () => {
  assert.match(between('function noticeText(n)', '\n    }'), /n\.tr\.human/);
  const prayers = between('function renderPrayers(d)', 'dashCard(');
  assert.match(prayers, /trHuman/);
  assert.match(prayers, /nameEn/);
  assert.match(SRC, /hub-notice-tools/);
  assert.match(SRC, /noticeOpenTool/);
});
