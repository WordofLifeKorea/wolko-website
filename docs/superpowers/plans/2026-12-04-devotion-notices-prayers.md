# 모임 기록 → 첫 화면 공지 · 기도제목 자동 반영 — 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 스태프 모임 기록을 저장하면 첫 화면 공지판(고정 공지는 남기고 교체)과 기도제목(모임당 한 개)이 따라오고, 한/영 한쪽을 고치면 다른 쪽이 자동 번역되며, 모임 기록 페이지의 광고 · 기도제목이 칸으로 나뉘어 읽기 쉬워진다.

**Architecture:** 서버(Cloudflare Pages Functions)에서 처리한다. 글 나누기 규칙은 `functions/lib/meetingNotes.js`, 자동 번역은 `functions/lib/devotionTranslate.js`, 공지 · 기도제목 반영은 `functions/lib/meetingSync.js` 에 두고, `functions/lib/devotions.js` 의 올리기 · 고치기 · 지우기가 저장 뒤에 부른다. 화면은 `src/pages/portal.astro`(표시 조건 · 도구 바로가기)와 `public/devotion-page.js/.css`(칸 · 한/영 상자)만 고친다.

**Tech Stack:** Cloudflare Pages Functions + KV(`env.CAMP_KV`), Astro, 일반 JS(public/), `node --test tests/*.mjs`, Claude 번역(`callClaude`, `NAME_GLOSSARY`).

**Spec:** `docs/superpowers/specs/2026-12-04-devotion-notices-prayers-design.md` (승인됨 — 구현자는 이 계획과 함께 읽는다)

## Global Constraints

- 코드 주석은 한국어. 화면 문구는 한/영 둘 다.
- AGENTS.md 디자인 규칙: 왼쪽 색 줄 · 왼쪽 테두리 · 왼쪽 안쪽 그림자 금지, 제목 앞 둥근 점 · 점 달린 알약 라벨 금지, 인용 글은 똑바로 선 진한 글씨(흐린 이탤릭 금지), 나란한 배지는 같은 높이 · 여백 · 모서리 · 글꼴.
- public/ 파일을 고치면 불러오는 쪽의 `?v=` 를 올린다: `devotion-page.css?v=6 → 7`, `devotion-page.js?v=6 → 7` (`src/pages/portal/devotion/index.astro`).
- 공지 제한: 제목 60자, 내용 600자. 기도제목 제한: 제목 60자(`MAX_TITLE`), 내용 600자(`MAX_TEXT`). 공지 최대 60개(`MAX_NOTICES`), 기도제목 최대 500개(`MAX_PRAYERS`).
- 기도 구역 판정: 소제목에 「기도」 또는 `pray`(대소문자 무관). 소제목 전 줄은 「광고」(영어판 「Announcements」) 구역.
- 공지 교체: 공지 권한(`canPostNotices`) + 같은 소속에서 광고 구역 있는 스태프 기록 중 가장 최근 날짜(같은 날 포함)일 때만. 지우는 범위는 그 소속 + `all` 의 고정 안 된 공지(주 무관). 공지판 비우기는 그 기록이 처음 반영될 때 한 번.
- 생성 공지: `by: '스태프 모임'`, `week` 는 반영한 날의 이번 주(`currentWeekStart`), 고정 아님, 마감일 없음, `source: { devotionId }`.
- 모임 기도제목: 제목 「12월 2일 스태프 모임 기도제목」 / 「Staff meeting prayer requests · Dec 2」, 이름 「스태프 모임」 / 「Staff meeting」, owner 없음, 하루 제한 없음, `source: { devotionId }`. 고칠 때 `prayedBy` · `createdAt` 유지.
- 자동 번역 시간 제한 20초(`DEVOTION_TR_TIMEOUT_MS = 20000`). 지켜야 할 형식: `##` · `-` · `- [ ]`/`- [x]` · 줄바꿈 · 날짜 · 이름 · 성경 장절.
- 반영 실패가 모임 기록 저장을 막지 않는다. 응답에 `sync: { notices, prayers, error? }`.
- 양식 안내 문구(정확히): 「한쪽 언어만 고치면 다른 언어는 저장할 때 자동으로 다시 번역돼요.」 / "If you edit only one language, the other is re-translated automatically when you save."
- 테스트는 실제 Claude 를 부르지 않는다: 모든 번역 함수는 `{ fetchImpl }` 를 받는다.

## Review Focus

