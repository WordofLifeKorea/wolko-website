// 불렛포인트 동기화: 문서 저장 규칙 (functions/lib/bulletpointSync.js)
import assert from 'node:assert/strict';
import test from 'node:test';
import { fakeD1 } from './helpers/campteam-fakes.mjs';
import { changesSince, pushDocs, validatePush } from '../functions/lib/bulletpointSync.js';

const A = { email: 'a@wolko.org', name: '가' };
const B = { email: 'b@wolko.org', name: '나' };
const T0 = Date.parse('2026-12-03T00:00:00.000Z');
const iso = (ms) => new Date(ms).toISOString();
const MIN = 60_000;

function songBody(id, at, extra = {}) {
  return { id, title: { ko: '곡' }, sections: [], createdAt: iso(T0 - 10 * MIN), updatedAt: iso(at), createdBy: 'x', updatedBy: 'x', ...extra };
}
function doc({ kind = 'song', id = 's1', baseSeq = null, overrode = null, at = T0 - MIN, deleted = false, body } = {}) {
  return { kind, id, baseSeq, overrode, updatedAt: iso(at), deleted, body: body ?? songBody(id, at) };
}
const history = (db, id = 's1') => db.sqlite.prepare('SELECT * FROM bp_history WHERE id = ? ORDER BY hid').all(id);
const current = (db, id = 's1') => db.sqlite.prepare('SELECT * FROM bp_docs WHERE id = ?').get(id);

test('새 문서를 저장하고 변경 받기에 서버가 적은 사람과 함께 나온다', async () => {
  const db = fakeD1({ seed: false });
  const [r] = await pushDocs(db, A, [doc()], T0);
  assert.equal(r.result, 'saved');
  assert.ok(Number.isInteger(r.seq) && r.seq > 0);
  const { docs } = await changesSince(db, 0);
  assert.equal(docs.length, 1);
  const d = docs[0];
  assert.equal(d.seq, r.seq);
  assert.equal(d.kind, 'song');
  assert.equal(d.updatedBy, 'a@wolko.org');
  assert.equal(d.updatedByName, '가');
  assert.equal(d.baseSeq, null);
  assert.equal(d.overrodeSeq, null);
  assert.equal(d.deleted, false);
  assert.equal(d.body.createdBy, 'a@wolko.org');
  assert.equal(d.body.updatedBy, 'a@wolko.org');
});

test('baseSeq가 지금 판과 같으면 저장하고 seq가 커진다', async () => {
  const db = fakeD1({ seed: false });
  const [r1] = await pushDocs(db, A, [doc()], T0);
  const [r2] = await pushDocs(db, A, [doc({ baseSeq: r1.seq, at: T0 })], T0 + MIN);
  assert.equal(r2.result, 'saved');
  assert.ok(r2.seq > r1.seq);
  assert.equal(current(db).seq, r2.seq);
  assert.equal(current(db).base_seq, r1.seq);
});

test('baseSeq가 지난 판이면 conflict와 지금 판을 돌려주고 bp_docs는 그대로', async () => {
  const db = fakeD1({ seed: false });
  const [r1] = await pushDocs(db, A, [doc()], T0);
  const [r2] = await pushDocs(db, B, [doc({ baseSeq: r1.seq, at: T0 })], T0 + MIN);
  const stale = doc({ baseSeq: r1.seq, at: T0 + 30_000, body: songBody('s1', T0 + 30_000, { title: { ko: '늦은 곡' } }) });
  const [r3] = await pushDocs(db, A, [stale], T0 + 2 * MIN);
  assert.equal(r3.result, 'conflict');
  assert.equal(r3.doc.seq, r2.seq);
  assert.equal(r3.doc.updatedBy, 'b@wolko.org');
  assert.equal(current(db).seq, r2.seq);
  const conflicts = history(db).filter((h) => h.outcome === 'conflict');
  assert.equal(conflicts.length, 1);
  assert.equal(JSON.parse(conflicts[0].body).title.ko, '늦은 곡');
  assert.equal(conflicts[0].seq, null);
  assert.equal(conflicts[0].base_seq, r1.seq);
});

