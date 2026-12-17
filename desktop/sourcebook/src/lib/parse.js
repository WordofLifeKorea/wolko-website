'use strict';
/**
 * 문서 읽기 — Word(.docx), PDF(글자가 있는 PDF), 텍스트(.txt/.md)를 [{ tag, text }] 블록 목록으로 바꾼다.
 * tag: title(문서 제목) | h1~h6 | p | li | quote
 * 굵게/기울임은 **굵게**, *기울임* 으로 남긴다(번역 뒤 책자에서 다시 살린다).
 */
const fs = require('fs');
const path = require('path');
const { parse: parseHtml } = require('node-html-parser');

const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const tidy = (s) => decode(s).replace(/[ \t ]+/g, ' ').replace(/\s*\n\s*/g, ' ').trim();

/** 요소 안 글자 — <strong>/<b> 는 **, <em>/<i> 는 * 로 */
function inlineText(node) {
  if (node.nodeType === 3) return node.rawText;
  const tag = (node.tagName || '').toLowerCase();
  if (tag === 'br') return ' ';
  if (tag === 'img') return '';
  const inner = node.childNodes.map(inlineText).join('');
  if (!inner.trim()) return inner;
  if (tag === 'strong' || tag === 'b') return `**${inner.trim()}** `;
  if (tag === 'em' || tag === 'i') return `*${inner.trim()}* `;
  return inner;
}
const clean = (s) => tidy(s).replace(/\*\*\s+\*\*/g, ' ').replace(/\s+([.,;:!?])/g, '$1');

function htmlToBlocks(html) {
  const root = parseHtml(html);
  const out = [];
  let images = 0;
  const walk = (nodes) => {
    for (const n of nodes) {
      if (n.nodeType !== 1) { const t = clean(n.rawText || ''); if (t) out.push({ tag: 'p', text: t }); continue; }
      const tag = n.tagName.toLowerCase();
      images += n.querySelectorAll('img').length + (tag === 'img' ? 1 : 0);
      if (/^h[1-6]$/.test(tag)) { const t = clean(inlineText(n)); if (t) out.push({ tag: n.classList.contains('doc-title') ? 'title' : tag, text: t }); }
      else if (tag === 'p') { const t = clean(inlineText(n)); if (t) out.push({ tag: n.classList.contains('tnote') ? 'note' : 'p', text: t }); }
      else if (tag === 'ul' || tag === 'ol') {
        for (const li of n.childNodes.filter(c => c.tagName && c.tagName.toLowerCase() === 'li')) {
          const nested = li.childNodes.filter(c => c.tagName && /^(ul|ol)$/i.test(c.tagName));
          const own = li.childNodes.filter(c => !nested.includes(c));
          const t = clean(own.map(inlineText).join(''));
          if (t) out.push({ tag: 'li', text: t, ordered: tag === 'ol' });
          walk(nested);
        }
      } else if (tag === 'blockquote') {
        const t = clean(inlineText(n)); if (t) out.push({ tag: 'quote', text: t });
      } else if (tag === 'table') {
        for (const tr of n.querySelectorAll('tr')) {
          const cells = tr.querySelectorAll('td,th').map(c => clean(inlineText(c))).filter(Boolean);
          if (cells.length) out.push({ tag: 'p', text: cells.join(' / ') });
        }
      } else walk(n.childNodes);
    }
  };
  walk(root.childNodes);
  return { blocks: out, images };
}

/**
 * blankTabs: 본부 모듈처럼 밑줄 친 탭으로 빈칸을 그린 문서 — 빈칸 탭을 ______ 로 남긴다 (모듈 넣기에서만).
 *   'all'   학생 노트: 낱말 사이 탭은 모두 빈칸 (「had\t.」, 「Your\tShould」)
 *   'loose' 그 밖의 문서: 탭 둘 넘게 이어지거나(「I was\t\t\t and」) 탭 뒤가 문장부호일 때만 — 들여쓰기·「Game\t(5분)」 같은 맞춤 탭은 띄어쓰기로
 *   줄 처음·끝 탭은 어느 쪽이든 빈칸으로 보지 않는다
 * Word of Life 본부 서식(Lesson Title, Center box in color, Teacher's Note)도 제목·인도자 노트로 알아본다.
 */
