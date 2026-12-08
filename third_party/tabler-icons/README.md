# Tabler Icons

- 출처: https://tabler.io/icons (npm `@tabler/icons` v3.56.0)
- 허가서: MIT (같은 폴더의 `LICENSE`). 무료로 쓰고 고칠 수 있고, 허가서 문구만 함께 두면 된다.
- 쓰는 곳: `src/pages/portal/resource.astro` 의 `TABLER_ICONS` (미디어 리소스 보기 창 도구 줄)
  - arrow-autofit-width(너비 맞춤), zoom-scan(중간 배율), arrow-autofit-height(한 페이지 맞춤)
  - minus · plus(축소 · 확대), chevron-left · chevron-right(이전 · 다음 쪽)
  - browser-plus(새 탭에서 열기 — 화살표 아이콘은 쓰지 않는다), clock-plus(시간 노트), marquee-2(영역 표시)
- 아이콘을 더할 때는 같은 모음의 outline 아이콘에서 `<path>` 줄만 옮긴다(맨 앞의 `stroke="none"` 빈 상자 줄은 빼도 된다).
