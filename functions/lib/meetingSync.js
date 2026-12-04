/**
 * 모임 기록 → 포탈 첫 화면 공지 · 기도제목 반영 (devotions.js 의 올리기 · 고치기 · 지우기 뒤에 부른다)
 *  - 공지: 광고 구역의 소제목 하나 = 공지 하나. 공지 권한이 있는 사람이 올리거나 고친 기록이 같은 소속에서 광고 구역 있는
 *    가장 최근 모임(같은 날 포함)일 때, 그 소속 + 전체(all) 공지 가운데 고정되지 않은 것을 지우고 새 공지로 바꾼다.
 *    공지판 비우기는 그 기록이 처음 반영될 때 한 번(boardReplaced). 그 뒤 고치기 · 뒤에서 도는 재번역은 그 기록에서 나온 공지만 다시 맞춘다.
 *  - 기도제목: 모임 하나에 하나(기도 · 감사제목 구역 항목을 「- 항목」 줄로, 감사제목이 섞이면 구역마다 소제목 줄). 누가 올렸든, 지난 모임이든 더한다. 고치면 제목 · 내용 · 번역만 바꾸고
 *    「함께 기도해요」(prayedBy)와 올린 시각은 그대로. 올린 사람 표식(owner)이 없어 첫 화면에서는 고치거나 지울 수 없다.
 *  - 공지 · 기도제목은 각각 KV 한 번에 쓴다(반쯤 지워진 상태가 남지 않게). 실패해도 던지지 않고 error 를 돌려준다(모임 기록 저장은 그대로).
 *  - 영어판(사람이 쓴 것이든 모임 기록 쪽에서 번역된 것이든)은 같은 순번의 소제목 · 항목을 tr 로 넣고 human 표식을 단다(첫 화면에 「자동 번역」 표시 없음).
 *    구역이 공지인지 기도제목인지는 원문 소제목으로 정하고, 구역 수가 같으면 번역판도 순서대로 원문을 따른다.
 *  - 반영 기능 전에 올린 기록, 규칙이 바뀌기 전에 반영한 기록은 포탈 첫 화면을 열 때 한 번 다시 반영한다(SYNC_VERSION, devotions.js 의 backfillMeetingSync).
 */
import { hasNoticeZone, noticesFromNotes, prayerTextFromNotes, meetingPrayerTitle, splitSections, sectionKinds, prayerHeads, PRAYER_HEADING } from './meetingNotes.js';
import { NOTICES_KEY, MAX_NOTICES, noticeAudience } from './portalDashboard.js';
import { PRAYERS_KEY, MAX_PRAYERS, MEETING_NAME_EN, readPrayers } from './prayers.js';
import { currentWeekStart, todayKst } from './carDrive.js';
import { normalizeCampus } from './campus.js';

export const MEETING_NAME = { ko: '스태프 모임', en: MEETING_NAME_EN };
const SYNC_ERROR = '첫 화면 반영에 실패했어요.';
const fromItem = (x, id) => x?.source?.devotionId === id;
/** 사람이 고정하거나 손으로 고친 공지 — 모임 기록을 고치거나 지워도 그대로 둔다 */
const touched = n => !!(n?.pinned || n?.editedAt);

/** 원문 언어 — 한국어 광고 · 기도제목 칸에 글이 있으면 한국어, 아니면 영어 */
export function meetingBase(item) {
  const ko = String(item?.notes || '').trim(), en = String(item?.en?.notes || '').trim();
  if (en && item?.auto?.ko?.includes('notes')) return { lang: 'en', notes: en, otherNotes: ko };   // 영어로 쓰고 한국어를 자동 번역한 기록
  return ko ? { lang: 'ko', notes: ko, otherNotes: en } : { lang: 'en', notes: en, otherNotes: '' };
}

