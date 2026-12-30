'use strict';
/**
 * WOLKO Publisher (예전 이름 월코 소스북) — 메인 프로세스.
 * 파일 읽기, 서버 통신(로그인 토큰은 운영체제 보안 저장소로 암호화), 공유 책장(책 글은 홈페이지 서버, 원본·PDF 는 NAS),
 * 번역 진행, 책자 PDF, 자동 업데이트.
 */
const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell, Menu, net, utilityProcess, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { parseFile, pdfSampleText } = require('./lib/parse');
const { organize, stats, isKoreanDoc, keepKorean } = require('./lib/organize');
const { batches, reviseBatches, previousContext } = require('./lib/chunk');
const { createShelf } = require('./lib/shelf');
const { findBlock, newCid, patchFn, commentFn, applyCommentFn, chatEditFn, chatUndoFn } = require('./lib/edits');
const { createApi } = require('./lib/api');
const { buildBookletHtml, THEMES, unitCount: unitCountOf } = require('./lib/booklet');
const E = require('./lib/editions');
const { buildEditionHtml, bookFileLabel } = require('./lib/editionBooklet');
const F = require('./lib/finished');
const EN = require('./lib/editednas');
const H = require('./lib/htmlbook');
const D = require('./lib/designs');
const FD = require('./lib/findesign');
// 사용자 결정 2026-12-19: 앱에서 「디자인 만들기」(디자인 색 입히기)를 뺐다. 화면(renderer/app.js)도 같은 이름으로 끈다
const DESIGN_OFF = true;
const { templateSvg } = require('./lib/templatesvg');
const { createColorCache } = require('./lib/pdfcolorcache');
const M = require('./lib/manuscript');
const pybuild = require('./lib/pybuild');
const MP = require('./lib/modulepack');
const { runPool, createLimiter } = require('./lib/pool');
// Claude 요청(번역·다듬기 묶음)을 한꺼번에 몇 개까지 보낼지 — 하나씩 차례로 보내면 묶음마다 몇 분씩 기다려 너무 느리다
const PARALLEL = 3;

// 원고 틀이 성경 저장본(bib/)에 없는 장을 받으려 하면 앱 본체가 받아 넣는다 (숨은 창은 인터넷·프로그램 실행이 막혀 있다)
const fetchChapters = require('./lib/bibfetch').createFetcher((url, init) => net.fetch(url, init));
pybuild.setFetcher(fetchChapters);

let win;
let shelf;
let device = '';
// 화면에 보이는 이름은 WOLKO Publisher (0.1.8부터). 예전 이름 '월코 소스북'은 이어 쓰기 위해 두 군데 남긴다:
// - 사용자 폴더: 작업·설정·로그인이 그대로 이어지도록 예전 폴더를 그대로 쓴다
// - 켜질 때의 앱 이름: 맥 키체인에 둔 로그인 암호 열쇠의 이름이 이것으로 정해진다. 준비가 끝난 뒤(아래 whenReady) 새 이름으로 바꾼다
const APP_NAME = 'WOLKO Publisher';
app.setName('월코 소스북');
app.setPath('userData', path.join(app.getPath('appData'), '월코 소스북'));
// 시험용: 사용자 폴더를 따로 쓰게 한다
if (process.env.SOURCEBOOK_USER_DATA) app.setPath('userData', process.env.SOURCEBOOK_USER_DATA);
const userDir = () => app.getPath('userData');
const settingsFile = () => path.join(userDir(), 'settings.json');
const tokenFile = () => path.join(userDir(), 'session.bin');

function readSettings() { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; } }
function writeSettings(s) { fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2)); }
async function readToken() {
  try {
    const buf = fs.readFileSync(tokenFile());
    if (buf.subarray(0, 6).toString() === 'plain:') return buf.subarray(6).toString('utf8');
    return (await safeStorage.decryptStringAsync(buf)).result;
  } catch { return ''; }
}
async function writeToken(t) {
  if (!t) { fs.rmSync(tokenFile(), { force: true }); return; }
  // 운영체제 보안 저장소(맥 키체인, 윈도우 DPAPI)로 암호화해 둔다. 쓸 수 없는 환경에서만 그대로 둔다.
  const enc = await safeStorage.isAsyncEncryptionAvailable().catch(() => false);
  fs.writeFileSync(tokenFile(), enc ? await safeStorage.encryptStringAsync(t) : Buffer.concat([Buffer.from('plain:'), Buffer.from(t, 'utf8')]));
}
let tokenCache = null;
const getToken = () => tokenCache || '';

const api = createApi({ getServer: () => readSettings().server, getToken });
// 디자인 표지 그림 (서버가 Gemini 로 그린 것을 받아 둔다 — lib/designart.js). 인쇄용은 긴 변 2400px JPEG, 목록용 작은 그림 따로
const { createDesignArt } = require('./lib/designart');
const designArt = createDesignArt({
  dir: () => path.join(userDir(), 'design-art'),
  fetchArt: (id, o) => api.designArt(id, o),
  convert: async (buf) => {
    const img = nativeImage.createFromBuffer(Buffer.from(buf));
    if (img.isEmpty()) throw new Error('받은 표지 그림을 열지 못했어요.');
    const { width, height } = img.getSize();
    const fit = (max) => (Math.max(width, height) > max ? img.resize(width >= height ? { width: max, quality: 'best' } : { height: max, quality: 'best' }) : img);
    return { full: fit(2400).toJPEG(88), thumb: fit(480).toJPEG(80) };
  },
});
/** 책 디자인의 표지 그림 주소 (없으면 '') */
const coverPhotoOf = (project) => designArt.coverPhoto(D.bookDesign((project && project.booklet) || {}));
const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 980, minHeight: 640,
    title: APP_NAME,
    backgroundColor: '#f6f8f9',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // 처음부터 화면 크기에 맞춰 크게 연다
  if (!process.env.SOURCEBOOK_USER_DATA) win.maximize();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // 닫기 전에 화면에 남은 입력을 저장한다 (최대 3초 기다림)
  let flushed = false;
  win.on('close', (e) => {
    if (flushed || win.webContents.isDestroyed()) return;
    e.preventDefault();
    // 창 닫기를 막으면 진행 중이던 종료도 멈추므로, 끄던 중이었으면 저장한 뒤 다시 끈다
    flushRenderer(win).finally(() => { flushed = true; if (quitRequested) app.quit(); else if (!win.isDestroyed()) win.close(); });
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

/** 화면에 「아직 저장하지 않은 입력을 저장해 달라」고 하고 끝나기를 기다린다 */
function flushRenderer(w, limitMs = 5000) {
  return new Promise((resolve) => {
    const token = crypto.randomUUID();
    const done = (_e, t) => { if (t !== token) return; ipcMain.removeListener('app:flushed', done); clearTimeout(timer); resolve(); };
    const timer = setTimeout(() => { ipcMain.removeListener('app:flushed', done); resolve(); }, limitMs);
    ipcMain.on('app:flushed', done);
    w.webContents.send('app:flush', token);
  });
}

// ── 공유 책장 (책 글은 홈페이지 서버, 원본·책자 PDF 는 서버를 거쳐 NAS) ─────────────
/**
 * 문서 하나를 읽어 팀 책장에 새 책으로 올린다. from = NAS 모듈에서 가져왔으면 { module, path }.
 * 이미 한국어로 된 문서는 한국어 문단을 그대로 옮겨 둔다 (영어 문단만 번역하고, 남은 것이 없으면 바로 두 판 엮기로 넘어간다)
 */
async function importFile(file, { from, parsed } = {}) {
  const { blocks, images, scanned } = parsed || await parseFile(file);
  if (scanned || !blocks.length) throw new Error('이 파일에서 글자를 찾지 못했어요. 스캔한 PDF 라면 Word 파일이나 글자가 있는 PDF 로 올려 주세요.');
  const base = path.basename(file, path.extname(file));
  const { docTitle, sections } = organize(blocks, base);
  const korean = isKoreanDoc(sections);
  const kept = korean ? keepKorean(sections) : null;
  const count = `장 ${sections.length}개, 문단 ${sections.reduce((n, s) => n + s.blocks.length, 0)}개로 정리`;
  const project = {
    id: shelf.newId(), title: docTitle || base, sourceName: path.basename(file), createdAt: new Date().toISOString(),
    stage: 'organized', images, sections, notes: [], files: [], booklet: { theme: await pickTheme(), title: '', subtitle: '', series: '', originalCredit: 'Word of Life Fellowship', team: '월코 미디어·소스 팀' },
    log: [{ at: new Date().toISOString(), text: `${path.basename(file)} 올림${from ? ` (NAS 모듈 ${from.module})` : ''} · ${count}${!kept ? '' : kept.left ? ` · 한국어 문단 ${kept.kept}개는 그대로 옮기고 영어 문단 ${kept.left}개만 번역` : ' · 한국어 문서라 번역하지 않고 그대로 옮김'}` }],
  };
  if (korean) { project.sourceLang = 'ko'; project.titleKo = project.title; }
  if (from) project.from = { module: String(from.module || ''), path: String(from.path || '') };
  const saved = await shelf.create(project);
  // 원본 문서는 NAS 에 둔다 (못 올려도 책은 그대로 쓸 수 있다)
  shelf.uploadFile(project.id, file, 'source')
    .then((p) => send('shelf:changed', { id: project.id, rev: p._meta.rev }))
    .catch((e) => send('shelf:notice', { message: `원본 파일은 NAS 에 올리지 못했어요: ${e.message}` }));
  return saved;
}

/**
 * 일반 PDF 넣기 — 먼저 글을 훑어(쪽·문단·말) 알려 주고, 그대로 책장에 넣을지(완성본, PDF 모양 그대로)
 * 내용을 다시 짤지(글을 뽑아 번역하고 12과 공과·4주 강의안 등으로 엮기) 묻는다. 글자가 없는 PDF 는 그대로 넣기만 된다.
 */
async function importPdf(file) {
  const name = path.basename(file);
  send('shelf:notice', { message: `「${name}」을(를) 훑어보는 중이에요…` });
  let parsed = null;
  try { parsed = await parseFile(file); } catch { parsed = null; }
  const blocks = (parsed && parsed.blocks) || [];
  const hasText = !!parsed && !parsed.scanned && blocks.length > 0;
  const korean = hasText && isKoreanDoc([{ blocks: blocks.map(b => ({ src: b.text })) }]);
  const chars = blocks.reduce((n, b) => n + String(b.text || '').length, 0);
  const heads = blocks.filter(b => b.type === 'heading').slice(0, 4).map(b => String(b.text).trim().slice(0, 40)).filter(Boolean);
  const detail = hasText
    ? `${korean ? '한국어' : '영어'} 문서 · 문단 ${blocks.length}개 · 글자 약 ${Math.round(chars / 100) * 100}자${heads.length ? `\n제목들: ${heads.join(' / ')}` : ''}\n\n`
      + '「그대로 책장에 넣기」는 PDF 를 뜯지 않고 지금 모양 그대로 완성본으로 꽂아요.\n'
      + `「내용 다시 짜기」는 글을 뽑아 ${korean ? '' : '번역하고 '}앱 틀로 새로 엮어요(12과 교사용·초등용·중고등용, 4주 강의안, 코어 트레이닝판).`
    : '글자를 찾지 못했어요(스캔한 PDF 같아요). 내용을 다시 짤 수는 없고, 그대로 책장에 넣을 수 있어요.';
  const buttons = hasText ? ['내용 다시 짜기', '그대로 책장에 넣기', '그만두기'] : ['그대로 책장에 넣기', '그만두기'];
  const { response } = await dialog.showMessageBox(win, { type: 'question', buttons, defaultId: 0, cancelId: buttons.length - 1, noLink: true, message: `「${name}」을(를) 어떻게 넣을까요?`, detail });
  const pick = buttons[response];
  if (pick === '그만두기') return { ok: false, canceled: true, file: name };
  if (pick === '내용 다시 짜기') return { ok: true, project: await importFile(file, { parsed }) };
  return { ok: true, finished: true, project: await makeLocalFinished(file, { korean }) };
}
/** 이 컴퓨터의 PDF 를 그대로 완성본으로 — 파일을 책에 올리고(NAS 책 파일), 완성본 판 하나로 적는다 */
async function makeLocalFinished(file, { korean = false } = {}) {
  const now = new Date().toISOString();
  const name = path.basename(file);
  const title = path.basename(file, path.extname(file)).trim() || name;
  const project = {
    id: shelf.newId(), title, titleKo: title, sourceName: name, createdAt: now, stage: 'finished', ...(korean ? { sourceLang: 'ko' } : {}),
    images: 0, sections: [], notes: [], files: [],
    booklet: { theme: await pickTheme(), title: '', subtitle: '', series: '', originalCredit: '', team: '월코 미디어·소스 팀' },
    finished: { local: true, ref: '', single: true, items: [], checkedAt: now },
    log: [{ at: now, text: `${name} 을(를) 그대로 책장에 넣음 (완성본)` }],
  };
  await shelf.create(project);
  let saved;
  try { saved = await shelf.uploadFile(project.id, file, 'source'); } catch (e) {
    await shelf.remove(project.id).catch(() => {});
    throw new Error(`PDF 를 NAS 에 올리지 못해 넣지 않았어요: ${e.message}`);
  }
  const entry = [...((saved && saved.files) || [])].reverse().find(f => f && f.kind === 'source' && f.name === name);
  if (!entry || !/^private-[a-f0-9-]{36}\.pdf$/.test(entry.key)) {
    await shelf.remove(project.id).catch(() => {});
    throw new Error('올린 PDF 를 찾지 못했어요. 다시 넣어 주세요.');
  }
  const size = entry.size || fs.statSync(file).size;
  return shelf.update(project.id, (p) => {
    p.finished = { ...p.finished, items: [{ path: bookFilePath(p.id, entry.key, name), key: entry.key, name, size, mtime: '', label: '책자', print: false }] };
  });
}

/**
 * 모듈 넣기 — 본부에서 통째로 받은 폴더나 zip 하나를 살펴, 그 안의 모듈마다 책(프로젝트) 한 권을 만든다 (lib/modulepack.js).
 * 과마다 교사용 대본·인도 가이드·학생 노트·부모님 편지를 한 책의 장으로 합치고, 「책 전체 지시」에 모듈 구성(과 수 그대로 등)을 적어
 * 번역과 두 판 엮기가 따르게 한다. 원본 문서와 표지 그림은 NAS 에 올려 둔다.
 * @returns {Promise<{ ok, project?, note?, file?, error? }[]>}
 */
async function importModule(src) {
  const tmpRoot = path.join(app.getPath('temp'), 'wolko-module-import');
  fs.mkdirSync(tmpRoot, { recursive: true });
  const work = fs.mkdtempSync(path.join(tmpRoot, 'm-'));
  const out = [];
  send('shelf:notice', { message: `「${path.basename(src)}」 모듈을 살펴보는 중이에요…` });
  try {
    const groups = await MP.scanSource(src, work);
    for (const g of groups) {
      // 한 모듈이 잘못돼도 앞서 만든 책과 다음 모듈은 그대로 둔다
      try {
        const mod = MP.analyzeModule(g.files, g.name || path.basename(src));
        if (!mod.lessons.length) { out.push({ ok: false, file: g.name || path.basename(src), error: '이 묶음에서 책으로 엮을 문서(Word·PDF)를 찾지 못했어요.' }); continue; }
        const read = await MP.readModule(mod);
        const { images, failed } = read;
        if (!read.sections.length) { out.push({ ok: false, file: mod.title, error: `문서를 읽지 못했어요. ${failed.slice(0, 3).join(' / ')}` }); continue; }
        // 번역을 마친 책이 서버 한도를 넘을 것 같으면 덜 필요한 문서(부모님 편지 → 인도 가이드)부터 뺀다
        const fit = MP.fitBook(read.sections);
        const sections = fit.sections;
        // NAS 에는 책에서 뺀 문서까지 원본을 모두 둔다
        const uploads = [...mod.lessons.flatMap(l => MP.ROLES.map(r => l.docs[r]).filter(Boolean)), ...mod.art.slice(0, 1)].map(d => d.abs).filter(Boolean);
        for (const l of mod.lessons) for (const r of fit.dropped) delete l.docs[r];
        const fitNote = fit.dropped.length ? ` · 책이 너무 커지지 않게 ${fit.dropped.map(r => MP.ROLE_LABEL[r]).join('·')}는 넣지 않음` : '';
        const bigNote = fit.tooBig ? ' · 그래도 커서 번역 뒤 저장 한도에 걸릴 수 있어요 (모듈을 둘로 나눠 넣어 주세요)' : '';
        // 이미 한국어로 옮긴 모듈(NAS 원고 등)은 한국어 문단을 그대로 둔다
        const korean = isKoreanDoc(sections);
        const kept = korean ? keepKorean(sections) : null;
        const note = MP.summary(mod) + fitNote + bigNote;
        const at = new Date().toISOString();
        const project = {
          id: shelf.newId(), title: mod.title, sourceName: path.basename(src), createdAt: at,
          stage: 'organized', images, sections, notes: [], files: [], instruction: MP.instructionFor(mod), module: MP.moduleInfo(mod, path.basename(src)),
          booklet: { theme: await pickTheme(), title: '', subtitle: '', series: '', originalCredit: 'Word of Life Fellowship', team: '월코 미디어·소스 팀' },
          log: [{ at, text: `모듈 넣음 (${path.basename(src)}) · ${note} · 장 ${sections.length}개, 문단 ${sections.reduce((n, s) => n + s.blocks.length, 0)}개로 정리${kept ? ` · 한국어 문단 ${kept.kept}개는 그대로 옮김` : ''}${failed.length ? ` · 읽지 못한 문서 ${failed.length}개: ${failed.join(' / ')}` : ''}` }],
        };
        if (korean) { project.sourceLang = 'ko'; project.titleKo = project.title; }
        const saved = await shelf.create(project);
        out.push({ ok: true, project: saved, note, failed });
        // 원본 문서와 표지 그림은 NAS 에 둔다 (차례로, 못 올려도 책은 그대로 쓸 수 있다)
        // 푼 자리는 곧 지우므로 올릴 파일은 따로 옮겨 둔다 (이름이 같은 파일이 덮이지 않게 하나씩 폴더에). 못 옮겨도 책은 이미 만들어졌다
        const copies = path.join(tmpRoot, `up-${project.id}`);
        let queued = [];
        try {
          queued = uploads.map((f, i) => { const dir = path.join(copies, String(i)); fs.mkdirSync(dir, { recursive: true }); const c = path.join(dir, path.basename(f)); fs.copyFileSync(f, c); return c; });
        } catch (e) {
          send('shelf:notice', { message: `「${mod.title}」 원본 파일을 NAS 에 올릴 준비를 하지 못했어요 (${e.message}). 책은 그대로 쓸 수 있어요.` });
          queued = [];
          fs.rm(copies, { recursive: true, force: true }, () => {});
        }
        if (queued.length) (async () => {
          let last = null;
          const missed = [];
          for (const f of queued) {
            try { last = await shelf.uploadFile(project.id, f, 'source'); } catch (e) { missed.push(`${path.basename(f)} (${e.message})`); }
          }
          if (last) send('shelf:changed', { id: project.id, rev: last._meta.rev });
          if (missed.length) send('shelf:notice', { message: `「${mod.title}」 원본 파일 ${missed.length}개는 NAS 에 올리지 못했어요. 책은 그대로 쓸 수 있어요.` });
          fs.rm(copies, { recursive: true, force: true }, () => {});
        })();
      } catch (e) { out.push({ ok: false, file: g.name || path.basename(src), error: e.message }); }
    }
  } finally {
    fs.rm(work, { recursive: true, force: true }, () => {});
  }
  return out;
}
const isModuleSource = (p) => { try { return fs.statSync(p).isDirectory() || path.extname(p).toLowerCase() === '.zip'; } catch { return false; } };

/** 로그인해야 공유 책장을 쓸 수 있다 */
function needLogin() { if (!getToken()) throw Object.assign(new Error('월코 포탈 계정으로 로그인하면 팀 책장이 보여요.'), { status: 401 }); }

ipcMain.handle('project:list', async () => {
  if (!getToken()) return { books: [], loggedOut: true, device };
  const r = await shelf.list();
  return { ...r, device };
});
ipcMain.handle('project:load', (_e, id) => { needLogin(); return shelf.load(id); });
// 다른 분이 고쳤는지 확인 (편집 화면이 몇 초마다 부른다)
ipcMain.handle('project:poll', (_e, { id, rev }) => { needLogin(); return shelf.poll(id, rev); });
// 지금 보고 있는 책을 알린다 (책장 표지와 편집 화면에 "함께 보는 중"으로 보인다)
// editing = 오른쪽 칸에 열어 둔 글(글 토막 열쇠 '파일:자리') — 다른 분 화면에 「○○ 님이 고치는 중」으로 보인다
let openBook = null, openEditing = null;
function sendPresence() { if (shelf && getToken()) shelf.presence(openBook, openEditing).catch(() => {}); }
ipcMain.handle('project:presence', (_e, id, editing) => {
  openBook = id || null;
  openEditing = openBook && typeof editing === 'string' ? editing.slice(0, 200) : null;
  sendPresence();
  return true;
});
setInterval(sendPresence, 30 * 1000);
// 끊긴 동안 고친 것이 있으면 15초마다 보내 본다 (연결되면 저절로 올라간다)
let flushing = false;
async function flushOutbox() {
  if (!shelf || flushing || !getToken() || !shelf.pending()) return;
  flushing = true;
  try {
    const r = await shelf.flush();
    if (r.sent) send('shelf:notice', { message: `다시 연결돼, 끊긴 동안 고친 내용 ${r.sent}건을 팀 책장에 올렸어요.`, refresh: true });
    if (r.dropped) send('shelf:notice', { message: `끊긴 동안 고친 내용 ${r.dropped}건은 책이 지워졌거나 서버가 받지 않아 올리지 못했어요. 쓴 글은 이 컴퓨터에 따로 남겨 두었어요 (shelf-cache/_dropped.json).`, refresh: true });
    for (const id of r.ids) send('shelf:changed', { id });
  } catch { /* 다음에 다시 */ } finally { flushing = false; }
}
setInterval(flushOutbox, 15 * 1000);

// 화면에서 고친 것만 합친다 — 번역이 도는 중이거나 다른 분이 고치는 중에도 서로 덮어쓰지 않게 (lib/edits.js)
/** 끊긴 동안 적어 둔 고침을 연결된 뒤 다시 만드는 법 */
const MUTATIONS = {
  patch: (payload) => patchFn(payload, [], { replay: true }),
  comment: (payload) => commentFn(payload),
  editionEdit: (payload) => editionEditFn(payload, {}, { replay: true }),
};

ipcMain.handle('project:patch', async (_e, { id, blocks = [], sections = [], booklet, instruction }) => {
  needLogin();
  const payload = { blocks, sections, booklet, instruction };
  const conflicts = [];
  const saved = await shelf.update(id, patchFn(payload, conflicts), { op: 'patch', payload });
  return conflicts.length ? Object.assign(saved, { conflicts }) : saved;
});
ipcMain.handle('project:remove', async (_e, id) => {
  needLogin();
  const c = running.get(id);
  if (c) c.abort();
  await shelf.remove(id);
  return true;
});
ipcMain.handle('project:import', async (_e, filePath) => {
  needLogin();
  let files = filePath ? [filePath] : null;
  if (!files) {
    const r = await dialog.showOpenDialog(win, { title: '번역할 문서 올리기', properties: ['openFile', 'multiSelections'], filters: [{ name: '문서·모듈 zip', extensions: ['docx', 'txt', 'md', 'zip'] }] });
    if (r.canceled) return [];
    files = r.filePaths;
  }
  const out = [];
  for (const f of files) {
    try {
      if (isModuleSource(f)) out.push(...await importModule(f));
      // 사용자 결정 2026-12-19: 앱에는 PDF 를 넣지 않는다 (PDF 는 확인용. 책은 HTML 로 만들어 「HTML 책 올리기」로)
      else if (F.isPdf(f)) out.push({ ok: false, file: path.basename(f), error: 'PDF 는 앱에 넣지 않아요. 책은 HTML 로 만들어 「HTML 책 올리기」로 올려 주세요.' });
      else out.push({ ok: true, project: await importFile(f) });
    } catch (e) { out.push({ ok: false, file: path.basename(f), error: e.message }); }
  }
  return out;
});
// 모듈 넣기: 본부에서 받은 폴더나 zip 을 여러 개 골라 모듈마다 책 한 권씩 (윈도우는 폴더만 고를 수 있어 zip 은 끌어다 놓는다)
ipcMain.handle('project:importModules', async () => {
  needLogin();
  const mac = process.platform === 'darwin';
  const r = await dialog.showOpenDialog(win, {
    title: '모듈 넣기 — 본부에서 받은 폴더나 zip 을 고르세요 (여러 개 가능)',
    properties: mac ? ['openFile', 'openDirectory', 'multiSelections'] : ['openDirectory', 'multiSelections'],
    filters: mac ? [{ name: '모듈 (폴더·zip)', extensions: ['zip'] }] : undefined,
  });
  if (r.canceled) return [];
  const out = [];
  for (const f of r.filePaths) {
    try { out.push(...await importModule(f)); }
    catch (e) { out.push({ ok: false, file: path.basename(f), error: e.message }); }
  }
  return out;
});
// ── NAS 모듈 (Translations 폴더): 홈페이지 서버를 거쳐 목록을 보고, 파일을 받거나 그 파일로 책을 만든다 ─────────────
const modulesCacheFile = () => path.join(userDir(), 'modules-cache.json');
ipcMain.handle('modules:list', async () => {
  if (!getToken()) return { configured: false, modules: [], loggedOut: true };
  try {
    const r = await api.listModules();
    try { fs.writeFileSync(modulesCacheFile(), JSON.stringify({ server: readSettings().server, ...r })); } catch { /* */ }
    return r;
  } catch (e) {
    // 끊겼거나 NAS 가 꺼져 있으면 마지막으로 받은 목록을 보여 준다 (받기·책 만들기는 연결되면)
    let cached = null;
    try { cached = JSON.parse(fs.readFileSync(modulesCacheFile(), 'utf8')); } catch { /* 없음 */ }
    // 로그인이 풀렸으면 칸을 숨긴다 (책장이 다시 로그인하라고 알린다)
    if (e.status === 401) return { configured: false, modules: [], loggedOut: true };
    if (cached && cached.server === readSettings().server && cached.configured) return { ...cached, stale: true, error: e.message };
    // 서버가 「NAS 에 닿지 못함」이라고 답했으면 칸은 보이고 오류를 알린다. 끊김·옛 서버(길 없음)면 칸을 숨긴다
    return { configured: [500, 502, 503].includes(e.status), modules: [], error: e.message };
  }
});
/** 같은 이름이 있으면 (2), (3)… 을 붙인 경로 */
function freeName(dir, name) {
  const safe = String(name || 'file').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'file';
  const ext = path.extname(safe);
  const stem = safe.slice(0, safe.length - ext.length);
  let target = path.join(dir, safe);
  for (let i = 2; fs.existsSync(target); i++) target = path.join(dir, `${stem} (${i})${ext}`);
  return target;
}
const moduleFileName = (p) => String(p || '').split('/').pop();
ipcMain.handle('modules:download', async (_e, { path: p }) => {
  needLogin();
  try {
    const bytes = await downloadItem(p);
    const file = freeName(app.getPath('downloads'), moduleFileName(p));
    fs.writeFileSync(file, bytes);
    shell.showItemInFolder(file);
    return { ok: true, file };
  } catch (e) { return { ok: false, error: e.message }; }
});
/** 모듈 목록 — 서버에서 새로 받고(받으면 컴퓨터에 둔다), 안 되면 마지막으로 받은 목록 { modules, stale } */
async function moduleList() {
  try {
    const r = await api.listModules();
    try { fs.writeFileSync(modulesCacheFile(), JSON.stringify({ server: readSettings().server, ...r })); } catch { /* */ }
    return { modules: r.modules || [], stale: false };
  } catch (e) {
    if (e.status === 401) throw e;
    let cached = null;
    try { cached = JSON.parse(fs.readFileSync(modulesCacheFile(), 'utf8')); } catch { /* 없음 */ }
    if (cached && cached.server === readSettings().server) return { modules: cached.modules || [], stale: true };
    throw e;
  }
}
/** 이미 한국어로 다 짠 책자 PDF 인지 (글자를 읽어 한글이 60% 넘으면) */
async function koreanPdf(file) {
  try {
    const { blocks } = await parseFile(file);
    return blocks.length > 0 && isKoreanDoc([{ blocks: blocks.map(b => ({ src: b.text })) }]);
  } catch { return false; }
}
/**
 * 완성본으로 꽂기 — PDF 를 뜯지 않고, 같은 폴더의 판들(교사용·초등용·중고등용 …)과 인쇄소용을 한 권으로 책장에 꽂는다.
 * 파일은 NAS 에 그대로 두고 경로만 적어 둔다 (열 때마다 NAS 에서 받는다 → NAS 에서 바꾼 판이 그대로 보인다)
 */
async function makeFinished({ module, ref, single, title, items }) {
  const now = new Date().toISOString();
  const main = items.filter(i => !i.print);
  const project = {
    id: shelf.newId(), title, titleKo: title, sourceName: (main[0] || items[0]).name, createdAt: now, stage: 'finished', sourceLang: 'ko',
    images: 0, sections: [], notes: [], files: [],
    booklet: { theme: await pickTheme(), title: '', subtitle: '', series: '', originalCredit: '', team: '월코 미디어·소스 팀' },
    from: { module: String(module || ''), path: ref },
    finished: { ref, single, items, checkedAt: now },
    log: [{ at: now, text: `완성본으로 꽂음 (NAS ${ref}) · ${main.map(i => i.label).join('·')}${items.length > main.length ? ` · 인쇄소용 ${items.length - main.length}개` : ''}` }],
  };
  return shelf.create(project);
}
ipcMain.handle('modules:makeBook', async (_e, { path: p, module, moduleIsFile, finishedOnly }) => {
  needLogin();
  // 간단 보기(리소스 개발 프로젝트가 다 짠 책을 불러오기만): PDF 를 받지도 묻지도 않고 그 폴더의 판들을 완성본으로 꽂는다
  if (finishedOnly) {
    if (!F.isPdf(p)) return { ok: false, error: 'PDF 만 책장에 꽂을 수 있어요.' };
    try {
      const { ref, single } = F.finishedRef(p, moduleIsFile);
      const found = F.finishedItems((await moduleList()).modules, ref, single);
      if (!found.items.some(i => i.path === p)) return { ok: false, error: 'NAS 목록에서 이 파일을 찾지 못했어요. 잠시 뒤 다시 해 주세요.' };
      return { ok: true, finished: true, project: await makeFinished({ module, ref, single, ...found }) };
    } catch (e) { return { ok: false, error: e.message }; }
  }
  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'sourcebook-module-'));
  try {
    const bytes = await api.downloadModuleFile(p);
    const file = path.join(dir, moduleFileName(p).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'module.pdf');
    fs.writeFileSync(file, bytes);
    // 이미 한국어로 짠 책자 PDF(이미 다 짠 완성본)면 뜯어 다시 엮지 말고 그대로 꽂을지 묻는다
    if (F.isPdf(p) && await koreanPdf(file)) {
      const { ref, single } = F.finishedRef(p, moduleIsFile);
      let found = { title: '', items: [] };
      try { found = F.finishedItems((await moduleList()).modules, ref, single); } catch { /* 아래에서 이 파일 하나로 */ }
      // 목록을 못 받았거나 지난 목록에 고른 파일이 없으면 이 파일 하나로
      if (!found.items.some(i => i.path === p)) found = F.finishedItems([{ files: [{ path: p, name: moduleFileName(p), size: bytes.length, mtime: '' }] }], p, true);
      const main = found.items.filter(i => !i.print);
      const { response } = await dialog.showMessageBox(win, {
        type: 'question',
        buttons: ['완성본으로 꽂기', '글을 뽑아 다시 엮기', '그만두기'],
        defaultId: 0, cancelId: 2, noLink: true,
        message: '이미 짜인 한국어 책자 같아요',
        detail: `「${found.title}」을(를) 완성본으로 꽂으면 PDF 를 뜯지 않고 지금 모양 그대로 책장에 꽂아요.`
          + (main.length > 1 || found.items.length > main.length ? ` 같은 폴더의 ${main.map(i => i.label).join('·')}${found.items.length > main.length ? '과 인쇄소용' : ''}을 한 권으로 묶어요.` : '')
          + ' NAS 에서 파일이 바뀌면 앱에서도 새 판으로 열려요.\n\n「글을 뽑아 다시 엮기」는 글만 뽑아 앱의 두 판으로 새로 엮어요. 디자인과 구성이 앱 틀로 바뀌어요.',
      });
      if (response === 2) return { ok: false, canceled: true };
      if (response === 0) return { ok: true, finished: true, project: await makeFinished({ module, ref, single, ...found }) };
    }
    // importFile 은 돌아오기 전에 원본 파일을 다 읽어 둔다 (NAS 에 올리는 것은 그 뒤에 읽어 둔 것으로)
    const project = await importFile(file, { from: { module, path: p } });
    return { ok: true, project };
  } catch (e) {
    return { ok: false, error: e.message };
  } finally {
    fs.rm(dir, { recursive: true, force: true }, () => {});
  }
});

