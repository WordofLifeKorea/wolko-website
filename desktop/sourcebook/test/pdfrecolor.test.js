'use strict';
// 원고 없는 완성본 PDF 에 디자인 색 입히기 — lib/pdfrecolor.js
// 시험 PDF 는 여기서 pdf-lib 로 짠 작은 합성 PDF 다 (리소스 원고·책 PDF 는 저장소에 넣지 않는다)
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const { PDFDocument, PDFName, PDFRawStream, PDFArray, PDFNumber } = require('pdf-lib');
const R = require('../src/lib/pdfrecolor');
const FD = require('../src/lib/findesign');

const DESIGN = { id: 'plum', name: '자두', colors: { main: '#6B2E4F', accent: '#2F7A5B', ink: '#2B2320', paper: '#FBF7F0' } };
const TEAL = [0.0588, 0.298, 0.3608]; // #0F4C5C
const GOLD = [0.7882, 0.6353, 0.1529]; // #C9A227
const T = TEAL.join(' '), G = GOLD.join(' ');

/** 쪽 하나짜리 PDF: 칠하기·선·글자열·ICC·CMYK·그림 자료·무늬(그러데이션)·양식·투명도 가면·계산 함수·표본 함수 */
async function samplePdf({ brand = true } = {}) {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const page = doc.addPage([200, 200]);
  const stream = (text, dict = {}) => ctx.register(ctx.flateStream(Buffer.from(text, 'latin1'), dict));
  const form = stream(`${T} rg 0 0 10 10 re f`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], Resources: {} });
  const mask = stream(`${T} rg 0 0 10 10 re f`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], Group: { S: 'Transparency', CS: 'DeviceRGB' } });
  const gs = ctx.register(ctx.obj({ Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: mask } }));
  const pat = ctx.register(ctx.obj({ Type: 'Pattern', PatternType: 2, Shading: { ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [0, 0, 1, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: TEAL, C1: GOLD, N: 1 } } }));
  const ps = stream(`{ pop ${T} }`, { FunctionType: 4, Domain: [0, 1], Range: [0, 1, 0, 1, 0, 1] });
  const sampled = ctx.register(PDFRawStream.of(ctx.obj({ FunctionType: 0, Domain: [0, 1], Range: [0, 1, 0, 1, 0, 1], Size: [2], BitsPerSample: 8 }), new Uint8Array([15, 76, 92, 201, 162, 39])));
  const icc = stream('fake icc', { N: 3 });
  const body = brand ? [
    'q',
    `${T} rg 0 0 100 20 re f`,
    `${G} RG 0 0 m 10 10 l S`,
    '0.2 g 0.5 G',
    `BT /F1 12 Tf (${T} rg \\) \\( (nested) ) Tj <0F4C5C> Tj ET`,
    `% note ${T} rg`,
    `/CS0 cs ${T} sc`,
    '0.83 0.17 0 0.64 k',
    `BI /W 1 /H 1 /CS /RGB /BPC 8 ID\n${T} rg\nEI`,
    '/Pattern cs /P1 scn 0 0 50 50 re f',
    '/Sh1 sh /Sh2 sh',
    '/X1 Do /G1 gs',
    `[${T}] 0 d`,
    'Q',
  ].join('\n') : '0.2 g 0 0 10 10 re f 0.9 0.9 0.9 rg 1 1 1 RG';
  page.node.set(PDFName.of('Contents'), stream(body));
  if (brand) page.node.set(PDFName.of('Resources'), ctx.obj({
    XObject: { X1: form }, ExtGState: { G1: gs }, Pattern: { P1: pat }, ColorSpace: { CS0: ['ICCBased', icc] },
    Shading: {
      Sh1: { ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [0, 0, 1, 0], Function: ps },
      Sh2: { ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [0, 0, 1, 0], Function: sampled },
    },
  }));
  return doc.save({ useObjectStreams: false });
}
const contents = (doc, ref) => Buffer.from(zlib.inflateSync(doc.context.lookup(ref).contents)).toString('latin1');
const expected = (palette, rgb01) => {
  const c = FD.mapper(palette, DESIGN)({ r: Math.round(rgb01[0] * 255), g: Math.round(rgb01[1] * 255), b: Math.round(rgb01[2] * 255) });
  return [c.r / 255, c.g / 255, c.b / 255];
};
const near = (a, b, tol = 0.002) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tol);
const opNums = (text, op) => [...text.matchAll(new RegExp(`((?:[\\d.]+ )+)${op}(?=\\s)`, 'g'))].map(m => m[1].trim().split(/\s+/).map(Number));