async function parseDocx(file, { blankTabs = false } = {}) {
  const mammoth = require('mammoth');
  const res = await mammoth.convertToHtml({ path: file }, {
    styleMap: [
      "p[style-name='Title'] => h1.doc-title:fresh",
      "p[style-name='Subtitle'] => h2:fresh",
      "p[style-name='Quote'] => blockquote:fresh",
      "p[style-name='Intense Quote'] => blockquote:fresh",
      "p[style-name='Lesson Title'] => h1.doc-title:fresh",
      "p[style-name='Center box in color'] => h2:fresh",
      "p[style-name='Teacher\\'s Note'] => p.tnote:fresh",
    ],
  });
  return htmlToBlocks(blankTabs ? markTabBlanks(res.value, blankTabs) : res.value);
}
/** 위 blankTabs 규칙대로 HTML 안 탭을 ______ 로 (태그 경계를 넘는 탭은 그대로 두어 띄어쓰기가 된다) */
function markTabBlanks(html, mode) {
  // 굵게·기울임으로 칠한 탭만 있는 토막(<strong>\t\t</strong>)은 맨 탭으로 풀고, 굵은 낱말 바로 뒤 탭(</strong>\t)도 낱말 사이로 본다
  const bare = html.replace(/<(strong|em)>([ \t]*\t[ \t]*)<\/\1>/g, '$2');
  return bare.replace(/([^\s>]|<\/(?:strong|em)>)([ ]*)(\t+)([ ]*)(?=[^\s<]|<(?:strong|em)>)/g, (all, before, _a, tabs, _b, offset, str) => {
    const next = str[offset + all.length];
    // 곧은 따옴표(")는 여는 따옴표일 때가 많아(「Say:\t"Welcome"」) 빈칸 표시로 보지 않는다
    const blank = mode === 'all' || tabs.length >= 2 || /[.,;:!?)”]/.test(next);
    return blank ? `${before} ______ ` : `${before} `;
  });
}

function parseText(raw) {
  const blocks = [];
  for (const chunk of String(raw).replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    const lines = chunk.split('\n').map(l => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    if (lines.every(l => /^([-*•]|\d+[.)])\s+/.test(l))) {
      for (const l of lines) blocks.push({ tag: 'li', text: l.replace(/^([-*•]|\d+[.)])\s+/, ''), ordered: /^\d/.test(l) });
      continue;
    }
    const h = lines[0].match(/^(#{1,6})\s+(.*)$/);
    if (h && lines.length === 1) { blocks.push({ tag: `h${h[1].length}`, text: h[2] }); continue; }
    if (lines.every(l => l.startsWith('>'))) { blocks.push({ tag: 'quote', text: lines.map(l => l.replace(/^>\s?/, '')).join(' ') }); continue; }
    blocks.push({ tag: 'p', text: lines.join(' ') });
  }
  return { blocks, images: 0 };
}

/**
 * PDF — 줄을 y 좌표로 모으고, 줄 사이가 벌어지면 문단을 나눈다. 본문보다 큰 글자는 제목으로 본다.
 * 그림만 있는 PDF(스캔본)는 글자가 없어 빈 목록이 된다 → 화면에서 안내.
 * 디자인 프로그램이나 Chrome 으로 짠 책자 PDF 도 읽을 수 있게:
 *  - 띄어쓰기를 \u0001 같은 제어 문자로 담은 PDF 가 있다 → 띄어쓰기로 바꾼다
 *  - 두 단(왼쪽·오른쪽 칸)이 같은 높이에 있으면 줄마다 섞이지 않게 왼쪽 칸을 다 읽고 오른쪽 칸을 읽는다
 *  - 쪽마다 위·아래에 되풀이되는 머리글·꼬리글(책 이름, 단원 이름)은 버린다
 */
/** 글 조각의 제어 문자·안 보이는 글자 → 띄어쓰기 (없애야 할 것은 없앤다) */
const cleanPdfText = (s) => String(s || '').replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '').replace(/[\u0000-\u001f\u007f\u00a0]/g, ' ');

/** 한 줄(같은 높이의 조각들)을 칸으로 나눈다 — 글자 크기의 1.6배 넘게 벌어지면 다른 칸 */
function rowCells(parts, rowSize) {
  const cells = [];
  let cur = null;
  for (const x of parts) {
    const size = x.size || rowSize || 10;
    const gap = cur ? x.x - cur.right : 0;
    if (!cur || gap > size * 1.6) {
      cur = { x: x.x, right: x.x + x.w, text: x.s, size };
      cells.push(cur);
      continue;
    }
    // 조각 사이가 실제로 벌어졌을 때만 띄어 쓴다(글자마다 조각이 나뉜 PDF 대비)
    cur.text += (gap > size * 0.18 && !/\s$/.test(cur.text) && !/^\s/.test(x.s) ? ' ' : '') + x.s;
    cur.right = Math.max(cur.right, x.x + x.w);
    cur.size = Math.max(cur.size, size);
  }
  for (const c of cells) c.text = c.text.replace(/\s+/g, ' ').trim();
  return cells.filter(c => c.text);
}

/**
 * 한 쪽의 줄들(위에서 아래로, 줄마다 cells)을 읽는 순서대로 편 줄로 만든다.
 * 넓은 두 칸이 같은 경계에서 세 줄 넘게 이어지면 두 단으로 보고, 그 범위는 왼쪽 칸을 먼저, 오른쪽 칸을 나중에 읽는다.
 * (「외울 말씀 | 말씀하시되…」처럼 좁은 이름 칸과 내용 칸은 두 단이 아니라 한 줄로 둔다)
 */
