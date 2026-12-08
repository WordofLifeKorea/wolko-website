# Tabler Icons

- 출처: https://tabler.io/icons (npm `@tabler/icons` v3.56.0)
- 허가서: MIT (같은 폴더의 `LICENSE`). 무료로 쓰고 고칠 수 있고, 허가서 문구만 함께 두면 된다.
- 쓰는 곳: 포탈 전체(2026-12-08 손그림 아이콘을 모두 이 모음으로 바꿈)
  - 페이지: `src/pages/portal.astro`, `src/pages/portal/**` (각 파일 안에 `<path>` 를 그대로 옮겨 넣음)
  - 공용 스크립트: `public/wolko-rail.js`, `public/wolko-customize.js`, `public/tasks.js`, `public/car-log.js`
  - CSS 배경·마스크(data URI): `public/hub.css`·`public/wolko-header.css`(로그아웃 문), `public/wolko-datepicker.css`(달력), `public/expense.css`, `public/portal-auth.css`, `public/wolko-site.css`(선택 상자 꺾쇠)
  - 바꾸지 않은 것: 왼쪽 메뉴의 색 그림(`ART`), 부엌·차량 장면, 금빛 종, 성탄 장식, 통계 차트, 지도 핀
- 단추·링크에는 화살표 아이콘을 쓰지 않는다(AGENTS.md). 그래서 새 탭은 창(app-window), 로그아웃은 문(door), 앱 설치는 휴대폰+(device-mobile-plus)다.
- 아이콘을 더할 때는 같은 모음의 outline 아이콘에서 `<path>` 줄만 옮긴다(맨 앞의 `stroke="none"` 빈 상자 줄은 빼도 된다).
