'use strict';
/**
 * 공유 책장 — 팀원이 올린 책을 홈페이지 서버에 두고 함께 고친다.
 *
 * 책은 서버(functions/api/sourcebook/books)에 한 권씩 있고, 저장할 때마다 판 번호(rev)가 오른다.
 * 고칠 때는 update(id, fn): 마지막으로 받은 판에 fn 으로 고친 것을 얹어 보내고, 그사이 다른 분이 저장해 판이 바뀌었으면
 * 서버가 돌려준 지금 판에 같은 fn 을 다시 얹어 보낸다. 그래서 fn 은 여러 번 불려도 되게(받은 책만 바꾸게) 써야 한다.
 * 이 컴퓨터 안에서는 한 책의 저장을 차례로 줄 세워, 번역 저장과 화면 고침이 서로 부딪치지 않게 한다.
 *
 * 마지막으로 받은 판은 사용자 폴더 shelf-cache 에도 적어 둔다 — 인터넷이 끊기면 그것을 보여 준다.
 * 끊긴 동안 고친 것(update 에 { op, payload } 를 함께 준 고침)은 그 판에 얹어 보여 주고, 보낼 목록(_outbox.json)에 적어 두었다가
 * 연결되면 적은 차례대로 보낸다 — 프로그램을 껐다 켜도 남는다. 보낼 때는 mutations[op](payload) 로 고침을 다시 만들어 지금 판에 얹는다.
 * 큰 파일(원본 문서, 책자 PDF)은 서버를 거쳐 NAS 에 올리고, 책의 files 목록에는 찾는 번호만 적는다.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TRANSIENT = new Set(['conflicts', 'undoRefused', 'applyConflict']);
/** 프로그램 안에서만 쓰는 값(_meta 등)은 서버에 보내지 않는다 */
function cleanProject(p) {
  const out = {};
  for (const [k, v] of Object.entries(p)) if (!k.startsWith('_') && !TRANSIENT.has(k)) out[k] = v;
  return out;
}
const clone = (x) => JSON.parse(JSON.stringify(x));
const KEEP_HISTORY = 20; // 문단마다 되돌리기 기록은 마지막 20개만
const KEEP_LOG = 300;    // 작업 기록은 마지막 300줄만
/** 책이 서버 한도(약 1.8MB)를 넘지 않게, 오래된 되돌리기 기록과 작업 기록을 덜어 낸다 (body 를 바꾼다) */
function trimProject(body) {
  for (const s of Array.isArray(body.sections) ? body.sections : []) {
    for (const b of Array.isArray(s.blocks) ? s.blocks : []) if (Array.isArray(b.history) && b.history.length > KEEP_HISTORY) b.history = b.history.slice(-KEEP_HISTORY);
  }
  if (Array.isArray(body.log) && body.log.length > KEEP_LOG) body.log = body.log.slice(-KEEP_LOG);
  return body;
}
const ID_RE = /^[a-z0-9-]{1,64}$/;
/** 잠깐 뒤 다시 하면 될 수 있는 오류 — 끊김, 서버 쪽 일시 오류, 너무 잦은 요청, 여러 분이 동시에 고침 */
const temporary = (err) => !!err && (err.status === 0 || err.status === 429 || err.status >= 500 || err.busy === true);