function pageLines(rows, page) {
  const all = rows.flatMap(r => r.cells);
  const lines = [];
  const line = (r, cells, extra) => {
    const text = cells.map(c => c.text).join(' ').trim();
    if (text && !/^\d{1,3}$/.test(text)) lines.push({ page, y: r.y, size: Math.max(...cells.map(c => c.size)), text, ...extra });
  };
  if (!all.length) return lines;
  const left = Math.min(...all.map(c => c.x));
  const width = Math.max(...all.map(c => c.right)) - left || 1;
  const wide = (c) => c.right - c.x >= width * 0.28;
  // 두 단의 경계 x 후보: 넓은 칸 두 개로 된 줄의 두 번째 칸 시작
  const splits = [];
  for (const r of rows) if (r.cells.length === 2 && wide(r.cells[0]) && wide(r.cells[1])) splits.push(r.cells[1].x);
  let split = null;
  for (const x of splits) {
    const n = splits.filter(o => Math.abs(o - x) <= 8).length;
    if (n >= 3 && (!split || n > split.n)) split = { x, n };
  }
  if (!split) { for (const r of rows) line(r, r.cells); return lines; }
  const X = split.x - 8;
  const twoCol = (r) => r.cells.length === 2 && Math.abs(r.cells[1].x - split.x) <= 8 && r.cells[0].right <= X + 8;
  const oneSide = (r) => r.cells.every(c => c.right <= X + 8) || r.cells.every(c => c.x >= X);
  // 두 단 범위: 경계가 맞는 줄들 사이 (한쪽 칸에만 글이 있는 줄도 포함), 처음과 끝은 경계가 맞는 줄
  const idx = rows.map((r, i) => (twoCol(r) ? i : -1)).filter(i => i >= 0);
  let a = idx[0], b = idx[idx.length - 1];
  for (let i = a; i <= b; i++) if (!twoCol(rows[i]) && !oneSide(rows[i])) { b = i - 1; break; }
  // 경계가 맞는 줄 바로 위·아래로 한쪽 칸에만 있는 줄이 이어지면 (짧은 칸이 먼저 끝나거나 늦게 시작) 넓힌다
  const near = (i, j) => Math.abs(rows[i].y - rows[j].y) <= (rows[i].size || 10) * 2.4;
  while (a > 0 && oneSide(rows[a - 1]) && near(a - 1, a) && rows[a - 1].cells.every(c => c.x >= X)) a--;
  while (b < rows.length - 1 && oneSide(rows[b + 1]) && near(b, b + 1)) b++;
  for (let i = 0; i < a; i++) line(rows[i], rows[i].cells);
  const col = rows.slice(a, b + 1);
  col.forEach(r => line(r, r.cells.filter(c => c.right <= X + 8)));
  let first = true;
  for (const r of col) {
    const cells = r.cells.filter(c => c.right > X + 8);
    if (!cells.length) continue;
    line(r, cells, first ? { colStart: true } : {});
    first = false;
  }
  for (let i = b + 1; i < rows.length; i++) line(rows[i], rows[i].cells);
  return lines;
}

/**
 * 쪽마다 위·아래 끝에 되풀이되는 짧은 줄(책 이름, 단원 이름, 쪽 번호 붙은 머리글)을 뺀다.
 * 쪽 위아래 12% 안에 있고, 본문보다 크지 않고, 같은 글(쪽 번호는 빼고)이 세 쪽 넘게, 다섯 쪽에 한 번꼴 넘게 나오면 머리글로 본다
 * (과마다 쪽 위에 오는 「1 열기」 같은 큰 제목은 남긴다)
 */
function dropRunningLines(lines, heights) {
  const pages = Object.keys(heights).length;
  const sizes = lines.map(l => l.size).sort((a, b) => a - b);
  const body = sizes[Math.floor(sizes.length / 2)] || 10;
  // 숫자(쪽 번호·단원 번호)는 빼고 견준다. 다만 「Day 3」「Session 2」「3과」처럼 숫자 말고 한 낱말뿐인 줄은
  // 쪽마다 바뀌는 차례 이름일 수 있어 숫자까지 같아야 같은 줄로 본다
  const key = (l) => {
    const t = l.text.replace(/\s+/g, ' ').trim();
    const rest = t.replace(/\d+/g, ' ').replace(/[\s|·•\-–—.,:/()]+/g, ' ').trim();
    // 「- 3 -」처럼 숫자뿐이거나 「Page 3」「3쪽」이면 쪽 번호
    return !rest || rest.includes(' ') || /^(page|pg|p|쪽|페이지|면)$/i.test(rest) ? t.replace(/\d+/g, '#') : t;
  };
  const inEdge = (l) => { const h = heights[l.page] || 0; return h > 0 && l.text.length <= 60 && l.size <= body * 1.05 && (l.y > h * 0.88 || l.y < h * 0.12); };
  const seen = new Map();
  for (const l of lines) if (inEdge(l)) { const k = key(l); if (!seen.has(k)) seen.set(k, new Set()); seen.get(k).add(l.page); }
  const drop = new Set([...seen].filter(([, ps]) => ps.size >= 3 && ps.size >= pages * 0.2).map(([k]) => k));
  return drop.size ? lines.filter(l => !(inEdge(l) && drop.has(key(l)))) : lines;
}

