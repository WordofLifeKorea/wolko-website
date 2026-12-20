/**
 * 월코 소스북 공유 책장 — 팀원이 올린 책을 서버(D1 env.DB)에 두고 함께 고친다.
 *
 * 책 한 권 = sourcebook_books 한 줄. body 는 데스크톱 프로그램의 작업 파일(JSON) 그대로, rev 는 저장할 때마다 1씩 오른다.
 * 저장은 "내가 읽은 rev 와 지금 rev 가 같을 때만" 된다. 다르면 409 와 지금 판을 돌려주고,
 * 프로그램이 지금 판 위에 같은 고침을 다시 얹어 저장한다 — 서로 다른 문단을 고치면 둘 다 남는다.
 * 같은 문단을 동시에 고친 경우는 프로그램이 알려 주고 고르게 한다(desktop/sourcebook/src/main.js project:patch).
 *
 * run = 지금 이 책을 번역·다듬는 컴퓨터 { device, email, name, kind, at }. 2분 넘게 소식이 없으면 끝난 것으로 본다.
 * sourcebook_presence = 누가 어느 책을 보고 있는지(30초마다 알림, 90초 지나면 안 보는 것으로 본다).
 *   editing = 그 사람이 지금 오른쪽 칸에 열어 고치는 글(HTML 책의 data-id 같은 글 열쇠). 글을 고를 때마다 바로 알린다.
 *
 * 표는 처음 쓸 때 만든다(camp-team/db/0045_sourcebook_books.sql 과 같은 문장) — 따로 마이그레이션을 돌리지 않아도 된다.
 */
import { bookDesignSummary } from './sourcebookDesigns.js';

export const RUN_STALE_MS = 2 * 60 * 1000;
export const VIEW_STALE_MS = 90 * 1000;
export const MAX_BODY_BYTES = 1_800_000; // D1 한 줄은 2,000,000바이트까지
export const ID_RE = /^[a-z0-9-]{1,64}$/;
export const DEVICE_RE = /^[a-zA-Z0-9-]{8,64}$/;

const CREATE = [
  `CREATE TABLE IF NOT EXISTS sourcebook_books (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, meta TEXT NOT NULL DEFAULT '{}', body TEXT NOT NULL,
    createdBy TEXT, createdName TEXT, createdAt TEXT, updatedBy TEXT, updatedName TEXT, updatedAt TEXT, deletedBy TEXT, deletedAt TEXT, run TEXT)`,
  'CREATE INDEX IF NOT EXISTS sourcebook_books_live ON sourcebook_books (deletedAt, updatedAt)',
  'CREATE TABLE IF NOT EXISTS sourcebook_presence (device TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT, bookId TEXT, at TEXT NOT NULL, editing TEXT)',
];
/** 예전에 만든 표에는 없는 칸 — 처음 쓸 때 더한다 */
const ADD_COLUMNS = { editing: 'ALTER TABLE sourcebook_presence ADD COLUMN editing TEXT' };

/** 표가 없으면 만들고 한 번 더 */
export async function withTables(env, fn) {
  try { return await fn(); }
  catch (e) {
    const msg = String(e?.message || e);
    const col = msg.match(/no such column:\s*(\w+)/i) || msg.match(/has no column named\s+(\w+)/i);
    if (col && ADD_COLUMNS[col[1]]) {
      try { await env.DB.prepare(ADD_COLUMNS[col[1]]).run(); } catch (e2) { if (!/duplicate column/i.test(String(e2?.message || e2))) throw e2; }
      return fn();
    }
    if (!/no such table/i.test(msg)) throw e;
    for (const sql of CREATE) await env.DB.prepare(sql).run();
    return fn();
  }
}

export const displayName = (s) => String(s?.name || '').trim() || String(s?.email || '').split('@')[0];

