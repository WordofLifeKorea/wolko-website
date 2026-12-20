/**
 * 월코 소스북 NAS 모듈 — NAS 의 Translations 폴더(모듈마다 폴더 하나)를 프로그램 책장에 보여 준다.
 * NAS 에서는 읽기 전용 모듈 서비스(nas/sourcebook-library, docs/sourcebook-library-nas.md)가 폴더를 읽고,
 * 홈페이지 서버는 그 서비스를 비밀 토큰으로 불러 포탈에 로그인한 프로그램에 전한다. 토큰은 서버에만 둔다.
 * 설정: Cloudflare Pages 비밀값 SOURCEBOOK_LIBRARY_URL(https 주소) · SOURCEBOOK_LIBRARY_TOKEN. 없으면 「아직 연결 안 됨」.
 */
export const LIBRARY_EXT_RE = /\.(pdf|docx|md|txt)$/i;

/** 설정. 둘 다 없으면 null, 잘못됐으면 throw */
export function libraryConfig(env) {
  if (!env.SOURCEBOOK_LIBRARY_URL && !env.SOURCEBOOK_LIBRARY_TOKEN) return null;
  const url = new URL(env.SOURCEBOOK_LIBRARY_URL);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash
    || !env.SOURCEBOOK_LIBRARY_TOKEN || env.SOURCEBOOK_LIBRARY_TOKEN.length < 32) throw new Error('Invalid sourcebook library configuration');
  return { origin: url.origin, token: env.SOURCEBOOK_LIBRARY_TOKEN };
}

/** 프로그램이 달라고 한 파일 경로 (Translations 아래, / 로 잇는다). 이상하면 null — NAS 서비스가 한 번 더 확인한다 */
export function cleanLibraryPath(value) {
  const s = String(value ?? '').normalize('NFC');
  if (!s || s.length > 1000 || /[\\\x00-\x1f]/.test(s) || !LIBRARY_EXT_RE.test(s)) return null;
  if (s.split('/').some(p => !p || p === '.' || p === '..' || p.startsWith('.'))) return null;
  return s;
}

/** 책 폴더 경로 (Translations 아래, 원고 source/ 가 있는 폴더). 이상하면 null */
export function cleanFolderPath(value) {
  const s = String(value ?? '').normalize('NFC');
  if (!s || s.length > 1000 || /[\\\x00-\x1f]/.test(s)) return null;
  if (s.split('/').some(p => !p || p === '.' || p === '..' || p.startsWith('.') || p.startsWith('_'))) return null;
  return s;
}
/** source/ 안 파일 경로 (bib/43_20.html, fonts/Pretendard-Bold.otf …). 이상하면 null */
export const SOURCE_EXT_RE = /\.(py|txt|md|json|html?|css|svg|png|jpe?g|otf|ttf|woff2?)$/i;
export function cleanSourceFile(value) {
  const s = String(value ?? '').normalize('NFC');
  if (!s || s.length > 500 || /[\\\x00-\x1f]/.test(s) || !SOURCE_EXT_RE.test(s)) return null;
  const parts = s.split('/');
  if (parts.length > 3 || parts.some(p => !p || p === '.' || p === '..' || p.startsWith('.'))) return null;
  return s;
}

