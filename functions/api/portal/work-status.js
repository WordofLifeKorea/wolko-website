/**
 * 업무 진행상황 — 김환규 선교사의 업무 계획(Notion)을 포탈에서 그래프와 함께 본다. 보기 전용(수정은 Notion에서).
 *   GET /api/portal/work-status[?fresh=1]
 *     → { today, kpi, weeks, tree, status, alerts, offDays, events, updatedAt, calendar: 'ok'|'off'|'error' }
 *   Notion 을 못 읽으면 424 { error, code: notion_access | notion_error, reason }
 * 인증: Authorization: Bearer <포탈 세션 토큰> — 승인된 포탈 계정이면 누구나 본다.
 * 필요한 환경 변수: NOTION_TOKEN (Notion 내부 통합 토큰, 업무 데이터베이스에 연결해 둔 것)
 *   선택: WORK_NOTION_DATA_SOURCE · WORK_NOTION_OFFDAYS_SOURCE (기본은 workStatus.js 의 WORK_DATA_SOURCE_ID · OFFDAYS_DATA_SOURCE_ID)
 *   쉬는 날: Notion '업무 쉬는 날'의 종일은 근무일에서, 오전·오후는 그날 가용 시간에서 뺀다(공휴일 · 방학은 OFF_DAYS)
 *   캘린더 충돌 경고는 GOOGLE_SERVICE_ACCOUNT_JSON + GOOGLE_STAFF_CALENDAR_ID(월코 캘린더)와 extraCalendars.js 의 캘린더를 쓴다 — 없으면 경고 없이 보인다.
 * 결과는 CAMP_KV 에 5분 저장한다(Notion 호출 횟수 제한 때문). ?fresh=1 이면 새로 읽는다.
 * Notion 이 잠시 안 되면(429 · 5xx · 연결 실패) 36시간 안의 마지막 결과를 stale: true 와 함께 보낸다.
 */
import { portalSession } from '../../lib/hubAccounts.js';
import { deniedTools } from '../../lib/portalAccess.js';
import { listMergedEvents } from '../../lib/extraCalendars.js';
import { OFF_DAYS, OFFDAYS_DATA_SOURCE_ID, WORK_DATA_SOURCE_ID, addDays, buildPayload, expandOffDays, mondayOf, notionToOffDay, notionToTask, todayKst } from '../../lib/workStatus.js';

const H = { 'Cache-Control': 'no-store' };
const fail = (error, status = 400, extra = {}) => Response.json({ error, ...extra }, { status, headers: H });
const CACHE_KEY = 'work-status:v2';
const LAST_GOOD_KEY = 'work-status:last-good';
const STALE_MAX_MS = 36 * 3600000;   // Notion 이 잠시 안 될 때 보여 줄 마지막 결과(기한 없음)
const CACHE_TTL = 300;
const NOTION_VERSION = '2025-09-03';

