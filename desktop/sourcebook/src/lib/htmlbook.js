'use strict';
/**
 * WOLKO 책 HTML 규약 v1 (instructions/WOLKO 책 HTML 규약) — 리소스 개발 프로젝트가 NAS 에 올리는 HTML 책 폴더.
 *   <책 폴더>/html/book.json  { format: 'wolko-book/1', title, editions: [{ id, label, file }], style }
 *   <책 폴더>/html/style.css  :root { --main --accent --ink --paper --page-w --page-h --bleed … }
 *   <책 폴더>/html/<판 이름>.html  section.page · article.lesson[data-lesson][data-title] · 고칠 글 [data-id] · 그림 [data-slot]
 * 앱은 판 HTML 을 그대로 띄우고, 고친 글은 { data-id: 글(HTML 조각) } 으로 모든 판의 같은 id 에 얹는다.
 * 여기는 DOM 없이(앱 본체) 쓰는 순수한 도우미만 둔다.
 */
const FORMAT = 'wolko-book/1';
const EDITIONS = {
  '12w-teacher': '12주 교사용', '12w-elementary': '12주 초등용', '12w-youth': '12주 중고등용',
  '4w-teacher': '4주 교사용', '4w-elementary': '4주 초등용', '4w-youth': '4주 중고등용',
};
const ORDER = Object.keys(EDITIONS);
const VOID = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'wbr', 'source', 'col', 'area', 'base', 'embed', 'track']);
const INLINE = ['b', 'strong', 'i', 'em', 'br', 'span', 'sup', 'sub', 'u', 'small', 'mark'];

const okName = (s) => typeof s === 'string' && s.length > 0 && s.length < 200 && !/[\\/\x00-\x1f]|^\.|\.\./.test(s);
/** book.json 을 읽어 쓸 값만. 꼴이 틀리면 throw */
function parseBook(text) {
  let b;
  try { b = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { throw new Error('book.json 을 읽지 못했어요 (JSON 꼴이 아니에요).'); }
  if (!b || b.format !== FORMAT) throw new Error(`book.json 의 format 이 "${FORMAT}" 가 아니에요.`);
  const seen = new Set();
  const editions = (Array.isArray(b.editions) ? b.editions : [])
    .filter(e => e && typeof e.id === 'string' && okName(e.file) && /\.html?$/i.test(e.file) && !seen.has(e.id) && seen.add(e.id))
    .map(e => ({ id: e.id.slice(0, 40), label: String(e.label || EDITIONS[e.id] || e.id).slice(0, 40), file: e.file }))
    .sort((x, y) => (ORDER.indexOf(x.id) < 0 ? 99 : ORDER.indexOf(x.id)) - (ORDER.indexOf(y.id) < 0 ? 99 : ORDER.indexOf(y.id)));
  if (!editions.length) throw new Error('book.json 에 판(editions)이 없어요.');
  const str = (v, n = 200) => (typeof v === 'string' ? v.slice(0, n) : '');
  const cover = typeof b.cover === 'string' && coverRel(b.cover) ? b.cover : '';
  // 훈련 순서 (사용자 2026-12-20): 책장이 이 숫자 순으로 놓는다. 1 부터, 없으면 0 (맨 뒤)
  const order = Number.isInteger(b.order) && b.order > 0 && b.order < 1000 ? b.order : 0;
  // 영어 원 모듈 이름 (사용자 2026-12-20): 책장 카드 제목 아래 작게. 책 본문·표지에는 쓰지 않는다
  const originalTitle = str(b.originalTitle, 120).trim();
  return { cover, order, originalTitle, format: FORMAT, title: str(b.title), subtitle: str(b.subtitle), module: str(b.module), series: str(b.series), updated: str(b.updated, 40), style: okName(b.style) ? b.style : 'style.css', editions };
}

/** 여는 태그 안의 속성 값 */
function attr(tagText, name) {
  const m = tagText.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null;
}
/**
 * [data-id] 요소들: [{ id, tag, open: [여는 태그 시작, 끝], start, end(안쪽 글 자리), inner }].
 * 같은 이름 태그가 안에 겹쳐 있어도 짝을 맞춰 끝을 찾는다. 주석·스크립트·스타일 안은 건너뛴다
 */
function scanIds(html) {
  const s = String(html);
  const out = [];
  const re = /<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>|<([a-zA-Z][\w-]*)\b[^>]*?\sdata-id\s*=[^>]*>/gi;
  let m;
  while ((m = re.exec(s))) {
    if (!m[2]) continue;
    const tag = m[2].toLowerCase();
    const id = attr(m[0], 'data-id');
    if (!id || VOID.has(tag) || m[0].endsWith('/>')) continue;
    const start = m.index + m[0].length;
    const t = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
    t.lastIndex = start;
    let depth = 1, end = -1, close = -1, n;
    while ((n = t.exec(s))) {
      if (n[0].endsWith('/>')) continue;
      depth += n[1] ? -1 : 1;
      if (depth === 0) { end = n.index; close = n.index + n[0].length; break; }
    }
    if (end < 0) continue;
    out.push({ id, tag, start, end, inner: s.slice(start, end) });
    re.lastIndex = close; // data-id 안에 data-id 는 없다 (규약) — 짝 뒤로
  }
  return out;
}

/** HTML 조각의 보이는 글 (태그 빼고, 흔한 이름 문자 풀고, 띄어쓰기 하나로) */
function textOf(inner) {
  return String(inner).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t\r\f\v]+/g, ' ').replace(/ *\n */g, '\n').trim();
}
const escText = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/**
 * 사람이 고친 글을 넣을 HTML 조각으로: 허용한 인라인 태그(<b> <i> <br> <span class> …)만 남기고 나머지는 글자로.
 * 줄바꿈은 <br>. 속성은 class 하나만 남긴다
 */