test('같은 baseSeq로 두 번 올리면 두 번째는 conflict', async () => {
  const db = fakeD1({ seed: false });
  const [r1] = await pushDocs(db, A, [doc()], T0);
  const [first] = await pushDocs(db, A, [doc({ baseSeq: r1.seq, at: T0 })], T0 + MIN);
  const [second] = await pushDocs(db, B, [doc({ baseSeq: r1.seq, at: T0 + 1 })], T0 + MIN);
  assert.equal(first.result, 'saved');
  assert.equal(second.result, 'conflict');
  assert.equal(second.doc.seq, first.seq);
});

test('새 문서인데 같은 id가 이미 있으면 conflict', async () => {
  const db = fakeD1({ seed: false });
  await pushDocs(db, A, [doc()], T0);
  const [r] = await pushDocs(db, B, [doc({ at: T0 })], T0 + MIN);
  assert.equal(r.result, 'conflict');
});

test('다른 사람이 저장하면 지난 판이 기록에 replaced로 남는다', async () => {
  const db = fakeD1({ seed: false });
  const [r1] = await pushDocs(db, A, [doc()], T0);
  await pushDocs(db, B, [doc({ baseSeq: r1.seq, at: T0 })], T0 + MIN);
  const h = history(db);
  assert.equal(h.length, 1);
  assert.equal(h[0].outcome, 'replaced');
  assert.equal(h[0].seq, r1.seq);
  assert.equal(h[0].updated_by, 'a@wolko.org');
});

test('같은 사람이 10분 안에 거듭 저장하면 기록을 남기지 않고, 10분이 지나면 남긴다', async () => {
  const db = fakeD1({ seed: false });
  const [r1] = await pushDocs(db, A, [doc()], T0);
  const [r2] = await pushDocs(db, A, [doc({ baseSeq: r1.seq, at: T0 })], T0 + 599_999);
  assert.equal(history(db).length, 0);
  await pushDocs(db, A, [doc({ baseSeq: r2.seq, at: T0 + 1 })], T0 + 599_999 + 600_001);
  assert.equal(history(db).length, 1);
  assert.equal(history(db)[0].seq, r2.seq);
});

test('overrode는 overrode_seq로 적히고 변경 받기에 overrodeSeq로 나오며, 그때는 기록을 합치지 않는다', async () => {
  const db = fakeD1({ seed: false });
  const [r1] = await pushDocs(db, A, [doc()], T0);
  const [r2] = await pushDocs(db, A, [doc({ baseSeq: r1.seq, overrode: r1.seq, at: T0 })], T0 + MIN);
  assert.equal(r2.result, 'saved');
  assert.equal(current(db).overrode_seq, r1.seq);
  const { docs } = await changesSince(db, 0);
  assert.equal(docs[0].overrodeSeq, r1.seq);
  assert.equal(history(db).length, 1);
});

test('지금 판 이후 그 문서에 conflict 기록이 있으면 같은 사람이 10분 안에 저장해도 지난 판을 남긴다', async () => {
  const db = fakeD1({ seed: false });
  const [r1] = await pushDocs(db, A, [doc()], T0);
  const [r2] = await pushDocs(db, A, [doc({ baseSeq: r1.seq, at: T0 })], T0 + 11 * MIN);
  const before = history(db).length;
  const [c] = await pushDocs(db, B, [doc({ baseSeq: r1.seq, at: T0 + 2 })], T0 + 12 * MIN);
  assert.equal(c.result, 'conflict');
  await pushDocs(db, A, [doc({ baseSeq: r2.seq, at: T0 + 3 })], T0 + 13 * MIN);
  const replaced = history(db).filter((h) => h.outcome === 'replaced');
  assert.equal(replaced.length, before + 1);
  assert.equal(replaced.at(-1).seq, r2.seq);
});

test('미래 updatedAt은 서버 지금 시각으로 고쳐 적는다', async () => {
  const db = fakeD1({ seed: false });
  await pushDocs(db, A, [doc({ at: T0 + 60 * MIN })], T0);
  const row = current(db);
  assert.equal(row.updated_at, iso(T0));
  assert.equal(JSON.parse(row.body).updatedAt, iso(T0));
});

test('createdBy는 처음 저장한 사람으로 남는다', async () => {
  const db = fakeD1({ seed: false });
  const [r1] = await pushDocs(db, A, [doc()], T0);
  await pushDocs(db, B, [doc({ baseSeq: r1.seq, at: T0 })], T0 + MIN);
  const body = JSON.parse(current(db).body);
  assert.equal(body.createdBy, 'a@wolko.org');
  assert.equal(body.updatedBy, 'b@wolko.org');
});