/** 같은 소속 · 광고 구역 있는 스태프 기록 가운데 가장 최근 모임인가(같은 날이면 최근으로 본다) */
export function isLatestMeeting(list, item) {
  if (!hasNoticeZone(meetingBase(item).notes)) return false;
  const campus = normalizeCampus(item.campus);
  const latest = list.filter(d => normalizeCampus(d.campus) === campus && hasNoticeZone(meetingBase(d).notes))
    .reduce((m, d) => (String(d.date) > m ? String(d.date) : m), '');
  return latest <= String(item.date);
}

/** 이 기록에서 나올 공지들 */
export function buildMeetingNotices(item, { now = Date.now(), byEmail = '' } = {}) {
  const base = meetingBase(item), other = base.lang === 'ko' ? 'en' : 'ko';
  const trs = base.otherNotes ? noticesFromNotes(base.otherNotes, other, sectionKinds(base.notes, base.lang)) : [];
  const weekStart = currentWeekStart(todayKst(now)), createdAt = new Date(now).toISOString();
  return noticesFromNotes(base.notes, base.lang).map((n, i) => ({
    id: crypto.randomUUID(), title: n.title, body: n.body, weekStart, dueDate: '', pinned: false, campus: normalizeCampus(item.campus),
    ...(trs[i] ? { tr: { lang: other, title: trs[i].title, text: trs[i].body, human: true } } : {}),
    createdAt, by: MEETING_NAME.ko, byEmail: String(byEmail || '').trim().toLowerCase(), source: { devotionId: item.id, heading: n.title },   // heading: 손으로 제목을 바꿔도 어느 소제목에서 왔는지
  }));
}

/** 새 공지 목록 — replaceBoard 면 그 소속 + all 의 고정 안 된 공지도 뺀다. 이 기록에서 나온 옛 공지는 언제나 뺀다 */
export function nextNotices(notices, item, { replaceBoard, fresh }) {
  const campus = normalizeCampus(item.campus);
  const keep = notices.filter(n => {
    if (fromItem(n, item.id)) return touched(n);
    if (!replaceBoard || n.pinned) return true;
    const a = noticeAudience(n);
    return a !== 'all' && a !== campus;
  });
  return [...fresh, ...keep].slice(0, MAX_NOTICES);
}

/** 새 기도제목 목록과 한 일 */
export function nextPrayers(prayers, item, { now = Date.now() } = {}) {
  const base = meetingBase(item), other = base.lang === 'ko' ? 'en' : 'ko';
  const text = prayerTextFromNotes(base.notes, { lang: base.lang });
  const i = prayers.findIndex(p => fromItem(p, item.id));
  if (!text) return i < 0 ? { list: prayers, action: 'none' } : { list: prayers.filter((_, j) => j !== i), action: 'removed' };
  const trText = base.otherNotes ? prayerTextFromNotes(base.otherNotes, { lang: other, kinds: sectionKinds(base.notes, base.lang), heads: prayerHeads(base.notes, base.lang) }) : '';
  const fields = { title: meetingPrayerTitle(item.date, base.lang), text };
  const tr = trText ? { lang: other, title: meetingPrayerTitle(item.date, other), text: trText, human: true } : null;
  if (i >= 0) {
    const p = { ...prayers[i], ...fields };
    if (tr) p.tr = tr; else delete p.tr;
    delete p.trTry;
    return { list: prayers.map((x, j) => (j === i ? p : x)), action: 'updated' };
  }
  const p = { id: crypto.randomUUID(), ...fields, ...(tr ? { tr } : {}), name: MEETING_NAME.ko, createdAt: new Date(now).toISOString(), prayedBy: [], source: { devotionId: item.id } };
  return { list: [p, ...prayers].slice(0, MAX_PRAYERS), action: 'added' };
}

const BACKFILL_DAYS = 7;   // 소급 반영으로 공지를 올리는 건 1주일 안의 모임만
const daysAgo = (date, now) => (Date.parse(todayKst(now) + 'T00:00:00Z') - Date.parse(String(date) + 'T00:00:00Z')) / 86400000;

