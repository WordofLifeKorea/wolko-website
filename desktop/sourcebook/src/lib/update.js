'use strict';
/**
 * 업데이트 — 서명 없이 쓰는 방식. 사람이 「업데이트 확인」을 누르면 NAS 의 latest.yml(윈도우) / latest-mac.yml(맥)을 읽어
 * 새 버전이 있으면 설치 파일을 내려받기 폴더에 받고(sha512 확인) 연다. 설치는 사람이 설치 창에서 마친다.
 * NAS 주소는 빌드 때 electron-builder 가 넣는 resources/app-update.yml 의 url 을 쓴다.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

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
    if (!/^[A-Za-z0-9._-]+$/.test(path.basename(file.url)) || /[/\\]/.test(file.url)) throw new Error('설치 파일 이름이 올바르지 않아요.');
    const res = await fetchImpl(`${baseUrl}/${encodeURIComponent(file.url)}`);
    if (!res.ok || !res.body) throw new Error('설치 파일을 받지 못했어요.');
    const total = Number(res.headers.get('content-length')) || file.size || 0;
    const hash = crypto.createHash('sha512');
    const target = path.join(downloadsDir, file.url);
    const tmp = `${target}.part`;
    const out = fs.createWriteStream(tmp);
    let got = 0;
    try {
      for await (const chunk of res.body) {
        hash.update(chunk);
        got += chunk.length;
        if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
        if (onProgress && total) onProgress(Math.round((got / total) * 100));
      }
      await new Promise((r, j) => out.end(e => (e ? j(e) : r())));
    } catch (e) { out.destroy(); fs.rmSync(tmp, { force: true }); throw e; }
    if (file.sha512 && hash.digest('base64') !== file.sha512) { fs.rmSync(tmp, { force: true }); throw new Error('받은 파일이 손상됐어요. 다시 시도해 주세요.'); }
    fs.renameSync(tmp, target);
    return target;
  }
  return { check, download };
}

// NAS 폴더에서 찾기: <폴더>/<버전>/ 안의 설치 파일(맥 .dmg, 윈도우 .exe). latest*.yml 이 같이 있으면 sha512 도 확인한다
const VERSION_DIR = /^\d+\.\d+\.\d+$/;
function createFolderUpdater({ dir, currentVersion, platform, downloadsDir }) {
  const ext = platform === 'darwin' ? '.dmg' : '.exe';
  const ymlName = platform === 'darwin' ? 'latest-mac.yml' : 'latest.yml';
  async function check() {
    if (!dir) return { state: 'unset' };
    let names;
    try { names = fs.readdirSync(dir); } catch { return { state: 'offline' }; }
    const versions = names.filter(n => VERSION_DIR.test(n)).sort((a, b) => (isNewer(a, b) ? -1 : isNewer(b, a) ? 1 : 0));
    for (const v of versions) {
      if (!isNewer(v, currentVersion)) return { state: 'latest', version: currentVersion };
      const vdir = path.join(dir, v);
      let files = [];
      try { files = fs.readdirSync(vdir); } catch { continue; }
      const name = files.find(f => f.toLowerCase().endsWith(ext) && !f.startsWith('.'));
      if (!name) continue; // 이 운영체제용 파일이 아직 없는 버전은 건너뛴다
      let sha512 = '';
      try { const info = parseLatestYml(fs.readFileSync(path.join(vdir, ymlName), 'utf8')); const f = info.files.find(x => x.url === name); if (f) sha512 = f.sha512 || ''; } catch { /* 없어도 된다 */ }
      return { state: 'available', version: v, file: { url: name, path: path.join(vdir, name), sha512 } };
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

module.exports = { parseLatestYml, isNewer, pickInstaller, readUpdateUrl, createUpdater, createFolderUpdater };
