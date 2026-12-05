import { resolveOwnerEmail, ownerTokens, ownerPieces } from '../../lib/campteamOwners.js';
import { campSession, json, needLogin, needPerm, badRequest, noDb, canWrite, denyView } from '../../lib/campteamAuth.js';
import { notDraftTask, uuid, nowIso, text, isDate, todayKST, audit, TASK_STATUSES, TASK_PRIORITIES } from '../../lib/campteamDb.js';
import { normalizeOwners } from '../../lib/campteamOwnerNames.js';
import { translateTasks, titleCols } from '../../lib/campteamTranslate.js';

const later = (context, p) => { try { context.waitUntil ? context.waitUntil(p) : p; } catch { /* 무시 */ } };

const CLOSED = `('Completed','Not Applicable')`;
const SELECT_OLD = `SELECT k.id, k.campId, k.title, k.ownerName, k.ownerEmail, k.ownerSuggestion, k.dueDate, k.status, k.priority, k.notes, k.sourceKey, k.section, k.inactive, k.titleKo, k.titleEn, k.meetingId, k.createdAt, k.updatedAt, k.isTest,
    c.nameKo AS campKo, c.nameEn AS campEn
  FROM tasks k LEFT JOIN camps c ON c.id = k.campId`;
// 확인(체크)한 사람·시각과 템플릿 기준일 칸(0038). 이 칸이 아직 없는 DB 에서는 예전 조회로 한 번 더 시도한다.
const SELECT = SELECT_OLD.replace('k.isTest,', 'k.isTest, k.completedBy, k.completedAt, k.templateItemId, k.offsetDays, k.dueEdited,');
const SORTS = {
  due: `(k.dueDate IS NULL), k.dueDate, k.createdAt`, priority: `CASE k.priority WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END, (k.dueDate IS NULL), k.dueDate`,
  newest: `k.createdAt DESC`, title: `k.title COLLATE NOCASE`,
};