function sanitize(value) {
  const s = String(value == null ? '' : value).replace(/\r\n?/g, '\n');
  const parts = s.split(/(<\/?[a-zA-Z][^>]*>)/);
  return parts.map((p, i) => {
    if (i % 2 === 0) return p.replace(/&(?!(?:[a-zA-Z]+|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
    const m = p.match(/^<(\/?)([a-zA-Z]+)\b([^>]*)>$/);
    const tag = m && m[2].toLowerCase();
    if (!m || !INLINE.includes(tag)) return escText(p);
    if (m[1]) return tag === 'br' ? '' : `</${tag}>`;
    if (tag === 'br') return '<br>';
    const cls = attr(` ${m[3]}`, 'class');
    return cls && /^[\w\s-]{1,80}$/.test(cls) ? `<${tag} class="${cls}">` : `<${tag}>`;
  }).join('');
}
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
/**
 * 고친 글을 얹는다: { 열쇠: 조각 } — 같은 id 가 여러 곳이면 모두.
 * ed·units(unitsOf 결과)를 주면 판마다 글이 다른 id 는 그 판의 토막 열쇠(「판 id/글 id」)로 찾는다
 */
function applyIds(html, ids, ed, units) {
  if (!ids || !Object.keys(ids).length) return String(html);
  const keyOf = new Map();
  if (ed && units) for (const u of units) if (u.eds.includes(ed)) keyOf.set(u.id, u.key);
  let s = String(html);
  for (const u of scanIds(s).reverse()) {
    const k = keyOf.get(u.id) || u.id;
    if (has(ids, k)) s = s.slice(0, u.start) + ids[k] + s.slice(u.end);
  }
  return s;
}

/** <script> 와 on… 속성을 뺀다 (규약: 스크립트 없음. 앱은 띄우기 전에 한 번 더 지운다) */
function stripScripts(html) {
  return String(html).replace(/<script\b[\s\S]*?<\/script\s*>/gi, '').replace(/<script\b[^>]*\/?>/gi, '')
    .replace(/(<[a-zA-Z][^>]*?)\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '$1');
}
/**
 * html/ 안 스타일시트(<link rel=stylesheet href="style.css">)를 <style> 로 넣는다 — 디자인 색 바꾸기(findesign)가 :root 변수를 찾게.
 * read(name) → 글 | null. 바깥 주소·폴더 밖은 그대로 둔다
 */
function inlineCss(html, read) {
  return String(html).replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/rel\s*=\s*["']?stylesheet/i.test(tag)) return tag;
    const href = attr(tag, 'href');
    if (!href || /^[a-z]+:|^\/|\.\./i.test(href)) return tag;
    const css = read(href.split(/[?#]/)[0]);
    return css == null ? tag : `<style data-from="${escText(href)}">\n${String(css).replace(/<\/style/gi, '<\\/style')}\n</style>`;
  });
}
/** 과 목록 (첫 판에서): [{ no, title }] */
function lessonsOf(html) {
  const out = [];
  const re = /<article\b[^>]*class\s*=\s*["'][^"']*\blesson\b[^>]*>/gi;
  let m;
  while ((m = re.exec(String(html)))) {
    const no = Number(attr(m[0], 'data-lesson'));
    out.push({ no: Number.isFinite(no) ? no : out.length + 1, title: attr(m[0], 'data-title') || '', unit: '' });
  }
  return out;
}
/**
 * 「결정 필요」 표시: data-review="사유" 가 달린 요소들 [{ reason, id }] (리소스 개발 쪽이 미정인 곳에 기본값으로 만들고 남긴다).
 * 값이 비어 있으면 사유는 '결정 필요'
 */
/** data-review 값의 사유: 앞의 「결정 필요:」는 떼고, 비면 '결정 필요' */
function reviewReason(v) {
  return textOf(v || '').replace(/^결정\s*필요\s*[:：·-]?\s*/, '').slice(0, 200) || '결정 필요';
}
function reviewsOf(html) {
  const out = [];
  const re = /<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>|<[a-zA-Z][\w-]*\b[^>]*?\sdata-review(?=[\s=>/])[^>]*>/gi;
  let m;
  while ((m = re.exec(String(html)))) {
    if (m[0].startsWith('<!--') || m[1]) continue;
    out.push({ reason: reviewReason(attr(m[0], 'data-review')), id: attr(m[0], 'data-id') || '' });
  }
  return out;
}
/** 재단 여백(mm)·디자인 색 변수를 덮어쓰는 <style> 를 </head> 앞에 */
function withVars(html, vars) {
  const list = Object.entries(vars || {}).filter(([k, v]) => /^--[\w-]+$/.test(k) && v != null && /^[#\w\s().,%-]+$/.test(String(v)) && !/url|expression/i.test(String(v)));
  if (!list.length) return String(html);
  const css = `<style data-wolko-vars>:root{${list.map(([k, v]) => `${k}:${v}`).join(';')}}</style>`;
  return /<\/head>/i.test(html) ? String(html).replace(/<\/head>/i, `${css}</head>`) : css + html;
}

/**
 * 책 하나의 글 토막: 모든 판의 [data-id] 를 id 하나에 한 토막으로 (같은 id 는 판이 달라도 같은 글 — 고치면 모든 판에).
 * 같은 id 인데 판마다 글이 다르면(규약 밖이지만) 글마다 토막을 따로 두고, 둘째부터는 열쇠를 「판 id/글 id」로 — 한 판을 고쳐 다른 판 글을 덮지 않게.
 * 앱의 글 토막 꼴과 같은 모양: [{ f: 'html', s: 차례, t: 보이는 글, html: 조각, id, key, line, eds: [판 id] }]
 */
function unitsOf(outputs) {
  const list = [];
  const by = new Map(); // id → [토막]
  for (const o of outputs || []) for (const u of scanIds(o.html)) {
    const t = textOf(u.inner);
    const same = by.get(u.id) || [];
    let x = same.find(v => v.t === t);
    if (!x) {
      const key = same.length ? `${o.name}/${u.id}` : u.id;
      x = { f: 'html', s: list.length, t, html: u.inner, id: u.id, key, line: same.length ? `${u.id} (${o.name})` : u.id, eds: [] };
      list.push(x); same.push(x); by.set(u.id, same);
    }
    if (!x.eds.includes(o.name)) x.eds.push(o.name);
  }
  return list;
}

/**
 * 책 폴더가 가진 표지 그림 (2026-12-19 결정): book.json 의 cover, 없으면 html/images/cover.png·jpg·jpeg·webp.
 * 있으면 앱은 그 그림을 그대로 쓴다 (책장 카드 전체·첫 쪽). has(상대 경로) → 있는지
 */
const COVER_NAMES = ['images/cover.png', 'images/cover.jpg', 'images/cover.jpeg', 'images/cover.webp'];
function coverRel(p) {
  const parts = String(p || '').split('/');
  return parts.length <= 2 && parts.every(okName) && /\.(png|jpe?g|webp)$/i.test(String(p));
}
function bookCoverPath(book, has) {
  if (book && book.cover && coverRel(book.cover) && has(book.cover)) return book.cover;
  return COVER_NAMES.find(has) || '';
}
/** :root 의 색 변수 (--main 따위) — 없으면 '' */
function cssVar(html, name) {
  const m = String(html).match(new RegExp(`${name.replace(/[-]/g, '\\-')}\\s*:\\s*(#[0-9a-fA-F]{3,8})\\b`));
  return m ? m[1] : '';
}
/**
 * 표지 그림을 첫 쪽(속표지) 위쪽에 얹는다 (2026-12-19). 그림 아래로 속표지 글을 내리고, 쪽 머리글은 감춘다. 글은 HTML 그대로.
 * full: 책 폴더의 완성 표지(제목·로고가 그림 안에 있음)는 첫 쪽 전체에 그대로 보인다. 잘리거나 제목이 두 번 나오지 않게.
 * url 은 file:/data: 주소만. 첫 section.page 가 없으면 그대로
 */
function withCover(html, url, { full = false } = {}) {
  const s = String(html);
  if (!/^(file:|data:image\/)/.test(String(url || ''))) return s;
  const m = s.match(/<section\b[^>]*class\s*=\s*(["'])([^"']*\bpage\b[^"']*)\1[^>]*>/i);
  if (!m) return s;
  const safe = String(url).replace(/"/g, '%22').replace(/[<>]/g, '');
  const tag = m[0].replace(m[2], `${m[2]} ${full ? 'wolko-full-cover' : 'wolko-has-cover'}`);
  const fig = `<figure class="wolko-cover-art" data-slot="cover-art"><img src="${safe}" alt=""></figure>`;
  const css = full ? `<style data-wolko-cover>
section.page.wolko-full-cover{position:relative;overflow:hidden}
section.page.wolko-full-cover>*:not(.wolko-cover-art){visibility:hidden}
section.page.wolko-full-cover>.wolko-cover-art{position:absolute;inset:0;margin:0;z-index:5}
section.page.wolko-full-cover>.wolko-cover-art img{display:block;width:100%;height:100%;object-fit:cover}
</style>` : `<style data-wolko-cover>
section.page.wolko-has-cover{padding-top:calc(var(--page-h,257mm) * 0.47) !important}
section.page.wolko-has-cover>.run{display:none}
section.page.wolko-has-cover .tp{padding-top:0}
section.page.wolko-has-cover>*:not(.wolko-cover-art){position:relative;z-index:1}
.wolko-cover-art{position:absolute;left:0;right:0;top:0;height:calc(var(--page-h,257mm) * 0.44);margin:0;z-index:0;overflow:hidden}
.wolko-cover-art img{display:block;width:100%;height:100%;object-fit:cover}
.wolko-cover-art::after{content:"";position:absolute;left:0;right:0;bottom:0;height:22%;background:linear-gradient(to bottom,transparent,var(--paper,#F8F4EC))}
</style>`;
  let out = s.slice(0, m.index) + tag + fig + s.slice(m.index + m[0].length);
  out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, `${css}</head>`) : css + out;
  return out;
}

/**
 * NAS book.json 과 책장 책이 다른 것: 제목·부제·시리즈·판 이름 목록 (2026-12-20). 같으면 null.
 * book.json 에 제목이 없으면 책장 제목을 그대로 둔다
 */
function bookFacts(book, project) {
  if (!book || !project) return null;
  const bk = project.booklet || {};
  const was = (project.finished && Array.isArray(project.finished.editions)) ? project.finished.editions : [];
  const title = book.title || ''; // 비었으면 책장 제목(앱에서 고친 것 포함)을 건드리지 않는다
  const editions = (book.editions || []).map(e => e.label);
  const editionsChanged = editions.join('\n') !== was.join('\n');
  const titleChanged = !!title && (title !== (project.titleKo || project.title || '') || title !== (bk.title || ''));
  const order = book.order || 0;
  const originalTitle = book.originalTitle || '';
  const same = !titleChanged && (book.subtitle || '') === (bk.subtitle || '') && (book.series || '') === (bk.series || '') && !editionsChanged
    && order === ((project.finished && project.finished.order) || 0)
    && originalTitle === ((project.finished && project.finished.originalTitle) || '');
  return same ? null : { title, subtitle: book.subtitle || '', series: book.series || '', editions, editionsChanged, order, originalTitle };
}

/**
 * 고친 글에서 바뀐 부분 (2026-12-20, 다른 판·다른 책에서 같은 글 찾기). 앞뒤 같은 곳을 떼고 남은 것.
 * 한두 글자만 바뀌었으면(「사랑」→「사람」) 낱말 끝까지 넓힌다 — 「랑」만으로 찾으면 엉뚱한 곳이 걸린다.
 * 넣기만 했거나 지우기만 해서 찾을 말이 없으면 null
 */
function changeSpan(before, after) {
  const a = String(before || ''), b = String(after || '');
  if (!a || a === b) return null;
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let q = 0;
  while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  if (a.length - p - q === 0) return null; // 넣기만 한 고침
  const cut = (x) => /[\s.,!?;:·…"'“”‘’()「」『』\[\]]/.test(x);
  if (Math.min(a.length - p - q, b.length - p - q) < 2) {
    while (p > 0 && !cut(a[p - 1])) p--;
    while (q > 0 && !cut(a[a.length - q])) q--;
  }
  const old = a.slice(p, a.length - q), neu = b.slice(p, b.length - q);
  if (old.trim().length < 2) return null;
  return { old, neu };
}
/** 다른 글에 같은 고침을 얹은 안: 바뀐 부분이 있으면 모두 바꾸고, 글 전체가 고치기 전 글과 같으면 고친 뒤 글로. 해당 없으면 null */
function rippleText(t, before, after) {
  const x = String(t || '');
  if (!x || x === after) return null;
  if (x === before) return after;
  const sp = changeSpan(before, after);
  if (!sp || !x.includes(sp.old)) return null;
  const next = x.split(sp.old).join(sp.neu);
  return next === x ? null : next;
}
/** 두 글이 얼마나 닮았는지 (글자 두 개씩 묶음이 겹치는 정도, 0~1). Claude 에게 보낼 후보를 고를 때만 쓴다 */
function likeness(a, b) {
  const grams = (s) => { const g = new Set(); const t = String(s || '').replace(/\s+/g, ''); for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2)); return g; };
  const x = grams(a), y = grams(b);
  if (!x.size || !y.size) return 0;
  let n = 0;
  for (const g of x) if (y.has(g)) n++;
  return n / Math.min(x.size, y.size);
}

module.exports = { changeSpan, rippleText, likeness, bookFacts, bookCoverPath, COVER_NAMES, withCover, cssVar, FORMAT, EDITIONS, parseBook, scanIds, textOf, sanitize, applyIds, stripScripts, inlineCss, lessonsOf, reviewsOf, reviewReason, withVars, unitsOf, attr };
