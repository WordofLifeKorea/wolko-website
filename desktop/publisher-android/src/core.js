'use strict';
/**
 * WOLKO Publisher 안드로이드 — 화면과 상관없는 계산 (node --test 로 확인한다).
 * HTML 책 규약·고친 글 얹기·NAS 「앱 수정본」 글은 데스크톱 앱의 것을 그대로 쓴다 (같은 책을 같은 규칙으로 고치게).
 */
const H = require('../../sourcebook/src/lib/htmlbook');
const EN = require('../../sourcebook/src/lib/editednas');
const { edGroups } = require('../../sourcebook/src/lib/edgroups'); // 판 이름 묶음 (데스크톱 판 고르기와 같은 규칙)
const { byOrder } = require('../../sourcebook/src/lib/bookorder'); // 훈련 순서 (book.json order) → 제목

const HTML_PREFIX = 'html:'; // 데스크톱과 같은 원고 폴더 이름 (main.js HTML_PREFIX)
const flat = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** 책장: NAS 책 폴더가 있는 HTML 책만 (이 컴퓨터 폴더로 꽂은 책·PDF 완성본·번역 책은 폰에서 열지 않는다), 제목 차례 */
function htmlShelf(books) {
  return (Array.isArray(books) ? books : [])
    .filter(b => b && b.html === true && typeof b.fromPath === 'string' && b.fromPath)
    .sort(byOrder);
}
/** 책의 NAS 책 폴더 (Translations 아래). 폰에서 열 수 없는 책이면 '' */
function refOf(project) {
  const f = project && project.finished;
  if (!f || !f.html || f.local || f.localDir || typeof f.ref !== 'string') return '';
  return f.ref;
}
const idsOf = (project) => (project && project.manuscript && project.manuscript.ids) || {};