1. **같은 기록을 연달아 고칠 때** — 기도제목이 하나로 남고 「함께 기도해요」 수가 유지되며, 공지판은 두 번째 고칠 때 다시 비워지지 않아야 한다(그사이 따로 올린 공지가 남는다). → Task 4 테스트 `고쳐도 기도제목은 하나 · 두 번째 고침은 공지판을 다시 비우지 않는다`.
2. **영어로만 쓴 기록 / 번역 실패로 영어만 남은 기록** — 공지 · 기도제목의 원문이 영어가 되고 한국어 화면에는 번역(있으면)이 보여야 한다. 소제목이 영어(`## Prayer`)여도 기도 구역으로 나뉘어야 한다. → Task 3 테스트 `영어만 있는 기록은 영어가 원문`.
3. **한/영 소제목 개수가 다를 때**(사람이 영어판을 덜 적음) — 위치로 짝지은 것만 `tr` 을 붙이고, 짝이 없는 공지는 `tr` 없이 저장해 첫 화면의 「번역 없는 것 다시 시도」가 채워야 한다(엉뚱한 소제목 짝짓기 금지). → Task 3 테스트 `짝이 없는 소제목은 tr 없이`.
4. **제주 소속 사람이 기록을 올릴 때** — 평택(`wolko`) 공지는 그대로, 제주 + `all` 의 고정 안 된 공지만 바뀌어야 한다. 「가장 최근」도 제주 기록끼리만 센다. → Task 4 테스트 `제주 기록은 평택 공지를 건드리지 않는다`.
5. **KV 쓰기가 반영 중에 실패할 때** — 모임 기록은 저장되고 응답은 성공(201/200)에 `sync.error` 가 있어야 한다. → Task 4 테스트 `반영 실패해도 저장은 성공`.

---

### Task 1: 글 나누기 규칙 `meetingNotes.js`

**Files:**
- Create: `functions/lib/meetingNotes.js`
- Test: `tests/meeting-notes.test.mjs`

**Interfaces:**
- Produces:
  - `export const PRAYER_HEADING = /기도|pray/i`
  - `export function splitSections(notes: string, lang: 'ko'|'en' = 'ko'): Array<{ heading: string, kind: 'notice'|'prayer', lines: string[] }>` — `## ` 줄마다 새 구역. 소제목 전 줄은 `heading` 이 `'광고'`(lang 'en' 이면 `'Announcements'`)인 구역. 빈 줄은 버리고, 줄이 하나도 없는 구역도 버린다.
  - `export function hasNoticeZone(notes: string): boolean`
  - `export function noticesFromNotes(notes: string, lang: 'ko'|'en'): Array<{ title: string, body: string }>` — notice 구역마다 하나. 제목 = 소제목(60자), 내용 = 줄들을 `\n` 으로(할 일 `- [ ] x` → `☐ x`, `- [x] x` → `☑ x`, 나머지 줄은 그대로), 600자에서 자름.
  - `export function prayerTextFromNotes(notes: string): string` — prayer 구역 모든 줄을 `- 항목` 으로(앞의 `- ` / `- [ ] ` 은 떼고 다시 `- ` 붙임), `\n` 으로 이어 600자에서 자름. 없으면 `''`.
  - `export function meetingPrayerTitle(date: 'YYYY-MM-DD', lang: 'ko'|'en'): string`

- [ ] **Step 1: Write the failing test** — `tests/meeting-notes.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitSections, hasNoticeZone, noticesFromNotes, prayerTextFromNotes, meetingPrayerTitle, PRAYER_HEADING } from '../functions/lib/meetingNotes.js';

const NOTES = '첫 줄 광고\n## 일정\n- 12/9(화) 운영위원회\n\n## 할 일\n- [ ] 영수증 내기\n- [x] 차량 반납\n## 기도제목\n- 제주 캠프 준비\n- 건강';

test('소제목마다 구역, 기도/pray 소제목은 기도 구역, 소제목 전 줄은 광고', () => {
  const s = splitSections(NOTES);
  assert.deepEqual(s.map(x => [x.heading, x.kind]), [['광고', 'notice'], ['일정', 'notice'], ['할 일', 'notice'], ['기도제목', 'prayer']]);
  assert.equal(splitSections('x', 'en')[0].heading, 'Announcements');
  assert.equal(splitSections('## Prayer Requests\n- a')[0].kind, 'prayer');
  assert.ok(PRAYER_HEADING.test('PRAY'));
});

test('공지: 소제목 하나 = 공지 하나, 할 일은 ☐/☑, 길이 제한', () => {
  const n = noticesFromNotes(NOTES, 'ko');
  assert.equal(n.length, 3);
  assert.deepEqual(n[2], { title: '할 일', body: '☐ 영수증 내기\n☑ 차량 반납' });
  const long = noticesFromNotes('## ' + '가'.repeat(80) + '\n' + '나'.repeat(700), 'ko')[0];
  assert.equal(long.title.length, 60);
  assert.equal(long.body.length, 600);
});

test('기도제목: 기도 구역 항목을 「- 항목」 줄로, 없으면 빈 글', () => {
  assert.equal(prayerTextFromNotes(NOTES), '- 제주 캠프 준비\n- 건강');
  assert.equal(prayerTextFromNotes('## 광고\n- x'), '');
  assert.equal(hasNoticeZone('## 기도\n- a'), false);
  assert.equal(hasNoticeZone(NOTES), true);
});

test('모임 기도제목 제목', () => {
  assert.equal(meetingPrayerTitle('2026-12-02', 'ko'), '12월 2일 스태프 모임 기도제목');
  assert.equal(meetingPrayerTitle('2026-12-02', 'en'), 'Staff meeting prayer requests · Dec 2');
});
```