/** 목록·필터: ?campId= (none=캠프 없음) &status= &priority= &owner=(사람·팀 이름 한 개 — "Mina / Joon" 같은 공동 담당 업무도 각자 이름으로 걸러진다) &flag=open|overdue|noowner|nodue|inactive &q= &sort=due|priority|newest|title */
export async function onRequestGet({ env, request }) {
  if (!env.DB) return noDb();
  const s = await campSession(request, env);
  if (!s) return needLogin();
  { const dv = denyView(s.perms, 'tasks', '업무'); if (dv) return dv; }
  const p = new URL(request.url).searchParams, today = todayKST();
  const where = ['k.deletedAt IS NULL'], args = [];
  const campId = p.get('campId');
  if (campId === 'none') where.push('k.campId IS NULL'); else if (campId) { where.push('k.campId = ?'); args.push(campId); }
  if (p.get('id')) { where.push('k.id = ?'); args.push(String(p.get('id'))); }
  else where.push(notDraftTask('k')); // 초안 회의의 업무는 팀 업무 목록에서 뺀다(주소로 하나를 직접 열 때는 보임)
  if (TASK_STATUSES.includes(p.get('status'))) { where.push('k.status = ?'); args.push(p.get('status')); }
  if (TASK_PRIORITIES.includes(p.get('priority'))) { where.push('k.priority = ?'); args.push(p.get('priority')); }
  const owner = text(p.get('owner'), 60), ownerKey = owner.toLowerCase();
  const flag = p.get('flag');
  // 비활성 업무는 "전체"와 "비활성" 목록에서만 보이고, 진행 중·마감 지남 등 집계에서는 빠진다
  if (flag === 'inactive') where.push('k.inactive = 1');
  else if (flag === 'open') where.push(`k.inactive = 0 AND k.status NOT IN ${CLOSED}`);
  else if (flag === 'overdue') { where.push(`k.inactive = 0 AND k.status NOT IN ${CLOSED} AND k.dueDate IS NOT NULL AND k.dueDate < ?`); args.push(today); }
  else if (flag === 'noowner') where.push(`k.inactive = 0 AND k.status NOT IN ${CLOSED} AND TRIM(k.ownerName) = ''`);
  else if (flag === 'nodue') where.push(`k.inactive = 0 AND k.status NOT IN ${CLOSED} AND k.dueDate IS NULL`);
  const q = text(p.get('q'), 80);
  if (q) { const like = `%${q.replace(/[%_\\]/g, m => '\\' + m)}%`; where.push(`(k.title LIKE ? ESCAPE '\\' OR k.ownerName LIKE ? ESCAPE '\\' OR k.notes LIKE ? ESCAPE '\\')`); args.push(like, like, like); }
  // 세 조회(목록·집계·담당자 이름)를 동시에 DB 로 보낸다 — 차례로 기다리면 DB 를 세 번 다녀와야 해서 느리다
  const listQ = async (sel) => env.DB.prepare(`${sel} WHERE ${where.join(' AND ')} ORDER BY ${SORTS[p.get('sort')] || SORTS.due} LIMIT ${owner ? 5000 : 500}`).bind(...args).all();
  const rowsQ = listQ(SELECT).catch(() => listQ(SELECT_OLD));
  const countsQ = env.DB.prepare(`SELECT
      SUM(CASE WHEN inactive = 0 AND status NOT IN ${CLOSED} THEN 1 ELSE 0 END) AS open,
      SUM(CASE WHEN inactive = 0 AND status NOT IN ${CLOSED} AND dueDate IS NOT NULL AND dueDate < ?1 THEN 1 ELSE 0 END) AS overdue,
      SUM(CASE WHEN inactive = 0 AND status NOT IN ${CLOSED} AND TRIM(ownerName) = '' THEN 1 ELSE 0 END) AS noOwner,
      SUM(CASE WHEN inactive = 0 AND status NOT IN ${CLOSED} AND dueDate IS NULL THEN 1 ELSE 0 END) AS noDue,
      SUM(CASE WHEN inactive = 1 THEN 1 ELSE 0 END) AS inactive
    FROM tasks WHERE deletedAt IS NULL AND ${notDraftTask('tasks')}`).bind(today).first();
  const ownersQ = env.DB.prepare(`SELECT DISTINCT ownerName FROM tasks WHERE deletedAt IS NULL AND TRIM(ownerName) <> ''`).all();
  const [rowsRes, counts, ownerRows] = await Promise.all([rowsQ, countsQ, ownersQ]);
  let rows = rowsRes.results;
  if (owner) rows = rows.filter(r => ownerTokens(r.ownerName).includes(ownerKey)).slice(0, 500);
  // 담당자 목록: 공동 담당("A / B")은 풀어서 사람·팀 이름만 한 번씩
  const ownerSet = new Map();
  for (const r of ownerRows.results) for (const n of ownerPieces(r.ownerName)) if (!ownerSet.has(n.toLowerCase())) ownerSet.set(n.toLowerCase(), n);
  const owners = [...ownerSet.values()].sort((a, b) => a.localeCompare(b));
  return json({ items: rows, today, owners, counts: { open: counts.open || 0, overdue: counts.overdue || 0, noOwner: counts.noOwner || 0, noDue: counts.noDue || 0, inactive: counts.inactive || 0 }, perms: s.perms });
}

