/**
 * 디보션 · 스태프 모임 기록 — 포탈에 로그인한 스태프는 누구나 모임 기록(디보션 + 광고 · 기도제목, 한국어 · 영어)을 올리고, 자기가 올린 것만 고치고 지운다.
 * 화면에는 올린 사람을 보여 주지 않는다(녹음을 정리해 올리는 사람이 한 명이라). 이름은 고치기 권한 확인용 표식(owner)과 함께 저장만 한다.
 * 녹음을 받아 정리한 기록(devotionArchive.js)은 코드에 들어 있어 화면에서 고칠 수 없고, 스태프가 올린 글과 날짜순으로 함께 보인다.
 * 저장할 때 한/영 한쪽만 고친 칸은 다른 쪽을 자동 번역하고(devotionTranslate.js), 광고 · 기도제목을 첫 화면 공지 · 기도제목에 반영한다(meetingSync.js).
 * KV: portal:devotions (배열, 최대 200개 — 넘으면 가장 오래된 것부터 정리). 목록을 한 번에 읽고 쓰므로 글 길이와 개수를 작게 둔다(가득 차도 약 2MB). 올린 사람은 서버 비밀값으로 만든 표식(owner)으로만 저장한다.
 */
import { anonHex } from './gospelStats.js';
import { DEVOTION_ARCHIVE } from './devotionArchive.js';
import { applyAutoTranslation, TR_FIELDS } from './devotionTranslate.js';
import { syncMeeting, syncMeetings, unsyncMeeting, needsBackfill, SYNC_VERSION } from './meetingSync.js';
import { canPostNotices, NOTICE_POSTER_EMAILS } from './portalDashboard.js';
import { campusOf } from './campus.js';
import { listAccounts, effectiveRole, MASTER_EMAILS, MASTER_EQUIVALENT_EMAILS, ADMIN_EMAILS } from './hubAccounts.js';

export const DEVOTIONS_KEY = 'portal:devotions';
export const MAX_DEVOTIONS = 200;
export const DAILY_LIMIT = 5;
export const MIN_DATE = '2000-01-01';   // 0202-12-02 같은 잘못 친 날짜를 막는다
export const LIMITS = { title: 80, speaker: 40, verseRef: 60, verseText: 400, body: 5000, notes: 5000, meeting: 6000 };   // meeting: 미팅 기록(캘린더 미팅 같은 회의 — 첫 화면에는 반영하지 않는다)

const clean = (v, max) => String(v ?? '').replace(/\u2060/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
// 줄 앞 들여쓰기(목록의 하위 줄)는 남기고, 줄 안의 겹친 빈칸과 줄 끝 빈칸만 줄인다
// 탭 · 전각 빈칸은 빈칸 둘, 웹에서 복사한 줄바꿈 없는 빈칸(\u00a0)은 빈칸 하나, 들여쓰기는 16칸까지
const cleanLine = line => {
  const lead = /^[ \t\u00a0\u3000]*/.exec(line)[0], rest = line.slice(lead.length).replace(/[ \t\u00a0\u3000]+/g, ' ').trim();
  return rest ? lead.replace(/[\t\u3000]/g, '  ').replace(/\u00a0/g, ' ').slice(0, 16) + rest : '';
};
const cleanBlock = (v, max) => String(v ?? '').replace(/\u2060/g, '')   // 화면에서 복사해 온 줄 바꿈 금지 문자는 빼고 저장
  .replace(/\r\n?/g, '\n').split('\n').map(cleanLine).join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '').slice(0, max);
const kstDay = ms => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
export const devotionOwner = (env, email) => anonHex(env, 'devotion-owner', String(email || '').trim().toLowerCase(), 16);
const nameOf = session => clean(session?.name, 40) || String(session?.email || '').split('@')[0];

/** 저장된 목록 — 배열이 아니면 빈 목록 */
export async function readDevotions(env) {
  const list = await env.CAMP_KV.get(DEVOTIONS_KEY, 'json');
  return (Array.isArray(list) ? list : []).filter(d => d && d.id && d.date);
}

/** 칸 하나를 사람이 쓴 글과 똑같이 정리 — 자동 번역 결과도 이것으로 정리해 저장한다 */
const normalizeField = (f, v) => (['title', 'speaker', 'verseRef'].includes(f) ? clean(v, LIMITS[f]) : cleanBlock(v, LIMITS[f]));
const TR_OPTS = { normalize: normalizeField };

const TEXT_FIELDS = src => ({
  title: clean(src?.title, LIMITS.title),
  speaker: clean(src?.speaker, LIMITS.speaker),
  verseRef: clean(src?.verseRef, LIMITS.verseRef),
  verseText: cleanBlock(src?.verseText, LIMITS.verseText),
  body: cleanBlock(src?.body, LIMITS.body),
  notes: cleanBlock(src?.notes, LIMITS.notes),
  meeting: cleanBlock(src?.meeting, LIMITS.meeting),
});