- [ ] **Step 2: Run it to make sure it fails** — `node --test tests/meeting-notes.test.mjs` → FAIL (모듈 없음).
- [ ] **Step 3: Implement `functions/lib/meetingNotes.js`** — 위 Interfaces 대로. 머리 주석에 「`public/devotion-page.js` 도 같은 `PRAYER_HEADING` 규칙을 쓴다」고 적는다.
- [ ] **Step 4: Run tests** — `node --test tests/meeting-notes.test.mjs` → PASS.
- [ ] **Step 5: Commit** — `git add functions/lib/meetingNotes.js tests/meeting-notes.test.mjs && git commit -m "모임 기록 광고 · 기도제목 나누기 규칙"`

---

### Task 2: 한쪽 고치면 다른 쪽 자동 번역 `devotionTranslate.js`

**Files:**
- Create: `functions/lib/devotionTranslate.js`
- Test: `tests/devotion-translate.test.mjs`

**Interfaces:**
- Consumes: `callClaude`, `DEFAULT_MODEL` (`functions/lib/campteamAi.js`), `anthropicRoute` (`functions/lib/anthropicRoute.js`), `applyGlossary` (`functions/lib/prayerTranslate.js`) — 호출 모양은 `translatePrayer` 와 같게.
- Produces:
  - `export const TR_FIELDS = ['title', 'speaker', 'verseRef', 'verseText', 'body', 'notes']`
  - `export const DEVOTION_TR_TIMEOUT_MS = 20000`
  - `export function planTranslation(prev: object|null, next: object): { toEn: string[], toKo: string[], clearEn: string[], clearKo: string[] }` — `prev` 는 저장된 기록(없으면 올리기), `next` 는 `parseDevotionInput` 의 `value`(한국어 칸 + `en`). 칸마다:
    - 올리기: 한국어만 있으면 `toEn`, 영어만 있으면 `toKo`.
    - 고치기: 한국어만 바뀌고 새 값이 있으면 `toEn`, 영어만 바뀌고 새 값이 있으면 `toKo`. 둘 다 바뀌면 아무것도 안 함.
    - 한쪽만 비웠고 다른 쪽은 그대로면 다른 쪽도 비운다(`clearEn`/`clearKo`) — *계획 단계 판단: 한쪽만 고치면 다른 쪽이 따라온다는 규칙을 「비우기」에도 적용.*
    - 고치기에서 아무것도 안 바뀐 칸이라도 `prev.trPending` 에 들어 있으면 다시 그 방향 목록에 넣는다.
  - `export async function translateFields(env, fields: Record<string,string>, to: 'en'|'ko', { fetchImpl, timeoutMs = DEVOTION_TR_TIMEOUT_MS } = {}): Promise<Record<string,string>|null>` — 키가 없으면 `null`. 한 번의 호출로 JSON 객체를 받아 같은 키를 모두 돌려받았을 때만 성공(키가 빠지면 `null`). 각 값에 `applyGlossary(v, to)`. 시스템 프롬프트에 형식 보존 규칙(Global Constraints 의 목록)을 적는다.
  - `export async function applyAutoTranslation(env, prev: object|null, value: object, { fetchImpl } = {}): Promise<object>` — `value` 에 번역을 채운 새 객체를 돌려준다:
    - `en` 은 항상 객체(빈 칸은 `''`); 모든 칸이 비면 `en: null`.
    - `auto: { en: string[], ko: string[] }` — 이번에 자동으로 채운 칸을 더하고, 사람이 직접 바꾼 칸(그 언어 쪽이 바뀐 칸)은 뺀다. 둘 다 비면 `auto` 를 빼 둔다.
    - 실패한 방향: 그 칸들의 다른 쪽 옛 글을 `''` 로 비우고 `trPending: { en: [...], ko: [...] }` 를 남긴다. 성공하면 그 칸을 `trPending` 에서 뺀다. 남은 것이 없으면 `trPending` 을 뺀다.

- [ ] **Step 1: Write the failing test** — `tests/devotion-translate.test.mjs`. 가짜 `fetchImpl` 은 Anthropic 응답 모양(`{ content: [{ type: 'text', text: JSON.stringify({...}) }] }`)을 돌려주고, 받은 요청 본문을 배열에 쌓는다.

