/**
 * 월코 소스북 모듈 서비스 (NAS) — NAS 의 Translations 폴더를 읽기 전용으로 홈페이지 서버에 보여 준다.
 * 홈페이지 서버(/api/sourcebook/modules)만 토큰으로 부르고, 프로그램은 포탈 로그인으로 홈페이지 서버를 거쳐 본다.
 *
 *   GET /modules            → { modules: [{ name, path, file, files: [{ path, name, size, mtime }], bytes, mtime }], scannedAt }
 *   GET /file?path=<경로>    → 파일 내용 (경로는 Translations 아래, 모듈 폴더부터 / 로 잇는다)
 *   GET /source/list?path=<책 폴더> → { files: [{ path, size, mtime }] } 그 폴더의 source/ 안 원고 파일
 *                             (다 짠 책자를 만든 원고·틀·글꼴. 모듈 목록의 sources 에 그런 폴더가 적혀 있다)
 *   GET /source/file?path=<책 폴더>&file=<source 안 경로> → 원고 파일 하나
 *   …&dir=html              위 둘을 책 폴더의 html/ (WOLKO 책 HTML 규약: html/book.json 이 있는 폴더)에서. 모듈 목록의 books 에 그런 폴더가 적혀 있다
 *   GET /health             → 폴더를 읽을 수 있으면 200 ok (토큰 없이, 내용은 보여 주지 않는다)
 *   GET /updates/latest?platform=win|mac|android → { installer: { version, name, size, sha512 } | null }
 *                             「월코 소스북 설치파일」/<버전>/ 에서 그 운영체제의 가장 새 설치 파일 (sha512 는 latest*.yml 에서)
 *   GET /updates/file?version=<버전>&name=<파일 이름> → 설치 파일 (밖에서도 「업데이트 확인」으로 받게)
 *   POST /edited            { path: <책 폴더>, files: [{ name, text }] } → { ok, written }
 *                             앱에서 고친 원고를 그 책 폴더 안 「앱 수정본」 폴더에만 쓴다 (NAS 원본은 그대로).
 *                             보낸 것으로 앱 수정본을 통째로 바꾼다 — 거기 있던 .py·.json·.md 중 이번에 없는 것은 지운다.
 *                             LIBRARY_WRITE=1 일 때만 (아니면 403). 폴더는 쓰기 되게 붙여야 한다 (compose.yaml)
 *   PUT /upload?path=<책 폴더>&file=<html 안 경로>  몸통 = 파일 바이트 → { ok, file }
 *                             리소스 개발 쪽이 만든 HTML 책(WOLKO 책 HTML 규약)을 홈페이지를 거쳐 책 폴더의 html/ 에 올린다.
 *                             html/ 안(과 images/·fonts/ 한 층)의 책 파일 종류만, 없는 책 폴더는 만든다. LIBRARY_WRITE=1 일 때만
 * /health 말고는 모두 Authorization: Bearer <SOURCEBOOK_LIBRARY_TOKEN> 이 있어야 한다.
 *
 * 보여 주는 것: 맨 위 폴더(모듈 하나)와 맨 위의 낱개 파일 중 PDF·Word(.docx)·.md·.txt.
 * 빼는 것: 숨김(.)·_로 시작하는 이름, 「월코 소스북 설치파일」, source·에셋·fonts 같은 작업 폴더, Word 잠금 파일(~$).
 * 쓰기는 「앱 수정본」 폴더(POST /edited)와 책 폴더의 html/(PUT /upload)뿐이다. 그 밖은 읽기만 한다.
 */
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat, lstat, realpath, mkdir, writeFile, rename, rm } from 'node:fs/promises';
import { join, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const RULES = {
  exts: ['.pdf', '.docx', '.md', '.txt'],
  skipDirs: ['source', 'src', '에셋', 'assets', 'fonts', 'tools', 'bib', 'node_modules', '앱 수정본', 'html'],
  setupFolder: '월코 소스북 설치파일',
  maxDepth: 4,    // 모듈 폴더 아래로 몇 층까지
  maxFiles: 500,  // 모듈 하나에 보여 줄 파일 수
};
/** 책 폴더의 source/ (다 짠 책자를 만든 원고와 틀) — 앱이 같은 디자인으로 다시 짜려고 읽는다. 읽기만 한다 */
export const SOURCE = {
  dir: 'source',
  exts: ['.py', '.txt', '.md', '.json', '.html', '.htm', '.css', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.otf', '.ttf', '.woff', '.woff2'],
  skip: ['out', 'build', '__pycache__', 'node_modules'],
  maxDepth: 2,              // source 안에서 몇 층까지 (bib/, fonts/)
  maxFiles: 600,
  maxBytes: 25 * 1024 * 1024, // 파일 하나
};
/** 앱에서 고친 원고를 쓰는 곳 (책 폴더 안). 이 폴더 밖에는 쓰지 않는다 */
export const EDITED = {
  dir: '앱 수정본',
  exts: ['.py', '.json', '.md', '.txt'],
  maxFiles: 60,
  maxBytes: 4 * 1024 * 1024,   // 파일 하나
  maxTotal: 16 * 1024 * 1024,  // 한 번에 보내는 것 모두
};
/** WOLKO 책 HTML 규약 폴더 (책 폴더/html/book.json) — source 와 같은 규칙으로 읽는다 */
export const HTMLDIR = { dir: 'html', marker: 'book.json' };
/** HTML 책 올리기 (PUT /upload): html/ 안에 쓸 수 있는 파일 */
export const UPLOAD = {
  exts: ['.html', '.htm', '.css', '.json', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.otf', '.ttf', '.woff', '.woff2'],
  subdirs: ['images', 'fonts'],
  maxBytes: 25 * 1024 * 1024, // 파일 하나
};
const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const INSTALLER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.(exe|dmg|apk)$/i;
// 안드로이드 앱(APK)은 판 번호가 따로라 설치파일 폴더 안 「android」 폴더에 <판>/ 으로 둔다
const PLATFORMS = { win: { ext: '.exe', yml: 'latest.yml' }, mac: { ext: '.dmg', yml: 'latest-mac.yml' }, android: { ext: '.apk', sub: 'android' } };
const ANDROID_DIR = 'android';
const TYPES = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};
// NAS 에는 맥에서 올린 한글 이름이 풀어 쓴 꼴(NFD)로 있을 수 있어, 늘 모아 쓴 꼴(NFC)로 맞춰 비교·표시한다
const nfc = (s) => String(s).normalize('NFC');
const byName = (a, b) => nfc(a.name).localeCompare(nfc(b.name), 'ko');

export function okDirName(name) {
  const n = nfc(name);
  return !!n && !n.startsWith('.') && !n.startsWith('_') && n !== RULES.setupFolder && !RULES.skipDirs.includes(n.toLowerCase());
}
export function okFileName(name) {
  const n = nfc(name);
  return !!n && !n.startsWith('.') && !n.startsWith('~$') && RULES.exts.includes(extname(n).toLowerCase());
}

async function walk(abs, rel, depth, files, sources = [], books = []) {
  let entries;
  try { entries = await readdir(abs, { withFileTypes: true }); } catch { return; }
  for (const e of entries.sort(byName)) {
    if (files.length >= RULES.maxFiles) return;
    const name = nfc(e.name);
    const path = `${rel}/${name}`;
    if (e.isDirectory()) {
      // 원고 폴더(source/build.py)가 있는 책 폴더는 따로 적어 둔다 (안의 파일은 목록에 넣지 않는다)
      if (name.toLowerCase() === SOURCE.dir && await hasBuild(join(abs, e.name))) sources.push(rel);
      // WOLKO 책 HTML 규약: html/book.json 이 있는 책 폴더
      if (name.toLowerCase() === HTMLDIR.dir && await hasMarker(join(abs, e.name), HTMLDIR.marker)) books.push(rel);
      if (depth < RULES.maxDepth && okDirName(name)) await walk(join(abs, e.name), path, depth + 1, files, sources, books);
      continue;
    }
    if (!e.isFile() || !okFileName(name)) continue;
    let st;
    try { st = await stat(join(abs, e.name)); } catch { continue; }
    if (st.size > 0) files.push({ path, name, size: st.size, mtime: st.mtime.toISOString() });
  }
}

async function hasMarker(dir, marker) {
  try { return (await readdir(dir)).some(n => nfc(n).toLowerCase() === marker); } catch { return false; }
}
const hasBuild = (dir) => hasMarker(dir, 'build.py');

const summed = (m) => ({ ...m, bytes: m.files.reduce((n, f) => n + f.size, 0), mtime: m.files.reduce((t, f) => (f.mtime > t ? f.mtime : t), '') });

/** Translations 폴더를 읽어 모듈 목록을 만든다 (파일이 하나도 없는 폴더는 뺀다) */
export async function scanLibrary(root) {
  const modules = [];
  for (const e of (await readdir(root, { withFileTypes: true })).sort(byName)) {
    const name = nfc(e.name);
    if (e.isDirectory()) {
      if (!okDirName(name)) continue;
      const files = [], sources = [], books = [];
      await walk(join(root, e.name), name, 1, files, sources, books);
      // HTML 책은 PDF 가 없어도 모듈로 보인다
      if (files.length || books.length) modules.push(summed({ name, path: name, file: false, files, sources, books }));
    } else if (e.isFile() && okFileName(name)) {
      let st;
      try { st = await stat(join(root, e.name)); } catch { continue; }
      if (st.size > 0) modules.push(summed({ name: name.slice(0, -extname(name).length), path: name, file: true, files: [{ path: name, name, size: st.size, mtime: st.mtime.toISOString() }] }));
    }
  }
  return modules;
}

/**
 * 요청한 경로를 실제 파일로 찾는다. 목록에 보이는 파일만 준다 — 같은 규칙으로 한 칸씩 확인하고,
 * 디스크의 이름(NFD 일 수 있음)은 NFC 로 맞춰 찾는다. 링크는 따라가지 않고, 폴더 밖으로 나가는 것도 막는다. 없으면 null
 */
export async function resolvePath(root, wanted) {
  const s = nfc(wanted || '');
  if (!s || s.length > 1000 || /[\\\x00-\x1f]/.test(s)) return null;
  const parts = s.split('/');
  if (parts.length > RULES.maxDepth + 1 || parts.some(p => !p || p === '.' || p === '..')) return null;
  const last = parts[parts.length - 1];
  if (!okFileName(last) || !parts.slice(0, -1).every(okDirName)) return null;
  let abs = root;
  for (const part of parts) {
    let entries;
    try { entries = await readdir(abs); } catch { return null; }
    const hit = entries.find(n => nfc(n) === part);
    if (!hit) return null;
    abs = join(abs, hit);
    // 목록은 링크를 건너뛰므로 받을 때도 링크(폴더 안을 가리켜도)는 따라가지 않는다
    try { if ((await lstat(abs)).isSymbolicLink()) return null; } catch { return null; }
  }
  try {
    const [base, real] = await Promise.all([realpath(root), realpath(abs)]);
    if (!real.startsWith(base + sep)) return null;
    const st = await stat(real);
    return st.isFile() ? { file: real, size: st.size, name: last } : null;
  } catch { return null; }
}

/** 링크가 아닌 진짜 이름을 NFC 로 찾아 한 칸 내려간다 */
async function child(abs, part, { dir = false } = {}) {
  let entries;
  try { entries = await readdir(abs); } catch { return null; }
  const hit = entries.find(n => nfc(n) === part);
  if (!hit) return null;
  const next = join(abs, hit);
  try {
    const st = await lstat(next);
    if (st.isSymbolicLink() || (dir ? !st.isDirectory() : !st.isFile())) return null;
  } catch { return null; }
  return next;
}
async function inside(root, abs) {
  try {
    const [base, real] = await Promise.all([realpath(root), realpath(abs)]);
    return real.startsWith(base + sep) ? real : null;
  } catch { return null; }
}
/** 책 폴더(모듈 목록과 같은 규칙의 폴더들)의 source/ 폴더. 없으면 null */
export async function resolveSourceDir(root, folder, kind = 'source') {
  const want = kind === 'html' ? HTMLDIR : { dir: SOURCE.dir, marker: 'build.py' };
  const s = nfc(folder || '');
  if (!s || s.length > 1000 || /[\\\x00-\x1f]/.test(s)) return null;
  const parts = s.split('/');
  if (parts.length > RULES.maxDepth || parts.some(p => !p || p === '.' || p === '..' || !okDirName(p))) return null;
  let abs = root;
  for (const part of parts) { abs = await child(abs, part, { dir: true }); if (!abs) return null; }
  let entries;
  try { entries = await readdir(abs); } catch { return null; }
  const name = entries.find(n => nfc(n).toLowerCase() === want.dir);
  const dir = name && await child(abs, nfc(name), { dir: true });
  if (!dir || !(await hasMarker(dir, want.marker))) return null;
  return inside(root, dir);
}
const okSourceDir = (n) => !!n && !n.startsWith('.') && !n.startsWith('_') && !SOURCE.skip.includes(n.toLowerCase());
const okSourceFile = (n) => !!n && !n.startsWith('.') && SOURCE.exts.includes(extname(n).toLowerCase());
/** source/ 안 원고 파일 목록 (source 안 경로, / 로 잇는다) */
export async function listSource(dir) {
  const files = [];
  async function go(abs, rel, depth) {
    let entries;
    try { entries = await readdir(abs, { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort(byName)) {
      if (files.length >= SOURCE.maxFiles) return;
      const name = nfc(e.name);
      const path = rel ? `${rel}/${name}` : name;
      if (e.isDirectory()) { if (depth < SOURCE.maxDepth && okSourceDir(name)) await go(join(abs, e.name), path, depth + 1); continue; }
      if (!e.isFile() || !okSourceFile(name)) continue;
      let st;
      try { st = await stat(join(abs, e.name)); } catch { continue; }
      if (st.size > 0 && st.size <= SOURCE.maxBytes) files.push({ path, size: st.size, mtime: st.mtime.toISOString() });
    }
  }
  await go(dir, '', 0);
  return files;
}
/** source/ 안 파일 하나 (목록과 같은 규칙). 없으면 null */
export async function resolveSourceFile(root, folder, file, kind = 'source') {
  const dir = await resolveSourceDir(root, folder, kind);
  const s = nfc(file || '');
  if (!dir || !s || s.length > 500 || /[\\\x00-\x1f]/.test(s)) return null;
  const parts = s.split('/');
  if (parts.length > SOURCE.maxDepth + 1 || parts.some(p => !p || p === '.' || p === '..')) return null;
  const last = parts[parts.length - 1];
  if (!okSourceFile(last) || !parts.slice(0, -1).every(okSourceDir)) return null;
  let abs = dir;
  for (let i = 0; i < parts.length; i++) { abs = await child(abs, parts[i], { dir: i < parts.length - 1 }); if (!abs) return null; }
  const real = await inside(root, abs);
  if (!real) return null;
  try {
    const st = await stat(real);
    return st.isFile() && st.size <= SOURCE.maxBytes ? { file: real, size: st.size, name: last } : null;
  } catch { return null; }
}

/** 앱 수정본에 쓸 파일 이름: 「고친 곳.md」 또는 「source/content.py」 (한 층까지). 이상하면 null */
export function cleanEditedName(value) {
  const s = nfc(value || '');
  if (!s || s.length > 200 || /[\\\x00-\x1f:*?"<>|]/.test(s)) return null;
  const parts = s.split('/');
  if (parts.length > 2 || parts.some(p => !p || p === '.' || p === '..' || p.startsWith('.'))) return null;
  if (parts.length === 2 && parts[0] !== SOURCE.dir) return null;
  return EDITED.exts.includes(extname(parts[parts.length - 1]).toLowerCase()) ? s : null;
}
/** 고친 원고 쓰기: 책 폴더(source/build.py 가 있는)의 「앱 수정본」을 보낸 파일들로 바꾼다. { written } 또는 { error, status } */
export async function writeEdited(root, folder, files) {
  const src = (await resolveSourceDir(root, folder)) || (await resolveSourceDir(root, folder, 'html'));
  if (!src) return { status: 404, error: 'book folder not found' };
  if (!Array.isArray(files) || !files.length || files.length > EDITED.maxFiles) return { status: 400, error: 'bad files' };
  const list = [];
  let total = 0;
  for (const f of files) {
    const name = cleanEditedName(f && f.name);
    if (!name || typeof f.text !== 'string') return { status: 400, error: 'bad file' };
    const bytes = Buffer.from(f.text, 'utf8');
    if (bytes.length > EDITED.maxBytes) return { status: 413, error: 'file too large' };
    total += bytes.length;
    if (list.some(x => x.name === name)) return { status: 400, error: 'duplicate file' };
    list.push({ name, bytes });
  }
  if (total > EDITED.maxTotal) return { status: 413, error: 'too large' };
  const book = join(src, '..');
  const out = join(book, EDITED.dir);
  // 앱 수정본(과 그 안 source)이 링크면 쓰지 않는다
  for (const d of [out, join(out, SOURCE.dir)]) {
    try { if ((await lstat(d)).isSymbolicLink()) return { status: 409, error: 'link' }; } catch { /* 없음 — 만든다 */ }
  }
  await mkdir(join(out, SOURCE.dir), { recursive: true });
  if (!(await inside(root, out))) return { status: 409, error: 'outside' };
  const stamp = `${process.pid}-${Date.now()}`;
  for (const f of list) {
    const abs = join(out, ...f.name.split('/'));
    const tmp = `${abs}.${stamp}.part`;
    await writeFile(tmp, f.bytes);
    await rename(tmp, abs);
  }
  // 이번에 보내지 않은 지난 파일은 지운다 (되돌린 고침이 남지 않게). 앱이 쓰는 종류만, 링크·폴더는 건드리지 않는다
  const keep = new Set(list.map(f => f.name));
  for (const [dir, pre] of [[out, ''], [join(out, SOURCE.dir), `${SOURCE.dir}/`]]) {
    let entries = [];
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const name = pre + nfc(e.name);
      if (!e.isFile() || keep.has(name) || !EDITED.exts.includes(extname(e.name).toLowerCase())) continue;
      await rm(join(dir, e.name), { force: true });
    }
  }
  return { written: list.map(f => f.name) };
}
/** html/ 안 올릴 파일 이름: 「book.json」「12주 교사용.html」「images/cover.png」「fonts/X.woff2」. 이상하면 null */
export function cleanUploadName(value) {
  const s = nfc(value || '');
  if (!s || s.length > 200 || /[\\\x00-\x1f:*?"<>|]/.test(s)) return null;
  const parts = s.split('/');
  if (parts.length > 2 || parts.some(p => !p || p === '.' || p === '..' || p.startsWith('.') || p.startsWith('_'))) return null;
  if (parts.length === 2 && !UPLOAD.subdirs.includes(parts[0])) return null;
  return UPLOAD.exts.includes(extname(parts[parts.length - 1]).toLowerCase()) ? s : null;
}
/** 한 칸 내려가고, 없으면 만든다 (링크는 따라가지 않는다). anyCase 면 대소문자를 가리지 않는다(html/HTML). 못 하면 null */
async function childOrMake(root, abs, part, { anyCase = false } = {}) {
  let entries;
  try { entries = await readdir(abs); } catch { return null; }
  const same = (n) => (anyCase ? nfc(n).toLowerCase() === part.toLowerCase() : nfc(n) === part);
  const name = entries.find(same);
  if (name) return child(abs, nfc(name), { dir: true }); // 있으면 그것(링크·파일이면 null)
  const next = join(abs, part);
  await mkdir(next);
  return (await inside(root, next)) ? next : null;
}
/** HTML 책 파일 하나를 책 폴더의 html/ 에 쓴다 (없는 폴더는 만든다). { file } 또는 { error, status } */
export async function writeHtmlFile(root, folder, file, bytes) {
  const s = nfc(folder || '');
  if (!s || s.length > 1000 || /[\\\x00-\x1f]/.test(s)) return { status: 400, error: 'bad folder' };
  const parts = s.split('/');
  if (parts.length > RULES.maxDepth || parts.some(p => !p || p === '.' || p === '..' || !okDirName(p))) return { status: 400, error: 'bad folder' };
  const name = cleanUploadName(file);
  if (!name) return { status: 400, error: 'bad file' };
  if (!Buffer.isBuffer(bytes) || !bytes.length) return { status: 400, error: 'empty' };
  if (bytes.length > UPLOAD.maxBytes) return { status: 413, error: 'file too large' };
  let abs = root;
  for (const p of parts) { abs = await childOrMake(root, abs, p); if (!abs) return { status: 409, error: 'path blocked' }; }
  // html 폴더는 읽을 때처럼 대소문자를 가리지 않고(HTML/), images·fonts 는 읽을 때처럼 이름 그대로
  abs = await childOrMake(root, abs, HTMLDIR.dir, { anyCase: true });
  if (!abs) return { status: 409, error: 'path blocked' };
  for (const p of name.split('/').slice(0, -1)) { abs = await childOrMake(root, abs, p); if (!abs) return { status: 409, error: 'path blocked' }; }
  const last = name.split('/').pop();
  // 맥에서 올린 파일은 이름이 풀어 쓴 꼴(NFD)일 수 있다 — 같은 이름이 있으면 그 실제 이름에 새 판을 쓴다 (나란히 두 개가 생기지 않게)
  let entries = [];
  try { entries = await readdir(abs); } catch { /* 빈 폴더 */ }
  const target = join(abs, entries.find(n => nfc(n) === last) || last);
  try { if (!(await lstat(target)).isFile()) return { status: 409, error: 'not a file' }; } catch { /* 없음 — 새로 쓴다 */ }
  const tmp = `${target}.${process.pid}-${Date.now()}.part`;
  await writeFile(tmp, bytes);
  await rename(tmp, target);
  return { file: name };
}
async function readBytes(req, limit) {
  const chunks = [];
  let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw Object.assign(new Error('too large'), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks);
}
async function readJson(req, limit) {
  const chunks = [];
  let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw Object.assign(new Error('too large'), { status: 413 }); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/** 1.2.10 > 1.2.9 */
function newer(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
/** latest*.yml 에서 파일 이름별 sha512 (electron-builder 가 쓰는 꼴만 읽는다) */
function ymlHashes(text) {
  const out = {};
  let url = '';
  for (const line of String(text).split(/\r?\n/)) {
    const u = line.match(/^\s*-\s*url:\s*['"]?(.+?)['"]?\s*$/);
    if (u) { url = u[1]; continue; }
    const h = line.match(/^\s+sha512:\s*['"]?([A-Za-z0-9+/=]+)['"]?\s*$/);
    if (h && url) { out[url] = h[1]; url = ''; }
  }
  return out;
}
/** root 바로 아래의 「월코 소스북 설치파일」 폴더 (링크는 따라가지 않는다). 없으면 '' */
async function setupDir(root) {
  let entries;
  try { entries = await readdir(root, { withFileTypes: true }); } catch { return ''; }
  const hit = entries.find(e => e.isDirectory() && nfc(e.name) === RULES.setupFolder);
  return hit ? join(root, hit.name) : '';
}
/** 설치파일 폴더 (sub 가 있으면 그 안의 진짜 폴더, 링크는 안 된다). 없으면 '' */
async function platformDir(dir, sub) {
  if (!dir || !sub) return dir || '';
  try { return (await lstat(join(dir, sub))).isDirectory() ? join(dir, sub) : ''; } catch { return ''; }
}
/** 설치파일 폴더에서 이 운영체제(win|mac)의 가장 새 설치 파일. 없으면 null */
export async function latestInstaller(root, platform) {
  const want = PLATFORMS[platform];
  const dir = want && await platformDir(await setupDir(root), want.sub);
  if (!dir) return null;
  const versions = (await readdir(dir, { withFileTypes: true }))
    .filter(e => e.isDirectory() && VERSION_RE.test(e.name)).map(e => e.name)
    .sort((a, b) => (newer(a, b) ? -1 : newer(b, a) ? 1 : 0));
  for (const version of versions) {
    let entries;
    try { entries = await readdir(join(dir, version), { withFileTypes: true }); } catch { continue; }
    const file = entries.find(e => e.isFile() && INSTALLER_RE.test(e.name) && e.name.toLowerCase().endsWith(want.ext));
    if (!file) continue; // 이 운영체제 파일이 아직 없는 버전은 건너뛴다
    let st, sha512 = '';
    try { st = await stat(join(dir, version, file.name)); } catch { continue; }
    if (want.yml) try { sha512 = ymlHashes(await readFile(join(dir, version, want.yml), 'utf8'))[file.name] || ''; } catch { /* 없어도 된다 */ }
    return { version, name: file.name, size: st.size, sha512 };
  }
  return null;
}
/** 받을 설치 파일 하나를 찾는다 (버전·이름 꼴이 맞고, 링크가 아니고, 설치파일 폴더 안일 때만). 없으면 null */
export async function resolveInstaller(root, version, name) {
  if (!VERSION_RE.test(String(version || '')) || !INSTALLER_RE.test(String(name || ''))) return null;
  const dir = await platformDir(await setupDir(root), /\.apk$/i.test(name) ? ANDROID_DIR : '');
  if (!dir) return null;
  const vdir = join(dir, version), file = join(vdir, name);
  try {
    if (!(await lstat(vdir)).isDirectory()) return null;
    const st = await lstat(file);
    if (!st.isFile()) return null;
    const [base, real] = await Promise.all([realpath(root), realpath(file)]);
    if (!real.startsWith(base + sep)) return null;
    return { file: real, size: st.size, name };
  } catch { return null; }
}

export function createLibraryServer({ directory, token, cacheMs = 30000, write = false }) {
  if (!directory || !token || token.length < 32) throw new Error('LIBRARY_DIR and a token of at least 32 characters are required');
  const credential = Buffer.from(`Bearer ${token}`);
  let cached = null, pending = null;
  // 여러 분이 한꺼번에 열어도 폴더는 한 번만 읽는다 (잠깐 동안은 읽은 것을 그대로)
  function modules() {
    if (cached && Date.now() - cached.at < cacheMs) return Promise.resolve(cached.value);
    if (!pending) {
      pending = scanLibrary(directory)
        .then((list) => { cached = { at: Date.now(), value: { modules: list, scannedAt: new Date().toISOString() } }; return cached.value; })
        .finally(() => { pending = null; });
    }
    return pending;
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    let url;
    try { url = new URL(req.url || '/', 'http://x'); } catch { res.writeHead(400).end(); return; }
    if (url.pathname === '/health') {
      try { await readdir(directory); res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok'); }
      catch { res.writeHead(503, { 'Content-Type': 'text/plain' }).end('library unreadable'); }
      return;
    }
    const supplied = Buffer.from(req.headers.authorization || '');
    if (supplied.length !== credential.length || !timingSafeEqual(supplied, credential)) { res.writeHead(401).end('Unauthorized'); return; }
    if (url.pathname === '/edited') {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }).end(); return; }
      if (!write) { res.writeHead(403).end('Writing is off'); return; }
      let body;
      try { body = await readJson(req, EDITED.maxTotal * 2 + 65536); } catch (e) { res.writeHead(e.status || 400).end('Bad request'); return; }
      try {
        const r = await writeEdited(directory, body && body.path, body && body.files);
        const text = JSON.stringify(r.error ? { error: r.error } : { ok: true, written: r.written });
        res.writeHead(r.status || 200, { 'Content-Type': 'application/json; charset=utf-8' }).end(text);
      } catch { if (!res.headersSent) res.writeHead(500).end('Write failed'); }
      return;
    }
    if (url.pathname === '/upload') {
      if (req.method !== 'PUT') { res.writeHead(405, { Allow: 'PUT' }).end(); return; }
      if (!write) { res.writeHead(403).end('Writing is off'); return; }
      let bytes;
      try { bytes = await readBytes(req, UPLOAD.maxBytes); } catch (e) { res.writeHead(e.status || 400).end('Bad request'); return; }
      try {
        const r = await writeHtmlFile(directory, url.searchParams.get('path'), url.searchParams.get('file'), bytes);
        if (!r.error) cached = null; // 새 책이 모듈 목록에 바로 보이게
        const text = JSON.stringify(r.error ? { error: r.error } : { ok: true, file: r.file });
        res.writeHead(r.status || 200, { 'Content-Type': 'application/json; charset=utf-8' }).end(text);
      } catch { if (!res.headersSent) res.writeHead(500).end('Write failed'); }
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return; }
    try {
      if (url.pathname === '/modules') {
        const body = JSON.stringify(await modules());
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
        res.end(req.method === 'HEAD' ? undefined : body);
        return;
      }
      if (url.pathname === '/file') {
        const hit = await resolvePath(directory, url.searchParams.get('path'));
        if (!hit) { res.writeHead(404).end('Not found'); return; }
        res.writeHead(200, {
          'Content-Type': TYPES[extname(hit.name).toLowerCase()] || 'application/octet-stream',
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(hit.name)}`,
          'Content-Length': hit.size,
        });
        if (req.method === 'HEAD') { res.end(); return; }
        createReadStream(hit.file).on('error', () => res.destroy()).pipe(res);
        return;
      }
      if (url.pathname === '/source/list') {
        const dir = await resolveSourceDir(directory, url.searchParams.get('path'), url.searchParams.get('dir') === 'html' ? 'html' : 'source');
        if (!dir) { res.writeHead(404).end('Not found'); return; }
        const body = JSON.stringify({ files: await listSource(dir) });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
        res.end(req.method === 'HEAD' ? undefined : body);
        return;
      }
      if (url.pathname === '/source/file') {
        const hit = await resolveSourceFile(directory, url.searchParams.get('path'), url.searchParams.get('file'), url.searchParams.get('dir') === 'html' ? 'html' : 'source');
        if (!hit) { res.writeHead(404).end('Not found'); return; }
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(hit.name)}`,
          'Content-Length': hit.size,
        });
        if (req.method === 'HEAD') { res.end(); return; }
        createReadStream(hit.file).on('error', () => res.destroy()).pipe(res);
        return;
      }
      if (url.pathname === '/updates/latest') {
        const platform = url.searchParams.get('platform');
        if (!PLATFORMS[platform]) { res.writeHead(400).end('Bad platform'); return; }
        const body = JSON.stringify({ installer: await latestInstaller(directory, platform) });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
        res.end(req.method === 'HEAD' ? undefined : body);
        return;
      }
      if (url.pathname === '/updates/file') {
        const hit = await resolveInstaller(directory, url.searchParams.get('version'), url.searchParams.get('name'));
        if (!hit) { res.writeHead(404).end('Not found'); return; }
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${hit.name}"`,
          'Content-Length': hit.size,
        });
        if (req.method === 'HEAD') { res.end(); return; }
        createReadStream(hit.file).on('error', () => res.destroy()).pipe(res);
        return;
      }
      res.writeHead(404).end('Not found');
    } catch {
      if (!res.headersSent) res.writeHead(500).end('Library error'); else res.destroy();
    }
  });
  server.requestTimeout = 120000;
  server.headersTimeout = 15000;
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createLibraryServer({ directory: process.env.LIBRARY_DIR || '/library', token: process.env.SOURCEBOOK_LIBRARY_TOKEN, write: process.env.LIBRARY_WRITE === '1' })
    .listen(Number(process.env.PORT || 8080), '0.0.0.0', () => console.log('sourcebook library on :8080'));
}