/** 반영 기능(2026-12-04 정오 KST)이 들어간 때 — 그 전에 올린 기록은 첫 화면을 열 때 한 번 소급 반영한다(devotions.js 의 backfillMeetingSync) */
export const SYNC_SINCE = '2026-12-04T03:00:00Z';
/** 반영 규칙 버전 — 규칙을 바꾸면 이 숫자를 올린다. 저장된 기록 가운데 바뀐 규칙에 걸리는 것만 첫 화면을 열 때 한 번 다시 반영한다.
 *  1: 처음 규칙(기능 뒤에 올린 기록, 처음 소급 반영한 기록 synced: true), 2: 감사제목을 기도제목 쪽으로(2026-12-04) */
export const SYNC_VERSION = 2;
const OLD_PRAYER_HEADING = /기도|pray/i;   // 규칙 1의 기도 소제목
const syncedVersion = d => (d?.synced === true ? 1 : Number(d?.synced) || (String(d?.createdAt || '') >= SYNC_SINCE ? 1 : 0));
/** 규칙 2에서 구역 종류가 바뀌는 소제목이 있는가(감사제목 등) */
const headingsChanged = d => [d?.notes, d?.en?.notes].some(n => splitSections(n).some(s => OLD_PRAYER_HEADING.test(s.heading) !== PRAYER_HEADING.test(s.heading)));

/** 다시 반영할 기록인가 — 한 번도 반영하지 않은 옛 기록, 또는 예전 규칙으로 반영했는데 바뀐 규칙에 걸리는 기록 */
export const needsBackfill = d => { const v = syncedVersion(d); return v === 0 || (v < SYNC_VERSION && headingsChanged(d)); };

/** 기록 하나를 공지 · 기도제목 목록에 반영한 결과(KV 는 건드리지 않는다) → { notices, prayers, noticesChanged, out }
 *  backfill: 소급 반영 · 규칙이 바뀐 뒤 다시 반영
 *   - 아직 공지판에 반영하지 않은 기록: 공지 권한(canReplace)이 있는 사람이 올린 1주일 안의 가장 최근 모임이면 공지를 올리되 공지판은 비우지 않는다.
 *     공지 · 기도제목의 올린 시각(공지는 적용 주도)은 기록을 올린 시각으로 둔다(지난 모임이 「이번 주」로 첫 화면을 채우지 않게).
 *   - 이미 반영한 기록(boardReplaced): 새로 만들지 않고, 지금 규칙으로는 공지가 아닌 소제목(예: 감사제목)에서 나온 공지만 뺀다
 *     (사람이 지운 공지를 되살리거나 남은 공지의 순서 · 번역을 바꾸지 않게). 고정 · 손으로 고친 공지는 그대로 둔다. */
export function applyMeeting({ notices, prayers }, { item, list, canReplace = false, byEmail = '', now = Date.now(), backfill = false }) {
  const out = { notices: 0, prayers: 'none' };
  let noticesChanged = false;
  const posted = backfill ? Date.parse(item.createdAt) : NaN, at = Number.isFinite(posted) ? posted : now;
  if (backfill && item.boardReplaced) {
    const base = meetingBase(item), heads = noticesFromNotes(base.notes, base.lang).map(n => n.title);
    const kept = notices.filter(n => !fromItem(n, item.id) || touched(n) || heads.includes(n.source?.heading ?? n.title));
    if (kept.length !== notices.length) { notices = kept; noticesChanged = true; }
  } else {
    const backfillNotices = backfill && canReplace && daysAgo(item.date, now) < BACKFILL_DAYS;
    if (isLatestMeeting(list, item) && (backfill ? backfillNotices : canReplace || item.boardReplaced)) {
      const replaceBoard = !backfill && canReplace && !item.boardReplaced;
      const kept = notices.filter(n => fromItem(n, item.id) && touched(n));   // 고정 · 손으로 고친 것과 같은 소제목은 새로 만들지 않는다
      const fresh = buildMeetingNotices(item, { now: at, byEmail }).filter(f => !kept.some(k => (k.source.heading ?? k.title) === f.source.heading));
      notices = nextNotices(notices, item, { replaceBoard, fresh });
      noticesChanged = true;
      out.notices = fresh.length;
      if (replaceBoard || backfillNotices) out.boardReplaced = true;   // 소급 반영도 표시 — 뒤에 고쳐도 자기 공지만 다시 맞춘다
    }
  }
  const next = nextPrayers(prayers, item, { now: at });
  out.prayers = next.action;
  return { notices, prayers: next.list, noticesChanged, out };
}

