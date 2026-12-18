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
/** html 폴더 안 올릴 파일 [{ name: 'images/a.png', abs, size }] (book.json 은 맨 뒤 — 다 올라간 뒤에야 책으로 보이게) */
function htmlUploadFiles(dir) {
  const out = [];
  const okName = (n) => n && !n.startsWith('.') && !n.startsWith('_') && UPLOAD_EXT.test(n);
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const n = e.name.normalize('NFC');
    if (e.isFile() && okName(n)) out.push({ name: n, abs: path.join(dir, e.name) });
    else if (e.isDirectory() && UPLOAD_SUBDIRS.includes(n)) {
      for (const f of fs.readdirSync(path.join(dir, e.name), { withFileTypes: true })) {
        const fn = f.name.normalize('NFC');
        if (f.isFile() && okName(fn)) out.push({ name: `${n}/${fn}`, abs: path.join(dir, e.name, f.name) });
      }
    }
  }
  for (const f of out) f.size = fs.statSync(f.abs).size;
  return out.sort((a, b) => (a.name === 'book.json') - (b.name === 'book.json') || a.name.localeCompare(b.name));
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
function suggestDest(bookDir, book) {
  const segs = bookDir.split(/[\\/]+/).map(x => x.normalize('NFC'));
  const at = segs.lastIndexOf('Translations');
  if (at >= 0 && segs.length > at + 1) { const d = cleanDest(segs.slice(at + 1).join('/')); if (d) return d; }
  const title = String(book.title || path.basename(bookDir)).replace(/[\\/:*?"<>|]/g, ' ').trim();
  return cleanDest(book.module ? `${book.module}/${title}` : title) || '';
}

module.exports = { htmlUploadFiles, cleanDest, suggestDest, UPLOAD_MAX };
