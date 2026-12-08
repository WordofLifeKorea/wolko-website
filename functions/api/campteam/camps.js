import { campSession, json, needLogin, needPerm, badRequest, noDb, canWrite, canView } from '../../lib/campteamAuth.js';
import { uuid, nowIso, text, isDate, CAMP_STATUSES, audit, notDraftTask } from '../../lib/campteamDb.js';
import { moveTemplateDueDates } from '../../lib/campteamDateMove.js';
import { cleanPrep, isMissingColumn, withFallback, NOT_MIGRATED } from '../../lib/campteamPrepPeriod.js';

/** 캠프 주제(TV 표시용), 정원, 기존 신청 시스템의 캠프 ID(신청 인원 숫자만 읽어 오는 용도) — 모두 선택 */
function extras(b, base = {}) {
  const has = k => k in b;
  const theme = has('theme') ? text(b.theme, 200) : base.theme ?? '';
  let capacity = has('capacity') ? (b.capacity === '' || b.capacity == null ? null : Number(b.capacity)) : base.capacity ?? null;
  if (capacity != null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 100000)) return { error: '정원은 1 이상의 정수로 입력해주세요.' };
  const registrationCampId = has('registrationCampId') ? text(b.registrationCampId, 60) : base.registrationCampId ?? '';
  if (registrationCampId && !/^[A-Za-z0-9_-]{1,60}$/.test(registrationCampId)) return { error: '신청 시스템 캠프 ID 는 영문·숫자·-·_ 만 쓸 수 있어요.' };
  // 연도(예: 2027)와 시즌(여름·겨울·봄·가을 등 자유 입력) — 비어 있어도 된다
  let year = has('year') ? (b.year === '' || b.year == null ? null : Number(b.year)) : base.year ?? null;
  if (year != null && (!Number.isInteger(year) || year < 2000 || year > 2100)) return { error: '연도는 2000~2100 사이의 숫자로 입력해주세요.' };
  const season = has('season') ? text(b.season, 20) : base.season ?? '';
  return { theme, capacity, registrationCampId, year, season };
}

/** 캠프 유형(Unity Camp …)과 개별 행사(2027 Winter Camp …) 목록 */
export async function onRequestGet({ env, request }) {
  if (!env.DB) return noDb();
  const s = await campSession(request, env);
  if (!s) return needLogin();
  if (!['tasks', 'meetings', 'files', 'camps'].some((a) => canView(s.perms, a))) return needPerm('캠프 목록을 볼 권한이 없어요. 관리자에게 요청해 주세요.');
  const typesQ = (env.DB.prepare('SELECT id, nameKo, nameEn, description, sortOrder, isTest FROM camp_types WHERE deletedAt IS NULL ORDER BY sortOrder, nameKo').all());
  const campsSql = (prep) => `SELECT c.id, c.typeId, c.nameKo, c.nameEn, c.startDate, c.endDate, c.status, c.location, c.notes, c.theme, c.capacity, c.registrationCampId, c.year, c.season, c.isTest${prep ? ', c.prepStart, c.prepEnd' : ''},
      (SELECT COUNT(*) FROM tasks k WHERE k.campId = c.id AND k.deletedAt IS NULL AND k.inactive = 0 AND k.status <> 'Not Applicable' AND ${notDraftTask('k')}) AS taskTotal,
      (SELECT COUNT(*) FROM tasks k WHERE k.campId = c.id AND k.deletedAt IS NULL AND k.inactive = 0 AND k.status = 'Completed' AND ${notDraftTask('k')}) AS taskDone,
      (SELECT COUNT(*) FROM tasks k WHERE k.campId = c.id AND k.deletedAt IS NULL AND k.inactive = 1 AND ${notDraftTask('k')}) AS taskInactive
    FROM camps c WHERE c.deletedAt IS NULL ORDER BY c.startDate IS NULL, c.startDate DESC, c.nameKo`;
  // 준비기간 칸(0039)이 아직 없는 DB 에서도 목록은 열린다 — 그때는 준비기간 없음(null)으로 보여 준다
  const campsQ = withFallback(() => env.DB.prepare(campsSql(true)).all(), () => env.DB.prepare(campsSql(false)).all().then((r) => ({ results: r.results.map((c) => ({ ...c, prepStart: null, prepEnd: null })) })));
  const [types, camps] = await Promise.all([typesQ.then((r) => r.results), campsQ.then((r) => r.results)]); // 두 조회를 동시에 보낸다
  // 업무 영역을 볼 수 없는 계정(명단 밖 월코 팀 등)에게는 업무 개수도 알려주지 않는다
  if (!canView(s.perms, 'tasks')) for (const c of camps) { c.taskTotal = null; c.taskDone = null; c.taskInactive = null; }
  if (!s.campRole) for (const c of camps) { c.notes = ''; c.registrationCampId = null; } // 명단 밖: 내부 메모·연결 정보는 가린다
  return json({ types: types.map(t => ({ ...t, camps: camps.filter(c => c.typeId === t.id) })), perms: s.perms });
}