```js
test('planTranslation: 올리기 — 한쪽만 쓴 칸은 다른 쪽으로', () => {
  const p = planTranslation(null, { title: '제목', notes: '## 광고\n- a', body: '', en: { title: '', notes: '', body: 'Hello' } });
  assert.deepEqual(p.toEn.sort(), ['notes', 'title']);
  assert.deepEqual(p.toKo, ['body']);
});
test('planTranslation: 고치기 — 한쪽만 바뀐 칸만, 둘 다 바뀐 칸은 그대로, 한쪽 비우면 다른 쪽도', () => {
  const prev = { title: 'A', notes: 'N', body: 'B', en: { title: 'a', notes: 'n', body: 'b' } };
  const p = planTranslation(prev, { title: 'A2', notes: 'N2', body: '', en: { title: 'a', notes: 'n2', body: 'b' } });
  assert.deepEqual(p.toEn, ['title']);
  assert.deepEqual(p.toKo, []);
  assert.deepEqual(p.clearEn, ['body']);
});
test('applyAutoTranslation: 성공하면 다른 쪽을 채우고 auto 표식', async () => { /* toEn notes → en.notes 채움, auto.en 에 'notes', 요청은 1번 */ });
test('applyAutoTranslation: 사람이 고친 칸은 auto 에서 빠진다', async () => { /* prev.auto.en=['notes'], en.notes 만 바꿈 → auto 없음, ko notes 번역(toKo) */ });
test('applyAutoTranslation: 실패하면 다른 쪽 옛 글을 비우고 trPending', async () => {
  const out = await applyAutoTranslation({ ANTHROPIC_API_KEY: 'k' }, { notes: 'old', en: { notes: 'old en' } }, { notes: 'new', en: { notes: 'old en' } }, { fetchImpl: async () => { throw new Error('down'); } });
  assert.equal(out.en?.notes || '', '');
  assert.deepEqual(out.trPending, { en: ['notes'], ko: [] });
});
test('translateFields: 키가 없으면 null, 키가 빠진 응답은 null, 용어집 적용', async () => { /* … */ });
```

(주석으로 둔 세 테스트는 위 Interfaces 의 규칙을 그대로 단언한다. 기대값은 Interfaces 문장에서 바로 나온다.)

- [ ] **Step 2: Run** — `node --test tests/devotion-translate.test.mjs` → FAIL.
- [ ] **Step 3: Implement `functions/lib/devotionTranslate.js`.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "모임 기록 한/영 한쪽 고치면 다른 쪽 자동 번역"`

---

### Task 3: 공지 · 기도제목 반영 `meetingSync.js`

**Files:**
- Create: `functions/lib/meetingSync.js`
- Modify: `functions/lib/prayers.js` (`viewPrayers` 에 칸 두 개 추가)
- Test: `tests/meeting-sync.test.mjs`

**Interfaces:**
- Consumes: Task 1 의 `splitSections`, `hasNoticeZone`, `noticesFromNotes`, `prayerTextFromNotes`, `meetingPrayerTitle`; `NOTICES_KEY`, `MAX_NOTICES`, `noticeAudience`, `currentWeekStart`, `todayKst` (`functions/lib/carDrive.js` — portalDashboard.js 도 여기서 가져온다); `PRAYERS_KEY`, `MAX_PRAYERS`, `readPrayers` (prayers.js); `normalizeCampus` (campus.js).
- Produces:
  - `export const MEETING_NAME = { ko: '스태프 모임', en: 'Staff meeting' }`
  - `export function meetingBase(item): { lang: 'ko'|'en', notes: string, otherNotes: string }` — 한국어 `notes` 에 내용이 있으면 원문 한국어(다른 쪽 = `item.en?.notes`), 아니면 원문 영어.
  - `export function isLatestMeeting(list, item): boolean` — `item` 에 광고 구역이 없으면 false. 아니면 `list` 가운데 `normalizeCampus(d.campus) === normalizeCampus(item.campus)` 이고 `hasNoticeZone(meetingBase(d).notes)` 인 기록들의 최대 `date` 가 `item.date` 이하일 때 true(같은 날이면 true).
  - `export function buildMeetingNotices(item, { now, byEmail }): object[]` — 원문 구역마다 공지 `{ id, title, body, weekStart, dueDate: '', pinned: false, campus, createdAt, by: '스태프 모임', byEmail, source: { devotionId } }`. 다른 언어 구역 목록에서 **같은 순번**이 있으면 `tr: { lang: <다른 언어>, title, text, human: true }`, 없으면 `tr` 없음.
  - `export function nextNotices(notices, item, { replaceBoard: boolean, fresh: object[] }): object[]` — `replaceBoard` 면 그 소속 + `all` 의 `!pinned` 공지와 같은 `source.devotionId` 공지를 빼고, 아니면 같은 `source.devotionId` 공지만 뺀 뒤 `[...fresh, ...남은 것].slice(0, MAX_NOTICES)`.
  - `export function nextPrayers(prayers, item, { now }): { list: object[], action: 'added'|'updated'|'removed'|'none' }` — 기도 구역 글이 있으면 같은 `source.devotionId` 기도제목을 고치거나(제목 · 내용 · `tr` 만, `prayedBy` · `createdAt` 유지) 새로 앞에 더한다(`name: '스태프 모임'`, owner 없음, `prayedBy: []`). `tr` 은 다른 언어 기도 구역이 있으면 `{ lang, title: meetingPrayerTitle(date, lang), text, human: true }`. 기도 구역이 없으면 같은 출처를 지운다.
  - `export async function syncMeeting(env, { item, list, canReplace, byEmail, now }): Promise<{ notices: number, prayers: string, boardReplaced?: true, error?: string }>` — 공지는 `isLatestMeeting(list, item) && (canReplace || item.boardReplaced)` 일 때만 바꾸고, `replaceBoard = canReplace && !item.boardReplaced`(공지판 비우기는 권한 있는 사람이 처음 반영할 때 한 번; 그 뒤 고치기나 뒤에서 도는 재시도는 그 출처 공지만 다시 맞춘다). 공지 KV 한 번, 기도제목 KV 한 번 쓴다. 공지를 바꿨으면 `item.boardReplaced = true` 로 바꿔 둔다(이번에 공지판을 비웠으면 돌려주는 값에 `boardReplaced: true` — 호출한 쪽이 기록 목록을 한 번 더 저장한다). 전체를 try/catch — 실패하면 `{ notices: 0, prayers: 'none', error: '첫 화면 반영에 실패했어요.' }`.
  - `export async function unsyncMeeting(env, devotionId): Promise<{ notices: number, prayers: string, error?: string }>` — 같은 출처 공지 · 기도제목만 지운다(바뀐 쪽만 KV 쓰기).
  - `viewPrayers` 각 항목에 `trHuman: !!p.tr?.human`, `nameEn: p.source ? MEETING_NAME.en : ''` 추가(prayers.js 가 meetingSync.js 를 import 하지 않도록 `'Staff meeting'` 문자열은 prayers.js 쪽 상수로 두고 meetingSync 가 그것을 쓴다).

- [ ] **Step 1: Write the failing test** — `tests/meeting-sync.test.mjs` (순수 함수 위주, KV 는 Task 4 에서):
  - `원문 구역마다 공지, 같은 순번 영어판은 tr(human)` — ko notes 3구역 + en notes 3구역 → 공지 3개, `[0].tr` 이 `{ lang:'en', title:'Announcements', text:…, human:true }`, `by === '스태프 모임'`, `pinned === false`, `source.devotionId === item.id`.
  - `짝이 없는 소제목은 tr 없이` — ko 3구역, en 2구역 → `[2].tr === undefined`.
  - `영어만 있는 기록은 영어가 원문` — `notes:''`, `en.notes:'## Announcements\n- a\n## Prayer\n- b'` → 공지 원문 영어 1개, 기도제목 원문 영어, `title === 'Staff meeting prayer requests · Dec 2'`, `tr` 없음.
  - `교체: 그 소속 + all 의 고정 안 된 공지만 빠진다` — 공지 [wolko 고정, wolko 비고정, all 비고정, jeju 비고정, 옛 공지(campus 없음 = wolko)] → wolko 기록 교체 뒤 남는 것: wolko 고정, jeju 비고정 + 새 공지.
  - `교체 아님: 같은 출처 공지만 바뀐다`.
  - `가장 최근 판정: 같은 소속 · 광고 구역 있는 기록만, 같은 날은 최근` — 더 늦은 날짜 jeju 기록, 더 늦은 날짜 기도 구역만 있는 wolko 기록이 있어도 wolko 기록은 latest.
  - `기도제목: 고치면 prayedBy · createdAt 유지, 기도 구역이 없어지면 removed`.
  - `viewPrayers: 모임 기도제목은 nameEn · trHuman`.
- [ ] **Step 2: Run** — `node --test tests/meeting-sync.test.mjs` → FAIL.
- [ ] **Step 3: Implement `functions/lib/meetingSync.js` and the `viewPrayers` fields.**
- [ ] **Step 4: Run** `node --test tests/meeting-sync.test.mjs tests/prayers.test.mjs` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "모임 기록 → 첫 화면 공지 · 기도제목 반영 규칙"`