/** 올리기 · 고치기 입력 — 날짜(모임 날짜)와 디보션 내용 · 광고 · 기도제목 · 미팅 기록 중 하나는 있어야 한다(한국어나 영어 어느 쪽이든).
 *  en: 같은 칸의 영어판(선택) — 화면 언어를 영어로 바꾸면 이쪽이 보인다 */
export function parseDevotionInput(body, today) {
  const date = String(body?.date ?? '').trim() || today;
  if (!isDate(date) || date < MIN_DATE) return { error: '모임 날짜를 확인해 주세요.' };
  if (date > today) return { error: '앞으로 올 날짜의 모임은 올릴 수 없어요.' };
  const ko = TEXT_FIELDS(body), en = TEXT_FIELDS(body?.en);
  const hasEn = Object.values(en).some(Boolean);
  if (!['body', 'notes', 'meeting'].some(k => ko[k] || en[k])) return { error: '디보션 내용이나 광고 · 기도제목, 미팅 기록 중 하나를 적어 주세요.' };
  return { value: { date, ...ko, ...(hasEn ? { en } : { en: null }) } };
}

/** 화면에 보낼 모양 — 올린 사람 표식은 내보내지 않고 "내 것인지"만 */
export function viewPost(d, owner) {
  const mine = !!owner && d.owner === owner;
  return {
    kind: 'post', id: d.id, date: d.date, title: d.title || '', speaker: d.speaker || '', verseRef: d.verseRef || '', verseText: d.verseText || '',
    body: d.body || '', notes: d.notes || '', meeting: d.meeting || '', en: d.en || null, auto: d.auto || null, trPending: !!d.trPending, createdAt: d.createdAt, editedAt: d.editedAt || '', mine, canEdit: mine, canDelete: mine,
  };
}
const viewRecord = r => ({ kind: 'record', ...r, mine: false, canEdit: false, canDelete: false });

/** 정리본과 스태프 글을 모임 날짜 최신순으로(같은 날이면 정리본 먼저, 그다음 늦게 올린 것 먼저) */
export async function devotionBoard(env, session, { archive = DEVOTION_ARCHIVE } = {}) {
  const owner = session?.email ? await devotionOwner(env, session.email) : '';
  const posts = (await readDevotions(env)).map(d => viewPost(d, owner));
  const all = [...archive.map(viewRecord), ...posts].sort((a, b) =>
    String(b.date).localeCompare(String(a.date))
    || (a.kind === b.kind ? String(b.createdAt || '').localeCompare(String(a.createdAt || '')) : a.kind === 'record' ? -1 : 1));
  return { devotions: all, total: all.length };
}

export async function addDevotion(env, session, body, now = Date.now(), { fetchImpl } = {}) {
  const parsed = parseDevotionInput(body, kstDay(now));
  if (parsed.error) return { error: parsed.error, status: 400 };
  const owner = await devotionOwner(env, session.email);
  const before = await readDevotions(env);
  const todays = before.filter(d => d.owner === owner && kstDay(Date.parse(d.createdAt)) === kstDay(now)).length;
  if (todays >= DAILY_LIMIT) return { error: `모임 기록은 하루에 ${DAILY_LIMIT}개까지 올릴 수 있어요.`, status: 429 };
  const { en, ...ko } = await applyAutoTranslation(env, null, parsed.value, { fetchImpl, ...TR_OPTS });
  const item = { id: crypto.randomUUID(), ...ko, ...(en ? { en } : {}), campus: await campusOf(env, session), name: nameOf(session), owner, createdAt: new Date(now).toISOString() };
  // 번역은 길게는 수십 초 걸린다 — 그사이 다른 사람이 올리거나 고친 것을 덮지 않게 저장 직전에 목록을 다시 읽는다
  const next = [item, ...(await readDevotions(env))].slice(0, MAX_DEVOTIONS);
  const sync = await syncBeforeSave(env, session, item, next, now);
  await env.CAMP_KV.put(DEVOTIONS_KEY, JSON.stringify(next));
  return { item, sync };
}

/** 저장할 기록을 첫 화면에 반영하고, 공지판을 처음 비웠으면 그 사실(boardReplaced)을, 반영에 성공하면 지금 규칙으로 반영했다는 표시(synced)를
 *  기록에 붙인다 — 부르는 쪽이 그다음 모임 기록 목록을 한 번에 쓴다(같은 키는 1초에 한 번만 쓸 수 있어 반영 뒤 다시 쓰면 실패한다) */