test('PDF 에서 많이 쓴 브랜드 색으로 주색·강조색을 찾는다', async () => {
  const pal = await R.pdfPalette(await samplePdf());
  assert.deepEqual([pal.main.r, pal.main.g, pal.main.b], [15, 76, 92]);
  assert.deepEqual([pal.accent.r, pal.accent.g, pal.accent.b], [201, 162, 39]);
});

test('칠하기·선·ICC·CMYK 색은 디자인 색으로, 글자열·주석·그림 자료·회색·선 모양 숫자는 그대로', async () => {
  const src = await samplePdf();
  const r = await R.recolorPdf(src, DESIGN);
  assert.equal(r.changed, true);
  const doc = await PDFDocument.load(r.bytes);
  const page = doc.getPages()[0].node;
  const text = contents(doc, page.get(PDFName.of('Contents')));
  const teal = expected(r.palette, TEAL), gold = expected(r.palette, GOLD);
  assert.ok(near(opNums(text, 'rg')[0], teal), text);
  assert.ok(near(opNums(text, 'RG')[0], gold));
  assert.ok(near(opNums(text, 'sc')[0], teal), 'ICCBased(N=3) 는 RGB 로 바꾼다');
  const k = opNums(text, 'k')[0];
  assert.equal(k.length, 4);
  assert.notDeepEqual(k, [0.83, 0.17, 0, 0.64], 'CMYK 청록도 바꾼다');
  assert.match(text, /0\.2 g 0\.5 G/);
  assert.ok(text.includes(`(${T} rg \\) \\( (nested) ) Tj <0F4C5C> Tj`), '글자열은 그대로');
  assert.ok(text.includes(`% note ${T} rg`), '주석 안은 그대로');
  assert.ok(text.includes(`ID\n${T} rg\nEI`), '쪽 안 그림 자료 바이트는 그대로');
  assert.ok(text.includes(`[${T}] 0 d`), '선 모양 배열은 색이 아니다');
});

test('양식(Form)은 바꾸고 투명도 가면(SMask)은 그대로', async () => {
  const r = await R.recolorPdf(await samplePdf(), DESIGN);
  const doc = await PDFDocument.load(r.bytes);
  const res = doc.getPages()[0].node.lookup(PDFName.of('Resources'));
  const form = res.lookup(PDFName.of('XObject')).get(PDFName.of('X1'));
  assert.ok(near(opNums(contents(doc, form), 'rg')[0], expected(r.palette, TEAL)));
  const gs = res.lookup(PDFName.of('ExtGState')).lookup(PDFName.of('G1'));
  const mask = gs.lookup(PDFName.of('SMask')).get(PDFName.of('G'));
  assert.equal(contents(doc, mask), `${T} rg 0 0 10 10 re f`);
});

