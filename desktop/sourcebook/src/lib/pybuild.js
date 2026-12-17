/**
 * 다 짠 책자의 원래 틀(source/build.py·core.py·content*.py)을 앱 안에서 그대로 돌린다 (Pyodide: 브라우저용 파이썬).
 * 컴퓨터에 파이썬이나 크롬이 없어도 되고, 디자인은 원래 틀이 만든 HTML 그대로다.
 *   readLessons(srcDir)                    → { lessons, books, bibNo, editions }  원고(과마다 dict)를 JSON 으로
 *   buildHtml(srcDir, { edition, bleed, lessons }) → HTML (글꼴·그림은 srcDir 의 파일 주소로)
 * lessons 를 주면 원고 대신 그것으로 짠다 (원래 content1.py 자리에 넣고 나머지 content*.py 는 비운다).
 * 틀은 「12과 공과책」 꼴(build.student(초등?) · build.teacher() · Book.html(bleed))은 과마다 칸으로 읽고,
 * 그 밖의 틀(build.py 만 있는 것)은 파이썬 문자열 토막을 고쳐 build.py 를 그대로 돌린다 (readKind · readUnits · buildAll).
 *
 * 원고 틀은 NAS 에 있는 팀 파일이라 앱에서는 숨은 창(샌드박스, 인터넷 막힘) 안에서 돌린다 — 앱 본체(파일·로그인)에 닿지 못하게.
 * 앱 밖(시험)에서는 같은 코드(pyhost.js)를 Node 에서 돌린다.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL, fileURLToPath } = require('url');
const { createPyHost, ROOT } = require('./pyhost');

// 원고 틀이 읽는 것만 파이썬 쪽에 넣는다 (글꼴·그림은 HTML 이 파일 주소로 바로 읽는다)
const PY_FILES = /\.(py|txt|json|css|svg|html?|md)$/i;
const BIB_FILES = /\.html?$/i;
const IN_ELECTRON = !!(process.versions.electron && process.type === 'browser');

/** Pyodide 폴더. 꾸린 앱에서는 풀어 둔 폴더(app.asar.unpacked)에서 읽는다 */
function pyodideDir() {
  return path.dirname(require.resolve('pyodide')).replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
}

/** 원고 틀 파일들과 그 서명 (바뀌었을 때만 파이썬 쪽에 다시 넣으려고) */
function readFiles(srcDir) {
  const files = [];
  const sig = crypto.createHash('sha1').update(srcDir);
  const add = (name, abs) => {
    const st = fs.statSync(abs);
    sig.update(`\n${name}\t${st.size}\t${st.mtimeMs}`);
    files.push({ name, b64: fs.readFileSync(abs).toString('base64') });
  };
  for (const name of fs.readdirSync(srcDir).sort()) {
    const abs = path.join(srcDir, name);
    if (PY_FILES.test(name) && fs.statSync(abs).isFile()) add(name, abs);
  }
  const bib = path.join(srcDir, 'bib');
  if (fs.existsSync(bib)) for (const name of fs.readdirSync(bib).sort()) if (BIB_FILES.test(name)) add(`bib/${name}`, path.join(bib, name));
  // 틀이 읽는 글 파일이 하위 폴더에 있을 수도 있다 (tools/bib.py 같은 것) — 파이썬만
  for (const d of fs.readdirSync(srcDir).sort()) {
    const abs = path.join(srcDir, d);
    if (d === 'bib' || d === 'fonts' || !fs.statSync(abs).isDirectory()) continue;
    for (const name of fs.readdirSync(abs).sort()) if (/\.py$/i.test(name) && fs.statSync(path.join(abs, name)).isFile()) add(`${d}/${name}`, path.join(abs, name));
  }
  return { files, sig: sig.digest('hex') };
}

/**
 * 숨은 창이 읽어도 되는 주소인지: 인터넷은 막고, 이 컴퓨터 파일은 정해 둔 폴더 안만 (원고 틀이 다른 파일을 읽어 원고에 담아 보내지 못하게)
 */