/** 공지 · 기도제목 목록을 읽어 fn(목록) 으로 바꾸고, 바뀐 것만 각각 KV 한 번에 쓴다 — 같은 키는 1초에 한 번만 쓸 수 있어 여러 기록도 한 번에 */
async function withBoards(env, fn) {
  const stored = await env.CAMP_KV.get(NOTICES_KEY, 'json');
  const boards = { notices: Array.isArray(stored) ? stored : [], prayers: await readPrayers(env) };
  const { noticesChanged, prayersChanged, result } = fn(boards);
  if (noticesChanged) await env.CAMP_KV.put(NOTICES_KEY, JSON.stringify(boards.notices));
  if (prayersChanged) await env.CAMP_KV.put(PRAYERS_KEY, JSON.stringify(boards.prayers));
  return result;
}

/** 저장한 기록을 첫 화면에 반영 → { notices: 새 공지 수, prayers: 'added'|'updated'|'removed'|'none', boardReplaced?, error? } */
export async function syncMeeting(env, opts) {
  try {
    return await withBoards(env, boards => {
      const r = applyMeeting(boards, opts);
      Object.assign(boards, { notices: r.notices, prayers: r.prayers });
      return { noticesChanged: r.noticesChanged, prayersChanged: r.out.prayers !== 'none', result: r.out };
    });
  } catch (error) {
    console.error('meeting sync failed:', error.message);
    return { notices: 0, prayers: 'none', error: SYNC_ERROR };
  }
}

/** 여러 기록을 한꺼번에 반영(소급 반영) — 공지 · 기도제목은 각각 KV 한 번에 쓴다. jobs: [{ item, canReplace, byEmail }]
 *  → 기록마다 { id, boardReplaced? } 목록, 실패하면 { error } */
export async function syncMeetings(env, jobs, { list, now = Date.now(), backfill = false } = {}) {
  try {
    return await withBoards(env, boards => {
      let noticesChanged = false, prayersChanged = false;
      const result = jobs.map(({ item, canReplace, byEmail }) => {
        const r = applyMeeting(boards, { item, list, canReplace, byEmail, now, backfill });
        Object.assign(boards, { notices: r.notices, prayers: r.prayers });
        noticesChanged ||= r.noticesChanged;
        prayersChanged ||= r.out.prayers !== 'none';
        return { id: item.id, ...(r.out.boardReplaced ? { boardReplaced: true } : {}) };
      });
      return { noticesChanged, prayersChanged, result };
    });
  } catch (error) {
    console.error('meeting sync failed:', error.message);
    return { error: SYNC_ERROR };
  }
}

/** 지운 기록에서 나온 공지 · 기도제목만 지운다(교체로 지웠던 공지는 되살리지 않는다) */
export async function unsyncMeeting(env, devotionId) {
  try {
    const out = { notices: 0, prayers: 'none' };
    const stored = await env.CAMP_KV.get(NOTICES_KEY, 'json');
    const notices = Array.isArray(stored) ? stored : [];
    const keptNotices = notices.filter(n => !fromItem(n, devotionId) || touched(n));
    if (keptNotices.length !== notices.length) { await env.CAMP_KV.put(NOTICES_KEY, JSON.stringify(keptNotices)); out.notices = notices.length - keptNotices.length; }
    const prayers = await readPrayers(env);
    const keptPrayers = prayers.filter(p => !fromItem(p, devotionId));
    if (keptPrayers.length !== prayers.length) { await env.CAMP_KV.put(PRAYERS_KEY, JSON.stringify(keptPrayers)); out.prayers = 'removed'; }
    return out;
  } catch (error) {
    console.error('meeting unsync failed:', error.message);
    return { notices: 0, prayers: 'none', error: SYNC_ERROR };
  }
}