---

### Task 4: 올리기 · 고치기 · 지우기에 연결 + 뒤에서 다시 번역

**Files:**
- Modify: `functions/lib/devotions.js` (`addDevotion`, `editDevotion`, `removeDevotion`, `viewPost`, `devotionBoard` 옆에 새 함수)
- Modify: `functions/api/portal/devotions.js` (응답에 `sync`, GET 에 `waitUntil`)
- Test: `tests/devotions.test.mjs` (기존 파일에 추가)

**Interfaces:**
- Consumes: Task 2 `applyAutoTranslation`; Task 3 `syncMeeting`, `unsyncMeeting`; `canPostNotices` (portalDashboard.js); `campusOf` (campus.js).
- Produces:
  - `addDevotion(env, session, body, now, { fetchImpl } = {})` → `{ item, sync }`. 순서: 입력 확인 → `applyAutoTranslation(env, null, value)` → 기록에 `campus: await campusOf(env, session)` 넣어 저장 → `syncMeeting(env, { item, list, canReplace: canPostNotices(session), byEmail, now })` → `boardReplaced` 가 새로 생겼으면 기록 목록을 한 번 더 저장.
  - `editDevotion(env, session, id, body, now, { fetchImpl } = {})` → `{ ok: true, sync }`. `applyAutoTranslation(env, item, value)`; `campus` 가 없던 옛 기록은 이때 채운다; `boardReplaced` 는 유지.
  - `removeDevotion(env, session, id)` → `{ ok: true, sync: await unsyncMeeting(env, id) }`.
  - `viewPost` 에 `auto: d.auto || null`, `trPending: !!d.trPending` 추가.
  - `export async function retryPendingDevotions(env, { now = Date.now(), fetchImpl, limit = 2 } = {}): Promise<number>` — `trPending` 이 있고 `trTry` 가 10분 안이 아닌 기록을 `applyAutoTranslation(env, d, d)` 로 다시 채우고(실패하면 `trTry = now`), 목록을 저장한 뒤 채운 기록마다 `syncMeeting(env, { item, list, canReplace: false, byEmail: '', now })` — *계획 단계 판단: 뒤에서 도는 재시도에는 올린 사람 세션이 없으므로 공지판을 새로 비우지 않는다. 이미 반영된 기록(`boardReplaced`)이면 Task 3 의 조건대로 그 출처 공지만 다시 맞춘다.*
  - API: POST/edit 응답 `{ ok, id?, sync, ...board }`; DELETE 응답 `{ ok, sync, ...board }`; GET 은 `onRequestGet({ env, request, waitUntil })` 에서 목록에 `trPending` 이 있으면 `waitUntil(retryPendingDevotions(env).catch(() => 0))` (`waitUntil` 이 없으면 건너뜀).