/** 판 HTML·스타일이 html/ 안에서 부르는 파일들 (그림·글꼴). 바깥 주소·폴더 밖은 뺀다 */
function relRefs(text) {
  const out = new Set();
  const add = (u) => {
    const p = String(u || '').trim().replace(/^\.\//, '').split(/[?#]/)[0];
    if (p && !/^[a-z][a-z0-9+.-]*:|^\/|^#|\.\./i.test(p)) out.add(p);
  };
  const s = String(text);
  for (const m of s.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi)) add(m[2]);
  for (const m of s.matchAll(/<(?:img|source|image)\b[^>]*?\s(?:src|href|xlink:href)\s*=\s*(["'])([^"']+)\1/gi)) add(m[2]);
  return [...out];
}
/** 앱 안에 함께 든 글꼴 (www/fonts) — 책마다 3~4MB 를 폰 데이터로 받지 않게 */
const BUNDLED_FONTS = ['Pretendard-ExtraLight', 'Pretendard-Light', 'Pretendard-Regular', 'Pretendard-Medium', 'Pretendard-SemiBold', 'Pretendard-Bold'];
const isBundledFont = (p) => BUNDLED_FONTS.some(n => p === `fonts/${n}.woff2`);

/**
 * 책 열기 (데스크톱 openSource 의 HTML 책과 같게): book.json·판 HTML 글 → { book, outputs, units }.
 * read(파일 이름) → 글 | null
 */
function openBook(bookJson, read) {
  const book = H.parseBook(bookJson);
  const outputs = [];
  for (const e of book.editions) {
    const raw = read(e.file);
    if (raw != null) outputs.push({ name: e.id, label: e.label, file: e.file, html: H.inlineCss(H.stripScripts(raw), read) });
  }
  if (!outputs.length) throw new Error('book.json 에 적힌 판 HTML 파일이 html 폴더에 없어요.');
  return { book, outputs, units: H.unitsOf(outputs) };
}

/** 판(ed) 안의 data-id → 토막 열쇠 (판마다 글이 다른 id 는 「판 id/글 id」) */
function keyMap(info, ed) {
  const m = new Map();
  for (const u of info.units) if (u.eds.includes(ed) && !m.has(u.id)) m.set(u.id, u.key);
  return m;
}
const unitIndex = (info, key) => info.units.findIndex(u => u.key === key);
/** 토막 하나의 지금 글 (고친 글이 있으면 그것) */
function unitNow(project, info, s) {
  const u = info.units[s];
  if (!u) return null;
  const ids = idsOf(project);
  return has(ids, u.key) ? { html: ids[u.key], t: H.textOf(ids[u.key]), edited: true } : { html: u.html, t: u.t, edited: false };
}

/** 판 하나를 띄울 HTML: 고친 글을 얹고, 책 폴더 표지(full) 또는 앱에서 고른 표지를 첫 쪽에 (그림 주소는 나중에 바꿀 자리표) */
const COVER_MARK = 'data:image/png;base64,V09MS09DT1ZFUg';
function editionHtml(project, info, ed, { coverRel = '', picked = false } = {}) {
  const o = info.outputs.find(x => x.name === ed) || info.outputs[0];
  let h = H.applyIds(o.html, idsOf(project), o.name, info.units);
  if (coverRel) { if (!h.includes(coverRel)) h = H.withCover(h, COVER_MARK, { full: true }); }
  else if (picked) h = H.withCover(h, COVER_MARK);
  return h;
}

/**
 * 글 하나 고치기 (데스크톱 saveHtmlUnit 과 같은 규칙). project 는 서버의 지금 판.
 * seen: 고치기 시작할 때 보던 글 — 그사이 다른 분이 다른 글로 바꿨으면 { conflict: { theirs } } (force 면 덮어쓴다).
 * @returns {{ error } | { conflict } | { project, text, changed }}
 */
function applyEdit(project, info, s, value, { seen, force = false, now = new Date().toISOString() } = {}) {
  const ms = project && project.manuscript;
  if (ms && (ms.lessons || (ms.edits && ms.edits.length) || (ms.folder && ms.folder !== HTML_PREFIX + refOf(project)))) {
    return { error: '이 책은 컴퓨터에서 다른 원고로 고친 적이 있어 폰에서는 고칠 수 없어요. 컴퓨터의 WOLKO Publisher 에서 고쳐 주세요.' };
  }
  const u = info.units[s];
  if (!u) return { error: '이 글을 HTML 책에서 찾지 못했어요. NAS 책이 바뀌었을 수 있어요.' };
  const raw = String(value == null ? '' : value).replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').trim();
  if (!raw) return { error: '빈 글로는 바꿀 수 없어요. 지우려면 리소스 개발 쪽에서 HTML 을 고쳐야 해요.' };
  if (raw.length > 5000) return { error: '글이 너무 길어요.' };
  const frag = H.sanitize(raw);
  const t = H.textOf(frag);
  const cur = unitNow(project, info, s);
  if (!force && typeof seen === 'string' && flat(cur.t) !== flat(seen) && flat(cur.t) !== flat(t)) return { conflict: { theirs: cur.t } };
  const p = JSON.parse(JSON.stringify(project));
  const ids = { ...idsOf(p) };
  const before = JSON.stringify(ids);
  if (t === u.t) delete ids[u.key]; else ids[u.key] = frag;
  if (JSON.stringify(ids) === before) return { project, text: t, changed: false };
  const first = !Object.keys(idsOf(project)).length && !(project.manuscript && (project.manuscript.lessons || (project.manuscript.edits && project.manuscript.edits.length)));
  const folder = (p.manuscript && p.manuscript.folder) || HTML_PREFIX + refOf(p);
  p.manuscript = { folder, kind: 'html', ids, editedAt: now };
  if (!Array.isArray(p.log)) p.log = [];
  if (first && Object.keys(ids).length) p.log.push({ at: now, text: `HTML 책 글을 앱에서 고치기 시작함 (NAS ${refOf(p)}/html)` });
  return { project: p, text: t, changed: true };
}

/** NAS 「앱 수정본」에 쓸 파일들 (데스크톱 nasEditedFiles 의 HTML 책과 같다) */
function nasFiles(project, info, when = new Date().toLocaleString('ko-KR')) {
  const ref = refOf(project);
  return EN.htmlFiles({ title: project.titleKo || project.title || ref, folder: ref, when, units: info.units, ids: idsOf(project) });
}

/** 함께 보는 분들 (나 빼고): { seeing: [이름], editing: Map<열쇠, [이름]> } */
function othersOn(viewers, me) {
  const list = (Array.isArray(viewers) ? viewers : []).filter(v => v && v.email !== me);
  const editing = new Map();
  for (const v of list) if (v.editing) editing.set(v.editing, [...(editing.get(v.editing) || []), v.name]);
  return { seeing: [...new Set(list.map(v => v.name))], editing };
}
const editingKey = (s) => `html:${s}`; // 데스크톱과 같은 「고치는 중」 열쇠 (f:s)

module.exports = { edGroups, htmlShelf, refOf, idsOf, relRefs, isBundledFont, BUNDLED_FONTS, openBook, keyMap, unitIndex, unitNow, editionHtml, COVER_MARK, applyEdit, nasFiles, othersOn, editingKey, flat, H };