/** 목록에 보일 요약 — 본문을 다 읽지 않고 책장을 그리도록 저장할 때 같이 적어 둔다 */
export function summarize(project) {
  let total = 0, translated = 0, approved = 0;
  for (const s of project.sections || []) for (const b of s.blocks || []) {
    total++;
    if (b.status === 'translated' || b.status === 'approved') translated++;
    if (b.status === 'approved') approved++;
  }
  const bk = project.booklet || {};
  const str = (v, n = 200) => String(v ?? '').slice(0, n);
  const out = {
    title: str(project.titleKo || project.title), sourceName: str(project.sourceName), stage: str(project.stage, 20),
    theme: str(bk.theme || 'wave', 48), series: str(bk.series), bookTitle: str(bk.title), total, translated, approved,
  };
  // 「디자인 만들기」 디자인을 입힌 책은 책장 표지를 그 색·모양으로 그리도록 디자인 요약을 같이 둔다
  const design = bookDesignSummary(bk);
  if (design) out.design = design;
  // NAS 모듈 파일로 만든 책이면 그 파일 경로 (프로그램이 모듈 목록에 「책장에 있음」을 보여 준다)
  if (project.from && project.from.path) out.fromPath = str(project.from.path, 1000);
  // 책장 카드: 고른 표지 그림, HTML 책의 판 이름·과 수
  if (project.cover && /^[a-z0-9]{6,24}$/.test(String(project.cover.c || ''))) out.cover = String(project.cover.c);
  const fin = project.finished || {};
  if (Array.isArray(fin.editions)) out.editions = fin.editions.slice(0, 12).map(e => str(e, 40));
  if (Number.isInteger(fin.lessons) && fin.lessons >= 0) out.lessons = Math.min(fin.lessons, 999);
  // 훈련 순서 (NAS book.json "order"): 책장이 이 순서로 놓는다
  if (Number.isInteger(fin.order) && fin.order > 0 && fin.order < 1000) out.order = fin.order;
  // 영어 원 모듈 이름 (book.json "originalTitle"): 책장 카드 제목 아래 작게
  if (typeof fin.originalTitle === 'string' && fin.originalTitle.trim()) out.originalTitle = str(fin.originalTitle.trim(), 120);
  if (fin.colors && typeof fin.colors === 'object') {
    const col = {};
    for (const k of ['main', 'accent', 'paper']) if (/^#[0-9a-fA-F]{3,8}$/.test(String(fin.colors[k] || ''))) col[k] = fin.colors[k];
    if (Object.keys(col).length) out.colors = col;
  }
  return out;
}

/** 들어온 책이 저장할 만한 모양인지. 잘못이면 오류 문장 */
export function checkProject(id, project) {
  if (!ID_RE.test(String(id || ''))) return '책 id 가 올바르지 않아요.';
  if (!project || typeof project !== 'object' || Array.isArray(project)) return '책 형식이 올바르지 않아요.';
  if (project.id !== id) return '책 id 가 맞지 않아요.';
  if (!Array.isArray(project.sections)) return '책 형식이 올바르지 않아요.';
  return null;
}

/** 프로그램만 쓰는 잠깐짜리 값(_로 시작)은 저장하지 않는다 */
export function cleanBody(project) {
  const out = {};
  for (const [k, v] of Object.entries(project)) if (!k.startsWith('_') && k !== 'conflicts' && k !== 'undoRefused') out[k] = v;
  return out;
}

export function bodyText(project) {
  const text = JSON.stringify(cleanBody(project));
  const bytes = new TextEncoder().encode(text).length;
  return { text, bytes, tooBig: bytes > MAX_BODY_BYTES };
}

const parse = (s, fallback = null) => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };
const who = (email, name) => (email ? { email, name: name || String(email).split('@')[0] } : null);

/** 자리 잡기 종류: 번역 · 다듬기 · 두 판 엮기. 모르는 값은 번역으로 본다 */
export const RUN_KINDS = ['translate', 'revise', 'edition'];
export const runKind = (k) => (RUN_KINDS.includes(k) ? k : 'translate');
const RUN_VERB = { translate: '번역하고', revise: '다듬고', edition: '엮고' };
export const runVerb = (k) => RUN_VERB[runKind(k)];

export function activeRun(runText, now = Date.now()) {
  const r = parse(runText);
  if (!r || !r.at || now - Date.parse(r.at) > RUN_STALE_MS) return null;
  return { device: r.device, name: r.name, email: r.email, kind: runKind(r.kind), at: r.at };
}

/** 지금 책을 보고 있는 사람들 (bookId → [{name,email,device}]) */
export async function viewers(env, now = Date.now()) {
  const since = new Date(now - VIEW_STALE_MS).toISOString();
  const rows = (await env.DB.prepare('SELECT device, email, name, bookId, editing FROM sourcebook_presence WHERE at > ?1 AND bookId IS NOT NULL').bind(since).all()).results || [];
  const out = {};
  for (const r of rows) (out[r.bookId] ||= []).push({ device: r.device, email: r.email, name: r.name || String(r.email).split('@')[0], editing: r.editing || null });
  return out;
}