/** 입력 검사. 담당자·기한이 비어 있는 것은 허용하고 임의로 채우지 않는다. */
async function clean(env, b, base = {}, actor = {}) {
  const has = k => k in b;
  const title = has('title') ? text(b.title, 200) : base.title;
  if (!title) return { error: '업무 이름을 입력해주세요.' };
  const dueDate = has('dueDate') ? (b.dueDate ? String(b.dueDate) : null) : base.dueDate ?? null;
  if (dueDate && !isDate(dueDate)) return { error: '기한 날짜 형식이 올바르지 않습니다.' };
  const status = has('status') ? b.status : base.status || 'Not Started';
  if (!TASK_STATUSES.includes(status)) return { error: '상태가 올바르지 않습니다.' };
  const priority = has('priority') ? b.priority : base.priority || 'Medium';
  if (!TASK_PRIORITIES.includes(priority)) return { error: '우선순위가 올바르지 않습니다.' };
  const campId = has('campId') ? (b.campId || null) : base.campId ?? null;
  if (campId && !(await env.DB.prepare('SELECT 1 AS x FROM camps WHERE id = ?1 AND deletedAt IS NULL').bind(String(campId)).first())) return { error: '캠프를 찾을 수 없습니다.' };
  // 담당자: 이름만 적었거나 바꾼 경우, 팀 명단의 이름·별칭과 정확히 한 사람이 맞으면 이메일을 자동으로 채운다(이전 담당자의 이메일은 지운다)
  let ownerName = has('ownerName') ? text(b.ownerName, 200) : base.ownerName ?? '';
  // 여러 명("A / B")이면 합치기로 정해 둔 이름은 바꾸고, 처음 보는 이름은 관리자 확인 목록에 올린다(관리자가 쓰면 바로 기본 이름)
  if (has('ownerName') && ownerName !== (base.ownerName ?? '')) ownerName = await normalizeOwners(env, ownerName, actor);
  let ownerEmail = has('ownerEmail') ? text(b.ownerEmail, 120) : base.ownerEmail ?? '';
  if (has('ownerName') && !has('ownerEmail') && ownerName !== (base.ownerName ?? '')) ownerEmail = '';
  if (ownerName && !ownerEmail) ownerEmail = await resolveOwnerEmail(env, ownerName);
  if (!ownerName && has('ownerName') && !has('ownerEmail')) ownerEmail = '';
  return { v: {
    title, dueDate, status, priority, campId,
    ownerName,
    ownerEmail,
    notes: has('notes') ? text(b.notes, 1000) : base.notes ?? '',
    inactive: has('inactive') ? (b.inactive ? 1 : 0) : base.inactive ? 1 : 0,
  } };
}

export async function onRequestPost(context) {
  const { env, request } = context;
  if (!env.DB) return noDb();
  const s = await campSession(request, env);
  if (!s) return needLogin();
  if (!canWrite(s.perms, 'tasks')) return needPerm('작성 권한이 없습니다.');
  let b; try { b = await request.json(); } catch { return badRequest('요청 형식이 올바르지 않습니다.'); }
  const { v, error } = await clean(env, b, {}, { email: s.email, admin: !!s.perms.manageMembers }); if (error) return badRequest(error);
  // 저장 버튼을 두 번 눌러 같은 업무가 두 번 생기는 것을 막는다: 같은 사람이 10초 안에 같은 제목·같은 캠프로 이미 만들었으면 그 업무를 돌려준다
  const dup = await env.DB.prepare(`SELECT id FROM tasks WHERE title = ?1 AND IFNULL(campId,'') = IFNULL(?2,'') AND createdBy = ?3 AND createdAt > ?4 AND deletedAt IS NULL ORDER BY createdAt DESC LIMIT 1`).bind(v.title, v.campId, s.email, new Date(Date.now() - 10000).toISOString()).first();
  if (dup) return json({ id: dup.id, duplicate: true }, 200);
  const id = uuid(), now = nowIso(), tc = titleCols(v.title);
  await env.DB.prepare(`INSERT INTO tasks (id,campId,title,ownerName,ownerEmail,dueDate,status,priority,notes,createdAt,updatedAt,createdBy,inactive,titleKo,titleEn) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?10,?11,?12,?13,?14)`)
    .bind(id, v.campId, v.title, v.ownerName, v.ownerEmail, v.dueDate, v.status, v.priority, v.notes, now, s.email, v.inactive, tc.titleKo, tc.titleEn).run();
  await audit(env, s.email, 'create', 'task', id, v.title);
  later(context, translateTasks(env, { ids: [id] })); // 다른 언어 제목은 저장 뒤에 채운다(저장 속도에 영향 없음)
  return json({ id }, 201);
}

