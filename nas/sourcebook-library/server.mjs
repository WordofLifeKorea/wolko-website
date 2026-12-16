/**
 * 월코 소스북 모듈 서비스 (NAS) — NAS 의 Translations 폴더를 읽기 전용으로 홈페이지 서버에 보여 준다.
 * 홈페이지 서버(/api/sourcebook/modules)만 토큰으로 부르고, 프로그램은 포탈 로그인으로 홈페이지 서버를 거쳐 본다.
 *
 *   GET /modules            → { modules: [{ name, path, file, files: [{ path, name, size, mtime }], bytes, mtime }], scannedAt }
 *   GET /file?path=<경로>    → 파일 내용 (경로는 Translations 아래, 모듈 폴더부터 / 로 잇는다)
 *   GET /health             → 폴더를 읽을 수 있으면 200 ok (토큰 없이, 내용은 보여 주지 않는다)
 * /health 말고는 모두 Authorization: Bearer <SOURCEBOOK_LIBRARY_TOKEN> 이 있어야 한다.
 *
 * 보여 주는 것: 맨 위 폴더(모듈 하나)와 맨 위의 낱개 파일 중 PDF·Word(.docx)·.md·.txt.
 * 빼는 것: 숨김(.)·_로 시작하는 이름, 「월코 소스북 설치파일」, source·에셋·fonts 같은 작업 폴더, Word 잠금 파일(~$).
 * 쓰기는 없다. 폴더는 컨테이너에 읽기 전용으로 붙인다 (compose.yaml, docs/sourcebook-library-nas.md).
 */
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, stat, lstat, realpath } from 'node:fs/promises';
import { join, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const RULES = {
  exts: ['.pdf', '.docx', '.md', '.txt'],
  skipDirs: ['source', 'src', '에셋', 'assets', 'fonts', 'tools', 'bib', 'node_modules'],
  setupFolder: '월코 소스북 설치파일',
  maxDepth: 4,    // 모듈 폴더 아래로 몇 층까지
  maxFiles: 500,  // 모듈 하나에 보여 줄 파일 수
};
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

async function walk(abs, rel, depth, files) {
  let entries;
  try { entries = await readdir(abs, { withFileTypes: true }); } catch { return; }
  for (const e of entries.sort(byName)) {
    if (files.length >= RULES.maxFiles) return;
    const name = nfc(e.name);
    const path = `${rel}/${name}`;
    if (e.isDirectory()) {
      if (depth < RULES.maxDepth && okDirName(name)) await walk(join(abs, e.name), path, depth + 1, files);
      continue;
    }
    if (!e.isFile() || !okFileName(name)) continue;
    let st;
    try { st = await stat(join(abs, e.name)); } catch { continue; }
    if (st.size > 0) files.push({ path, name, size: st.size, mtime: st.mtime.toISOString() });
  }
}

const summed = (m) => ({ ...m, bytes: m.files.reduce((n, f) => n + f.size, 0), mtime: m.files.reduce((t, f) => (f.mtime > t ? f.mtime : t), '') });

/** Translations 폴더를 읽어 모듈 목록을 만든다 (파일이 하나도 없는 폴더는 뺀다) */
export async function scanLibrary(root) {
  const modules = [];
  for (const e of (await readdir(root, { withFileTypes: true })).sort(byName)) {
    const name = nfc(e.name);
    if (e.isDirectory()) {
      if (!okDirName(name)) continue;
      const files = [];
      await walk(join(root, e.name), name, 1, files);
      if (files.length) modules.push(summed({ name, path: name, file: false, files }));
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

export function createLibraryServer({ directory, token, cacheMs = 30000 }) {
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
  createLibraryServer({ directory: process.env.LIBRARY_DIR || '/library', token: process.env.SOURCEBOOK_LIBRARY_TOKEN })
    .listen(Number(process.env.PORT || 8080), '0.0.0.0', () => console.log('sourcebook library on :8080'));
}
