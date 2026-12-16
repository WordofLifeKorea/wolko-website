/**
 * 월코 소스북 업데이트 서버 — NAS 의 ./releases 폴더를 읽기 전용으로 내보낸다.
 * 프로그램(electron-updater, generic)이 latest.yml / latest-mac.yml 을 읽고 새 설치 파일을 받아 간다.
 * 내려받기만 된다: GET/HEAD, 정해진 확장자, 하위 폴더 없음. 업로드는 NAS 파일 공유로 폴더에 복사한다.
 */
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join, extname } from 'node:path';

const TYPES = { '.yml': 'text/yaml; charset=utf-8', '.yaml': 'text/yaml; charset=utf-8', '.exe': 'application/octet-stream', '.dmg': 'application/x-apple-diskimage', '.zip': 'application/zip', '.blockmap': 'application/octet-stream' };
const NAME = /^[A-Za-z0-9._-]{1,200}$/;

export function createUpdateServer({ directory }) {
  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
    let name;
    try { name = decodeURIComponent(new URL(req.url, 'http://x').pathname.replace(/^\/+/, '')); } catch { res.writeHead(400); return res.end(); }
    if (name === '' || name === 'health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
    const ext = extname(name).toLowerCase();
    if (!NAME.test(name) || name.startsWith('.') || !TYPES[ext]) { res.writeHead(404); return res.end(); }
    const file = join(directory, name);
    let info;
    try { info = await stat(file); } catch { res.writeHead(404); return res.end(); }
    if (!info.isFile()) { res.writeHead(404); return res.end(); }
    const headers = { 'Content-Type': TYPES[ext], 'Cache-Control': ext === '.yml' || ext === '.yaml' ? 'no-cache' : 'public, max-age=86400', 'Accept-Ranges': 'bytes' };
    // 차등 업데이트(blockmap)는 Range 요청을 쓴다
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      let start = m[1] ? +m[1] : info.size - +m[2];
      let end = m[1] && m[2] ? +m[2] : info.size - 1;
      if (start < 0) start = 0;
      if (start > end || end >= info.size) { res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }); return res.end(); }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${info.size}`, 'Content-Length': end - start + 1 });
      if (req.method === 'HEAD') return res.end();
      return createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
    }
    res.writeHead(200, { ...headers, 'Content-Length': info.size });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  createUpdateServer({ directory: process.env.RELEASES_DIR || '/releases' }).listen(8080, () => console.log('sourcebook updates on :8080'));
}
