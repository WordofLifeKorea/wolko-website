/**
 * WOLKO Publisher 안드로이드 화면: 로그인 → 팀 책장(HTML 책) → 책 읽기·글 고치기.
 * 데스크톱 앱과 같은 서버 책장을 쓴다: 고친 글은 책(D1)의 manuscript.ids 에, NAS 「앱 수정본」에도 같은 꼴로.
 */
import { App } from '@capacitor/app';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { FileOpener } from '@capawesome-team/capacitor-file-opener';
import { createApi, SERVER } from './api.js';
import * as C from './core.js';
import { createDraftStore, matchesUnit } from './drafts.js';
import { checkUpdate, fileUrl, toBase64 } from './update.js';

const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0'; // build.mjs 가 package.json 판을 넣는다
// 웹 판 (build.mjs --web → 홈페이지 /publisher/): 같은 주소의 서버를 쓰고, 앱 새 판 받기는 하지 않는다
const WEB = typeof __WEB__ !== 'undefined' && __WEB__ === true;
const HOST = WEB ? location.origin : SERVER;
if (WEB) document.body.classList.add('web');

const $ = (s) => document.querySelector(s);
const LS = { token: 'wp.token', email: 'wp.email', device: 'wp.device', zoom: 'wp.zoom', view: 'wp.view', ed: 'wp.ed.' };
const POLL_MS = 5000; // 다른 분이 고친 글 받기 (데스크톱과 같은 5초)
const PRESENCE_MS = 30000;

// 웹 판: 같은 홈페이지의 포탈에 로그인해 있으면 그 로그인을 그대로 쓴다 (포탈 「자료」 화면에서 열 때 다시 로그인하지 않게)
function portalToken() {
  if (!WEB) return '';
  try {
    const t = sessionStorage.getItem('wolko-hub-token') || '';
    const p = atob(t).split(':');
    return p[0] === 'wolko-hub' && p.length === 5 && Number(p[3]) > Date.now() ? t : '';
  } catch { return ''; }
}
let token = localStorage.getItem(LS.token) || portalToken();
let me = localStorage.getItem(LS.email) || '';
const device = localStorage.getItem(LS.device) || (() => { const d = `${WEB ? 'web' : 'android'}-${crypto.randomUUID()}`; localStorage.setItem(LS.device, d); return d; })();
const api = createApi({ getToken: () => token, server: HOST });
const drafts = createDraftStore(localStorage);

let books = [];
let book = null; // { id, rev, project, ref, info, files, coverUrl, coverRel, picked, ed, blobs: Map, applied: Map }
let editing = null; // { s, key, seen, el }
let saving = false;
let userZoom = Number(localStorage.getItem(LS.zoom)) || 1;
// 보기: fill = 폭에 맞춰 채워 보기, page = 한 화면에 한 페이지씩
let viewMode = localStorage.getItem(LS.view) === 'page' ? 'page' : 'fill';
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
const setStatus = (t) => { if ($('#status').textContent !== t) $('#status').textContent = t; };

function showPassword(visible) {
  $('#password').type = visible ? 'text' : 'password';
  $('#passwordToggle').textContent = visible ? '숨기기' : '보기';
  $('#passwordToggle').setAttribute('aria-label', visible ? '비밀번호 숨기기' : '비밀번호 보기');
}
$('#passwordToggle').addEventListener('click', () => showPassword($('#password').type === 'password'));

