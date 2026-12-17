/**
 * 원고 없는 완성본: 디자인 색을 입힌 PDF 사본을 이 컴퓨터에 두고 다시 쓴다 (main.js 가 쓴다, 색 바꾸기는 lib/pdfrecolor.js).
 *
 * 받은 PDF 는 받을 때마다 새 폴더에 놓이고 옛 폴더는 지워지므로(main.js fetchFinishedPdf), 그 옆에 두면 사본을 다시 쓰지 못하고
 * 색을 바꾸는 중에 읽던 파일이 지워질 수 있다. 그래서 받자마자 PDF 내용의 해시 폴더로 옮겨 두고(prepare), 일은 그것으로 한다:
 *   <root>/<원본 해시>/source.pdf                 받은 PDF 를 옮겨 둔 것 — 일꾼은 이것을 읽는다
 *   <root>/<원본 해시>/<디자인 태그>/<원래 이름>   색 입힌 사본 (보기·받기가 같이 쓴다)
 *   <root>/<원본 해시>/<디자인 태그>/.no-brand-colors   바꿀 브랜드 색을 못 찾은 표시
 * root 는 책 파일마다 하나(finished-cache/<경로 해시>/color). NAS 판이 바뀌면 옛 해시 폴더는 지운다(돌고 있는 일 것은 남김).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/** 색 바꾸는 규칙(lib/pdfrecolor.js)이 바뀌면 올린다 — 받아 둔 색 입힌 사본을 다시 만든다 */
const RECOLOR_VERSION = 2;

const sha1 = (x) => crypto.createHash('sha1').update(x).digest('hex');
/** 큰 PDF 도 창이 멈추지 않게 조금씩 읽어 해시를 낸다 */
const hashFile = (file) => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha1');
  fs.createReadStream(file).on('data', (c) => h.update(c)).on('error', reject).on('end', () => resolve(h.digest('hex')));
});
const touch = (p) => { try { const now = new Date(); fs.utimesSync(p, now, now); } catch { /* 표시만 못 함 */ } };

/**
 * @param {{ run: (data: object) => Promise<object>, maxJobs?: number, keepSources?: number, keepTags?: number }} opts
 *   run: 일꾼에게 일을 맡기는 함수 (main.js pdfJob — { job:'recolor', inFile, outFile, design, palette } · { job:'palette', inFile })
 */
