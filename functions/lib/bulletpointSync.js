/**
 * 불렛포인트 동기화 — 문서(곡·예배 순서·미디어 정보) 저장 규칙.
 * 서버는 겹친 수정을 가리지 않는다. 앱이 바탕으로 삼은 판(baseSeq)이 지금 판이 아니면 conflict와 지금 판을 돌려주고,
 * 푸는 일은 앱이 한다. 설계: wolko-bulletpoint/docs/superpowers/specs/2026-12-03-login-sync-design.md
 */

export const KINDS = ['song', 'service', 'media'];
export const MAX_DOCS = 50;
export const MAX_DOC_BYTES = 1_000_000;
export const PAGE = 500;
/** 변경 받기 한 쪽의 본문 바이트 상한(넘으면 거기서 끊는다). 큰 문서가 몰려도 Worker 메모리를 넘지 않게 */
export const PAGE_BYTES = 5_000_000;
const COALESCE_MS = 10 * 60 * 1000;
const KEEP_MS = 365 * 24 * 60 * 60 * 1000;
const PRUNE_BATCH = 200;
const ID = /^[A-Za-z0-9-]{1,64}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const MEDIA_HASH = /^[a-f0-9]{64}$/;
const MEDIA_EXTS = ['mp4', 'm4v', 'mov', 'webm', 'png', 'jpg', 'jpeg', 'webp', 'gif'];
/** 미디어 문서의 hash·ext·posterHash는 맥에서 파일 이름이 된다. 폴더 밖으로 나가는 이름을 막는다(앱도 따로 확인한다) */
const isHash = (v) => typeof v === 'string' && MEDIA_HASH.test(v);
const safeMedia = (b) => isHash(b.hash) && MEDIA_EXTS.includes(b.ext) && (b.kind === 'video' || b.kind === 'image')
  && (b.posterHash == null || isHash(b.posterHash));

const bad = (error) => ({ ok: false, error });
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isSeq = (v) => Number.isInteger(v) && v >= 0;
const bytes = (s) => new TextEncoder().encode(s).length;

/** 올리기 본문(글 또는 객체)을 확인한다. */
export function validatePush(input) {
  let body = input;
  if (typeof input === 'string') {
    try { body = JSON.parse(input); } catch { return bad('bad-request'); }
  }
  if (!isObject(body) || !Array.isArray(body.docs)) return bad('bad-request');
  if (body.docs.length > MAX_DOCS) return bad('too-many');
  const seen = new Set();
  const docs = [];
  for (const d of body.docs) {
    if (!isObject(d) || !KINDS.includes(d.kind) || typeof d.id !== 'string' || !ID.test(d.id)) return bad('bad-request');
    if (!isObject(d.body) || d.body.id !== d.id) return bad('bad-request');
    if (d.kind === 'media' && !safeMedia(d.body)) return bad('bad-request');
    if (typeof d.updatedAt !== 'string' || !ISO.test(d.updatedAt) || Number.isNaN(Date.parse(d.updatedAt))) return bad('bad-request');
    if (d.baseSeq != null && !isSeq(d.baseSeq)) return bad('bad-request');
    if (d.overrode != null && !isSeq(d.overrode)) return bad('bad-request');
    if (d.deleted != null && typeof d.deleted !== 'boolean') return bad('bad-request');
    if (bytes(JSON.stringify(d.body)) > MAX_DOC_BYTES) return bad('too-large');
    const key = `${d.kind}:${d.id}`;
    if (seen.has(key)) return bad('duplicate');
    seen.add(key);
    docs.push({ kind: d.kind, id: d.id, baseSeq: d.baseSeq ?? null, overrode: d.overrode ?? null, updatedAt: d.updatedAt, deleted: d.deleted === true, body: d.body });
  }
  return { ok: true, docs };
}

/** D1 줄 → 앱에 보내는 문서 모양 */
export function toServerDoc(row) {
  return {
    kind: row.kind, id: row.id, seq: row.seq, baseSeq: row.base_seq ?? null, overrodeSeq: row.overrode_seq ?? null,
    updatedAt: row.updated_at, updatedBy: row.updated_by || null, updatedByName: row.updated_by_name || null,
    deleted: !!row.deleted, body: JSON.parse(row.body),
  };
}

const getRow = (db, kind, id) => db.prepare('SELECT * FROM bp_docs WHERE kind = ?1 AND id = ?2').bind(kind, id).first();