export async function listBooks(env, now = Date.now()) {
  return withTables(env, async () => {
    // html: 완성본이 HTML 책(finished.html)인지 — 앱은 PDF 로만 된 완성본을 책장에서 숨긴다. 완성본만 몸통을 들여다본다 (작다)
    const rows = (await env.DB.prepare(`SELECT id, rev, meta, createdBy, createdName, createdAt, updatedBy, updatedName, updatedAt, run,
      CASE WHEN json_valid(meta) THEN CASE WHEN json_extract(meta, '$.stage') = 'finished'
        THEN CASE WHEN json_valid(body) THEN COALESCE(json_extract(body, '$.finished.html'), 0) ELSE 0 END END END AS html
      FROM sourcebook_books WHERE deletedAt IS NULL ORDER BY updatedAt DESC`).all()).results || [];
    const seen = await viewers(env, now);
    return rows.map(r => ({
      id: r.id, rev: Number(r.rev), ...parse(r.meta, {}), createdAt: r.createdAt, updatedAt: r.updatedAt,
      createdBy: who(r.createdBy, r.createdName), updatedBy: who(r.updatedBy, r.updatedName),
      run: activeRun(r.run, now), viewers: seen[r.id] || [],
      ...(r.html == null ? {} : { html: !!r.html }),
    }));
  });
}

export async function getBook(env, id, { ifRev, now = Date.now() } = {}) {
  return withTables(env, async () => {
    const r = await env.DB.prepare('SELECT id, rev, body, updatedBy, updatedName, updatedAt, run, deletedAt FROM sourcebook_books WHERE id = ?1').bind(id).first();
    if (!r || r.deletedAt) return null;
    const head = { id: r.id, rev: Number(r.rev), updatedAt: r.updatedAt, updatedBy: who(r.updatedBy, r.updatedName), run: activeRun(r.run, now), viewers: (await viewers(env, now))[r.id] || [] };
    if (ifRev !== undefined && Number(ifRev) === head.rev) return { ...head, same: true };
    return { ...head, project: parse(r.body, null) };
  });
}

/** 새 책. 같은 id 가 이미 있으면 { exists } (예전 컴퓨터 책을 다시 올려도 겹치지 않게) */
export async function createBook(env, s, project, now = Date.now(), { auto = false } = {}) {
  const { text } = bodyText(project);
  const at = new Date(now).toISOString();
  const name = displayName(s);
  return withTables(env, async () => {
    // 자동 꽂기(NAS 에 올라온 책): 같은 NAS 자리의 책을 누가 책장에서 뺐으면 다시 꽂지 않는다 (예전 id 로 꽂았다 뺀 책도)
    const from = project.from && project.from.path;
    // NAS 폴더가 사라져 앱이 스스로 내린 책(deletedBy = NAS_GONE)은 사람이 뺀 것이 아니다: 폴더가 다시 오면 그 자리를 되살린다
    // (예전 글 고침이 남아 있게 몸은 그대로 두고 표시만 푼다)
    if (auto && from) {
      const back = await env.DB.prepare(`UPDATE sourcebook_books SET deletedAt = NULL, deletedBy = NULL, rev = rev + 1, updatedAt = ?2
        WHERE id = ?1 AND deletedBy = '${NAS_GONE}' AND deletedAt IS NOT NULL`).bind(project.id, at).run();
      if (back.meta?.changes) {
        const cur = await env.DB.prepare('SELECT rev FROM sourcebook_books WHERE id = ?1').bind(project.id).first();
        return { exists: true, rev: Number(cur?.rev || 0), deleted: false, revived: true };
      }
      const gone = await env.DB.prepare(`SELECT id FROM sourcebook_books WHERE deletedAt IS NOT NULL AND (deletedBy IS NULL OR deletedBy <> '${NAS_GONE}') AND json_valid(meta) AND json_extract(meta, '$.fromPath') = ?1 LIMIT 1`).bind(String(from).slice(0, 1000)).first();
      if (gone) return { exists: true, rev: 0, deleted: true };
    }
    const r = await env.DB.prepare(`INSERT INTO sourcebook_books (id, rev, meta, body, createdBy, createdName, createdAt, updatedBy, updatedName, updatedAt)
      VALUES (?1, 1, ?2, ?3, ?4, ?5, ?6, ?4, ?5, ?6) ON CONFLICT(id) DO NOTHING`)
      .bind(project.id, JSON.stringify(summarize(project)), text, s.email, name, at).run();
    if (r.meta?.changes) return { rev: 1, updatedAt: at };
    const cur = await env.DB.prepare('SELECT rev, deletedAt FROM sourcebook_books WHERE id = ?1').bind(project.id).first();
    return { exists: true, rev: Number(cur?.rev || 0), deleted: !!cur?.deletedAt };
  });
}