/** 붙여 넣을 때 따라온 공백 · 줄바꿈 · 따옴표 · 'Bearer ' 를 걷어 낸다(그대로 두면 요청 머리글이 잘못돼 fetch 가 실패한다) */
export const cleanNotionToken = raw => String(raw || '').trim().replace(/^["']|["']$/g, '').replace(/^Bearer\s+/i, '').trim();

/** Notion 데이터 소스의 모든 페이지 (100개씩 넘겨 가며, 최대 10번) */
async function queryDataSource(env, ds, fetchImpl) {
  const token = cleanNotionToken(env.NOTION_TOKEN);
  const pages = [];
  let cursor;
  for (let i = 0; i < 10; i++) {
    const res = await fetchImpl(`https://api.notion.com/v1/data_sources/${ds}/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Notion-Version': NOTION_VERSION, 'Content-Type': 'application/json' },
      body: JSON.stringify({ page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) }),
    });
    if (!res.ok) throw Object.assign(new Error(`Notion ${res.status}`), { status: res.status, detail: (await res.text().catch(() => '')).slice(0, 300) });
    const json = await res.json();
    pages.push(...(json.results || []).filter(r => r.object === 'page'));
    if (!json.has_more || !json.next_cursor) break;
    cursor = json.next_cursor;
  }
  return pages;
}

/** 업무 데이터 소스의 모든 업무 */
export async function fetchNotionTasks(env, fetchImpl = fetch) {
  return (await queryDataSource(env, String(env.WORK_NOTION_DATA_SOURCE || WORK_DATA_SOURCE_ID).trim(), fetchImpl)).map(notionToTask);
}

/** '업무 쉬는 날' 기록. 읽지 못하면(연결 안 됨 등) null — 업무 화면은 그대로 보인다 */
export async function fetchOffDays(env, fetchImpl = fetch) {
  try {
    return (await queryDataSource(env, String(env.WORK_NOTION_OFFDAYS_SOURCE || OFFDAYS_DATA_SOURCE_ID).trim(), fetchImpl)).map(notionToOffDay).filter(Boolean);
  } catch (e) {
    console.error('업무 진행상황: 쉬는 날을 읽지 못했습니다:', e.message);
    return null;
  }
}

async function fetchEvents(env, today) {
  if (!env.GOOGLE_SERVICE_ACCOUNT_JSON || !env.GOOGLE_STAFF_CALENDAR_ID) return { events: [], calendar: 'off' };
  try {
    const from = addDays(mondayOf(today), -56), to = addDays(today, 92);   // 캘린더에서 앞으로 약 3달까지 넘겨 본다
    const result = await listMergedEvents(env, { mainCalendarId: env.GOOGLE_STAFF_CALENDAR_ID, timeMin: `${from}T00:00:00+09:00`, timeMax: `${to}T00:00:00+09:00` });
    const events = Array.isArray(result) ? result : (result?.events || []);
    return { events, calendar: 'ok' };
  } catch (e) {
    console.error('업무 진행상황: 캘린더를 읽지 못했습니다:', e.message);
    return { events: [], calendar: 'error' };
  }
}

export async function onRequestGet({ env, request }) {
  const session = await portalSession(request, env);
  if (!session) return fail('포탈 로그인이 필요합니다.', 401);
  // 정해진 사람만 본다(앞단 _middleware 도 같은 기준으로 막지만, 이 API 혼자서도 지킨다)
  if (deniedTools(session.email).includes('/portal/work-status')) return fail('이 메뉴는 정해진 분만 볼 수 있습니다.', 403, { code: 'tool_viewers_only' });
  if (!env.NOTION_TOKEN) return fail('Notion 연결이 아직 설정되지 않았습니다.', 503, { code: 'notion_not_configured' });

  const fresh = new URL(request.url).searchParams.get('fresh') === '1';
  if (!fresh && env.CAMP_KV) {
    const cached = await env.CAMP_KV.get(CACHE_KEY, 'json').catch(() => null);
    if (cached && cached.today === todayKst()) return Response.json(cached, { headers: H });
  }

  const today = todayKst();
  let tasks;
  try {
    tasks = await fetchNotionTasks(env);
  } catch (e) {
    console.error('업무 진행상황: Notion 을 읽지 못했습니다:', e.message, e.detail || '');
    // 잠깐의 장애(429 · 5xx · 연결 실패)만 '일시 오류'. 다른 4xx 는 설정 문제라서 오래된 자료로 가리지 않는다
    const transient = !e.status || e.status === 429 || e.status >= 500;
    const code = transient ? 'notion_error' : 'notion_access';
    if (transient && env.CAMP_KV) {   // 마지막으로 읽은 결과(36시간 안의 것)를 '오래된 자료' 표시와 함께
      const last = await env.CAMP_KV.get(LAST_GOOD_KEY, 'json').catch(() => null);
      if (last && Date.now() - Date.parse(last.updatedAt || 0) < STALE_MAX_MS) {
        const stale = { ...last, stale: true };
        await env.CAMP_KV.put(CACHE_KEY, JSON.stringify(stale), { expirationTtl: 60 }).catch(() => {});   // 장애 동안 1분은 Notion 을 다시 부르지 않는다
        return Response.json(stale, { headers: H });
      }
    }
    // 원인을 화면에서 알 수 있게 — 상태 코드와 Notion 오류 코드만(토큰 같은 비밀은 들어 있지 않다)
    const reason = e.status ? `Notion ${e.status}${(String(e.detail || '').match(/"code":"([a-z_]+)"/) || [])[1] ? ' ' + String(e.detail).match(/"code":"([a-z_]+)"/)[1] : ''}` : String(e.message || e).slice(0, 120);
    return fail('Notion 업무 목록을 불러오지 못했습니다.', 424, { code, reason });   // 502 는 Cloudflare 가 본문을 바꿔 버릴 수 있어서 424(바깥 서비스 실패)로
  }
  const [{ events, calendar }, offEntries] = await Promise.all([fetchEvents(env, today), fetchOffDays(env)]);
  const { full, halves } = expandOffDays(offEntries || [], { from: addDays(mondayOf(today), -63), to: addDays(today, 91) });   // 화면에 보이는 기간만(buildPayload 의 window 와 같게)
  const payload = {
    ...buildPayload(tasks, events, today, { offDays: [...OFF_DAYS, ...full], halves }),
    calendar, offDaysSource: offEntries ? 'ok' : 'error', updatedAt: new Date().toISOString(),
  };
  if (env.CAMP_KV) {
    const body = JSON.stringify(payload);
    await Promise.all([
      env.CAMP_KV.put(CACHE_KEY, body, { expirationTtl: CACHE_TTL }).catch(() => {}),
      env.CAMP_KV.put(LAST_GOOD_KEY, body).catch(() => {}),
    ]);
  }
  return Response.json(payload, { headers: H });
}
