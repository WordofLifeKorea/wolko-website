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
      else if (tag === 'p') { const t = clean(inlineText(n)); if (t) out.push({ tag: 'p', text: t }); }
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

async function parseDocx(file) {
  const mammoth = require('mammoth');
  const res = await mammoth.convertToHtml({ path: file }, {
    styleMap: [
      "p[style-name='Title'] => h1.doc-title:fresh",
      "p[style-name='Subtitle'] => h2:fresh",
      "p[style-name='Quote'] => blockquote:fresh",
      "p[style-name='Intense Quote'] => blockquote:fresh",
    ],
  });
  return htmlToBlocks(res.value);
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
 */
async function parsePdf(file) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(fs.readFileSync(file));
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise;
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const rows = new Map();
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = Math.round(it.transform[5]);
      const size = Math.round(Math.hypot(it.transform[2], it.transform[3]) * 10) / 10;
      const key = [...rows.keys()].find(k => Math.abs(k - y) <= 2) ?? y;
      const r = rows.get(key) || { y: key, parts: [], size: 0 };
      r.parts.push({ x: it.transform[4], w: it.width || 0, s: it.str, size });
      r.size = Math.max(r.size, size);
      rows.set(key, r);
    }
    const sorted = [...rows.values()].sort((a, b) => b.y - a.y);
    for (const r of sorted) {
      // 조각 사이가 실제로 벌어졌을 때만 띄어 쓴다(글자마다 조각이 나뉜 PDF 대비)
      const parts = r.parts.sort((a, b) => a.x - b.x);
      let text = '';
      parts.forEach((x, i) => {
        const prev = parts[i - 1];
        const gap = prev ? x.x - (prev.x + prev.w) : 0;
        text += (prev && gap > (x.size || r.size) * 0.18 && !/\s$/.test(text) && !/^\s/.test(x.s) ? ' ' : '') + x.s;
      });
      text = text.replace(/\s+/g, ' ').trim();
      // 쪽 번호만 있는 줄은 버린다
      if (/^\d{1,3}$/.test(text)) continue;
      lines.push({ page: p, y: r.y, size: r.size, text });
    }
  }
  if (!lines.length) return { blocks: [], images: 0, scanned: true };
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
    const newPara = !cur || isHeading || cur.tag.startsWith('h') || bullet || gap > l.size * 1.9 || (prev && prev.page !== l.page && /[.!?"”]$/.test(prev.text));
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
  return { blocks, images: 0 };
}

async function parseFile(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.docx') return parseDocx(file);
  if (ext === '.pdf') return parsePdf(file);
  if (ext === '.txt' || ext === '.md') return parseText(fs.readFileSync(file, 'utf8'));
  throw new Error('Word(.docx), PDF, 텍스트(.txt, .md) 파일만 올릴 수 있어요.');
}

module.exports = { parseFile, parseText, htmlToBlocks };