async function syncBeforeSave(env, session, item, list, now) {
  const { boardReplaced, ...sync } = await syncMeeting(env, { item, list, canReplace: canPostNotices(session), byEmail: session?.email || '', now });
  if (boardReplaced) item.boardReplaced = true;
  if (!sync.error) item.synced = SYNC_VERSION;
  return sync;
}

export const BACKFILL_DONE_KEY = `portal:meeting-backfill-done-v${SYNC_VERSION}`;   // 규칙 버전마다 한 번

/** 기록을 올린 사람 찾기(owner 표식 → 계정) — 소급 반영에서 공지 권한과 소속을 알려고 쓴다. 못 찾으면 그 기록은 기도제목만 반영한다 */
async function ownersByMark(env) {
  const emails = new Set([...MASTER_EMAILS, ...MASTER_EQUIVALENT_EMAILS, ...ADMIN_EMAILS, ...NOTICE_POSTER_EMAILS]);
  for (const a of await listAccounts(env)) if (a?.email) emails.add(String(a.email).trim().toLowerCase());
  const pairs = await Promise.all([...emails].map(async email => [await devotionOwner(env, email), email]));
  return new Map(pairs);
}

/** 반영 기능이 들어가기 전에 올린 기록, 반영 규칙이 바뀌기 전에 반영했는데 바뀐 규칙에 걸리는 기록(needsBackfill)을 지금 규칙으로 한 번 다시 반영한다 — 포탈 첫 화면을 열 때 돈다.
 *  - 최근 모임부터 limit 개를 한꺼번에 반영한다(공지 · 기도제목 · 모임 기록을 각각 KV 한 번씩 쓴다).
 *  - 공지는 평소 규칙처럼 공지 권한이 있는 사람이 올린 기록만, 1주일 안의 가장 최근 모임일 때만 올리고 공지판은 비우지 않는다.
 *    소속이 저장되지 않은 옛 기록은 올린 사람 계정의 소속으로 본다. 올린 사람을 못 찾으면 기도제목만.
 *  - 새로 들어가는 기도제목은 기록을 올린 시각으로 들어가 1주일이 지난 모임은 첫 화면에 나오지 않는다. 이미 있는 기도제목은 내용만 바꾸고
 *    「함께 기도해요」와 올린 시각은 그대로 둔다.
 *  - 이미 공지판에 반영된 기록(boardReplaced)은 공지를 새로 만들지 않고, 지금 규칙으로는 공지가 아닌 소제목(감사제목 등)에서 나온 공지만 뺀다.
 *  - 반영한 기록에는 synced: 규칙 버전(공지를 올렸으면 boardReplaced, 소속을 찾았으면 campus 도)을 남긴다.
 *    남은 것이 없으면 끝났다는 표시(BACKFILL_DONE_KEY)를 남겨, 그 뒤로는 작은 키 하나만 읽는다. */
export async function backfillMeetingSync(env, { now = Date.now(), limit = 20 } = {}) {
  if (await env.CAMP_KV.get(BACKFILL_DONE_KEY)) return 0;
  const list = await readDevotions(env);
  const todo = list.filter(needsBackfill).sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, limit);
  if (!todo.length) { await env.CAMP_KV.put(BACKFILL_DONE_KEY, new Date(now).toISOString()); return 0; }
  const owners = await ownersByMark(env);
  const posterOf = d => owners.get(d.owner) || '';
  const campuses = new Map(), byEmail = new Map();
  for (const d of list) {
    const email = !d.campus && posterOf(d);
    if (!email) continue;
    if (!byEmail.has(email)) byEmail.set(email, await campusOf(env, { email }));
    campuses.set(d.id, byEmail.get(email));
  }
  // 「가장 최근 모임」 판단도 찾은 소속으로 — 소속을 모르는 옛 기록은 판단에서 뺀다(제주 기록이 평택 최근 모임을 가로채지 않게)
  const view = list.filter(d => d.campus || campuses.has(d.id)).map(d => (campuses.has(d.id) ? { ...d, campus: campuses.get(d.id) } : d));
  const jobs = todo.map(d => {
    const item = view.find(v => v.id === d.id) || d, email = posterOf(d);
    const known = !!(d.campus || campuses.has(d.id));
    return { item, byEmail: email, canReplace: known && !!email && canPostNotices({ email, role: effectiveRole(email) }) };
  });
  const result = await syncMeetings(env, jobs, { list: view, now, backfill: true });
  if (result.error) return 0;
  const marks = new Map(result.map(r => [r.id, { synced: SYNC_VERSION, ...(r.boardReplaced ? { boardReplaced: true } : {}) }]));
  const fresh = await readDevotions(env);   // 그사이 올리거나 고친 것을 덮지 않게 다시 읽어 표시만 더한다
  for (const d of fresh) {
    if (!marks.has(d.id)) continue;
    Object.assign(d, marks.get(d.id));
    if (!d.campus && campuses.has(d.id)) d.campus = campuses.get(d.id);
  }
  await env.CAMP_KV.put(DEVOTIONS_KEY, JSON.stringify(fresh));
  return marks.size;
}