test('그러데이션: Type 2 끝 색, 표본 함수(Type 0), 계산 함수(Type 4 → 표본으로)', async () => {
  const r = await R.recolorPdf(await samplePdf(), DESIGN);
  const doc = await PDFDocument.load(r.bytes);
  const ctx = doc.context;
  const res = doc.getPages()[0].node.lookup(PDFName.of('Resources'));
  const fn = res.lookup(PDFName.of('Pattern')).lookup(PDFName.of('P1')).lookup(PDFName.of('Shading')).lookup(PDFName.of('Function'));
  const arr = (a) => a.asArray().map(x => x.asNumber());
  assert.ok(near(arr(fn.lookup(PDFName.of('C0'), PDFArray)), expected(r.palette, TEAL)));
  assert.ok(near(arr(fn.lookup(PDFName.of('C1'), PDFArray)), expected(r.palette, GOLD)));
  const sh = res.lookup(PDFName.of('Shading'));
  const ps = ctx.lookup(sh.lookup(PDFName.of('Sh1')).get(PDFName.of('Function')));
  assert.equal(ps.dict.lookup(PDFName.of('FunctionType'), PDFNumber).asNumber(), 0, '계산 함수는 표본 함수로 바뀐다');
  const ps0 = zlib.inflateSync(ps.contents);
  assert.equal(ps0.length, 256 * 3);
  assert.ok(near([...ps0.subarray(0, 3)].map(v => v / 255), expected(r.palette, TEAL), 0.004));
  const smp = ctx.lookup(sh.lookup(PDFName.of('Sh2')).get(PDFName.of('Function')));
  const data = zlib.inflateSync(smp.contents);
  assert.ok(near([...data.subarray(0, 3)].map(v => v / 255), expected(r.palette, TEAL), 0.004));
  assert.ok(near([...data.subarray(3, 6)].map(v => v / 255), expected(r.palette, GOLD), 0.004));
});

test('브랜드 색이 없거나 디자인이 없으면 원래 PDF 그대로', async () => {
  const plain = await samplePdf({ brand: false });
  const r = await R.recolorPdf(plain, DESIGN);
  assert.equal(r.changed, false);
  assert.equal(r.bytes, plain);
  const src = await samplePdf();
  const r2 = await R.recolorPdf(src, null);
  assert.equal(r2.changed, false);
  assert.equal(r2.bytes, src);
});

test('같은 PDF·같은 디자인이면 언제나 같은 결과', async () => {
  const src = await samplePdf();
  const a = await R.recolorPdf(src, DESIGN);
  const b = await R.recolorPdf(src, DESIGN);
  assert.deepEqual(Buffer.from(a.bytes), Buffer.from(b.bytes));
});

test('그리기 명령 읽기: 주석·글자열·16진·사전·배열·그림 자료를 건너뛴다', () => {
  const { colorSites } = R._test;
  const buf = Buffer.from(`% 0.1 0.2 0.3 rg\n(a\\)b (0.1 0.2 0.3 rg)) Tj <</MCID 0>> BDC <0.1> Tj [1 2 3] TJ BI /W 1 ID 0.1 0.2 0.3 rg EI 0.4 0.5 0.6 rg`, 'latin1');
  const sites = colorSites(buf, null, { lookup: (x) => x });
  assert.equal(sites.length, 1);
  assert.deepEqual(sites[0].vals, [0.4, 0.5, 0.6]);
  assert.equal(buf.toString('latin1', sites[0].s, sites[0].e), '0.4 0.5 0.6');
});

test('q/Q 로 색 공간을 되돌리고, 무늬 색 공간의 숫자는 색이 아니다', () => {
  const { colorSites } = R._test;
  const buf = Buffer.from('/DeviceRGB cs q /DeviceCMYK cs 0.1 0.2 0.3 0.4 sc Q 0.1 0.2 0.3 sc /Pattern cs /P1 scn 0.5 g 0.5 sc', 'latin1');
  const sites = colorSites(buf, null, { lookup: (x) => x });
  assert.deepEqual(sites.map(s => s.kind), ['cmyk', 'rgb', 'gray', 'gray']); // 0.5 g 뒤의 sc 는 회색
});

