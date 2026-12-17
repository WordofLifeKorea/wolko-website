/**
 * 원고 없는 완성본: 디자인 색을 입힌 PDF 사본을 이 컴퓨터에 두고 다시 쓴다 (main.js 가 쓴다, 색 바꾸기는 lib/pdfrecolor.js).
 *
 * 받은 PDF 는 받을 때마다 새 폴더에 놓이고 옛 폴더는 지워지므로(main.js fetchFinishedPdf), 그 옆에 두면 사본을 다시 쓰지 못하고
 * 색을 바꾸는 중에 읽던 파일이 지워질 수 있다. 그래서 PDF 내용의 해시로 따로 둔다:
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

/**
 * @param {{ run: (data: object) => Promise<object>, maxJobs?: number, keepSources?: number, keepTags?: number }} opts
 *   run: 일꾼에게 일을 맡기는 함수 (main.js pdfJob — { job:'recolor', inFile, outFile, design, palette } · { job:'palette', inFile })
 */
function createColorCache({ run, maxJobs = 2, keepSources = 2, keepTags = 8 }) {
  const jobs = new Map(); // 만들 파일 → 진행 중인 일 (보기와 받기가 겹쳐도 한 번만)
  const busy = new Set(); // 일이 도는 원본 해시 폴더 (지우지 않는다)
  const palettes = new Map(); // 원본 해시 → 틀 색 (오래된 것부터 버림)
  // 한꺼번에 도는 일꾼 수를 묶는다 (큰 인쇄용 PDF 는 일꾼 하나가 메모리를 많이 쓴다)
  let running = 0;
  const waiting = [];
  const limited = async (fn) => {
    if (running >= maxJobs) await new Promise((res) => waiting.push(res));
    running++;
    try { return await fn(); } finally { running--; const next = waiting.shift(); if (next) next(); }
  };

  /** 받은 PDF 를 원본 해시 폴더로 옮겨 둔다 → { hash, dir, src } */
  function prepare(file, root) {
    const bytes = fs.readFileSync(file);
    const hash = sha1(bytes).slice(0, 16);
    const dir = path.join(root, hash);
    const src = path.join(dir, 'source.pdf');
    if (!fs.existsSync(src)) {
      fs.mkdirSync(dir, { recursive: true });
      const part = `${src}.${process.pid}.${Date.now()}.part`;
      fs.writeFileSync(part, bytes);
      fs.renameSync(part, src);
    }
    try { const now = new Date(); fs.utimesSync(dir, now, now); } catch { /* 표시만 못 함 */ }
    prune(root, dir);
    return { hash, dir, src };
  }
  /** 오래된 원본 해시 폴더·디자인 폴더를 지운다 (돌고 있는 일 것과 막 쓴 것은 남긴다) */
  function prune(root, keep) {
    const byAge = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => ({ p: path.join(d, e.name), t: fs.statSync(path.join(d, e.name)).mtimeMs })).sort((a, b) => b.t - a.t); } catch { return []; } };
    for (const [i, x] of byAge(root).entries()) {
      if (i < keepSources || x.p === keep || busy.has(x.p)) continue;
      fs.rm(x.p, { recursive: true, force: true }, () => {});
    }
    for (const [i, x] of byAge(keep).entries()) {
      if (i < keepTags || [...jobs.keys()].some(k => k.startsWith(x.p + path.sep))) continue;
      fs.rm(x.p, { recursive: true, force: true }, () => {});
    }
  }
  const hold = async (dir, fn) => { busy.add(dir); try { return await fn(); } finally { busy.delete(dir); } };

  /** 이 PDF 의 틀 색 { main, accent, ink } (rgb) */
  async function palette(file, root) {
    const { hash, dir, src } = prepare(file, root);
    if (!palettes.has(hash)) {
      palettes.set(hash, hold(dir, () => limited(() => run({ job: 'palette', inFile: src }))).then(r => r.palette));
      if (palettes.size > 40) palettes.delete(palettes.keys().next().value);
    }
    return palettes.get(hash).catch((e) => { palettes.delete(hash); throw e; });
  }

  /**
   * 디자인 색을 입힌 사본 { file, changed } — 바꿀 브랜드 색을 못 찾으면 { file: 원래 파일, changed: false }
   * @param {string} file  받아 둔 PDF
   * @param {string} root  이 책 파일의 색 사본 폴더
   * @param {object} design  걸러 둔 디자인 (normalizeDesign)
   * @param {object} [bookPalette]  책 전체에 쓸 틀 색 (판마다 같은 색으로 바뀌게)
   */
  async function colored(file, root, design, bookPalette) {
    const { dir, src } = prepare(file, root);
    const tag = sha1(JSON.stringify([RECOLOR_VERSION, design.colors, bookPalette || null])).slice(0, 12);
    const tagDir = path.join(dir, tag);
    const out = path.join(tagDir, path.basename(file));
    const none = path.join(tagDir, '.no-brand-colors');
    if (fs.existsSync(out)) return { file: out, changed: true };
    if (fs.existsSync(none)) return { file, changed: false };
    if (!jobs.has(out)) {
      const job = hold(dir, () => limited(async () => {
        fs.mkdirSync(tagDir, { recursive: true });
        const r = await run({ job: 'recolor', inFile: src, outFile: out, design, palette: bookPalette || undefined });
        if (!r.changed) { fs.writeFileSync(none, ''); return { file: null, changed: false }; }
        return { file: out, changed: true };
      })).finally(() => jobs.delete(out));
      jobs.set(out, job);
    }
    const r = await jobs.get(out);
    return r.changed ? r : { file, changed: false };
  }

  return { colored, palette, prepare };
}

module.exports = { createColorCache, RECOLOR_VERSION };