/** rev 가 같을 때만 저장. 아니면 { conflict, rev, project } 또는 { missing } */
export async function saveBook(env, s, id, rev, project, now = Date.now()) {
  const { text } = bodyText(project);
  const at = new Date(now).toISOString();
  return withTables(env, async () => {
    const r = await env.DB.prepare(`UPDATE sourcebook_books SET rev = rev + 1, meta = ?3, body = ?4, updatedBy = ?5, updatedName = ?6, updatedAt = ?7
      WHERE id = ?1 AND rev = ?2 AND deletedAt IS NULL`)
      .bind(id, Number(rev), JSON.stringify(summarize(project)), text, s.email, displayName(s), at).run();
    if (r.meta?.changes) return { rev: Number(rev) + 1, updatedAt: at };
    const cur = await getBook(env, id, { now });
    if (!cur) return { missing: true };
    return { conflict: true, rev: cur.rev, project: cur.project, updatedBy: cur.updatedBy };
  });
}

/** 앱이 NAS 「앱용 HTML 책」 목록과 맞추다 폴더가 사라져 내린 책의 지운 사람 표시 (사람이 뺀 책과 구분) */
export const NAS_GONE = 'nas-gone';
/** 지우기는 표시만 한다(실수로 지워도 서버에서 되살릴 수 있게). nasGone: NAS 폴더가 사라져 앱이 내린 것 */
export async function removeBook(env, s, id, now = Date.now(), { nasGone = false } = {}) {
  return withTables(env, async () => {
    const r = await env.DB.prepare('UPDATE sourcebook_books SET deletedAt = ?2, deletedBy = ?3, run = NULL WHERE id = ?1 AND deletedAt IS NULL').bind(id, new Date(now).toISOString(), nasGone ? NAS_GONE : s.email).run();
    return { removed: !!r.meta?.changes };
  });
}

/**
 * 번역·다듬기·엮기 자리 잡기. action: start(비었거나 2분 넘게 소식 없거나 내 컴퓨터일 때만) · beat(내 자리일 때 시각만 새로) · end(내 자리면 비움)
 * 다른 컴퓨터가 잡고 있으면 { busy: run }
 */
export async function runLock(env, s, id, { action, kind, device }, now = Date.now()) {
  const at = new Date(now).toISOString();
  const stale = new Date(now - RUN_STALE_MS).toISOString();
  const run = JSON.stringify({ device, email: s.email, name: displayName(s), kind: runKind(kind), at });
  return withTables(env, async () => {
    let r;
    // 내 자리인지는 컴퓨터(device)와 로그인한 사람(email)이 모두 같아야 한다
    const mine = "json_extract(run, '$.device') = ?2 AND json_extract(run, '$.email') = ?3";
    if (action === 'end') {
      await env.DB.prepare(`UPDATE sourcebook_books SET run = NULL WHERE id = ?1 AND ${mine}`).bind(id, device, s.email).run();
      return { ok: true };
    }
    if (action === 'beat') {
      r = await env.DB.prepare(`UPDATE sourcebook_books SET run = json_set(run, '$.at', ?4) WHERE id = ?1 AND deletedAt IS NULL AND ${mine}`).bind(id, device, s.email, at).run();
    } else {
      r = await env.DB.prepare(`UPDATE sourcebook_books SET run = ?2 WHERE id = ?1 AND deletedAt IS NULL
        AND (run IS NULL OR json_extract(run, '$.at') < ?3 OR (json_extract(run, '$.device') = ?4 AND json_extract(run, '$.email') = ?5))`).bind(id, run, stale, device, s.email).run();
    }
    if (r.meta?.changes) return { ok: true };
    const cur = await env.DB.prepare('SELECT run, deletedAt FROM sourcebook_books WHERE id = ?1').bind(id).first();
    if (!cur || cur.deletedAt) return { missing: true };
    return { busy: activeRun(cur.run, now) || { kind: 'translate', name: '' } };
  });
}

/** 누가 어느 책을 보고 있는지 알린다. 하루 지난 기록은 그때 지운다 */
export async function touchPresence(env, s, device, bookId, now = Date.now(), editing = null) {
  const at = new Date(now).toISOString();
  return withTables(env, async () => {
    await env.DB.prepare(`INSERT INTO sourcebook_presence (device, email, name, bookId, at, editing) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
      ON CONFLICT(device) DO UPDATE SET name = excluded.name, bookId = excluded.bookId, at = excluded.at, editing = excluded.editing WHERE sourcebook_presence.email = excluded.email`)
      .bind(device, s.email, displayName(s), bookId || null, at, (bookId && editing) || null).run();
    await env.DB.prepare('DELETE FROM sourcebook_presence WHERE at < ?1').bind(new Date(now - 24 * 3600 * 1000).toISOString()).run();
    return { ok: true };
  });
}