test('validatePush: 틀린 kind·id·updatedAt, body.id 불일치, JSON 아님 → bad-request', () => {
  const ok = { schema: 1, docs: [doc()] };
  assert.equal(validatePush(ok).ok, true);
  assert.equal(validatePush(JSON.stringify(ok)).ok, true);
  for (const bad of [
    'not json',
    null,
    { docs: 'x' },
    { docs: [{ ...doc(), kind: 'note' }] },
    { docs: [{ ...doc(), id: 'bad id!' }] },
    { docs: [{ ...doc(), id: 'x'.repeat(65), body: songBody('x'.repeat(65), T0) }] },
    { docs: [{ ...doc(), updatedAt: 'yesterday' }] },
    { docs: [{ ...doc(), body: songBody('other', T0) }] },
    { docs: [{ ...doc(), baseSeq: -1 }] },
    { docs: [{ ...doc(), body: [] }] },
  ]) {
    assert.deepEqual(validatePush(bad), { ok: false, error: 'bad-request' }, JSON.stringify(bad)?.slice(0, 80));
  }
});

test('validatePush: 51문서 → too-many, body 1,000,001바이트 → too-large, 같은 kind:id 두 번 → duplicate', () => {
  const many = Array.from({ length: 51 }, (_, i) => doc({ id: `s${i}` }));
  assert.deepEqual(validatePush({ docs: many }), { ok: false, error: 'too-many' });
  const big = songBody('s1', T0);
  big.pad = 'x'.repeat(1_000_001 - new TextEncoder().encode(JSON.stringify({ ...big, pad: '' })).length);
  assert.equal(new TextEncoder().encode(JSON.stringify(big)).length, 1_000_001);
  assert.deepEqual(validatePush({ docs: [doc({ body: big })] }), { ok: false, error: 'too-large' });
  assert.deepEqual(validatePush({ docs: [doc(), doc()] }), { ok: false, error: 'duplicate' });
  assert.equal(validatePush({ docs: [doc(), doc({ kind: 'service' })] }).ok, true);
});

test('changesSince: 501문서면 첫 쪽 500개·more true·next는 500번째 seq, 둘째 쪽 1개·more false', async () => {
  const db = fakeD1({ seed: false });
  for (let i = 0; i < 501; i += 50) {
    const batch = Array.from({ length: Math.min(50, 501 - i) }, (_, j) => doc({ id: `s${i + j}` }));
    await pushDocs(db, A, batch, T0);
  }
  const p1 = await changesSince(db, 0);
  assert.equal(p1.docs.length, 500);
  assert.equal(p1.more, true);
  assert.equal(p1.next, p1.docs[499].seq);
  const p2 = await changesSince(db, p1.next);
  assert.equal(p2.docs.length, 1);
  assert.equal(p2.more, false);
  assert.equal(p2.next, p2.docs[0].seq);
  const p3 = await changesSince(db, p2.next);
  assert.deepEqual(p3, { docs: [], next: p2.next, more: false });
});

test('kind가 달라도 seq는 한 줄로 늘 커진다', async () => {
  const db = fakeD1({ seed: false });
  const media = { id: 'm1', hash: 'a'.repeat(64), ext: 'mp4', createdAt: iso(T0), updatedAt: iso(T0) };
  const service = { id: 'v1', name: '주일', items: [], createdAt: iso(T0), updatedAt: iso(T0) };
  const rs = await pushDocs(db, A, [doc(), doc({ kind: 'service', id: 'v1', body: service }), doc({ kind: 'media', id: 'm1', body: media })], T0);
  const seqs = rs.map((r) => r.seq);
  assert.deepEqual([...seqs].sort((a, b) => a - b), seqs);
  assert.equal(new Set(seqs).size, 3);
});

test('365일 지난 기록은 저장할 때 지운다', async () => {
  const db = fakeD1({ seed: false });
  const [r1] = await pushDocs(db, A, [doc()], T0);
  await pushDocs(db, B, [doc({ baseSeq: r1.seq, at: T0 })], T0 + MIN);
  assert.equal(history(db).length, 1);
  await pushDocs(db, A, [doc({ id: 's2' })], T0 + MIN + 366 * 24 * 60 * MIN);
  assert.equal(history(db).length, 0);
});