function urlAllowed(url, roots) {
  if (/^(data|blob|devtools):/i.test(url)) return true;
  if (!/^file:/i.test(url)) return false;
  let p;
  try { p = path.resolve(fileURLToPath(url)); } catch { return false; }
  // 윈도우·맥은 대소문자를 가리지 않는 파일 시스템이라 견줄 때도 가리지 않는다
  const fold = (x) => (process.platform === 'win32' || process.platform === 'darwin' ? x.toLowerCase() : x);
  const q = fold(p);
  return roots.some((r) => { const root = fold(r); return q === root || q.startsWith(root.endsWith(path.sep) ? root : root + path.sep); });
}
// 앱이 쓰는 것(Pyodide, 원고 틀을 돌리는 창) + allowFiles 로 더한 폴더(받아 둔 원고 틀)
const roots = [];
function allowFiles(dir) { const r = path.resolve(dir); if (!roots.includes(r)) roots.push(r); }
let sandboxSes = null;
/** 인터넷을 막고 권한을 주지 않는 세션 (원고 틀·책자 HTML 을 돌리는 숨은 창들이 같이 쓴다) */
function sandboxSession() {
  if (sandboxSes) return sandboxSes;
  const { session } = require('electron');
  allowFiles(pyodideDir());
  allowFiles(path.join(__dirname, '..', 'pyhost'));
  allowFiles(path.join(__dirname, 'pyhost.js'));
  sandboxSes = session.fromPartition('sourcebook-sandbox');
  sandboxSes.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !urlAllowed(d.url, roots) }));
  sandboxSes.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  sandboxSes.setPermissionCheckHandler(() => false);
  return sandboxSes;
}
/** 숨은 샌드박스 창 (앱 본체와 이어지는 다리 없음, 다른 곳으로 옮겨 가지 못함) */
function sandboxWindow() {
  const { BrowserWindow } = require('electron');
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, session: sandboxSession(), javascript: true, webgl: false } });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  return w;
}

// 파이썬을 돌리는 곳: 앱에서는 숨은 창, 시험에서는 Node
function nodeEngine() {
  const host = createPyHost(require('pyodide').loadPyodide, pyodideDir() + path.sep);
  return { exec: (fn, args) => host[fn](...args), alive: () => true };
}
function windowEngine() {
  let win = null;
  let ready = null;
  const start = () => {
    if (ready && win && !win.isDestroyed()) return ready;
    if (win && !win.isDestroyed()) win.destroy();
    win = sandboxWindow();
    win.webContents.on('render-process-gone', () => { ready = null; });
    const index = pathToFileURL(pyodideDir()).href + '/';
    ready = win.loadFile(path.join(__dirname, '..', 'pyhost', 'host.html')).then(() => win.webContents.executeJavaScript(`new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = ${JSON.stringify(index + 'pyodide.js')};
      s.onload = () => { window.__host = createPyHost(loadPyodide, ${JSON.stringify(index)}); res(true); };
      s.onerror = () => rej(new Error('파이썬(Pyodide)을 띄우지 못했어요.'));
      document.head.appendChild(s);
    })`));
    ready.catch(() => { ready = null; });
    return ready;
  };
  return {
    async exec(fn, args) {
      await start();
      return win.webContents.executeJavaScript(`window.__host.${fn}(...${JSON.stringify(args)})`);
    },
    alive: () => !!(ready && win && !win.isDestroyed()),
  };
}
let engine = null;
let loadedSig = null;

// 파이썬 하나를 여럿이 번갈아 쓰지 않게 한 줄로 세운다
let queue = Promise.resolve();
// 원고 틀이 성경 저장본(bib/)에 없는 장을 받으려 할 때 그 장들을 받아 srcDir 에 넣는 것 (앱 본체가 정한다). 없으면 받지 않는다
let fetcher = null;
/** @param {(srcDir: string, need: {vl:number, cn:number, path:string}[]) => Promise<void>} fn */
function setFetcher(fn) { fetcher = fn; }
const BOOK_NO = { 1: '창세기', 6: '여호수아', 19: '시편', 20: '잠언', 23: '이사야', 40: '마태복음', 41: '마가복음', 42: '누가복음', 43: '요한복음', 44: '사도행전', 45: '로마서', 46: '고린도전서', 47: '고린도후서', 48: '갈라디아서', 49: '에베소서', 50: '빌립보서', 52: '데살로니가전서', 54: '디모데전서', 55: '디모데후서', 58: '히브리서', 59: '야고보서', 60: '베드로전서', 62: '요한일서' };
const chapterName = (x) => `${BOOK_NO[x.vl] || `성경 ${x.vl}번째 책`} ${x.cn}장`;