/** 만들기: { kind:'type', nameKo, nameEn, description }  또는  { kind:'camp', typeId, nameKo, nameEn, startDate, endDate, status, location, notes } */
export async function onRequestPost({ env, request }) {
  if (!env.DB) return noDb();
  const s = await campSession(request, env);
  if (!s) return needLogin();
  if (!canWrite(s.perms, 'camps')) return needPerm('작성 권한이 없습니다.');
  let b; try { b = await request.json(); } catch { return badRequest('요청 형식이 올바르지 않습니다.'); }
  const id = uuid(), now = nowIso();
  const nameKo = text(b.nameKo, 80);
  if (!nameKo) return badRequest('이름을 입력해주세요.');
  if (b.kind === 'type') {
    await env.DB.prepare('INSERT INTO camp_types (id,nameKo,nameEn,description,sortOrder,createdAt,updatedAt,createdBy) VALUES (?1,?2,?3,?4,?5,?6,?6,?7)')
      .bind(id, nameKo, text(b.nameEn, 80), text(b.description, 200), Number(b.sortOrder) || 99, now, s.email).run();
    await audit(env, s.email, 'create', 'camp_type', id, nameKo);
    return json({ id }, 201);
  }
  if (b.kind === 'camp') {
    const type = await env.DB.prepare('SELECT id FROM camp_types WHERE id = ?1 AND deletedAt IS NULL').bind(String(b.typeId || '')).first();
    if (!type) return badRequest('캠프 유형을 선택해주세요.');
    const start = b.startDate ? String(b.startDate) : null, end = b.endDate ? String(b.endDate) : null;
    if ((start && !isDate(start)) || (end && !isDate(end))) return badRequest('날짜 형식이 올바르지 않습니다.');
    if (start && end && end < start) return badRequest('종료일이 시작일보다 빠릅니다.');
    const status = CAMP_STATUSES.includes(b.status) ? b.status : 'planning';
    const ex = extras(b); if (ex.error) return badRequest(ex.error);
    const pp = cleanPrep(b); if (pp.error) return badRequest(pp.error);
    if (ex.registrationCampId && !s.perms.moneyWrite) return needPerm('포털 캠프 연결은 디렉터·캠프 재정 담당·관리자만 설정할 수 있어요.');
    const withPrep = !!pp.prepStart; // 준비기간을 넣었을 때만 새 칸을 쓴다(0039 전의 DB 에서도 평소 캠프 만들기는 그대로 된다)
    try {
      await env.DB.prepare(`INSERT INTO camps (id,typeId,nameKo,nameEn,startDate,endDate,status,location,notes,theme,capacity,registrationCampId,year,season,createdAt,updatedAt,createdBy${withPrep ? ',prepStart,prepEnd' : ''})
      VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?12,?13,?14,?15,?16,?10,?10,?11${withPrep ? ',?17,?18' : ''})`)
        .bind(id, type.id, nameKo, text(b.nameEn, 80), start, end, status, text(b.location, 120), text(b.notes, 1000), now, s.email, ex.theme, ex.capacity, ex.registrationCampId, ex.year, ex.season, ...(withPrep ? [pp.prepStart, pp.prepEnd] : [])).run();
    } catch (e) { if (withPrep && isMissingColumn(e)) return badRequest(NOT_MIGRATED); throw e; }
    await audit(env, s.email, 'create', 'camp', id, nameKo);
    return json({ id }, 201);
  }
  return badRequest('만들 종류(kind)가 올바르지 않습니다.');
}

