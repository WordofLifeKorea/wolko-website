/**
 * WOLKO Publisher 안드로이드 화면: 로그인 → 팀 책장(HTML 책) → 책 읽기·글 고치기.
 * 데스크톱 앱과 같은 서버 책장을 쓴다: 고친 글은 책(D1)의 manuscript.ids 에, NAS 「앱 수정본」에도 같은 꼴로.
 */
import { App } from '@capacitor/app';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { FileOpener } from '@capawesome-team/capacitor-file-opener';
import { createApi, SERVER } from './api.js';
import * as C from './core.js';
import { checkUpdate, fileUrl, toBase64 } from './update.js';

const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0'; // build.mjs 가 package.json 판을 넣는다

const $ = (s) => document.querySelector(s);
const LS = { token: 'wp.token', email: 'wp.email', device: 'wp.device', zoom: 'wp.zoom', ed: 'wp.ed.' };
const POLL_MS = 5000; // 다른 분이 고친 글 받기 (데스크톱과 같은 5초)
const PRESENCE_MS = 30000;

let token = localStorage.getItem(LS.token) || '';
let me = localStorage.getItem(LS.email) || '';
const device = localStorage.getItem(LS.device) || (() => { const d = `android-${crypto.randomUUID()}`; localStorage.setItem(LS.device, d); return d; })();
const api = createApi({ getToken: () => token });

let books = [];
let book = null; // { id, rev, project, ref, info, files, coverUrl, coverRel, picked, ed, blobs: Map, applied: Map }
let editing = null; // { s, seen }
let userZoom = Number(localStorage.getItem(LS.zoom)) || 1;
let pollTimer = null, presenceTimer = null, nasTimer = null;

// ── 작은 도우미 ───────────────────────────────────────────
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'style') e.setAttribute('style', v); else e[k] = v;
  }
  for (const k of kids) if (k) e.append(k);
  return e;
}
let toastTimer = null;
function toast(text, ms = 3500) {
  const t = $('#toast'); t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
function show(id) { for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id; }
function signedOut(e) {
  if (!e || e.status !== 401) return false;
  logout('로그인이 끝났어요. 다시 로그인해 주세요.');
  return true;
}
const setStatus = (t) => { $('#status').textContent = t; };

// ── 로그인 ───────────────────────────────────────────────
$('#loginForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const btn = $('#loginBtn'); btn.disabled = true; $('#loginMsg').textContent = '';
  try {
    const r = await api.login($('#email').value.trim(), $('#password').value);
    if (!r.hubToken) throw new Error(r.error || '로그인하지 못했어요.');
    token = r.hubToken; me = r.email || $('#email').value.trim();
    localStorage.setItem(LS.token, token); localStorage.setItem(LS.email, me);
    $('#password').value = '';
    openShelf();
  } catch (e) { $('#loginMsg').textContent = e.message; } finally { btn.disabled = false; }
});
function logout(msg = '') {
  closeBook(); // 남은 「앱 수정본」 쓰기를 로그인이 남아 있을 때 보낸다
  token = ''; localStorage.removeItem(LS.token);
  show('login'); $('#email').value = me; $('#loginMsg').textContent = msg;
}
$('#logoutBtn').addEventListener('click', () => logout());

// ── 받은 파일 보관 (같은 크기·고친 시각이면 다시 받지 않는다) ──────────────
const CACHE = 'wolko-html-books-1';
async function htmlFile(ref, f) {
  const key = `https://cache.wolko/${encodeURIComponent(ref)}/${encodeURIComponent(f.path)}?v=${f.size}-${encodeURIComponent(f.mtime)}`;
  let cache = null;
  try { cache = await caches.open(CACHE); const hit = await cache.match(key); if (hit) return hit.arrayBuffer(); } catch { cache = null; }
  const buf = await api.htmlFile(ref, f.path);
  if (cache) cache.put(key, new Response(buf)).catch(() => {});
  return buf;
}
const utf8 = (buf) => new TextDecoder('utf-8').decode(buf);
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', woff2: 'font/woff2', woff: 'font/woff', otf: 'font/otf', ttf: 'font/ttf' };
const blobUrl = (buf, name) => URL.createObjectURL(new Blob([buf], { type: MIME[String(name).split('.').pop().toLowerCase()] || 'application/octet-stream' }));
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

