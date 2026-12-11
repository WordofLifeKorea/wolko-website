/**
 * 사무실 공용 대시보드(/dashboard) — 터치 모니터에 늘 켜 두는 화면.
 * 시계 · 날씨 · 다가오는 일정(5초마다 사역 현황 · 기도제목 · 공지와 번갈아) · 주방 보조 · 차량 운행을 보여 주고, 화면에서 이름을 눌러 주방 보조와 차량 운행을 신청/취소한다.
 *
 * 로그인 없이 "전용 열쇠"로만 열린다(캠프팀 TV 화면과 같은 방식). 열쇠로 할 수 있는 일은 이 화면 보기와 주방·차량 신청/취소뿐이다.
 * 데이터는 포탈과 같은 곳(KV)에 같은 모양으로 저장하므로 포탈의 주방 보조 · 운행 스케줄 화면, 알림 문자와 그대로 이어진다.
 * 이메일 · 전화번호는 화면으로 내려보내지 않는다 — 사람은 이름과 번호표(id, 이메일을 서버 비밀값으로 섞은 값)로만 가리킨다.
 *
 * KV: board:key(전용 열쇠), board:members(평택 멤버 명단, 10분), board:events(다가오는 일정, 5분), board:log(화면에서 넣고 뺀 기록, 최근 200건), board:ministry(사역 현황 숫자, 1시간 — boardInfo.js)
 */
import { getAccount, isMasterEmail, isValidPhone, listAccounts, normalizeEmail } from './hubAccounts.js';
import { workCampus } from './campus.js';
import { pickName } from './expenses.js';
import { normalizePhone } from './phone.js';
import { loadWeather } from './weather.js';
import { upcomingEvents } from './portalDashboard.js';
import { getSettings as kitchenSettings } from './kitchenSettings.js';
import * as kitchen from './kitchenDuty.js';
import * as drive from './carDrive.js';
import { bumpBoardRev } from './boardRev.js';
import { translateEvents } from './boardTranslate.js';
import { boardMinistry, boardNotices, boardPrayers } from './boardInfo.js';

/** 화면이 이 값이 바뀐 것을 보면 스스로 새로고침한다 — 화면(public/board.js · board.css)을 고쳐 배포할 때 올린다 */
export const BOARD_VERSION = '1.3.0';
export const KEY_KV = 'board:key';
export const MEMBERS_KV = 'board:members';
export const MEMBERS_SECONDS = 600;
export const EVENTS_KV = 'board:events';
export const EVENTS_SECONDS = 300;
export const EVENT_DAYS = 30;
export const EVENT_LIMIT = 12;
export const LOG_KV = 'board:log';
export const LOG_MAX = 200;
export const KINDS = ['kitchen', 'drive'];

