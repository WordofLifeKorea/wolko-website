/**
 * 불렛포인트 동기화 — 미디어 파일(배경 영상·그림·포스터)을 8MiB 조각으로 NAS 저장 창구에 둔다.
 * 조각 하나가 NAS 객체(private-<uuid>.bin) 하나다. 파일 전체 해시는 받는 맥이 확인한다(큰 영상은 서버 CPU 시간을 넘는다).
 */
import { nasFileRequest, nasStorageConfig } from './teachNasStorage.js';

export const PART_SIZE = 8_388_608;
export const MAX_SIZE = 2_147_483_648;
export const HASH = /^[a-f0-9]{64}$/;
export const EXTS = ['mp4', 'm4v', 'mov', 'webm', 'png', 'jpg', 'jpeg', 'webp', 'gif'];
const KINDS = ['video', 'image'];

export const partCountOf = (size) => Math.ceil(size / PART_SIZE);

/** 조각 n의 바이트 수. 범위 밖이면 null */
export function partSizeOf(size, n) {
  const count = partCountOf(size);
  if (!Number.isInteger(n) || n < 0 || n >= count) return null;
  return n < count - 1 ? PART_SIZE : size - PART_SIZE * (count - 1);
}

/** NAS 설정. 없거나 잘못됐으면 null */
export function mediaNas(env) {
  try { return nasStorageConfig(env); } catch { return null; }
}

/** 시작 요청 본문 확인 */
export function validateStart(hash, body) {
  if (!HASH.test(hash) || !body || typeof body !== 'object') return null;
  const { ext, kind, size } = body;
  if (!EXTS.includes(ext) || !KINDS.includes(kind) || !Number.isInteger(size) || size < 1 || size > MAX_SIZE) return null;
  return { hash, ext, kind, size };
}

const getRow = (db, hash) => db.prepare('SELECT * FROM bp_media WHERE hash = ?1').bind(hash).first();
const receivedOf = (row) => JSON.parse(row.part_keys).flatMap((k, i) => (k ? [i] : []));

export async function startMedia(db, session, { hash, ext, kind, size }, now = Date.now()) {
  let row = await getRow(db, hash);
  if (!row) {
    const keys = JSON.stringify(Array(partCountOf(size)).fill(null));
    await db.prepare('INSERT OR IGNORE INTO bp_media (hash, ext, kind, size, part_size, part_count, part_keys, complete, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?9)')
      .bind(hash, ext, kind, size, PART_SIZE, partCountOf(size), keys, session.email, new Date(now).toISOString()).run();
    row = await getRow(db, hash);
  }
  if (row.complete) return { complete: true };
  return { complete: false, partSize: row.part_size, received: receivedOf(row) };
}

export async function mediaInfo(db, hash) {
  const row = HASH.test(hash) ? await getRow(db, hash) : null;
  if (!row) return null;
  return { complete: !!row.complete, size: row.size, partSize: row.part_size, ext: row.ext, received: receivedOf(row) };
}

const parsePart = (raw) => (/^\d+$/.test(String(raw ?? '')) ? Number(raw) : null);

/**
 * 조각 하나를 NAS에 올리고 적는다.
 * 돌려주는 값: { status, body } — 200 { received, complete } / 400 bad-part / 503 media-unavailable
 */
export async function putPart(db, nas, hash, rawPart, request) {
  const n = parsePart(rawPart);
  const row = HASH.test(hash) && n !== null ? await getRow(db, hash) : null;
  const expected = row ? partSizeOf(row.size, n) : null;
  const length = Number(request.headers.get('Content-Length'));
  if (expected === null || length !== expected) return { status: 400, body: { error: 'bad-part' } };
  const key = `private-${crypto.randomUUID()}.bin`;
  try {
    const res = await nasFileRequest(nas, key, { method: 'PUT', body: request.body, duplex: 'half',
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(expected) } });
    if (res.status !== 201) return { status: 503, body: { error: 'media-unavailable' } };
  } catch {
    return { status: 503, body: { error: 'media-unavailable' } };
  }
  // 경로는 글로 만든다(숫자를 바인딩하면 실수 0.0으로 들어가 JSON 경로가 틀린다)
  await db.prepare('UPDATE bp_media SET part_keys = json_set(part_keys, ?2, ?3) WHERE hash = ?1').bind(hash, `$[${n}]`, key).run();
  await db.prepare("UPDATE bp_media SET complete = 1 WHERE hash = ?1 AND NOT EXISTS (SELECT 1 FROM json_each(bp_media.part_keys) WHERE type = 'null')").bind(hash).run();
  const after = await getRow(db, hash);
  return { status: 200, body: { received: receivedOf(after), complete: !!after.complete } };
}

/** 다 모인 파일의 조각 하나를 NAS에서 흘려보낸다. 없거나 아직이면 404, 범위 밖이면 400 */
export async function getPart(db, nas, hash, rawPart) {
  const row = HASH.test(hash) ? await getRow(db, hash) : null;
  if (!row || !row.complete) return { status: 404, body: { error: 'not-found' } };
  const n = parsePart(rawPart);
  const size = n === null ? null : partSizeOf(row.size, n);
  if (size === null) return { status: 400, body: { error: 'bad-part' } };
  const key = JSON.parse(row.part_keys)[n];
  try {
    const res = await nasFileRequest(nas, key);
    if (res.status !== 200) return { status: 503, body: { error: 'media-unavailable' } };
    return { response: new Response(res.body, { status: 200, headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(size), 'Cache-Control': 'no-store' } }) };
  } catch {
    return { status: 503, body: { error: 'media-unavailable' } };
  }
}