// ── 책장 ────────────────────────────────────────────────
const coverMemo = new Map(); // ref → blob 주소 | null
async function openShelf() {
  closeBook();
  show('shelf');
  findUpdate();
  await loadShelf();
}
// 새 판 알림 (앱을 켜고 처음 책장을 열 때 한 번). NAS 의 APK 를 앱 안에서 받아 안드로이드 설치 화면을 띄운다
let updateChecked = false, updating = false;
async function findUpdate() {
  if (updateChecked || !token) return;
  updateChecked = true;
  const u = await checkUpdate(api, APP_VERSION);
  if (!u) return;
  $('#updateText').textContent = `새 판 ${u.version} 이 나왔어요 (지금 ${APP_VERSION}). 「새 판 받기」를 누르면 받은 뒤 설치 화면이 열려요. 「업데이트」를 눌러 주세요. 책과 로그인은 그대로 남아요.`;
  $('#updateBtn').onclick = () => installUpdate(u);
  $('#update').hidden = false;
}
async function installUpdate(u) {
  if (updating) return;
  updating = true;
  const btn = $('#updateBtn'), text = $('#updateText');
  btn.disabled = true;
  try {
    const path = 'wolko-publisher-update.apk';
    let uri;
    try {
      const st = await Filesystem.stat({ path, directory: Directory.Cache }); // 전에 다 받아 둔 같은 판이면 다시 받지 않는다
      uri = u.size && st.size === u.size ? st.uri : null;
    } catch { uri = null; }
    if (!uri || localStorage.getItem('wp.updateVer') !== u.version) {
      const res = await fetch(`${SERVER}${fileUrl(u)}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok || !res.body) throw new Error('down');
      const total = u.size || Number(res.headers.get('content-length')) || 0;
      const reader = res.body.getReader(), chunks = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value); got += value.length;
        if (total) btn.textContent = `받는 중 ${Math.min(99, Math.floor(got * 100 / total))}%`;
      }
      if (total && got !== total) throw new Error('size');
      btn.textContent = '저장하는 중…';
      const all = new Uint8Array(got);
      let at = 0;
      for (const c of chunks) { all.set(c, at); at += c.length; }
      const PIECE = 3 * 1024 * 1024; // 다리(bridge)에 한 번에 너무 크게 싣지 않는다
      for (let i = 0; i < all.length; i += PIECE) {
        const data = toBase64(all.subarray(i, i + PIECE));
        if (i === 0) await Filesystem.writeFile({ path, data, directory: Directory.Cache });
        else await Filesystem.appendFile({ path, data, directory: Directory.Cache });
      }
      uri = (await Filesystem.getUri({ path, directory: Directory.Cache })).uri;
      localStorage.setItem('wp.updateVer', u.version);
    }
    btn.textContent = '설치 화면 여는 중…';
    await FileOpener.openFile({ path: uri, mimeType: 'application/vnd.android.package-archive' });
    text.textContent = `설치 화면에서 「업데이트」를 눌러 주세요. 처음이면 「이 출처 허용」을 켠 뒤 뒤로 가기를 눌러 주세요. 설치 화면이 사라졌으면 「새 판 받기」를 다시 누르세요.`;
  } catch {
    text.textContent = '새 판을 받지 못했어요. 인터넷과 NAS가 켜져 있는지 확인한 뒤 다시 눌러 주세요.';
  } finally {
    btn.disabled = false; btn.textContent = '새 판 받기'; updating = false;
  }
}
$('#updateLater').addEventListener('click', () => { $('#update').hidden = true; });
async function loadShelf() {
  $('#shelfMsg').textContent = books.length ? '' : '책장을 받는 중이에요…';
  try {
    const r = await api.listBooks();
    books = C.htmlShelf(r.books);
    if (r.me) me = r.me;
    $('#shelfMsg').textContent = books.length ? '' : '폰에서 열 수 있는 HTML 책이 아직 없어요.';
    renderShelf();
  } catch (e) { if (!signedOut(e)) $('#shelfMsg').textContent = e.message; }
}
function renderShelf() {
  const q = $('#search').value.trim();
  const box = $('#books'); box.replaceChildren();
  // 훈련 순서 번호 (book.json order 값이 있는 책만, 작은 값부터 1, 2, 3 …)
  const steps = [...new Set(books.map(x => x.order).filter(n => Number.isInteger(n)))].sort((a, b) => a - b);
  for (const b of books.filter(x => !q || String(x.title || '').includes(q))) {
    const ref = b.fromPath;
    const col = b.colors || {};
    const cover = el('div', { class: 'cover', style: `--c-main:${safeColor(col.main) || '#004F68'};--c-paper:${safeColor(col.paper) || '#fff'}` },
      el('div', { class: 'band' }), el('div', { class: 'ct' }, el('strong', { text: b.title || '' }), el('span', { text: '월코' })),
      Number.isInteger(b.order) ? el('span', { class: 'step', text: String(steps.indexOf(b.order) + 1) }) : null);
    const seen = C.othersOn(b.viewers, me);
    const meta = [b.editions && b.editions.length ? `${b.editions.length}개 판` : '', b.lessons ? `${b.lessons}과` : ''].filter(Boolean).join(' · ');
    const card = el('button', { class: 'book', type: 'button' }, cover, el('p', { class: 'bt', text: b.title || '(제목 없음)' }),
      b.originalTitle ? el('p', { class: 'bo', lang: 'en', text: b.originalTitle }) : null,
      el('p', { class: 'bm', text: [meta, seen.seeing.length ? `${seen.seeing.join(', ')} 님이 보는 중` : ''].filter(Boolean).join(' · ') }));
    card.addEventListener('click', () => openBook(b.id));
    box.append(card);
    shelfCover(ref, cover);
  }
}
const safeColor = (c) => (/^#[0-9a-fA-F]{3,8}$/.test(String(c || '')) ? c : '');
async function shelfCover(ref, box) {
  let url = coverMemo.get(ref);
  if (url === undefined) {
    url = null;
    try {
      const files = (await api.listHtml(ref)).files || [];
      const by = new Map(files.map(f => [f.path, f]));
      let bk = null;
      if (by.has('book.json')) { try { bk = C.H.parseBook(utf8(await htmlFile(ref, by.get('book.json')))); } catch { /* 표지 없이 */ } }
      const rel = C.H.bookCoverPath(bk, (p) => by.has(p));
      if (rel) url = blobUrl(await htmlFile(ref, by.get(rel)), rel);
    } catch { /* 색 카드로 */ }
    coverMemo.set(ref, url);
  }
  if (url && box.isConnected) { box.classList.add('has-img'); box.prepend(el('img', { src: url, alt: '' })); }
}
$('#search').addEventListener('input', renderShelf);
// 새로 고침 (사용자 2026-12-20: 「눌러도 작동을 안 한다」): 팀 책장과 NAS 「앱용 HTML 책」 목록을 다시 받고 결과를 알려 준다.
// 새 NAS 책을 책장에 꽂는 일은 컴퓨터 앱이 한다: 폰은 책장에 아직 없는 NAS 책의 이름만 알려 준다
$('#refreshBtn').addEventListener('click', async () => {
  const btn = $('#refreshBtn');
  if (btn.disabled) return;
  btn.disabled = true; btn.textContent = '받는 중…';
  const before = new Set(books.map(b => b.id));
  try {
    await loadShelf();
    const added = books.filter(b => !before.has(b.id)).length;
    let nas = '';
    try {
      const m = await api.listModules();
      const refs = (m.modules || []).flatMap(x => x.books || []).filter(r => String(r).normalize('NFC').startsWith('앱용 HTML 책/'));
      const have = new Set(books.map(b => String(b.fromPath || '').normalize('NFC')));
      const missing = refs.filter(r => !have.has(String(r).normalize('NFC'))).map(r => String(r).split('/').slice(1).join(' / '));
      nas = m.configured === false ? '' : ` NAS 책 ${refs.length}권${missing.length ? ` 중 책장에 없는 책: ${missing.join(', ')} (컴퓨터 앱에서 「새로 고침」을 누르면 꽂혀요)` : '이 모두 책장에 있어요'}.`;
    } catch (e) { nas = ` NAS 목록은 받지 못했어요 (${e.message}).`; }
    toast(`팀 책장을 새로 받았어요 · ${books.length}권${added ? ` (새 책 ${added}권)` : ''}.${nas}`, 8000);
  } finally { btn.disabled = false; btn.textContent = '새로 고침'; }
});

// ── 책 열기 ──────────────────────────────────────────────
function loading(text) { $('#loading').hidden = !text; if (text) $('#loadingText').textContent = text; }
async function openBook(id) {
  closeBook();
  show('reader');
  $('#bookTitle').textContent = (books.find(b => b.id === id) || {}).title || '';
  $('#bookWho').textContent = ''; setStatus('');
  $('#editionName').textContent = ''; $('#lesson').replaceChildren();
  $('#page').srcdoc = '';
  loading('책을 받는 중이에요…');
  const my = book = { id, blobs: new Map(), applied: new Map() };
  try {
    const r = await api.getBook(id);
    const ref = C.refOf(r.project);
    if (!ref) throw new Error('이 책은 컴퓨터에서만 열 수 있어요 (NAS HTML 책이 아니에요).');
    Object.assign(my, { rev: r.rev, project: r.project, ref, viewers: r.viewers });
    const files = (await api.listHtml(ref)).files || [];
    const by = new Map(files.map(f => [f.path, f]));
    if (!by.has('book.json')) throw new Error('NAS 책 폴더에 html/book.json 이 없어요.');
    const bkText = utf8(await htmlFile(ref, by.get('book.json')));
    const bk = C.H.parseBook(bkText);
    const want = [...new Set([bk.style, ...bk.editions.map(e => e.file), ...files.map(f => f.path).filter(p => /\.css$/i.test(p))])].filter(p => by.has(p));
    let done = 0;
    const texts = new Map();
    await pool(want, 4, async (p) => { texts.set(p, utf8(await htmlFile(ref, by.get(p)))); loading(`책을 받는 중이에요… (${++done}/${want.length})`); });
    if (book !== my) return;
    my.info = C.openBook(bkText, (p) => (texts.has(p) ? texts.get(p) : null));
    my.files = by;
    my.coverRel = C.H.bookCoverPath(bk, (p) => by.has(p));
    my.picked = !my.coverRel && !!(r.project.cover && r.project.cover.c);
    $('#bookTitle').textContent = r.project.titleKo || r.project.title || bk.title;
    // 판 고르기 (지난번에 본 판)
    const last = localStorage.getItem(LS.ed + id);
    my.ed = my.info.outputs.some(o => o.name === last) ? last : my.info.outputs[0].name;
    showEdition(my);
    await loadAssets(my);
    if (book !== my) return;
    await render();
    startPolling();
    sendPresence();
  } catch (e) {
    if (book !== my || signedOut(e)) return;
    loading(''); $('#page').srcdoc = '';
    setStatus(e.message); toast(e.message, 6000);
  }
}
/** 판 HTML 이 부르는 그림을 받아 blob 주소로 (앱에 든 Pretendard 는 앱 것을, 그 밖의 글꼴은 받지 않고 가까운 굵기로) */
async function loadAssets(my) {
  const refs = new Set();
  for (const o of my.info.outputs) for (const p of C.relRefs(o.html)) refs.add(p);
  if (my.coverRel) refs.add(my.coverRel);
  const need = [...refs].filter(p => !C.isBundledFont(p) && my.files.has(p) && !/^fonts\//i.test(p));
  let done = 0;
  await pool(need, 4, async (p) => {
    try { my.blobs.set(p, blobUrl(await htmlFile(my.ref, my.files.get(p)), p)); } catch { /* 그림 없이 */ }
    loading(`그림을 받는 중이에요… (${++done}/${need.length})`);
  });
  if (my.picked) { try { my.pickedUrl = blobUrl(await api.bookCover(my.id, my.project.cover.c), 'cover.png'); } catch { my.picked = false; } }
}
function swapRefs(html, my) {
  let h = html;
  for (const [p, url] of my.blobs) for (const q of ['"', "'"]) h = h.split(`${q}${p}${q}`).join(`${q}${url}${q}`).split(`${q}./${p}${q}`).join(`${q}${url}${q}`);
  for (const [p, url] of my.blobs) h = h.split(`url(${p})`).join(`url(${url})`);
  const cover = my.coverRel ? my.blobs.get(my.coverRel) : my.pickedUrl;
  return cover ? h.split(C.COVER_MARK).join(cover) : h;
}

// ── 쪽 띄우기 ─────────────────────────────────────────────
const VIEW_CSS = `<style>@media screen{html{background:#e9e4d9}body{padding:12px 0 40px}section.page{margin:0 auto 12px;box-shadow:0 1px 4px rgba(0,0,0,.15)}}
[data-id]{cursor:pointer}
@media screen{[data-review]{outline:2px dashed #d97706;outline-offset:2px;background-color:rgba(217,119,6,.08)}}
.wp-sel{outline:2px solid #c42a36 !important;outline-offset:2px}
.wp-flash{animation:wpflash 1.6s ease-out}@keyframes wpflash{from{background-color:rgba(0,79,104,.25)}to{background-color:transparent}}</style>`;
async function render({ keepScroll = false } = {}) {
  const my = book; if (!my || !my.info) return;
  const frame = $('#page');
  const prev = keepScroll && frame.contentDocument ? frame.contentDocument.scrollingElement.scrollTop : 0;
  let h = C.editionHtml(my.project, my.info, my.ed, { coverRel: my.coverRel, picked: my.picked });
  h = swapRefs(h, my);
  h = /<\/head>/i.test(h) ? h.replace(/<\/head>/i, `${VIEW_CSS}</head>`) : VIEW_CSS + h;
  my.km = C.keyMap(my.info, my.ed);
  my.applied = new Map(Object.entries(C.idsOf(my.project)));
  await new Promise((resolve) => { frame.onload = resolve; frame.srcdoc = h; });
  if (book !== my) return;
  const doc = frame.contentDocument;
  doc.addEventListener('click', onPageClick);
  fit();
  if (prev) doc.scrollingElement.scrollTop = prev;
  // 과 목록
  const o = my.info.outputs.find(x => x.name === my.ed);
  const lessons = C.H.lessonsOf(o.html);
  $('#lesson').replaceChildren(el('option', { value: '', text: lessons.length ? '과로 가기' : '과 없음' }), ...lessons.map(l => el('option', { value: String(l.no), text: `${l.no}과${l.title ? ` ${l.title}` : ''}` })));
  loading('');
  updateStatus();
}
function fit() {
  const doc = $('#page').contentDocument; if (!doc) return;
  const page = doc.querySelector('section.page');
  doc.documentElement.style.zoom = '';
  const w = page ? page.getBoundingClientRect().width : 0;
  const fitZ = w ? Math.max(0.2, ($('#page').clientWidth - 12) / w) : 1;
  doc.documentElement.style.zoom = String(Math.round(fitZ * userZoom * 1000) / 1000);
}
window.addEventListener('resize', fit);
function setZoom(z) { userZoom = Math.max(1, Math.min(2.5, Math.round(z * 10) / 10)); localStorage.setItem(LS.zoom, String(userZoom)); fit(); }
$('#zoomIn').addEventListener('click', () => setZoom(userZoom + 0.25));
$('#zoomOut').addEventListener('click', () => setZoom(userZoom - 0.25));
// 판 고르기: 아래에서 올라오는 칸. 판이 12과·4과·소책자처럼 묶이면 묶음마다 작은 제목을 두고 대상(교사용·초등용…)을 버튼으로 (데스크톱과 같은 묶음 규칙)
function showEdition(my) {
  const o = my.info.outputs.find(x => x.name === my.ed);
  $('#editionName').textContent = o ? o.label : '';
  $('#editionBtn').disabled = my.info.outputs.length < 2;
}
function openEditions() {
  if (!book || !book.info) return;
  const my = book, outs = my.info.outputs;
  const pick = (o, text) => {
    const b = el('button', { type: 'button', text });
    b.setAttribute('aria-pressed', String(o.name === my.ed));
    b.addEventListener('click', () => {
      $('#edSheet').hidden = true;
      if (book !== my || my.ed === o.name) return;
      my.ed = o.name; localStorage.setItem(LS.ed + my.id, my.ed); showEdition(my); render();
    });
    return b;
  };
  const groups = C.edGroups(outs.map(o => o.label));
  const list = groups
    ? groups.map(g => el('section', { class: 'ed-group' }, el('h3', { text: g.key }),
      el('div', { class: 'ed-grid' }, ...g.items.map(x => pick(outs[x.i], x.who)))))
    : [el('section', { class: 'ed-group' }, el('div', { class: 'ed-grid wide' }, ...outs.map(o => pick(o, o.label))))];
  $('#edList').replaceChildren(...list);
  $('#edSheet').hidden = false;
}
$('#editionBtn').addEventListener('click', openEditions);
$('#edClose').addEventListener('click', () => { $('#edSheet').hidden = true; });
$('#edSheet').addEventListener('click', (ev) => { if (ev.target === $('#edSheet')) $('#edSheet').hidden = true; });
$('#lesson').addEventListener('change', () => {
  const doc = $('#page').contentDocument; const no = $('#lesson').value; if (!doc || !no) return;
  const a = doc.querySelector(`article.lesson[data-lesson="${CSS.escape(no)}"]`) || [...doc.querySelectorAll('article.lesson')][Number(no) - 1];
  if (a) a.scrollIntoView({ block: 'start' });
  $('#lesson').value = '';
});

/** 다른 분이 고친 글(또는 내 저장)을 지금 쪽에 바로 얹는다 — 바뀐 열쇠만 */
function refreshEdits() {
  const my = book; const doc = $('#page').contentDocument;
  if (!my || !my.info || !doc || !my.km) return;
  const ids = C.idsOf(my.project);
  const changed = new Set();
  for (const k of new Set([...my.applied.keys(), ...Object.keys(ids)])) if (my.applied.get(k) !== ids[k]) changed.add(k);
  if (!changed.size) return;
  for (const e of doc.querySelectorAll('[data-id]')) {
    const key = my.km.get(e.getAttribute('data-id'));
    if (!key || !changed.has(key)) continue;
    const s = C.unitIndex(my.info, key);
    const now = C.unitNow(my.project, my.info, s);
    if (now) { e.innerHTML = now.html; e.classList.remove('wp-flash'); void e.offsetWidth; e.classList.add('wp-flash'); }
  }
  my.applied = new Map(Object.entries(ids));
  updateStatus();
}
function updateStatus() {
  if (!book || !book.info) return;
  const n = Object.keys(C.idsOf(book.project)).length;
  const seen = C.othersOn(book.viewers, me);
  $('#bookWho').textContent = seen.seeing.length ? `${seen.seeing.join(', ')} 님이 함께 보는 중` : '';
  setStatus(`${n ? `앱에서 고친 글 ${n}곳` : 'NAS HTML 그대로'}${book.nasNote ? ` · ${book.nasNote}` : ''}`);
}

// ── 글 고치기 ─────────────────────────────────────────────
function onPageClick(ev) {
  const my = book; if (!my || !my.km) return;
  if (ev.target && ev.target.closest && ev.target.closest('a[href]')) ev.preventDefault(); // 책 안 링크로 쪽을 떠나지 않게
  const target = ev.target && ev.target.closest ? ev.target.closest('[data-id]') : null;
  if (!target) { toast('이 글은 고칠 수 있게 표시된 글이 아니에요 (쪽 번호·꾸밈 글일 수 있어요).'); return; }
  ev.preventDefault();
  const key = my.km.get(target.getAttribute('data-id'));
  const s = key ? C.unitIndex(my.info, key) : -1;
  if (s < 0) return;
  const now = C.unitNow(my.project, my.info, s);
  for (const x of target.ownerDocument.querySelectorAll('.wp-sel')) x.classList.remove('wp-sel');
  target.classList.add('wp-sel');
  editing = { s, seen: now.t, el: target };
  const review = target.closest('[data-review]');
  const who = C.othersOn(my.viewers, me).editing.get(C.editingKey(s)) || [];
  const notes = [];
  if (review) notes.push(`결정 필요: ${C.H.reviewReason(review.getAttribute('data-review'))}`);
  if (who.length) notes.push(`${who.join(', ')} 님이 지금 이 글을 고치고 있어요.`);
  if (my.info.units[s].eds.length > 1) notes.push(`같은 글이 ${my.info.units[s].eds.length}개 판에 함께 들어가요.`);
  $('#sheetNote').hidden = !notes.length; $('#sheetNote').textContent = notes.join(' ');
  $('#sheetText').value = now.t;
  $('#sheetMsg').textContent = ''; $('#sheetConflict').hidden = true; $('#sheetButtons').hidden = false;
  $('#sheet').hidden = false;
  sendPresence();
}
function closeSheet() {
  $('#sheet').hidden = true;
  if (editing && editing.el) editing.el.classList.remove('wp-sel');
  editing = null; sendPresence();
}
$('#cancelEdit').addEventListener('click', closeSheet);
$('#sheet').addEventListener('click', (ev) => { if (ev.target === $('#sheet')) closeSheet(); });
$('#saveEdit').addEventListener('click', () => save(false));
$('#useMine').addEventListener('click', () => save(true));
$('#keepTheirs').addEventListener('click', () => { refreshEdits(); closeSheet(); });

async function save(force) {
  const my = book; const ed = editing; if (!my || !ed) return;
  const value = $('#sheetText').value;
  $('#saveEdit').disabled = true; $('#useMine').disabled = true; $('#sheetMsg').textContent = '';
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const r = C.applyEdit(my.project, my.info, ed.s, value, { seen: ed.seen, force });
      if (r.error) { $('#sheetMsg').textContent = r.error; return; }
      if (r.conflict) {
        const by = my.updatedBy && my.updatedBy.name ? `${my.updatedBy.name} 님이` : '다른 분이';
        $('#conflictText').textContent = `${by} 그사이 이 글을 「${r.conflict.theirs}」(으)로 고쳤어요. 어느 글로 둘까요?`;
        $('#sheetConflict').hidden = false; $('#sheetButtons').hidden = true;
        return;
      }
      if (!r.changed) { closeSheet(); return; }
      try {
        const res = await api.putBook(my.id, my.rev, r.project);
        if (book !== my) return;
        my.rev = res.rev; my.project = r.project; my.updatedBy = null;
        refreshEdits(); closeSheet(); toast('저장했어요. 다른 분 화면에도 곧 보여요.');
        queueNas();
        return;
      } catch (e) {
        if (e.status === 409 && e.body && e.body.project) { my.project = e.body.project; my.rev = e.body.rev; my.updatedBy = e.body.updatedBy; refreshEdits(); continue; }
        throw e;
      }
    }
    $('#sheetMsg').textContent = '다른 분들이 계속 고치고 있어 저장하지 못했어요. 잠시 뒤 다시 해 주세요.';
  } catch (e) {
    if (!signedOut(e)) $('#sheetMsg').textContent = e.message;
  } finally { $('#saveEdit').disabled = false; $('#useMine').disabled = false; }
}
/** NAS 「앱 수정본」 (데스크톱과 같은 파일). 몇 초 모았다가 한 번에 */
function queueNas() {
  clearTimeout(nasTimer);
  const my = book;
  nasTimer = setTimeout(async () => {
    if (!my || !my.info) return;
    try { await api.saveEdited(my.ref, C.nasFiles(my.project, my.info)); my.nasNote = 'NAS 앱 수정본에도 적음'; }
    catch (e) { my.nasNote = `NAS 앱 수정본에는 못 적음 (${e.message})`; }
    if (book === my) updateStatus();
  }, 4000);
}

// ── 함께 보기: 5초마다 책을, 30초마다 「보는 중」을 ─────────────────
function startPolling() {
  clearInterval(pollTimer);
  pollTimer = setInterval(poll, POLL_MS);
  clearInterval(presenceTimer);
  presenceTimer = setInterval(sendPresence, PRESENCE_MS);
}
let polling = false;
async function poll() {
  const my = book; if (!my || !my.info || polling || document.hidden) return;
  polling = true;
  try {
    const r = await api.getBook(my.id, my.rev);
    if (book !== my) return;
    my.viewers = r.viewers;
    if (!r.same && r.project && r.rev > my.rev) { my.project = r.project; my.rev = r.rev; my.updatedBy = r.updatedBy; refreshEdits(); }
    updateStatus();
  } catch (e) { signedOut(e); } finally { polling = false; }
}
function sendPresence() {
  if (!token) return;
  const bookId = book && book.id;
  api.presence({ device, bookId: bookId || null, ...(bookId && editing ? { editing: C.editingKey(editing.s) } : {}) }).catch(() => {});
}
function closeBook() {
  clearInterval(pollTimer); pollTimer = null;
  if (book) {
    if (nasTimer) { clearTimeout(nasTimer); nasTimer = null; const my = book; api.saveEdited(my.ref, C.nasFiles(my.project, my.info)).catch(() => {}); }
    for (const u of book.blobs.values()) URL.revokeObjectURL(u);
    if (book.pickedUrl) URL.revokeObjectURL(book.pickedUrl);
  }
  book = null; editing = null; $('#sheet').hidden = true; $('#edSheet').hidden = true;
  if (token) sendPresence();
}
$('#backBtn').addEventListener('click', () => { show('shelf'); closeBook(); loadShelf(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && book) { poll(); sendPresence(); } });

// 안드로이드 뒤로 가기: 고치기 칸 → 책장 → 앱 끝
try {
  App.addListener('backButton', () => {
    if (!$('#sheet').hidden) closeSheet();
    else if (!$('#edSheet').hidden) $('#edSheet').hidden = true;
    else if (!$('#reader').hidden) $('#backBtn').click();
    else App.exitApp();
  });
} catch { /* 브라우저에서 볼 때 */ }

// ── 시작 ────────────────────────────────────────────────
if (token) openShelf(); else { show('login'); $('#email').value = me; }