- [ ] **Step 1: Write the failing tests** — 기존 `setup()` 을 쓰고, 공지 · 기도제목은 `store.get('portal:notices')` · `store.get('portal:prayers')` 로 확인. 관리자 = `admin`(이미 있음), 일반 = `anna`. 번역 키는 env 에 두지 않는다(번역 없이 진행 — 이때 다른 쪽은 비고 `trPending` 이 생기는 것도 확인).
  - `공지 권한 있는 사람의 최근 모임 기록은 고정 안 된 공지를 교체하고 고정 공지는 남긴다` — 공지 [고정 A, 비고정 B] 를 심고 admin 이 광고 2구역 + 기도 1구역 기록을 올림 → 공지 = 고정 A + 새 공지 2개(`by '스태프 모임'`), 기도제목 1개(`name '스태프 모임'`, owner 없음), 응답 `sync.notices === 2`, `sync.prayers === 'added'`.
  - `일반 스태프 기록은 공지를 건드리지 않고 기도제목만 더한다`.
  - `지난 날짜 기록은 공지를 바꾸지 않는다` — admin 이 12-02 기록, 이어서 11-25 기록 → 두 번째 뒤에도 공지는 12-02 것.
  - `고쳐도 기도제목은 하나 · 두 번째 고침은 공지판을 다시 비우지 않는다` — admin 올림 → 기도제목에 `prayedBy` 하나 심음 → 다른 공지 C 를 심음 → admin 이 광고 글을 고침 → 기도제목 1개 · `prayedBy` 유지, 공지 C 남음, 옛 출처 공지는 새 내용으로 바뀜.
  - `제주 기록은 평택 공지를 건드리지 않는다` — `hub:account:` 에 `campus: 'jeju'` 인 admin 계정으로 올림.
  - `지우면 그 기록에서 나온 공지 · 기도제목만 지운다`.
  - `반영 실패해도 저장은 성공` — `CAMP_KV.put` 을 감싸 `portal:notices` 쓰기에서 throw → 201, 기록 저장됨, `sync.error` 있음.
  - `번역 키가 없으면 다른 쪽은 비고 trPending, GET 이 waitUntil 로 다시 시도한다` — GET 호출에 `waitUntil` 을 넘겨 한 번 불렸는지 확인; `retryPendingDevotions` 를 가짜 `fetchImpl` 과 키로 직접 불러 영어판이 채워지고 기도제목 `tr` 이 생기는지 확인.
- [ ] **Step 2: Run** — `node --test tests/devotions.test.mjs` → 새 테스트 FAIL, 기존 테스트 PASS.
- [ ] **Step 3: Implement** the Produces above.
- [ ] **Step 4: Run** `node --test tests/*.mjs` → 새 테스트 PASS. 실패는 기존에 알려진 `tests/material-distribution.test.mjs`(pdf-lib 없음) 하나뿐이어야 한다.
- [ ] **Step 5: Commit** — `git commit -m "모임 기록 저장 때 첫 화면 공지 · 기도제목 반영, 번역 실패 시 뒤에서 다시"`

---

### Task 5: 첫 화면 — 「자동 번역」 표시 조건, 모임 기도제목 이름, 공지 속 도구 바로가기

**Files:**
- Modify: `src/pages/portal.astro` (`noticeText` 약 627행, 공지 목록 그리기 약 648–661행, `prayerLang` · 기도제목 그리기 약 857–885행, 화면 문구 사전 `t()`)
- Test: `tests/portal-notice-tools.test.mjs` (소스 문자열 검사 + 함수 추출 실행, 기존 포탈 테스트들과 같은 방식)