/** 수정: ?id=...&kind=type|camp  (보낸 항목만 바뀐다) */
export async function onRequestPatch({ env, request }) {
  if (!env.DB) return noDb();
  const s = await campSession(request, env);
  if (!s) return needLogin();
  if (!canWrite(s.perms, 'camps')) return needPerm('수정 권한이 없습니다.');
  const url = new URL(request.url), id = url.searchParams.get('id'), kind = url.searchParams.get('kind');
  let b; try { b = await request.json(); } catch { return badRequest('요청 형식이 올바르지 않습니다.'); }
  const now = nowIso();
  if (kind === 'type') {
    const row = await env.DB.prepare('SELECT * FROM camp_types WHERE id = ?1 AND deletedAt IS NULL').bind(id).first();
    if (!row) return json({ error: '찾을 수 없습니다.' }, 404);
    const nameKo = 'nameKo' in b ? text(b.nameKo, 80) : row.nameKo;
    if (!nameKo) return badRequest('이름을 입력해주세요.');
    await env.DB.prepare('UPDATE camp_types SET nameKo=?2, nameEn=?3, description=?4, updatedAt=?5 WHERE id=?1')
      .bind(id, nameKo, 'nameEn' in b ? text(b.nameEn, 80) : row.nameEn, 'description' in b ? text(b.description, 200) : row.description, now).run();
    await audit(env, s.email, 'update', 'camp_type', id, nameKo);
    return json({ ok: true });
  }
  if (kind === 'camp') {
    const row = await env.DB.prepare('SELECT * FROM camps WHERE id = ?1 AND deletedAt IS NULL').bind(id).first();
    if (!row) return json({ error: '찾을 수 없습니다.' }, 404);
    const nameKo = 'nameKo' in b ? text(b.nameKo, 80) : row.nameKo;
    if (!nameKo) return badRequest('이름을 입력해주세요.');
    const start = 'startDate' in b ? (b.startDate ? String(b.startDate) : null) : row.startDate;
    const end = 'endDate' in b ? (b.endDate ? String(b.endDate) : null) : row.endDate;
    if ((start && !isDate(start)) || (end && !isDate(end))) return badRequest('날짜 형식이 올바르지 않습니다.');
    if (start && end && end < start) return badRequest('종료일이 시작일보다 빠릅니다.');
    const status = 'status' in b ? (CAMP_STATUSES.includes(b.status) ? b.status : row.status) : row.status;
    const ex = extras(b, row); if (ex.error) return badRequest(ex.error);
    const pp = cleanPrep(b, row); if (pp.error) return badRequest(pp.error);
    if (ex.registrationCampId !== (row.registrationCampId ?? '') && !s.perms.moneyWrite) return needPerm('포털 캠프 연결은 디렉터·캠프 재정 담당·관리자만 바꿀 수 있어요.');
    if (pp.touched) { // 준비기간은 보냈을 때만 바꾼다 (0039 가 없으면 아무것도 바뀌기 전에 여기서 멈춘다)
      try { await env.DB.prepare('UPDATE camps SET prepStart=?2, prepEnd=?3 WHERE id=?1').bind(id, pp.prepStart, pp.prepEnd).run(); }
      catch (e) { if (isMissingColumn(e)) return badRequest(NOT_MIGRATED); throw e; }
    }
    await env.DB.prepare('UPDATE camps SET nameKo=?2,nameEn=?3,startDate=?4,endDate=?5,status=?6,location=?7,notes=?8,theme=?10,capacity=?11,registrationCampId=?12,year=?13,season=?14,updatedAt=?9 WHERE id=?1')
      .bind(id, nameKo, 'nameEn' in b ? text(b.nameEn, 80) : row.nameEn, start, end, status,
        'location' in b ? text(b.location, 120) : row.location, 'notes' in b ? text(b.notes, 1000) : row.notes, now, ex.theme, ex.capacity, ex.registrationCampId, ex.year, ex.season).run();
    await audit(env, s.email, 'update', 'camp', id, nameKo);
    const { moved } = await moveTemplateDueDates(env, id, row.startDate, start, s.email); // 시작일이 바뀌면 템플릿 업무 기한도 함께 옮김
    return json({ ok: true, movedTasks: moved });
  }
  return badRequest('종류(kind)가 올바르지 않습니다.');
}

/** 삭제는 "삭제 표시"만 한다(복구 가능). ?id=...&kind=type|camp */
export async function onRequestDelete({ env, request }) {
  if (!env.DB) return noDb();
  const s = await campSession(request, env);
  if (!s) return needLogin();
  if (!canWrite(s.perms, 'camps')) return needPerm('삭제 권한이 없습니다.');
  const url = new URL(request.url), id = url.searchParams.get('id'), kind = url.searchParams.get('kind');
  const table = kind === 'type' ? 'camp_types' : kind === 'camp' ? 'camps' : '';
  if (!table) return badRequest('종류(kind)가 올바르지 않습니다.');
  if (kind === 'type') {
    const used = await env.DB.prepare('SELECT 1 AS x FROM camps WHERE typeId = ?1 AND deletedAt IS NULL LIMIT 1').bind(id).first();
    if (used) return badRequest('이 유형에 속한 캠프가 있어서 삭제할 수 없습니다. 캠프를 먼저 정리해주세요.');
  }
  const res = await env.DB.prepare(`UPDATE ${table} SET deletedAt = ?2, updatedAt = ?2 WHERE id = ?1 AND deletedAt IS NULL`).bind(id, nowIso()).run();
  if (!res.meta?.changes) return json({ error: '찾을 수 없습니다.' }, 404);
  await audit(env, s.email, 'delete', table, id);
  return json({ ok: true });
}