test('PostScript 계산 함수 (Skia 가 그러데이션에 쓰는 꼴)', () => {
  const { compilePs, runPs } = R._test;
  const code = compilePs('{dup 0 le {pop .7882 .6353 .1529 1 0} if dup dup 0 gt exch 1 le and { 0 sub dup -.78823531 mul .7882 add exch dup -.63529414 mul .6353 add exch dup -.152941182 mul .1529 add exch -1 mul 1 add 0} if 0 gt {0 0 0 0} if}');
  const st = [0.5];
  runPs(code, st, { n: 1000 });
  assert.equal(st.length, 4);
  assert.ok(Math.abs(st[0] - (0.7882 - 0.5 * 0.78823531)) < 1e-9);
  assert.ok(Math.abs(st[3] - 0.5) < 1e-9);
  const roll = [1, 2, 3, 3, 1];
  runPs(compilePs('{roll}'), roll, { n: 10 });
  assert.deepEqual(roll, [3, 1, 2]);
  assert.throws(() => runPs(compilePs('{1 2 frob}'), [], { n: 10 }));
});

test('숫자는 지수 표기 없이 소수 넷째 자리까지', () => {
  const { fmt } = R._test;
  assert.equal(fmt(0.00001), '0');
  assert.equal(fmt(1.2), '1');
  assert.equal(fmt(0.123456), '0.1235');
  assert.equal(fmt(-3), '0');
});

test('CMYK ↔ RGB 바꾸기는 되돌아온다', () => {
  const { toRgb, fromRgb } = R._test;
  const c = toRgb('cmyk', [0.83, 0.17, 0, 0.64]);
  const back = toRgb('cmyk', fromRgb('cmyk', c));
  assert.ok(Math.abs(back.r - c.r) < 1e-6 && Math.abs(back.g - c.g) < 1e-6 && Math.abs(back.b - c.b) < 1e-6);
});

/** 쪽 하나짜리 PDF 를 짜는 도우미 — 내용 스트림 여럿·리소스를 마음대로 */
async function pagePdf(bodies, resources) {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const page = doc.addPage([200, 200]);
  const refs = bodies.map(b => ctx.register(ctx.flateStream(Buffer.from(b, 'latin1'))));
  page.node.set(PDFName.of('Contents'), refs.length === 1 ? refs[0] : ctx.obj(refs));
  if (resources) page.node.set(PDFName.of('Resources'), ctx.obj(resources(ctx)));
  return doc.save({ useObjectStreams: false });
}
const brandFill = `${T} rg 0 0 100 20 re f ${T} rg 0 0 100 20 re f ${G} rg 0 0 10 10 re f`;

test('그러데이션: 이어 붙인 함수(Type 3) 안의 끝 색과 CMYK 음영도 바꾼다', async () => {
  const cmykTeal = [0.83, 0.17, 0, 0.64];
  const src = await pagePdf([`${brandFill} /Sh1 sh /Sh2 sh`], () => ({
    Shading: {
      Sh1: { ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [0, 0, 1, 0], Function: {
        FunctionType: 3, Domain: [0, 1], Bounds: [0.5], Encode: [0, 1, 0, 1],
        Functions: [
          { FunctionType: 2, Domain: [0, 1], C0: TEAL, C1: GOLD, N: 1 },
          { FunctionType: 2, Domain: [0, 1], C0: GOLD, C1: TEAL, N: 1 },
        ] } },
      Sh2: { ShadingType: 2, ColorSpace: 'DeviceCMYK', Coords: [0, 0, 1, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: cmykTeal, C1: [0, 0, 0, 0], N: 1 } },
    },
  }));
  const r = await R.recolorPdf(src, DESIGN);
  assert.equal(r.changed, true);
  const doc = await PDFDocument.load(r.bytes);
  const sh = doc.getPages()[0].node.lookup(PDFName.of('Resources')).lookup(PDFName.of('Shading'));
  const arr = (a) => a.asArray().map(x => x.asNumber());
  const subs = sh.lookup(PDFName.of('Sh1')).lookup(PDFName.of('Function')).lookup(PDFName.of('Functions'), PDFArray).asArray().map(x => doc.context.lookup(x));
  assert.ok(near(arr(subs[0].lookup(PDFName.of('C0'), PDFArray)), expected(r.palette, TEAL)));
  assert.ok(near(arr(subs[0].lookup(PDFName.of('C1'), PDFArray)), expected(r.palette, GOLD)));
  assert.ok(near(arr(subs[1].lookup(PDFName.of('C1'), PDFArray)), expected(r.palette, TEAL)));
  const c0 = arr(sh.lookup(PDFName.of('Sh2')).lookup(PDFName.of('Function')).lookup(PDFName.of('C0'), PDFArray));
  assert.equal(c0.length, 4, 'CMYK 는 CMYK 로 남는다');
  assert.notDeepEqual(c0, cmykTeal);
  const { toRgb } = R._test;
  const back = toRgb('cmyk', c0);
  const want = FD.mapper(r.palette, DESIGN)(toRgb('cmyk', cmykTeal));
  assert.ok(Math.abs(back.r - want.r) <= 2 && Math.abs(back.g - want.g) <= 2 && Math.abs(back.b - want.b) <= 2, JSON.stringify({ back, want }));
});