export async function onRequestPatch(context) {
  const { env, request } = context;
  if (!env.DB) return noDb();
  const s = await campSession(request, env);
  if (!s) return needLogin();
  if (!canWrite(s.perms, 'tasks')) return needPerm('수정 권한이 없습니다.');
  const id = new URL(request.url).searchParams.get('id');
  const row = await env.DB.prepare('SELECT * FROM tasks WHERE id = ?1 AND deletedAt IS NULL').bind(id).first();
  if (!row) return json({ error: '찾을 수 없습니다.' }, 404);
  let b; try { b = await request.json(); } catch { return badRequest('요청 형식이 올바르지 않습니다.'); }
  const { v, error } = await clean(env, b, row, { email: s.email, admin: !!s.perms.manageMembers }); if (error) return badRequest(error);
  const titleChanged = v.title !== row.title, tc = titleChanged ? titleCols(v.title) : { titleKo: row.titleKo, titleEn: row.titleEn };
  const at = nowIso();
  await env.DB.prepare(`UPDATE tasks SET campId=?2,title=?3,ownerName=?4,ownerEmail=?5,dueDate=?6,status=?7,priority=?8,notes=?9,updatedAt=?10,inactive=?11,titleKo=?12,titleEn=?13 WHERE id=?1`)
    .bind(id, v.campId, v.title, v.ownerName, v.ownerEmail, v.dueDate, v.status, v.priority, v.notes, at, v.inactive, tc.titleKo, tc.titleEn).run();
  const chk = await saveCheckState(env, s, row, v, id, at);
  if (titleChanged || !tc.titleKo || !tc.titleEn) later(context, translateTasks(env, { ids: [id] }));
  await audit(env, s.email, 'update', 'task', id, `${row.status}→${v.status} ${v.title}${(row.inactive ? 1 : 0) !== v.inactive ? (v.inactive ? ' [비활성]' : ' [활성]') : ''}`);
  return json({ ok: true, ...chk });
}

/**
 * 확인(체크) 상태와 "기한을 직접 고침" 표시를 저장한다 (0038 칸이 없는 DB 에서는 조용히 건너뛴다).
 *  - 완료로 바뀌면 누가·언제 확인했는지 남기고, 완료에서 다른 상태로 돌아가면 둘 다 비운다. 둘 다 감사 기록에 남는다.
 *  - 기한이나 캠프를 사람이 바꾸면 dueEdited=1 → 캠프 날짜가 바뀌어도 이 업무의 기한은 자동으로 옮기지 않는다.
 */
async function saveCheckState(env, s, row, v, id, at) {
  const was = row.status === 'Completed', is = v.status === 'Completed', sets = [], args = [];
  const out = { status: v.status, completedBy: was ? row.completedBy ?? null : null, completedAt: was ? row.completedAt ?? null : null };
  if (is && !was) {
    let name = ''; try { name = (await env.DB.prepare('SELECT name FROM camp_members WHERE LOWER(email) = LOWER(?1)').bind(s.email).first())?.name || ''; } catch { name = ''; }
    out.completedBy = name || s.email; out.completedAt = at; sets.push('completedBy = ?', 'completedAt = ?'); args.push(out.completedBy, out.completedAt);
  } else if (!is && was) { out.completedBy = null; out.completedAt = null; sets.push('completedBy = NULL', 'completedAt = NULL'); }
  if ((row.dueDate || null) !== (v.dueDate || null) || (row.campId || null) !== (v.campId || null)) sets.push('dueEdited = 1');
  if (sets.length) { try { await env.DB.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`).bind(...args, id).run(); } catch { /* 0038 이 아직 없으면 건너뜀 */ } }
  if (is !== was) await audit(env, s.email, is ? 'check' : 'uncheck', 'task', id, `${v.title}${is ? ` · ${out.completedBy} · ${at}` : ''}`);
  return out;
}

export async function onRequestDelete({ env, request }) {
  if (!env.DB) return noDb();
  const s = await campSession(request, env);
  if (!s) return needLogin();
  if (!canWrite(s.perms, 'tasks')) return needPerm('삭제 권한이 없습니다.');
  const id = new URL(request.url).searchParams.get('id');
  const res = await env.DB.prepare('UPDATE tasks SET deletedAt = ?2, updatedAt = ?2 WHERE id = ?1 AND deletedAt IS NULL').bind(id, nowIso()).run();
  if (!res.meta?.changes) return json({ error: '찾을 수 없습니다.' }, 404);
  await audit(env, s.email, 'delete', 'task', id);
  return json({ ok: true });
}
