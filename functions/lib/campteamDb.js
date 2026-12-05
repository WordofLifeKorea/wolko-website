/** 캠프팀 포털 — 공통 DB 도우미 */
export const uuid = () => crypto.randomUUID();
export const nowIso = () => new Date().toISOString();
/** 초안 회의에서 나온 업무는 팀 전체 화면(업무 목록·홈·달력·TV·알림·검색)에 넣지 않는다 — 회의를 확정하면 나오고, 다시 초안으로 돌리면 다시 숨는다.
 *  업무 자체는 그대로 있고 회의록 안 업무 칸에서는 늘 보인다. (2026-12-05 Aiden 결정 A5) a = 업무 표 이름(별칭) */
/*  이 규칙이 생기기 전(DRAFT_HIDE_FROM 전)에 만든 업무는 숨기지 않는다: 「회의록 붙여넣어 가져오기」는 회의를 늘 초안으로 만들어서,
 *  예전 업무까지 숨기면 배포하는 순간 이미 쓰던 업무가 목록·홈·달력·알림에서 사라진다. */
export const DRAFT_HIDE_FROM = '2026-12-05T15:00:00.000Z'; // 배포 직전 시각(UTC). 한국 시간 2026-12-06 0시
export const notDraftTask = (a = 'k') => `NOT EXISTS (SELECT 1 FROM meetings dm WHERE dm.id = ${a}.meetingId AND dm.status = 'draft' AND dm.deletedAt IS NULL AND ${a}.createdAt >= '${DRAFT_HIDE_FROM}')`;
/** 초안 회의에서 나와 지금 숨겨야 하는 업무 id 들 (변경 기록을 쓰는 화면용: 자리 비운 사이·활동 기록) */
export async function hiddenDraftTaskIds(env) {
  return new Set((await env.DB.prepare(`SELECT k.id FROM tasks k WHERE k.meetingId IS NOT NULL AND NOT ${notDraftTask('k')}`).all().catch(() => ({ results: [] }))).results.map((r) => r.id));
}
/** 한국 날짜(YYYY-MM-DD). 서버 시간대와 상관없이 한국 기준 */
export function todayKST(d = new Date()) { return new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10); }

export const OPEN_STATUS_SQL = "status NOT IN ('Completed','Not Applicable')";
export const TASK_STATUSES = ['Not Started', 'In Progress', 'Waiting for Confirmation', 'Delayed', 'Completed', 'Not Applicable'];
export const CAMP_STATUSES = ['planning', 'active', 'done', 'canceled'];

export const text = (v, max) => String(v ?? '').trim().slice(0, max);
export const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v));

export async function audit(env, actor, action, entity, entityId, detail = '') {
  await env.DB.prepare('INSERT INTO audit_log (id, at, actor, action, entity, entityId, detail) VALUES (?1,?2,?3,?4,?5,?6,?7)')
    .bind(uuid(), nowIso(), actor, action, entity, entityId, String(detail).slice(0, 500)).run();
}

/** YYYY-MM-DD 에 날짜를 더한다(시간대 영향 없음). 잘못된 날짜면 null */
export function addDays(date, days) {
  if (!isDate(date) || !Number.isInteger(days)) return null;
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const TASK_PRIORITIES = ['High', 'Medium', 'Low'];

/** 태그 문자열 정리: "Camp Crew, 예산" → ",camp crew,예산," (쉼표로 감싸 두면 정확한 태그만 찾을 수 있다) */
export function normTags(v) {
  const list = [...new Set(String(v ?? '').split(/[,\n]/).map(t => t.trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 12);
  return list.length ? `,${list.join(',')},` : '';
}
export const tagList = (s) => String(s || '').split(',').filter(Boolean);
export const likeOf = (q) => `%${String(q).replace(/[%_\\]/g, m => '\\' + m)}%`;