test('쪽 내용이 여러 스트림으로 나뉘어도 앞 스트림의 색 공간을 이어 읽는다', async () => {
  const { colorSites } = R._test;
  const state = { fill: null, stroke: null, stack: [] };
  const a = colorSites(Buffer.from('q /DeviceCMYK cs', 'latin1'), null, { lookup: (x) => x }, state);
  const b = colorSites(Buffer.from('0.83 0.17 0 0.64 sc Q 0.5 sc', 'latin1'), null, { lookup: (x) => x }, state);
  assert.equal(a.length, 0);
  assert.deepEqual(b.map(s => s.kind), ['cmyk', 'gray'], 'Q 뒤에는 q 앞의 색 공간(회색)');
  // 실제 PDF 로도: 앞 스트림의 /DeviceCMYK cs 뒤 sc 가 CMYK 로 바뀐다
  const src = await pagePdf([`${brandFill} /DeviceCMYK cs`, '0.83 0.17 0 0.64 sc 0 0 5 5 re f']);
  const r = await R.recolorPdf(src, DESIGN);
  const doc = await PDFDocument.load(r.bytes);
  const list = doc.context.lookup(doc.getPages()[0].node.get(PDFName.of('Contents'))).asArray();
  const sc = opNums(contents(doc, list[1]), 'sc')[0];
  assert.equal(sc.length, 4);
  assert.notDeepEqual(sc, [0.83, 0.17, 0, 0.64]);
});

test('틀 색 찾기: 본문 검정(0 0 0)보다 빛깔 있는 짙은 글자색을 글자색으로 본다', async () => {
  const ink = '0.1686 0.2275 0.2902'; // #2B3A4A
  const body = [brandFill, ...Array(8).fill('0 0 0 rg (a) Tj'), ...Array(3).fill(`${ink} rg (b) Tj`)].join(' ');
  const pal = await R.pdfPalette(await pagePdf([body]));
  assert.deepEqual([pal.ink.r, pal.ink.g, pal.ink.b], [43, 58, 74]);
  // 완성본 HTML 쪽(templatePalette)은 그대로 검정도 글자색 후보
  const plain = FD.paletteFromCounts(new Map([['000000', 8], ['2b3a4a', 3]]));
  assert.deepEqual([plain.ink.r, plain.ink.g, plain.ink.b], [0, 0, 0]);
});

test('책 전체 틀 색을 받으면 그 색 기준으로, 거기에 브랜드 색이 없으면 이 PDF 에서 찾는다', async () => {
  const src = await pagePdf([brandFill]);
  const book = { main: { r: 15, g: 76, b: 92 }, accent: { r: 201, g: 162, b: 39 }, ink: null };
  const a = await R.recolorPdf(src, DESIGN, { palette: book });
  assert.equal(a.changed, true);
  assert.deepEqual(a.palette.main, book.main);
  const b = await R.recolorPdf(src, DESIGN, { palette: { main: null, accent: null, ink: null } });
  assert.equal(b.changed, true, '빈 틀 색이면 이 PDF 의 색으로');
  assert.deepEqual([b.palette.main.r, b.palette.main.g, b.palette.main.b], [15, 76, 92]);
});
