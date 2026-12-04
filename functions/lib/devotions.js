/**
 * 디보션 · 스태프 모임 기록 — 포탈에 로그인한 스태프는 누구나 모임 기록(디보션 + 광고 · 기도제목, 한국어 · 영어)을 올리고, 자기가 올린 것만 고치고 지운다.
 * 화면에는 올린 사람을 보여 주지 않는다(녹음을 정리해 올리는 사람이 한 명이라). 이름은 고치기 권한 확인용 표식(owner)과 함께 저장만 한다.
 * 녹음을 받아 정리한 기록(devotionArchive.js)은 코드에 들어 있어 화면에서 고칠 수 없고, 스태프가 올린 글과 날짜순으로 함께 보인다.
 * KV: portal:devotions (배열, 최대 200개 — 넘으면 가장 오래된 것부터 정리). 목록을 한 번에 읽고 쓰므로 글 길이와 개수를 작게 둔다(가득 차도 약 2MB). 올린 사람은 서버 비밀값으로 만든 표식(owner)으로만 저장한다.
 */
import { anonHex } from './gospelStats.js';
import { DEVOTION_ARCHIVE } from './devotionArchive.js';

export const DEVOTIONS_KEY = 'portal:devotions';
export const MAX_DEVOTIONS = 200;
export const DAILY_LIMIT = 5;
export const MIN_DATE = '2000-01-01';   // 0202-12-02 같은 잘못 친 날짜를 막는다
export const LIMITS = { title: 80, speaker: 40, verseRef: 60, verseText: 400, body: 5000, notes: 5000 };

const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
// 줄 앞 들여쓰기(목록의 하위 줄)는 남기고, 줄 안의 겹친 빈칸과 줄 끝 빈칸만 줄인다
// 탭 · 전각 빈칸은 빈칸 둘, 웹에서 복사한 줄바꿈 없는 빈칸(\u00a0)은 빈칸 하나, 들여쓰기는 16칸까지
const cleanLine = line => {
  const lead = /^[ \t\u00a0\u3000]*/.exec(line)[0], rest = line.slice(lead.length).replace(/[ \t\u00a0\u3000]+/g, ' ').trim();
  return rest ? lead.replace(/[\t\u3000]/g, '  ').replace(/\u00a0/g, ' ').slice(0, 16) + rest : '';
};
const cleanBlock = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').split('\n').map(cleanLine).join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '').slice(0, max);
const kstDay = ms => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
export const devotionOwner = (env, email) => anonHex(env, 'devotion-owner', String(email || '').trim().toLowerCase(), 16);
const nameOf = session => clean(session?.name, 40) || String(session?.email || '').split('@')[0];

/** 저장된 목록 — 배열이 아니면 빈 목록 */
export async function readDevotions(env) {
  const list = await env.CAMP_KV.get(DEVOTIONS_KEY, 'json');
  return (Array.isArray(list) ? list : []).filter(d => d && d.id && d.date);
}

const TEXT_FIELDS = src => ({
  title: clean(src?.title, LIMITS.title),
  speaker: clean(src?.speaker, LIMITS.speaker),
  verseRef: clean(src?.verseRef, LIMITS.verseRef),
  verseText: cleanBlock(src?.verseText, LIMITS.verseText),
  body: cleanBlock(src?.body, LIMITS.body),
  notes: cleanBlock(src?.notes, LIMITS.notes),
});

/** 올리기 · 고치기 입력 — 날짜(모임 날짜)와 디보션 내용이나 광고 · 기도제목 중 하나는 있어야 한다(한국어나 영어 어느 쪽이든).
 *  en: 같은 칸의 영어판(선택) — 화면 언어를 영어로 바꾸면 이쪽이 보인다 */
export function parseDevotionInput(body, today) {
  const date = String(body?.date ?? '').trim() || today;
  if (!isDate(date) || date < MIN_DATE) return { error: '모임 날짜를 확인해 주세요.' };
  if (date > today) return { error: '앞으로 올 날짜의 모임은 올릴 수 없어요.' };
  const ko = TEXT_FIELDS(body), en = TEXT_FIELDS(body?.en);
  const hasEn = Object.values(en).some(Boolean);
  if (!ko.body && !ko.notes && !en.body && !en.notes) return { error: '디보션 내용이나 광고 · 기도제목을 적어 주세요.' };
  return { value: { date, ...ko, ...(hasEn ? { en } : { en: null }) } };
}

/** 화면에 보낼 모양 — 올린 사람 표식은 내보내지 않고 "내 것인지"만 */
export function viewPost(d, owner) {
  const mine = !!owner && d.owner === owner;
  return {
    kind: 'post', id: d.id, date: d.date, title: d.title || '', speaker: d.speaker || '', verseRef: d.verseRef || '', verseText: d.verseText || '',
    body: d.body || '', notes: d.notes || '', en: d.en || null, createdAt: d.createdAt, editedAt: d.editedAt || '', mine, canEdit: mine, canDelete: mine,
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

export async function addDevotion(env, session, body, now = Date.now()) {
  const parsed = parseDevotionInput(body, kstDay(now));
  if (parsed.error) return { error: parsed.error, status: 400 };
  const owner = await devotionOwner(env, session.email);
  const list = await readDevotions(env);
  const todays = list.filter(d => d.owner === owner && kstDay(Date.parse(d.createdAt)) === kstDay(now)).length;
  if (todays >= DAILY_LIMIT) return { error: `모임 기록은 하루에 ${DAILY_LIMIT}개까지 올릴 수 있어요.`, status: 429 };
  const { en, ...ko } = parsed.value;
  const item = { id: crypto.randomUUID(), ...ko, ...(en ? { en } : {}), name: nameOf(session), owner, createdAt: new Date(now).toISOString() };
  await env.CAMP_KV.put(DEVOTIONS_KEY, JSON.stringify([item, ...list].slice(0, MAX_DEVOTIONS)));
  return { item };
}

/** 올린 사람 본인만 고친다 */
export async function editDevotion(env, session, id, body, now = Date.now()) {
  const parsed = parseDevotionInput(body, kstDay(now));
  if (parsed.error) return { error: parsed.error, status: 400 };
  const owner = await devotionOwner(env, session.email);
  const list = await readDevotions(env);
  const item = list.find(d => d.id === id);
  if (!item) return { error: '모임 기록을 찾을 수 없어요.', status: 404 };
  if (item.owner !== owner) return { error: '내가 올린 기록만 고칠 수 있어요.', status: 403 };
  Object.assign(item, parsed.value, { name: nameOf(session), editedAt: kstDay(now) });
  if (!item.en) delete item.en;
  await env.CAMP_KV.put(DEVOTIONS_KEY, JSON.stringify(list));
  return { ok: true };
}

/** 올린 사람 본인만 지운다 */
export async function removeDevotion(env, session, id) {
  const owner = await devotionOwner(env, session.email);
  const list = await readDevotions(env);
  const item = list.find(d => d.id === id);
  if (!item) return { error: '모임 기록을 찾을 수 없어요.', status: 404 };
  if (item.owner !== owner) return { error: '내가 올린 기록만 지울 수 있어요.', status: 403 };
  await env.CAMP_KV.put(DEVOTIONS_KEY, JSON.stringify(list.filter(d => d.id !== id)));
  return { ok: true };
}
