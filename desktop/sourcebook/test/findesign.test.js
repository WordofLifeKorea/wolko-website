'use strict';
// 완성본(원래 build.py 틀로 짠 책자)에 디자인 색 입히기 — lib/findesign.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const FD = require('../src/lib/findesign');
const D = require('../src/lib/designs');

// 월코 틀(12과 core.py · 모빌라이즈 base_ms.css)과 같은 짜임의 작은 책자
const SQ = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Crect fill='%23F2B134' stroke='%230F4C5C'/%3E%3C/svg%3E";
const TEMPLATE = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>책</title><style>
:root{--teal:#0F4C5C;--teal2:#2E7F8F;--tint:#E8F1F2;--gold:#F2B134;--gold2:#B57B06;--goldtint:#FBEFD5;--ink:#1f2b2e;--mute:#5f6d70;
 --paper:#F8F4EC;--card:#F1EBDF;--line:#d8d0bf}
/* 주석 #0F4C5C 은 그대로 */
#abc{color:#0F4C5C}
.page{width:188mm;height:257mm;background:var(--paper)}
.wl{background:repeating-linear-gradient(to bottom,transparent 0,#b9b09d 9mm)}
.cal td{border:.25mm solid #cfc6b3;background:#fffdf8}
.note{color:#5d6e72}
.box{background:#d6e1e2;border:1px solid rgba(15,76,92,.4)}
.cb{background:url("${SQ}") center/100% 100% no-repeat}
.tube span.on{background:var(--gold);color:#3a2a00}
.g{fill:url(#fade)}
.content::before{content:"#fade"}
</style></head><body class="t">
<div class="page cover"><h1 style="color:#0F4C5C">놓치고 있는 한 조각</h1>
<svg><circle fill="#F2B134" stroke="#0F4C5C"/><rect fill="url(#abc)"/></svg>
<p>본문 #abc 와 #0F4C5C 글자는 그대로</p><img class="logo" src="logo.png"><img class="art" src="art.svg"></div>
<script>document.title = '#0F4C5C';</script>
</body></html>`;
const DESIGN = { id: 'v-rose', name: '장미', mood: '', colors: { main: '#9b2148', accent: '#f4a6b8', paper: '#fdf1f4', ink: '#2b1520' },
  cover: { layout: 'block', tone: 'paper', align: 'bottom' }, type: { title: 'serif', body: 'sans' }, heading: 'number', box: 'fill', corner: 'square' };
const spec = D.normalizeDesign(DESIGN);
const hsl = (hex) => FD.rgbHsl(FD.hexRgb(hex.replace(/^#|^%23/, '')));
const varOf = (html, name) => (html.match(new RegExp(`${name}:(#[0-9a-f]{6})`, 'i')) || [])[1];

test('틀의 색 찾기: 이름 있는 색(--teal·--gold·--ink)이 있으면 그것, 없으면 많이 쓴 브랜드 색 둘 (짙은 쪽이 주색)', () => {
  const p = FD.templatePalette(TEMPLATE);
  assert.deepEqual([p.main.r, p.main.g, p.main.b], [0x0f, 0x4c, 0x5c]);
  assert.deepEqual([p.accent.r, p.accent.g, p.accent.b], [0xf2, 0xb1, 0x34]);
  assert.deepEqual([p.ink.r, p.ink.g, p.ink.b], [0x1f, 0x2b, 0x2e]);
  const bare = '<style>h1{color:#0F4C5C}h2{color:#0F4C5C}.n{color:#F2B134}.k{color:#B57B06}.p{background:#F8F4EC}</style>';
  const q = FD.templatePalette(bare);
  assert.deepEqual([q.main.r, q.main.g, q.main.b], [0x0f, 0x4c, 0x5c]);
  assert.deepEqual([q.accent.r, q.accent.g, q.accent.b], [0xf2, 0xb1, 0x34]);
});

test('색 입히기: 주색·강조색·본문 글자는 디자인 색 그대로, 같은 계열의 짙고 옅은 색은 같은 비율로', () => {
  const out = FD.recolorHtml(TEMPLATE, DESIGN);
  assert.equal(varOf(out, '--teal'), spec.colors.main);
  assert.equal(varOf(out, '--gold'), spec.colors.accent);
  assert.equal(varOf(out, '--ink'), spec.colors.ink);
  // 옅은 칸은 옅은 채로 디자인 빛깔, 짙은 금색 글자는 짙은 채로 강조색 빛깔
  const tint = hsl(varOf(out, '--tint')), main = hsl(spec.colors.main);
  // (틀에서 주색과 빛깔이 살짝 다르던 만큼은 디자인에서도 그만큼 다르다)
  const wantH = main.h + hsl('#E8F1F2').h - hsl('#0F4C5C').h;
  assert.ok(tint.l > 0.9 && Math.abs(((tint.h - wantH + 540) % 360) - 180) < 5, `옅은 칸 ${varOf(out, '--tint')}`);
  const gold2 = hsl(varOf(out, '--gold2')), accent = hsl(spec.colors.accent);
  assert.ok(gold2.l < accent.l && Math.abs(((gold2.h - accent.h + 540) % 360) - 180) < 12, `짙은 강조색 ${varOf(out, '--gold2')}`);
  // 흐린 글자(--mute)·선은 밝기를 그대로 두어 바탕과 대비가 틀과 같다
  assert.ok(Math.abs(hsl(varOf(out, '--mute')).l - hsl('#5f6d70').l) < 0.01);
  assert.ok(Math.abs(hsl(out.match(/\.note\{color:(#[0-9a-f]{6})/)[1]).l - hsl('#5d6e72').l) < 0.01);
  // style="" · SVG 속성 · CSS 안 data: 그림 (%23…) 도
  assert.match(out, new RegExp(`<h1 style="color:${spec.colors.main}">`));
  assert.match(out, new RegExp(`<circle fill="${spec.colors.accent}" stroke="${spec.colors.main}"/>`));
  assert.ok(out.includes(`fill='%23${spec.colors.accent.slice(1)}' stroke='%23${spec.colors.main.slice(1)}'`));
  // rgba() 는 투명도 그대로
  assert.match(out, /border:1px solid rgba\(\d+,\d+,\d+,\.4\)/);
  assert.doesNotMatch(out, /rgba\(15,76,92/);
});

test('색 입히기: 크림 바탕·따뜻한 선·흰색, 선택자·url(#id)·주석·글·스크립트는 그대로', () => {
  const out = FD.recolorHtml(TEMPLATE, DESIGN);
  for (const keep of ['--paper:#F8F4EC', '--card:#F1EBDF', '--line:#d8d0bf', '#b9b09d 9mm', 'solid #cfc6b3;background:#fffdf8',
    '#abc{color:', '/* 주석 #0F4C5C 은 그대로 */', '.g{fill:url(#fade)}', 'content:"#fade"', '<rect fill="url(#abc)"/>',
    '<p>본문 #abc 와 #0F4C5C 글자는 그대로</p>', "document.title = '#0F4C5C';", 'src="logo.png"']) assert.ok(out.includes(keep), keep);
  // 디자인이 없거나 망가졌으면 그대로
  assert.equal(FD.recolorHtml(TEMPLATE, null), TEMPLATE);
  assert.equal(FD.recolorHtml(TEMPLATE, 'x'), TEMPLATE);
  // 브랜드 색이 없는 틀(흑백)도 그대로
  const mono = '<style>body{color:#222;background:#fff}</style><p>글</p>';
  assert.equal(FD.recolorHtml(mono, DESIGN), mono);
});

test('바꾸지 않는 길(mapMarkup + 그대로)은 글자 하나 다르지 않고, svg 읽기를 주면 <img> 의 .svg 그림을 넣어 같이 칠한다', () => {
  assert.equal(FD.mapMarkup(TEMPLATE, (v) => v), TEMPLATE);
  const ART = '<svg xmlns="http://www.w3.org/2000/svg"><path fill="#0F4C5C" stroke="#CFE3E2"/><use href="#abc"/></svg>';
  const asked = [];
  const svg = (src) => { asked.push(src); return src === 'art.svg' ? ART : null; };
  const plain = FD.mapMarkup(TEMPLATE, (v) => v, svg);
  assert.deepEqual(asked, ['art.svg']);
  assert.ok(plain.includes(`src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(ART)}"`), '원래 색 그대로 넣음');
  // 넣어 둔 그림은 나중에 디자인을 입힐 때 같이 칠해진다 (화면의 시안 미리보기)
  const out = FD.recolorHtml(plain, DESIGN);
  const art = decodeURIComponent(out.match(/src="data:image\/svg\+xml;charset=utf-8,([^"]*)"/)[1]);
  assert.ok(art.includes(`fill="${spec.colors.main}"`), art);
  assert.ok(art.includes('href="#abc"'));
  // 메인 프로세스처럼 한 번에
  assert.equal(FD.recolorHtml(TEMPLATE, DESIGN, { svg }), out);
  // 쪽 몇 장만 칠할 때는 책 전체에서 찾은 틀 색을 넘겨 같은 결과
  const pal = FD.templatePalette(TEMPLATE);
  assert.equal(FD.recolorHtml(TEMPLATE, DESIGN, { palette: pal }), FD.recolorHtml(TEMPLATE, DESIGN));
});

test('그림 주소·글자 속: 선언 값의 "글자"·주석, 그림 안의 href="#id"·url(#id) 는 그대로, 그림 색만 칠하고 원래 감싼 모양을 지킨다', () => {
  const pic = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Cpath fill='%230F4C5C' style='stroke:%23F2B134'/%3E%3Cuse href='%23abc'/%3E%3Crect fill='url(%23abc)'/%3E%3C/svg%3E";
  // 따옴표 없는 url() 은 ' ( ) 를 날것으로 못 담으니 모두 %.. 로 감싼 그림
  const bare = 'data:image/svg+xml,%3Csvg%3E%3Cpath%20fill%3D%22%230F4C5C%22%2F%3E%3Cuse%20href%3D%22%23abc%22%2F%3E%3C%2Fsvg%3E';
  const html = `<style>:root{--teal:#0F4C5C;--gold:#F2B134}.q::after{content:"#0F4C5C" /* #0F4C5C */;color:#0F4C5C}.p{background:url( ${bare} ) no-repeat}.r{background:url("${pic}")}</style>`
    + `<img src="${pic}"><svg><use href="#abc" fill="url(#abc)"/></svg>`;
  const out = FD.recolorHtml(html, DESIGN);
  assert.ok(out.includes('content:"#0F4C5C" /* #0F4C5C */;color:' + spec.colors.main), out);
  const b = out.match(/url\( (data:[^ ]*) \) no-repeat/)[1];
  assert.equal(b, bare.replace('%230F4C5C', `%23${spec.colors.main.slice(1)}`), '따옴표 없는 url() 그림도 칠하고 감싼 모양 그대로');
  const pics = [...out.matchAll(/data:image\/svg\+xml,(%3Csvg xmlns[\s\S]*?%3C\/svg%3E)/g)].map(m => m[1]);
  assert.equal(pics.length, 2);
  for (const p of pics) {
    assert.ok(p.startsWith("%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Cpath fill='%23"), p); // 원래처럼 ' 는 날것, < > # 는 %..
    const svg = decodeURIComponent(p);
    assert.ok(svg.includes(`fill='${spec.colors.main}'`) && svg.includes(`stroke:${spec.colors.accent}`), svg);
    assert.ok(svg.includes("href='#abc'") && svg.includes("fill='url(#abc)'"), svg);
  }
  assert.ok(out.includes('<use href="#abc" fill="url(#abc)"/>'));
  // base64 그림은 그대로
  const b64 = '<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" style="color:#0F4C5C">';
  assert.equal(FD.recolorHtml(`<style>:root{--teal:#0F4C5C;--gold:#F2B134}</style>${b64}`, DESIGN).includes('base64,PHN2Zz48L3N2Zz4='), true);
});

test('속성 모양이 달라도 같은 색: 작은따옴표·따옴표 없음·문자 참조(&quot; &lt;)로 적힌 값, 값 안의 > 도', () => {
  const ROOT = '<style>:root{--teal:#0F4C5C;--gold:#F2B134}</style>';
  const ART = "<svg xmlns='http://www.w3.org/2000/svg'><path fill='#0F4C5C'/></svg>";
  const svg = (src) => (src === 'a.svg' ? ART : null);
  // 작은따옴표 src 에 넣은 그림은 ' 를 %27 로 — 속성이 끊기지 않는다
  const one = FD.recolorHtml(`${ROOT}<img src='a.svg'><img src=a.svg>`, DESIGN, { svg });
  const srcs = [...one.matchAll(/<img src=(['"])([^'" >]+)\1>/g)].map(m => m[2]);
  assert.equal(srcs.length, 2, one);
  for (const u of srcs) {
    assert.ok(!/['"\s]/.test(u), u);
    assert.ok(decodeURIComponent(u.replace(/^data:image\/svg\+xml;charset=utf-8,/, '')).includes(`fill='${spec.colors.main}'`));
  }
  // 따옴표 없는 색 속성
  assert.ok(FD.recolorHtml(`${ROOT}<circle fill=#0F4C5C r=2>`, DESIGN).includes(`<circle fill="${spec.colors.main}" r=2>`));
  // 짠 뒤 화면 HTML 은 속성 값을 문자 참조로 적는다 — 같은 색, 글자(content)는 그대로
  const pic = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"><path fill="%230F4C5C"/></svg>';
  const rawHtml = `${ROOT}<img src='${pic}'><div style='background:url("${pic}");color:#0F4C5C'>`
    + `<p style='--x:"#0F4C5C";color:#2E7F8F'>`;
  const esc = (v) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const shown = `${ROOT}<img src="${esc(pic)}"><div style="${esc(`background:url("${pic}");color:#0F4C5C`)}">`
    + `<p style="${esc('--x:"#0F4C5C";color:#2E7F8F')}">`;
  const a = FD.recolorHtml(rawHtml, DESIGN), b = FD.recolorHtml(shown, DESIGN);
  const vals = (h) => [...h.matchAll(/(src|style)=(?:"([^"]*)"|'([^']*)')/g)].map(m => (m[2] ?? m[3]).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
  assert.deepEqual(vals(b), vals(a));
  assert.equal(vals(a).length, 3);
  assert.ok(vals(a)[0].includes(`fill="%23${spec.colors.main.slice(1)}"`), vals(a)[0]);
  assert.ok(vals(a)[2].startsWith('--x:"#0F4C5C";color:#'), vals(a)[2]);
  assert.ok(!vals(a)[2].includes('#2E7F8F'));
  // &nbsp; 는 풀었다 다시 그대로 (&amp;nbsp; 가 되지 않게), 모르는 이름 참조가 있는 값은 건드리지 않는다
  const nb = FD.recolorHtml(`${ROOT}<img src="data:image/svg+xml;utf8,&lt;svg&gt;&lt;text fill=&quot;%230F4C5C&quot;&gt;a&nbsp;b&lt;/text&gt;&lt;/svg&gt;">`, DESIGN);
  assert.ok(!nb.includes('&amp;nbsp;') && nb.includes(`%23${spec.colors.main.slice(1)}`), nb);
  assert.ok(decodeURIComponent(nb.match(/src="([^"]*)"/)[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')).includes('a\u00a0b'));
  const mid = `${ROOT}<p style='content:&quot;x&quot;;--l:&middot;;color:#0F4C5C'>`;
  assert.equal(FD.recolorHtml(mid, DESIGN).slice(-60), mid.slice(-60));
  // 값을 바꾸지 않은 태그는 글자 하나 그대로
  assert.equal(FD.mapMarkup(shown, (v) => v), shown);
  assert.equal(FD.mapMarkup(rawHtml, (v) => v), rawHtml);
});

test('큰 책도 빨리: <style> 이 많고 같은 그림을 여러 번 써도 한 번씩만 칠한다', () => {
  // 1.5MB 쯤, <style> 900개 (예전에는 블록마다 문서 전체를 다시 훑어 7초 가까이 걸렸다), 30KB 그림 100번
  const ART = `<svg xmlns="http://www.w3.org/2000/svg">${'<path fill="#0F4C5C" d="M0 0h1"/>'.repeat(900)}</svg>`;
  let reads = 0;
  const svg = () => { reads++; return ART; };
  const page = (i) => `<style>.p${i}{color:#0F4C5C;border:1px solid #F2B134}</style><div class="page p${i}"><p>${'글 '.repeat(700)}${i}</p>${i % 9 ? '' : '<img src="a.svg">'}</div>`;
  const big = `<style>:root{--teal:#0F4C5C;--gold:#F2B134}</style>${Array.from({ length: 900 }, (_, i) => page(i)).join('')}`;
  const t0 = Date.now();
  const out = FD.recolorHtml(big, DESIGN, { svg });
  const ms = Date.now() - t0;
  assert.ok(ms < 2500, `${ms}ms`);
  assert.equal((out.match(/data:image\/svg\+xml/g) || []).length, 100);
  assert.ok(!out.includes('#0F4C5C;border'));
  assert.ok(reads >= 1);
});

test('틀 그림 읽기(templateSvg): 원고 폴더 안의 .svg 만, 밖을 가리키는 바로가기·../·다른 파일은 읽지 않는다', () => {
  const os = require('os');
  const { templateSvg } = require('../src/lib/templatesvg');
  const { pathToFileURL } = require('url');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tsvg-'));
  const src = path.join(tmp, 'src'), out = path.join(tmp, 'out');
  fs.mkdirSync(path.join(src, 'img'), { recursive: true }); fs.mkdirSync(out);
  fs.writeFileSync(path.join(src, 'img', 'a.svg'), '<svg>a</svg>');
  fs.writeFileSync(path.join(src, 'b.txt'), 'x');
  fs.writeFileSync(path.join(out, 'secret.svg'), '<svg>s</svg>');
  fs.writeFileSync(path.join(src, 'big.svg'), 'x'.repeat(2 * 1024 * 1024 + 1));
  let linked = true;
  try { fs.symlinkSync(path.join(out, 'secret.svg'), path.join(src, 'link.svg')); } catch { linked = false; }
  const read = templateSvg(src);
  assert.equal(read('img/a.svg'), '<svg>a</svg>');
  assert.equal(read('img/a.svg?v=1'), '<svg>a</svg>');
  assert.equal(read(pathToFileURL(path.join(src, 'img', 'a.svg')).href), '<svg>a</svg>');
  for (const bad of ['../out/secret.svg', '%2e%2e/out/secret.svg', path.join(out, 'secret.svg'), pathToFileURL(path.join(out, 'secret.svg')).href, 'b.txt', 'big.svg', 'none.svg', '%E0%A4%A.svg']) {
    assert.equal(read(bad), null, bad);
  }
  if (linked) assert.equal(read('link.svg'), null);
  assert.equal(templateSvg(path.join(tmp, 'nope'))('a.svg'), null);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('색 낱말: #rgb·#rrggbbaa·rgb() 모양을 지키고 범위 밖은 그대로', () => {
  const seen = [];
  const out = FD.eachColor('#abc #0F4C5C80 rgb(15, 76, 92) rgb(300,0,0) #12', (rgb) => { seen.push(rgb); return { r: 1, g: 2, b: 3 }; });
  assert.equal(out, '#010203 #01020380 rgb(1,2,3) rgb(300,0,0) #12');
  assert.equal(seen.length, 3);
});

test('앱에 이어짐: 완성본을 짤 때 디자인 색, 미리보기는 원래 색 책자도 함께, 화면은 findesign.js 를 읽는다', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  // PDF: 짜기 전에 그림을 넣고 틀의 색을 찾아 칠한다 · 미리보기: 원래 색으로 짜서 그 틀의 색(palette)과 함께 돌려준다
  assert.match(main, /const design = recolor && !DESIGN_OFF \? D\.bookDesign\(project\.booklet\) : null;/);
  assert.match(main, /const DESIGN_OFF = true;/); // 2026-12-19: 디자인 바꾸기는 꺼 두었다
  assert.match(main, /palette = FD\.templatePalette\(inl\);\r?\n\s*if \(design\) html = FD\.recolorHtml\(inl, design, \{ palette \}\);/);
  assert.match(main, /layoutEdition\(project, edition, 0, \{ recolor: false \}\)/);
  assert.match(main, /html: FD\.mapMarkup\(laid, \(v\) => v, svg\), palette, over/);
  // 화면은 받은 때의 디자인으로 칠하고(짜는 사이에 디자인을 바꿔도), 같은 palette 를 쓴다
  const app = fs.readFileSync(path.join(__dirname, '../src/renderer/app.js'), 'utf8');
  assert.match(app, /fv\.plain = r\.html; fv\.plainTag = `\$\{id\}:\$\{ed\}`; fv\.palette = r\.palette \|\| null;/);
  assert.match(app, /FD\.recolorHtml\(fv\.plain, d, \{ palette: fv\.palette \|\| undefined \}\)/);
  assert.match(app, /fv\.plainTag === `\$\{fv\.id\}:\$\{fv\.ed\}`/);
  // 완성본 시안 요청에는 원고의 과 제목·맛보기
  assert.match(main, /project\.stage === 'finished' \? await finishedText\(project\)/);
  const html = fs.readFileSync(path.join(__dirname, '../src/renderer/index.html'), 'utf8');
  assert.ok(html.indexOf('../lib/designs.js') < html.indexOf('../lib/findesign.js') && html.indexOf('../lib/findesign.js') < html.indexOf('src="app.js"'));
  assert.match(html, /id="fvDsMake"/);
  assert.match(html, /id="dsReset"/);
  // 대화창도 원고 있는 완성본에는 지금 디자인을 보내 디자인 카드(같은 저장 길)를 낼 수 있다
  const chat = fs.readFileSync(path.join(__dirname, '../src/renderer/chat.js'), 'utf8');
  assert.match(chat, /const des = canDesign \? \{ design: designNow\(fv\.project\), designBook: fv\.id \} : \{\};/);
  assert.equal((chat.match(/\.\.\.des,/g) || []).length, 2);
});
