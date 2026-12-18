'use strict';
/**
 * 책자 HTML — A5 판형, 표지 · 판권 · 차례 · 장 표지 · 본문. Electron(Chromium)의 printToPDF 로 PDF 가 된다.
 * 글꼴은 프로그램에 들어 있는 본명조 계열(Noto Serif KR) · 본고딕 계열(Noto Sans KR)을 쓴다.
 */
const D = require('./designs');

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** **굵게** · *기울임* 을 태그로 (먼저 이스케이프) */
/** 곧은 따옴표를 둥근 따옴표로 */
const smart = (s) => String(s ?? '').replace(/(^|[\s(\[])"/g, '$1“').replace(/"/g, '”').replace(/(^|[\s(\[])'/g, '$1‘').replace(/'/g, '’');
const inline = (s) => esc(smart(s)).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');
/** 책자 디자인 테마 — 책자마다 다른 개성을 주려고 표지·장 표지·색·글꼴 조합을 바꾼다 (booklet.css 의 .theme-*) */
const THEMES = {
  wave: { name: '물결', desc: '짙은 청록 표지, 가는 숫자의 장 표지' },
  dawn: { name: '새벽', desc: '따뜻한 자줏빛 표지, 명조 제목, 큰 장 번호' },
  field: { name: '들판', desc: '올리브 녹색, 굵은 고딕 제목, 위쪽 정렬 표지' },
  ink: { name: '먹', desc: '흰 표지에 검은 글자, 붉은 선 하나로 절제된 느낌' },
};
const db = (b) => ` data-b="${esc(b.id)}"`;
const two = (n) => String(n).padStart(2, '0');

/** 성경 인용 끝의 출처 "(요 3:16)" 를 떼어 오른쪽에 따로 놓는다 */
function splitReference(text) {
  const m = String(text).match(/^(.*?)[\s—–-]*[(（]([^()（）]{2,40}\d+\s*[:장]\s*\d+[^()（）]*)[)）]\s*\.?$/);
  return m ? { body: m[1].trim(), ref: m[2].trim() } : { body: text, ref: '' };
}

function renderBlocks(blocks) {
  const out = [];
  let i = 0;
  let q = 0;
  while (i < blocks.length) {
    const b = blocks[i];
    const text = b.ko || b.src;
    if (b.type === 'heading') { i++; continue; } // 장 표지에서 이미 씀
    if (b.type === 'list') {
      const items = [];
      const ordered = !!b.ordered;
      while (i < blocks.length && blocks[i].type === 'list') { items.push(`<li${db(blocks[i])}>${inline(blocks[i].ko || blocks[i].src)}</li>`); i++; }
      out.push(`<${ordered ? 'ol' : 'ul'} class="list">${items.join('')}</${ordered ? 'ol' : 'ul'}>`);
      continue;
    }
    if (b.type === 'question') {
      const items = [];
      while (i < blocks.length && blocks[i].type === 'question') { q++; items.push(`<li${db(blocks[i])}><span class="qn">${q}</span><span>${inline(blocks[i].ko || blocks[i].src)}</span></li>`); i++; }
      out.push(`<section class="questions"><h4 class="label">함께 나누기</h4><ol>${items.join('')}</ol></section>`);
      continue;
    }
    if (b.type === 'subheading') out.push(`<h3 class="sub"${db(b)}>${inline(text)}</h3>`);
    else if (b.type === 'scripture') {
      const { body, ref } = splitReference(text);
      out.push(`<blockquote class="scripture"${db(b)}><p>${inline(body)}</p>${ref ? `<cite>${esc(ref)}</cite>` : ''}</blockquote>`);
    } else if (b.type === 'quote') out.push(`<blockquote class="quote"${db(b)}><p>${inline(text)}</p></blockquote>`);
    else if (b.type === 'note') out.push(`<aside class="note"${db(b)}><h4 class="label">인도자 노트</h4><p>${inline(text.replace(/^(\*\*)?(인도자\s*(노트|팁)|노트|팁)(\*\*)?\s*[:.]?\s*/, ''))}</p></aside>`);
    else out.push(`<p class="body"${db(b)}>${inline(text)}</p>`);
    i++;
  }
  return out.join('\n');
}

/** A5 책자의 과·장 수 (차례 줄 수) — 디자인 미리보기가 앞 장만 짤 때도 표지 숫자는 책 전체로 */
function unitCount(project) {
  const chapters = project.sections.filter(s => s.blocks.some(b => b.type !== 'heading' || b.ko || b.src));
  const groups = require('./modulepack').bookletGroups(project, chapters);
  return groups ? groups.filter(g => !g.loose).length : chapters.length; // 과에 들지 않은 머리말·부록 장은 세지 않는다
}

function buildBookletHtml(project, { fontCss = [], css = '', coverCount = null, coverPhoto = '' } = {}) {
  const meta = Object.assign({ subtitle: '', series: '', originalCredit: 'Word of Life Fellowship', team: '월코 미디어·소스 팀', edition: '' }, project.booklet || {});
  const title = meta.title || project.titleKo || project.title;
  // 「디자인 만들기」로 고른 디자인이 있으면 그 색·모양, 없으면 기본 테마 넷 중 하나
  const design = D.bookDesign(meta);
  const bodyClass = design ? `theme-custom ${D.designClasses(design)}` : `theme-${esc(THEMES[meta.theme] ? meta.theme : 'wave')}`;
  const year = new Date().getFullYear();
  const chapters = project.sections.filter(s => s.blocks.some(b => b.type !== 'heading' || b.ko || b.src));
  const headingOf = (s) => s.blocks.find(b => b.type === 'heading');
  const chapterTitle = (s) => {
    const h = headingOf(s);
    return h ? (h.ko || h.src) : (s.titleKo || s.title);
  };
  // 모듈 책은 공과와 같은 12과로 차례를 짜고, 문서·장은 과 안의 소제목으로 (차례가 장 수만큼 길어지지 않게)
  const groups = require('./modulepack').bookletGroups(project, chapters);
  const ROLE = { lesson: '교사용 대본', leader: '소그룹 인도 가이드', student: '학생 노트', parent: '부모님 편지' };
  // 소제목: 역할 · 장 제목. 과 제목에 이미 든 장 제목이면 역할만, 장을 나눈 뒤쪽 조각이면 「(이어서)」
  const secLabel = (s, unitTitle) => {
    const h = headingOf(s);
    let t = h ? (h.ko || h.src) : String(s.titleKo || s.title || '').split(' · ').pop();
    if (s._of && !h) t += ' (이어서)';
    if (!ROLE[s.role]) return t;
    return t && String(unitTitle || '').includes(t) ? ROLE[s.role] : `${ROLE[s.role]} · ${t}`;
  };
  // 번호는 공과·강의안과 맞게 12과 번호 그대로 (모듈 과에 들지 않은 장은 번호 없이)
  // (unitCount 와 같은 셈 — 큰 숫자 표지의 숫자)
  const units = groups
    ? groups.map(g => (g.loose ? { no: '', title: chapterTitle(g.sections[0]), head: headingOf(g.sections[0]), sections: g.sections, loose: true } : { no: two(g.no), title: g.title, sections: g.sections }))
    : chapters.map((s, i) => ({ no: two(i + 1), title: chapterTitle(s), head: headingOf(s), sections: [s], loose: true }));
  const unitBody = (u) => {
    if (u.loose) return renderBlocks(u.sections[0].blocks);
    if (!u.sections.length) return '<p class="body empty-unit">이 과에 따로 넣을 원문이 없어요. 앞뒤 과와 함께 다뤄요.</p>';
    return u.sections.map(s => `<h3 class="sec"${headingOf(s) ? db(headingOf(s)) : ''}>${inline(secLabel(s, u.title))}</h3>\n${renderBlocks(s.blocks)}`).join('\n');
  };
  const toc = units.map(u => `<li><span class="num">${u.no}</span><span class="t">${inline(u.title)}</span></li>`).join('');
  const body = units.map(u => `
<section class="chapter">
  <header class="opener">
    <div class="no">${u.no}</div>
    <h2${u.head ? db(u.head) : ''}>${inline(u.title)}</h2>
  </header>
  ${unitBody(u)}
</section>`).join('\n');

  return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><title>${esc(title)}</title>
${fontCss.map(h => `<link rel="stylesheet" href="${esc(h)}">`).join('\n')}
<style>${css}${design ? `\n${D.designRootCss(design)}` : ''}</style></head>
<body class="${bodyClass}">
<section class="cover${design ? D.titleFit(title) : ''}">
${design ? D.coverArt(coverCount == null ? (groups ? units.filter(u => !u.loose).length : units.length) : coverCount, coverPhoto) : ''}
  <div class="cover-top">${meta.series ? `<span class="series">${esc(meta.series)}</span>` : ''}</div>
  <div class="cover-main">
    <h1>${inline(title)}</h1>
    ${meta.subtitle ? `<p class="subtitle">${inline(meta.subtitle)}</p>` : ''}
  </div>
  <div class="cover-foot"><span>${esc(meta.team)}</span><span class="org">Word of Life Korea</span></div>
</section>
<section class="front colophon">
  <div class="colophon-inner">
    <p class="ct">${inline(title)}</p>
    ${meta.subtitle ? `<p>${inline(meta.subtitle)}</p>` : ''}
    <dl>
      <dt>원저작</dt><dd>${esc(meta.originalCredit)}${project.sourceName ? ` · ${esc(project.sourceName)}` : ''}</dd>
      <dt>번역·편집</dt><dd>${esc(meta.team)}</dd>
      <dt>펴낸 곳</dt><dd>워드오브라이프 코리아 (월코)</dd>
      <dt>펴낸 해</dt><dd>${year}${meta.edition ? ` · ${esc(meta.edition)}` : ''}</dd>
    </dl>
    <p class="small">이 책에 인용한 성경은 대한성서공회 『성경전서 개역개정판』을 따랐습니다.<br>이 책은 사역 현장에서 쓰도록 월코가 한국어로 옮기고 다시 엮었습니다.</p>
  </div>
</section>
<section class="front toc">
  <h2 class="toc-title">차례</h2>
  <ol>${toc}</ol>
</section>
${body}
</body></html>`;
}

module.exports = { unitCount, THEMES, buildBookletHtml, renderBlocks, splitReference, inline };