// ── HTML 책 (WOLKO 책 HTML 규약 v1): NAS 책 폴더의 html/book.json · 판 HTML 들을 그대로 꽂는다 ─────────────
// 판은 book.json 의 editions, 글은 [data-id] 단위로 앱에서 고친다 (같은 id 는 모든 판에). PDF 가 함께 있으면 처음 PDF 로 보여 준다
// NAS 책 하나에는 책장 책 하나: id 를 책 자리에서 정해, 여러 컴퓨터가 함께 자동으로 꽂아도 한 권만 생긴다
const htmlBookId = (ref) => `nas-${crypto.createHash('sha1').update(String(ref).normalize('NFC')).digest('hex').slice(0, 24)}`;
ipcMain.handle('modules:makeHtmlBook', async (_e, { folder, module, auto }) => {
  needLogin();
  try {
    const ref = String(folder || '');
    const list = (await moduleList()).modules;
    if (!list.some(m => (m.books || []).includes(ref))) return { ok: false, error: 'NAS 목록에서 이 HTML 책을 찾지 못했어요. 잠시 뒤 다시 해 주세요.' };
    const info = await openSource(HTML_PREFIX + ref);
    const found = F.finishedItems(list, ref, false);
    const title = info.book.title || found.title || ref.split('/').pop();
    const now = new Date().toISOString();
    const project = {
      id: htmlBookId(ref), title, titleKo: title, sourceName: ref.split('/').pop(), createdAt: now, stage: 'finished', sourceLang: 'ko',
      images: 0, sections: [], notes: [], files: [],
      booklet: { theme: await pickTheme(), title, subtitle: info.book.subtitle || '', series: info.book.series || '', originalCredit: '', team: '월코 미디어·소스 팀' },
      from: { module: String(module || ''), path: ref },
      finished: { ref, single: false, html: true, order: info.book.order || 0, originalTitle: info.book.originalTitle || '', items: found.items, checkedAt: now, editions: info.outputs.map(o => o.label), lessons: H.lessonsOf(info.outputs[0].html).length, colors: { main: H.cssVar(info.outputs[0].html, '--main'), accent: H.cssVar(info.outputs[0].html, '--accent'), paper: H.cssVar(info.outputs[0].html, '--paper') } },
      log: [{ at: now, text: `${auto ? 'NAS 에 올라와 자동으로 꽂음' : 'HTML 책으로 꽂음'} (NAS ${ref}/html) · ${info.outputs.map(o => o.label).join('·')}` }],
    };
    try { return { ok: true, finished: true, project: await shelf.create(project, { auto: !!auto }) }; } catch (e) {
      // 전에 책장에서 뺀 책: 자동으로는 다시 꽂지 않고, 손으로 꽂을 때만 새 자리로 꽂는다
      if (!(e.status === 409 && e.body && e.body.deleted)) throw e;
      if (auto) return { ok: false, removed: true };
      project.id = shelf.newId();
      return { ok: true, finished: true, project: await shelf.create(project) };
    }
  } catch (e) { return { ok: false, error: e.message }; }
});

/**
 * 책장을 NAS 와 맞추기 (2026-12-20): 「앱용 HTML 책」 책 폴더의 book.json 을 다시 읽어 제목·부제·시리즈·판 목록이 바뀌었으면
 * 책장 책에 고쳐 둔다 (폴더를 합치거나 제목을 바꿔도 책장이 옛 것을 기억하지 않게). 표지는 다음 책장 그리기 때 새로 본다
 */
