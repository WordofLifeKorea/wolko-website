'use strict';
/**
 * 업데이트 — 서명 없이 쓰는 방식. 사람이 「업데이트 확인」을 누르면 NAS 의 latest.yml(윈도우) / latest-mac.yml(맥)을 읽어
 * 새 버전이 있으면 설치 파일을 내려받기 폴더에 받는다(sha512 확인). 설치는 install.js 가 한다.
 * 보통은 NAS 폴더(…/월코 소스북 설치파일/<버전>/)를 바로 읽는다(createFolderUpdater). NAS 폴더가 보이지 않는 곳(집·출장)에서는
 * 로그인한 계정으로 홈페이지 서버를 거쳐 같은 NAS 폴더에서 받는다(createServerUpdater). 주소(URL) 방식은 선택 사항.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

/** electron-builder 의 latest*.yml 에서 필요한 것만 읽는다 (version, files[].url/sha512/size) */
function parseLatestYml(text) {
  const version = (String(text).match(/^version:\s*['"]?([^'"\s]+)/m) || [])[1] || '';
  const files = [];
  let cur = null;
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\s*-\s*url:\s*['"]?(.+?)['"]?\s*$/);
    if (m) { cur = { url: m[1] }; files.push(cur); continue; }
    const kv = line.match(/^\s+(sha512|size):\s*['"]?(.+?)['"]?\s*$/);
    if (kv && cur) cur[kv[1]] = kv[1] === 'size' ? Number(kv[2]) : kv[2];
    if (/^\S/.test(line) && !/^files:/.test(line)) cur = null;
  }
  return { version, files };
}

/** 1.2.10 > 1.2.9 */
function isNewer(remote, local) {
  const a = String(remote).split(/[.-]/).map(n => parseInt(n, 10) || 0);
  const b = String(local).split(/[.-]/).map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}

function pickInstaller(files, platform) {
  const want = platform === 'darwin' ? /\.dmg$/i : /\.exe$/i;
  return files.find(f => want.test(f.url)) || null;
}

function readUpdateUrl(resourcesPath) {
  try {
    const y = fs.readFileSync(path.join(resourcesPath, 'app-update.yml'), 'utf8');
    const url = ((y.match(/^url:\s*['"]?([^'"\s]+)/m) || [])[1] || '').replace(/\/+$/, '');
    // 업데이트 주소 없이 만든 설치 파일은 https://unset.invalid 를 담고 있다 (.invalid 는 절대 연결되지 않는 예약 이름)
    return /^https?:\/\/[^/]*\.invalid(\/|$)/i.test(url) ? '' : url;
  } catch { return ''; }
}

function createUpdater({ baseUrl, currentVersion, platform, downloadsDir, fetchImpl = fetch }) {
  const ymlName = platform === 'darwin' ? 'latest-mac.yml' : 'latest.yml';
  async function check() {
    if (!baseUrl) return { state: 'unset' };
    let res;
    try { res = await fetchImpl(`${baseUrl}/${ymlName}`, { cache: 'no-store' }); } catch { return { state: 'offline' }; }
    if (!res.ok) return { state: res.status === 404 ? 'latest' : 'error', version: currentVersion };
    const info = parseLatestYml(await res.text());
    const file = pickInstaller(info.files, platform);
    if (!info.version || !file) return { state: 'error' };
    if (!isNewer(info.version, currentVersion)) return { state: 'latest', version: currentVersion };
    return { state: 'available', version: info.version, file };
  }
  async function download(file, onProgress) {
    if (!SAFE_NAME.test(file.url)) throw new Error('설치 파일 이름이 올바르지 않아요.');
    const res = await fetchImpl(`${baseUrl}/${encodeURIComponent(file.url)}`);
    if (!res.ok || !res.body) throw new Error('설치 파일을 받지 못했어요.');
    return saveResponse(res, file, downloadsDir, onProgress);
  }
  return { check, download };
}

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/**
 * 받은 응답을 내려받기 폴더에 조금씩 쓴다. sha512 가 있으면 맞춰 보고, 없으면 크기라도 맞춰 본다.
 * 다 받기 전에는 .part 이름으로 두어 반쯤 받은 파일을 설치하지 않게 한다
 */
const IDLE_MS = 2 * 60 * 1000; // 이만큼 아무것도 오지 않으면 끊긴 것으로 본다 (느려도 조금씩 오면 계속 받는다)
async function saveResponse(res, file, downloadsDir, onProgress, { idleMs = IDLE_MS } = {}) {
  const total = Number(res.headers.get('content-length')) || file.size || 0;
  const hash = crypto.createHash('sha512');
  const target = path.join(downloadsDir, file.url);
  const tmp = `${target}.part`;
  const out = fs.createWriteStream(tmp);
  const reader = res.body.getReader();
  let got = 0, shown = -1;
  try {
    for (;;) {
      let idle;
      const stalled = new Promise((_, j) => { idle = setTimeout(() => { const e = new Error('stalled'); e.name = 'TimeoutError'; j(e); }, idleMs); });
      const step = await Promise.race([reader.read(), stalled]).finally(() => clearTimeout(idle));
      if (step.done) break;
      const chunk = Buffer.from(step.value);
      hash.update(chunk);
      got += chunk.length;
      if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
      const pct = total ? Math.min(100, Math.round((got / total) * 100)) : -1;
      if (onProgress && pct !== shown && pct >= 0) { shown = pct; onProgress(pct); }
    }
    await new Promise((r, j) => out.end(e => (e ? j(e) : r())));
  } catch (e) { reader.cancel().catch(() => {}); out.destroy(); fs.rmSync(tmp, { force: true }); throw new Error(e && e.name === 'TimeoutError' ? '받는 중에 연결이 멈췄어요. 인터넷 연결을 확인하고 다시 해 주세요.' : `설치 파일을 받다가 끊겼어요: ${e.message}`); }
  if (file.sha512 ? hash.digest('base64') !== file.sha512 : (file.size && got !== file.size)) { fs.rmSync(tmp, { force: true }); throw new Error('받은 파일이 손상됐어요. 다시 시도해 주세요.'); }
  fs.renameSync(tmp, target);
  return target;
}

/**
 * NAS 폴더가 보이지 않을 때: 홈페이지 서버(/api/sourcebook/update/*)가 포탈 로그인을 확인하고 NAS 의 설치파일 폴더에서 흘려 준다.
 * 서버에 NAS 서비스가 설정되지 않았으면 'unset' — 예전처럼 폴더를 고르게 한다
 */
function createServerUpdater({ api, currentVersion, platform, downloadsDir, idleMs = IDLE_MS }) {
  const key = platform === 'darwin' ? 'mac' : platform === 'win32' ? 'win' : '';
  async function check() {
    if (!key) return { state: 'unset' };
    let r;
    try { r = await api.updateLatest(key); } catch (e) { return { state: 'error', via: 'server', error: e.message }; }
    if (!r || !r.configured) return { state: 'unset' };
    const i = r.installer;
    if (!i || !isNewer(i.version, currentVersion)) return { state: 'latest', via: 'server', version: currentVersion };
    if (!SAFE_NAME.test(String(i.name || ''))) return { state: 'error', via: 'server', error: '설치 파일 이름이 올바르지 않아요.' };
    return { state: 'available', via: 'server', version: i.version, file: { url: i.name, version: i.version, size: Number(i.size) || 0, sha512: i.sha512 || '' } };
  }
  async function download(file, onProgress) {
    if (!SAFE_NAME.test(String(file.url || ''))) throw new Error('설치 파일 이름이 올바르지 않아요.');
    const res = await api.updateFile(file.version, file.url);
    if (!res || !res.body) throw new Error('설치 파일을 받지 못했어요.');
    return saveResponse(res, file, downloadsDir, onProgress, { idleMs });
  }
  return { check, download };
}

// NAS 폴더에서 찾기: <폴더>/<버전>/ 안의 설치 파일(맥 .dmg, 윈도우 .exe). latest*.yml 이 같이 있으면 sha512 도 확인한다
const VERSION_DIR = /^\d+\.\d+\.\d+$/;
const SETUP_FOLDER = '월코 소스북 설치파일';
const nfc = (s) => String(s).normalize('NFC');
const hasVersions = (d) => { try { return fs.readdirSync(d).some(n => VERSION_DIR.test(n)); } catch { return false; } };
/** d 안에서 이름이 name 인 폴더 (NAS 에서는 한글 이름의 글자 형태가 다를 수 있어 NFC 로 맞춰 비교) */
function childDir(d, name) {
  try { const hit = fs.readdirSync(d).find(n => nfc(n) === nfc(name)); return hit ? path.join(d, hit) : ''; } catch { return ''; }
}
/**
 * 사람이 고른 폴더에서 실제 설치파일 폴더를 찾는다 — 버전 폴더(0.1.4)나 그 위(Translations, 드라이브 맨 위)를 골라도 된다.
 * 못 찾으면 고른 폴더 그대로 돌려준다.
 */
function resolveUpdateDir(dir) {
  if (!dir) return '';
  if (hasVersions(dir)) return dir;
  if (VERSION_DIR.test(path.basename(dir)) && hasVersions(path.dirname(dir))) return path.dirname(dir);
  for (const rel of [[SETUP_FOLDER], ['Translations', SETUP_FOLDER], ['Media & Resources', 'Translations', SETUP_FOLDER], ['wolko', 'Media & Resources', 'Translations', SETUP_FOLDER]]) {
    let d = dir;
    for (const part of rel) { d = childDir(d, part); if (!d) break; }
    if (d && hasVersions(d)) return d;
  }
  return dir;
}
/** NAS 가 연결돼 있으면 보통 보이는 자리 — 맥은 /Volumes/wolko, 윈도우는 NAS 를 드라이브 문자로 연결해 둔 경우 */
function defaultUpdateDirs(platform) {
  if (platform === 'darwin') return ['/Volumes/wolko'];
  if (platform === 'win32') return 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(l => `${l}:\\`);
  return [];
}
/**
 * 여러 폴더가 열리는지 다른 프로세스에서 한꺼번에 살펴본다. 끊긴 네트워크 드라이브는 stat 이 수십 초 멈추는데,
 * 이 프로그램 안에서 하면 파일·네트워크 작업 줄(스레드 4개)까지 막혀 앱이 굳는다. 시간이 지나면 그 프로세스를 끝내고
 * 답하지 않은 폴더는 없는 것으로 본다. @returns {Promise<boolean[]>} dirs 와 같은 차례
 */
function probeDirs(dirs, ms = 2500, { execPath = process.execPath } = {}) {
  return new Promise((resolve) => {
    if (!dirs.length) return resolve([]);
    const found = new Set();
    let child = null, done = false, buf = '';
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { if (child && child.exitCode === null) child.kill(); } catch { /* */ }
      resolve(dirs.map(d => found.has(d)));
    };
    const timer = setTimeout(finish, ms);
    const script = 'const fs=require("fs");for(const d of JSON.parse(process.argv[1]))fs.stat(d,(e,s)=>{if(!e&&s.isDirectory())process.stdout.write(JSON.stringify(d)+"\\n")});';
    try {
      child = spawn(execPath, ['-e', script, JSON.stringify(dirs)], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', UV_THREADPOOL_SIZE: '32' },
        stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
      });
    } catch { return finish(); }
    child.stdout.on('data', (c) => {
      buf += c;
      for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { try { found.add(JSON.parse(buf.slice(0, i))); } catch { /* */ } }
    });
    child.on('error', finish);
    child.on('close', finish);
  });
}
/** 보통 보이는 자리를 한꺼번에 살펴보고, 응답한 자리에서만 설치파일 폴더를 찾는다 */
async function findUpdateDir(platform, { probe = probeDirs, timeoutMs = 2500 } = {}) {
  const roots = defaultUpdateDirs(platform);
  if (!roots.length) return '';
  const ok = await Promise.resolve(probe(roots, timeoutMs)).catch(() => roots.map(() => false));
  for (let i = 0; i < roots.length; i++) {
    if (!ok[i]) continue;
    const root = roots[i];
    const d = resolveUpdateDir(root);
    if (d !== root || hasVersions(root)) return d;
  }
  return '';
}

function createFolderUpdater({ dir, currentVersion, platform, downloadsDir }) {
  const ext = platform === 'darwin' ? '.dmg' : '.exe';
  const ymlName = platform === 'darwin' ? 'latest-mac.yml' : 'latest.yml';
  async function check() {
    if (!dir) return { state: 'unset' };
    let names;
    try { names = fs.readdirSync(dir); } catch { return { state: 'offline', dir }; }
    const versions = names.filter(n => VERSION_DIR.test(n)).sort((a, b) => (isNewer(a, b) ? -1 : isNewer(b, a) ? 1 : 0));
    // 버전 폴더가 하나도 없으면 다른 폴더를 고른 것이다 — 최신이라고 하지 않고 다시 고르게 한다
    if (!versions.length) return { state: 'empty', dir };
    for (const v of versions) {
      if (!isNewer(v, currentVersion)) return { state: 'latest', version: currentVersion };
      const vdir = path.join(dir, v);
      let files = [];
      try { files = fs.readdirSync(vdir); } catch { continue; }
      const name = files.find(f => f.toLowerCase().endsWith(ext) && !f.startsWith('.'));
      if (!name) continue; // 이 운영체제용 파일이 아직 없는 버전은 건너뛴다
      let sha512 = '';
      try { const info = parseLatestYml(fs.readFileSync(path.join(vdir, ymlName), 'utf8')); const f = info.files.find(x => x.url === name); if (f) sha512 = f.sha512 || ''; } catch { /* 없어도 된다 */ }
      return { state: 'available', version: v, file: { url: name, version: v, path: path.join(vdir, name), sha512 } };
    }
    return { state: 'latest', version: currentVersion };
  }
  async function download(file, onProgress) {
    const target = path.join(downloadsDir, path.basename(file.path));
    const tmp = `${target}.part`;
    const total = fs.statSync(file.path).size;
    const hash = crypto.createHash('sha512');
    let got = 0;
    await new Promise((resolve, reject) => {
      const src = fs.createReadStream(file.path);
      const out = fs.createWriteStream(tmp);
      src.on('data', (c) => { hash.update(c); got += c.length; if (onProgress && total) onProgress(Math.round((got / total) * 100)); });
      src.on('error', reject); out.on('error', reject); out.on('finish', resolve);
      src.pipe(out);
    }).catch((e) => { fs.rmSync(tmp, { force: true }); throw new Error(`NAS 에서 복사하지 못했어요: ${e.message}`); });
    if (file.sha512 && hash.digest('base64') !== file.sha512) { fs.rmSync(tmp, { force: true }); throw new Error('복사한 파일이 손상됐어요. 다시 시도해 주세요.'); }
    fs.renameSync(tmp, target);
    return target;
  }
  return { check, download };
}

module.exports = { parseLatestYml, isNewer, pickInstaller, readUpdateUrl, createUpdater, createFolderUpdater, createServerUpdater, resolveUpdateDir, findUpdateDir, probeDirs, hasVersions };