**Interfaces:**
- Consumes: 공지의 `n.tr.human`, 기도제목 view 의 `trHuman` · `nameEn` (Task 3); 이미 있는 `TOOLS`(307행, `href` · `title_ko` · `title_en`), `toolOpen(href)`(566행), `hubLang`, `esc`, `t`.
- Produces (portal.astro 안의 스크립트):
  - `noticeText(n)` 의 `translated` 는 `!n.tr.human` 일 때만 true(번역을 보여 주는 것은 그대로).
  - 기도제목: `v.translated && !p.trHuman` 일 때만 「자동 번역」 줄. 이름 칸은 `hubLang === 'en' && p.nameEn ? p.nameEn : p.name`.
  - `const TOOL_ALIASES = { '/portal/kitchen': ['키친 듀티'], '/portal/expense': ['경비'], '/portal/tasks': ['업무'] }` (TOOLS 의 주방 보조 · 경비 리포트 · 업무관리 href). 이름 목록에서 `/portal/mypage`(내 페이지)는 뺀다. 그 밖의 도구 이름은 설계대로 처음에는 그대로 쓴다.
  - `function noticeToolLinks(text: string): Array<{ href, label }>` — TOOLS 의 `title_ko` · `title_en` 과 TOOL_ALIASES 를 이름 목록으로(긴 이름부터 찾기), 글에 나온 순서대로, 같은 도구 한 번, `toolOpen(href)` 이고 렌더 메뉴(`renderNav`)가 그 사람에게 보여 주는 도구만, 최대 3개. `label` 은 화면 언어의 도구 이름. 영어 이름은 단어 경계로 찾는다(`CRS` 가 다른 낱말 속에서 걸리지 않게).
  - 공지 `<li>` 의 본문 아래에 `<div class="hub-notice-tools">` + `<a class="hub-notice-tool" href="…">{label} 열기 →</a>` (영어 `Open {label} →`). 문구는 `t('noticeOpenTool', label)` 로 사전에 추가.
  - 스타일: 기존 공지 카드 CSS 옆에 `.hub-notice-tools`(줄바꿈 되는 가로 줄, 간격 6px) · `.hub-notice-tool`(옅은 바탕 + 같은 색 얇은 테두리 사방 균일, 모서리 `var(--ws-radius-sm, 8px)`, 12.5px 700). 왼쪽 줄 · 앞 점 없음.

- [ ] **Step 1: Write the failing test** — `tests/portal-notice-tools.test.mjs`: portal.astro 를 읽어 `noticeToolLinks` · `TOOL_ALIASES` · `TOOLS` 와 필요한 작은 도우미를 잘라 `new Function` 으로 실행(기존 테스트 중 portal.astro 함수를 잘라 실행하는 것이 있으면 그 도우미를 쓴다).
  - `「복음 통계 자료 내 주세요」 → [{ href: '/portal/gospel-stats', label: '복음 통계' }]`
  - `영어 화면이면 label 은 'Gospel Stats'`
  - `키친 듀티 → 주방 보조 href`, `같은 도구 두 번 나와도 한 번`, `네 도구가 나와도 3개`, `toolOpen 이 막은 도구는 빠진다`
  - 소스 검사: `n.tr.human` 이 `noticeText` 안에, `trHuman` · `nameEn` 이 기도제목 그리기 안에 있다.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node --test tests/portal-notice-tools.test.mjs` → PASS. 포탈 하네스(`scratchpad/dv/harness.cjs` 방식, wolko-dev-guide 의 `portal-harness.js`)로 `/portal` 을 열어 모임 공지 하나(`tr.human`), 「복음 통계」가 든 공지, 모임 기도제목을 목업으로 넣고 한국어 · 영어, 390px · 1280px 스크린샷을 확인한다: 영어 화면에 한국어가 섞이지 않고, 버튼이 줄바꿈되며 가로로 넘치지 않는다.
- [ ] **Step 5: Commit** — `git commit -m "첫 화면: 모임 반영 공지 · 기도제목 표시, 공지 속 도구 바로가기"`

---

### Task 6: 모임 기록 페이지 — 칸 나누기, 한/영 상자, 자동 번역 표시, 안내

**Files:**
- Modify: `public/devotion-page.js` (`rich()` 61행, `P()` 86행, `missingNote()` 88행, 카드 그리기, 양식, 저장 뒤 처리)
- Modify: `public/devotion-page.css`
- Modify: `src/pages/portal/devotion/index.astro` (`?v=6 → 7` 두 곳)
- Test: `tests/devotion-page.test.mjs` (있으면 추가, 없으면 새로 — 소스 검사 + `rich` 잘라 실행)

**Interfaces:**
- Consumes: Task 1 의 `PRAYER_HEADING` 규칙(같은 정규식 문자열을 devotion-page.js 에 둔다), Task 4 의 view 칸 `auto` · `trPending`, 응답의 `sync`.
- Produces:
  - `rich(text)` 결과: 소제목마다 `<section class="dv-box">`(기도 구역은 `dv-box is-prayer`) 안에 `<h4 class="dv-box-h">` + 목록. 소제목 전 줄은 제목 없는 `dv-box`. 상자들은 `<div class="dv-boxes">` 로 감싼다.
  - 일정 줄: 줄 앞이 `^(\d{1,2}\/\d{1,2}(\([^)]{1,3}\))?|\d{1,2}월\s?\d{1,2}일)` 이면 그 부분만 `<b class="dv-date">`.
  - 한/영: `P()` 가 다른 언어로 대신 채우던 것을 그만두고, 화면 언어 칸이 비어 있고 다른 언어에 글이 있으면 그 글을 `<div class="dv-other-lang">` 상자에 머리말(「한국어로만 적힌 기록이에요」 / "This record is only in English" 등 — 화면 언어 기준으로 「다른 언어로만 적혀 있어요」 뜻)과 함께 담는다. `trPending` 이면 머리말 뒤에 「번역 중이에요 — 잠시 뒤 다시 열어 보세요」 / "Translation in progress — check back shortly".
  - 다른 언어 상자 안의 잘 알려진 소제목은 화면 언어로 바꿔 보여 준다: `광고↔Announcements, 일정↔Schedule, 할 일↔To-do, 기도제목↔Prayer`.
  - 자동 번역 표시: 지금 화면 언어의 칸이 `auto[lang]` 에 있으면 그 칸 제목 옆에 `<small class="dv-auto">자동 번역</small>` / "Auto-translated" (공지판의 `hub-notice-tr` 과 같은 크기 · 색 계열).
  - 양식: 영어 칸 묶음 위에 안내 문구(Global Constraints 의 정확한 문구). 저장 응답에 `sync.error` 가 있으면 기존 알림 자리에 「저장했어요. 다만 첫 화면 반영은 실패했어요.」 / "Saved, but updating the portal home failed."
  - CSS: `.dv-boxes { container-type: inline-size; display: grid; gap: 12px; }` + `@container (min-width: 640px) { .dv-boxes { grid-template-columns: 1fr 1fr; } }`. `.dv-box` 연한 회색 바탕(`#f5f3f0` 근처), 모서리 `var(--ws-radius-sm, 8px)`, 안쪽 여백 14–16px, 테두리 없음 또는 사방 균일 1px. `.dv-box.is-prayer` 연한 분홍(`#fdf0f3` 근처, 제목 색 `#b23a5e` 근처 — 본문 대비 4.5:1 이상). `.dv-box-h` 15.5px 700 갈색(`#8a4a12` 근처). 기도 구역 `li + li` 에 위쪽 1px 구분선, 목록 앞 점 없음, 줄 간격 1.75. `.dv-other-lang` 은 점선이 아닌 사방 균일 1px 테두리 + 흰 바탕. 왼쪽 줄 · 앞 점 없음.
  - `?v=7` 두 곳.