test('1년 넘게 그대로였던 판을 고치면 지난 판이 기록에 남는다', async () => {
  const db = fakeD1({ seed: false });
  const [r1] = await pushDocs(db, A, [doc()], T0);
  const later = T0 + 400 * 24 * 60 * MIN;
  await pushDocs(db, B, [doc({ baseSeq: r1.seq, at: later - MIN })], later);
  const h = history(db);
  assert.equal(h.length, 1);
  assert.equal(h[0].seq, r1.seq);
});

test('자기 판의 seq를 읽을 때 표 전체를 훑지 않는다', async () => {
  const seen = [];
  const db = fakeD1({ seed: false, spy: (sql) => seen.push(sql) });
  await pushDocs(db, A, [doc()], T0);
  const readback = seen.filter((sql) => /write_id\s*=/.test(sql) && /^\s*SELECT/i.test(sql));
  assert.ok(readback.length > 0);
  for (const sql of readback) {
    const plan = db.sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...Array(sql.match(/\?\d+/g).reduce((m, p) => Math.max(m, Number(p.slice(1))), 0)).fill('x'));
    assert.ok(!plan.some((p) => /^SCAN bp_(docs|history)\b/.test(p.detail)), `${sql}\n${JSON.stringify(plan)}`);
  }
});

test('저장 직후 자기 판을 찾지 못하면(같은 사람이 곧바로 다시 저장해 합쳐짐) 남의 seq가 아니라 conflict와 지금 판을 준다', async () => {
  const db = fakeD1({ seed: false });
  const wrapped = {
    ...db,
    prepare(sql) {
      const st = db.prepare(sql);
      if (!/write_id\s*=/.test(sql) || !/^\s*SELECT/i.test(sql)) return st;
      const empty = { first: async () => null, all: async () => ({ results: [] }), run: st.run };
      return { ...empty, bind: () => empty };
    },
  };
  const [r] = await pushDocs(wrapped, A, [doc()], T0);
  assert.equal(r.result, 'conflict');
  assert.equal(r.doc.seq, current(db).seq);
  assert.equal(history(db).filter((h) => h.outcome === 'conflict').length, 1);
});

test('changesSince: 본문을 다 읽기 전에 한 쪽의 끝을 정한다(본문을 읽는 쿼리에 seq 상한이 있다)', async () => {
  const seen = [];
  const db = fakeD1({ seed: false, spy: (sql) => seen.push(sql) });
  await pushDocs(db, A, [doc()], T0);
  seen.length = 0;
  await changesSince(db, 0);
  const full = seen.filter((sql) => /SELECT \*/.test(sql));
  assert.equal(full.length, 1);
  assert.match(full[0], /seq <= \?/);
});

test('changesSince: 한 쪽의 본문이 5,000,000바이트를 넘으면 거기서 끊는다', async () => {
  const db = fakeD1({ seed: false });
  for (let i = 0; i < 8; i++) await pushDocs(db, A, [doc({ id: `big${i}`, body: songBody(`big${i}`, T0 - MIN, { pad: 'x'.repeat(900_000) }) })], T0);
  const p1 = await changesSince(db, 0);
  assert.equal(p1.docs.length, 6);
  assert.equal(p1.more, true);
  const p2 = await changesSince(db, p1.next);
  assert.equal(p2.docs.length, 2);
  assert.equal(p2.more, false);
});

test('validatePush: 미디어 문서는 hash·ext·posterHash가 파일 이름으로 안전해야 한다', () => {
  const media = (o) => doc({ kind: 'media', id: 'm1', body: { id: 'm1', hash: 'a'.repeat(64), ext: 'mp4', kind: 'video', posterHash: null, updatedAt: iso(T0), ...o } });
  assert.equal(validatePush({ docs: [media({})] }).ok, true);
  assert.equal(validatePush({ docs: [media({ posterHash: 'b'.repeat(64) })] }).ok, true);
  for (const bad of [{ ext: 'png/../../x.plist' }, { hash: '../x' }, { ext: 'exe' }, { posterHash: '../p' }, { kind: 'audio' }, { hash: ['a'.repeat(64)] }, { posterHash: ['b'.repeat(64)] }]) {
    assert.deepEqual(validatePush({ docs: [media(bad)] }), { ok: false, error: 'bad-request' }, JSON.stringify(bad));
  }
});