// ── 로그인 ───────────────────────────────────────────────
$('#loginForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const btn = $('#loginBtn'); btn.disabled = true; $('#loginMsg').textContent = '';
  try {
    const r = await api.login($('#email').value.trim(), $('#password').value);
    if (!r.hubToken) throw new Error(r.error || '로그인하지 못했어요.');
    token = r.hubToken; me = r.email || $('#email').value.trim();
    localStorage.setItem(LS.token, token); localStorage.setItem(LS.email, me);
    $('#password').value = ''; showPassword(false);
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
  // 웹 판: 포탈 「자료」 화면에서 고른 책 (/publisher/?book=<책장 id>) 은 책장을 거치지 않고 바로 연다. 책장은 뒤에서 받아 둔다
  if (WEB && startBook) { const id = startBook; startBook = ''; loadShelf(); return openBook(id); }
  closeBook();
  show('shelf');
  findUpdate();
  await loadShelf();
}
let startBook = WEB ? (new URLSearchParams(location.search).get('book') || '') : '';
// 새 판 알림 (앱을 켜고 처음 책장을 열 때 한 번). NAS 의 APK 를 앱 안에서 받아 안드로이드 설치 화면을 띄운다
let updateChecked = false, updating = false;
async function findUpdate() {
  if (WEB || updateChecked || !token) return;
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
      const res = await fetch(`${HOST}${fileUrl(u)}`, { headers: { Authorization: `Bearer ${token}` } });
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
    if (r.me) { me = r.me; localStorage.setItem(LS.email, me); }
    $('#shelfMsg').textContent = books.length ? '' : `${WEB ? '여기서' : '폰에서'} 열 수 있는 HTML 책이 아직 없어요.`;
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
  $('#editListBtn').disabled = true; $('#draftListBtn').hidden = true; $('#nasRetry').hidden = true;
  $('#page').srcdoc = '';
  loading('책을 받는 중이에요…');
  const my = book = { id, owner: me, blobs: new Map(), applied: new Map() };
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
    if (nasNeedsRetry(my)) {
      my.nasNote = 'NAS 반영 확인 필요'; my.nasFailed = true;
    }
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
  // 폰은 데이터를 아끼려고 책 글꼴(fonts/)을 받지 않지만, 웹은 책에 든 글꼴을 모두 받아 책 모양 그대로 보여 준다
  const need = [...refs].filter(p => !C.isBundledFont(p) && my.files.has(p) && (WEB || !/^fonts\//i.test(p)));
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
  $('#editListBtn').disabled = false;
  updateStatus();
}
function fit() {
  const doc = $('#page').contentDocument; if (!doc) return;
  const page = doc.querySelector('section.page');
  doc.documentElement.style.zoom = '';
  const box = page ? page.getBoundingClientRect() : null;
  const frame = $('#page');
  const fitZ = box && box.width ? Math.max(0.2, (frame.clientWidth - 12) / box.width) : 1;
  let z = fitZ * userZoom;
  // 한 페이지: 쪽 하나가 화면 높이에 다 들어오게 줄이고, 넘길 때 쪽마다 멈춘다
  const one = viewMode === 'page' && box && box.height;
  if (one) z = Math.min(fitZ, Math.max(0.1, (frame.clientHeight - 24) / box.height));
  doc.documentElement.style.zoom = String(Math.round(z * 1000) / 1000);
  doc.documentElement.style.scrollSnapType = one ? 'y mandatory' : '';
  for (const s of doc.querySelectorAll('section.page')) s.style.scrollSnapAlign = one ? 'center' : '';
  $('#zoomIn').disabled = $('#zoomOut').disabled = viewMode === 'page';
}
function setView(m) {
  viewMode = m; localStorage.setItem(LS.view, m);
  $('#viewFill').setAttribute('aria-pressed', String(m === 'fill'));
  $('#viewPage').setAttribute('aria-pressed', String(m === 'page'));
  const doc = $('#page').contentDocument;
  const cur = doc && [...doc.querySelectorAll('section.page')].find(s => s.getBoundingClientRect().bottom > 40);
  fit();
  if (cur) cur.scrollIntoView({ block: m === 'page' ? 'center' : 'start' });
}
$('#viewFill').addEventListener('click', () => setView('fill'));
$('#viewPage').addEventListener('click', () => setView('page'));
setView(viewMode);
window.addEventListener('resize', fit);
function setZoom(z) { userZoom = Math.max(1, Math.min(2.5, Math.round(z * 10) / 10)); localStorage.setItem(LS.zoom, String(userZoom)); fit(); }
$('#zoomIn').addEventListener('click', () => setZoom(userZoom + 0.25));
$('#zoomOut').addEventListener('click', () => setZoom(userZoom - 0.25));
// 판 고르기: 아래에서 올라오는 칸. 판이 12과·4과·소책자처럼 묶이면 묶음마다 작은 제목을 두고 대상(교사용·초등용…)을 버튼으로 (데스크톱과 같은 묶음 규칙)
function showEdition(my) {
  const o = my.info.outputs.find(x => x.name === my.ed);
  $('#editionName').textContent = o ? o.label : '';
  $('#editionBtn').setAttribute('aria-label', o ? `판 고르기 · ${o.label}` : '판 고르기');
  $('#editionBtn').disabled = my.info.outputs.length < 2;
}
function openEditions() {
  if (!book || !book.info) return;
  const my = book, outs = my.info.outputs;
  const pick = (o, text) => {
    const b = el('button', { type: 'button', text });
    b.setAttribute('aria-pressed', String(o.name === my.ed));
    b.addEventListener('click', () => {
      hideReaderSheet('#edSheet');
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
  showReaderSheet('#edSheet', '#edTitle');
}
$('#editionBtn').addEventListener('click', openEditions);
$('#edClose').addEventListener('click', () => hideReaderSheet('#edSheet'));
$('#edSheet').addEventListener('click', ev => { if (ev.target === $('#edSheet')) hideReaderSheet('#edSheet'); });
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
  const status = book.teamNote || (n ? `팀 책장 · 고친 글 ${n}곳` : '팀 책장 · NAS 원고');
  setStatus([status, book.nasNote].filter(Boolean).join(' · '));
  $('#nasRetry').hidden = !book.nasFailed;
  paintDraftCount();
}

// ── 글 고치기 ─────────────────────────────────────────────
function paintDraftCount() {
  const count = book ? drafts.list(book.owner, book.id).length : 0;
  $('#draftListBtn').hidden = !count;
  $('#draftListBtn').textContent = count ? `미저장 초안 ${count}개` : '';
}

let readerFocus = null;
function showReaderSheet(id, focus) {
  if (!$('#reader').inert) readerFocus = document.activeElement;
  $('#reader').inert = true;
  $(id).hidden = false;
  $(focus).focus();
}
function hideReaderSheet(id, restore = true) {
  $(id).hidden = true;
  if (!restore) return;
  $('#reader').inert = false;
  const target = readerFocus && !readerFocus.hidden && !readerFocus.disabled ? readerFocus : $('#editListBtn');
  target.focus();
  readerFocus = null;
}

function openFragments(recover) {
  const my = book, doc = $('#page').contentDocument;
  if (!my?.info || !doc || saving) return;
  const list = $('#fragmentList'), hint = $('#fragmentHint');
  list.replaceChildren();
  $('#fragmentTitle').textContent = recover ? '미저장 초안' : '고칠 글 찾기';
  hint.hidden = true;
  if (recover) {
    for (const [key, draft] of drafts.list(my.owner, my.id)) {
      const s = C.unitIndex(my.info, key);
      const ed = my.info.outputs.find(o => o.name === draft.ed);
      const label = [ed?.label, draft.value.replace(/\s+/g, ' ').trim().slice(0, 90) || '내용이 빈 초안'].filter(Boolean).join(' · ');
      const button = el('button', { type: 'button', text: label });
      button.addEventListener('click', () => {
        hideReaderSheet('#fragmentSheet', false);
        openEditor(my, s, null, key);
      });
      list.append(el('li', {}, button));
    }
  } else {
    const page = [...doc.querySelectorAll('.page')].find(e => e.getBoundingClientRect().bottom > doc.defaultView.innerHeight / 3);
    const section = page?.closest('article.lesson') || page || doc.body;
    const seen = new Set();
    for (const target of section.querySelectorAll('[data-id]')) {
      const key = my.km.get(target.getAttribute('data-id'));
      const text = target.textContent.replace(/\s+/g, ' ').trim();
      if (!key || !text || seen.has(key)) continue;
      seen.add(key);
      const button = el('button', { type: 'button', text: text.length > 90 ? text.slice(0, 90) + '…' : text });
      button.addEventListener('click', () => {
        hideReaderSheet('#fragmentSheet', false);
        target.scrollIntoView({ block: 'center' });
        openEditor(my, C.unitIndex(my.info, key), target, key);
      });
      list.append(el('li', {}, button));
    }
  }
  if (!list.children.length) {
    hint.hidden = false;
    hint.textContent = recover ? '보관된 초안이 없어요.' : '지금 보는 쪽에는 고칠 글이 없어요. 과를 선택하거나 다음 쪽으로 내려가 보세요.';
  }
  showReaderSheet('#fragmentSheet', '#fragmentTitle');
}
$('#editListBtn').addEventListener('click', () => openFragments(false));
$('#draftListBtn').addEventListener('click', () => openFragments(true));
$('#fragmentClose').addEventListener('click', () => hideReaderSheet('#fragmentSheet'));
$('#fragmentSheet').addEventListener('click', ev => { if (ev.target === $('#fragmentSheet')) hideReaderSheet('#fragmentSheet'); });

function onPageClick(ev) {
  const my = book;
  if (!my?.km || saving) return;
  if (ev.target.closest('a[href]')) ev.preventDefault(); // 책 안 링크로 쪽을 떠나지 않게
  const target = ev.target.closest('[data-id]');
  const key = target && my.km.get(target.getAttribute('data-id'));
  if (!key) return;
  ev.preventDefault();
  openEditor(my, C.unitIndex(my.info, key), target, key);
}

function openEditor(my, s, target, key) {
  if (book !== my || saving) return;
  const draft = drafts.get(my.owner, my.id, key);
  if (draft && !matchesUnit(draft, my.info.units[s])) s = -1;
  const unit = my.info.units[s];
  if (!unit && !draft) return;
  const now = unit && C.unitNow(my.project, my.info, s);
  const doc = $('#page').contentDocument;
  doc?.querySelectorAll('.wp-sel').forEach(node => node.classList.remove('wp-sel'));
  target?.classList.add('wp-sel');
  editing = { s, key, seen: draft ? draft.seen : now.t, ed: draft?.ed || my.ed, el: target };
  const review = target?.closest('[data-review]');
  const who = unit ? C.othersOn(my.viewers, me).editing.get(C.editingKey(s)) || [] : [];
  const notes = [];
  if (review) notes.push(`결정 필요 · ${C.H.reviewReason(review.getAttribute('data-review'))}`);
  if (who.length) notes.push(`${who.join(', ')} 님이 지금 이 글을 고치고 있어요.`);
  if (unit) notes.push(`적용되는 판 · ${unit.eds.map(id => my.info.outputs.find(o => o.name === id)?.label || id).join(', ')}`);
  else notes.push('원고가 바뀌어 이 초안의 위치를 찾을 수 없어요. 글을 복사해 새 원고의 알맞은 위치에서 편집할 수 있어요.');
  $('#sheetNote').hidden = !notes.length; $('#sheetNote').textContent = notes.join(' ');
  $('#sheetText').value = draft?.value ?? now.t;
  $('#sheetText').readOnly = !unit;
  $('#sheetTitle').textContent = draft ? '초안 이어서 고치기' : '글 고치기';
  $('#sheetMsg').textContent = ''; $('#sheetConflict').hidden = true; $('#saveEdit').hidden = !unit;
  $('#saveEdit').textContent = '팀 책장에 저장';
  paintSheetDraft(!!draft, drafts.isStored(my.owner, my.id));
  showReaderSheet('#sheet', '#sheetTitle');
  sendPresence();
}
function paintSheetDraft(hasDraft, stored = true) {
  $('#sheetDraft').hidden = !hasDraft;
  $('#sheetDraft').textContent = stored ? '미저장 초안 · 이 기기에 보관 중' : '이 기기에 쓰지 못했어요. 화면이 열린 동안 초안을 복사하거나 팀 책장에 저장해 주세요.';
  $('#discardEdit').hidden = !hasDraft;
  $('#cancelEdit').textContent = hasDraft ? '초안 두고 닫기' : '닫기';
  paintDraftCount();
}
function rememberText() {
  const my = book, ed = editing;
  if (!my || !ed || ed.s < 0) return false;
  const value = $('#sheetText').value;
  if (value === ed.seen) {
    const cleared = drafts.remove(my.owner, my.id, ed.key);
    paintSheetDraft(!cleared, cleared);
    return cleared;
  }
  const unit = my.info.units[ed.s];
  const stored = drafts.set(my.owner, my.id, ed.key, {
    value, seen: ed.seen, ed: ed.ed, dataId: unit.id, editions: unit.eds,
  });
  paintSheetDraft(true, stored);
  return stored;
}
$('#sheetText').addEventListener('input', rememberText);

function closeSheet(force = false) {
  if (saving && !force) return;
  if (!force && editing && !drafts.isStored(book.owner, book.id)
      && !confirm('초안을 기기에 보관하지 못했어요. 앱을 종료하면 이 글이 사라질 수 있어요. 편집창을 닫을까요?')) return;
  editing?.el?.classList.remove('wp-sel');
  editing = null;
  hideReaderSheet('#sheet');
  sendPresence();
}
$('#cancelEdit').addEventListener('click', () => closeSheet());
$('#sheet').addEventListener('click', ev => { if (ev.target === $('#sheet')) closeSheet(); });
$('#discardEdit').addEventListener('click', () => {
  if (saving || !editing || !confirm('이 기기의 미저장 초안을 지울까요?')) return;
  if (!drafts.remove(book.owner, book.id, editing.key)) {
    $('#sheetMsg').textContent = '이 기기에서 초안을 지우지 못했어요.';
    return;
  }
  paintDraftCount();
  closeSheet();
});
$('#saveEdit').addEventListener('click', () => save(false));
$('#useMine').addEventListener('click', () => save(true));
$('#keepTheirs').addEventListener('click', () => {
  if (!editing || saving) return;
  if (!drafts.remove(book.owner, book.id, editing.key)) {
    $('#sheetMsg').textContent = '이 기기에서 초안을 지우지 못했어요.';
    return;
  }
  refreshEdits(); paintDraftCount(); closeSheet();
});

async function save(useMine) {
  const my = book, ed = editing;
  if (!my || !ed || ed.s < 0 || saving) return;
  const value = $('#sheetText').value;
  rememberText();
  const seen = useMine ? ed.conflictText : ed.seen;
  const controls = ['#saveEdit', '#useMine', '#keepTheirs', '#discardEdit', '#cancelEdit', '#sheetText'];
  saving = true;
  controls.forEach(id => { $(id).disabled = true; });
  $('#saveEdit').textContent = '저장 중…'; $('#sheetMsg').textContent = '';
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const r = C.applyEdit(my.project, my.info, ed.s, value, { seen });
      if (r.error) { $('#sheetMsg').textContent = r.error; return; }
      if (r.conflict) {
        const by = my.updatedBy?.name ? `${my.updatedBy.name} 님이` : '다른 분이';
        ed.conflictText = r.conflict.theirs;
        $('#conflictText').textContent = `${by} 그사이 이 글을 「${ed.conflictText}」(으)로 고쳤어요. 어느 글로 둘까요?`;
        $('#sheetConflict').hidden = false; $('#saveEdit').hidden = true;
        return;
      }
      try {
        if (r.changed) {
          const res = await api.putBook(my.id, my.rev, r.project);
          if (book !== my) return;
          if (res.rev >= my.rev) { my.rev = res.rev; my.project = r.project; my.updatedBy = null; }
          queueNas(my);
        } else if (drafts.get(my.owner, my.id, ed.key) && C.flat(ed.seen) !== C.flat(r.text)) {
          queueNas(my); // 이전 전송이 됐지만 응답을 못 받았을 때도 NAS 반영을 요청한다
        }
        const cleared = drafts.remove(my.owner, my.id, ed.key);
        my.teamNote = '팀 책장 저장 완료';
        refreshEdits(); updateStatus(); closeSheet(true);
        toast(cleared ? '팀 책장에 저장했어요.' : '팀 책장에 저장했어요. 이 기기의 초안 기록은 지우지 못했어요.');
        return;
      } catch (e) {
        if (e.status === 409 && e.body?.project) {
          if (e.body.rev >= my.rev) { my.project = e.body.project; my.rev = e.body.rev; my.updatedBy = e.body.updatedBy; }
          refreshEdits(); continue;
        }
        throw e;
      }
    }
    $('#sheetMsg').textContent = '편집이 겹쳐 팀 책장에 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
  } catch (e) {
    if (!signedOut(e)) $('#sheetMsg').textContent = `팀 책장에 저장하지 못했어요. ${e.message}`;
  } finally {
    saving = false;
    controls.forEach(id => { $(id).disabled = false; });
    $('#saveEdit').textContent = '팀 책장에 저장';
  }
}
/** NAS 「앱 수정본」 (데스크톱과 같은 파일). 몇 초 모았다가 한 번에 */
const nasWrites = new Map();
const nasRequests = new Map();
const nasKey = my => 'wp.nasPending:' + JSON.stringify([my.owner.trim().toLowerCase(), my.id]);
function nasNeedsRetry(my) {
  try { return localStorage.getItem(nasKey(my)) === '1'; } catch { return false; }
}
function trackNas(my, pending) {
  try {
    if (pending) localStorage.setItem(nasKey(my), '1');
    else localStorage.removeItem(nasKey(my));
  } catch { /* 여는 동안엔 화면에 상태를 둔다 */ }
}
function queueNas(my, wait = 4000) {
  clearTimeout(nasTimer);
  const ownerToken = token;
  const request = Symbol();
  my.nasRequest = request;
  nasRequests.set(nasKey(my), request);
  trackNas(my, true);
  my.nasFailed = false;
  my.nasNote = 'NAS 반영 대기';
  if (book === my) updateStatus();
  nasTimer = setTimeout(() => pushNas(my, request, ownerToken), wait);
}
function pushNas(my, request, ownerToken) {
  nasTimer = null;
  const before = nasWrites.get(my.ref) || Promise.resolve();
  const key = nasKey(my);
  const write = before.then(async () => {
    if (token !== ownerToken || nasRequests.get(key) !== request) return;
    let failed = false;
    try {
      const latest = await api.getBook(my.id);
      if (token !== ownerToken || nasRequests.get(key) !== request) return;
      await api.saveEdited(my.ref, C.nasFiles(latest.project, my.info));
    } catch { failed = true; }
    if (nasRequests.get(key) !== request) return;
    nasRequests.delete(key);
    trackNas(my, failed);
    const target = book?.info && nasKey(book) === key ? book : my;
    target.nasNote = failed ? 'NAS 반영 실패' : 'NAS 반영 완료';
    target.nasFailed = failed;
    if (book === target) updateStatus();
  });
  nasWrites.set(my.ref, write);
  write.finally(() => { if (nasWrites.get(my.ref) === write) nasWrites.delete(my.ref); });
}
$('#nasRetry').addEventListener('click', () => { if (book?.info) queueNas(book, 0); });

// ── 함께 보기: 5초마다 책을, 30초마다 「보는 중」을 ─────────────────
function startPolling() {
  clearInterval(pollTimer);
  pollTimer = setInterval(poll, POLL_MS);
  clearInterval(presenceTimer);
  presenceTimer = setInterval(sendPresence, PRESENCE_MS);
}
let polling = false;
async function poll() {
  const my = book; if (!my || !my.info || polling || saving || document.hidden) return;
  polling = true;
  try {
    const r = await api.getBook(my.id, my.rev);
    if (book !== my || saving) return;
    my.viewers = r.viewers;
    if (!r.same && r.project && r.rev > my.rev) { my.project = r.project; my.rev = r.rev; my.updatedBy = r.updatedBy; refreshEdits(); }
    updateStatus();
  } catch (e) { signedOut(e); } finally { polling = false; }
}
function sendPresence() {
  if (!token) return;
  const bookId = book && book.id;
  api.presence({ device, bookId: bookId || null, ...(bookId && editing?.s >= 0 ? { editing: C.editingKey(editing.s) } : {}) }).catch(() => {});
}
function closeBook() {
  clearInterval(pollTimer); pollTimer = null;
  if (book) {
    if (nasTimer) { clearTimeout(nasTimer); pushNas(book, book.nasRequest, token); }
    for (const u of book.blobs.values()) URL.revokeObjectURL(u);
    if (book.pickedUrl) URL.revokeObjectURL(book.pickedUrl);
  }
  book = null; editing = null; readerFocus = null;
  $('#reader').inert = false; $('#sheet').hidden = true; $('#fragmentSheet').hidden = true; $('#edSheet').hidden = true;
  if (token) sendPresence();
}
$('#backBtn').addEventListener('click', () => { show('shelf'); closeBook(); loadShelf(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && book) { poll(); sendPresence(); } });

// 안드로이드 뒤로 가기: 고치기 칸 → 책장 → 앱 끝
try {
  App.addListener('backButton', () => {
    if (!$('#sheet').hidden) closeSheet();
    else if (!$('#fragmentSheet').hidden) hideReaderSheet('#fragmentSheet');
    else if (!$('#edSheet').hidden) hideReaderSheet('#edSheet');
    else if (!$('#reader').hidden) $('#backBtn').click();
    else App.exitApp();
  });
} catch { /* 브라우저에서 볼 때 */ }

document.addEventListener('keydown', ev => {
  if (ev.key !== 'Escape') return;
  if (!$('#sheet').hidden) closeSheet();
  else if (!$('#fragmentSheet').hidden) hideReaderSheet('#fragmentSheet');
  else if (!$('#edSheet').hidden) hideReaderSheet('#edSheet');
});

// ── 시작 ────────────────────────────────────────────────
if (token) openShelf(); else { show('login'); $('#email').value = me; }