ipcMain.handle('modules:refreshHtmlBook', async (_e, { id }) => {
  needLogin();
  try {
    const project = await shelf.load(String(id || ''));
    const f = project && project.finished;
    if (!f || !f.html || f.localDir || !f.ref) return { ok: true, changed: false };
    nasCoverMemo.delete(String(f.ref)); // 표지가 바뀌었을 수 있다 (받아 둔 그림은 크기·시각이 같으면 다시 받지 않는다)
    const files = (await api.listSource(f.ref, 'html')).files || [];
    if (!files.some(x => x.path === 'book.json')) return { ok: true, changed: false };
    const book = H.parseBook((await api.downloadSourceFile(f.ref, 'book.json', 'html')).toString('utf8'));
    const next = H.bookFacts(book, project);
    if (!next) return { ok: true, changed: false };
    // 판이 바뀌었으면 과 수·색도 새로 (판 HTML 을 받아야 알 수 있다)
    let extra = {};
    if (next.editionsChanged) {
      const info = await openSource(HTML_PREFIX + f.ref);
      const first = info.outputs[0];
      extra = { editions: info.outputs.map(o => o.label), lessons: H.lessonsOf(first.html).length, colors: { main: H.cssVar(first.html, '--main'), accent: H.cssVar(first.html, '--accent'), paper: H.cssVar(first.html, '--paper') } };
    }
    let changed = false;
    await shelf.update(project.id, (p) => {
      const facts = H.bookFacts(book, p);
      if (!facts) return false;
      // book.json 에 적혔어도 html 폴더에 아직 없는 판은 열 수 없다: 실제로 열리는 판 목록으로 견준다 (같으면 저장하지 않는다)
      const eds = extra.editions || facts.editions;
      const fin = p.finished || {};
      const bk = p.booklet || {};
      const same = (!facts.title || (facts.title === (p.titleKo || p.title) && facts.title === bk.title))
        && facts.subtitle === (bk.subtitle || '') && facts.series === (bk.series || '') && eds.join('\n') === (fin.editions || []).join('\n')
        && facts.order === (fin.order || 0) && facts.originalTitle === (fin.originalTitle || '');
      if (same) return false;
      if (facts.title) { p.title = p.titleKo = facts.title; }
      p.booklet = { ...bk, ...(facts.title ? { title: facts.title } : {}), subtitle: facts.subtitle, series: facts.series };
      p.finished = { ...fin, editions: eds, order: facts.order, originalTitle: facts.originalTitle, ...extra, checkedAt: new Date().toISOString() };
      p.log = [...(p.log || []), { at: new Date().toISOString(), text: `NAS book.json 에 맞춰 고침 · ${p.title} · ${eds.join('·')}` }].slice(-200);
      changed = true;
      return true;
    });
    return { ok: true, changed };
  } catch (e) { return { ok: false, error: e.message }; }
});
/** 「앱용 HTML 책」에서 폴더가 사라진 책을 책장에서 내린다 (사람이 뺀 것과 달리, 폴더가 다시 오면 자동으로 되살아난다) */
ipcMain.handle('modules:dropGoneBook', async (_e, { id, ref }) => {
  needLogin();
  try {
    const project = await shelf.load(String(id || ''));
    const f = project && project.finished;
    if (!f || !f.html || f.localDir || String(f.ref || '').normalize('NFC') !== String(ref || '').normalize('NFC')) return { ok: false, error: '책장 책과 NAS 자리가 맞지 않아요.' };
    // 한 번 더 NAS 에 물어본다: 목록이 잠깐 비었던 것이면 내리지 않는다
    try { const files = (await api.listSource(f.ref, 'html')).files || []; if (files.some(x => x.path === 'book.json')) return { ok: false, still: true }; } catch (e) { if (e.status !== 404) return { ok: false, error: e.message }; }
    const c = running.get(project.id);
    if (c) c.abort();
    await shelf.remove(project.id, { nasGone: true });
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});

// ── 표지 그림 (2026-12-19): 서버가 Gemini 로 글자 없는 그림을 그리고(키는 서버에만), 앱은 받아 두었다가 첫 쪽 위에 얹는다 ─────────────
const coverDir = () => path.join(app.getPath('userData'), 'covers');
async function coverFile(id, c) {
  if (!/^[a-z0-9-]{1,64}$/.test(String(id)) || !/^[a-z0-9]{6,24}$/.test(String(c))) throw new Error('표지 그림 이름이 올바르지 않아요.');
  const f = path.join(coverDir(), `${id}-${c}.img`);
  if (!fs.existsSync(f)) {
    const bytes = await api.bookCover(id, c);
    fs.mkdirSync(coverDir(), { recursive: true });
    fs.writeFileSync(f, bytes);
  }
  return f;
}
// 책장 카드: NAS 책 폴더의 표지 그림 (book.json cover 또는 html/images/cover.*). 크기·고친 시각이 같으면 받아 둔 것을
const nasCoverMemo = new Map(); // ref → { url|null, at }
ipcMain.handle('cover:nas', async (_e, { ref }) => {
  needLogin();
  const key = String(ref || '');
  const m = nasCoverMemo.get(key);
  if (m && (m.url || Date.now() - m.at < 10 * 60 * 1000)) return { ok: true, url: m.url };
  try {
    const files = (await api.listSource(key, 'html')).files || [];
    const by = new Map(files.map(f => [f.path, f]));
    let book = null;
    if (by.has('book.json')) { try { book = H.parseBook((await api.downloadSourceFile(key, 'book.json', 'html')).toString('utf8')); } catch { /* 표지 없이 */ } }
    const rel = H.bookCoverPath(book, (p) => by.has(p));
    let url = null;
    if (rel) {
      const f = by.get(rel);
      const dir = path.join(app.getPath('userData'), 'nascovers');
      const file = path.join(dir, `${crypto.createHash('sha1').update(`${key}|${rel}|${f.size}|${f.mtime}`).digest('hex').slice(0, 24)}${path.extname(rel).toLowerCase()}`);
      if (!fs.existsSync(file)) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, await api.downloadSourceFile(key, rel, 'html')); }
      url = pathToFileURL(file).href;
    }
    nasCoverMemo.set(key, { url, at: Date.now() });
    return { ok: true, url };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('cover:file', async (_e, { id, c }) => {
  needLogin();
  try { return { ok: true, url: pathToFileURL(await coverFile(id, c)).href }; } catch (e) { return { ok: false, error: e.message }; }
});
// 그림 후보 그리기: 책 제목·부제·과 제목·책 색과 바라는 느낌(wish)을 서버로. count 1~3장
ipcMain.handle('cover:make', async (_e, { id, wish, count }) => {
  needLogin();
  try {
    const project = await shelf.load(id);
    const folder = sourceFolder(project, []) || sourceFolder(project, (await moduleList()).modules);
    const info = folder ? await sourceInfo(folder) : null;
    const first = info && info.html && info.outputs[0] ? info.outputs[0].html : '';
    const bk = project.booklet || {};
    const body = {
      title: bk.title || project.titleKo || project.title, subtitle: bk.subtitle || '',
      lessons: first ? H.lessonsOf(first).map(l => l.title).filter(Boolean) : [],
      colors: first ? { main: H.cssVar(first, '--main'), accent: H.cssVar(first, '--accent'), paper: H.cssVar(first, '--paper') } : {},
      wish: String(wish || '').slice(0, 400), count: Math.min(3, Math.max(1, Number(count) || 1)),
    };
    const r = await api.makeBookCover(id, body);
    const candidates = [];
    for (const x of r.candidates || []) candidates.push({ c: x.c, url: pathToFileURL(await coverFile(id, x.c)).href });
    return { ok: true, candidates };
  } catch (e) { return { ok: false, error: e.message }; }
});
// 표지 그림 고르기(c) 또는 빼기(null). 팀 모두에게 — 책에 적어 둔다
ipcMain.handle('cover:set', async (_e, { id, c }) => {
  needLogin();
  try {
    const next = c ? String(c) : null;
    if (next) { await coverFile(id, next); await api.keepBookCover(id, next); }
    await shelf.update(id, (p) => {
      if (((p.cover && p.cover.c) || null) === next) return false;
      p.cover = next ? { c: next, at: new Date().toISOString() } : null;
    });
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});

// ── HTML 책 올리기: 이 컴퓨터의 HTML 책 폴더를 홈페이지를 거쳐 NAS 책 폴더의 html/ 에 올린다 ─────────────
// (사용자 결정 2026-12-18: 작업물을 NAS 에 직접 붙여 올리지 않고 홈페이지를 거쳐. 올린 뒤에는 팀 모두가 같은 NAS 책을 본다)
const { htmlUploadFiles, cleanDest, suggestDest, UPLOAD_MAX } = require('./lib/htmlupload');
ipcMain.handle('books:pickHtmlFolder', async () => {
  needLogin();
  const r = await dialog.showOpenDialog(win, { title: '올릴 HTML 책 폴더 고르기 (book.json 이 든 html 폴더 또는 그 위 책 폴더)', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  let dir = r.filePaths[0];
  if (!fs.existsSync(path.join(dir, 'book.json')) && fs.existsSync(path.join(dir, 'html', 'book.json'))) dir = path.join(dir, 'html');
  if (!fs.existsSync(path.join(dir, 'book.json'))) return { ok: false, error: '이 폴더에 book.json 이 없어요. 책 폴더나 그 안의 html 폴더를 골라 주세요.' };
  try {
    const book = H.parseBook(fs.readFileSync(path.join(dir, 'book.json'), 'utf8'));
    const missing = book.editions.filter(e => !fs.existsSync(path.join(dir, e.file))).map(e => e.file);
    if (missing.length) return { ok: false, error: `book.json 에 적힌 판 파일이 폴더에 없어요: ${missing.join(', ')}` };
    const { files, skipped } = htmlUploadFiles(dir);
    const big = files.find(f => f.size > UPLOAD_MAX);
    if (big) return { ok: false, error: `${big.name} 이(가) 너무 커요 (25MB 까지).` };
    const bookDir = path.basename(dir).toLowerCase() === 'html' ? path.dirname(dir) : dir;
    return { ok: true, dir, title: book.title || path.basename(bookDir), editions: book.editions.map(e => e.label), count: files.length, skipped, bytes: files.reduce((n, f) => n + f.size, 0), suggest: suggestDest(bookDir, book) };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('books:uploadHtml', async (_e, { dir, dest }) => {
  needLogin();
  const ref = cleanDest(dest);
  if (!ref) return { ok: false, error: 'NAS 에 올릴 자리가 올바르지 않아요. 「모듈 폴더/책 폴더」처럼 적어 주세요.' };
  if (typeof dir !== 'string' || !fs.existsSync(path.join(dir, 'book.json'))) return { ok: false, error: '고른 폴더를 다시 찾지 못했어요. 다시 골라 주세요.' };
  let files;
  try { H.parseBook(fs.readFileSync(path.join(dir, 'book.json'), 'utf8')); files = htmlUploadFiles(dir).files; } catch (e) { return { ok: false, error: e.message }; }
  let done = 0;
  for (const f of files) {
    send('books:uploadProgress', { done, total: files.length, name: f.name });
    try { await api.uploadBookFile(ref, f.name, fs.readFileSync(f.abs)); }
    catch (e) { return { ok: false, error: `${f.name} 을(를) 올리지 못했어요: ${e.message}`, oldNas: e.status === 501, done }; }
    done++;
  }
  send('books:uploadProgress', { done, total: files.length, name: '' });
  msCache.delete(HTML_PREFIX + ref); // 같은 책을 새 판으로 올렸으면 다음에 열 때 새로 받는다
  return { ok: true, ref, module: ref.split('/')[0], count: files.length };
});

// HTML 책을 이 컴퓨터의 폴더에서 바로 연다 (NAS 서비스가 아직 html/ 을 읽지 못할 때 · /Volumes/wolko/… 처럼 붙은 NAS 폴더도).
// 책 폴더(안에 html/book.json) 또는 html 폴더를 고른다. 이 컴퓨터에만 있는 책이라 NAS 「앱 수정본」에는 쓰지 않는다
// (NAS 프로그램이 예전 판이라 올리기가 안 될 때만 쓰는 임시 길 — 「HTML 책 올리기」 창에서 고른 폴더를 그대로 받는다)
ipcMain.handle('books:openHtmlFolder', async (_e, picked) => {
  needLogin();
  let dir = typeof picked === 'string' && picked ? picked : null;
  if (!dir) {
    const r = await dialog.showOpenDialog(win, { title: 'HTML 책 폴더 고르기 (book.json 이 든 html 폴더 또는 그 위 책 폴더)', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    dir = r.filePaths[0];
  }
  if (!fs.existsSync(path.join(dir, 'book.json')) && fs.existsSync(path.join(dir, 'html', 'book.json'))) dir = path.join(dir, 'html');
  if (!fs.existsSync(path.join(dir, 'book.json'))) return { ok: false, error: '이 폴더에 book.json 이 없어요. 책 폴더나 그 안의 html 폴더를 골라 주세요.' };
  try {
    const info = await openSource(LOCAL_PREFIX + dir);
    const bookDir = path.basename(dir).toLowerCase() === 'html' ? path.dirname(dir) : dir;
    const title = info.book.title || path.basename(bookDir);
    const now = new Date().toISOString();
    const project = {
      id: shelf.newId(), title, titleKo: title, sourceName: path.basename(bookDir), createdAt: now, stage: 'finished', sourceLang: 'ko',
      images: 0, sections: [], notes: [], files: [],
      booklet: { theme: await pickTheme(), title, subtitle: info.book.subtitle || '', series: info.book.series || '', originalCredit: '', team: '월코 미디어·소스 팀' },
      from: { module: info.book.module || '', path: '' },
      finished: { local: true, html: true, localDir: dir, ref: '', single: false, items: [], checkedAt: now },
      log: [{ at: now, text: `이 컴퓨터의 HTML 책 폴더로 꽂음 (${dir}) · ${info.outputs.map(o => o.label).join('·')}` }],
    };
    return { ok: true, finished: true, project: await shelf.create(project) };
  } catch (e) { return { ok: false, error: e.message }; }
});

// ── 완성본: 열 때마다 NAS 목록과 맞추고, PDF 는 NAS 에서 받아 앱 창에 띄운다 ─────────────
ipcMain.handle('finished:sync', async (_e, { id }) => {
  needLogin();
  const project = await shelf.load(id);
  if (!project.finished) return { project };
  if (project.finished.local) return { project, source: project.finished.html ? sourceFolder(project, []) : undefined }; // 이 컴퓨터에서 그대로 넣은 PDF·HTML 책 — NAS 모듈 목록과 맞출 것이 없다
  let list;
  try { list = await moduleList(); } catch (e) { return { project, stale: true, error: e.message, source: sourceFolder(project, []) }; }
  const { ref, single } = project.finished;
  const { items } = F.finishedItems(list.modules, ref, single);
  const source = sourceFolder(project, list.modules);
  if (list.stale) return { project, stale: true, source };
  // HTML 책은 PDF 목록을 맞추지 않는다 — 앱 목록에 PDF 가 오지 않으므로(2026-12-19) 맞추면 지난 목록을 지우게 된다
  if (project.finished.html) return { project, source };
  if (!items.length && !project.finished.html) return { project, missing: true, source }; // NAS 에서 다 사라졌으면 지난 목록을 그대로 둔다
  if (!F.itemsChanged(project.finished.items, items)) return { project, source };
  const what = F.describeChange(project.finished.items, items);
  const saved = await shelf.update(id, (p) => {
    // 다른 팀원이 먼저 맞췄거나(충돌 뒤 다시 하기) 같은 맞춤이 두 번 걸려도 한 번만 적는다
    if (!p.finished || !F.itemsChanged(p.finished.items, items)) return false;
    p.finished = { ...p.finished, items, checkedAt: new Date().toISOString() };
    p.log.push({ at: new Date().toISOString(), text: `NAS 에서 바뀐 판으로 맞춤 · ${what}` });
  });
  return { project: saved, changed: true, what, source };
});
const pdfCacheDir = () => path.join(userDir(), 'finished-cache');
const pdfKey = (p) => crypto.createHash('sha1').update(String(p)).digest('hex').slice(0, 16);
/**
 * NAS 에서 PDF 를 받아 이 컴퓨터에 둔다 (finished-cache/<경로 해시>/<받은 시각>/<원래 파일 이름>, 창 제목·저장 이름이 원래 이름으로 보이게).
 * 받지 못하면 지난번에 받은 것 { file, stale }
 */
/**
 * 책장에 그대로 넣은 PDF(이 컴퓨터에서 넣은 완성본)의 파일 자리: book-file:<책 id>/<파일 key>/<이름>.
 * NAS 모듈(Translations) 경로가 아니라 그 책에 올린 원본 파일이라, 그 책의 파일 길로 받는다
 */
const BOOK_FILE_RE = /^book-file:([a-z0-9-]{1,64})\/(private-[a-f0-9-]{36}\.pdf)\/[^/]+$/;
const bookFilePath = (id, key, name) => `book-file:${id}/${key}/${String(name || 'book.pdf').replace(/[\\/]+/g, ' ').trim() || 'book.pdf'}`;
/** 완성본·모듈 파일 하나의 내용 (book-file: 이면 책에 올린 파일, 아니면 NAS 모듈 파일) */
function downloadItem(p) {
  const m = BOOK_FILE_RE.exec(String(p || ''));
  return m ? api.downloadFile(m[1], m[2]) : api.downloadModuleFile(p);
}
async function fetchFinishedPdf(p) {
  const root = path.join(pdfCacheDir(), pdfKey(p));
  fs.mkdirSync(root, { recursive: true });
  const name = moduleFileName(p).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'book.pdf';
  const stamps = () => fs.readdirSync(root).filter(n => /^\d+$/.test(n)).sort();
  try {
    const bytes = await downloadItem(p);
    // 책장 목록은 팀원 누구나 고칠 수 있는 서버 자료라, 정말 PDF 인 것만 둔다 (아니면 PDF 창 대신 다른 프로그램이 열 수 있다).
    // PDF 머리(%PDF-)는 앞 1KB 안 어디든 올 수 있다
    if (!Buffer.from(bytes.subarray ? bytes.subarray(0, 1024) : bytes.slice(0, 1024)).toString('latin1').includes('%PDF-')) throw Object.assign(new Error('PDF 파일이 아니에요.'), { notPdf: true });
    // 열려 있는 창이 쥐고 있을 수 있어 덮어쓰지 않고 새 폴더에 둔다 (지난 것은 지워 본다)
    const stamp = String(Date.now());
    fs.mkdirSync(path.join(root, stamp));
    const file = path.join(root, stamp, name);
    fs.writeFileSync(file, bytes);
    for (const n of stamps()) if (n !== stamp) fs.rm(path.join(root, n), { recursive: true, force: true }, () => {});
    return { file, stale: false };
  } catch (e) {
    if (e.notPdf) throw e;
    const last = stamps().pop();
    const file = last && fs.readdirSync(path.join(root, last)).map(n => path.join(root, last, n))[0];
    if (!file) throw e;
    return { file, stale: true };
  }
}
const recentPdf = new Map(); // 책 파일 경로 → { at, job } — 보기·받기·시안·틀 색이 잇달아 같은 PDF 를 받지 않게
/**
 * 완성본 책의 PDF 하나를 이 컴퓨터에 받아 둔 파일 { file, stale } — 보기·받기·색 입히기가 모두 이것으로 읽는다.
 * 받는 중이면 그 일을 같이 기다리고(2분까지), 다 받은 지 1분 안이면 그 파일을 다시 쓴다 (다시 받으면 앞 파일은 지워진다)
 */
function finishedPdfFile(project, item) {
  const k = item.path;
  const r = recentPdf.get(k);
  // 받는 중이면 같이 기다린다 (단 2분 넘게 받는 중이면 멈춘 것일 수 있어 새로 받아 본다)
  if (r && (r.at ? Date.now() - r.at < 60000 : Date.now() - r.started < 120000)) return r.job;
  const entry = { at: 0, started: Date.now(), job: null };
  const forget = () => { if (recentPdf.get(k) === entry) recentPdf.delete(k); };
  entry.job = fetchFinishedPdf(item.path).then((got) => {
    if (got.stale) forget(); else entry.at = Date.now(); // NAS 에 못 닿은 때는 다음에 다시 받아 본다
    return got;
  }, (e) => { forget(); throw e; });
  recentPdf.set(k, entry);
  return entry.job;
}
const finishedItem = (project, p) => {
  const item = project && project.finished && project.finished.items.find(i => i.path === p);
  return item && F.isPdf(p) ? item : null;
};

// ── 원고 없는 완성본: PDF 의 색만 디자인 색으로 바꾼 사본 (lib/pdfrecolor.js, 따로 도는 lib/pdfworker.js 가 만든다) ──
/** PDF 일꾼 하나를 띄워 일을 맡기고 답을 기다린다 */
function pdfJob(data, timeoutMs = 300000) {
  return new Promise((resolve, reject) => {
    let child;
    try { child = utilityProcess.fork(path.join(__dirname, 'lib', 'pdfworker.js'), [], { serviceName: 'WOLKO Publisher PDF', stdio: 'ignore' }); } catch (e) { reject(e); return; }
    let done = false;
    const finish = (fn) => { if (done) return; done = true; clearTimeout(timer); try { child.kill(); } catch { /* 이미 끝남 */ } fn(); };
    const timer = setTimeout(() => finish(() => reject(new Error('PDF 가 너무 커서 시간 안에 색을 바꾸지 못했어요.'))), timeoutMs);
    child.once('message', (m) => finish(() => (m && m.ok ? resolve(m) : reject(Object.assign(new Error((m && m.error) || 'PDF 색을 바꾸지 못했어요.'), { encrypted: !!(m && m.encrypted), code: (m && m.code) || undefined })))));
    child.once('exit', (code) => finish(() => reject(new Error(`PDF 를 다루던 프로세스가 멈췄어요 (${code}).`))));
    child.postMessage(data);
  });
}
const colorCache = createColorCache({ run: pdfJob });
/** 책 파일마다 색 입힌 사본을 두는 폴더 (받은 PDF 폴더와 따로 — 받을 때마다 지워지지 않게, 책장 밖 파일 옆에 쓰지 않게) */
const colorRoot = (item) => path.join(pdfCacheDir(), pdfKey(item.path), 'color');
/** PDF 색 일의 실패를 사용자에게 보일 말로 (파일 경로 같은 속사정은 빼고) */
const pdfColorError = (e) => (e && e.encrypted ? '잠긴(암호를 건) PDF 라 색을 바꿀 수 없어요.'
  : e && e.code ? '이 컴퓨터에 PDF 사본을 읽거나 쓰지 못했어요.' : (e && e.message) || 'PDF 색을 바꾸지 못했어요.');
const bookPalettes = new Map(); // 첫 PDF (경로·크기·고친 때) → 틀 색 — 다른 판을 볼 때마다 첫 PDF 를 다시 받지 않게
/**
 * 책 전체의 틀 색: 첫 PDF(인쇄소용 빼고)에서 찾은 것 — 판마다(교사용·학생용·인쇄소용) 같은 색으로 바뀌고 시안 미리보기와도 맞게.
 * PDF 가 없으면 null. 잠긴 PDF 라 못 읽은 것은 기억해 두고, NAS 에 못 닿은 것 같은 실패는 다음에 다시 해 본다
 */
function bookPalette(project) {
  const items = ((project.finished && project.finished.items) || []).filter(i => F.isPdf(i.path));
  const first = items.find(i => !i.print) || items[0];
  if (!first) return Promise.resolve(null);
  const key = JSON.stringify([project.id || '', first.path, first.size || 0, first.mtime || '']);
  if (!bookPalettes.has(key)) {
    const job = (async () => {
      const got = await finishedPdfFile(project, first);
      return colorCache.palette(await colorCache.prepare(got.file, colorRoot(first)));
    })();
    bookPalettes.set(key, job);
    job.catch((e) => { if (!(e && e.encrypted) && bookPalettes.get(key) === job) bookPalettes.delete(key); });
    if (bookPalettes.size > 20) bookPalettes.delete(bookPalettes.keys().next().value);
  }
  return bookPalettes.get(key);
}
/** 책에 디자인이 있으면 받아 둔 PDF 에 색을 입힌다 → { file, colored, nocolor, colorError, design } */
async function maybeColored(project, item, got, wantColor) {
  const design = wantColor ? D.bookDesign(project.booklet || {}) : null;
  if (!design) return { file: got.file };
  let source = null;
  // 색을 못 입히면 원래 PDF — 기다리는 사이 다시 받아 받은 파일이 지워졌으면 옮겨 둔 사본을
  const original = () => (source && !fs.existsSync(got.file) ? source.src : got.file);
  try {
    // 받은 파일은 다음에 받을 때 지워지니, 책 전체 틀 색을 기다리기 전에 먼저 옮겨 둔다
    source = await colorCache.prepare(got.file, colorRoot(item));
    const pal = await bookPalette(project).catch(() => null);
    const c = await colorCache.colored(source, D.normalizeDesign(design), pal);
    return c.changed ? { file: c.file, colored: true, design: design.name } : { file: original(), nocolor: true, design: design.name };
  } catch (e) { return { file: original(), colorError: pdfColorError(e), design: design.name }; }
}
/**
 * 완성본 PDF 하나를 받아 앱 화면(가운데 칸)에 띄울 주소로 준다.
 * color: 원고 없는 책이라 PDF 자체에 디자인 색을 입혀 보여 줄 때 (원고 있는 책의 NAS PDF 는 견줘 보는 처음 판이라 그대로)
 */
ipcMain.handle('finished:file', async (_e, { id, path: p, color = false }) => {
  needLogin();
  const project = await shelf.current(id);
  const item = finishedItem(project, p);
  if (!item) return { ok: false, error: '이 책자에 없는 파일이에요.' };
  let got;
  try { got = await finishedPdfFile(project, item); } catch (e) { return { ok: false, error: `NAS 에서 받지 못했어요: ${e.message}` }; }
  const c = await maybeColored(project, item, got, color);
  return { ok: true, url: pathToFileURL(c.file).href, stale: got.stale, colored: !!c.colored, nocolor: !!c.nocolor, colorError: c.colorError || '', design: c.design || '' };
});
/** 완성본 PDF 하나를 내려받기 폴더에 — 디자인 색을 입혀 보고 있었으면 그 사본을 (이름 끝에 디자인 이름) */
ipcMain.handle('finished:save', async (_e, { id, path: p, color = false }) => {
  needLogin();
  const project = await shelf.current(id);
  const item = finishedItem(project, p);
  if (!item) return { ok: false, error: '이 책자에 없는 파일이에요.' };
  try {
    const got = await finishedPdfFile(project, item);
    const c = await maybeColored(project, item, got, color);
    const base = moduleFileName(item.path) || 'book.pdf';
    const name = c.colored ? base.replace(/(\.pdf)?$/i, ` (${String(c.design).replace(/[\\/:*?"<>|]+/g, ' ').trim() || '디자인'})$1`) : base;
    const file = freeName(app.getPath('downloads'), name);
    fs.copyFileSync(c.file, file);
    shell.showItemInFolder(file);
    return { ok: true, file, colored: !!c.colored, stale: got.stale, colorError: c.colorError || '' };
  } catch (e) { return { ok: false, error: e.message }; }
});
/** 원고 없는 완성본의 틀 색 { main, accent, ink } (#rrggbb) — 디자인 시안 미리보기에 쓴다 (색 입히기와 같은 책 전체 틀 색) */
ipcMain.handle('finished:palette', async (_e, { id }) => {
  needLogin();
  const project = await shelf.current(id);
  try {
    const pal = await bookPalette(project);
    if (!pal) return { ok: false, error: '이 책에 PDF 가 없어요.' };
    const hex = (c) => (c ? `#${[c.r, c.g, c.b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}` : null);
    return { ok: true, palette: { main: hex(pal.main), accent: hex(pal.accent), ink: hex(pal.ink) } };
  } catch (e) { return { ok: false, error: e && e.encrypted ? pdfColorError(e) : 'NAS 에 닿지 못했거나 PDF 를 읽지 못했어요.' }; }
});

// ── 원고 고치기: 완성본을 만든 원고(NAS 책 폴더의 source/)를 앱에서 고치고, 원래 틀 그대로 다시 짠다 ─────────────
// 고친 원고는 책(팀 책장)에 칸마다 담겨 팀원 모두에게 보이고, 누구의 앱에서든 같은 틀로 똑같이 짜인다.
/**
 * 이 완성본을 만든 원고 폴더: 모듈 목록의 sources 중 책 폴더이거나 그 위 폴더 (가장 가까운 것).
 * 인쇄소용 하위 폴더를 꽂았거나, 여러 판이 위 폴더의 source 하나를 같이 쓰는 책(모빌라이즈 추천안·전체판)도 찾는다. 고친 원고가 있으면 그 폴더
 */
function sourceFolder(project, modules) {
  if (project.manuscript && project.manuscript.folder) return project.manuscript.folder;
  const f = project.finished;
  if (!f) return null;
  if (f.html && f.localDir) return LOCAL_PREFIX + f.localDir; // 이 컴퓨터 폴더의 HTML 책
  if (f.html) return HTML_PREFIX + f.ref; // HTML 책: 책 폴더의 html/
  const all = new Set();
  for (const m of modules || []) for (const s of m.sources || []) all.add(s);
  for (let d = f.single ? F.dirOf(f.ref) : f.ref; d; d = F.dirOf(d)) if (all.has(d)) return d;
  return null;
}
/** 앱에서 고친 원고가 있는지 (과마다 칸 꼴이면 lessons, 글 토막 꼴이면 edits) */
const msEdited = (p) => !!(p && p.manuscript && (p.manuscript.lessons || (p.manuscript.edits && p.manuscript.edits.length) || (p.manuscript.ids && Object.keys(p.manuscript.ids).length)));
/** HTML 책의 원고 폴더 이름은 'html:<책 폴더>' (source/ 원고와 받아 둔 곳·캐시가 섞이지 않게). NAS 에는 책 폴더로 묻는다 */
const HTML_PREFIX = 'html:';
const LOCAL_PREFIX = 'htmllocal:'; // 이 컴퓨터 폴더의 HTML 책: 'htmllocal:<html 폴더 절대 경로>'
const isLocalHtml = (f) => typeof f === 'string' && f.startsWith(LOCAL_PREFIX);
const isHtmlFolder = (f) => typeof f === 'string' && (f.startsWith(HTML_PREFIX) || f.startsWith(LOCAL_PREFIX));
const nasFolder = (f) => (isLocalHtml(f) ? f : typeof f === 'string' && f.startsWith(HTML_PREFIX) ? f.slice(HTML_PREFIX.length) : f);
/** 이 컴퓨터 폴더의 HTML 책을 받아 두는 곳으로 베낀다 (NAS 책과 같은 종류·깊이만). 폴더가 없으면(NAS 가 안 붙음 등) 지난번 베낀 것 */
function copyLocalHtml(from, srcDir) {
  const OK = /\.(json|css|html?|svg|png|jpe?g|webp|gif|otf|ttf|woff2?|md|txt)$/i;
  if (!fs.existsSync(path.join(from, 'book.json'))) {
    if (fs.existsSync(path.join(srcDir, 'book.json'))) return { srcDir, stale: true };
    throw new Error(`HTML 책 폴더를 찾지 못했어요: ${from}`);
  }
  fs.rmSync(srcDir, { recursive: true, force: true });
  let n = 0;
  const go = (a, b, depth) => {
    for (const e of fs.readdirSync(a, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name.startsWith('_') || ++n > 600) continue;
      const x = path.join(a, e.name), y = path.join(b, e.name);
      if (e.isDirectory()) { if (depth < 2) go(x, y, depth + 1); continue; }
      if (!e.isFile() || !OK.test(e.name) || fs.statSync(x).size > 25 * 1024 * 1024) continue;
      fs.mkdirSync(b, { recursive: true });
      fs.copyFileSync(x, y);
    }
  };
  go(from, srcDir, 0);
  return { srcDir, stale: false };
}
function msRoot(folder) {
  // 원고 틀을 돌리는 숨은 창은 받아 둔 원고 폴더(틀이 쓰는 글꼴·그림)만 읽는다
  pybuild.allowFiles(path.join(userDir(), 'manuscripts'));
  return path.join(userDir(), 'manuscripts', crypto.createHash('sha1').update(String(folder)).digest('hex').slice(0, 16));
}
const msCache = new Map(); // 원고 폴더 → { srcDir, lessons(원래 원고), books, bibNo, editions }
/**
 * 원고 폴더를 이 컴퓨터에 받아 둔다 (바뀐 파일만 새로). NAS 에 닿지 못하면 지난번 받은 것 { srcDir, stale }
 */
async function syncSource(folder) {
  const root = msRoot(folder);
  const srcDir = path.join(root, 'src');
  const manifest = path.join(root, 'files.json');
  let had = {};
  try { had = JSON.parse(fs.readFileSync(manifest, 'utf8')); } catch { /* 처음 */ }
  let files;
  if (isLocalHtml(folder)) return copyLocalHtml(folder.slice(LOCAL_PREFIX.length), srcDir);
  const html = isHtmlFolder(folder);
  const marker = html ? 'book.json' : 'build.py';
  const dir = html ? 'html' : undefined;
  try { files = (await api.listSource(nasFolder(folder), dir)).files || []; } catch (e) {
    if (e.status === 401) throw e;
    if (fs.existsSync(path.join(srcDir, marker))) return { srcDir, stale: true };
    throw new Error(`NAS 에서 ${html ? 'HTML 책' : '원고'}을 받지 못했어요: ${e.message}`);
  }
  if (!files.some(f => f.path === marker)) throw new Error(html ? 'NAS 책 폴더의 html 폴더에 book.json 이 없어요.' : 'NAS 원고 폴더에 build.py 가 없어요.');
  const now = {};
  for (const f of files) {
    const safe = f.path.split('/').every(part => part && part !== '.' && part !== '..' && !/[\\:*?"<>|]/.test(part));
    if (!safe) continue;
    const abs = path.join(srcDir, ...f.path.split('/'));
    if (!abs.startsWith(srcDir + path.sep)) continue;
    now[f.path] = { size: f.size, mtime: f.mtime };
    const old = had[f.path];
    if (old && old.size === f.size && old.mtime === f.mtime && fs.existsSync(abs)) continue;
    const bytes = await api.downloadSourceFile(nasFolder(folder), f.path, dir);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs + '.part', bytes);
    fs.renameSync(abs + '.part', abs);
  }
  // NAS 에서 빠진 파일은 지운다 (지난 원고가 섞이지 않게)
  for (const k of Object.keys(had)) if (!now[k]) fs.rmSync(path.join(srcDir, ...k.split('/')), { force: true });
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(manifest, JSON.stringify(now));
  return { srcDir, stale: false };
}
/**
 * 원고를 열 준비: 원고 폴더를 받고 원래 원고를 읽는다.
 * 「12과 공과책」 꼴(content*.py)은 과마다 칸으로(kind 'lessons'), 그 밖의 틀은 글 토막과 틀이 짜는 HTML 들로(kind 'text')
 */
async function openSource(folder) {
  const { srcDir, stale } = await syncSource(folder);
  if (isHtmlFolder(folder)) {
    const info = openHtml(srcDir);
    info.syncedAt = Date.now();
    msCache.set(folder, info);
    return { ...info, stale };
  }
  const kind = await pybuild.readKind(srcDir);
  let info;
  if (kind === 'lessons') {
    const r = await pybuild.readLessons(srcDir);
    info = { kind, srcDir, lessons: r.lessons, books: r.books, bibNo: r.bibNo, editions: r.editions };
  } else {
    const units = await pybuild.readUnits(srcDir);
    const { outputs } = await pybuild.buildAll(srcDir, {});
    info = { kind: 'text', srcDir, units, outputs: outputs.map(o => ({ name: o.name, html: o.html })) };
  }
  msCache.set(folder, info);
  return { ...info, stale };
}
/**
 * HTML 책 열기: book.json 의 판 HTML 들 (스크립트 빼고, html/ 안 스타일시트는 <style> 로 넣어 디자인 색 변수를 찾게).
 * 글 토막은 [data-id] 하나에 하나 — 앱의 글 토막 꼴('text')과 같은 모양이라 화면은 그대로 쓴다
 */
function openHtml(srcDir) {
  const read = (name) => {
    const abs = path.join(srcDir, ...String(name).split('/'));
    if (!abs.startsWith(srcDir + path.sep)) return null;
    try { return fs.readFileSync(abs, 'utf8'); } catch { return null; }
  };
  const book = H.parseBook(read('book.json'));
  const outputs = [];
  for (const e of book.editions) {
    const raw = read(e.file);
    if (raw != null) outputs.push({ name: e.id, label: e.label, file: e.file, html: H.inlineCss(H.stripScripts(raw), read) });
  }
  if (!outputs.length) throw new Error('book.json 에 적힌 판 HTML 파일이 html 폴더에 없어요.');
  const coverRel = H.bookCoverPath(book, (rel) => { try { return fs.statSync(path.join(srcDir, ...rel.split('/'))).isFile(); } catch { return false; } });
  return { kind: 'text', html: true, book, srcDir, units: H.unitsOf(outputs), outputs, coverRel };
}
/**
 * 책 폴더의 「결정 필요.md」 (리소스 개발 쪽이 정하지 못한 것들을 적어 둔 글). 책 폴더 바로 아래(모듈 목록의 문서) 또는 html/ 안.
 * 없거나 못 읽으면 ''
 */
async function reviewNote(folder, info) {
  const isNote = (n) => String(n || '').normalize('NFC').replace(/\s+/g, '') === '결정필요.md';
  try {
    const local = fs.readdirSync(info.srcDir).find(isNote);
    if (local) return fs.readFileSync(path.join(info.srcDir, local), 'utf8').slice(0, 100000);
  } catch { /* 없음 */ }
  if (isLocalHtml(folder)) {
    // 이 컴퓨터 폴더: html 폴더 위(책 폴더)에 있으면
    try {
      const book = path.dirname(folder.slice(LOCAL_PREFIX.length));
      const n = fs.readdirSync(book).find(isNote);
      return n ? fs.readFileSync(path.join(book, n), 'utf8').slice(0, 100000) : '';
    } catch { return ''; }
  }
  try {
    const ref = nasFolder(folder);
    const mods = (await moduleList()).modules;
    let hit = null;
    for (const m of mods) for (const f of m.files || []) if (!hit && f.path === `${ref}/${f.name}` && isNote(f.name)) hit = f;
    if (!hit) return '';
    return Buffer.from(await api.downloadModuleFile(hit.path)).toString('utf8').slice(0, 100000);
  } catch { return ''; }
}
const htmlIds = (project) => (project && project.manuscript && project.manuscript.ids) || {};
/** 'text' 꼴: 완성본 PDF(인쇄소용 빼고) 하나하나가 틀이 짜는 HTML 중 어느 것인지 [{ path, label, ed }] */
function textEditions(project, info) {
  if (info.html) {
    // HTML 책: 판은 book.json 대로. 같은 이름의 PDF 가 함께 있으면 짝지어 둔다 (없어도 된다)
    const items = ((project.finished && project.finished.items) || []).filter(i => !i.print && F.isPdf(i.path));
    const key = (s) => String(s || '').replace(/\s+/g, '');
    return info.outputs.map(o => {
      const it = items.find(i => key(i.label).endsWith(key(o.label)) || key(i.name).includes(key(o.label)));
      return { ed: o.name, label: o.label, path: it ? it.path : '' };
    });
  }
  const items = ((project.finished && project.finished.items) || []).filter(i => !i.print && F.isPdf(i.path));
  return M.mapOutputs(info.outputs, items);
}
/** 'text' 꼴: 고친 글을 얹은 토막들 */
function textUnits(project, info) {
  if (info.html) {
    const ids = htmlIds(project);
    return info.units.map(u => (Object.prototype.hasOwnProperty.call(ids, u.key) ? { ...u, html: ids[u.key], t: H.textOf(ids[u.key]), edited: true } : u));
  }
  const { at } = M.resolveEdits(info.units, (project.manuscript && project.manuscript.edits) || []);
  return info.units.map((u, i) => (at.has(i) ? { ...u, t: at.get(i).t, edited: true } : u));
}
/** 'text' 꼴: 앱에서 고쳤지만 NAS 원고가 바뀌어 지금 원고에서 자리를 찾지 못한 글 수 */
function textMissed(project, info) {
  if (info.html) { const have = new Set(info.units.map(u => u.key)); return Object.keys(htmlIds(project)).filter(k => !have.has(k)).length; }
  return M.resolveEdits(info.units, (project.manuscript && project.manuscript.edits) || []).missed.length;
}
/** 원래 틀이 만든 이 컴퓨터 밖 글꼴 주소(file:///Users/…/X.otf)를 받아 둔 원고의 fonts/ 에서 같은 이름으로 찾아 바꾼다 */
function localFonts(html, srcDir) {
  const roots = [path.join(srcDir, 'fonts')];
  try { for (const d of fs.readdirSync(path.join(userDir(), 'manuscripts'))) roots.push(path.join(userDir(), 'manuscripts', d, 'src', 'fonts')); } catch { /* 없음 */ }
  return html.replace(/url\((["']?)file:\/\/\/[^"')]*?\/([^/"')]+\.(?:otf|ttf|woff2?))\1\)/gi, (m, q, name) => {
    let n;
    try { n = path.basename(decodeURIComponent(name)); } catch { return m; }
    for (const r of roots) { const f = path.join(r, n); if (fs.existsSync(f)) return `url(${q}${pathToFileURL(f).href}${q})`; }
    return m;
  });
}
// NAS HTML 책은 앱을 켜 둔 사이에도 NAS 에서 그림·style.css·판 HTML 이 바뀔 수 있다 (디자인 작업).
// 1분이 지났으면 다시 맞춰 본다 (바뀐 파일만 받는다). NAS 에 닿지 못하면 지난번 것을 그대로
const HTML_RESYNC_MS = 60 * 1000;
const resyncing = new Map();
async function sourceInfo(folder) {
  const c = msCache.get(folder);
  const html = typeof folder === 'string' && folder.startsWith(HTML_PREFIX);
  if (c && !(html && Date.now() - (c.syncedAt || 0) > HTML_RESYNC_MS)) return c;
  if (!c) return openSource(folder);
  if (!resyncing.has(folder)) resyncing.set(folder, openSource(folder).then(i => msCache.get(folder) || i, () => c).finally(() => resyncing.delete(folder)));
  return resyncing.get(folder);
}
// 자릿수로만 글을 찾는 예전 원고는, 초안을 다른 버전 원고의 같은 번호에 쓰지 않는다.
function sourceVersion(info, folder) {
  return crypto.createHash('sha256').update(JSON.stringify([folder, info.kind, info.units || info.lessons])).digest('hex');
}
/** 고친 구절의 장이 성경 저장본(bib/)에 있는지 — 없으면 원고 틀이 짜다가 멈춘다 */
async function missingChapters(info, value) {
  const out = [];
  for (const [book, ch] of M.chaptersUsed(value, info.books)) {
    const vl = info.bibNo[book];
    const f = path.join(info.srcDir, 'bib', `${vl}_${ch}.html`);
    let ok = false;
    try { ok = fs.statSync(f).size >= 2000; } catch { /* 없음 */ }
    // 없으면 틀이 하던 대로 성경 사이트에서 받아 본다
    if (!ok && Number.isInteger(vl)) {
      try { await fetchChapters(info.srcDir, [{ vl, cn: Number(ch), path: `bib/${vl}_${Number(ch)}.html` }]); ok = true; } catch { /* 못 받음 */ }
    }
    if (!ok) out.push(`${book} ${ch}장`);
  }
  return out;
}
ipcMain.handle('manuscript:open', async (_e, { id }) => {
  needLogin();
  try {
    const project = await shelf.load(id);
    let folder = sourceFolder(project, []);
    if (!folder) folder = sourceFolder(project, (await moduleList()).modules);
    if (!folder) return { ok: false, error: 'NAS 에 이 책자의 원고(source 폴더)가 없어요.' };
    const info = await openSource(folder);
    if (info.kind === 'text') {
      const eds = textEditions(project, info);
      if (!eds.length) return { ok: false, error: '원고 틀이 짜는 책자 중 이 책의 PDF 와 맞는 것을 찾지 못했어요.' };
      const first = info.outputs.find(o => o.name === eds[0].ed);
      return {
        ok: true, kind: 'text', project, folder, sourceVersion: info.html ? undefined : sourceVersion(info, folder), stale: info.stale, edited: msEdited(project), missed: textMissed(project, info),
        editions: eds.map(e => ({ ed: e.ed, label: e.label })), lessons: info.html ? H.lessonsOf(first ? first.html : '') : M.heroes(first ? first.html : ''), html: !!info.html,
        // HTML 책은 판마다 과가 다르다 (예: 12과 판과 4과 판이 한 책에) — 왼쪽 과 목록이 고른 판을 따르게
        lessonsBy: info.html ? Object.fromEntries(eds.map(e => { const o = info.outputs.find(x => x.name === e.ed); return [e.ed, o ? H.lessonsOf(o.html) : []]; })) : null, bookCover: !!info.coverRel,
        // HTML 책의 「결정 필요」(data-review) 수: 판마다
        reviews: info.html ? Object.fromEntries(info.outputs.map(o => [o.name, H.reviewsOf(o.html).length])) : null,
        reviewNote: info.html ? await reviewNote(folder, info) : '',
      };
    }
    const lessons = (project.manuscript && project.manuscript.lessons) || info.lessons;
    return {
      ok: true, project, folder, sourceVersion: sourceVersion(info, folder), stale: info.stale, editions: info.editions, edited: !!(project.manuscript && project.manuscript.lessons),
      lessons: lessons.map(l => ({ no: l.no, unit: l.unit || '', title: l.title || '', fields: M.lessonFields(l, info.books) })),
    };
  } catch (e) { return { ok: false, error: e.message }; }
});
/**
 * 같은 글을 두 사람이 함께 고쳤는지: 화면이 마지막으로 안 글(seen)과 서버의 지금 글이 다르고, 내가 쓰려는 글과도 다르면
 * 그사이 다른 분이 이 글을 고친 것이다 — 덮어쓰지 않고 { theirs } 를 돌려준다 (사람이 고르게)
 */
const flat = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
function unitConflict(p, info, u, seen, t) {
  if (typeof seen !== 'string') return null;
  const cur = textUnits(p, info).find(x => x.f === u.f && x.s === u.s);
  const ct = cur ? cur.t : u.t;
  if (flat(ct) === flat(seen) || flat(ct) === flat(t)) return null;
  return { theirs: ct };
}
async function conflictReply(id, conflict) {
  let by = null;
  try { const cur = await shelf.current(id); by = cur && cur._meta ? cur._meta.updatedBy : null; } catch { /* 모름 */ }
  return { ok: false, conflict: true, theirs: conflict.theirs, by: by ? by.name : '', error: `${by && by.name ? `${by.name} 님이` : '다른 분이'} 방금 이 글을 고쳤어요.` };
}
/** 'text' 꼴: 글 토막 하나를 고친다 (틀이 이름표로 쓰는 글이라 짜지 못하게 되면 받지 않는다) */
async function saveUnit(id, folder, info, unit, value) {
  if (info.html) return saveHtmlUnit(id, folder, info, unit, value);
  const u = info.units.find(x => x.f === unit.f && x.s === unit.s);
  if (!u) return { ok: false, error: '원고에서 이 글을 찾지 못했어요. NAS 원고가 바뀌었을 수 있어요.' };
  const t = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  if (!t) return { ok: false, error: '빈 글로는 바꿀 수 없어요. 지우려면 원고 틀에서 고쳐야 해요.' };
  if (t.length > 3000) return { ok: false, error: '글이 너무 길어요.' };
  const current = await shelf.current(id);
  // 「같은 글 모두」: 지금 글이 같은 토막들을 함께 (차례와 과 머리처럼 틀이 같은 글을 두 곳에 적어 둔 것)
  const now = textUnits(current, info);
  const mine = now.find(x => x.f === u.f && x.s === u.s);
  // 고른 뒤 먼저 이 토막만 저장했다면 지금 글은 이미 바뀌었다 — 고를 때의 글(same)과 같은 곳들을
  const want = unit.all ? (typeof unit.same === 'string' ? unit.same : mine && mine.t) : null;
  // 쓰다 멈춘 사이 저장돼 같은 곳들이 이미 중간 글(mine.t)로 바뀌었을 수도 있다 — 그것도 함께
  const targets = want != null ? info.units.filter((x, i) => x === u || now[i].t === want || (mine && now[i].t === mine.t)) : [u];
  const tset = new Set(targets.map(x => info.units.indexOf(x)));
  // 지금 원고 자리로 맞춰 다시 적는다 (원고가 바뀌어 자리를 못 찾은 것은 그대로 둔다 — 원고가 돌아오면 다시 얹힌다)
  const merge = (list) => {
    const { at, missed } = M.resolveEdits(info.units, list || []);
    // 원고가 바뀌어 자리를 못 찾던 글은 그 원래 글을 지금 다시 고치면 버린다 (알림이 계속 남지 않게)
    const out = missed.filter(e => !targets.some(x => x.f === e.f && x.t === e.o));
    for (const [i, e] of [...at.entries()].sort((a, b) => a[0] - b[0])) {
      if (tset.has(i)) continue;
      const x = info.units[i];
      out.push({ f: x.f, s: x.s, o: x.t, t: e.t });
    }
    for (const x of targets) if (t !== x.t) out.push({ f: x.f, s: x.s, o: x.t, t });
    return out;
  };
  const edits = merge(current.manuscript && current.manuscript.edits);
  try { await pybuild.buildAll(info.srcDir, { edits }); } catch (e) {
    return { ok: false, error: `이 글을 바꾸면 원고 틀이 짜지 못해요. 틀이 이름표로 쓰는 글(성경 책 이름 같은 것)일 수 있어요. (${e.message.replace(/^원고 틀을 돌리지 못했어요: /, '')})` };
  }
  let conflict = null;
  const saved = await shelf.update(id, (p) => {
    conflict = unitConflict(p, info, u, unit.seen, t);
    if (conflict) return false;
    const now = new Date().toISOString();
    const list = merge(p.manuscript && p.manuscript.edits);
    const first = !msEdited(p);
    p.manuscript = { folder, kind: 'text', edits: list, editedAt: now };
    if (first && list.length) p.log.push({ at: now, text: `원고를 앱에서 고치기 시작함 (NAS ${folder}/source)` });
  });
  if (conflict) return conflictReply(id, conflict);
  queueNasEdited(id);
  return { ok: true, text: t, count: targets.length, missed: saved ? textMissed(saved, info) : 0 };
}
/**
 * HTML 책: [data-id] 글 하나를 고친다. 고친 글은 { id: HTML 조각 } 으로 책에 담고 모든 판의 같은 id 에 얹는다.
 * 보이는 글이 원래와 같아지면 고친 것을 지운다 (굵게·기울임 같은 원래 꾸밈이 돌아온다)
 */
async function saveHtmlUnit(id, folder, info, unit, value) {
  const u = info.units.find(x => unit.htmlKey ? x.key === unit.htmlKey : x.f === unit.f && x.s === unit.s);
  if (!u) return { ok: false, error: '이 글을 HTML 책에서 찾지 못했어요. NAS 책이 바뀌었을 수 있어요.' };
  const raw = String(value == null ? '' : value).replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').trim();
  if (!raw) return { ok: false, error: '빈 글로는 바꿀 수 없어요. 지우려면 리소스 개발 쪽에서 HTML 을 고쳐야 해요.' };
  if (raw.length > 5000) return { ok: false, error: '글이 너무 길어요.' };
  const current = await shelf.current(id);
  const now = textUnits(current, info);
  const mine = now.find(x => x.f === u.f && x.s === u.s);
  const want = unit.all ? (typeof unit.same === 'string' ? unit.same : mine && mine.t) : null;
  const targets = want != null ? info.units.filter((x, i) => x === u || now[i].t === want || (mine && now[i].t === mine.t)) : [u];
  const frag = H.sanitize(raw);
  const t = H.textOf(frag);
  let conflict = null;
  const saved = await shelf.update(id, (p) => {
    conflict = unitConflict(p, info, u, unit.seen, t);
    if (conflict) return false;
    const at = new Date().toISOString();
    const ids = { ...htmlIds(p) };
    for (const x of targets) { if (t === x.t) delete ids[x.key]; else ids[x.key] = frag; }
    const first = !msEdited(p);
    p.manuscript = { folder, kind: 'html', ids, editedAt: at };
    if (first && Object.keys(ids).length) p.log.push({ at, text: `HTML 책 글을 앱에서 고치기 시작함 (NAS ${nasFolder(folder)}/html)` });
  });
  if (conflict) return conflictReply(id, conflict);
  queueNasEdited(id);
  return { ok: true, text: t, count: targets.length, missed: saved ? textMissed(saved, info) : 0 };
}
// ── 고친 글을 다른 판·다른 책에도 (2026-12-20) ─────────────────────────────────────────────
// 같은 data-id 는 원래 모든 판에 함께 바뀐다. 이것은 id 가 다른 같은 글(판마다 따로 쓴 글, 12과·4과, 다른 책)을 찾아
// 「다른 곳에도 바꿀까요?」로 보여 주고, 사람이 고른 곳만 바꾼다. 바꾸는 길은 보통 고치기와 같다(앱 수정본, NAS 원본은 그대로, 같은 글 동시 고침 확인)
/** 찾을 책: 지금 책 + 책장의 다른 HTML 책 (이 컴퓨터 폴더 책은 이 컴퓨터에서만) */
async function rippleBooks(id) {
  const out = [];
  const add = async (bid) => {
    try {
      const project = await shelf.current(bid);
      if (!project || !project.finished || !project.finished.html) return;
      const folder = sourceFolder(project, []);
      if (!folder) return;
      const info = await sourceInfo(folder);
      if (!info.html) return;
      const label = new Map(info.outputs.map(o => [o.name, o.label]));
      out.push({ id: bid, title: project.titleKo || project.title || '', project, info, label });
    } catch { /* 열지 못한 책은 건너뛴다 */ }
  };
  await add(id);
  const { books } = await shelf.list();
  for (const b of books || []) if (b.id !== id && b.stage === 'finished') await add(b.id);
  return out;
}
const rippleItem = (b, u, next) => ({ book: b.id, title: b.title, f: u.f, s: u.s, where: u.eds.map(e => b.label.get(e) || e).join('·'), line: u.line, t: u.t, next });
ipcMain.handle('ripple:find', async (_e, { id, f, s, before, after }) => {
  needLogin();
  try {
    const a = String(before || ''), b2 = String(after || '');
    if (!a || !b2 || a === b2) return { ok: true, items: [] };
    const items = [];
    for (const b of await rippleBooks(id)) {
      for (const u of textUnits(b.project, b.info)) {
        if (b.id === id && u.f === f && u.s === s) continue;
        const next = H.rippleText(u.t, a, b2);
        if (next) items.push(rippleItem(b, u, next));
        if (items.length >= 200) break;
      }
    }
    return { ok: true, items };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('ripple:similar', async (_e, { id, f, s, before, after, skip = [] }) => {
  needLogin();
  try {
    const a = String(before || ''), b2 = String(after || '');
    if (!a || !b2 || a === b2) return { ok: true, items: [] };
    const known = new Set((Array.isArray(skip) ? skip : []).map(String));
    const pool = [];
    for (const b of await rippleBooks(id)) {
      for (const u of textUnits(b.project, b.info)) {
        if ((b.id === id && u.f === f && u.s === s) || known.has(`${b.id}|${u.f}:${u.s}`) || u.t === b2 || u.t.includes('\n')) continue; // 줄을 바꾼 글은 Claude 에게 보내지 않는다
        const score = H.likeness(a, u.t);
        if (score >= 0.25) pool.push({ b, u, score });
      }
    }
    pool.sort((x, y) => y.score - x.score);
    const top = pool.slice(0, 60);
    if (!top.length) return { ok: true, items: [] };
    const r = await api.ripple({ before: a, after: b2, candidates: top.map((x, i) => ({ i, t: x.u.t })) });
    const items = (r.matches || []).filter(m => top[m.i]).map(m => ({ ...rippleItem(top[m.i].b, top[m.i].u, m.next), why: m.why, ai: true }));
    return { ok: true, items };
  } catch (e) { return { ok: false, error: e.message }; }
});
/** 고른 곳만 바꾼다. items: [{ book, f, s, seen(보여 준 글), value }] → 곳마다 { ok, text } 또는 { conflict, theirs } */
ipcMain.handle('ripple:apply', async (_e, { items }) => {
  needLogin();
  const out = [];
  for (const it of (Array.isArray(items) ? items : []).slice(0, 300)) {
    try {
      const current = await shelf.current(String(it.book || ''));
      const folder = current && sourceFolder(current, []);
      if (!folder) { out.push({ ok: false, error: '책을 찾지 못했어요.' }); continue; }
      const info = await sourceInfo(folder);
      if (!info.html) { out.push({ ok: false, error: 'HTML 책이 아니에요.' }); continue; }
      out.push(await saveHtmlUnit(current.id, folder, info, { f: String(it.f), s: Number(it.s), all: false, seen: typeof it.seen === 'string' ? it.seen : undefined }, it.value));
    } catch (e) { out.push({ ok: false, error: e.message }); }
  }
  return { ok: true, results: out };
});
// 글 토막 하나의 지금 글 (다른 분이 고친 것을 받은 뒤 오른쪽 칸을 맞추려고)
ipcMain.handle('manuscript:unit', async (_e, { id, f, s }) => {
  needLogin();
  try {
    const current = await shelf.current(id);
    const folder = sourceFolder(current, []);
    if (!folder) return { ok: false };
    const info = await sourceInfo(folder);
    if (info.kind !== 'text') return { ok: false };
    const u = textUnits(current, info).find(x => x.f === f && x.s === s);
    return u ? { ok: true, t: u.t, edited: !!u.edited } : { ok: false };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('manuscript:save', async (_e, { id, index, path: at, value, expected }) => {
  needLogin();
  try {
    const current = await shelf.current(id);
    const folder = sourceFolder(current, []) || (current.finished && (await moduleList().then(l => sourceFolder(current, l.modules)).catch(() => null)));
    if (!folder) return { ok: false, error: '원고 폴더를 찾지 못했어요.' };
    const info = await sourceInfo(folder);
    const version = at?.sourceVersion || expected?.sourceVersion;
    if (version && (info.html || version !== sourceVersion(info, folder))) {
      return { ok: false, error: '원고가 바뀌어 글을 저장하지 못했어요. 미저장 초안을 복사해 새 원고에서 다시 찾아 주세요.' };
    }
    if (info.kind === 'text') {
      if (!at || typeof at.f !== 'string' || !Number.isInteger(at.s)) return { ok: false, error: '없는 글이에요.' };
      return saveUnit(id, folder, info, { f: at.f, s: at.s, htmlKey: typeof at.htmlKey === 'string' ? at.htmlKey : undefined, all: !!at.all, same: typeof at.same === 'string' ? at.same.slice(0, 3000) : undefined, seen: typeof at.seen === 'string' ? at.seen.slice(0, 6000) : undefined }, value);
    }
    const base = (current.manuscript && current.manuscript.lessons) || info.lessons;
    if (!Number.isInteger(index) || !base[index]) return { ok: false, error: '없는 과예요.' };
    const first = M.setField(base[index], at, value, info.books);
    if (first.error) return { ok: false, error: first.error };
    const miss = await missingChapters(info, M.getAt(first.lesson, at));
    if (miss.length) return { ok: false, error: `성경 저장본에 없는 장을 받지 못했어요: ${miss.join(', ')}. 성경에 있는 장인지, 인터넷이 되는지 확인해 주세요.` };
    let error = null;
    let existing;
    const fieldAt = lesson => lesson && M.lessonFields(lesson, info.books)
      .find(candidate => JSON.stringify(candidate.path) === JSON.stringify(at));
    const saved = await shelf.update(id, (p) => {
      const lessons = (p.manuscript && p.manuscript.lessons) || JSON.parse(JSON.stringify(info.lessons));
      const r = M.setField(lessons[index], at, value, info.books);
      if (r.error) { error = r.error; return false; }
      if (expected) {
        const field = fieldAt(lessons[index]);
        if (field && JSON.stringify(field.value) === JSON.stringify(fieldAt(r.lesson)?.value)) {
          existing = lessons[index];
          return false;
        }
        if (!field || JSON.stringify(field.value) !== JSON.stringify(expected.base)) {
          error = '그사이 이 칸이 바뀌었어요. 미저장 초안을 복사한 뒤 팀 책장에서 다시 열어 주세요.';
          return false;
        }
      }
      lessons[index] = r.lesson;
      const now = new Date().toISOString();
      const first = !(p.manuscript && p.manuscript.lessons);
      p.manuscript = { folder, lessons, editedAt: now };
      if (first) p.log.push({ at: now, text: `원고를 앱에서 고치기 시작함 (NAS ${folder}/source)` });
    });
    if (error) return { ok: false, error };
    if (!existing) queueNasEdited(id);
    const lesson = existing || saved.manuscript?.lessons[index];
    return { ok: true, lesson, fieldValue: fieldAt(lesson)?.value };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('manuscript:reset', async (_e, { id }) => {
  needLogin();
  await shelf.update(id, (p) => {
    if (!p.manuscript) return false;
    delete p.manuscript;
    p.log.push({ at: new Date().toISOString(), text: p.finished && p.finished.html ? '앱에서 고친 글을 지우고 NAS HTML 책으로 되돌림' : '앱에서 고친 원고를 지우고 NAS 원고로 되돌림' });
  });
  queueNasEdited(id);
  return { ok: true };
});
// ── NAS 「앱 수정본」: 고친 원고를 NAS 책 폴더 안에 따로 쓴다 (사용자 결정 2026-12-17, NAS 원본은 그대로) ─────────────
// 고칠 때마다 바로 쓰지 않고 조금 기다렸다가 한 번에 (잇달아 고치면 마지막 것만). 결과는 화면에 알린다
const nasTimers = new Map();
const nasState = new Map(); // 책 id → { pending } 또는 { at, ok, error, count }
const nasRuns = new Map();
function setNasState(id, state) {
  nasState.set(id, state);
  send('manuscript:nas', { id, ...state });
}
function queueNasEdited(id, wait = 4000) {
  clearTimeout(nasTimers.get(id));
  const request = { pending: true };
  setNasState(id, request);
  nasTimers.set(id, setTimeout(() => {
    nasTimers.delete(id);
    runNasPush(id, request);
  }, wait));
}
async function nasEditedFiles(project, folder, info) {
  const base = { title: project.titleKo || project.title || folder, folder, when: new Date().toLocaleString('ko-KR') };
  const ms = project.manuscript;
  if (info.html) return EN.htmlFiles({ ...base, folder: nasFolder(folder), units: info.units, ids: htmlIds(project) });
  if (info.kind === 'text') {
    const edits = (ms && ms.edits) || [];
    if (!edits.length) return EN.emptyFiles(base);
    const applied = await pybuild.applyEdits(info.srcDir, edits);
    return EN.textFiles({ ...base, units: info.units, edits, applied });
  }
  if (!ms || !ms.lessons) return EN.emptyFiles(base);
  return EN.lessonFiles({ ...base, orig: info.lessons, now: ms.lessons, books: info.books });
}
async function pushNasEdited(id) {
  const project = await shelf.load(id);
  if (!project.finished || project.finished.local) return;
  const folder = sourceFolder(project, []) || sourceFolder(project, (await moduleList()).modules);
  if (!folder) return;
  const info = await sourceInfo(folder);
  const files = await nasEditedFiles(project, folder, info);
  let state;
  try {
    await api.saveEdited(nasFolder(folder), files);
    const note = files.find(f => f.name === EN.NOTE);
    const m = note && note.text.match(/## 고친 곳 (\d+)개/);
    state = { at: new Date().toISOString(), ok: true, count: m ? Number(m[1]) : 0, where: `${nasFolder(folder)}/앱 수정본` };
  } catch (e) {
    state = { at: new Date().toISOString(), ok: false, error: e.message };
  }
  return state;
}
async function runNasPush(id, request) {
  const run = (nasRuns.get(id) || Promise.resolve()).then(async () => {
    if (nasState.get(id) !== request) return;
    let state;
    try { state = await pushNasEdited(id); }
    catch (e) { state = { at: new Date().toISOString(), ok: false, error: e.message }; }
    if (nasState.get(id) !== request) return;
    if (state) setNasState(id, state);
    else nasState.delete(id);
  });
  nasRuns.set(id, run);
  try { await run; }
  finally { if (nasRuns.get(id) === run) nasRuns.delete(id); }
}
ipcMain.handle('manuscript:nasState', (_e, { id }) => nasState.get(id) || null);
ipcMain.handle('manuscript:nasPush', async (_e, { id }) => {
  needLogin();
  clearTimeout(nasTimers.get(id)); nasTimers.delete(id);
  const request = { pending: true };
  setNasState(id, request);
  await runNasPush(id, request);
  return nasState.get(id) || null;
});
const reportOver = (text) => (String(text || '').match(/over=([^\s]*)/) || [, ''])[1].split(',').filter(Boolean).map(x => x.split(':')[0]);
/**
 * 고친 원고(없으면 NAS 원고)로 판 하나를 짜서 숨은 샌드박스 창에 띄운다 (원래 틀의 검사 스크립트가 쓰는 줄을 그리고 넘친 쪽을 적을 때까지).
 * bleed 3 이면 인쇄소용(재단 여백 3mm). { win, over: [넘친 쪽], outDir } — win 은 부른 쪽이 닫는다
 */
async function layoutEdition(project, edition, bleed = 0, { recolor = true } = {}) {
  const folder = sourceFolder(project, []) || sourceFolder(project, (await moduleList()).modules);
  if (!folder) throw new Error('원고 폴더를 찾지 못했어요.');
  const info = await sourceInfo(folder);
  let html;
  if (info.html) {
    const o = info.outputs.find(x => x.name === edition);
    if (!o) throw new Error('없는 판이에요.');
    let h = H.applyIds(o.html, htmlIds(project), o.name, info.units);
    // 책 폴더의 표지 그림이 있으면 그것을 (HTML 이 이미 쓰고 있으면 그대로). 없을 때만 앱에서 고른 표지 그림 (첫 쪽 위).
    // 그림을 받지 못하면(끊김 따위) 그림 없이 짠다
    if (info.coverRel) { if (!h.includes(info.coverRel)) h = H.withCover(h, pathToFileURL(path.join(info.srcDir, ...info.coverRel.split('/'))).href, { full: true }); }
    else if (project.cover && project.cover.c) { try { h = H.withCover(h, pathToFileURL(await coverFile(project.id, project.cover.c)).href); } catch (e) { console.warn('cover', e.message); } }
    if (bleed) h = H.withVars(h, { '--bleed': `${bleed}mm` }); // 인쇄소용: 규약의 --bleed 로 판 크기를 늘린다
    // 그림·글꼴은 html/ 폴더를 기준으로 (images/ fonts/)
    const base = `<base href="${pathToFileURL(info.srcDir).href.replace(/\/?$/, '/')}">`;
    html = /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, (x) => x + base) : base + h;
  } else if (info.kind === 'text') {
    if (!textEditions(project, info).some(e => e.ed === edition)) throw new Error('없는 판이에요.');
    const { outputs } = await pybuild.buildAll(info.srcDir, { bleed, edits: (project.manuscript && project.manuscript.edits) || [] });
    const o = M.pickOutput(outputs, edition, bleed);
    if (!o) throw new Error('원고 틀이 이 판을 짜지 않았어요.');
    // 틀이 그림·글꼴을 상대 주소로 읽는다 — 원고 폴더를 기준으로
    const base = `<base href="${pathToFileURL(info.srcDir).href.replace(/\/?$/, '/')}">`;
    html = /<head[^>]*>/i.test(o.html) ? o.html.replace(/<head[^>]*>/i, (h) => h + base) : base + o.html;
  } else {
    if (!['t', 'el', 'mh'].includes(edition)) throw new Error('없는 판이에요.');
    const lessons = (project.manuscript && project.manuscript.lessons) || null;
    html = await pybuild.buildHtml(info.srcDir, { edition, bleed, lessons });
  }
  // 「디자인 만들기」로 고른 디자인이 있으면 틀의 색만 그 디자인 색으로 (쪽 짜임·글꼴은 원래 틀 그대로).
  // 틀의 색은 짜기 전 HTML(.svg 그림을 넣은 것)에서 찾는다 — 화면 미리보기도 이 palette 로 칠해서 PDF 와 같은 색이 된다
  // 디자인 바꾸기는 뺐다 (사용자 결정 2026-12-19, DESIGN_OFF) — 늘 원래 틀의 색으로 짠다
  const design = recolor && !DESIGN_OFF ? D.bookDesign(project.booklet) : null;
  const svg = templateSvg(info.srcDir); // 미리보기는 짠 뒤에 그림을 넣는다 — 같은 읽기(한 번 읽은 그림)를 쓴다
  let palette = null;
  if (design || !recolor) {
    const inl = FD.mapMarkup(html, (v) => v, svg);
    palette = FD.templatePalette(inl);
    if (design) html = FD.recolorHtml(inl, design, { palette });
  }
  html = localFonts(html, info.srcDir);
  const outDir = path.join(msRoot(folder), 'out');
  fs.mkdirSync(outDir, { recursive: true });
  const htmlFile = path.join(outDir, `${edition.replace(/[^\w-]/g, '_')}-${bleed}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.html`);
  fs.writeFileSync(htmlFile, html);
  const win = pybuild.sandboxWindow();
  try {
    await win.loadFile(htmlFile);
    // 틀의 검사 스크립트(#report)나 쪽 나누기 스크립트(제목 PAGINATED n)가 끝날 때까지. 스크립트가 없는 틀은 글꼴만 기다린다
    const report = await win.webContents.executeJavaScript(`document.fonts.ready.then(() => new Promise((res) => {
      const t0 = Date.now();
      const quiet = !document.querySelector('script');
      const measure = ${info.html ? 'true' : 'false'}; // HTML 책: 쪽(section.page) 안 글이 쪽 밖으로 넘쳤는지 재어 본다
      (function wait() {
        const r = document.getElementById('report');
        if (r) return res(r.textContent);
        if (/^PAGINATED\\b/.test(document.title) || quiet) {
          const over = [...document.querySelectorAll('.page')].map((p, i) => ((p.dataset.over || (measure && (p.scrollHeight > p.clientHeight + 2 || p.scrollWidth > p.clientWidth + 2))) ? (p.dataset.n || p.dataset.page || String(i + 1)) : '')).filter(Boolean);
          return res('over=' + over.join(','));
        }
        if (Date.now() - t0 > 25000) return res('');
        setTimeout(wait, 100);
      })();
    }))`);
    return { win, over: reportOver(report), outDir, info, palette, svg };
  } catch (e) { win.destroy(); throw e; } finally { fs.rm(htmlFile, { force: true }, () => {}); }
}
/** 판 이름 (12과 꼴은 교사용·초등용·중고등용, 글 토막 꼴은 그 판에 맞춘 완성본 PDF 의 이름) */
function editionLabel(project, info, edition) {
  if (info && info.kind === 'text') { const e = textEditions(project, info).find(x => x.ed === edition); return e ? e.label : edition; }
  return EDITION_LABEL[edition] || edition;
}
const EDITION_LABEL = { t: '교사용', el: '초등용', mh: '중고등용' };
/** 판 하나를 PDF 로. { file, over } */
async function renderEdition(project, edition, bleed = 0) {
  const { win, over, outDir, info } = await layoutEdition(project, edition, bleed);
  try {
    const pdf = await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true });
    const name = `${project.titleKo || project.title} ${editionLabel(project, info, edition)}${bleed ? ' (인쇄소용)' : ''}`.replace(/[\\/:*?"<>|]+/g, ' ').trim();
    const dir = path.join(outDir, `pdf-${Date.now()}`);
    fs.mkdirSync(dir);
    const file = path.join(dir, `${name}.pdf`);
    fs.writeFileSync(file, pdf);
    // 지난번에 짠 PDF 는 지운다
    for (const n of fs.readdirSync(outDir)) if (n.startsWith('pdf-') && n !== path.basename(dir)) fs.rm(path.join(outDir, n), { recursive: true, force: true }, () => {});
    return { file, over };
  } finally { win.destroy(); }
}
// 앱 화면의 책자 미리보기: 짠 쪽들을 스크립트 없이 그대로 (화면에서는 글을 눌러 고친다)
ipcMain.handle('manuscript:preview', async (_e, { id, edition }) => {
  needLogin();
  try {
    const project = await shelf.load(id);
    // 원래 색으로 짜서(쪽 나누기는 색과 상관없다) 원래 색 책자를 돌려준다 (틀의 .svg 그림은 그 안에 넣어 둔다).
    // 디자인 색은 화면이 받은 때의 디자인으로 입힌다 — 짜는 사이에 디자인을 바꿔도 새 색이 남고, 시안 미리보기도 이 책자로 그린다
    const { win, over, palette, svg } = await layoutEdition(project, edition, 0, { recolor: false });
    try {
      const laid = await win.webContents.executeJavaScript(`(() => { document.querySelectorAll('script').forEach(s => s.remove()); return '<!DOCTYPE html>' + document.documentElement.outerHTML; })()`);
      return { ok: true, html: FD.mapMarkup(laid, (v) => v, svg), palette, over, rev: project.rev };
    } finally { win.destroy(); }
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('manuscript:render', async (_e, { id, edition, bleed }) => {
  needLogin();
  try {
    const project = await shelf.load(id);
    const r = await renderEdition(project, edition, bleed ? 3 : 0);
    const out = freeName(app.getPath('downloads'), path.basename(r.file));
    fs.copyFileSync(r.file, out);
    shell.showItemInFolder(out);
    return { ok: true, over: r.over, file: out };
  } catch (e) { return { ok: false, error: e.message }; }
});
/** 지금 원고(고친 것이 있으면 그것)와 칸들 */
async function currentLessons(id) {
  const project = await shelf.current(id);
  const folder = sourceFolder(project, []) || (project.finished && (await moduleList().then(l => sourceFolder(project, l.modules)).catch(() => null)));
  if (!folder) throw new Error('원고 폴더를 찾지 못했어요.');
  const info = await sourceInfo(folder);
  const lessons = (project.manuscript && project.manuscript.lessons) || info.lessons;
  return { project, info, lessons, fields: lessons.map(l => M.lessonFields(l, info.books)) };
}
// 미리보기에서 누른 글이 원고의 어느 칸인지 (글 토막 꼴은 어느 토막인지 — 같은 글이 여럿이면 그 쪽의 다른 글(context)로 가린다)
ipcMain.handle('manuscript:locate', async (_e, { id, text, prefer, context, dataId, edition }) => {
  needLogin();
  try {
    const project = await shelf.current(id);
    const folder = sourceFolder(project, []) || (project.finished && (await moduleList().then(l => sourceFolder(project, l.modules)).catch(() => null)));
    if (!folder) throw new Error('원고 폴더를 찾지 못했어요.');
    const info = await sourceInfo(folder);
    if (info.kind === 'text') {
      const units = textUnits(project, info);
      // HTML 책은 누른 글의 data-id 로 바로 찾는다
      let byId = info.html && typeof dataId === 'string' ? units.findIndex(x => x.id === dataId && x.eds.includes(edition)) : -1;
      if (byId < 0 && info.html && typeof dataId === 'string') byId = units.findIndex(x => x.id === dataId);
      const i = byId >= 0 ? byId : M.locateUnit(units, String(text || '').slice(0, 5000), String(context || '').slice(0, 20000));
      if (i < 0) return { ok: true, at: null };
      const u = units[i];
      const matches = units.filter(x => x.t === u.t);
      const unit = { f: u.f, s: u.s, t: u.t, line: u.line, edited: !!u.edited, orig: info.units[i].t, uses: matches.length };
      if (info.html) {
        unit.htmlKey = u.key;
        unit.editions = u.eds;
        unit.sameEditions = [...new Set(matches.flatMap(x => x.eds))];
      }
      return { ok: true, at: { unit } };
    }
    const { fields } = await currentLessons(id);
    return { ok: true, at: M.locate(fields.map(f => ({ fields: f })), String(text || '').slice(0, 5000), Number.isInteger(prefer) ? prefer : -1) };
  } catch (e) { return { ok: false, error: e.message }; }
});
// 칸 하나(목록이면 그 한 줄)를 메모대로 Claude 에게 고쳐 달라고 한다 — 고친 안만 돌려주고, 반영은 화면에서
ipcMain.handle('manuscript:ask', async (_e, { id, index, fi, j, k, unit, note }) => {
  needLogin();
  try {
    if (unit) {
      const project = await shelf.current(id);
      const folder = sourceFolder(project, []) || (project.finished && (await moduleList().then(l => sourceFolder(project, l.modules)).catch(() => null)));
      if (!folder) throw new Error('원고 폴더를 찾지 못했어요.');
      const info = await sourceInfo(folder);
      const u = textUnits(project, info).find(x => x.f === unit.f && x.s === unit.s);
      if (!u) return { ok: false, error: '원고에서 이 글을 찾지 못했어요.' };
      const r = await api.edition({
        kind: 'lesson', step: 'revise', docTitle: project.titleKo || project.title,
        part: { where: `원고 ${u.f} ${u.line}째 줄의 글 (책자에 그대로 찍히는 한 토막)`, audience: '', text: u.t },
        note: String(note || '').slice(0, 2000),
      });
      return { ok: true, text: r.text, explanation: r.explanation, base: u.t };
    }
    const { project, lessons, fields } = await currentLessons(id);
    const f = fields[index] && fields[index][fi];
    if (!f) return { ok: false, error: '없는 칸이에요.' };
    let text = f.value;
    if (f.kind === 'texts') text = f.value[j];
    else if (f.kind === 'pairs') text = f.value[j] && f.value[j][k];
    if (typeof text !== 'string' || (f.kind !== 'text' && f.kind !== 'texts' && f.kind !== 'pairs')) return { ok: false, error: '이 칸은 Claude 에게 맡길 수 없어요.' };
    const audience = { 중고등용: '중고등부 학생', 초등용: '초등학교 4~6학년', 교사용: '공과 교사' }[f.group] || '';
    const l = lessons[index];
    const r = await api.edition({
      kind: 'lesson', step: 'revise', docTitle: project.titleKo || project.title,
      part: { where: `${l.no}과 「${l.title}」 · ${f.label}${f.kind !== 'text' ? ` ${j + 1}번` : ''} (원고의 {낱말}은 빈칸 정답 표기)`, audience, text },
      note: String(note || '').slice(0, 2000),
    });
    return { ok: true, text: r.text, explanation: r.explanation, base: text };
  } catch (e) { return { ok: false, error: e.message }; }
});

// NAS 에 둔 원본·책자 PDF 를 받아 내려받기 폴더에 저장하고 보여 준다
ipcMain.handle('file:download', async (_e, { id, key }) => {
  needLogin();
  const project = await shelf.current(id);
  const entry = (project.files || []).find(f => f.key === key);
  if (!entry) return { ok: false, error: '파일을 찾지 못했어요.' };
  try {
    const file = await shelf.downloadFile(id, entry, app.getPath('downloads'));
    shell.showItemInFolder(file);
    return { ok: true, file };
  } catch (e) { return { ok: false, error: e.message }; }
});

/**
 * 예전(0.1.4 까지) 이 컴퓨터에만 있던 책을 공유 책장으로 옮긴다. 옮긴 파일은 projects-moved 에 남겨 둔다(지우지 않음)
 * @returns {Promise<number>} 옮긴 권수
 */
let migrating = null;
function migrateLocal() {
  if (migrating) return migrating;
  migrating = (async () => {
    const dir = path.join(userDir(), 'projects');
    let names = [];
    try { names = fs.readdirSync(dir).filter(f => f.endsWith('.json')); } catch { return 0; }
    if (!names.length || !getToken()) return 0;
    const moved = path.join(userDir(), 'projects-moved');
    fs.mkdirSync(moved, { recursive: true });
    let n = 0;
    for (const f of names) {
      try {
        const project = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        project.files = Array.isArray(project.files) ? project.files : [];
        await shelf.create(project);
        fs.renameSync(path.join(dir, f), path.join(moved, f));
        n++;
      } catch (e) {
        if (e.status === 401 || e.status === 0) break; // 로그인·연결 문제면 다음에 다시
        // 팀 책장에서 지운 책이면 다시 올리지 않는다 (파일은 projects-moved 에 남김)
        if (e.status === 409) { try { fs.renameSync(path.join(dir, f), path.join(moved, f)); } catch { /* */ } }
      }
    }
    if (n) send('shelf:notice', { message: `이 컴퓨터에만 있던 책 ${n}권을 팀 책장에 올렸어요.`, refresh: true });
    return n;
  })().finally(() => { migrating = null; });
  return migrating;
}

// ── 로그인 · 설정 · 용어집 ────────────────────────────────────
ipcMain.handle('auth:status', () => { const s = readSettings(); return { loggedIn: !!getToken(), email: s.email || '', role: s.role || '', server: s.server || '' }; });
ipcMain.handle('auth:login', async (_e, { email, password }) => {
  const r = await api.login(email, password).catch(e => ({ error: e.message }));
  if (r.error) return { ok: false, error: r.error };
  await writeToken(r.hubToken);
  tokenCache = r.hubToken;
  writeSettings({ ...readSettings(), email: r.email, role: r.role });
  migrateLocal().catch(() => {});
  flushOutbox();
  return { ok: true, email: r.email, role: r.role };
});
// 로그아웃 전에 번역을 멈추고 자리를 내놓는다 (토큰이 없으면 서버에 알릴 수 없어 2분 동안 자리가 남는다)
ipcMain.handle('auth:logout', async () => { await stopAll(5000); await writeToken(''); tokenCache = ''; return true; });
/** 서버 주소는 https 만(시험용 내 컴퓨터 주소는 예외). 주소가 바뀌면 로그인 토큰을 지워 다른 곳으로 보내지 않는다. */
function cleanServer(v) {
  const raw = String(v || '').trim().replace(/\/+$/, '');
  if (!raw) return '';
  let u;
  try { u = new URL(raw); } catch { throw new Error('서버 주소가 올바르지 않아요.'); }
  const local = u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname);
  if (u.protocol !== 'https:' && !local) throw new Error('서버 주소는 https:// 로 시작해야 해요.');
  return u.origin;
}
ipcMain.handle('settings:server', async (_e, server) => {
  const s = readSettings();
  let next;
  try { next = cleanServer(server); } catch (e) { return { ok: false, error: e.message }; }
  if ((s.server || '') !== next) { await stopAll(5000); await writeToken(''); tokenCache = ''; }
  s.server = next;
  writeSettings(s);
  return { ok: true, server: next };
});
ipcMain.handle('glossary:get', () => api.getGlossary().catch(e => ({ error: e.message })));
ipcMain.handle('glossary:save', (_e, body) => api.saveGlossary(body).catch(e => ({ error: e.message })));

// ── 번역 진행 ───────────────────────────────────────────────
// 책자마다 모양이 다르도록, 새 문서는 바로 앞 작업과 다른 테마로 시작한다 (책자 탭에서 바꿀 수 있음)
async function pickTheme() {
  const keys = Object.keys(THEMES);
  let last = '';
  try { const r = await shelf.list(); last = (r.books[0] && r.books[0].theme) || ''; } catch { /* */ }
  const pool = keys.filter(k => k !== last);
  return pool[Math.floor(Math.random() * pool.length)];
}

const running = new Map(); // projectId → AbortController

/**
 * 한 책은 한 컴퓨터만 번역·다듬는다. 서버에 자리를 잡고 30초마다 알린다(2분 넘게 소식이 없으면 다른 컴퓨터가 넘겨받을 수 있다).
 * @returns {Promise<{ ok: true, release: () => void } | { ok: false, error }>}
 */
async function claimRun(id, kind) {
  // 이 책의 앞 자리 내놓기가 아직 서버에 가는 중이면 끝날 때까지 기다린다 (늦게 닿은 내놓기가 새 자리를 지우지 않게)
  await Promise.all([...ending].filter(e => e.bookId === id));
  let r;
  try { r = await shelf.runLock(id, 'start', kind); }
  catch (e) { return { ok: false, error: e.message }; }
  if (r.busy) return { ok: false, error: r.error || `${r.busy.name || '다른 분'} 님 컴퓨터에서 이 책을 번역하고 있어요.` };
  const beat = setInterval(() => shelf.runLock(id, 'beat', kind).catch(() => {}), 30 * 1000);
  return {
    ok: true,
    /** 자리를 내놓는다. 내놓기 요청이 끝나면 풀리는 약속을 돌려준다 */
    release: () => {
      clearInterval(beat);
      const end = shelf.runLock(id, 'end', kind).catch(() => {});
      end.bookId = id;
      ending.add(end);
      end.finally(() => ending.delete(end));
      return end;
    },
  };
}
const ending = new Set(); // 자리를 내놓는 중인 요청 (앱을 끄기 전에 기다린다)
const wait = (ms) => new Promise(r => setTimeout(r, ms));

/**
 * 돌고 있는 번역·다듬기를 모두 멈추고, 서버의 자리도 내놓을 때까지(최대 limitMs) 기다린다.
 * 번역은 묶음마다 저장되므로, 다음에 「번역 시작」을 누르면 멈춘 자리부터 이어진다
 */
async function stopAll(limitMs = 8000) {
  for (const c of running.values()) c.abort();
  const until = Date.now() + limitMs;
  while (running.size && Date.now() < until) await wait(100);
  await Promise.race([Promise.all([...ending]), wait(Math.max(0, until - Date.now()))]);
}

ipcMain.handle('translate:start', async (_e, id) => {
  needLogin();
  if (running.has(id)) return { ok: true, already: true };
  const ctl = new AbortController();
  running.set(id, ctl); // 자리를 잡는 사이 두 번 눌려도 한 번만 돌게 먼저 적어 둔다
  const claim = await claimRun(id, 'translate');
  if (!claim.ok) { running.delete(id); return claim; }
  (async () => {
    let project;
    let done = 0;
    let todo = [];
    try {
      project = await shelf.update(id, (p) => { p.stage = 'translating'; });
      todo = batches(project);
      send('translate:progress', { id, state: 'running', done, batches: todo.length, stats: stats(project) });
      // 장(section) 몇 개를 함께 번역한다. 한 장 안의 묶음은 차례대로 보내 앞 묶음 번역을 흐름 참고(previous)로 넘긴다
      // (묶음을 아무렇게나 함께 보내면 바로 앞 묶음이 아직 번역 중이라 흐름 참고가 늘 비어 버린다)
      // 제목 없는 긴 문서는 장 하나라 차례대로만 돌게 되므로, 한 줄은 묶음 LANE_MAX 개까지로 끊는다 (끊긴 자리만 흐름 참고가 빈다)
      const LANE_MAX = 4;
      const lanes = [];
      for (const batch of todo) {
        const lane = lanes[lanes.length - 1];
        if (lane && lane[0].sectionId === batch.sectionId && lane.length < LANE_MAX) lane.push(batch); else lanes.push([batch]);
      }
      // 한 줄에서 번역 말고 다른 오류(저장 실패 등)가 나면 다른 줄도 바로 멈춘다 (줄 하나가 장 하나라 runPool 은 줄 사이에서만 살핀다)
      await runPool(lanes, PARALLEL, async (lane) => { try { for (const batch of lane) {
        if (ctl.signal.aborted) return;
        const segs = batch.blocks.map(b => ({ id: b.id, type: b.type, text: b.src }));
        // 문서 제목도 첫 묶음에 함께 번역해 책 제목 기본값으로 쓴다
        if (!project.titleKo && batch === todo[0]) segs.push({ id: '__title', type: 'heading', text: project.title });
        let r;
        try {
          r = await api.translateBatch({ docTitle: project.title, previous: previousContext(project, segs[0].id), segments: segs, instruction: project.instruction || '' }, {
            signal: ctl.signal,
            onWait: (ms, why) => send('translate:progress', { id, state: 'waiting', waitMs: ms, message: why, done, batches: todo.length, stats: stats(project) }),
          });
        } catch (e) {
          if (e.status === -1) return;
          // 로그인이 풀렸으면 함께 가던 요청도 바로 멈춰 곧장 알린다
          if (e.status === 401) { ctl.abort(); throw e; }
          project = await shelf.update(id, (p) => {
            for (const b of batch.blocks) { const t = findBlock(p, b.id); if (t && t.status === 'pending') t.status = 'failed'; }
            p.log.push({ at: new Date().toISOString(), text: `번역 실패: ${e.message}` });
          });
          continue;
        }
        // 그사이 화면이나 다른 분이 고친 내용을 덮어쓰지 않도록 지금 판에 합친다 (빈 문단만 채운다)
        project = await shelf.update(id, (p) => {
          for (const seg of r.segments) {
            if (seg.id === '__title') { p.titleKo = seg.text; continue; }
            const t = findBlock(p, seg.id);
            if (t && (t.status === 'pending' || t.status === 'failed')) { t.ko = seg.text; t.status = 'translated'; }
          }
          for (const n of r.notes || []) p.notes.push({ section: batch.sectionId, text: n });
        });
        done++;
        send('translate:progress', { id, state: 'running', done, batches: todo.length, stats: stats(project) });
      } } catch (e) { ctl.abort(); throw e; } }, { stop: () => ctl.signal.aborted });
      project = await shelf.update(id, (p) => {
        const st = stats(p);
        p.stage = st.translated === st.total ? 'reviewing' : 'organized';
        p.log.push({ at: new Date().toISOString(), text: ctl.signal.aborted ? '번역을 멈춤' : `번역 끝 · ${st.translated}/${st.total} 문단` });
      });
      send('translate:progress', { id, state: ctl.signal.aborted ? 'stopped' : 'finished', done, batches: todo.length, stats: stats(project) });
    } catch (e) {
      send('translate:progress', { id, state: 'error', message: e.message, done, batches: todo.length, stats: project ? stats(project) : null });
    } finally {
      running.delete(id);
      const ended = claim.release();
      // 번역이 처음으로 다 끝나면 이어서 두 판(코어 트레이닝판 · 교회 공과판)으로 엮는다 (자리를 내놓은 뒤에 다시 잡는다)
      if (project && !ctl.signal.aborted && !project.editions && E.isFullyTranslated(project)) {
        ended.then(() => startEditions(id, { kinds: E.KINDS, auto: true })).then((r) => {
          if (r && !r.ok) send('shelf:notice', { message: `판으로 엮기를 시작하지 못했어요: ${r.error}` });
        }).catch(() => {});
      }
    }
  })();
  return { ok: true };
});
// ── 책 전체 지시로 이미 번역된 문단을 한꺼번에 다듬기 (되돌릴 수 있게 문단마다 기록) ─────
ipcMain.handle('revise:all', async (_e, { id, instruction }) => {
  needLogin();
  if (running.has(id)) return { ok: false, error: '번역이나 다듬기가 이미 진행 중이에요.' };
  const text = String(instruction || '').trim().slice(0, 2000);
  if (!text) return { ok: false, error: '지시를 써 주세요.' };
  const ctl = new AbortController();
  running.set(id, ctl);
  // 다른 컴퓨터에서 번역·다듬기 중이면 지시도 바꾸지 않고 돌려보낸다
  const claim = await claimRun(id, 'revise');
  if (!claim.ok) { running.delete(id); return claim; }
  const giveUp = (error) => { running.delete(id); claim.release(); return { ok: false, error }; };
  let project;
  try {
    project = await shelf.update(id, (p) => { p.instruction = text; });
  } catch (e) { return giveUp(e.message); }
  const todo = reviseBatches(project);
  if (!todo.length) return giveUp('다듬을 번역이 아직 없어요.');
  const runAt = new Date().toISOString();
  (async () => {
    let done = 0, changed = 0;
    const ev = (state, extra = {}) => send('translate:progress', { id, kind: 'revise', state, done, batches: todo.length, changed, stats: stats(project), ...extra });
    ev('running');
    try {
      await runPool(todo, PARALLEL, async (batch) => {
        const segs = batch.blocks.map(b => ({ id: b.id, type: b.type, text: b.src, current: b.ko }));
        let r;
        try {
          r = await api.translateBatch({ docTitle: project.title, segments: segs, instruction: text }, { signal: ctl.signal, onWait: (ms, why) => ev('waiting', { waitMs: ms, message: why }) });
        } catch (e) {
          if (e.status === -1) return;
          if (e.status === 401) { ctl.abort(); throw e; }
          project = await shelf.update(id, (p) => { p.log.push({ at: new Date().toISOString(), text: `전체 다듬기 일부 실패: ${e.message}` }); });
          return;
        }
        let now = 0;
        project = await shelf.update(id, (p) => {
          now = 0;
          for (const seg of r.segments) {
            const b = findBlock(p, seg.id);
            const before = segs.find(x => x.id === seg.id);
            // 그사이 손으로(또는 다른 분이) 고친 문단은 건드리지 않는다
            if (!b || !before || b.ko !== before.current || !seg.text.trim() || seg.text === b.ko) continue;
            b.history = b.history || [];
            b.history.push({ at: new Date().toISOString(), before: b.ko, after: seg.text, status: b.status, note: `전체 지시: ${text.slice(0, 80)}`, runAt });
            b.ko = seg.text;
            if (b.status === 'approved') b.status = 'translated';
            now++;
          }
          // 도중에 꺼지거나 로그인이 풀려도 이번에 바꾼 문단을 되돌릴 수 있게, 바꿀 때마다 적어 둔다
          // (묶음이 함께 돌아 저장 순서가 섞여도 이번 다듬기에서 지금까지 바꾼 수를 센다)
          if (changed + now) p.lastRevise = { at: runAt, instruction: text, changed: changed + now };
          if (!now) return false;
        });
        changed += now;
        done++;
        ev('running');
      }, { stop: () => ctl.signal.aborted });
      project = await shelf.update(id, (p) => {
        // 하나도 바꾸지 않았으면 앞선 다듬기의 되돌리기를 그대로 남겨 둔다
        if (changed) p.lastRevise = { at: runAt, instruction: text, changed };
        p.log.push({ at: new Date().toISOString(), text: `${ctl.signal.aborted ? '전체 다듬기 멈춤' : '전체 다듬기 끝'} · ${changed}문단 고침 · 지시: ${text.slice(0, 60)}` });
      });
      ev(ctl.signal.aborted ? 'stopped' : 'finished');
    } catch (e) {
      ev('error', { message: e.message });
    } finally {
      running.delete(id);
      claim.release();
    }
  })();
  return { ok: true };
});
ipcMain.handle('revise:undoAll', async (_e, { id }) => {
  needLogin();
  if (running.has(id)) return { ok: false, error: '다듬기가 끝난 뒤에 되돌릴 수 있어요.' };
  const cur = await shelf.load(id);
  if (cur._meta.run) return { ok: false, error: `${cur._meta.run.name || '다른 분'} 님 컴퓨터에서 다듬는 중이에요. 끝난 뒤에 되돌릴 수 있어요.` };
  let undone = 0, kept = 0, none = false;
  const project = await shelf.update(id, (p) => {
    undone = 0; kept = 0; none = false;
    const runAt = p.lastRevise && p.lastRevise.at;
    if (!runAt) { none = true; return false; }
    for (const s of p.sections) for (const b of s.blocks) {
      const h = b.history && b.history[b.history.length - 1];
      if (!h || h.runAt !== runAt) continue;
      if (b.ko !== h.after) { kept++; continue; } // 그 뒤 손으로 고친 문단은 그대로 둔다
      b.history.pop(); b.ko = h.before; undone++;
      if (h.status) b.status = h.status; // 감수 완료였던 문단은 감수 완료로 돌린다
    }
    p.lastRevise = null;
    const st = stats(p);
    if (st.total && st.approved === st.total && p.stage !== 'done') p.stage = 'approved';
    p.log.push({ at: new Date().toISOString(), text: `전체 다듬기 되돌림 · ${undone}문단${kept ? ` (손으로 더 고친 ${kept}문단은 그대로)` : ''}` });
  });
  if (none) return { ok: false, error: '되돌릴 전체 다듬기가 없어요.' };
  return { ok: true, undone, kept, project };
});

ipcMain.handle('translate:stop', (_e, id) => { const c = running.get(id); if (c) c.abort(); return true; });


// ── 책자 메모 → Claude 가 고친 안 → 사람이 반영 ─────────────────
function neighbours(project, blockId) {
  const all = project.sections.flatMap(s => s.blocks);
  const i = all.findIndex(b => b.id === blockId);
  return { before: i > 0 ? (all[i - 1].ko || all[i - 1].src) : '', after: i >= 0 && i < all.length - 1 ? (all[i + 1].ko || all[i + 1].src) : '' };
}

// ── 팀 메모 (사용자 2026-12-30): 글은 그대로 두고 생각만 남긴다. 책(project.memos)에 저장돼 팀 모두가 본다. Claude 에게 가지 않는다
const MEMO_MAX = 500;
ipcMain.handle('memo:add', (_e, { id, key, where, quote, text, name }) => {
  needLogin();
  const t = String(text || '').trim().slice(0, 2000);
  if (!t) return shelf.current(id);
  const m = { id: newCid(), key: String(key || '').slice(0, 200), where: String(where || '').slice(0, 200), quote: String(quote || '').slice(0, 300), text: t, by: readSettings().email || '', name: String(name || '').slice(0, 60), at: new Date().toISOString() };
  return shelf.update(id, (p) => {
    p.memos = Array.isArray(p.memos) ? p.memos : [];
    p.memos.push(m);
    if (p.memos.length > MEMO_MAX) p.memos.splice(0, p.memos.length - MEMO_MAX);
  });
});
// 메모가 말한 것을 고쳤으면 체크 (사용자 2026-12-30): 누가 언제 끝냈는지 남긴다. 다시 누르면 풀린다
ipcMain.handle('memo:done', (_e, { id, memoId, done, name }) => {
  needLogin();
  const mark = done ? { by: readSettings().email || '', name: String(name || '').slice(0, 60), at: new Date().toISOString() } : null;
  return shelf.update(id, (p) => {
    const m = (p.memos || []).find(x => x.id === memoId);
    if (!m || !!m.done === !!done) return false;
    if (mark) m.done = mark; else delete m.done;
  });
});
ipcMain.handle('memo:remove', (_e, { id, memoId }) => {
  needLogin();
  return shelf.update(id, (p) => {
    const before = Array.isArray(p.memos) ? p.memos.length : 0;
    p.memos = (p.memos || []).filter(m => m.id !== memoId);
    if (p.memos.length === before) return false;
  });
});
ipcMain.handle('comment:add', (_e, { id, blockId, note }) => {
  needLogin();
  const payload = { blockId, note: String(note || '').trim().slice(0, 2000), cid: newCid(), at: new Date().toISOString() };
  return shelf.update(id, commentFn(payload), { op: 'comment', payload });
});
ipcMain.handle('comment:revise', async (_e, { id, blockId, commentId }) => {
  needLogin();
  const project = await shelf.current(id);
  const b = findBlock(project, blockId);
  const c = b && (b.comments || []).find(x => x.id === commentId);
  if (!c) return { ok: false, error: '메모를 찾지 못했어요.' };
  const base = b.ko || '';
  try {
    const r = await api.revise({ docTitle: project.title, type: b.type, source: b.src, current: base, note: c.note, ...neighbours(project, blockId) });
    // 기다리는 사이 바뀐 것과 합친다
    const saved = await shelf.update(id, (p) => {
      const b2 = findBlock(p, blockId);
      const c2 = b2 && (b2.comments || []).find(x => x.id === commentId);
      if (!c2 || c2.state === 'dismissed' || c2.state === 'applied') return false;
      Object.assign(c2, { state: 'proposed', proposal: r.text, explanation: r.explanation, base });
    });
    return { ok: true, project: saved };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});
ipcMain.handle('comment:apply', async (_e, { id, blockId, commentId, text }) => {
  needLogin();
  const out = {};
  const saved = await shelf.update(id, applyCommentFn({ blockId, commentId, text, at: new Date().toISOString() }, out));
  return out.conflict ? Object.assign(saved, { applyConflict: true }) : saved;
});
ipcMain.handle('comment:dismiss', (_e, { id, blockId, commentId }) => {
  needLogin();
  return shelf.update(id, (p) => {
    const b = findBlock(p, blockId);
    const c = b && (b.comments || []).find(x => x.id === commentId);
    if (!c) return false;
    c.state = 'dismissed';
  });
});
ipcMain.handle('block:undo', async (_e, { id, blockId }) => {
  needLogin();
  let refused = false;
  const saved = await shelf.update(id, (p) => {
    refused = false;
    const b = findBlock(p, blockId);
    const h = b && b.history && b.history[b.history.length - 1];
    if (!h) return false;
    // 반영한 뒤 손으로 또 고쳤다면 되돌리지 않는다(그 고침을 잃지 않게)
    if ((b.ko || '') !== h.after) { refused = true; return false; }
    b.history.pop();
    b.ko = h.before;
    const c = (b.comments || []).find(x => x.historyAt === h.at);
    if (c) { c.state = 'proposed'; delete c.historyAt; }
    p.log.push({ at: new Date().toISOString(), text: '고친 문장을 되돌림' });
  });
  return refused ? Object.assign(saved, { undoRefused: true }) : saved;
});

// ── 오른쪽 「Claude 대화」 ─────────────────────────────────────
// 화면이 묶은 대화·화면 내용을 서버(/api/sourcebook/chat)로 보내고, 답 조각을 chat:event 로 화면에 넘긴다. 키는 서버에만.
const chats = new Map(); // reqId → AbortController
ipcMain.handle('chat:send', async (_e, { reqId, messages, context }) => {
  needLogin();
  const ac = new AbortController();
  chats.set(reqId, ac);
  try {
    const last = await api.chatStream({ messages, context }, { signal: ac.signal, onEvent: (ev) => send('chat:event', { reqId, ...ev }) });
    return { ok: true, ...last };
  } catch (e) {
    return { ok: false, error: e.message, status: e.status, retryAfter: e.body && e.body.retryAfter };
  } finally { chats.delete(reqId); }
});
ipcMain.handle('chat:stop', (_e, reqId) => { const c = chats.get(reqId); if (c) c.abort(); return true; });
// 고친 안을 번역 문단에 넣기 · 되돌리기 (Claude 가 안을 만들 때 본 글 base 가 그대로일 때만)
ipcMain.handle('chat:setBlock', async (_e, { id, blockId, text, base }) => {
  needLogin();
  const out = {};
  const at = new Date().toISOString();
  const saved = await shelf.update(id, chatEditFn({ blockId, text: String(text ?? '').slice(0, 20000), base, at }, out));
  return Object.assign(saved, { chat: { ...out, at } });
});
ipcMain.handle('chat:undoBlock', async (_e, { id, blockId, at }) => {
  needLogin();
  const out = {};
  const saved = await shelf.update(id, chatUndoFn({ blockId, at, now: new Date().toISOString() }, out));
  return Object.assign(saved, { chat: out });
});

// ── 두 판으로 엮기 (코어 트레이닝판 · 교회 공과판) ───────────────────
/** 엮은 글 한 곳 고치기 (끊긴 동안 고친 것도 연결되면 이것으로 다시 얹는다) */
function editionEditFn(payload, out, { replay = false } = {}) {
  return (p) => {
    const r = E.editPart(p, payload);
    Object.assign(out, r);
    if ((r.conflict || r.missing) && replay) {
      // 끊긴 동안 쓴 글이 그사이 바뀌었거나(다시 쓰기·다시 나누기로) 자리가 없어졌으면 덮지 않고, 쓴 글을 작업 기록에 남긴다
      const why = r.missing ? '그사이 다시 엮어 그 자리가 없어져서' : '그사이 바뀌어';
      if (!Array.isArray(p.log)) p.log = [];
      p.log.push({ at: new Date().toISOString(), text: `끊긴 동안 고친 ${E.LABEL[payload.kind] || ''} 글은 ${why} 넣지 않았어요: ${String(payload.text || '').slice(0, 400)}` });
      return;
    }
    if (!r.ok || r.same) return false;
  };
}

/**
 * 두 판 엮기. 번역을 모두 마친 책만. kinds 의 판마다: 아직 나누지 않았거나 replan 이면 나누고, 엮지 않은 세션·과를 차례로 채운다.
 * units 를 주면 그 세션·과만 다시 쓴다. 세션·과마다 저장하므로 멈추거나 꺼져도 다음에 이어서 엮는다
 */
async function startEditions(id, { kinds = E.KINDS, replan = false, units = null, hint, auto = false } = {}) {
  kinds = (Array.isArray(kinds) ? kinds : [kinds]).filter(k => E.KINDS.includes(k));
  if (!kinds.length) return { ok: false, error: '판 종류가 올바르지 않아요.' };
  if (running.has(id)) return { ok: false, error: '이 책은 지금 번역·다듬기·엮기 중이에요. 끝난 뒤에 다시 해 주세요.' };
  const ctl = new AbortController();
  running.set(id, ctl);
  const claim = await claimRun(id, 'edition');
  if (!claim.ok) { running.delete(id); return claim; }
  let project;
  try { project = await shelf.load(id); } catch (e) { running.delete(id); claim.release(); return { ok: false, error: e.message }; }
  if (!E.isFullyTranslated(project)) { running.delete(id); claim.release(); return { ok: false, error: '번역을 모두 마친 뒤에 판으로 엮을 수 있어요.' }; }
  (async () => {
    // 판 여럿을 함께, 한 판 안의 세션·과도 함께 엮는다 — Claude 요청은 모두 합쳐 PARALLEL 개까지 (gate)
    // 4주 강의안은 공과판의 다 쓴 과를 요약해 보내므로(lectureDigest) 다른 판이 모두 끝난 뒤에 엮는다
    const gate = createLimiter(PARALLEL);
    const active = new Map(); // 지금 엮는 판 → 그 판에서 쓰는 중인 세션·과 번호들 (-1 = 나누는 중)
    let last = { kind: kinds[0], index: -1 };
    const ev = (state, extra = {}) => {
      const kind = extra.kind || last.kind;
      const ed = project && E.edition(project, kind);
      const list = [...active].flatMap(([k, set]) => [...set].map(i => ({ kind: k, index: i })));
      send('edition:progress', { id, kind, state, index: extra.index ?? -1, active: list, auto, ...E.progress(ed), ...extra });
    };
    const mark = (kind, index, on) => {
      if (on) { if (!active.has(kind)) active.set(kind, new Set()); active.get(kind).add(index); last = { kind, index }; }
      else if (active.has(kind)) { active.get(kind).delete(index); if (!active.get(kind).size) active.delete(kind); }
    };
    const failed = [];
    let fatal = null; // 로그인이 풀리는 등 모두 멈춰야 하는 오류
    const stop = () => ctl.signal.aborted || !!fatal;

    // 한 판: (필요하면) 나누고, 세션·과를 함께 쓴다
    const buildKind = async (kind) => {
      const onWait = (ms, why) => ev('waiting', { kind, waitMs: ms, message: why });
      let ed = E.edition(project, kind);
      // 4주 강의안은 서버에 묻지 않고 공과판의 과를 네 주로 묶는다
      // (공과판을 다시 나눠 묶음이 낡았어도 쓴 주와 고친 글을 말없이 지우지 않는다 — 화면이 알리고, 「다시 묶고 엮기」로만 새로 묶는다)
      if (kind === 'lecture' && (replan || !ed || !ed.units.length)) {
        mark(kind, -1, true); ev('planning', { kind });
        mark(kind, -1, false);
        const r = E.planLecture(project);
        if (!r) {
          failed.push(`${E.LABEL[kind]}: 교회 공과판을 먼저 나눠야 네 주로 묶을 수 있어요.`);
          return;
        }
        const at = new Date().toISOString();
        project = await shelf.update(id, (p) => {
          const ne = E.applyPlan(p, kind, r, at);
          p.log.push({ at, text: `${E.LABEL[kind]} 묶음 · 공과 ${E.edition(p, 'lesson').units.length}과를 ${ne.units.length}주로` });
        });
        ed = E.edition(project, kind);
      } else if (replan || !ed || !ed.units.length) {
        const hintText = String(typeof hint === 'string' ? hint : (ed && ed.hint) || '').trim().slice(0, 500);
        const instruction = [project.instruction || '', hintText ? `나누기 지시: ${hintText}` : ''].filter(Boolean).join('\n').slice(0, 2000);
        let r;
        mark(kind, -1, true); ev('planning', { kind });
        try {
          r = await gate(() => (stop() ? null : api.edition({ kind, step: 'plan', docTitle: project.titleKo || project.title, instruction, blocks: E.planBlocks(project) }, { signal: ctl.signal, onWait })));
        } catch (e) {
          if (e.status === -1) return;
          if (e.status === 401) throw e;
          failed.push(`${E.LABEL[kind]} 나누기: ${e.message}`);
          project = await shelf.update(id, (p) => { p.log.push({ at: new Date().toISOString(), text: `${E.LABEL[kind]} 나누기 실패: ${e.message}` }); });
          return;
        } finally { mark(kind, -1, false); }
        if (!r) return;
        const at = new Date().toISOString();
        project = await shelf.update(id, (p) => {
          const ne = E.applyPlan(p, kind, r, at);
          ne.hint = hintText;
          const shaped = MP.shapeUnits(p, kind, ne);
          p.log.push({ at, text: `${E.LABEL[kind]} 나눔 · ${E.UNIT_WORD[kind]} ${ne.units.length}개${shaped === 'rebuilt' ? ' (모듈 원문 과에 맞춰 다시 나눔)' : shaped ? ' (모듈 원문 과마다 맞춤)' : ''}` });
        });
        ed = E.edition(project, kind);
      }
      const plannedAt = ed.plannedAt;
      const todo = ed.units.map((_u, i) => i).filter(i => (units ? units.includes(i) : ed.units[i].status !== 'built'));
      let moved = false; // 그사이 다른 곳에서 다시 나눴다 → 이 판은 그만
      await runPool(todo, PARALLEL, async (index) => {
        await gate(async () => {
          if (stop() || moved) return;
          const cur = E.edition(project, kind);
          if (!cur || cur.plannedAt !== plannedAt || !cur.units[index]) { moved = true; return; }
          mark(kind, index, true); ev('running', { kind, index });
          let r;
          try {
            r = await api.edition({
              kind, step: 'unit', docTitle: project.titleKo || project.title, instruction: project.instruction || '',
              unit: kind === 'lecture' ? { ...E.unitRequest(cur, index), written: E.lectureDigest(project, cur.units[index].plan) } : E.unitRequest(cur, index), index, count: cur.units.length, outline: E.outline(cur), blocks: E.unitBlocks(project, cur.units[index].plan.block_ids),
            }, { signal: ctl.signal, onWait: (ms, why) => ev('waiting', { kind, index, waitMs: ms, message: why }) });
          } catch (e) {
            mark(kind, index, false);
            if (e.status === -1) return;
            if (e.status === 401) { fatal = fatal || e; ctl.abort(); return; }
            failed.push(`${E.unitName(kind, index, cur.units[index])}: ${e.message}`);
            project = await shelf.update(id, (p) => { if (!E.failUnit(p, kind, plannedAt, index, e.message)) return false; });
            ev('running', { kind });
            return;
          }
          mark(kind, index, false);
          project = await shelf.update(id, (p) => { if (!E.applyUnit(p, kind, plannedAt, index, r.unit)) return false; });
          ev('running', { kind, index });
        });
      }, { stop: () => stop() || moved });
    };

    try {
      // 0.2.10 에 넣은 모듈 책은 「과 수는 원문대로」 지시가 남아 있다 → 판을 함께 나누기 전에 한 번 12과 지시로 바꿔 둔다
      const needsPlan = kinds.some(k => k !== 'lecture' && (replan || !E.edition(project, k) || !E.edition(project, k).units.length));
      if (needsPlan && MP.upgradeInstruction(project)) {
        project = await shelf.update(id, (p) => {
          const next = MP.upgradeInstruction(p);
          if (!next) return false;
          p.instruction = next;
          p.log.push({ at: new Date().toISOString(), text: '모듈 책의 지시를 12과(12주) 짜임으로 바꿈' });
        });
      }
      // 먼저 강의안이 아닌 판들을 함께, 그다음 강의안
      for (const group of [kinds.filter(k => k !== 'lecture'), kinds.filter(k => k === 'lecture')]) {
        if (stop() || !group.length) continue;
        await Promise.all(group.map(k => buildKind(k).catch((e) => { fatal = fatal || e; ctl.abort(); })));
        if (fatal) throw fatal;
      }
      if (fatal) throw fatal;
      project = await shelf.update(id, (p) => {
        const parts = kinds.map(k => { const pr = E.progress(E.edition(p, k)); return `${E.LABEL[k]} ${pr.built}/${pr.total}`; });
        p.log.push({ at: new Date().toISOString(), text: `${ctl.signal.aborted ? '엮기 멈춤' : '엮기 끝'} · ${parts.join(' · ')}` });
      });
      active.clear();
      ev(ctl.signal.aborted ? 'stopped' : 'finished', { failed });
    } catch (e) {
      active.clear();
      ev('error', { message: e.message });
    } finally {
      running.delete(id);
      claim.release();
    }
  })();
  return { ok: true };
}
ipcMain.handle('edition:build', (_e, { id, kinds, replan, units, hint }) => {
  needLogin();
  return startEditions(id, { kinds, replan: !!replan, units: Array.isArray(units) ? units.filter(Number.isInteger) : null, hint });
});
ipcMain.handle('edition:edit', async (_e, payload) => {
  needLogin();
  const body = { kind: payload.kind, plannedAt: payload.plannedAt, index: payload.index, path: String(payload.path || ''), text: String(payload.text ?? '').slice(0, 8000), base: payload.base, note: payload.note || '' };
  const out = {};
  const saved = await shelf.update(payload.id, editionEditFn(body, out), { op: 'editionEdit', payload: body });
  return Object.assign(saved, { edit: out });
});
ipcMain.handle('edition:undo', async (_e, { id, kind, plannedAt, index }) => {
  needLogin();
  let out = {};
  const saved = await shelf.update(id, (p) => { out = E.undoUnit(p, { kind, plannedAt, index }); if (!out.ok) return false; });
  return Object.assign(saved, { undo: out });
});
// 엮은 글 한 곳을 메모대로 Claude 가 고친 안 (반영은 사람이 「반영」을 눌러 edition:edit 로)
ipcMain.handle('edition:revise', async (_e, { id, kind, plannedAt, index, path: partPath, note }) => {
  needLogin();
  const project = await shelf.current(id);
  const ed = E.edition(project, kind);
  const u = ed && ed.plannedAt === plannedAt ? ed.units[index] : null;
  const text = u && u.body ? E.getPath(u.body, partPath) : undefined;
  if (typeof text !== 'string') return { ok: false, error: '고칠 글을 찾지 못했어요. 그사이 다시 엮었을 수 있어요.' };
  const where = E.describePath(kind, u.body, partPath);
  try {
    const r = await api.edition({
      kind, step: 'revise', docTitle: project.titleKo || project.title,
      part: { where: `${E.unitName(kind, index, u)} · ${where.label}`, audience: where.audience, text },
      note: String(note || '').trim().slice(0, 2000), blocks: E.fit(E.unitBlocks(project, u.plan.block_ids), 20000),
    });
    return { ok: true, text: r.text, explanation: r.explanation, base: text };
  } catch (e) { return { ok: false, error: e.message }; }
});

// 「디자인 만들기」 표지 짜임(design-covers.css)는 A5 책자와 두 판 책자가 함께 쓴다
const DESIGN_CSS = () => fs.readFileSync(path.join(__dirname, 'renderer', 'design-covers.css'), 'utf8');
const EDITION_CSS = () => `${fs.readFileSync(path.join(__dirname, 'renderer', 'edition.css'), 'utf8')}\n${DESIGN_CSS()}`;
// 새 책 본문 글꼴 Pretendard 는 앱 안 renderer/fonts/pretendard 에 넣어 두었다 (npm 꾸러미는 100MB 라 쓰는 굵기만)
const fontLinks = () => [...FONT_FILES.map(f => pathToFileURL(require.resolve(`@fontsource/${f}`)).href), pathToFileURL(path.join(__dirname, 'renderer', 'fonts', 'pretendard', 'pretendard.css')).href];
ipcMain.handle('edition:preview', async (_e, { id, kind, book }) => {
  needLogin();
  const project = await shelf.current(id);
  return buildEditionHtml(project, kind, book, { fontCss: fontLinks(), css: EDITION_CSS(), editable: true, coverPhoto: await coverPhotoOf(project) });
});
// 한 판의 책을 모두(트레이닝판 2권, 공과판 2권 + 초대 카드) 한 폴더에 PDF 로 저장하고 NAS 에도 올린다
ipcMain.handle('edition:pdf', async (_e, { id, kind }) => {
  needLogin();
  if (!E.KINDS.includes(kind)) return { ok: false, error: '판 종류가 올바르지 않아요.' };
  const r = await dialog.showOpenDialog(win, { title: `${E.LABEL[kind]} PDF 를 저장할 폴더`, properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  const project = await shelf.load(id);
  const ed = E.edition(project, kind);
  if (!ed || !E.progress(ed).built) return { ok: false, error: '아직 엮은 내용이 없어요.' };
  const base = String((project.booklet && project.booklet.title) || ed.title || project.titleKo || project.title).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 100) || 'booklet';
  const files = [];
  const coverPhoto = await coverPhotoOf(project);
  for (const [book] of E.BOOKS[kind]) {
    let file = path.join(r.filePaths[0], `${base} - ${bookFileLabel(kind, book)}.pdf`);
    for (let i = 2; fs.existsSync(file); i++) file = path.join(r.filePaths[0], `${base} - ${bookFileLabel(kind, book)} (${i}).pdf`);
    fs.writeFileSync(file, await htmlToPdf(buildEditionHtml(project, kind, book, { fontCss: fontLinks(), css: EDITION_CSS(), onlyBuilt: true, coverPhoto }), `${project.id}-${book}`));
    files.push(file);
  }
  await shelf.update(id, (p) => { p.log.push({ at: new Date().toISOString(), text: `${E.LABEL[kind]} PDF ${files.length}개 만듦` }); });
  for (const f of files) shareSoon(id, f);
  shell.openPath(r.filePaths[0]);
  return { ok: true, files };
});

// ── 책자 PDF ────────────────────────────────────────────────
const FONT_FILES = ['noto-serif-kr/400.css', 'noto-serif-kr/700.css', 'noto-sans-kr/200.css', 'noto-sans-kr/300.css', 'noto-sans-kr/400.css', 'noto-sans-kr/500.css', 'noto-sans-kr/700.css'];
async function bookletHtml(project, { coverCount = null } = {}) {
  const css = `${fs.readFileSync(path.join(__dirname, 'renderer', 'booklet.css'), 'utf8')}\n${DESIGN_CSS()}`;
  return buildBookletHtml(project, { fontCss: fontLinks(), css, coverCount, coverPhoto: await coverPhotoOf(project) });
}

const renderPdf = async (project) => htmlToPdf(await bookletHtml(project), project.id);
async function htmlToPdf(html, tag) {
  const tmp = path.join(app.getPath('temp'), `wolko-sourcebook-${tag}.html`);
  fs.writeFileSync(tmp, html);
  const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: true } });
  try {
    await pw.loadFile(tmp);
    await pw.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    return await pw.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true });
  } finally {
    pw.destroy();
    fs.rmSync(tmp, { force: true });
  }
}

ipcMain.handle('booklet:pdf', async (_e, id) => {
  needLogin();
  const project = await shelf.load(id); // 다른 분이 고친 것까지 넣는다
  const st = stats(project);
  const r = await dialog.showSaveDialog(win, { title: '책자 PDF 저장', defaultPath: `${(project.booklet && project.booklet.title) || project.title}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled) return { ok: false };
  fs.writeFileSync(r.filePath, await renderPdf(await shelf.load(id)));
  // 저장 창이 열려 있던 사이 번역 등이 저장됐을 수 있으니 지금 판에 합친다
  await shelf.update(id, (p) => {
    if (st.approved === st.total && stats(p).approved === stats(p).total) p.stage = 'done';
    p.log.push({ at: new Date().toISOString(), text: `책자 PDF 만듦 · ${path.basename(r.filePath)}` });
  });
  shareSoon(id, r.filePath);
  shell.showItemInFolder(r.filePath);
  return { ok: true, file: r.filePath };
});
/** 만든 책자 PDF 도 NAS 에 올려 팀원이 받을 수 있게 한다 (못 올려도 내 컴퓨터 파일은 그대로) */
function shareSoon(id, file) {
  shelf.uploadFile(id, file, 'pdf')
    .then((p) => send('shelf:changed', { id, rev: p._meta.rev }))
    .catch((e) => send('shelf:notice', { message: `책자 PDF 는 NAS 에 올리지 못했어요: ${e.message}` }));
}
// 목록에서 고른 여러 문서를 한 폴더에 한꺼번에 저장
ipcMain.handle('booklet:pdfMany', async (_e, ids) => {
  needLogin();
  if (!Array.isArray(ids) || !ids.length) return { ok: false, error: '고른 문서가 없어요.' };
  const r = await dialog.showOpenDialog(win, { title: '책자 PDF 를 저장할 폴더', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  const dir = r.filePaths[0];
  const files = [];
  const failed = []; // 한 권이 안 돼도(NAS 가 안 닿는 등) 나머지는 만든다
  for (const id of ids) {
    let title = id;
    try {
      const project = await shelf.load(id);
      title = project.titleKo || project.title || id;
      const base = String((project.booklet && project.booklet.title) || project.titleKo || project.title).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 120) || 'booklet';
      // 완성본은 NAS 의 판 PDF 를 그대로 받아 둔다 (인쇄소용은 빼고). 원고를 앱에서 고친 판은 고친 원고로 다시 짠다
      // HTML 책은 판마다 HTML 을 그대로 PDF 로 (고친 글을 얹어서)
      if (project.stage === 'finished' && project.finished && project.finished.html) {
        const info = await sourceInfo(sourceFolder(project, []));
        for (const e of textEditions(project, info)) {
          const name = `${base} ${e.label}`.replace(/[\\/:*?"<>|]+/g, ' ').trim();
          let out = path.join(dir, `${name}.pdf`);
          for (let i = 2; fs.existsSync(out); i++) out = path.join(dir, `${name} (${i}).pdf`);
          fs.copyFileSync((await renderEdition(project, e.ed, 0)).file, out);
          files.push(out);
        }
        continue;
      }
      if (project.stage === 'finished' && project.finished) {
        const editedBook = msEdited(project);
        const textInfo = editedBook && project.manuscript.edits ? await sourceInfo(sourceFolder(project, [])) : null;
        const textEds = textInfo ? textEditions(project, textInfo) : [];
        for (const item of project.finished.items.filter(i => !i.print && F.isPdf(i.path))) {
          const te = textEds.find(e => e.path === item.path);
          const ed = !editedBook ? null : textInfo ? (te ? te.ed : null) : M.editionOf(item.label);
          const name = `${base} ${item.label}`.replace(/[\\/:*?"<>|]+/g, ' ').trim();
          let out = path.join(dir, `${name}.pdf`);
          for (let i = 2; fs.existsSync(out); i++) out = path.join(dir, `${name} (${i}).pdf`);
          if (ed) { fs.copyFileSync((await renderEdition(project, ed, 0)).file, out); files.push(out); continue; }
          const bytes = await downloadItem(item.path);
          fs.writeFileSync(out, bytes);
          files.push(out);
        }
        continue;
      }
      const pdf = await renderPdf(project);
      let file = path.join(dir, `${base}.pdf`);
      for (let i = 2; fs.existsSync(file); i++) file = path.join(dir, `${base} (${i}).pdf`);
      fs.writeFileSync(file, pdf);
      files.push(file);
      // 적어 두기는 덤이다 (끊겨 있거나 다른 컴퓨터와 겹쳐도 PDF 는 이미 저장됐다)
      await shelf.update(id, (p) => { p.log.push({ at: new Date().toISOString(), text: `책자 PDF 만듦 · ${path.basename(file)}` }); }).catch(() => {});
      shareSoon(id, file);
    } catch (e) {
      failed.push({ id, title, error: e.message });
    }
  }
  if (!files.length) return { ok: false, error: failed.length ? `만들지 못했어요: ${failed[0].error}` : '만든 책자가 없어요.', failed };
  shell.openPath(dir);
  return { ok: true, files, failed };
});
ipcMain.handle('booklet:preview', async (_e, id) => { needLogin(); return bookletHtml(await shelf.current(id)); });

// ── 디자인 만들기 ──────────────────────────────────────────
// Claude 가 이 책에 맞는 시안 셋을 만든다 (서버가 서버 키로 부르고, 만든 시안은 모두 팀 서버에 쌓인다).
// 책에 입히면 booklet.theme = 'd-<id>', booklet.design = 걸러 낸 사본 (lib/designs.js)
const designsCacheFile = () => path.join(userDir(), 'designs-cache.json');
const cleanDesigns = (list) => (Array.isArray(list) ? list : []).map((d) => {
  const spec = D.normalizeDesign(d);
  if (!spec || !spec.id) return null;
  const who = (v, n) => String(v || '').slice(0, n);
  return { ...spec, batch: who(d.batch, 40), bookId: who(d.bookId, 64), bookTitle: who(d.bookTitle, 200), hint: who(d.hint, 300), createdBy: who(d.createdBy, 200), createdName: who(d.createdName, 80), createdAt: who(d.createdAt, 40) };
}).filter(Boolean);
ipcMain.handle('designs:list', async () => {
  if (!getToken()) return { designs: [], loggedOut: true };
  try {
    const r = await api.listDesigns();
    const designs = cleanDesigns(r.designs);
    try { fs.writeFileSync(designsCacheFile(), JSON.stringify({ server: readSettings().server, designs })); } catch { /* */ }
    return { designs, me: r.me || '' };
  } catch (e) {
    if (e.status === 401) return { designs: [], loggedOut: true, error: e.message };
    // 끊겼으면 마지막으로 받은 목록 (입히기는 책 사본으로 되니 그대로 쓸 수 있다)
    let cached = null;
    try { cached = JSON.parse(fs.readFileSync(designsCacheFile(), 'utf8')); } catch { /* 없음 */ }
    if (cached && cached.server === readSettings().server) return { designs: cleanDesigns(cached.designs), stale: true, error: e.message };
    return { designs: [], error: e.message };
  }
});
/** 장 제목 (차례) */
const chapterTitles = (project) => project.sections.map((sec) => {
  const h = sec.blocks.find(b => b.type === 'heading');
  return String(h ? (h.ko || h.src) : (sec.titleKo || sec.title || '')).replace(/\*\*?/g, '').trim();
}).filter(Boolean);
/** 본문 맛보기 (번역된 글 먼저, 1500자까지) */
function sampleText(project) {
  let out = '';
  for (const sec of project.sections) {
    for (const b of sec.blocks) {
      if (out.length >= 1500) return out.slice(0, 1500);
      if (['paragraph', 'quote', 'scripture', 'question', 'list'].includes(b.type)) out += `${String(b.ko || b.src || '').replace(/\*\*?/g, '')}\n`;
    }
  }
  return out.slice(0, 1500);
}
/** 완성본: 과 제목과 원고 맛보기 (원래 틀의 원고에서 — 못 읽으면 빈 것) */
async function finishedText(project) {
  try {
    const folder = sourceFolder(project, []) || sourceFolder(project, (await moduleList()).modules);
    if (!folder) {
      // 원고 없는 완성본: 첫 PDF 앞쪽 글을 보낸다 (뽑은 글이 조금 어긋나도 책 느낌만 알리면 된다)
      const items = ((project.finished && project.finished.items) || []).filter(i => F.isPdf(i.path));
      const item = items.find(i => !i.print) || items[0];
      if (!item) return { outline: [], sample: '' };
      const got = await finishedPdfFile(project, item);
      return { outline: [], sample: (await pdfSampleText(got.file)).replace(/[ \t]+/g, ' ').slice(0, 1500) };
    }
    const info = await sourceInfo(folder);
    const strip = (v) => String(v).replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
    if (info.kind === 'text') return { outline: [], sample: textUnits(project, info).map(u => strip(u.t)).filter(t => t.length > 1).join('\n').slice(0, 1500) };
    const lessons = (project.manuscript && project.manuscript.lessons) || info.lessons || [];
    const words = [];
    const walk = (v) => { if (words.join('\n').length > 1500) return; if (typeof v === 'string') { const t = strip(v); if (t.length > 1) words.push(t); } else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    lessons.slice(0, 2).forEach(walk);
    return { outline: lessons.map(l => strip((l && l.title) || '')).filter(Boolean), sample: words.join('\n').slice(0, 1500) };
  } catch { return { outline: [], sample: '' }; }
}
ipcMain.handle('designs:make', async (_e, { id, hint }) => {
  needLogin();
  try {
    const project = await shelf.current(id);
    const bk = project.booklet || {};
    // 완성본은 책 글이 원래 틀의 원고에 있다
    const text = project.stage === 'finished' ? await finishedText(project) : { outline: chapterTitles(project), sample: sampleText(project) };
    const body = {
      bookId: project.id, title: String(bk.title || project.titleKo || project.title || '').slice(0, 200),
      subtitle: String(bk.subtitle || '').slice(0, 200), // 시리즈 이름은 새 책 작업 지시문에 따라 보내지 않는다
      outline: text.outline.slice(0, 16), sample: text.sample,
      hint: String(hint || '').trim().slice(0, 300),
    };
    const current = D.bookDesign(bk);
    if (current) body.current = current;
    // 보내자마자 연결이 끊겼거나 서버가 잠깐 안 되면(502) 한 번 더. 오래 기다리다 끊긴 것은 서버가 이미
    // 만들어 저장했을 수 있으니 다시 보내지 않는다 (Claude 오류로 실패하면 서버는 아무것도 저장하지 않는다)
    for (let attempt = 0; ; attempt++) {
      const started = Date.now();
      try {
        const r = await api.makeDesigns(body);
        return { ok: true, designs: cleanDesigns(r.designs) };
      } catch (e) {
        const quickDrop = e.status === 0 && Date.now() - started < 15000;
        if (attempt >= 1 || !(quickDrop || e.status === 502)) return { ok: false, error: e.message, status: e.status };
        await wait(3000);
      }
    }
  } catch (e) { return { ok: false, error: e.message, status: e.status }; }
});
/** 표지 그림 받기 — make 면 서버에 없을 때 Gemini 로 그리게 한다(1분 안팎), again 이면 다시 그린다 → { ok, url, thumb } */
ipcMain.handle('designs:art', async (_e, { designId, make, again }) => {
  needLogin();
  try {
    const r = await designArt.get(String(designId || ''), { make: !!make, again: !!again });
    return r ? { ok: true, url: r.url, thumb: r.thumb } : { ok: false, none: true };
  } catch (e) { return { ok: false, error: e.message, status: e.status }; }
});
ipcMain.handle('designs:remove', async (_e, designId) => {
  needLogin();
  try { await api.deleteDesign(String(designId || '')); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
});
/** 시안 미리보기: 이 책의 표지와 첫 장을 그 디자인으로 (A5 책자, 앞 두 장만) */
ipcMain.handle('designs:sample', async (_e, { id, design }) => {
  needLogin();
  const d = D.normalizeDesign(design);
  if (!d) return '';
  const project = await shelf.current(id);
  const filled = project.sections.filter(sec => sec.blocks.some(b => b.ko || b.src));
  const chapters = filled.slice(0, 1).map(sec => ({ ...sec, blocks: sec.blocks.slice(0, 18) }));
  // 큰 숫자·세로 기둥 표지의 숫자는 앞 장만 짠 미리보기가 아니라 책 전체 차례로
  const coverCount = unitCountOf(project);
  return bookletHtml({ ...project, sections: chapters, booklet: { ...(project.booklet || {}), theme: D.themeKey(d.id || 'preview'), design: d } }, { coverCount });
});

// ── 업데이트 (확인할 때마다 NAS 에서 받아 설치하고 다시 연다) ─────────────
const { createUpdater, createFolderUpdater, createServerUpdater, readUpdateUrl, resolveUpdateDir, findUpdateDir, probeDirs, hasVersions } = require('./lib/update');
const { installUpdate, macBundle } = require('./lib/install');
/**
 * 맥에서 0.1.8(WOLKO Publisher.app)을 손으로 끌어 넣으면 예전 이름 앱(Wolko Sourcebook.app)이 옆에 그대로 남는다.
 * 같은 앱 ID 의 예전 앱이면 휴지통으로 옮긴다 (휴지통에서 되살릴 수 있다). 옮길 수 없으면 그대로 둔다
 */
async function tidyOldMacApp() {
  if (process.platform !== 'darwin') return;
  const bundle = macBundle(process.execPath);
  if (!bundle) return;
  const old = path.join(path.dirname(bundle), 'Wolko Sourcebook.app');
  if (old === bundle || !fs.existsSync(old)) return;
  let plist = '';
  try { plist = fs.readFileSync(path.join(old, 'Contents', 'Info.plist'), 'utf8'); } catch { return; }
  const id = (/<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/.exec(plist) || [])[1];
  if (id !== 'org.wolko.sourcebook') return;
  // 예전 앱이 아직 켜져 있으면(손으로 새 앱을 끌어 넣은 직후) 옮기지 않는다 — 다음에 켤 때 다시 본다
  const busy = require('child_process').spawnSync('pgrep', ['-f', `${old}/Contents/MacOS/`], { stdio: 'ignore' });
  if (busy.status !== 1) return;
  try {
    await shell.trashItem(old);
    send('shelf:notice', { message: '예전 이름의 앱(Wolko Sourcebook)을 휴지통으로 옮겼어요. Dock 에 예전 아이콘이 남아 있으면 빼고 WOLKO Publisher 를 넣어 주세요.' });
  } catch { /* 권한이 없으면 그대로 둔다 */ }
}
let lastFound = null;
let lastUpdater = null; // 확인할 때 쓴 길(NAS 폴더 / 홈페이지 서버)로 받는다
let readyFile = null; // 받아 두었지만 번역 때문에 아직 설치하지 않은 파일
let readyKey = ''; // readyFile 이 어느 버전·파일인지 (다시 확인했을 때 같은 것이면 또 받지 않는다)
const fileKey = (f) => (f ? `${f.version}/${f.url}` : '');
// NAS 가 연결돼 있으면 보통 보이는 자리(맥 /Volumes/wolko, 윈도우 NAS 드라이브)에서 찾고, 못 찾으면 처음 한 번 폴더를 골라 둔다.
// 고른 폴더가 버전 폴더나 그 위 폴더여도 그 안의 「월코 소스북 설치파일」을 찾아 쓴다
// 끊긴 네트워크 드라이브에서 앱이 굳지 않도록, 폴더가 열리는지 다른 프로세스에서 먼저 본다 (잠자던 NAS 가 깨어날 시간까지 기다리고, 안 열리면 offline)
async function updateDir() {
  const s = readSettings();
  if (s.updateDir) return (await probeDirs([s.updateDir], 10000))[0] ? { dir: resolveUpdateDir(s.updateDir) } : { dir: s.updateDir, offline: true };
  return { dir: await findUpdateDir(process.platform) };
}
async function getUpdater() {
  const base = { currentVersion: app.getVersion(), platform: process.platform, downloadsDir: app.getPath('downloads') };
  const url = process.env.SOURCEBOOK_UPDATE_URL || readUpdateUrl(process.resourcesPath);
  const { dir, offline } = await updateDir();
  // NAS 폴더가 보이면 거기서 바로 (사무실). 안 보이면 로그인한 계정으로 홈페이지 서버를 거쳐 같은 NAS 폴더에서 받는다 (집·출장)
  if (dir && !offline) return createFolderUpdater({ ...base, dir });
  if (getToken()) return createServerUpdater({ ...base, api });
  if (offline) return { check: async () => ({ state: 'offline', dir }), download: async () => { throw new Error('NAS 폴더를 열지 못했어요. NAS 연결을 확인해 주세요.'); } };
  if (dir || !url) return createFolderUpdater({ ...base, dir });
  return createUpdater({ ...base, baseUrl: url });
}
ipcMain.handle('update:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'NAS 의 「월코 소스북 설치파일」 폴더를 골라 주세요', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return { ok: false };
  const dir = resolveUpdateDir(r.filePaths[0]);
  // 버전 폴더가 없는 엉뚱한 폴더를 기억해 두면 그 뒤로 홈페이지 길도 막히므로 저장하지 않는다
  if (!hasVersions(dir)) return { ok: false, error: '고른 폴더에서 설치 파일을 찾지 못했어요. NAS 의 「월코 소스북 설치파일」 폴더를 골라 주세요.' };
  writeSettings({ ...readSettings(), updateDir: dir });
  return { ok: true, dir };
});
ipcMain.handle('update:check', async () => {
  const updater = await getUpdater();
  const r = await updater.check();
  lastFound = r.state === 'available' ? r.file : null;
  lastUpdater = lastFound ? updater : null;
  // 더 새 판이 나왔거나 이미 최신이면 받아 둔 파일은 버린다 (확인이 실패했을 때는 그대로 둔다)
  if ((lastFound && fileKey(lastFound) !== readyKey) || r.state === 'latest') { readyFile = null; readyKey = ''; }
  return { ...r, current: app.getVersion(), loggedIn: !!getToken() };
});
/** 번역 중이면 멈출지 먼저 묻는다. 멈추면 true */
async function okToStop() {
  if (!running.size) return true;
  const r = await dialog.showMessageBox(win, {
    type: 'question', buttons: ['멈추고 업데이트', '나중에'], defaultId: 0, cancelId: 1,
    message: `번역·다듬기 중인 책이 ${running.size}권 있어요. 멈추고 업데이트할까요?`,
    detail: '번역한 곳까지는 저장돼 있어요. 업데이트한 뒤 「번역 시작」을 누르면 멈춘 자리부터 이어서 번역해요.',
  });
  if (r.response !== 0) return false;
  await stopAll();
  return true;
}
let downloading = false; // 받는 중에 창을 다시 열어 또 누르면 같은 .part 파일에 두 번 쓰게 되므로 하나만 받는다
ipcMain.handle('update:download', async () => {
  if (!lastFound && !readyFile) return { ok: false, error: '먼저 업데이트를 확인해 주세요.' };
  if (downloading) return { ok: false, error: '새 버전을 받고 있어요. 다 받을 때까지 기다려 주세요.' };
  downloading = true;
  try {
    const found = lastFound; // 받는 동안 다시 확인해도 받은 파일이 어느 판인지 헷갈리지 않게
    const updater = lastUpdater;
    const ready = (readyFile && fs.existsSync(readyFile)) ? readyFile : null;
    if (!ready && !found) return { ok: false, error: '먼저 업데이트를 확인해 주세요.' };
    const file = ready || await (updater || await getUpdater()).download(found, (pct) => send('update:progress', pct));
    if (file !== readyFile) { readyFile = file; readyKey = fileKey(found); }
    if (!(await okToStop())) return { ok: false, later: true, error: '번역이 끝난 뒤 「업데이트 확인」을 다시 눌러 주세요.' };
    // 받은 파일로 바로 설치하고 다시 연다. 그럴 수 없는 자리면 예전처럼 설치 창을 열어 준다
    const r = installUpdate(file, { logDir: app.getPath('logs') });
    if (r.mode === 'auto') { readyFile = null; readyKey = ''; quitting = true; setTimeout(() => app.quit(), 800); return { ok: true, file, mode: 'auto' }; }
    const err = await shell.openPath(file); // 맥: 디스크 이미지 열림, 윈도우: 설치 프로그램 실행
    if (err) { shell.showItemInFolder(file); }
    return { ok: true, file, mode: 'manual' };
  } catch (e) { return { ok: false, error: e.message }; } finally { downloading = false; }
});
ipcMain.handle('app:version', () => app.getVersion());
// 새 버전으로 처음 켜졌으면 그 앞 버전을 알려 준다 (화면에 「0.1.5로 업데이트했어요」)
let updatedFrom = '';
ipcMain.handle('app:launchInfo', () => ({ version: app.getVersion(), updatedFrom, device }));

/** 켤 때마다 버전·pid 를 적어 둔다 (업데이트 뒤 다시 켜졌는지 확인할 때 본다, 마지막 30줄만) */
function noteLaunch() {
  const s = readSettings();
  if (s.lastVersion && s.lastVersion !== app.getVersion()) updatedFrom = s.lastVersion;
  if (!s.device) s.device = crypto.randomUUID();
  device = s.device;
  s.lastVersion = app.getVersion();
  writeSettings(s);
  try {
    const f = path.join(userDir(), 'launch.log');
    const prev = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).slice(-29) : [];
    fs.writeFileSync(f, [...prev, `${new Date().toISOString()} ${app.getVersion()} pid=${process.pid} ${process.argv.slice(1).filter(a => a.startsWith('--')).join(' ')}`].join('\n') + '\n');
  } catch { /* */ }
}

// 앱을 끌 때 번역 중이던 책의 자리를 내놓는다 (안 그러면 2분 동안 다른 컴퓨터가 이어서 번역하지 못한다)
let quitting = false;
let quitRequested = false;
app.on('before-quit', (e) => {
  quitRequested = true;
  if (quitting || !running.size) return;
  e.preventDefault();
  quitting = true;
  stopAll(5000).finally(() => app.quit());
});

/**
 * 앱 아이콘 (사용자 2026-12-20: 「새 판을 깔아도 아이콘이 그대로」). 설치 파일 속 아이콘은 새 그림인데,
 * 맥 Dock·Finder 와 윈도우 바로가기가 옛 그림을 기억해 두는 일이 있다.
 * 맥: 실행 중 Dock 아이콘을 앱이 직접 새 그림으로 그린다. 판이 바뀐 뒤 처음 켤 때 한 번, 앱 정보를 다시 등록하고(맥) 아이콘 기억을 새로 한다(윈도우).
 */
function refreshAppIcon() {
  const png = path.join(__dirname, 'assets', 'app-icon.png');
  if (process.platform === 'darwin' && app.dock) {
    try { const img = nativeImage.createFromPath(png); if (!img.isEmpty()) app.dock.setIcon(img); } catch { /* 옛 그림 그대로 */ }
  }
  const mark = path.join(userDir(), 'icon-refreshed.txt');
  let last = '';
  try { last = fs.readFileSync(mark, 'utf8').trim(); } catch { /* 처음 */ }
  if (last === app.getVersion() || !app.isPackaged) return;
  try { fs.writeFileSync(mark, app.getVersion()); } catch { /* 다음에 다시 */ }
  const { execFile } = require('child_process');
  const quiet = () => {};
  if (process.platform === 'darwin') {
    const bundle = require('./lib/install').macBundle(process.execPath);
    if (!bundle) return;
    execFile('/usr/bin/touch', [bundle], quiet);
    execFile('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', ['-f', bundle], quiet);
  } else if (process.platform === 'win32') {
    execFile('ie4uinit.exe', ['-show'], { windowsHide: true }, quiet);
  }
}

app.whenReady().then(async () => {
  fs.mkdirSync(userDir(), { recursive: true });
  refreshAppIcon();
  // 로그인 암호를 먼저 연 뒤(예전 이름의 키체인 열쇠) 메뉴·대화 상자에 보이는 이름을 새 이름으로 바꾼다
  tokenCache = await readToken();
  app.setName(APP_NAME);
  // 기본 메뉴의 화면 확대(⌘+/−)를 빼서, 그 키가 책자 확대로 가게 한다. 복사·붙여넣기 메뉴는 남긴다
  // 되돌리기·다시 하기는 화면이 정한다 — 완성본(HTML 책)에서는 저장한 글을 한 걸음씩, 다른 곳에서는 글 칸 안에서 (edit:history)
  const hist = (action) => () => send('edit:history', action);
  Menu.setApplicationMenu(Menu.buildFromTemplate([...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []), {
    label: '편집',
    submenu: [
      { label: '되돌리기', accelerator: 'CmdOrCtrl+Z', click: hist('undo') },
      { label: '다시 하기', accelerator: 'Shift+CmdOrCtrl+Z', click: hist('redo') },
      ...(process.platform === 'darwin' ? [] : [{ label: '다시 하기', accelerator: 'Ctrl+Y', click: hist('redo'), visible: false }]),
      { type: 'separator' }, { role: 'cut', label: '잘라내기' }, { role: 'copy', label: '복사' }, { role: 'paste', label: '붙여넣기' }, { role: 'selectAll', label: '모두 선택' },
    ],
  }, {
    label: '보기',
    submenu: [{ label: '새로 고침', accelerator: 'CmdOrCtrl+R', click: () => send('shelf:refresh') }],
  }, { role: 'windowMenu' }]));
  noteLaunch();
  // 끊긴 동안 고친 것은 고친 사람이 로그인해 있을 때만 보낸다
  shelf = createShelf({ api, cacheDir: path.join(userDir(), 'shelf-cache'), device, mutations: MUTATIONS, user: () => (getToken() ? readSettings().email || '' : '') });
  createWindow();
  if (getToken()) win.webContents.once('did-finish-load', () => migrateLocal().catch(() => {}));
  win.webContents.once('did-finish-load', () => { setTimeout(() => tidyOldMacApp().catch(() => {}), 4000); });
  // 빌드 시험용: 켜지자마자 주어진 설치 파일로 업데이트해 본다 (설치 → 앱이 꺼졌다 다시 켜지는지)
  if (process.env.SOURCEBOOK_TEST_INSTALL) {
    const file = process.env.SOURCEBOOK_TEST_INSTALL;
    delete process.env.SOURCEBOOK_TEST_INSTALL; // 다시 켜진 앱이 또 설치하지 않게
    setTimeout(() => {
      const r = installUpdate(file, { logDir: app.getPath('logs') });
      console.log(`test install: ${r.mode} ${r.reason || ''}`);
      if (r.mode === 'auto') { quitting = true; setTimeout(() => app.quit(), 800); }
    }, 3000);
  }
  app.on('activate', () => { if (!win || win.isDestroyed()) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