const KEY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
function newKey(len = 28) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let s = '';
  for (const n of bytes) s += KEY_ALPHABET[n % KEY_ALPHABET.length];
  return s;
}
/** 길이가 같을 때 시간 차이로 추측할 수 없게 비교 */
function safeEqual(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function readBoardKey(env) {
  const record = await env.CAMP_KV.get(KEY_KV, 'json');
  return record && typeof record.key === 'string' && record.key.length >= 24 ? record : null;
}
/** 열쇠를 새로 만든다 — 예전 열쇠로 열어 둔 화면은 바로 끊긴다 */
export async function issueBoardKey(env, by) {
  const record = { key: newKey(), createdAt: new Date().toISOString(), by: normalizeEmail(by) };
  await env.CAMP_KV.put(KEY_KV, JSON.stringify(record));
  return record;
}
/** 요청의 X-Board-Key 가 지금 열쇠와 같은지 */
export async function boardAuth(request, env) {
  if (!env.CAMP_KV || !env.ADMIN_PASSWORD) return false;
  const given = request.headers.get('X-Board-Key') || '';
  if (given.length < 24) return false;
  const record = await readBoardKey(env);
  return !!record && safeEqual(given, record.key);
}

/** 번호표 — 이메일을 서버 비밀값으로 섞은 16자. 화면에는 이것만 내려간다 */
export async function memberIdOf(secret, email) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`board-member:${normalizeEmail(email)}`));
  return Array.from(new Uint8Array(sig).slice(0, 8)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** 화면에서 이름을 고를 수 있는 사람 — 승인된 평택(월코센터) 멤버. 함께 쓰는 마스터 계정(admin@wolko.org)은 사람이 아니라서 뺀다 */
export const isBoardMember = account => !!account && account.status === 'approved' && !isMasterEmail(account.email) && workCampus(account.email, account.campus) === 'wolko';

/** 평택 멤버 명단 [{ id, email, name }] — 계정 목록 훑기(KV list)를 아끼려고 10분 동안 담아 둔다 */
export async function boardMembers(env, { fresh = false } = {}) {
  if (!fresh) {
    const cached = await env.CAMP_KV.get(MEMBERS_KV, 'json');
    if (Array.isArray(cached?.list)) return cached.list;
  }
  const accounts = await listAccounts(env);
  const list = [];
  for (const a of accounts.filter(isBoardMember)) {
    const email = normalizeEmail(a.email);
    list.push({ id: await memberIdOf(env.ADMIN_PASSWORD, email), email, name: pickName(email, a.name) });
  }
  list.sort((x, y) => x.name.localeCompare(y.name, 'ko'));
  await env.CAMP_KV.put(MEMBERS_KV, JSON.stringify({ list }), { expirationTtl: MEMBERS_SECONDS });
  return list;
}

/** 응답 뒤에 받은 번역을 담아 둔 일정(board:events)에 붙이고 도장을 올린다 — 화면이 15초 안에 다시 읽어 번역을 보여 준다 */
export async function refreshCachedEvents(env, today, withTranslations) {
  const latest = await env.CAMP_KV.get(EVENTS_KV, 'json');
  if (!latest || latest.today !== today || !Array.isArray(latest.events)) return false;
  await env.CAMP_KV.put(EVENTS_KV, JSON.stringify({ today, events: withTranslations(latest.events) }), { expirationTtl: EVENTS_SECONDS });
  await bumpBoardRev(env);
  return true;
}

/** 다가오는 일정(30일 안, 12개까지) — 구글 캘린더를 매번 부르지 않게 5분 동안 담아 둔다. 캘린더가 연결되지 않았거나 못 읽으면 null */
export async function boardEvents(env, today, now = Date.now(), { defer } = {}) {
  const cached = await env.CAMP_KV.get(EVENTS_KV, 'json');
  if (cached && cached.today === today && Array.isArray(cached.events)) return cached.events;
  let events = null;
  try { events = await upcomingEvents(env, today, EVENT_LIMIT, 'wolko', EVENT_DAYS); }
  catch (error) { console.error('board events failed:', error?.message || error); }
  // 제목 · 장소를 한↔영으로 옮겨 붙인다(글마다 한 번만 번역해 담아 둔다 — boardTranslate.js). 번역이 안 돼도 일정은 원문으로 나온다.
  // defer(waitUntil)가 있으면 새 번역을 기다리지 않는다 — 응답 뒤에 받아서 담아 둔 일정을 고치고 도장을 올려 화면이 곧 다시 읽게 한다
  const onAdded = withTranslations => refreshCachedEvents(env, today, withTranslations);
  if (events) events = await translateEvents(env, events, now, { defer, onAdded });
  if (events) await env.CAMP_KV.put(EVENTS_KV, JSON.stringify({ today, events }), { expirationTtl: EVENTS_SECONDS });
  return events;
}

const settle = async job => { try { return await job(); } catch (error) { console.error('board part failed:', error?.message || error); return null; } };

/**
 * 화면 데이터 한 벌. 날씨·일정·명단은 따로 읽어서 하나가 실패해도 나머지는 그대로 나온다.
 *   days: 지금부터 보여 줄 두 주(월~일 × 2). 새 주는 일요일에 올라온다(포탈의 주방·차량 화면과 같은 규칙).
 *   kitchen.cells / drive.cells: 열려 있거나 신청이 있는 칸만 담는다 — 없는 칸은 닫힌 빈 칸이다.
 */
export async function buildBoard(env, now = Date.now(), { fetchImpl, defer, request } = {}) {
  const today = drive.todayKst(now);
  const days = drive.rollingWindow(today, today).days;
  const starts = drive.periodStartsOf(days);
  const driveKeys = days.flatMap(date => drive.SLOTS.map(slot => [date, slot]));
  const merge = lists => Object.assign({}, ...lists.map(m => m || {}));
  const idCache = new Map();
  const idOf = async email => {
    const e = normalizeEmail(email);
    if (!idCache.has(e)) idCache.set(e, await memberIdOf(env.ADMIN_PASSWORD, e));
    return idCache.get(e);
  };

  const [kDays, kClosedLists, kCapLists, kSet, dValues, dClosedLists, weather, events, members, ministry, notices, prayers] = await Promise.all([
    Promise.all(days.map(date => kitchen.readDay(env, date))),
    Promise.all(starts.map(start => env.CAMP_KV.get(kitchen.closedKey(start), 'json'))),
    Promise.all(starts.map(start => env.CAMP_KV.get(kitchen.capacityKey(start), 'json'))),
    kitchenSettings(env),
    Promise.all(driveKeys.map(([d, s]) => env.CAMP_KV.get(drive.slotKey(d, s), 'json'))),
    Promise.all(starts.map(start => env.CAMP_KV.get(drive.closedKey(start), 'json'))),
    settle(() => loadWeather(env, fetchImpl ? { fetchImpl } : {})),
    settle(() => boardEvents(env, today, now, { defer })),
    settle(() => boardMembers(env)),
    request ? settle(() => boardMinistry(env, request, now, { defer })) : null,   // 돌아가는 칸: 사역 현황 · 공지 · 기도제목 (boardInfo.js)
    settle(() => boardNotices(env, today)),
    settle(() => boardPrayers(env, now)),
  ]);

  const kClosed = merge(kClosedLists), kCap = merge(kCapLists), dClosed = merge(dClosedLists);
  const kitchenCells = {};
  for (let i = 0; i < days.length; i++) {
    for (const slot of kitchen.SLOTS) {
      const records = kDays[i][slot] || [];
      const closed = kitchen.isSlotClosed(kClosed, days[i], slot, records.length > 0);
      if (closed && !records.length) continue;
      const people = [];
      for (const p of records) people.push({ id: await idOf(p.email), name: kitchen.shownName(p) });
      kitchenCells[`${days[i]}:${slot}`] = { people, cap: kitchen.capacityOf(kCap, days[i], slot, kitchen.defaultCapacityOf(slot, kSet)), closed };
    }
  }
  const driveCells = {};
  for (let i = 0; i < driveKeys.length; i++) {
    const [date, slot] = driveKeys[i];
    const record = dValues[i];
    const closed = drive.isSlotClosed(dClosed, date, slot, !!record);
    if (closed && !record) continue;
    driveCells[`${date}:${slot}`] = { person: record ? { id: await idOf(record.email), name: drive.shownName(record) } : null, closed };
  }

  return {
    version: BOARD_VERSION, now: new Date(now).toISOString(), today, days,
    kitchen: { meals: kSet.meals, cells: kitchenCells },
    drive: { cells: driveCells },
    weather: weather || null,
    events: events || null,
    members: (members || []).map(m => ({ id: m.id, name: m.name })),
    info: { ministry: ministry || null, notices: notices || null, prayers: prayers || null },
  };
}

/** 화면에 올릴 날 — 그 주(days) 가운데 열린 칸이나 신청이 하나라도 있는 날. 화면(public/board.js)도 같은 규칙을 쓴다 */
export function visibleDays(board, days) {
  const has = date => Object.keys(board.kitchen.cells).some(k => k.startsWith(date + ':')) || Object.entries(board.drive.cells).some(([k, c]) => k.startsWith(date + ':') && (!c.closed || c.person));
  return days.filter(has);
}

async function appendLog(env, entry) {
  try {
    const list = (await env.CAMP_KV.get(LOG_KV, 'json')) || [];
    const next = [{ at: new Date().toISOString(), ...entry }, ...(Array.isArray(list) ? list : [])].slice(0, LOG_MAX);
    await env.CAMP_KV.put(LOG_KV, JSON.stringify(next));
  } catch (error) { console.error('board log failed:', error?.message || error); }
}
export async function readBoardLog(env, limit = 30) {
  const list = await env.CAMP_KV.get(LOG_KV, 'json');
  return Array.isArray(list) ? list.slice(0, limit) : [];
}

const bad = (code, error, status = 409, extra = {}) => ({ status, body: { error, code, ...extra } });

/** 번호표 → 지금도 승인된 평택 멤버인 계정. 명단이 오래됐을 수 있으니 못 찾으면 한 번 새로 읽는다 */
async function resolveMember(env, id) {
  const wanted = String(id || '');
  if (!/^[0-9a-f]{16}$/.test(wanted)) return null;
  let entry = (await boardMembers(env)).find(m => m.id === wanted);
  if (!entry) entry = (await boardMembers(env, { fresh: true })).find(m => m.id === wanted);
  if (!entry) return null;
  const account = await getAccount(env, entry.email);
  return isBoardMember(account) ? { email: entry.email, name: pickName(entry.email, account.name), account } : null;
}

/** 날짜·칸 확인 — 화면에 보이는 두 주 안의 오늘 이후 날짜만 */
function checkTarget(kind, date, slot, today) {
  if (!KINDS.includes(kind)) return bad('input', '주방 보조인지 차량 운행인지 확인해 주세요.', 400);
  const slots = kind === 'kitchen' ? kitchen.SLOTS : drive.SLOTS;
  if (drive.parseDate(date) === null || !slots.includes(slot)) return bad('input', '날짜와 칸을 확인해 주세요.', 400);
  if (date < today) return bad('past', '지난 날짜는 바꿀 수 없습니다.');
  if (!drive.rollingWindow(today, today).days.includes(date)) return bad('range', '화면에 보이는 두 주 안에서만 신청할 수 있습니다.');
  return null;
}

/** 화면에서 이름을 눌러 신청 — { kind: 'kitchen' | 'drive', date, slot, member(번호표) } */
export async function boardSignUp(env, input, now = Date.now()) {
  const kind = String(input?.kind || ''), date = String(input?.date || ''), slot = String(input?.slot || '');
  const today = drive.todayKst(now);
  const wrong = checkTarget(kind, date, slot, today);
  if (wrong) return wrong;
  const member = await resolveMember(env, input?.member);
  if (!member) return bad('member', '평택센터 멤버 목록에 없는 이름입니다.', 404);
  const phone = normalizePhone(member.account.phone || '');
  const record = { email: member.email, name: member.name, phone: isValidPhone(phone) ? phone : '', at: new Date(now).toISOString(), via: 'board' };
  const period = drive.periodFor(date).start;

  if (kind === 'kitchen') {
    const [day, closedMap, capMap, settings] = await Promise.all([kitchen.readDay(env, date), env.CAMP_KV.get(kitchen.closedKey(period), 'json'), env.CAMP_KV.get(kitchen.capacityKey(period), 'json'), kitchenSettings(env)]);
    const people = day[slot] || [];
    if (kitchen.isSlotClosed(closedMap, date, slot, people.length > 0)) return bad('closed', '닫힌 칸입니다.');
    if (people.some(p => p.email === member.email)) return bad('dup', '이미 신청한 칸입니다.');
    if (people.length >= kitchen.capacityOf(capMap, date, slot, kitchen.defaultCapacityOf(slot, settings))) return bad('full', '정원이 찼습니다.');
    day[slot] = [...people, record];
    await kitchen.writeDay(env, date, day);   // writeDay 가 도장을 올린다
    // 동시에 눌렀다면 나중에 쓴 쪽이 이긴다 — 다시 읽어 없으면 알려 준다
    const check = (await kitchen.readDay(env, date))[slot] || [];
    if (!check.some(p => p.email === member.email)) return bad('race', '다른 분이 먼저 신청해서 처리되지 못했어요. 다시 눌러 주세요.');
  } else {
    const closedMap = (await env.CAMP_KV.get(drive.closedKey(period), 'json')) || {};
    const key = drive.slotKey(date, slot);
    const existing = await env.CAMP_KV.get(key, 'json');
    if (existing) return existing.email === member.email ? bad('dup', '이미 신청한 칸입니다.') : bad('taken', `${drive.shownName(existing)} 님이 먼저 신청했습니다.`, 409, { name: drive.shownName(existing) });
    if (drive.isSlotClosed(closedMap, date, slot)) return bad('closed', '닫힌 칸입니다.');
    await env.CAMP_KV.put(key, JSON.stringify({ date, slot, ...record }), { expirationTtl: 60 * 60 * 24 * 120 });
    await bumpBoardRev(env);
    const check = await env.CAMP_KV.get(key, 'json');
    if (check && check.email !== member.email) return bad('taken', `${drive.shownName(check)} 님이 먼저 신청했습니다.`, 409, { name: drive.shownName(check) });
  }
  await appendLog(env, { act: 'add', kind, date, slot, name: member.name });
  return { status: 201, body: { ok: true, name: member.name, noPhone: !record.phone } };
}

/** 화면에서 이름을 눌러 취소 — 그 칸에 있는 그 사람(번호표)만 뺀다. 이미 없으면 그대로 성공 */
export async function boardCancel(env, input, now = Date.now()) {
  const kind = String(input?.kind || ''), date = String(input?.date || ''), slot = String(input?.slot || ''), wanted = String(input?.member || '');
  const today = drive.todayKst(now);
  const wrong = checkTarget(kind, date, slot, today);
  if (wrong) return wrong;
  const matches = async record => !!record?.email && (await memberIdOf(env.ADMIN_PASSWORD, record.email)) === wanted;
  let removed = null;
  if (kind === 'kitchen') {
    const day = await kitchen.readDay(env, date);
    const people = day[slot] || [];
    for (const p of people) if (await matches(p)) removed = p;
    if (removed) { day[slot] = people.filter(p => p !== removed); await kitchen.writeDay(env, date, day); }
  } else {
    const key = drive.slotKey(date, slot);
    const existing = await env.CAMP_KV.get(key, 'json');
    if (await matches(existing)) { removed = existing; await env.CAMP_KV.delete(key); await bumpBoardRev(env); }
  }
  if (removed) await appendLog(env, { act: 'remove', kind, date, slot, name: drive.shownName(removed) });
  return { status: 200, body: { ok: true, removed: removed ? drive.shownName(removed) : null } };
}
