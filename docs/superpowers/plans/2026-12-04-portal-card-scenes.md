# 포털 키친 · 차량 카드 그림 A안 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 포털 첫 화면 키친 · 차량 카드의 SVG 장면을 승인된 A안(시안 페이지)처럼 바꾼다.

**Architecture:** 장면은 `src/pages/portal.astro`의 `KITCHEN_DECO` · `CAR_DECO` 문자열이다. 색은 `applyCardScene()`이 `#hubDash`에 거는 `--kc-*` 변수와 `data-kc-*` 표시 스위치가 정한다. 그 구조를 그대로 쓰고 그림만 바꾼다. 실내 소품은 고정 색에 밤 어둡게 하기(`--kc-dim`)를 받고, 바깥 풍경은 변수 색을 받는다.

**Tech Stack:** Astro 페이지 안의 인라인 스크립트(SVG 문자열), `public/hub.css`, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-04-portal-card-scenes-design.md`

## Global Constraints
- 시간대 · 날씨 · 밴 날짜별 색 · 넓은 카드 양옆 이어짐 · 움직임 줄이기 설정을 유지한다.
- 그림 높이와 카드 레이아웃은 바꾸지 않는다.
- 코드 주석은 한국어. prettier 돌리지 않는다.
- `hub.css?v=94` → `?v=95`.

## Review Focus
- 밤 · 해 질 녘 · 비 · 눈에서 새 부분이 낮 색으로 남아 튀지 않는가(예: 밤인데 흰 구름).
- 넓은 카드(태블릿)에서 장면 양옆이 비거나 끊기지 않는가.
- 쓰는 `--kc-*` 변수가 모두 `KC_BASE`/`KC_STATES`에 정의돼 있는가(없으면 검게 칠해진다).
- SVG `id`가 두 장면 사이에서 겹치지 않는가.
- 움직임 줄이기 설정에서 새 움직임도 멈추는가.

---

### Task 1: 장면 변수 · id 점검 시험

**Files:** Create `tests/portal-card-scenes.test.mjs`

- [ ] 시험 `every --kc variable used by the card scenes has a value in every state`: `portal.astro`에서 `var(--kc-…)`를 모두 모아, 각각이 `KC_BASE` 또는 `KC_STATES.day` 키에 있는지 확인.
- [ ] 시험 `card scene svg ids are unique`: `KITCHEN_DECO`부터 `KC_BASE` 앞까지의 소스에서 `id="…"` 값이 서로 다르다.
- [ ] 시험 `clouds and birds only show by day`: `.kc-day`가 hub.css의 숨김 목록과 `data-kc-sun="1"` 표시 규칙 둘 다에 있다.
- [ ] 실행해서 세 번째(및 새 변수 쓰기 전이면 첫 번째는 통과) 실패 확인.

### Task 2: 키친 장면

**Files:** Modify `src/pages/portal.astro` (`KITCHEN_SIDES`, `KITCHEN_DECO`), `public/hub.css`

- [ ] 시안 A안 키친 그림으로 `KITCHEN_DECO`를 다시 쓴다. 웍 · `VEG` · `FLAMES`는 그대로 쓴다. 창은 x104–196, y10–54. 램프는 x256으로, 밤 램프 빛 원도 같이 옮긴다.
- [ ] 타일 띠 · 조리대 · 수납장은 x −400~700까지 늘려 넓은 카드에서도 이어지게.
- [ ] 아침 · 해 질 녘 창 속 해 위치(`--kc-ksun-y`)를 새 창 높이에 맞춘다.

### Task 3: 차량 장면

**Files:** Modify `src/pages/portal.astro` (`CAR_DECO`와 도우미, `KC_STATES`), `public/hub.css`

- [ ] 산(`--kc-mount`), 도시 두 톤(`--kc-hill-far`, `--kc-hill-near`) + 창(`--kc-win`), 가로수(`--kc-tree`, 줄기 `--kc-trunk`), 가로등(밤 불빛 `kc-lamps`), 인도(`--kc-walk`), 짙은 도로(`--kc-road` 값 변경)를 시안대로.
- [ ] 밴: 몸체 `--car-body`/`--car-line` 유지, 위쪽 빛 반사 · 파란 띠 · 짐칸 · 그림자 · 바람 줄. 전조등 빛(`kc-beam`) 위치를 새 밴 위치에 맞춘다.
- [ ] 구름 · 새는 `kc-day`(해가 보일 때만).

### Task 4: 확인
- [ ] `node --test tests/*.mjs` — 알려진 실패 1개 외 통과.
- [ ] 미리보기 390px · 1280px, 낮 · 밤 · 해 질 녘, 비 · 눈.
- [ ] `hub.css?v=95`, 검토, 커밋, 푸시.
