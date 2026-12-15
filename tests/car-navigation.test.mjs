import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');

test('vehicle menu is the last WOLKO tool; reservations, maintenance and usage log are its three tabs', async () => {
  const [portal, rail, car, log, carCss] = await Promise.all([
    read('src/pages/portal.astro'),
    read('public/wolko-rail.js'),
    read('src/pages/portal/car/index.astro'),
    read('src/pages/portal/car-log/index.astro'),
    read('public/car.css'),
  ]);

  assert.match(portal, /href: '\/portal\/car-drive'[^\n]*icon: 'car'/);
  assert.match(rail, /href: '\/portal\/car-drive'[^\n]*label: '차량'/);
  assert.doesNotMatch(portal, /href: '\/portal\/car'[,\s]/);
  assert.doesNotMatch(rail, /href: '\/portal\/car'[,\s]/);
  assert.ok(portal.indexOf("href: '/portal/resource'") < portal.indexOf("href: '/portal/car-drive'"));
  assert.ok(rail.indexOf("href: '/portal/expense'") < rail.indexOf("href: '/portal/car-drive'"));
  assert.match(car, /id="viewTabReservations"/);
  assert.match(car, /id="viewTabMaintenance"/);
  assert.match(car, /href="\/portal\/car-log\/"/);
  assert.match(log, /href="\/portal\/car\/\?view=maintenance"/);
  assert.match(log, /class="car-header"/);
  assert.match(car, /<title>차량 스케줄 — WOLKO<\/title>/);
  assert.match(car, /\/car\.css\?v=\d+/);
  assert.match(log, /id="usageForm"/);
  assert.match(log, /capture="environment"/);
  assert.doesNotMatch(log, /car-qr-silver-van\.svg|car-qr-santa-fe\.svg|log-qr/, '홈페이지 사용 일지 화면에는 QR 코드를 더 이상 보여주지 않는다');
  assert.match(log, /id="tripKm"[^>]*required/, '총 운행 거리(km)는 필수');
  assert.match(log, /id="photoAfterInput"/, '운행 후 사진 칸이 있다');
  assert.doesNotMatch(log, /id="photoInput"[^>]*required/, '사진은 선택');
});

test('예약현황: 좌우 이전/다음 달 미리보기는 없고, 달력 옆(넓은 화면)·아래(좁은 화면)에 선택한 날의 세부 예약이 보인다', async () => {
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../src/pages/portal/car/index.astro', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/car.css', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /miniPrev|miniNext|renderMiniMonth|jumpMiniMonth/);
  assert.doesNotMatch(css, /\.cal-mini/);
  assert.match(page, /<div class="car-day-panel">[\s\S]*id="agendaContainer"/, '세부 예약은 달력 옆 패널 안에 있다');
  assert.match(css, /#reservationsView\.res-layout:not\(\.hidden\) \{ display: grid; grid-template-columns: minmax\(0, 1fr\) minmax\(300px, 380px\)/);
  assert.match(css, /@media \(max-width: 1100px\) \{\s*#reservationsView\.res-layout:not\(\.hidden\) \{ grid-template-columns: minmax\(0, 1fr\); \}/, '좁은 화면에서는 달력 아래로');
  assert.match(css, /\.cal-daynum-cell \{ min-height: 96px !important; \}/, '달력 세로 길이를 줄인다');
});

test('예약현황 폰 화면도 한 달 달력: 한 달씩 이동하고, 예약은 얇은 막대 두 줄 + 넘치면 +N', async () => {
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../src/pages/portal/car/index.astro', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/car.css', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /isMobileWeek|weekAnchor|delta \* 7/, '한 주 보기는 없앤다');
  assert.match(page, /const totalWeeks = totalCells \/ 7;/, '폰도 한 달 전체를 그린다');
  assert.match(page, /calendarMonth = new Date\(calendarMonth\.getFullYear\(\), calendarMonth\.getMonth\(\) \+ delta, 1\);\s*selectedDate = monthDefaultDate\(\);/, '이전/다음은 한 달씩');
  assert.match(page, /function maxLanesForViewport\(\) \{ return window\.innerWidth <= 680 \? 2 : 3; \}/, '폰은 두 줄, 넘치면 +N');
  assert.match(css, /\.cal-timed \{ background: color-mix\(in srgb, var\(--card-color, var\(--blue\)\) 18%, #fff\)/, '하루 예약은 차량 색을 옅게');
  assert.match(css, /\.car-tabs::-webkit-scrollbar \{ display: none; \}/);
});

test('staff calendar shows one large month with the selected day on the right, no side mini calendars', async () => {
  const { readFileSync } = await import('node:fs');
  const schedule = readFileSync(new URL('../src/pages/portal/schedule/index.astro', import.meta.url), 'utf8');
  assert.doesNotMatch(schedule, /miniPrev|miniNext|renderMiniMonth|jumpMiniMonth|\.cal-mini/);
  assert.match(schedule, /class="sc-layout"/);
  assert.match(schedule, /<aside class="sc-day-panel" id="dayPanel"/);
  assert.match(schedule, /\.sc-layout \{ display:grid; grid-template-columns:minmax\(0,1fr\) 360px/);
});