function createShelf({ api, cacheDir, device, mutations = {}, user = () => '', now = () => new Date().toISOString() }) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const cache = new Map(); // id → { rev, project, updatedBy, updatedAt, run, viewers }
  const queues = new Map();
  const file = (id) => {
    if (!ID_RE.test(String(id))) throw new Error('잘못된 책 id');
    return path.join(cacheDir, `${id}.json`);
  };
  const listFile = path.join(cacheDir, '_list.json');
  const outboxFile = path.join(cacheDir, '_outbox.json');
  const droppedFile = path.join(cacheDir, '_dropped.json');
  /**
   * 끊긴 동안 고친 것: [{ id, op, payload, at, key, email }] (적은 차례대로).
   * email 은 고친 사람 — 다른 계정으로 로그인하면 그 사람 이름으로 올라가지 않게, 고친 사람이 로그인했을 때만 보낸다
   */
  let outbox = [];
  try { outbox = JSON.parse(fs.readFileSync(outboxFile, 'utf8')).filter(x => x && ID_RE.test(String(x.id)) && mutations[x.op]); } catch { /* 없음 */ }
  function saveOutbox() {
    try { fs.writeFileSync(`${outboxFile}.tmp`, JSON.stringify(outbox)); fs.renameSync(`${outboxFile}.tmp`, outboxFile); } catch { /* */ }
  }
  const mine = (x) => !!x.email && x.email === user();
  const waiting = (id) => outbox.filter(x => x.id === id && mine(x)).length;
  /** 보낼 수 없게 된 고침도 버리지 않고 따로 적어 둔다 (사람이 찾아 다시 넣을 수 있게) */
  function keepDropped(item, err) {
    let list = [];
    try { list = JSON.parse(fs.readFileSync(droppedFile, 'utf8')); } catch { /* 없음 */ }
    list.push({ ...item, error: String((err && err.message) || err || ''), droppedAt: now() });
    try { fs.writeFileSync(droppedFile, JSON.stringify(list.slice(-200), null, 1)); } catch { /* */ }
  }

  function remember(id, entry) {
    cache.set(id, entry);
    try { const f = file(id); fs.writeFileSync(`${f}.tmp`, JSON.stringify(entry)); fs.renameSync(`${f}.tmp`, f); } catch { /* 캐시는 없어도 된다 */ }
  }
  function forget(id) { cache.delete(id); try { fs.rmSync(file(id), { force: true }); } catch { /* */ } }
  function fromDisk(id) { try { return JSON.parse(fs.readFileSync(file(id), 'utf8')); } catch { return null; } }
  /** 화면에 돌려줄 책: 본문 + _meta(판 번호, 마지막 고친 사람, 번역 중인 컴퓨터, 보는 사람) */
  function view(e, offline = false) {
    return Object.assign(clone(e.project), { _meta: { rev: e.rev, updatedBy: e.updatedBy || null, updatedAt: e.updatedAt || '', run: e.run || null, viewers: e.viewers || [], offline, unsent: waiting(e.project.id) } });
  }
  /** 한 책의 저장을 차례로 */
  function queued(id, task) {
    const prev = queues.get(id) || Promise.resolve();
    const next = prev.then(task, task);
    queues.set(id, next.catch(() => {}));
    return next;
  }
  const entryOf = (r) => ({ rev: r.rev, project: r.project, updatedBy: r.updatedBy, updatedAt: r.updatedAt, run: r.run, viewers: r.viewers });

  async function fetchEntry(id) {
    file(id); // 잘못된 id 는 서버에 묻기 전에 막는다
    const r = await api.getBook(id);
    const e = entryOf(r);
    remember(id, e);
    return e;
  }

  /** 판이 맞을 때까지 fn 을 얹어 저장 (최대 6번). 끊겼으면 status 0 오류 */
  async function apply(id, fn) {
    let e = cache.get(id) || fromDisk(id);
    // 끊긴 동안 고친 것을 얹어 둔 이 컴퓨터 판(local)은 서버 판이 아니므로, 그 위에 저장하지 않고 서버 것을 받아 얹는다
    if (!e || e.local) e = await fetchEntry(id);
    for (let attempt = 0; attempt < 6; attempt++) {
      const p = clone(e.project);
      if (fn(p) === false) return view(e);
      const body = trimProject(cleanProject(p));
      body.updatedAt = now();
      try {
        const r = await api.putBook(id, e.rev, body);
        e = { ...e, rev: r.rev, project: body, updatedAt: r.updatedAt, updatedBy: null };
        remember(id, e);
        return view(e);
      } catch (err) {
        if (err.status === 409 && err.body && err.body.project) { e = { ...e, rev: err.body.rev, project: err.body.project, updatedBy: err.body.updatedBy }; remember(id, e); continue; }
        throw err;
      }
    }
    throw Object.assign(new Error('여러 분이 동시에 이 책을 고치고 있어 저장하지 못했어요. 잠시 뒤 다시 해 주세요.'), { status: 409, busy: true });
  }

  /**
   * 이 책의 보낼 목록(지금 로그인한 사람 것)을 차례로 보낸다. 끊겼거나, 서버가 잠깐 답하지 못하거나, 로그인이 풀렸으면
   * 멈추고 남겨 둔다. 책이 지워졌거나 서버가 받지 않는 고침(너무 큼 등)만 목록에서 빼고 _dropped.json 에 따로 둔다.
   * @returns {{ sent, dropped }}
   */
  async function drain(id) {
    let sent = 0, dropped = 0, fetched = false;
    for (const item of outbox.filter(x => x.id === id && mine(x))) {
      try {
        // 끊긴 동안 얹어 둔 판은 서버 판이 아니므로, 처음 하나를 보내기 전에 서버 것을 받아 그 위에 다시 얹는다
        if (!fetched) { await fetchEntry(id); fetched = true; }
        await apply(id, mutations[item.op](item.payload, item));
        sent++;
      } catch (err) {
        if (temporary(err) || err.status === 401) throw err;
        keepDropped(item, err);
        dropped++;
      }
      outbox = outbox.filter(x => x !== item);
      saveOutbox();
    }
    return { sent, dropped };
  }

  const shelf = {
    device,
    newId: () => `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,

    /** 책장 목록. 인터넷이 끊기면 마지막으로 받은 목록을 { offline: true } 로 */
    async list() {
      try {
        const r = await api.listBooks();
        try { fs.writeFileSync(listFile, JSON.stringify(r.books)); } catch { /* */ }
        return { books: r.books, me: r.me, offline: false };
      } catch (e) {
        if (e.status !== 0) throw e;
        let books = [];
        try { books = JSON.parse(fs.readFileSync(listFile, 'utf8')); } catch { /* */ }
        return { books, offline: true };
      }
    },

    /** 서버에서 새로 받는다. 끊겼으면 마지막으로 받은 판을 읽기 전용으로 */
    async load(id) {
      // 끊긴 동안 고친 것이 남아 있으면 먼저 보낸다 (안 그러면 받아 온 서버 판이 그 고침을 잠깐 가린다)
      if (waiting(id)) await queued(id, () => drain(id)).catch(() => {});
      try { return view(await fetchEntry(id)); }
      catch (e) {
        if (e.status !== 0) throw e;
        const cached = cache.get(id) || fromDisk(id);
        if (cached) return view(cached, true);
        throw e;
      }
    },

    /** 마지막으로 받은 판(없으면 받아 온다) — 미리보기처럼 자주 읽는 곳에서 쓴다 */
    async current(id) {
      const e = cache.get(id);
      // 이 컴퓨터 판(local)은 그 고침을 한 사람에게만 보인다 — 다른 계정이면 서버 것을 받아 온다
      return e && !(e.local && !waiting(id)) ? view(e) : shelf.load(id);
    },

    /** 다른 분이 고쳤는지 본다. 같으면 { same, run, viewers }, 바뀌었으면 { project } */
    async poll(id, rev) {
      // 끊긴 동안 고친 것이 남아 있으면 먼저 보낸다 (안 그러면 서버 판이 내 고침을 가린다)
      if (waiting(id)) { await queued(id, () => drain(id)); rev = 0; }
      const r = await api.getBook(id, rev);
      const e = cache.get(id);
      if (r.same) {
        if (e) Object.assign(e, { run: r.run, viewers: r.viewers });
        return { same: true, run: r.run || null, viewers: r.viewers || [], rev: r.rev };
      }
      const next = entryOf(r);
      remember(id, next);
      return { project: view(next) };
    },

    /** 새 책. 이미 같은 책이 있으면(예전 컴퓨터 책을 다시 올린 경우) 서버 것을 받아 온다 */
    async create(project, { auto = false } = {}) {
      const body = trimProject(clone(cleanProject(project)));
      body.updatedAt = now();
      try {
        const r = await api.createBook(body, auto ? { auto: true } : undefined);
        const e = { rev: r.rev, project: body, updatedAt: r.updatedAt, updatedBy: null, run: null, viewers: [] };
        remember(body.id, e);
        return view(e);
      } catch (err) {
        if (err.status === 409 && err.body && err.body.exists && !err.body.deleted) return view(await fetchEntry(body.id));
        throw err;
      }
    },

    /**
     * 고쳐서 저장. fn(project) 은 받은 책을 바꾸고, 저장할 것이 없으면 false 를 돌려준다.
     * 다른 분이 먼저 저장했으면 지금 판에 fn 을 다시 얹는다 (최대 6번)
     */
    update(id, fn, keep) {
      return queued(id, async () => {
        file(id);
        try {
          if (waiting(id)) await drain(id);
          return await apply(id, fn);
        } catch (err) {
          if (!temporary(err)) throw err;
          // 끊겼거나 서버가 잠깐 답하지 못했다: 되살릴 수 있는 고침이면 이 컴퓨터 판에 얹고, 되면 보내도록 적어 둔다
          const e = cache.get(id) || fromDisk(id);
          const email = user();
          if (!keep || !mutations[keep.op] || !e || !email) {
            if (err.status === 0) throw Object.assign(new Error('인터넷 연결이 없어 저장하지 못했어요. 연결되면 다시 해 주세요.'), { status: 0 });
            throw err;
          }
          const item = { id, op: keep.op, payload: keep.payload, at: now(), key: crypto.randomBytes(6).toString('hex'), email };
          const p = clone(e.project);
          if (fn(p) === false) return view(e, true);
          outbox.push(item);
          saveOutbox();
          const next = { ...e, project: cleanProject(p), local: true };
          remember(id, next);
          return view(next, true);
        }
      });
    },

    /** 끊긴 동안 고친 것(지금 로그인한 사람 것)을 모두 보내 본다. @returns {{ sent, dropped, left, ids }} */
    async flush() {
      const ids = [...new Set(outbox.filter(mine).map(x => x.id))];
      let sent = 0, dropped = 0;
      const done = [];
      for (const id of ids) {
        try { const r = await queued(id, () => drain(id)); sent += r.sent; dropped += r.dropped; if (r.sent || r.dropped) done.push(id); }
        catch (err) { if (temporary(err) || err.status === 401) break; }
      }
      return { sent, dropped, left: outbox.filter(mine).length, ids: done };
    },
    pending: () => outbox.filter(mine).length,

    /** nasGone: NAS 책 폴더가 사라져 앱이 내린다 (폴더가 다시 오면 자동으로 되살아난다) */
    async remove(id, { nasGone = false } = {}) { await (nasGone ? api.deleteBook(id, { nasGone: true }) : api.deleteBook(id)); forget(id); },

    /** 번역·다듬기 자리 잡기: start → { ok } 또는 { busy } */
    async runLock(id, action, kind) {
      try { return await api.runLock(id, { action, kind, device }); }
      catch (e) { if (e.status === 409 && e.body && e.body.busy) return { busy: e.body.busy, error: e.message }; throw e; }
    },

    presence: (bookId, editing) => api.presence({ device, bookId: bookId || null, ...(bookId && editing ? { editing } : {}) }),

    /** 원본·책자 PDF 를 NAS 에 올리고 책의 files 목록에 적는다 */
    async uploadFile(id, filePath, kind) {
      const bytes = fs.readFileSync(filePath);
      const entry = await api.uploadFile(id, { name: path.basename(filePath), kind, bytes });
      return shelf.update(id, (p) => {
        p.files = (Array.isArray(p.files) ? p.files : []).filter(f => f && f.key !== entry.key);
        p.files.push(entry);
      });
    },

    /** NAS 에 둔 파일을 받아 dir 에 저장하고 그 경로를 돌려준다 (같은 이름이 있으면 (2), (3)…) */
    async downloadFile(id, entry, dir) {
      const bytes = await api.downloadFile(id, entry.key);
      const safe = String(entry.name || 'file').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'file';
      const ext = path.extname(safe);
      const stem = safe.slice(0, safe.length - ext.length);
      let target = path.join(dir, safe);
      for (let i = 2; fs.existsSync(target); i++) target = path.join(dir, `${stem} (${i})${ext}`);
      fs.writeFileSync(target, bytes);
      return target;
    },
  };
  return shelf;
}

module.exports = { createShelf, cleanProject, trimProject, temporary };
