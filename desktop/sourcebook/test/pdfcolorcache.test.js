'use strict';
// 원고 없는 완성본: 색 입힌 PDF 사본을 두고 다시 쓰기 — lib/pdfcolorcache.js
// 일꾼(run)은 가짜로 바꿔, 몇 번 불렸는지·무엇을 읽었는지만 본다
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createColorCache } = require('../src/lib/pdfcolorcache');

const DESIGN = { id: 'plum', name: '자두', colors: { main: '#6B2E4F', accent: '#2F7A5B', ink: '#2B2320', paper: '#FBF7F0' } };
const OTHER = { id: 'sea', name: '바다', colors: { main: '#1D4E6B', accent: '#C2762B', ink: '#1F2328', paper: '#F7F8FA' } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wolko-colorcache-'));
  // 받은 PDF 는 받을 때마다 새 폴더에 놓인다 (main.js fetchFinishedPdf)
  const download = (stamp, bytes = '%PDF-1.7 시험') => {
    const dir = path.join(base, 'dl', stamp);
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, '나의 이야기 - 학생용.pdf');
    fs.writeFileSync(f, bytes);
    return f;
  };
  const root = path.join(base, 'color');
  const calls = [];
  let live = 0, peak = 0;
  const opts = { changed: true, delay: 20, before: null };
  const run = async (data) => {
    calls.push(data);
    live++; peak = Math.max(peak, live);
    try {
      if (opts.before) await opts.before(data);
      await sleep(opts.delay);
      const bytes = fs.readFileSync(data.inFile); // 일꾼은 옮겨 둔 원본을 읽는다
      if (data.job === 'palette') return { palette: { main: { r: 15, g: 76, b: 92 }, accent: null, ink: null } };
      if (!opts.changed) return { changed: false };
      fs.writeFileSync(data.outFile, Buffer.concat([bytes, Buffer.from(` ${data.design.id}`)]));
      return { changed: true };
    } finally { live--; }
  };
  return { base, root, download, calls, run, opts, peak: () => peak, done: () => fs.rmSync(base, { recursive: true, force: true }) };
}

test('한 번 만든 색 사본은 PDF 를 다시 받아도(새 폴더) 그대로 다시 쓴다', async () => {
  const s = setup();
  try {
    const cache = createColorCache({ run: s.run });
    const a = await cache.colored(s.download('1'), s.root, DESIGN);
    assert.equal(a.changed, true);
    assert.ok(a.file.startsWith(s.root + path.sep), '사본은 받은 PDF 옆이 아니라 색 사본 폴더에');
    assert.equal(path.basename(a.file), '나의 이야기 - 학생용.pdf', '받기 할 때 원래 이름을 쓴다');
    fs.rmSync(path.join(s.base, 'dl', '1'), { recursive: true }); // 다음에 받으면 옛 폴더는 지워진다
    const b = await cache.colored(s.download('2'), s.root, DESIGN);
    assert.equal(b.file, a.file);
    assert.equal(s.calls.length, 1, '일꾼은 한 번만');
    assert.match(fs.readFileSync(b.file, 'utf8'), / plum$/);
  } finally { s.done(); }
});

test('보기와 받기가 겹쳐도 같은 사본은 한 번만 만든다', async () => {
  const s = setup();
  try {
    const cache = createColorCache({ run: s.run });
    const f = s.download('1');
    const [a, b] = await Promise.all([cache.colored(f, s.root, DESIGN), cache.colored(f, s.root, DESIGN)]);
    assert.equal(a.file, b.file);
    assert.equal(s.calls.length, 1);
  } finally { s.done(); }
});

test('색을 바꾸는 중에 받은 PDF 폴더가 지워져도 일은 끝난다', async () => {
  const s = setup();
  try {
    const cache = createColorCache({ run: s.run });
    const f = s.download('1');
    s.opts.before = async () => { fs.rmSync(path.dirname(f), { recursive: true, force: true }); };
    const r = await cache.colored(f, s.root, DESIGN);
    assert.equal(r.changed, true);
    assert.ok(fs.existsSync(r.file));
    assert.ok(s.calls[0].inFile.startsWith(s.root + path.sep), '일꾼은 옮겨 둔 원본을 읽는다');
  } finally { s.done(); }
});

test('바꿀 브랜드 색이 없으면 표시를 남겨 다음엔 일꾼을 부르지 않는다', async () => {
  const s = setup();
  try {
    const cache = createColorCache({ run: s.run });
    s.opts.changed = false;
    const f = s.download('1');
    const a = await cache.colored(f, s.root, DESIGN);
    assert.deepEqual(a, { file: f, changed: false }, '원래 파일을 그대로');
    const b = await cache.colored(f, s.root, DESIGN);
    assert.deepEqual(b, { file: f, changed: false });
    assert.equal(s.calls.length, 1);
  } finally { s.done(); }
});

test('디자인이나 책 전체 틀 색이 다르면 따로 만들고, 일꾼은 한꺼번에 둘까지', async () => {
  const s = setup();
  try {
    const cache = createColorCache({ run: s.run, maxJobs: 2 });
    const f = s.download('1');
    const pal = { main: { r: 1, g: 2, b: 3 } };
    const rs = await Promise.all([
      cache.colored(f, s.root, DESIGN),
      cache.colored(f, s.root, OTHER),
      cache.colored(f, s.root, DESIGN, pal),
    ]);
    assert.equal(new Set(rs.map(r => r.file)).size, 3);
    assert.equal(s.calls.length, 3);
    assert.equal(s.peak(), 2);
    assert.deepEqual(s.calls.find(c => c.palette).palette, pal, '책 전체 틀 색을 일꾼에게 넘긴다');
  } finally { s.done(); }
});

test('틀 색은 PDF 내용마다 한 번만 읽고, 실패하면 다음에 다시 읽는다', async () => {
  const s = setup();
  try {
    const cache = createColorCache({ run: s.run });
    const f = s.download('1');
    const p1 = await cache.palette(f, s.root);
    const p2 = await cache.palette(s.download('2'), s.root);
    assert.deepEqual(p1, p2);
    assert.equal(s.calls.length, 1);
    const g = s.download('3', '%PDF-1.7 다른 판');
    s.opts.before = async () => { throw new Error('일꾼 멈춤'); };
    await assert.rejects(cache.palette(g, s.root), /일꾼 멈춤/);
    s.opts.before = null;
    assert.ok(await cache.palette(g, s.root));
    assert.equal(s.calls.length, 3);
  } finally { s.done(); }
});

test('NAS 판이 바뀌면 옛 판의 사본 폴더는 지우고 최근 것은 남긴다', async () => {
  const s = setup();
  try {
    const cache = createColorCache({ run: s.run, keepSources: 1 });
    const a = await cache.colored(s.download('1', '%PDF 첫 판'), s.root, DESIGN);
    await sleep(15);
    const b = await cache.colored(s.download('2', '%PDF 둘째 판'), s.root, DESIGN);
    await sleep(50); // 지우기는 뒤에서 한다
    assert.equal(fs.existsSync(a.file), false, '옛 판 사본은 지운다');
    assert.equal(fs.existsSync(b.file), true);
  } finally { s.done(); }
});