/** 밀려나는 지금 판을 기록에 따로 남기지 않아도 되나: 같은 사람이 10분 안에 거듭 저장했고 겹친 수정과 상관없을 때 */
async function canCoalesce(db, cur, doc, session, now) {
  if (cur.updated_by !== session.email || cur.overrode_seq != null || doc.overrode != null) return false;
  if (now - Date.parse(cur.saved_at) >= COALESCE_MS) return false;
  const conflict = await db.prepare("SELECT 1 AS x FROM bp_history WHERE kind = ?1 AND id = ?2 AND outcome = 'conflict' AND saved_at >= ?3 LIMIT 1")
    .bind(cur.kind, cur.id, cur.saved_at).first();
  return !conflict;
}

const HISTORY_COLS = 'kind, id, seq, base_seq, overrode_seq, updated_at, saved_at, updated_by, updated_by_name, deleted, body, write_id, outcome, moved_at';

/** 문서 하나를 올린다. 지금 판이 바탕과 같을 때만 쓴다(읽은 뒤 다른 요청이 끼어들어도 조건부 쓰기로 막는다). */
async function pushOne(db, session, doc, now) {
  const nowIso = new Date(now).toISOString();
  const updatedAt = Date.parse(doc.updatedAt) > now ? nowIso : doc.updatedAt;
  const cur = await getRow(db, doc.kind, doc.id);
  const createdBy = cur ? (JSON.parse(cur.body).createdBy || cur.updated_by) : session.email;
  const body = JSON.stringify({ ...doc.body, updatedAt, createdBy, updatedBy: session.email });
  const name = session.name || session.email;
  const conflict = async (latest) => {
    await db.prepare(`INSERT INTO bp_history (${HISTORY_COLS}) VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL, 'conflict', ?6)`)
      .bind(doc.kind, doc.id, doc.baseSeq, doc.overrode, updatedAt, nowIso, session.email, name, doc.deleted ? 1 : 0, body).run();
    return { kind: doc.kind, id: doc.id, result: 'conflict', doc: toServerDoc(latest) };
  };
  if (cur && cur.seq !== doc.baseSeq) return conflict(cur);

  const writeId = crypto.randomUUID();
  const values = [doc.baseSeq, doc.overrode, updatedAt, nowIso, session.email, name, doc.deleted ? 1 : 0, body, writeId];
  let statements;
  if (cur) {
    const still = 'EXISTS (SELECT 1 FROM bp_docs WHERE kind = ?1 AND id = ?2 AND seq = ?3)';
    statements = [];
    if (!(await canCoalesce(db, cur, doc, session, now))) {
      statements.push(db.prepare(`INSERT INTO bp_history (${HISTORY_COLS}) SELECT kind, id, seq, base_seq, overrode_seq, updated_at, saved_at, updated_by, updated_by_name, deleted, body, write_id, 'replaced', ?4 FROM bp_docs WHERE kind = ?1 AND id = ?2 AND seq = ?3`)
        .bind(doc.kind, doc.id, cur.seq, nowIso));
    }
    statements.push(
      db.prepare(`UPDATE bp_counter SET seq = seq + 1 WHERE id = 1 AND ${still}`).bind(doc.kind, doc.id, cur.seq),
      db.prepare(`UPDATE bp_docs SET seq = (SELECT seq FROM bp_counter WHERE id = 1), base_seq = ?4, overrode_seq = ?5, updated_at = ?6, saved_at = ?7,
        updated_by = ?8, updated_by_name = ?9, deleted = ?10, body = ?11, write_id = ?12 WHERE kind = ?1 AND id = ?2 AND seq = ?3`)
        .bind(doc.kind, doc.id, cur.seq, ...values),
    );
  } else {
    const absent = 'NOT EXISTS (SELECT 1 FROM bp_docs WHERE kind = ?1 AND id = ?2)';
    statements = [
      db.prepare(`UPDATE bp_counter SET seq = seq + 1 WHERE id = 1 AND ${absent}`).bind(doc.kind, doc.id),
      db.prepare(`INSERT INTO bp_docs (kind, id, seq, base_seq, overrode_seq, updated_at, saved_at, updated_by, updated_by_name, deleted, body, write_id)
        SELECT ?1, ?2, (SELECT seq FROM bp_counter WHERE id = 1), ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11 WHERE ${absent}`)
        .bind(doc.kind, doc.id, ...values),
    ];
  }
  const results = await db.batch(statements);
  if (!results.at(-1)?.meta?.changes) {
    // 읽은 뒤 다른 요청이 먼저 저장했다
    const latest = await getRow(db, doc.kind, doc.id);
    return latest ? conflict(latest) : pushOne(db, session, doc, now);
  }
  // 쓴 판의 seq. 그사이 다른 요청이 또 저장했으면 이 판은 기록으로 옮겨져 있다.
  // 같은 사람이 곧바로 다시 저장해 이 판이 기록에도 없으면(합쳐짐) 남의 seq를 주지 않고 conflict로 알린다.
  // 앱은 지금 판과 겹친 수정을 풀고, 이 판의 내용은 conflict 기록에 남는다
  const mine = await db.prepare('SELECT seq FROM bp_docs WHERE kind = ?1 AND id = ?2 AND write_id = ?3 UNION ALL SELECT seq FROM bp_history WHERE kind = ?1 AND id = ?2 AND write_id = ?3 LIMIT 1')
    .bind(doc.kind, doc.id, writeId).first();
  if (!mine) return conflict(await getRow(db, doc.kind, doc.id));
  return { kind: doc.kind, id: doc.id, result: 'saved', seq: mine.seq };
}

