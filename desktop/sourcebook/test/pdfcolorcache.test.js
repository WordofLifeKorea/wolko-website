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
// main.js 처럼 받자마자 옮겨 두고(prepare) 그것으로 색을 입힌다
const colorOf = async (cache, file, root, design, pal) => cache.colored(await cache.prepare(file, root), design, pal);
const paletteOf = async (cache, file, root) => cache.palette(await cache.prepare(file, root));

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
    const a = await colorOf(cache, s.download('1'), s.root, DESIGN);
    assert.equal(a.changed, true);
    assert.ok(a.file.startsWith(s.root + path.sep), '사본은 받은 PDF 옆이 아니라 색 사본 폴더에');
    assert.equal(path.basename(a.file), '나의 이야기 - 학생용.pdf', '받기 할 때 원래 이름을 쓴다');
    fs.rmSync(path.join(s.base, 'dl', '1'), { recursive: true }); // 다음에 받으면 옛 폴더는 지워진다
    const b = await colorOf(cache, s.download('2'), s.root, DESIGN);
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
    const [a, b] = await Promise.all([colorOf(cache, f, s.root, DESIGN), colorOf(cache, f, s.root, DESIGN)]);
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
    const r = await colorOf(cache, f, s.root, DESIGN);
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
    const a = await colorOf(cache, f, s.root, DESIGN);
    assert.deepEqual(a, { file: null, changed: false }, '사본 없음 (원래 파일을 쓴다)');
    const b = await colorOf(cache, f, s.root, DESIGN);
    assert.deepEqual(b, { file: null, changed: false });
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
      colorOf(cache, f, s.root, DESIGN),
      colorOf(cache, f, s.root, OTHER),
      colorOf(cache, f, s.root, DESIGN, pal),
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
    const p1 = await paletteOf(cache, f, s.root);
    const p2 = await paletteOf(cache, s.download('2'), s.root);
    assert.deepEqual(p1, p2);
    assert.equal(s.calls.length, 1);
    const g = s.download('3', '%PDF-1.7 다른 판');
    s.opts.before = async () => { throw new Error('일꾼 멈춤'); };
    await assert.rejects(paletteOf(cache, g, s.root), /일꾼 멈춤/);
    s.opts.before = null;
    assert.ok(await paletteOf(cache, g, s.root));
    assert.equal(s.calls.length, 3);
  } finally { s.done(); }
});

test('NAS 판이 바뀌면 옛 판의 사본 폴더는 지우고 최근 것은 남긴다', async () => {
  const s = setup();
  try {
    const cache = createColorCache({ run: s.run, keepSources: 1 });
    const a = await colorOf(cache, s.download('1', '%PDF 첫 판'), s.root, DESIGN);
    await sleep(15);
    const b = await colorOf(cache, s.download('2', '%PDF 둘째 판'), s.root, DESIGN);
    await sleep(50); // 지우기는 뒤에서 한다
    assert.equal(fs.existsSync(a.file), false, '옛 판 사본은 지운다');
    assert.equal(fs.existsSync(b.file), true);
  } finally { s.done(); }
});

test('한 원본으로 일이 둘 돌 때 하나가 끝나도 남은 일의 폴더는 지우지 않는다', async () => {
  const s = setup();
  try {
    const cache = createColorCache({ run: s.run, keepSources: 1 });
    const src = await cache.prepare(s.download('1', '%PDF 첫 판'), s.root);
    s.opts.delay = 5;
    const quick = cache.palette(src);
    let release;
    const gate = new Promise((r) => { release = r; });
    s.opts.before = async (d) => { if (d.job === 'recolor') await gate; };
    const slow = cache.colored(src, DESIGN);
    await quick; // 틀 색 일은 끝났다
    s.opts.before = null;
    await sleep(10);
    await cache.prepare(s.download('2', '%PDF 둘째 판'), s.root); // NAS 판이 두 번 바뀜
    await sleep(10);
    await cache.prepare(s.download('3', '%PDF 셋째 판'), s.root);
    await sleep(30);
    assert.ok(fs.existsSync(src.src), '색 입히는 중인 원본은 남는다');
    release();
    const r = await slow;
    assert.equal(r.changed, true);
  } finally { s.done(); }
});

test('지금 쓰는 디자인 사본은 정리할 때 남는다 (쓸 때마다 시각을 새로)', async () => {
  const s = setup();
  try {
    const cache = createColorCache({ run: s.run, keepTags: 2 });
    const f = s.download('1');
    const a = await colorOf(cache, f, s.root, DESIGN);
    await sleep(15);
    const b = await colorOf(cache, f, s.root, OTHER);
    await sleep(15);
    await colorOf(cache, f, s.root, DESIGN); // 다시 씀
    await sleep(15);
    await colorOf(cache, f, s.root, DESIGN, { main: { r: 1, g: 2, b: 3 } });
    await sleep(15);
    await cache.prepare(f, s.root);
    await sleep(50);
    assert.equal(fs.existsSync(a.file), true, '방금 다시 쓴 것은 남는다');
    assert.equal(fs.existsSync(b.file), false, '오래 안 쓴 것부터 지운다');
  } finally { s.done(); }
});

test('디자인을 여럿 입혀 본 뒤 처음 것으로 돌아가도 돌려준 사본은 지워지지 않는다', async () => {
  const s = setup();
  try {
    const cache = createColorCache({ run: s.run, keepTags: 2 });
    const f = s.download('1');
    const pals = [null, { main: { r: 1, g: 0, b: 0 } }, { main: { r: 0, g: 1, b: 0 } }];
    const first = await colorOf(cache, f, s.root, DESIGN);
    for (const p of pals.slice(1)) { await sleep(15); await colorOf(cache, f, s.root, DESIGN, p); }
    await sleep(15);
    const back = await colorOf(cache, f, s.root, DESIGN); // 가장 오래된 디자인으로 돌아감
    await sleep(80); // 지우기는 뒤에서 한다
    assert.equal(back.file, first.file);
    assert.equal(fs.existsSync(back.file), true, '돌려준 사본은 남는다');
  } finally { s.done(); }
});

test('옮겨 둔 원본이 그 사이 지워졌으면 알기 쉬운 말로 알린다', async () => {
  const s = setup();
  try {
    const cache = createColorCache({ run: s.run });
    const src = await cache.prepare(s.download('1'), s.root);
    fs.rmSync(src.dir, { recursive: true });
    await assert.rejects(cache.colored(src, DESIGN), /다시 열어 주세요/);
    assert.equal(s.calls.length, 0);
  } finally { s.done(); }
});

test('잠긴 PDF 라 틀 색을 못 읽은 것은 기억해 두고 일꾼을 다시 부르지 않는다', async () => {
  const s = setup();
  try {
    const cache = createColorCache({ run: s.run });
    s.opts.before = async () => { throw Object.assign(new Error('잠김'), { encrypted: true }); };
    const f = s.download('1');
    await assert.rejects(paletteOf(cache, f, s.root), /잠김/);
    await assert.rejects(paletteOf(cache, f, s.root), /잠김/);
    assert.equal(s.calls.length, 1);
  } finally { s.done(); }
});
