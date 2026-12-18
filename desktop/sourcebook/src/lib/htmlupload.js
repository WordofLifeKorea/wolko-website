'use strict';
/**
 * HTML 책 올리기 — 이 컴퓨터의 HTML 책 폴더(WOLKO 책 HTML 규약)를 홈페이지를 거쳐 NAS 책 폴더의 html/ 에 올릴 때 쓰는 도우미.
 * (사용자 결정 2026-12-18: 작업물을 NAS 에 직접 붙여 올리지 않고 홈페이지를 거쳐. 홈페이지·NAS 서비스가 같은 규칙으로 다시 확인한다)
 */
const fs = require('fs');
const path = require('path');

const UPLOAD_EXT = /\.(html?|css|json|svg|png|jpe?g|webp|gif|otf|ttf|woff2?)$/i;
const UPLOAD_SUBDIRS = ['images', 'fonts'];
const UPLOAD_MAX = 25 * 1024 * 1024;
/**
 * html 폴더 안 올릴 파일 { files: [{ name: 'images/a.png', abs, size }], skipped: ['img/x.png', …] }
 * book.json 은 맨 뒤 — 다 올라간 뒤에야 책으로 보이게. 규칙에 안 맞아 올리지 않는 파일(다른 폴더·더 깊은 폴더·쓸 수 없는 이름)은 skipped 에
 * (숨김 파일 .DS_Store 같은 것은 알리지 않는다)
 */
function htmlUploadFiles(dir) {
  const files = [], skipped = [];
  const okName = (n) => n.length <= 200 && !n.startsWith('_') && !/[\\\x00-\x1f:*?"<>|]/.test(n) && UPLOAD_EXT.test(n);
  function walk(abs, rel, depth) {
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      const n = e.name.normalize('NFC');
      if (n.startsWith('.')) continue;
      const name = rel ? `${rel}/${n}` : n;
      if (e.isDirectory()) {
        if (depth < 3) walk(path.join(abs, e.name), name, depth + 1);
        continue;
      }
      if (!e.isFile()) continue;
      const okDir = !rel || UPLOAD_SUBDIRS.includes(rel);
      if (okDir && okName(n)) files.push({ name, abs: path.join(abs, e.name) });
      else skipped.push(name);
    }
  }
  walk(dir, '', 0);
  for (const f of files) f.size = fs.statSync(f.abs).size;
  files.sort((a, b) => (a.name === 'book.json') - (b.name === 'book.json') || a.name.localeCompare(b.name));
  return { files, skipped: skipped.sort() };
}
/** 올릴 NAS 책 폴더 (Translations 아래, 모듈/책). 이상하면 null */
function cleanDest(value) {
  const s = String(value || '').normalize('NFC').trim().replace(/^\/+|\/+$/g, '').replace(/\/{2,}/g, '/');
  const parts = s.split('/').map(x => x.trim());
  if (!s || parts.length > 4 || parts.some(p => !p || p === '.' || p === '..' || p.startsWith('.') || p.startsWith('_') || /[\\\x00-\x1f:*?"<>|]/.test(p))) return null;
  if (parts.some(p => ['html', 'source', 'src', 'fonts', 'bib', '앱 수정본', '월코 소스북 설치파일'].includes(p.toLowerCase()))) return null;
  return parts.join('/');
}
/** 고른 폴더가 NAS 의 Translations 안이면 그 아래 경로를, 아니면 「모듈/책 제목」을 권한다 */
// 앱이 보는 NAS 폴더 (Translations/앱용 HTML 책/<책>/html). 사용자 결정 2026-12-19
const HTML_ROOT = '앱용 HTML 책';
function suggestDest(bookDir, book) {
  const segs = bookDir.split(/[\\/]+/).filter(Boolean).map(x => x.normalize('NFC'));
  const at = segs.lastIndexOf(HTML_ROOT);
  if (at >= 0 && segs.length > at + 1) { const d = cleanDest(segs.slice(at).join('/')); if (d) return d; }
  if (at >= 0 && at === segs.length - 1) return cleanDest(`${HTML_ROOT}/${String(book.title || '').replace(/[\\/:*?"<>|]/g, ' ').trim()}`) || '';
  // NAS Translations 안의 다른 폴더나 이 컴퓨터의 폴더면: 앱용 HTML 책/<책 폴더 이름 또는 제목>
  const inNas = segs.includes('Translations');
  const name = String((inNas && segs[segs.length - 1]) || book.title || path.basename(bookDir)).replace(/[\\/:*?"<>|]/g, ' ').trim();
  return cleanDest(`${HTML_ROOT}/${name}`) || '';
}

module.exports = { htmlUploadFiles, cleanDest, suggestDest, UPLOAD_MAX };