function createColorCache({ run, maxJobs = 2, keepSources = 2, keepTags = 4 }) {
  const jobs = new Map(); // 만들 파일 → 진행 중인 일 (보기와 받기가 겹쳐도 한 번만)
  const busy = new Map(); // 원본 해시 폴더 → 그 폴더로 도는 일 수 (그동안 지우지 않는다)
  const palettes = new Map(); // 원본 해시 → 틀 색 (오래된 것부터 버림)
  const hashes = new Map(); // 받은 파일 → 내용 해시(Promise) (받은 파일은 받을 때마다 새 이름이라 내용이 바뀌지 않는다)
  const preparing = new Map(); // 원본 해시 폴더 → 옮겨 두는 중
  // 한꺼번에 도는 일꾼 수를 묶는다 (큰 인쇄용 PDF 는 일꾼 하나가 메모리를 많이 쓴다)
  let running = 0;
  const waiting = [];
  const limited = async (fn) => {
    if (running >= maxJobs) await new Promise((res) => waiting.push(res));
    running++;
    try { return await fn(); } finally { running--; const next = waiting.shift(); if (next) next(); }
  };
  const hold = async (dir, fn) => {
    busy.set(dir, (busy.get(dir) || 0) + 1);
    try { return await fn(); } finally { const n = busy.get(dir) - 1; if (n > 0) busy.set(dir, n); else busy.delete(dir); }
  };

  /**
   * 받은 PDF 를 원본 해시 폴더로 옮겨 둔다 → { hash, dir, src, name } — 받자마자 부른다 (다음에 받으면 받은 파일은 지워진다)
   */
  async function prepare(file, root) {
    if (!hashes.has(file)) {
      const h = hashFile(file).then(x => x.slice(0, 16));
      hashes.set(file, h);
      h.catch(() => { if (hashes.get(file) === h) hashes.delete(file); });
      if (hashes.size > 100) hashes.delete(hashes.keys().next().value);
    }
    const hash = await hashes.get(file);
    const dir = path.join(root, hash);
    const src = path.join(dir, 'source.pdf');
    await hold(dir, async () => {
      if (!fs.existsSync(src)) {
        if (!preparing.has(dir)) {
          preparing.set(dir, (async () => {
            await fs.promises.mkdir(dir, { recursive: true });
            const part = `${src}.${process.pid}.${Date.now()}.part`;
            await fs.promises.copyFile(file, part);
            await fs.promises.rename(part, src);
          })().finally(() => preparing.delete(dir)));
        }
        await preparing.get(dir);
      }
      touch(dir);
      pruneSources(root, dir);
    });
    return { hash, dir, src, name: path.basename(file) };
  }
  const byAge = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => ({ p: path.join(d, e.name), t: fs.statSync(path.join(d, e.name)).mtimeMs })).sort((a, b) => b.t - a.t); } catch { return []; } };
  /** 오래된 원본 해시 폴더를 지운다 (일이 도는 것과 막 쓴 것은 남긴다) */
  function pruneSources(root, keep) {
    for (const [i, x] of byAge(root).entries()) {
      if (i < keepSources || x.p === keep || busy.has(x.p)) continue;
      fs.rm(x.p, { recursive: true, force: true }, () => {});
    }
  }
  /** 오래 안 쓴 디자인 폴더를 지운다 — 지금 쓰려는 것(keep)과 만드는 중인 것은 남긴다 (keep 은 시각을 새로 한 뒤에 부른다) */
  function pruneTags(dir, keep) {
    for (const [i, x] of byAge(dir).entries()) {
      if (i < keepTags || x.p === keep || [...jobs.keys()].some(k => k.startsWith(x.p + path.sep))) continue;
      fs.rm(x.p, { recursive: true, force: true }, () => {});
    }
  }
  /** 옮겨 둔 원본이 그 사이 지워졌으면 (드묾: 그 사이 NAS 판이 두 번 바뀜) 알기 쉬운 말로 */
  const needSource = (src) => { if (!fs.existsSync(src)) throw new Error('받아 둔 PDF 가 그 사이 바뀌었어요. 다시 열어 주세요.'); };

  /** 이 PDF 의 틀 색 { main, accent, ink } (rgb) — 잠긴 PDF 의 실패는 기억해 두고 다시 돌리지 않는다 */
  function palette(source) {
    const { hash, dir, src } = source;
    if (!palettes.has(hash)) {
      const job = hold(dir, () => limited(async () => { needSource(src); return run({ job: 'palette', inFile: src }); })).then(r => r.palette);
      palettes.set(hash, job);
      job.catch((e) => { if (!(e && e.encrypted) && palettes.get(hash) === job) palettes.delete(hash); });
      if (palettes.size > 40) palettes.delete(palettes.keys().next().value);
    }
    return palettes.get(hash);
  }

  /**
   * 디자인 색을 입힌 사본 { file, changed } — 바꿀 브랜드 색을 못 찾으면 { file: null, changed: false }
   * @param {{ hash, dir, src, name }} source  prepare 가 돌려준 것
   * @param {object} design  걸러 둔 디자인 (normalizeDesign)
   * @param {object} [bookPalette]  책 전체에 쓸 틀 색 (판마다 같은 색으로 바뀌게)
   */
  async function colored(source, design, bookPalette) {
    const { dir, src, name } = source;
    const tag = sha1(JSON.stringify([RECOLOR_VERSION, design.colors, bookPalette || null])).slice(0, 12);
    const tagDir = path.join(dir, tag);
    const out = path.join(tagDir, name);
    const none = path.join(tagDir, '.no-brand-colors');
    // 쓴 디자인 폴더는 시각을 새로 해, 정리할 때 지금 쓰는 디자인이 먼저 지워지지 않게
    if (fs.existsSync(out)) { touch(tagDir); pruneTags(dir, tagDir); return { file: out, changed: true }; }
    if (fs.existsSync(none)) { touch(tagDir); pruneTags(dir, tagDir); return { file: null, changed: false }; }
    if (!jobs.has(out)) {
      const job = hold(dir, () => limited(async () => {
        needSource(src);
        fs.mkdirSync(tagDir, { recursive: true });
        pruneTags(dir, tagDir);
        const r = await run({ job: 'recolor', inFile: src, outFile: out, design, palette: bookPalette || undefined });
        if (!r.changed) { fs.writeFileSync(none, ''); return { file: null, changed: false }; }
        return { file: out, changed: true };
      })).finally(() => jobs.delete(out));
      jobs.set(out, job);
    }
    return jobs.get(out);
  }

  return { colored, palette, prepare };
}

module.exports = { createColorCache, RECOLOR_VERSION };