- [ ] **Step 1: Write the failing test** — `tests/devotion-page.test.mjs`:
  - `rich 는 소제목마다 dv-box, 기도 소제목은 is-prayer` — 입력 `'## 일정\n- 12/9(화) 회의\n## 기도제목\n- 건강'` → `<section class="dv-box">` 하나, `dv-box is-prayer` 하나, `<b class="dv-date">12/9(화)</b>`.
  - `devotion-page.js 의 기도 소제목 규칙이 서버(meetingNotes.js)와 같다` — `PRAYER_HEADING.source` 가 devotion-page.js 소스에 들어 있다.
  - `index.astro 가 devotion-page.css?v=7 · devotion-page.js?v=7 을 불러온다`.
  - `devotion-page.css 에 border-left · inset 그림자가 없다` (`/border-left\s*:/`, `/inset/` 검사).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node --test tests/devotion-page.test.mjs` → PASS. 포탈 하네스로 `/portal/devotion` 을 열어(목업: 한/영 둘 다 있는 기록, 한국어만 있고 `trPending` 인 기록, `auto.en` 이 있는 기록) 한국어 · 영어 × 390px · 1280px 스크린샷: 넓은 화면은 두 칸, 휴대폰은 한 칸, 영어 화면 본문에 한국어가 없고(다른 언어 상자 제외) 가로 넘침이 없다.
- [ ] **Step 5: Commit** — `git commit -m "모임 기록 페이지: 광고 · 기도제목 칸 나누기, 한/영 상자, 자동 번역 표시"`

---

### Task 7: 마무리 — 전체 테스트, 2인 검토, 올리기

- [ ] **Step 1:** `node --test tests/*.mjs` → 실패는 알려진 `material-distribution` 하나뿐.
- [ ] **Step 2:** `two-person-review` 스킬대로 새 맥락의 검토자에게 `git diff origin/main...HEAD`(설계 · 계획 문서 제외 코드), 바뀐 파일, AGENTS.md 를 주고 결론은 주지 않는다. 볼 것: 정확성, 같은 파일을 쓰는 다른 화면(첫 화면 공지 · 기도제목 카드, 공지 API, 기도제목 API)의 회귀, 휴대폰 · 데스크톱 배치, 디자인 규칙.
- [ ] **Step 3:** 확인된 것 고치고 테스트 다시.
- [ ] **Step 4:** 작업 브랜치 `claude/determined-cannon-cnjpfr` 에 push, `git fetch origin main` 뒤 main 이 움직였으면 merge 하고 테스트 다시, `git push origin HEAD:main`(fast-forward 만, force 금지).
- [ ] **Step 5:** 사용자에게 한국어로 쉬운 말로 보고: 무엇이 바뀌었는지, 검토가 찾은 것과 고친 것, 남은 것(기존 기록은 거슬러 반영하지 않음, 번역 키가 없으면 다른 언어는 뒤에서 채워짐).