/** 앱 수정본에 쓸 파일 이름 (「고친 곳.md」, 「source/content.py」). 이상하면 null — NAS 서비스가 한 번 더 확인한다 */
export const EDITED_EXT_RE = /\.(py|json|md|txt)$/i;
export function cleanEditedName(value) {
  const s = String(value ?? '').normalize('NFC');
  if (!s || s.length > 200 || /[\\\x00-\x1f:*?"<>|]/.test(s) || !EDITED_EXT_RE.test(s)) return null;
  const parts = s.split('/');
  if (parts.length > 2 || parts.some(p => !p || p === '.' || p === '..' || p.startsWith('.'))) return null;
  if (parts.length === 2 && parts[0] !== 'source') return null;
  return s;
}

/** HTML 책 올리기: 책 폴더 html/ 안 파일 이름 (book.json, 판.html, style.css, images/·fonts/ 한 층). 이상하면 null — NAS 서비스가 한 번 더 확인한다 */
export const UPLOAD_EXT_RE = /\.(html?|css|json|svg|png|jpe?g|webp|gif|otf|ttf|woff2?)$/i;
export const UPLOAD_MAX_BYTES = 25 * 1024 * 1024;
export function cleanUploadName(value) {
  const s = String(value ?? '').normalize('NFC');
  if (!s || s.length > 200 || /[\\\x00-\x1f:*?"<>|]/.test(s) || !UPLOAD_EXT_RE.test(s)) return null;
  const parts = s.split('/');
  if (parts.length > 2 || parts.some(p => !p || p === '.' || p === '..' || p.startsWith('.') || p.startsWith('_'))) return null;
  if (parts.length === 2 && !['images', 'fonts'].includes(parts[0])) return null;
  return s;
}

const str = (v, n = 300) => String(v ?? '').normalize('NFC').slice(0, n);
const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : 0);

/** NAS 서비스가 준 목록에서 쓸 값만 남긴다 */
export function cleanModules(data) {
  const modules = [];
  for (const m of Array.isArray(data?.modules) ? data.modules : []) {
    if (!m || typeof m !== 'object' || !str(m.name) || !str(m.path)) continue;
    const files = (Array.isArray(m.files) ? m.files : [])
      .filter(f => f && cleanLibraryPath(f.path))
      .map(f => ({ path: cleanLibraryPath(f.path), name: str(f.name, 200), size: num(f.size), mtime: str(f.mtime, 40) }));
    const sources = (Array.isArray(m.sources) ? m.sources : []).map(cleanFolderPath).filter(Boolean).slice(0, 50);
    // 「앱용 HTML 책」은 책이 많을 수 있다 (한 권이 한 모듈이 된다)
    const books = (Array.isArray(m.books) ? m.books : []).map(cleanFolderPath).filter(Boolean).slice(0, 500);
    if (!files.length && !books.length) continue;
    modules.push({ name: str(m.name, 200), path: str(m.path, 500), file: !!m.file, files, sources, books, bytes: num(m.bytes), mtime: str(m.mtime, 40) });
  }
  return { modules: appModules(modules), scannedAt: str(data?.scannedAt, 40) };
}

/**
 * 앱에 보이는 모듈 (사용자 결정 2026-12-19: 앱에서는 PDF 를 띄우지 않는다. PDF 는 「확인용 PDF 책」 폴더에서 눈으로만 확인한다).
 * Translations 에 「앱용 HTML 책」 폴더가 있으면 그 안의 HTML 책만 한 권씩 모듈로 보인다 (다른 폴더는 앱에 보이지 않는다).
 * 그 폴더가 없는 NAS 에서도 PDF 는 목록에서 뺀다. NAS 의 파일은 그대로 둔다
 */
export const HTML_ROOT = '앱용 HTML 책';
const isPdf = (p) => /\.pdf$/i.test(p);
export function appModules(modules) {
  const root = modules.find(m => !m.file && m.path.normalize('NFC') === HTML_ROOT);
  if (root) {
    return root.books.filter(b => b.includes('/'))
      .map(b => ({ name: b.split('/').slice(1).join(' / '), path: b, file: false, files: [], sources: [], books: [b], bytes: 0, mtime: root.mtime }));
  }
  return modules
    .map(m => ({ ...m, files: m.files.filter(f => !isPdf(f.path)) }))
    .filter(m => !isPdf(m.path) && (m.files.length || m.books.length));
}

/**
 * NAS 모듈 서비스에 묻는다 (토큰은 여기서만 붙는다). timeout 은 몸통을 다 받을 때까지 걸리므로
 * 파일 받기는 넉넉히 준다 (프로그램은 10분까지 기다린다)
 */
/**
 * NAS 서비스를 부른다. timeout 은 보통 몸통까지 다 받는 시간이고, untilHeaders 면 첫 응답(헤더)까지만 잰다 —
 * 수백 MB 설치 파일은 느린 인터넷에서 오래 걸려도 끊지 않는다
 */
export function libraryRequest(config, pathname, { method = 'GET', timeout = 60000, untilHeaders = false, json: payload, bytes } = {}, fetcher = fetch) {
  const init = { method, headers: { Authorization: `Bearer ${config.token}` }, redirect: 'manual' };
  if (payload !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(payload); }
  if (bytes !== undefined) { init.headers['Content-Type'] = 'application/octet-stream'; init.body = bytes; }
  if (!untilHeaders) return fetcher(`${config.origin}${pathname}`, { ...init, signal: AbortSignal.timeout(timeout) });
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new DOMException('NAS 응답이 늦어요.', 'TimeoutError')), timeout);
  return Promise.resolve(fetcher(`${config.origin}${pathname}`, { ...init, signal: ac.signal })).finally(() => clearTimeout(timer));
}

// ── 프로그램 업데이트 (NAS 의 「월코 소스북 설치파일」/<버전>/) ─────────────────────────
// NAS 폴더가 보이지 않는 곳(집, 출장)에서도 「업데이트 확인」이 홈페이지 서버를 거쳐 설치 파일을 받게 한다.
export const UPDATE_PLATFORMS = { win: '.exe', mac: '.dmg', android: '.apk' };
const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const INSTALLER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.(exe|dmg|apk)$/i;
const SHA512_RE = /^[A-Za-z0-9+/]{86}==$/;

/** 받을 설치 파일 (버전·이름 꼴이 맞을 때만). 아니면 null */
export function cleanInstallerRequest(version, name) {
  const v = String(version ?? ''), n = String(name ?? '');
  return VERSION_RE.test(v) && INSTALLER_RE.test(n) ? { version: v, name: n } : null;
}

/** NAS 서비스가 준 설치 파일 정보에서 쓸 값만 남긴다. 이 운영체제 파일이 아니거나 꼴이 이상하면 null */
export function cleanInstaller(data, platform) {
  const i = data?.installer;
  if (!i || typeof i !== 'object' || !cleanInstallerRequest(i.version, i.name)) return null;
  if (!String(i.name).toLowerCase().endsWith(UPDATE_PLATFORMS[platform])) return null;
  return { version: i.version, name: i.name, size: num(i.size), sha512: SHA512_RE.test(String(i.sha512 || '')) ? i.sha512 : '' };
}