/** 확인된 문서들을 차례로 올린다. 끝나면 365일 지난 기록을 조금 지운다. */
export async function pushDocs(db, session, docs, now = Date.now()) {
  const out = [];
  for (const doc of docs) out.push(await pushOne(db, session, doc, now));
  await db.prepare('DELETE FROM bp_history WHERE hid IN (SELECT hid FROM bp_history WHERE moved_at < ?1 ORDER BY moved_at LIMIT ?2)')
    .bind(new Date(now - KEEP_MS).toISOString(), PRUNE_BATCH).run();
  return out;
}

/** since 뒤에 저장된 문서를 seq 순서로 한 쪽(limit개, 본문 PAGE_BYTES까지)씩 */
export async function changesSince(db, since, limit = PAGE) {
  const from = isSeq(since) ? since : 0;
  // 먼저 크기만 읽어 쪽의 끝을 정하고, 그만큼만 본문을 읽는다(본문을 한꺼번에 읽으면 D1 결과 한도를 넘을 수 있다)
  const { results: sizes } = await db.prepare('SELECT seq, length(CAST(body AS BLOB)) AS n FROM bp_docs WHERE seq > ?1 ORDER BY seq LIMIT ?2')
    .bind(from, limit + 1).all();
  let take = 0;
  let total = 0;
  for (const r of sizes.slice(0, limit)) {
    take++;
    total += r.n;
    if (total >= PAGE_BYTES) break;
  }
  if (!take) return { docs: [], next: from, more: false };
  const last = sizes[take - 1].seq;
  const { results } = await db.prepare('SELECT * FROM bp_docs WHERE seq > ?1 AND seq <= ?2 ORDER BY seq').bind(from, last).all();
  return { docs: results.map(toServerDoc), next: last, more: sizes.length > take };
}

/** 문서 id 모양 확인(웹 편집의 지난 판 창구가 쓴다) */
export const isDocId = (v) => typeof v === 'string' && ID.test(v);

const historyRow = (r) => ({
  hid: r.hid, seq: r.seq ?? null, outcome: r.outcome, updatedAt: r.updated_at, savedAt: r.saved_at, movedAt: r.moved_at,
  updatedBy: r.updated_by || null, updatedByName: r.updated_by_name || null, deleted: !!r.deleted,
});

/** 한 문서의 지금 판(내용 없이)과 지난 판 목록(새것부터, 내용 없이) */
export async function historyOf(db, kind, id, limit = 50) {
  const cur = await getRow(db, kind, id);
  const { results } = await db.prepare(
    'SELECT hid, seq, outcome, updated_at, saved_at, moved_at, updated_by, updated_by_name, deleted FROM bp_history WHERE kind = ?1 AND id = ?2 ORDER BY saved_at DESC, hid DESC LIMIT ?3',
  ).bind(kind, id, limit).all();
  const current = cur ? { seq: cur.seq, updatedAt: cur.updated_at, savedAt: cur.saved_at, updatedBy: cur.updated_by || null, updatedByName: cur.updated_by_name || null, deleted: !!cur.deleted } : null;
  return { current, versions: results.map(historyRow) };
}

/** 지난 판 하나의 내용 */
export async function historyBody(db, hid) {
  const r = await db.prepare('SELECT * FROM bp_history WHERE hid = ?1').bind(hid).first();
  return r ? { ...historyRow(r), kind: r.kind, id: r.id, body: JSON.parse(r.body) } : null;
}