function run(srcDir, lessons, op, arg) {
  const job = queue.then(async () => {
    if (!engine) engine = IN_ELECTRON ? windowEngine() : nodeEngine();
    const asked = new Set();
    for (let round = 0; ; round++) {
      const { files, sig } = readFiles(srcDir);
      if (sig !== loadedSig || !engine.alive()) { loadedSig = null; await engine.exec('load', [files]); loadedSig = sig; }
      const r = JSON.parse(await engine.exec('call', [op, arg || {}, lessons || null]));
      if (r.error) throw new Error(`원고 틀을 돌리지 못했어요: ${r.error}`);
      if (!r.fetch) return r.ok;
      // 성경 저장본에 없는 장: 받아 와서 다시 짠다 (한 번에 모아 받고, 받은 장이 또 다른 장을 부르면 한 번 더)
      // 틀이 빈 장에서 멈추면 한 번에 한 장씩 알려 올 수 있다 — 새 장이 나오는 동안은 이어 받되, 이미 받은 장을 또 찾거나 너무 많으면 멈춘다
      const names = r.fetch.map(chapterName).join(', ');
      const fresh = r.fetch.filter(x => !asked.has(`${x.vl}_${x.cn}`));
      if (!fetcher || fresh.length < r.fetch.length || asked.size + fresh.length > 40 || round >= 8) throw new Error(`원고 틀에 필요한 성경 장이 저장본에 없어요: ${names}`);
      fresh.forEach(x => asked.add(`${x.vl}_${x.cn}`));
      try { await fetcher(srcDir, fresh); } catch (e) {
        throw new Error(`원고 틀에 필요한 성경 장을 받지 못했어요 (${names}). 인터넷이 되는지 확인하고 다시 열어 주세요. (${e.message})`);
      }
    }
  });
  queue = job.catch(() => {});
  return job;
}

async function readLessons(srcDir) {
  return JSON.parse(await run(srcDir, null, 'lessons'));
}
/** 원고 틀의 꼴: 'lessons'(12과 공과책 꼴, 과마다 칸) | 'text'(build.py 만 아는 틀 — 문자열 토막을 고친다) */
async function readKind(srcDir) { return run(srcDir, null, 'kind'); }
/** 'text' 꼴: 고칠 수 있는 글 토막들 [{ f: 파일, s, e: 글자 자리, t: 글, line }] */
async function readUnits(srcDir) {
  return JSON.parse(await run(srcDir, null, 'units')).map(([f, s, e, t, line]) => ({ f, s, e, t, line }));
}
/**
 * 'text' 꼴: 고친 토막(edits [{ f, s, o, t }])을 넣어 build.py 를 그대로 돌리고, 나온 HTML 들 { outputs: [{ name, html }], missed }.
 * HTML 은 srcDir 에 두고 띄운다고 보고(그림·글꼴을 상대 주소로 읽는 틀) 그대로 돌려준다
 */
async function buildAll(srcDir, { bleed = 0, edits = [] } = {}) {
  const r = JSON.parse(await run(srcDir, null, 'gbuild', { bleed, edits }));
  const base = pathToFileURL(srcDir).href.replace(/\/?$/, '/');
  for (const o of r.outputs) o.html = o.html.split(`file://${ROOT}/`).join(base);
  return r;
}

/** 'text' 꼴: 고친 토막을 얹은 원고 파일 글 { 파일 이름: 글 } (고친 것이 있는 파일만) */
async function applyEdits(srcDir, edits = []) {
  return JSON.parse(await run(srcDir, null, 'gapply', { edits }));
}

/** 판 하나의 HTML. 글꼴·그림 주소(file:///src/…)는 이 컴퓨터의 srcDir 로 바꾼다 */
async function buildHtml(srcDir, { edition, bleed = 0, lessons = null }) {
  const html = await run(srcDir, lessons, 'html', { edition, bleed });
  const base = pathToFileURL(srcDir).href.replace(/\/?$/, '/');
  return html.split(`file://${ROOT}/`).join(base);
}

module.exports = { setFetcher, readLessons, readKind, readUnits, buildAll, applyEdits, buildHtml, sandboxSession, sandboxWindow, allowFiles, urlAllowed };