/** 번역 결과로 기록을 바꾼다 — 결과에 없는 en · auto · trPending 은 지운다 */
function assignTranslated(item, value) {
  Object.assign(item, value);
  for (const k of ['en', 'auto', 'trPending']) if (value[k] == null) delete item[k];
  delete item.trTry;
}

/** 올린 사람 본인만 고친다 */
export async function editDevotion(env, session, id, body, now = Date.now(), { fetchImpl } = {}) {
  const parsed = parseDevotionInput(body, kstDay(now));
  if (parsed.error) return { error: parsed.error, status: 400 };
  const owner = await devotionOwner(env, session.email);
  const prev = (await readDevotions(env)).find(d => d.id === id);
  if (!prev) return { error: '모임 기록을 찾을 수 없어요.', status: 404 };
  if (prev.owner !== owner) return { error: '내가 올린 기록만 고칠 수 있어요.', status: 403 };
  const translated = await applyAutoTranslation(env, prev, parsed.value, { fetchImpl, ...TR_OPTS });
  // 번역하는 사이 바뀐 다른 기록을 덮지 않게 저장 직전에 다시 읽어 이 기록만 바꾼다
  const list = await readDevotions(env);
  const item = list.find(d => d.id === id);
  if (!item) return { error: '모임 기록을 찾을 수 없어요.', status: 404 };
  assignTranslated(item, translated);
  Object.assign(item, { name: nameOf(session), editedAt: kstDay(now) });
  if (!item.campus) item.campus = await campusOf(env, session);   // 기능이 들어가기 전에 올린 기록
  const sync = await syncBeforeSave(env, session, item, list, now);
  await env.CAMP_KV.put(DEVOTIONS_KEY, JSON.stringify(list));
  return { ok: true, sync };
}

/** 올린 사람 본인만 지운다 */
export async function removeDevotion(env, session, id) {
  const owner = await devotionOwner(env, session.email);
  const list = await readDevotions(env);
  const item = list.find(d => d.id === id);
  if (!item) return { error: '모임 기록을 찾을 수 없어요.', status: 404 };
  if (item.owner !== owner) return { error: '내가 올린 기록만 지울 수 있어요.', status: 403 };
  await env.CAMP_KV.put(DEVOTIONS_KEY, JSON.stringify(list.filter(d => d.id !== id)));
  return { ok: true, sync: await unsyncMeeting(env, id) };
}

/** 번역하지 못한 칸(trPending)을 뒤에서 다시 번역한다 — 모임 기록 페이지를 열 때 waitUntil 로 돈다. 실패하면 10분 뒤에 다시.
 *  채운 기록은 첫 화면도 다시 맞춘다. 올린 사람 세션이 없으므로 공지판을 새로 비우지는 않는다(이미 반영된 기록의 공지만 다시 맞춘다). */
export async function retryPendingDevotions(env, { now = Date.now(), fetchImpl, limit = 2 } = {}) {
  const todo = (await readDevotions(env)).filter(d => d.trPending && !(d.trTry && now - d.trTry < 600000)).slice(0, limit);
  if (!todo.length) return 0;
  const snap = d => JSON.stringify([d.editedAt, ...TR_FIELDS.map(f => d[f]), d.en || null]);
  const results = [];
  for (const d of todo) results.push({ id: d.id, snap: snap(d), pending: JSON.stringify(d.trPending), out: await applyAutoTranslation(env, d, d, { fetchImpl, ...TR_OPTS }) });
  // 번역하는 사이 바뀐 것을 덮지 않게 다시 읽어, 그동안 고쳐지지 않은 기록에만 넣는다
  const list = await readDevotions(env), filled = [];
  for (const r of results) {
    const cur = list.find(d => d.id === r.id);
    if (!cur || snap(cur) !== r.snap) continue;
    // 번역 칸만 넣는다 — 날짜 · 이름처럼 그사이 바뀌었을 수 있는 다른 칸은 다시 읽은 값 그대로
    assignTranslated(cur, { ...Object.fromEntries(TR_FIELDS.map(f => [f, r.out[f]])), en: r.out.en, auto: r.out.auto, trPending: r.out.trPending });
    if (!cur.trPending || JSON.stringify(cur.trPending) !== r.pending) filled.push(cur);
    if (cur.trPending) cur.trTry = now;
  }
  await env.CAMP_KV.put(DEVOTIONS_KEY, JSON.stringify(list));
  if (filled.length) await syncMeetings(env, filled.map(item => ({ item, canReplace: false })), { list, now });   // 공지 · 기도제목은 각각 한 번에 쓴다(같은 키는 1초에 한 번)
  return filled.length;
}