/** 쪽마다 { height, items: getTextContent().items } → 편 줄 목록 */
function pdfLines(pages) {
  let lines = [];
  const heights = {};
  pages.forEach(({ height, items }, i) => {
    const p = i + 1;
    heights[p] = height || 0;
    const rows = new Map();
    for (const it of items) {
      const s = cleanPdfText(it.str);
      if (!s.trim()) continue;
      const y = Math.round(it.transform[5]);
      const size = Math.round(Math.hypot(it.transform[2], it.transform[3]) * 10) / 10;
      const k = [...rows.keys()].find(k => Math.abs(k - y) <= 2) ?? y;
      const r = rows.get(k) || { y: k, parts: [], size: 0 };
      r.parts.push({ x: it.transform[4], w: it.width || 0, s, size });
      r.size = Math.max(r.size, size);
      rows.set(k, r);
    }
    const sorted = [...rows.values()].sort((a, b) => b.y - a.y);
    for (const r of sorted) r.cells = rowCells(r.parts.sort((a, b) => a.x - b.x), r.size);
    lines = lines.concat(pageLines(sorted.filter(r => r.cells.length), p));
  });
  return dropRunningLines(lines, heights);
}

/** 편 줄 → 문단 블록 */
function pdfBlocks(lines) {
  const sizes = lines.map(l => l.size).sort((a, b) => a - b);
  const body = sizes[Math.floor(sizes.length / 2)] || 10;
  const blocks = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const prev = lines[i - 1];
    const isHeading = l.size >= body * 1.25 && l.text.length < 120;
    const bullet = /^([•●▪◦\-–]|\d+[.)])\s+/.test(l.text);
    const gap = prev && prev.page === l.page ? prev.y - l.y : Infinity;
    const newPara = !cur || l.colStart || isHeading || cur.tag.startsWith('h') || bullet || gap > l.size * 1.9 || gap < 0 || (prev && prev.page !== l.page && /[.!?"”]$/.test(prev.text));
    if (newPara) {
      if (cur) blocks.push(cur);
      cur = isHeading
        ? { tag: l.size >= body * 1.6 ? 'h1' : 'h2', text: l.text }
        : { tag: bullet ? 'li' : 'p', text: bullet ? l.text.replace(/^([•●▪◦\-–]|\d+[.)])\s+/, '') : l.text };
    } else {
      cur.text = cur.text.endsWith('-') ? cur.text.slice(0, -1) + l.text : `${cur.text} ${l.text}`;
    }
  }
  if (cur) blocks.push(cur);
  return blocks;
}

async function parsePdf(file) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(fs.readFileSync(file));
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const [, y0, , y1] = page.view || [0, 0, 0, 0];
    pages.push({ height: y1 - y0, items: tc.items });
  }
  const lines = pdfLines(pages);
  if (!lines.length) return { blocks: [], images: 0, scanned: true };
  return { blocks: pdfBlocks(lines), images: 0 };
}

/** PDF 앞쪽 몇 장의 글 — 원고 없는 완성본으로 디자인 시안을 만들 때 책 느낌을 알리는 데만 쓴다 */
async function pdfSampleText(file, maxPages = 4) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(fs.readFileSync(file));
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise;
  try {
    const pages = [];
    for (let p = 1; p <= Math.min(doc.numPages, maxPages); p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const [, y0, , y1] = page.view || [0, 0, 0, 0];
      pages.push({ height: y1 - y0, items: tc.items });
    }
    return pdfLines(pages).map(l => l.text).join('\n');
  } finally { doc.destroy(); }
}

async function parseFile(file, opts = {}) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.docx') return parseDocx(file, opts);
  if (ext === '.pdf') return parsePdf(file);
  if (ext === '.txt' || ext === '.md') return parseText(fs.readFileSync(file, 'utf8'));
  throw new Error('Word(.docx), PDF, 텍스트(.txt, .md) 파일만 올릴 수 있어요.');
}

module.exports = { parseFile, pdfSampleText, parseText, htmlToBlocks, markTabBlanks, pdfLines, pdfBlocks, cleanPdfText };
