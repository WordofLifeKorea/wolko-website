'use strict';
/* WOLKO Publisher (예전 이름 월코 소스북) — 화면 */
const sb = window.sourcebook;
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const TYPES = { heading: '장 제목', subheading: '소제목', paragraph: '본문', list: '목록', quote: '인용', scripture: '성경 인용', question: '토의 질문', note: '인도자 노트' };
const STATUS = { pending: '번역 전', translated: '번역됨', approved: '감수 완료', failed: '번역 실패' };
// 화면에 보이는 단계: 올리면 바로 번역하고, 끝나면 책자로 넘어간다 (감수는 필요할 때만)
const STAGES = [['organized', '정리'], ['translating', '번역'], ['reviewing', '책자 확인'], ['done', 'PDF']];
const stageIndex = (k) => { const i = STAGES.findIndex(s => s[0] === (k === 'approved' ? 'reviewing' : k)); return i < 0 ? 0 : i; };
const THEMES = [
  ['wave', '물결', '짙은 청록 표지, 가는 숫자', '#004f68'],
  ['dawn', '새벽', '자줏빛 표지, 명조 제목', '#7a2632'],
  ['field', '들판', '올리브 녹색, 굵은 고딕', '#3f5a3a'],
  ['ink', '먹', '흰 표지, 붉은 선 하나', 'linear-gradient(90deg,#fbfaf7 70%,#c42a36 70%)'],
];

// Claude 가 만든 디자인 (lib/designs.js 를 <script> 로 읽는다). 못 읽었으면 기본 테마만 쓴다
const W = window.WolkoDesigns || null;
/** 디자인 표지 그림: 디자인 id → { thumb, url } · { drawing } · { loading } · { error } · { none } (아래 「표지 그림」) */
const art = new Map();
const bookDesignOf = (bk) => (W && bk ? W.bookDesign(bk) : null);
// 완성본(원래 틀로 짠 책자)에 디자인 색 입히기 (lib/findesign.js)
const FD = window.WolkoFinDesign || null;
// 사용자 결정 2026-12-19: 앱은 HTML 책의 글만 고친다. 디자인 바꾸기와 NAS PDF 보기는 앱에서 뺀다 (코드는 두고 끈다)
const DESIGN_OFF = true;
const PDF_OFF = true;
/** 작은 표지 (디자인 창). 짜임·색은 styles.css 의 .cover.ds (큰 숫자 표지는 기본 12과로 보여 준다) */
function miniCoverHtml(d, { series = '', title = '', foot = '' } = {}) {
  const m = W.miniCover(d);
  // 완성본 디자인 창에서는 그림을 보이지 않는다 (완성본은 색만 바꾼다)
  return `<div class="cover mini ${m.cls}" style="${esc(m.style)}" aria-hidden="true">${W.coverArt(12, dz.finished ? '' : artThumb(d))}<span class="cv-series">${esc(series)}</span><span class="cv-title">${esc(title)}</span><span class="cv-foot">${esc(foot)}</span></div>`;
}

const state = { projects: [], current: null, auth: { loggedIn: false }, progress: {}, tab: 'booklet', device: '', offline: false, loggedOut: false };
let pendingTranslate = []; // 로그인 뒤 바로 번역할 작업들
const memo = { blockId: null, busy: new Set() };
// 두 판 화면: 고른 책(판마다), 고르고 있는 글, Claude 가 고친 안, 엮기 진행
const edv = { book: { training: 'leader', lesson: 'teacher', lecture: 'leader' }, sel: null, proposal: null, scrollY: 0, progress: {}, asking: false };

function toast(msg, ms = 3200) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, ms);
}
const fmtTime = (iso) => { try { return new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };

function statsOf(p) {
  let total = 0, translated = 0, approved = 0;
  for (const s of p.sections) for (const b of s.blocks) { total++; if (b.status === 'translated' || b.status === 'approved') translated++; if (b.status === 'approved') approved++; }
  return { total, translated, approved };
}

// ── 목록 ───────────────────────────────────────────────
const THEME_NAME = Object.fromEntries(THEMES.map(([k, n]) => [k, n]));
const THEME_ACC = { wave: '#004f68', dawn: '#7a2632', field: '#3f5a3a', ink: '#c42a36' };
const isBusy = (id) => { const r = state.progress[id]; return !!(r && (r.state === 'running' || r.state === 'waiting')); };
/** 다른 컴퓨터(팀원)에서 번역·다듬기 중이면 그 정보 */
const remoteRun = (run) => (run && run.device && run.device !== state.device ? run : null);
const RUN_VERB = { revise: '다듬는', edition: '판으로 엮는' };
const runText = (run) => `${run.name || '다른 분'} 님이 ${RUN_VERB[run.kind] || '번역하는'} 중`;
/** 두 판 엮기는 번역이 끝난 책에서 돌므로 표지를 잠그지 않는다 */
const locksBook = (run) => !!run && run.kind !== 'edition';
/** 나 말고 이 책을 보고 있는 사람들 */
const others = (viewers) => (viewers || []).filter(v => v.device !== state.device);
// ── 간단 보기 (기본) ── 큰 작업(번역·12주/4주 재구성·디자인)은 리소스 개발 프로젝트에서 하고 NAS 에 올린다.
// 앱은 그 책을 불러와 어체·낱말·제목·색만 고쳐 PDF 로 내보낸다. 「번역·엮기 켜기」로 예전 큰 기능을 다시 보일 수 있다 (컴퓨터마다 기억)
const simpleMode = () => document.body.classList.contains('simple');
function setSimple(on) {
  document.body.classList.toggle('simple', on);
  const b = document.getElementById('advBtn');
  if (b) { b.textContent = on ? '번역·엮기 켜기' : '번역·엮기 끄기'; b.setAttribute('aria-pressed', String(!on)); }
}
// 앱은 HTML 책 다듬기만 한다 (2026-12-19): 늘 간단 보기. 예전 큰 기능 켜기 단추는 숨긴다
setSimple(true);
document.getElementById('advBtn').hidden = true;
document.getElementById('advBtn').addEventListener('click', () => {
  const on = !simpleMode();
  try { localStorage.setItem('sb.advanced', on ? '0' : '1'); } catch { /* */ }
  setSimple(on);
  lastListKey = ''; refreshList();
  if (mods.open && $('#moduleDlg').open) renderModuleFiles();
});
const namesOf = (list) => [...new Set(list.map(v => v.name))].join(', ');
let lastListKey = '';
/** cached: 서버에서 다시 받지 않고 받아 둔 책장으로 다시 그린다 (표지 그림이 새로 왔을 때) */
async function refreshList({ cached = false } = {}) {
  if (!cached) {
    const r = await sb.projects.list();
    state.device = r.device || state.device;
    state.loggedOut = !!r.loggedOut;
    state.offline = !!r.offline;
    // PDF 로만 된 완성본(HTML 책이 아닌 것)은 앱 책장에 보이지 않는다. 서버에는 그대로 있다 (html 은 서버가 알려 준다)
    state.projects = (r.books || []).filter(b => !(PDF_OFF && b.stage === 'finished' && b.html === false));
    refreshModules(); // NAS 모듈은 1분에 한 번만 새로 받는다
  }
  // 바뀐 것이 없으면 다시 그리지 않는다 (15초마다 새로 받는다)
  const key = JSON.stringify([state.loggedOut, state.offline, state.projects, state.progress, [...picked]]);
  if (key === lastListKey) return;
  lastListKey = key;
  const ul = $('#projects');
  if (state.loggedOut) {
    $('#libSummary').textContent = '월코 포탈 계정으로 로그인하면 팀 책장이 보여요.';
    ul.innerHTML = '<li class="drop-tile"><button type="button" id="loginTile">로그인하면<br>팀이 올린 책이<br>여기에 보여요</button></li>';
    $('.pick-all').hidden = true;
    picked.clear(); renderPicks();
    return;
  }
  const busyN = state.projects.filter(p => isBusy(p.id) || locksBook(p.run)).length;
  const editingNow = [...new Set(state.projects.flatMap(p => others(p.viewers).filter(v => v.editing).map(v => v.name)))];
  $('#libSummary').textContent = (state.projects.length ? `팀 책장 · 책 ${state.projects.length}권${busyN ? ` · 번역 중 ${busyN}권` : ''}${editingNow.length ? ` · 지금 고치는 분: ${editingNow.join(', ')}` : ''}` : '아직 책이 없어요')
    + (state.offline ? ' · 인터넷이 끊겨 마지막으로 받은 책장을 보여 드려요' : '');
  const q = ($('#libSearch').value || '').trim().normalize('NFC').toLowerCase();
  const shown = state.projects.filter(p => !q || `${p.bookTitle || ''} ${p.title || ''} ${p.series || ''}`.normalize('NFC').toLowerCase().includes(q));
  const card = (p) => {
    const theme = simpleMode() && p.stage === 'finished' ? groupTheme(p) : THEME_NAME[p.theme] ? p.theme : 'wave';
    const design = DESIGN_OFF ? null : bookDesignOf({ theme: p.theme, design: p.design });
    const look = design ? W.miniCover(design) : null;
    const remote = remoteRun(p.run);
    const busy = isBusy(p.id) || locksBook(p.run);
    const binding = !busy && p.run && p.run.kind === 'edition';
    // 번역이 100% 끝날 때까지 표지를 회색으로 잠가 둔다 (진행률은 보여 주지 않는다)
    const locked = busy || (p.total > 0 && p.translated < p.total);
    const kind = remote ? remote.kind : ((state.progress[p.id] || {}).kind || (p.run && p.run.kind));
    const stage = p.stage === 'finished' ? (goneFromNas(p) ? 'NAS에 없음' : simpleMode() ? 'HTML 책' : '완성본') : remote ? runText(remote) : binding ? '판으로 엮는 중' : busy ? (kind === 'revise' ? '다듬는 중' : '번역 중') : locked ? '번역 멈춤' : (STAGES[stageIndex(p.stage)] || STAGES[0])[1];
    const foot = `<span class="cv-foot">${esc(stage)}</span>`;
    const title = p.bookTitle || p.title;
    const seen = others(p.viewers);
    const by = p.createdBy && p.createdBy.name ? ` · ${p.createdBy.name} 올림` : '';
    if (simpleMode() && p.stage === 'finished') return `<li class="book" data-id="${esc(p.id)}">${bookCover(p, title)}
      <span class="bk-name">${esc(title)}</span>${p.originalTitle ? `<span class="bk-orig" lang="en">${esc(p.originalTitle)}</span>` : ''}${shelfMeta(p, seen)}
    </li>`;
    return `<li class="book ${locked ? 'locked' : ''} ${busy ? 'busy' : ''}" data-id="${esc(p.id)}">
      <button type="button" class="cover ${look ? look.cls : `theme-${theme}`} ${picked.has(p.id) ? 'picked' : ''}" ${look ? `style="${esc(look.style)}"` : ''} aria-label="${esc(title)} ${locked ? esc(stage) : '열기'}">
        ${look ? W.coverArt(12, p.stage === 'finished' ? '' : artThumb(design)) : ''}<span class="cv-series">${esc(p.series || (simpleMode() ? 'WOLKO' : 'WOLKO SOURCEBOOK'))}</span>
        <span class="cv-title">${esc(title)}</span>
        ${!look && theme === 'ink' ? '<span class="cv-line"></span>' : ''}${foot}
      </button>
      <input type="checkbox" class="pick" aria-label="${esc(title)} 선택" ${picked.has(p.id) ? 'checked' : ''}>
      <span class="bk-name">${esc(title)}</span>${simpleMode() && p.stage === 'finished' ? shelfMeta(p, seen) : `<span class="bk-meta" title="${esc(design ? `${design.name} 디자인` : `${THEME_NAME[theme]} 테마`)}">${esc(stage)}${esc(by)}</span>
      ${seen.length ? `<span class="bk-who">${esc(namesOf(seen))} 님이 보는 중</span>` : ''}`}
    </li>`;
  };
  ul.innerHTML = (simpleMode()
    // (사용자 2026-12-20: 「세로로 쭉 나열돼 공간 활용을 못 한다」) 묶음 제목 줄 없이 한 격자에 가로로 나란히.
    // 훈련 순서는 표지 왼쪽 위 번호 배지로, 번호 없는 「그 밖의 책」은 같은 격자 맨 뒤
    ? shelfGroups(shown).map(([name, list, step]) => `${list.map(p => step ? card(p).replace(/^\s*<li class="book"[^>]*>/, (m) => `${m}<span class="bk-step" title="${esc(`훈련 순서 ${step}. ${name}`)}">${step}</span>`) : card(p)).join('')}`).join('')
      + (state.projects.length && !shown.length ? `<li class="shelf-empty" role="presentation">「${esc(q)}」에 맞는 책이 없어요.</li>` : '')
      + (state.projects.length ? '' : `<li class="shelf-empty" role="presentation">아직 책이 없어요. NAS 「앱용 HTML 책」 폴더에 책 폴더를 올리면 1분 안에 여기에 꽂혀요.</li>`)
    : state.projects.map(card).join('') + `<li class="drop-tile"><button type="button" id="dropTile">Word·PDF나<br>모듈 폴더·zip을<br>여기에 놓으면<br>바로 번역해요</button></li>`);
  loadShelfCovers();
  for (const id of [...picked]) if (!state.projects.some(p => p.id === id)) picked.delete(id);
  $('.pick-all').hidden = !state.projects.length;
  renderPicks();
}
// ── NAS 모듈 (Translations 폴더) ───────────────────────────
// 홈페이지 서버를 거쳐 NAS 모듈 서비스가 읽은 목록을 본다. 서비스가 아직 연결되지 않았으면 칸을 숨긴다.
const mods = { data: null, at: 0, loading: null, open: null, getting: new Set(), making: false };
const fmtSize = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1e3))}KB`);
const fmtDay = (iso) => { try { return new Date(iso).toLocaleDateString('ko-KR', { year: 'numeric', month: 'numeric', day: 'numeric' }); } catch { return ''; } };
/** 1분에 한 번만 새로 받는다 (force 면 바로) */
function refreshModules({ force = false } = {}) {
  if (!state.auth.loggedIn || state.loggedOut) { mods.data = null; renderModules(); return Promise.resolve(); }
  if (mods.loading) return mods.loading;
  if (!force && mods.data && Date.now() - mods.at < 60000) { renderModules(); return Promise.resolve(); }
  mods.loading = sb.modules.list().then((r) => { mods.data = r; mods.at = Date.now(); }).catch((err) => { mods.listError = errText(err); }).finally(() => { mods.loading = null; renderModules(); lastListKey = ''; refreshList({ cached: true }); autoShelve().finally(syncShelf); });
  return mods.loading;
}
// ── 자동 꽂기: NAS 「앱용 HTML 책」에 올라온 책은 손으로 꽂지 않아도 팀 책장에 꽂힌다 ─────
// (사용자 결정 2026-12-19) 1분마다 NAS 목록을 받을 때 책장에 없는 책을 꽂는다. 책 id 를 NAS 자리로 정해 여러 컴퓨터가 함께 꽂아도 한 권.
// 전에 책장에서 뺀 책은 다시 꽂지 않는다. NAS 에서 없어진 책은 syncShelf 가 책장에서 내린다 (2026-12-20, 아래)
const HTML_ROOT = '앱용 HTML 책';
const inHtmlRoot = (ref) => String(ref || '').normalize('NFC').startsWith(`${HTML_ROOT}/`);
const autoSkip = new Set(); // 이번에 켠 동안 다시 시도하지 않을 책 (책장에서 뺀 책)
const autoWait = new Map(); // 꽂지 못한 책 → 다시 해 볼 시각 (아직 올리는 중이거나 잠깐 끊긴 때. 5분 뒤 다시)
let shelving = null; // 꽂는 중이면 그 일 (새로 고침이 끝나기를 기다린다)
const nasHtmlBooks = (d) => (d && d.modules || []).flatMap(m => (m.books || []).map(ref => ({ ref, name: m.name }))).filter(b => inHtmlRoot(b.ref));
/**
 * manual: 새로 고침 단추·⌘R. 5분 기다림을 무시하고 바로 다시 해 보고, 결과를 돌려준다
 * @returns {{added:number, removed:string[], failed:{ref:string,error:string}[]}}
 */
async function autoShelve({ manual = false } = {}) {
  const none = { added: 0, removed: [], failed: [] };
  if (shelving) { await shelving.catch(() => {}); if (!manual) return none; }
  const d = mods.data;
  if (!d || !d.configured || d.stale || d.error || state.loggedOut || state.offline) return none;
  const books = nasHtmlBooks(d).filter(b => !bookFrom(b.ref));
  const removed = books.filter(b => autoSkip.has(b.ref)).map(b => b.ref);
  const todo = books.filter(b => !autoSkip.has(b.ref) && (manual || !(autoWait.get(b.ref) > Date.now())));
  if (!todo.length) return { ...none, removed };
  const out = { added: 0, removed, failed: [] };
  shelving = (async () => {
    for (const b of todo) {
      const r = await sb.modules.makeHtmlBook(b.ref, b.name, true).catch(err => ({ ok: false, error: errText(err) }));
      if (r.ok) { out.added++; autoWait.delete(b.ref); } else if (r.removed) { autoSkip.add(b.ref); out.removed.push(b.ref); } else { autoWait.set(b.ref, Date.now() + 5 * 60 * 1000); out.failed.push({ ref: b.ref, error: r.error || '' }); }
    }
  })();
  try { await shelving; } finally { shelving = null; }
  if (out.added) { await refreshList(); if (!manual) toast(`NAS 에 새로 올라온 책 ${out.added}권을 책장에 꽂았어요.`, 5000); }
  renderModules();
  return out;
}
/** 책 폴더 이름 (「앱용 HTML 책/한걸음 더」 → 「한걸음 더」) */
const refName = (ref) => String(ref).split('/').slice(1).join(' / ') || String(ref);
/**
 * 새로 고침 (사용자 2026-12-20: 「새로고침 버튼이 작동을 안 한다, 찾지 못한 교재는 뜨지 않는다」):
 * 팀 책장과 NAS 목록을 바로 다시 받고, 책장에 없는 책을 꽂고, book.json 을 다시 읽은 뒤 무엇을 했는지 보여 준다
 */
let refreshingAll = false;
async function shelfRefreshNow() {
  if (refreshingAll) return;
  refreshingAll = true;
  const btn = $('#shelfRefresh');
  btn.disabled = true; btn.textContent = '찾는 중…';
  const say = (msg) => { const el = $('#nasStatus'); el.textContent = msg; el.hidden = !msg; toast(msg, 9000); };
  try {
    if (!state.auth.loggedIn || state.loggedOut) { say('로그인해야 팀 책장과 NAS 책을 볼 수 있어요.'); return; }
    mods.listError = '';
    await refreshList();
    if (state.offline) { say('홈페이지 서버에 닿지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.'); return; }
    await refreshModules({ force: true });
    const d = mods.data;
    if (!d || mods.listError) { say(`NAS 책 목록을 받지 못했어요${mods.listError ? `: ${mods.listError}` : ''}. 잠시 뒤 다시 눌러 주세요.`); return; }
    if (!d.configured) { say('NAS 책 서비스에 아직 닿지 않아요. 잠시 뒤 다시 눌러 주세요.'); return; }
    if (d.stale || d.error) { say(`NAS 에 닿지 못해 지난번 목록을 보여 드려요${d.error ? ` (${d.error})` : ''}. 잠시 뒤 다시 눌러 주세요.`); return; }
    const r = await autoShelve({ manual: true });
    refreshedAt.clear(); // 남은 책의 book.json(제목·판)도 바로 다시 읽는다
    await syncShelf();
    const all = nasHtmlBooks(d);
    const missing = all.filter(b => !bookFrom(b.ref));
    const parts = [`NAS 「${HTML_ROOT}」에 ${all.length}권, 책장에 ${all.length - missing.length}권이 있어요.`];
    parts.push(r.added ? `새로 꽂은 책 ${r.added}권.` : missing.length ? '' : '새로 꽂을 책은 없었어요.');
    if (r.removed.length) parts.push(`전에 책장에서 뺀 책 ${r.removed.length}권(${r.removed.map(refName).join(', ')})은 다시 꽂지 않았어요. 아래 NAS 칸에서 그 책을 눌러 「책장에 꽂기」로 다시 꽂을 수 있어요.`);
    if (r.failed.length) parts.push(`꽂지 못한 책 ${r.failed.length}권: ${r.failed.map(f => `${refName(f.ref)}${f.error ? ` (${f.error})` : ''}`).join(', ')}.`);
    say(parts.filter(Boolean).join(' '));
  } finally {
    refreshingAll = false;
    btn.disabled = false; btn.textContent = '↻ 새로 고침';
  }
}
$('#shelfRefresh').addEventListener('click', shelfRefreshNow);
if (sb.onShelfRefresh) sb.onShelfRefresh(() => { if (!$('#library').hidden) shelfRefreshNow(); });
// ── 책장을 NAS 와 맞추기 (2026-12-20): 폴더를 합치거나 옮기거나 제목을 바꾸면 책장도 따라간다 ─────
// · 「앱용 HTML 책」에서 폴더가 사라진 책: 두 번 잇달아 받은 NAS 목록에 없고, 프로그램이 한 번 더 물어봐도 없으면 책장에서 내린다.
//   사람이 뺀 것과 달리 표시해 두어, 같은 폴더가 다시 오면 예전 자리(고친 글 그대로)로 되살아난다.
// · 남은 책: 10분에 한 번 NAS book.json 을 다시 읽어 제목·판 목록을 고치고 표지를 새로 본다.
// 이 컴퓨터 폴더나 「앱용 HTML 책」 밖에서 꽂은 책은 건드리지 않는다
const goneSeen = new Map(); // 책 id → 없다고 처음 본 NAS 목록의 시각
const refreshedAt = new Map(); // 책 id → book.json 을 마지막으로 본 시각
let syncing = false;
async function syncShelf() {
  const d = mods.data;
  if (syncing || !d || !d.configured || d.stale || d.error || state.loggedOut || state.offline) return;
  // 목록에 「앱용 HTML 책」 책이 하나도 없으면 NAS 가 잠깐 이상한 것일 수 있다: 아무것도 내리지 않는다
  if (!(d.modules || []).some(m => (m.books || []).some(inHtmlRoot))) return;
  syncing = true;
  let touched = 0;
  try {
    for (const p of state.projects.filter(x => x.stage === 'finished' && inHtmlRoot(x.fromPath))) {
      if (state.current && state.current.id === p.id) continue; // 열어 둔 책은 닫은 뒤에
      if (goneFromNas(p)) {
        const first = goneSeen.get(p.id);
        if (!first) { goneSeen.set(p.id, mods.at); continue; }
        if (mods.at - first < 50000 || p.run) continue; // 바로 다시 받은 목록이면(올리기 뒤 등) 1분은 기다린다
        const r = await sb.modules.dropGoneBook(p.id, p.fromPath).catch(() => null);
        if (r && (r.ok || r.still)) goneSeen.delete(p.id);
        if (r && r.ok) touched++;
        continue;
      }
      goneSeen.delete(p.id);
      if (Date.now() - (refreshedAt.get(p.id) || 0) < 10 * 60 * 1000) continue;
      refreshedAt.set(p.id, Date.now());
      const r = await sb.modules.refreshHtmlBook(p.id).catch(() => null);
      if (r && r.ok) { nasCover.delete(p.fromPath); touched++; }
    }
  } finally { syncing = false; }
  if (touched) { lastListKey = ''; await refreshList(); }
}
// ── 책장 (간단 보기, 2026-12-19 새 짜임): 묶음별 표지 카드 · 찾기 · 판·과 수 · 최근 고친 분 · 지금 고치는 분 ─────
/** 묶음 이름: 시리즈가 있으면 시리즈, 없으면 제목 앞부분(「놓치고 있는 한 조각 12과」 → 「놓치고 있는 한 조각」). 한 권뿐인 묶음은 「그 밖의 책」 */
function groupName(p) {
  if (p.series) return p.series;
  const t = String(p.bookTitle || p.title || '').trim();
  const m = t.match(/^(.+?)\s+(?:\d+\s*(?:과|주)|전체판|추천안|교사|한\s*시간|소책자|\().*$/);
  return m ? m[1] : t;
}
/** 같은 묶음은 같은 표지 색 (책장에서 한눈에 묶이게) */
const GROUP_THEMES = ['wave', 'dawn', 'field'];
function groupTheme(p) {
  const names = [...new Set(state.projects.map(groupName))].sort((a, b) => a.localeCompare(b, 'ko'));
  return GROUP_THEMES[Math.max(0, names.indexOf(groupName(p))) % GROUP_THEMES.length];
}
/**
 * 책장 묶음. 훈련 순서(book.json "order")가 있는 묶음이 먼저 그 순서대로, 차례 번호(1, 2, …)를 매긴다.
 * (세 번째 값 = 차례 번호, 없으면 0) 순서가 없는 묶음은 그 뒤에 이름 순, 순서 없는 한 권짜리는 맨 뒤 「그 밖의 책」. 묶음 안의 책도 순서 → 제목 순
 */
function shelfGroups(list) {
  const O = window.WolkoOrder || { byOrder: (a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'ko'), groupRank: () => Infinity };
  const map = new Map();
  for (const p of list) { const g = groupName(p); if (!map.has(g)) map.set(g, []); map.get(g).push(p); }
  const rest = [];
  const out = [];
  for (const [g, l] of map) {
    l.sort(O.byOrder);
    if (l.length > 1 || O.groupRank(l) < Infinity) out.push([g, l]); else rest.push(...l);
  }
  out.sort((a, b) => (O.groupRank(a[1]) - O.groupRank(b[1])) || a[0].localeCompare(b[0], 'ko'));
  let step = 0;
  for (const g of out) g[2] = O.groupRank(g[1]) < Infinity ? ++step : 0;
  rest.sort(O.byOrder);
  if (rest.length) out.push([out.length ? '그 밖의 책' : '', rest]);
  return out;
}
function shelfMeta(p, seen) {
  const parts = [];
  if (p.editions && p.editions.length) parts.push(`판 ${p.editions.length}개`);
  if (p.lessons) parts.push(`${p.lessons}과`);
  const when = p.updatedAt ? fmtDay(p.updatedAt) : '';
  const who = p.updatedBy && p.updatedBy.name;
  const editing = seen.filter(v => v.editing);
  return `<span class="bk-meta">${esc(parts.join(' · ') || 'HTML 책')}${goneFromNas(p) ? ' · <b class="bk-gone">NAS에 없음</b>' : ''}</span>
      ${when ? `<span class="bk-meta">최근 고침 ${esc(when)}${who ? ` · ${esc(who)}` : ''}</span>` : ''}
      ${seen.length ? `<span class="bk-who">● ${esc(namesOf(editing.length ? editing : seen))} 님이 ${editing.length ? '고치는' : '보는'} 중</span>` : ''}`;
}
/**
 * 책장 표지 카드 = 그 책의 첫 쪽(속표지)을 작게 (크림 종이, 책의 주색 제목, 강조 막대, 판 이름, 월코).
 * 색은 책의 style.css 에서 꽂을 때 읽어 둔 것(colors). 표지 그림을 골랐으면 위쪽에 그림
 */
const okColor = (v, d) => (/^#[0-9a-fA-F]{3,8}$/.test(String(v || '')) ? v : d);
const shortEd = (label) => String(label).replace(/^\d+주\s*/, '');
function bookCover(p, title) {
  const c = p.colors || {};
  const style = `--bk-main:${okColor(c.main, '#0F4C5C')};--bk-accent:${okColor(c.accent, '#2E8B57')};--bk-paper:${okColor(c.paper, '#F8F4EC')}`;
  const eds = [...new Set((p.editions || []).map(shortEd))];
  const course = [...new Set((p.editions || []).map(e => (String(e).match(/^(\d+주)/) || [])[1]).filter(Boolean))].join('·');
  return `<button type="button" class="cover bookish" style="${esc(style)}" aria-label="${esc(title)} 열기">
        <span class="bk-art" aria-hidden="true"></span>
        <span class="bk-bar"></span>
        ${course || p.lessons ? `<span class="bk-course">${esc(course ? `${course} 과정` : `${p.lessons}과`)}</span>` : ''}
        <span class="bk-title">${esc(title)}</span>
        ${eds.length ? `<span class="bk-eds">${esc(eds.slice(0, 3).join(' · '))}${eds.length > 3 ? ' …' : ''}</span>` : ''}
        <span class="bk-brand">월코${goneFromNas(p) ? ' · NAS에 없음' : ''}</span>
      </button>`;
}
/** 고른 표지 그림이 있는 책은 책장 표지에 그 그림을 (받아 둔 그림 파일) */
const shelfCover = new Map(); // `${id}:${c}` → url
const nasCover = new Map(); // fromPath → url ('' 받는 중·없음)
function loadShelfCovers() {
  for (const p of state.projects) {
    // 책 폴더의 표지 그림이 먼저 (카드 전체를 그 그림으로)
    if (p.stage === 'finished' && inHtmlRoot(p.fromPath)) {
      const ref = p.fromPath;
      const full = (url) => { const b = document.querySelector(`#projects li[data-id="${CSS.escape(p.id)}"] .cover`); if (b && url) { b.classList.add('full-art'); b.style.setProperty('--art', `url("${url}")`); } };
      if (nasCover.has(ref)) { if (nasCover.get(ref)) { full(nasCover.get(ref)); continue; } }
      else {
        nasCover.set(ref, '');
        sb.cover.nas(ref).then((r) => { if (r && r.ok && r.url) { nasCover.set(ref, r.url); full(r.url); } else if (!r || !r.ok) nasCover.delete(ref); }).catch(() => nasCover.delete(ref));
      }
    }
    if (!p.cover) continue;
    const key = `${p.id}:${p.cover}`;
    const put = (url) => { const b = document.querySelector(`#projects li[data-id="${CSS.escape(p.id)}"] .cover`); if (b && url) { b.classList.add('has-art'); b.style.setProperty('--art', `url("${url}")`); } };
    if (shelfCover.has(key)) { put(shelfCover.get(key)); continue; }
    shelfCover.set(key, '');
    sb.cover.file(p.id, p.cover).then((r) => { if (r && r.ok) { shelfCover.set(key, r.url); put(r.url); } else shelfCover.delete(key); }).catch(() => shelfCover.delete(key));
  }
}
$('#libSearch').addEventListener('input', () => { picked.clear(); lastListKey = ''; refreshList({ cached: true }); });
/** NAS 목록을 제대로 받았는데 그 안에 없는 「앱용 HTML 책」 책 */
function goneFromNas(p) {
  const d = mods.data;
  if (!d || !d.configured || d.stale || d.error || p.stage !== 'finished' || !inHtmlRoot(p.fromPath)) return false;
  const ref = p.fromPath.normalize('NFC');
  return !(d.modules || []).some(m => (m.books || []).some(b => b.normalize('NFC') === ref));
}
// 모듈이 많으면 책장이 밀려나지 않도록 칸을 접어 둘 수 있다 (컴퓨터마다 기억)
function setModsOpen(open) {
  $('#nasMods').classList.toggle('closed', !open);
  $('#modules').hidden = !open;
  $('#nasToggle').textContent = open ? '접기' : '펼치기';
  $('#nasToggle').setAttribute('aria-expanded', String(open));
}
setModsOpen(localStorage.getItem('sb.nasModsClosed') !== '1');
$('#nasToggle').addEventListener('click', () => {
  const open = $('#modules').hidden;
  try { localStorage.setItem('sb.nasModsClosed', open ? '0' : '1'); } catch { /* */ }
  setModsOpen(open);
});
/** 이 파일로 만든 책 (책장에 있으면). 완성본은 그 폴더의 PDF 와 「인쇄」 하위 폴더의 PDF 를 모두 담는다 (lib/finished.js 와 같은 규칙) */
const dirOfPath = (p) => String(p).split('/').slice(0, -1).join('/');
const isPdfPath = (p) => /\.pdf$/i.test(String(p || ''));
function inFinishedBook(b, p) {
  if (b.stage !== 'finished' || !b.fromPath || !isPdfPath(p)) return false;
  if (isPdfPath(b.fromPath)) return b.fromPath === p;
  const d = dirOfPath(p);
  return d === b.fromPath || (dirOfPath(d) === b.fromPath && /인쇄/.test(d.split('/').pop()));
}
const bookFrom = (p) => state.projects.find(b => b.fromPath === p || inFinishedBook(b, p));
let lastModKey = '';
function renderModules() {
  const d = mods.data;
  const show = !!(d && d.configured && !state.loggedOut);
  $('#nasMods').hidden = !show;
  if (!show) { lastModKey = ''; return; }
  // 읽은 시각(scannedAt)은 받을 때마다 바뀌므로 빼고, 목록이 바뀌었을 때만 다시 그린다
  const key = JSON.stringify([d.modules, d.stale, d.error, state.projects.map(b => b.fromPath || ''), [...autoSkip]]);
  if (key === lastModKey) return;
  lastModKey = key;
  const list = d.modules || [];
  const files = list.reduce((n, m) => n + m.files.length, 0);
  $('#nasSummary').textContent = d.error && !list.length ? d.error
    : `${list.every(m => !m.files.length) ? `HTML 책 ${list.length}권` : `Translations 폴더 · 모듈 ${list.length}개, 문서 ${files}개`}${d.stale ? ` · NAS에 닿지 못해 마지막으로 받은 목록이에요` : ''}`;
  $('#modules').innerHTML = list.map((m, i) => `<li><button type="button" class="mod-card" data-i="${i}">
      <span class="mod-name">${esc(m.name)}</span>
      <span class="mod-meta">${!m.files.length ? `HTML 책${m.books.length > 1 ? ` ${m.books.length}권` : ''}${bookFrom(m.books[0]) ? ' · 책장에 있음' : inHtmlRoot(m.books[0]) ? (autoSkip.has(m.books[0]) ? ' · <b class="mod-off">책장에서 뺀 책</b>' : ' · <b class="mod-off">책장에 없음</b>') : ''}` : `${(m.books || []).length ? `HTML 책 ${m.books.length}권 · ` : ''}${m.file ? '문서 1개' : `문서 ${m.files.length}개`} · ${esc(fmtSize(m.bytes || 0))}`}</span>
      ${m.mtime && m.files.length ? `<span class="mod-meta">${esc(fmtDay(m.mtime))} 고침</span>` : ''}
    </button></li>`).join('');
  if (mods.open && $('#moduleDlg').open) renderModuleFiles();
}
$('#modules').addEventListener('click', (e) => {
  const btn = e.target.closest('.mod-card');
  if (!btn || !mods.data) return;
  const m = mods.data.modules[Number(btn.dataset.i)];
  if (!m) return;
  mods.open = m.path;
  renderModuleFiles();
  $('#moduleDlg').showModal();
});
function renderModuleFiles() {
  const m = mods.data && mods.data.modules.find(x => x.path === mods.open);
  if (!m) { $('#moduleDlg').close(); return; }
  // 다시 그려도 누르던 버튼에 초점이 남게
  const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('#modFiles button[data-act]');
  const focus = had ? { path: had.closest('li').dataset.path, act: had.dataset.act } : null;
  $('#modTitle').textContent = m.name;
  $('#modWhere').textContent = `NAS · Translations / ${m.path}`;
  // 모듈 폴더 안의 하위 폴더별로 묶는다
  const groups = new Map([['', []]]); // 모듈 폴더 바로 아래 문서가 먼저
  for (const f of m.files) {
    const parts = f.path.split('/');
    const folder = m.file ? '' : parts.slice(1, -1).join(' / ');
    if (!groups.has(folder)) groups.set(folder, []);
    groups.get(folder).push(f);
  }
  // HTML 책(WOLKO 책 HTML 규약: 책 폴더/html/book.json) — 판 여섯 개를 한 권으로 꽂는다
  const books = (m.books || []).map((b) => {
    const have = bookFrom(b);
    const name = b.split('/').slice(1).join(' / ') || b;
    return `<li data-path="${esc(b)}"><span class="mf-text"><span class="mf-name" title="${esc(b)}">${esc(name)}</span>
      <span class="mf-meta">HTML 책 (판 HTML·book.json)${have ? ` · <span class="mf-have">책장에 있음</span>` : ''}</span></span>
      <button type="button" class="btn sm" data-act="html" aria-label="${esc(name)} HTML 책 책장에 꽂기" aria-disabled="${mods.making}">책장에 꽂기</button></li>`;
  }).join('');
  $('#modFiles').innerHTML = (books ? `<h3>HTML 책</h3><ul>${books}</ul>` : '') + [...groups].filter(([, list]) => list.length).map(([folder, list]) => `${folder ? `<h3>${esc(folder)}</h3>` : '<h3>모듈 폴더</h3>'}<ul>${list.map((f) => {
    const have = bookFrom(f.path);
    return `<li data-path="${esc(f.path)}"><span class="mf-text"><span class="mf-name" title="${esc(f.name)}">${esc(f.name)}</span>
      <span class="mf-meta">${esc(fmtSize(f.size))}${f.mtime ? ` · ${esc(fmtDay(f.mtime))}` : ''}${have ? ` · <span class="mf-have">책장에 있음</span>` : ''}</span></span>
      <button type="button" class="btn ghost sm" data-act="get" aria-label="${esc(f.name)} 받기" aria-disabled="${mods.getting.has(f.path)}">받기</button>${simpleMode()
        ? (/\.pdf$/i.test(f.path) ? `<button type="button" class="btn sm" data-act="book" aria-label="${esc(f.name)} 책장에 꽂기" aria-disabled="${mods.making}">책장에 꽂기</button>` : '')
        : `<button type="button" class="btn sm" data-act="book" aria-label="${esc(f.name)}로 책 만들기" aria-disabled="${mods.making}">책 만들기</button>`}</li>`;
  }).join('')}</ul>`).join('');
  if (focus) {
    const li = [...$('#modFiles').querySelectorAll('li')].find(x => x.dataset.path === focus.path);
    const btn = li && li.querySelector(`button[data-act="${focus.act}"]`);
    if (btn) btn.focus();
  }
}
/** 한국어 원고로 만든 책이면 알림 글 (영어 문단만 번역하는지, 바로 두 판으로 엮는지) */
function koreanNote(project) {
  if (!project || project.sourceLang !== 'ko') return '';
  const left = (project.sections || []).reduce((n, s) => n + s.blocks.filter(b => b.status === 'pending').length, 0);
  return left ? `한국어 문단은 그대로 두고 영어 문단 ${left}개만 번역해요.` : '한국어 문서라 번역하지 않고 그대로 옮겼어요. 이어서 판으로 엮어요.';
}
$('#modClose').addEventListener('click', () => { $('#moduleDlg').close(); });
$('#moduleDlg').addEventListener('close', () => { mods.open = null; });
$('#modFiles').addEventListener('click', async (e) => {
  // 하는 중인 버튼은 aria-disabled 로 막는다 (disabled 로 하면 다시 그릴 때 초점이 빠진다)
  const btn = e.target.closest('button[data-act]');
  if (!btn || btn.getAttribute('aria-disabled') === 'true') return;
  const p = btn.closest('li').dataset.path;
  const m = mods.data && mods.data.modules.find(x => x.path === mods.open);
  const setBusy = () => { if (mods.open && $('#moduleDlg').open) renderModuleFiles(); };
  if (btn.dataset.act === 'get') {
    mods.getting.add(p); setBusy();
    toast('NAS에서 받는 중이에요…', 20000);
    let r;
    try { r = await sb.modules.download(p); } catch (err) { r = { ok: false, error: err.message }; }
    finally { mods.getting.delete(p); setBusy(); }
    toast(r.ok ? '내려받기 폴더에 저장했어요.' : r.error, 5000);
    return;
  }
  if (btn.dataset.act === 'html') {
    const had = bookFrom(p);
    if (had) { toast(`이미 책장에 있어요: 「${had.bookTitle || had.title}」. NAS 에서 바뀐 HTML 은 책을 열 때 맞춰요.`, 6000); return; }
    mods.making = true; setBusy();
    toast('NAS 에서 HTML 책을 받아 꽂는 중이에요…', 60000);
    let r;
    try { r = await sb.modules.makeHtmlBook(p, m ? m.name : ''); } catch (err) { r = { ok: false, error: err.message }; }
    finally { mods.making = false; setBusy(); }
    if (!r.ok) { toast(r.error || 'HTML 책을 꽂지 못했어요.', 6000); return; }
    $('#moduleDlg').close();
    await refreshList();
    toast('HTML 책을 꽂았어요. 글을 눌러 고치면 NAS 「앱 수정본」에도 따로 저장해요.', 6000);
    openFinished(r.project.id);
    return;
  }
  const name = p.split('/').pop();
  const have = bookFrom(p);
  const simple = simpleMode();
  if (simple && have) { toast(`이미 책장에 있어요: 「${have.bookTitle || have.title}」. NAS 에서 바뀐 판은 책을 열 때 맞춰요.`, 6000); return; }
  if (!simple && !confirm(have ? `「${name}」로 만든 책 「${have.bookTitle || have.title}」이 이미 책장에 있어요. 새 책을 하나 더 만들까요?` : `「${name}」로 책장에 새 책을 만들까요?`)) return;
  // 만드는 동안은 (목록을 새로 그려도) 책 만들기를 다시 누를 수 없다
  mods.making = true; setBusy();
  toast(simple ? '책장에 꽂는 중이에요…' : 'NAS에서 받아 책을 만드는 중이에요…', 60000);
  let r;
  try { r = await sb.modules.makeBook(p, m ? m.name : '', !!(m && m.file), { finishedOnly: simple }); } catch (err) { r = { ok: false, error: err.message }; }
  finally { mods.making = false; setBusy(); }
  if (r.canceled) { toast('그만뒀어요.'); return; }
  if (!r.ok) { toast(r.error || '책을 만들지 못했어요.', 6000); return; }
  $('#moduleDlg').close();
  // 완성본은 번역하지 않고 바로 연다
  if (r.finished) { await refreshList(); toast('완성본으로 꽂았어요. NAS 에서 파일이 바뀌면 열 때 새 판으로 맞춰요.', 6000); openFinished(r.project.id); return; }
  const note = koreanNote(r.project);
  if (await startTranslate(r.project.id, { quiet: !!note }) && note) toast(note, 6000);
  await refreshList();
});

// ── 완성본 (다 짠 한국어 책자를 그대로 꽂은 책) ─────────────
// 편집 화면처럼 연다: 왼쪽 과·NAS 파일, 가운데 짠 책자, 오른쪽 누른 글의 원고 칸.
// 원고(NAS 책 폴더의 source/)가 있으면 원래 틀 그대로 짜서 보여 주고, 글을 눌러 고치면 다시 짠다. 원고가 없으면 NAS PDF 를 가운데에 띄운다.
const ED_NAMES = { t: '교사용', el: '초등용', mh: '중고등용' };
const ED_ORDER = ['t', 'el', 'mh'];
const fv = {
  id: null, project: null, source: null, ms: null, // ms: { lessons:[{no,unit,title,fields}], editions, folder, edited }
  ed: null, pdfPath: null, lesson: -1, sel: null, // sel: { index, fi, j, k } · 글 토막 꼴은 { unit: { f, s, t, line, edited, orig } }
  timers: new Map(), pending: new Map(), drafts: new Map(), seq: 0, scrollY: 0, over: [], proposal: null, asking: false, note: '',
  failed: new Map(), recovery: new Map(), resetting: false, savedAt: 0, nas: null, draftOnDisk: false,
  pdfSeq: 0, pdfPal: null, // 원고 없는 책: 띄운 PDF 차례(늦게 온 답 버리기) · PDF 틀 색 { path, palette, error }
  // 함께 고치기: 글 토막마다 마지막으로 안 서버 글('파일:자리' → 글). 저장할 때 보내 그사이 다른 분이 고쳤는지 서버가 견준다
  known: new Map(), conflict: null, // conflict: { key, d, theirs, by } 다른 분과 같은 글을 함께 고친 때
  // 되돌리기·다시 하기: 저장된 글 고침 한 번이 한 걸음 { ukey, f, s, before, after, all }. 책을 열 때마다 새로
  undo: [], redo: [],
};
const edited = (p) => !!(p && p.manuscript && (p.manuscript.lessons || (p.manuscript.edits && p.manuscript.edits.length) || (p.manuscript.ids && Object.keys(p.manuscript.ids).length)));
const isHtmlMs = () => !!(fv.ms && fv.ms.html);
const isTextMs = () => !!(fv.ms && fv.ms.kind === 'text');
/** 판 이름: 12과 꼴은 교사용·초등용·중고등용, 글 토막 꼴은 맞춘 완성본 PDF 이름(인도자용·학생용…) */
// 「함께 바꾸기」: 이 토막에만 걸린다. 고른 뒤에 눌러도 지금 쓴 글로 다시 저장한다
document.querySelector('#finView aside').addEventListener('change', (e) => {
  if (e.target.id !== 'fvSame') return;
  const u = fv.sel && fv.sel.unit;
  if (!u) return;
  fv.sameFor = e.target.checked ? `${u.f}:${u.s}` : null;
  const key = `u:${u.f}:${u.s}`;
  const draft = fv.drafts.get(key);
  if (draft && !fv.pending.has(key) && !fv.timers.has(key)) {
    const next = { ...draft, all: e.target.checked };
    fv.drafts.set(key, next);
    if (fv.conflict?.key === key.slice(2)) fv.conflict.d = next;
    rememberFvDrafts();
    return;
  }
  const ta = $('#fvField textarea[data-unit]');
  if (ta && (draft || e.target.checked)) ta.dispatchEvent(new Event('input', { bubbles: true }));
});
const edName = (ed) => (fv.ms && fv.ms.names && fv.ms.names[ed]) || ED_NAMES[ed] || ed;
const overText = (label, over) => (over && over.length ? `${label} ${over.join('·')}쪽에서 글이 쪽 밖으로 넘쳐요. 넘친 글은 잘려 보이니 줄여 주세요.` : '');
const fvStatus = (t, warn = false) => { $('#fvStatus').textContent = t || ''; $('#fvStatus').classList.toggle('warn', !!warn); };

function fvDraftKey() {
  const email = myEmail();
  return email && fv.id ? 'sb.finished.draft:' + JSON.stringify([email.toLowerCase(), fv.id]) : '';
}
function rememberFvDrafts() {
  const key = fvDraftKey();
  fv.draftOnDisk = false;
  if (!key) return;
  const drafts = [...fv.drafts].filter(([, draft]) => !draft?.hist);
  try {
    if (drafts.length || fv.recovery.size) {
      localStorage.setItem(key, JSON.stringify({ drafts, recovery: [...fv.recovery] }));
      fv.draftOnDisk = true;
    } else localStorage.removeItem(key);
  } catch { /* 저장소가 비활성화되어도 열린 책에는 초안을 둔다 */ }
}
function restoreFvDrafts() {
  const key = fvDraftKey();
  if (!key) return;
  try {
    const stored = JSON.parse(localStorage.getItem(key) || '{}');
    fv.recovery = new Map(stored.recovery || []);
    for (const [k, draft] of stored.drafts || []) {
      if (!draft || typeof draft !== 'object') continue;
      const unitDraft = k.startsWith('u:');
      const [index, fi] = unitDraft ? [] : k.split(':').map(Number);
      const field = fv.ms.lessons[index]?.fields[fi];
      const compatible = unitDraft === isTextMs() && draft.sourceVersion === fv.ms.sourceVersion
        && (unitDraft ? !!draft.selection?.unit : !!field && JSON.stringify(field.path) === JSON.stringify(draft.path));
      if (!compatible) {
        fv.recovery.set(JSON.stringify([k, draft.sourceVersion]), draft);
        continue;
      }
      fv.drafts.set(k, draft);
      fv.failed.set(k, '지난번에 저장하지 못한 글을 불러왔어요.');
      if (unitDraft) {
        fv.lesson = draft.lesson;
        fv.sel = draft.selection;
        if (fv.ms.editions.includes(draft.ed)) { fv.ed = draft.ed; edLessons(true); }
        fv.known.set(k.slice(2), draft.seen);
      } else {
        fv.lesson = index;
        fv.sel = { index, fi };
      }
    }
    fv.draftOnDisk = fv.drafts.size + fv.recovery.size > 0;
  } catch { /* 읽을 수 없는 초안은 적용하지 않는다 */ }
}
function renderFvSaveState() {
  const busy = fv.pending.size > 0 || fv.timers.size > 0;
  const waiting = fv.drafts.size + fv.recovery.size;
  const failed = fv.failed.size > 0 || !!fv.conflict;
  const messages = [];
  if (busy) messages.push('팀 책장에 저장 중…');
  else if (waiting) messages.push(fv.draftOnDisk ? '팀 책장에 미저장 · 이 기기에 초안 보관 중' : '팀 책장에 미저장 · 이 화면에 초안 보관 중');
  else if (fv.savedAt) messages.push('팀 책장 저장 완료');
  if (fv.nas?.pending) messages.push('NAS 반영 대기');
  else if (fv.nas) messages.push(fv.nas.ok ? 'NAS 반영 완료' : 'NAS 반영 실패');
  const status = $('#fvSaveState');
  status.textContent = messages.join(' · ');
  status.classList.toggle('warn', failed || fv.nas?.ok === false);
  $('#fvRetry').hidden = busy || !fv.drafts.size || !!fv.conflict;
  $('#fvDiscard').hidden = busy || !waiting || !!fv.conflict;
  const recovered = $('#fvRecovery');
  recovered.hidden = !fv.recovery.size;
  const text = [...fv.recovery.values()].map(draft => Array.isArray(draft.value) ? draft.value.flat().join('\n') : draft.value).join('\n\n');
  if ($('#fvRecoveryText').value !== text) $('#fvRecoveryText').value = text;
}
async function fvReady(message = '저장하지 못한 글이 있어요. 다시 저장하거나 초안을 버려 주세요.') {
  await fvFlush();
  if (!fv.drafts.size && !fv.recovery.size && !fv.conflict) return true;
  toast(message, 6000);
  return false;
}
$('#fvRetry').addEventListener('click', async () => {
  for (const key of [...fv.drafts.keys()]) {
    if (fv.conflict) break;
    if (key.startsWith('u:')) await fvSaveUnit(key);
    else await fvSave(...key.split(':').map(Number));
  }
  renderFvSide();
});
$('#fvDiscard').addEventListener('click', () => {
  if (fv.pending.size || fv.timers.size || fv.conflict || (!fv.drafts.size && !fv.recovery.size)) return;
  if (!confirm('이 기기에 남은 미저장 글을 버릴까요? 팀 책장에 저장한 글은 남아요.')) return;
  fv.drafts.clear(); fv.failed.clear(); fv.recovery.clear();
  rememberFvDrafts(); renderFvSaveState(); renderFvSide();
});

async function openFinished(id) {
  await settleEdits();
  if (!(await fvReady())) return;
  const p = state.projects.find(x => x.id === id);
  $('#fvFilesBox').open = true;
  fv.drafts.clear(); fv.failed.clear(); fv.recovery.clear(); fv.savedAt = 0; fv.draftOnDisk = false;
  renderFvSaveState();
  fv.known.clear(); fv.conflict = null;
  fv.undo = []; fv.redo = []; renderFvHistory();
  Object.assign(fv, { id, project: null, source: null, ms: null, ed: null, pdfPath: null, lesson: -1, sel: null, over: [], proposal: null, asking: false, note: '', scrollY: 0, viewText: '', typedAt: 0, plain: '', plainTag: '', palette: null, sample: null });
  fv.seq++;
  renderFvDesign(); // 앞 책의 디자인 이름·버튼을 지운다
  renderFvNas(null);
  renderFvReviews();
  $('#fvTitle').textContent = p ? (p.titleKo || p.bookTitle || p.title) : '';
  $('#fvWhere').textContent = '';
  $('#fvFiles').innerHTML = '';
  $('#fvLessons').innerHTML = '';
  $('#fvLessonsBox').hidden = true;
  $('#fvEditable').hidden = true;
  $('#fvEditable').open = false;
  $('#fvEds').innerHTML = '';
  $('#fvPreview').srcdoc = '';
  $('#fvPdfFrame').removeAttribute('src');
  $('#fvPdfFrame').hidden = true; $('#fvPreview').hidden = false;
  renderFvSide();
  fvStatus('NAS 와 맞추는 중이에요…');
  $('#library').hidden = true; $('#project').hidden = true; $('#finView').hidden = false;
  sb.projects.presence(id);
  const seq = fv.seq;
  try { fv.project = await sb.projects.load(id); } catch (e) { fv.note = errText(e); }
  if (seq !== fv.seq) return;
  renderFvFiles(); renderFvPeople();
  const r = await sb.finished.sync(id).catch(e => ({ error: errText(e) }));
  if (seq !== fv.seq) return;
  if (r.project) fv.project = r.project;
  fv.source = r.source || null;
  fv.note = r.changed ? `NAS 에서 바뀐 판으로 맞췄어요 (${r.what}).` : r.missing ? 'NAS 에서 이 책자의 파일을 찾지 못했어요. 지난번 목록을 보여 드려요.'
    : (r.stale || r.error) ? 'NAS 에 닿지 못해 지난번 목록을 보여 드려요.' : '';
  renderFvFiles();
  if (fv.source || edited(fv.project)) {
    fvStatus('NAS 에서 원고를 받아 여는 중이에요… (처음에는 글꼴까지 받느라 조금 걸려요)');
    const m = await sb.manuscript.open(id).catch(e => ({ ok: false, error: errText(e) }));
    if (seq !== fv.seq) return;
    if (m.ok) {
      fv.ms = m.kind === 'text'
        ? { kind: 'text', html: !!m.html, lessonsBy: m.lessonsBy || null, sourceVersion: m.sourceVersion, bookCover: !!m.bookCover, reviews: m.reviews || null, reviewNote: m.reviewNote || '', lessons: m.lessons || [], editions: m.editions.map(e => e.ed), names: Object.fromEntries(m.editions.map(e => [e.ed, e.label])), folder: m.folder, edited: m.edited, stale: m.stale, missed: m.missed || 0 }
        : { kind: 'lessons', lessons: m.lessons, sourceVersion: m.sourceVersion, editions: ED_ORDER.filter(e => (m.editions || []).includes(e)), folder: m.folder, edited: m.edited, stale: m.stale };
      if (m.project) fv.project = m.project;
      fv.ed = fv.ms.editions[0] || null;
      edLessons();
      restoreFvDrafts(); renderFvSaveState();
      $('#fvFilesBox').open = false; // 원고로 짠 책이 가운데에 — 처음 PDF 들은 접어 둔다
      renderFvLessons(); renderFvEds(); renderFvFiles(); renderFvSide(); renderFvHistory();
      renderFvNas(await sb.manuscript.nasState(id).catch(() => null));
      await refreshFvPreview();
      autoCover(id);
      return;
    }
    fv.note = [fv.note, PDF_OFF ? `책을 열지 못했어요: ${m.error}` : `원고를 열지 못해 NAS PDF 로 보여 드려요: ${m.error}`].filter(Boolean).join(' ');
  }
  // 원고가 없는 완성본: NAS PDF 를 가운데에
  renderFvEds(); renderFvSide();
  const first = fvPdfItems()[0];
  if (first) showFvPdf(first.path); else fvStatus(fv.note);
}
// 앱에서는 NAS 의 PDF 를 띄우지 않는다 (사용자 결정 2026-12-19: PDF 는 「확인용 PDF 책」 폴더에서 눈으로만 확인)
const fvPdfItems = () => (PDF_OFF ? [] : ((fv.project && fv.project.finished && fv.project.finished.items) || []).filter(i => !i.print));
async function closeFinished() {
  if (!(await fvReady())) return;
  fv.seq++;
  dropFvConflict(); // 고르지 않은 채 닫으면 내 글을 알림으로 남긴다
  fv.known.clear(); fv.conflict = null; $('#fvPeople').hidden = true;
  fv.undo = []; fv.redo = []; cv.list = [];
  if ($('#coverDlg').open) $('#coverDlg').close();
  fv.id = null; fv.project = null; fv.ms = null; fv.sel = null; fv.plain = ''; fv.plainTag = ''; fv.palette = null; fv.sample = null; fv.pdfPal = null;
  if ($('#designDlg').open && dz.finished) $('#designDlg').close();
  sb.projects.presence(null);
  $('#fvPreview').srcdoc = '';
  $('#fvPdfFrame').removeAttribute('src');
  $('#finView').hidden = true; $('#library').hidden = false;
  refreshList();
}
$('#fvBack').addEventListener('click', closeFinished);

function renderFvFiles() {
  const p = fv.project;
  if (!p) { $('#fvFilesNote').textContent = fv.note || '불러오는 중이에요…'; return; }
  const f = p.finished || { items: [] };
  $('#fvTitle').textContent = p.titleKo || p.title;
  $('#fvWhere').textContent = f.local && f.html ? `이 컴퓨터의 HTML 책 폴더 · ${f.localDir || ''}${edited(p) ? ' · 고친 글 있음' : ''}` : f.local ? '이 컴퓨터에서 그대로 넣은 PDF (NAS 책장 파일)' : `NAS 원본 · ${f.ref || ''}${edited(p) ? ' · 고친 글 있음' : ''}`;
  $('#fvFilesNote').textContent = [fv.note, fv.ms ? '처음 짜 둔 PDF 예요. 「보기」로 앱에서 고친 책자와 견줘 볼 수 있어요.' : '']
    .filter(Boolean).join(' ');
  $('#fvReset').hidden = !(fv.ms && edited(p));
  $('#fvFilesBox').hidden = PDF_OFF;
  $('#fvFilesSum').textContent = `NAS 완성본 PDF ${f.items.length}개`;
  const groups = [['', f.items.filter(i => !i.print)], ...[...new Set(f.items.filter(i => i.print).map(i => dirOfPath(i.path).split('/').pop()))]
    .map(name => [name, f.items.filter(i => i.print && dirOfPath(i.path).split('/').pop() === name)])];
  $('#fvFiles').innerHTML = groups.filter(([, list]) => list.length).map(([name, list]) => `${name ? `<h3>${esc(name)}</h3>` : ''}<ul>${list.map(i => `
    <li data-path="${esc(i.path)}" class="${fv.pdfPath === i.path ? 'on' : ''}"><span class="mf-text"><span class="mf-name" title="${esc(i.name)}">${esc(i.label)}</span>
      <span class="mf-meta">${esc(fmtSize(i.size || 0))}${i.mtime ? ` · ${esc(fmtDay(i.mtime))}` : ''}</span></span>
      <button type="button" class="btn ghost sm" data-act="get" aria-label="${esc(i.label)} 받기">받기</button><button type="button" class="btn ghost sm" data-act="view" aria-label="${esc(i.label)} 보기">보기</button></li>`).join('')}</ul>`).join('');
}
$('#fvFiles').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn || !fv.project) return;
  const p = btn.closest('li').dataset.path;
  if (btn.dataset.act === 'view') { showFvPdf(p); return; }
  // 원고 없는 책은 보는 것과 같게 디자인 색을 입힌 사본을 (원고 있는 책의 NAS PDF 는 견줘 보는 처음 판이라 그대로)
  const color = fvPdfColor();
  toast(color ? 'NAS에서 받아 디자인 색을 입히는 중이에요…' : 'NAS에서 받는 중이에요…', 60000);
  const r = await sb.finished.save(fv.id, p, { color }).catch(err => ({ ok: false, error: errText(err) }));
  const old = r.stale ? ' NAS 에 닿지 못해 지난번에 받은 판이에요.' : '';
  toast(!r.ok ? r.error : r.colored ? `디자인 색을 입힌 PDF 를 내려받기 폴더에 저장했어요.${old}`
    : r.colorError ? `디자인 색을 입히지 못해 원래 PDF 를 저장했어요: ${r.colorError}${old}` : `내려받기 폴더에 저장했어요.${old}`, 7000);
});
/** 원고 없는 책에 디자인이 있어 PDF 에 색을 입혀 보여 줄지 */
const fvPdfColor = () => !!(!DESIGN_OFF && !fv.ms && fv.project && bookDesignOf(fv.project.booklet));
/** NAS 의 PDF 하나를 가운데 칸에 */
async function showFvPdf(p) {
  const id = fv.id;
  const seq = ++fv.pdfSeq;
  fv.pdfPath = p; fv.ed = null;
  renderFvEds(); renderFvFiles();
  // 원고 없는 책에 디자인이 있으면 PDF 의 색만 디자인 색으로 바꾼 사본을 띄운다 (lib/pdfrecolor.js)
  const color = fvPdfColor();
  fvStatus(color ? 'NAS에서 받아 디자인 색을 입히는 중이에요… (처음 한 번은 조금 걸려요)' : 'NAS에서 받아 여는 중이에요…');
  const r = await sb.finished.file(id, p, { color }).catch(err => ({ ok: false, error: errText(err) }));
  if (fv.id !== id || fv.pdfPath !== p || fv.pdfSeq !== seq) return; // 그사이 다른 PDF·다른 디자인으로 바꿨다
  if (!r.ok) { fvStatus(r.error); return; }
  $('#fvPreview').hidden = true; $('#fvPdfFrame').hidden = false;
  $('#fvPdfFrame').src = r.url;
  const stale = r.stale ? 'NAS 에 닿지 못해 지난번에 받은 판이에요. ' : '';
  fvStatus(fv.ms ? `${stale}NAS 에 있는 처음 PDF 예요. 고치려면 위에서 판을 고르세요.`
    : r.colored ? `${stale}「${r.design}」 디자인 색을 입힌 PDF 예요. 글·쪽·사진은 그대로이고 색만 바뀌었어요. 받기를 누르면 이 PDF 가 저장돼요.`
      : r.nocolor ? `${stale}이 PDF 에서 바꿀 색(책의 주된 색)을 찾지 못해 원래 색으로 보여 드려요.`
        : r.colorError ? `${stale}디자인 색을 입히지 못해 원래 색으로 보여 드려요: ${r.colorError}`
          : `${stale}다 짠 PDF 예요. 이 책은 NAS 에 원고(source)가 없어 글은 고칠 수 없지만, 「디자인 만들기」로 색은 바꿀 수 있어요.`);
}
/**
 * 판 고르기 단추들. 판 이름을 앞말(12과·4과·소책자·전체판…)로 묶어 묶음마다 한 줄,
 * 줄 왼쪽에 묶음 이름, 오른쪽에 교사용·초등용… 단추를 같은 너비로 가지런히 (lib/edgroups.js)
 */
function edButtons(list) {
  const btn = (x, text) => `<button type="button" ${x.attr}="${esc(x.key)}" class="${x.on ? 'on' : ''}" aria-pressed="${x.on}" title="${esc(x.label)}">${esc(text)}</button>`;
  const groups = window.WolkoEdGroups ? window.WolkoEdGroups.edGroups(list.map(x => x.label)) : null;
  if (!groups) return { html: list.map(x => btn(x, x.label)).join(''), vars: '' };
  const len = (s) => [...String(s)].length;
  const kw = Math.max(...groups.map(g => len(g.key)));
  const bw = Math.max(...groups.flatMap(g => g.items.map(x => len(x.who))));
  const n = Math.max(...groups.map(g => g.items.length));
  const html = groups.map(g => `<div class="seg-row" role="group" aria-label="${esc(g.key)}"><span class="seg-k">${esc(g.key)}</span>${g.items.map(({ i, who }) => btn(list[i], who)).join('')}${g.items.length < n ? `<span class="seg-fill" style="grid-column:span ${n - g.items.length}"></span>` : ''}</div>`).join('');
  return { html, vars: `--seg-kw:${kw};--seg-bw:${bw};--seg-n:${n}` };
}
function renderFvEds() {
  const pdfs = fv.ms ? [] : fvPdfItems();
  const eds = edButtons(fv.ms
    ? fv.ms.editions.map(e => ({ attr: 'data-ed', key: e, label: edName(e), on: fv.ed === e }))
    : pdfs.map(i => ({ attr: 'data-pdf', key: i.path, label: i.label, on: fv.pdfPath === i.path })));
  $('#fvEds').innerHTML = eds.html;
  $('#fvEds').style.cssText = eds.vars;
  $('#fvEds').classList.toggle('seg-rows', !!eds.vars);
  // 판이 많으면 (사용자 2026-12-20: 「판 고르기 표가 교재 뷰어 자리를 차지한다」) 위에는 지금 판 이름 단추 하나만, 누르면 표가 작은 창으로 열린다
  const n = fv.ms ? fv.ms.editions.length : pdfs.length;
  const pop = n > 3;
  const cur = fv.ms ? (fv.ed ? edName(fv.ed) : '') : ((pdfs.find(i => i.path === fv.pdfPath) || {}).label || '');
  $('#fvEdPick').classList.toggle('pop', pop);
  $('#fvEdBtn').hidden = !pop;
  $('#fvEdBtn').textContent = cur ? `${cur}  ▾` : '판 고르기  ▾';
  $('#fvEdBtn').title = '다른 판 고르기';
  if (!pop) fvEdPop(false);
  // PDF 내보내기는 남긴다 (사용자 2026-12-19): 확인용 PDF 와 인쇄소용(재단 여백 3mm) PDF
  $('#fvExportEdition').hidden = $('#fvPdf').hidden = $('#fvPrint').hidden = !(fv.ms && fv.ed);
  $('#fvCover').hidden = !isHtmlMs() || !!fv.ms.bookCover; // 책 폴더에 표지 그림이 있으면 그것을 그대로
  if (fv.ms && fv.ed) {
    $('#fvExportEdition').textContent = `PDF 저장 · ${cur}`;
    $('#fvPdf').setAttribute('aria-label', `${cur} 확인용 PDF 저장`);
    $('#fvPrint').setAttribute('aria-label', `${cur} 인쇄소용 PDF 저장 (재단 여백 3mm)`);
  }
  renderFvDesign();
}
/** 판 고르기 작은 창 열기/닫기 */
function fvEdPop(open) {
  $('#fvEdPick').classList.toggle('open', !!open);
  $('#fvEdBtn').setAttribute('aria-expanded', String(!!open));
}
$('#fvEdBtn').addEventListener('click', () => fvEdPop(!$('#fvEdPick').classList.contains('open')));
document.addEventListener('mousedown', (e) => { if ($('#fvEdPick').classList.contains('open') && !e.target.closest('#fvEdPick')) fvEdPop(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#fvEdPick').classList.contains('open')) fvEdPop(false); });
$('#fvEds').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  fvEdPop(false);
  if (b.dataset.pdf) { showFvPdf(b.dataset.pdf); return; }
  if (!b.dataset.ed || (fv.ed === b.dataset.ed && !$('#fvPreview').hidden)) return;
  if (!(await fvReady())) return;
  await fvSwitchEd(b.dataset.ed);
});
async function fvSwitchEd(ed) {
  fv.ed = ed; fv.pdfPath = null; fv.scrollY = 0;
  if (edLessons()) { fv.lesson = 0; fv.sel = null; fv.proposal = null; renderFvLessons(); renderFvSide(); }
  renderFvEditable();
  renderFvEds(); renderFvFiles();
  await refreshFvPreview();
}

// 과 목록 · 원고 칸
/** data-review 값의 사유 (앞의 「결정 필요:」는 뗀다 — lib/htmlbook.js reviewReason 과 같게) */
const reviewWhy = (v) => String(v || '').replace(/\s+/g, ' ').trim().replace(/^결정\s*필요\s*[:：·-]?\s*/, '').slice(0, 200) || '결정 필요';
/** 「결정 필요」(data-review): 지금 판의 표시들을 왼쪽에 — 누르면 그 자리로 */
function renderFvReviews() {
  const box = $('#fvReviewBox');
  const all = fv.ms && fv.ms.reviews ? Object.values(fv.ms.reviews).reduce((n, x) => n + x, 0) : 0;
  let doc = null;
  try { doc = $('#fvPreview').contentDocument; } catch { /* */ }
  const els = doc && doc.body && doc.body.dataset.fv ? [...doc.querySelectorAll('[data-review]')] : [];
  const note = (fv.ms && fv.ms.reviewNote) || '';
  box.hidden = !(fv.ms && fv.ms.html && (all || note));
  if (box.hidden) return;
  $('#fvReviewNote').hidden = !note;
  if ($('#fvReviewNoteText').textContent !== note) $('#fvReviewNoteText').textContent = note;
  $('#fvReviewSum').textContent = `결정 필요 ${els.length}곳 (이 판) · 책 전체 ${all}곳`;
  $('#fvReviews').innerHTML = els.map((el, i) => {
    const why = reviewWhy(el.getAttribute('data-review'));
    el.title = `결정 필요 · ${why}`; // 미리보기에서 그 자리에 마우스를 올리면 사유가 보인다 (쪽 짜임은 건드리지 않게 꼬리표 대신)
    const what = (el.textContent || el.getAttribute('alt') || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    return `<li tabindex="0" data-r="${i}"><span class="t">${esc(why)}</span>${what ? `<span class="fv-unit">${esc(what)}</span>` : ''}</li>`;
  }).join('');
}
function goFvReview(i) {
  const doc = $('#fvPreview').contentDocument;
  const el = doc && doc.querySelectorAll('[data-review]')[i];
  if (!el) return;
  doc.querySelectorAll('.fv-review-hit').forEach(x => x.classList.remove('fv-review-hit'));
  el.classList.add('fv-review-hit');
  el.scrollIntoView({ block: 'center' });
}
$('#fvReviews').addEventListener('click', (e) => { const li = e.target.closest('li[data-r]'); if (li) goFvReview(Number(li.dataset.r)); });
$('#fvReviews').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const li = e.target.closest('li[data-r]'); if (li) goFvReview(Number(li.dataset.r)); } });
/** HTML 책: 고른 판의 과 목록으로 바꾼다 (12과 판 → 12개, 4과 판 → 4개). 바뀌었으면 true */
function edLessons(keep = false) {
  const by = fv.ms && fv.ms.lessonsBy;
  const ls = by && fv.ed && by[fv.ed];
  if (!ls || ls === fv.ms.lessons) return false;
  fv.ms.lessons = ls;
  if (!keep || fv.lesson >= ls.length) fv.lesson = 0;
  return true;
}
function renderFvLessons() {
  const ls = fv.ms ? fv.ms.lessons : [];
  $('#fvLessonsBox').hidden = !ls.length;
  $('#fvLessons').innerHTML = ls.map((l, i) => `<li tabindex="0" data-i="${i}" class="${i === fv.lesson ? 'on' : ''}"><span class="no">${esc(String(l.no))}과</span><span class="t">${esc(l.title)}</span><span class="fv-unit">${esc(l.unit)}</span></li>`).join('');
}
$('#fvLessons').addEventListener('click', (e) => { const li = e.target.closest('li[data-i]'); if (li) pickFvLesson(Number(li.dataset.i), true); });
$('#fvLessons').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const li = e.target.closest('li[data-i]'); if (li) pickFvLesson(Number(li.dataset.i), true); } });
async function pickFvLesson(i, scroll) {
  fv.clicks = (fv.clicks || 0) + 1; // 함께 스크롤이 이 사이에 다른 과로 되돌리지 않게
  fv.picking = true;
  try { if (!(await fvReady())) return; } finally { fv.picking = false; }
  fv.lesson = i; fv.sel = null; fv.proposal = null;
  renderFvLessons(); renderFvSide(); renderFvEditable();
  if (scroll) scrollFvToLesson(i);
}
function msFieldHtml(f, fi, draft) {
  const value = draft?.value ?? f.value;
  const area = (v, j) => `<textarea rows="2" data-fi="${fi}"${j != null ? ` data-j="${j}"` : ''}>${esc(v)}</textarea>`;
  const line = (v, j) => `<input type="text" data-fi="${fi}"${j != null ? ` data-j="${j}"` : ''} value="${esc(v)}">`;
  const refText = (r) => `${r[0]} ${r[1]}:${String(r[2]).replace(/-/g, '–')}`;
  let body = '';
  if (f.kind === 'text') body = area(value);
  else if (f.kind === 'texts') body = value.map((v, j) => `<div class="ms-item"><span>${j + 1}</span>${area(v, j)}</div>`).join('');
  else if (f.kind === 'pairs') body = value.map((v, j) => `<div class="ms-pair"><span>${j + 1}</span><textarea rows="1" data-fi="${fi}" data-j="${j}" data-k="0" aria-label="${esc((f.hint || [])[0] || '')}">${esc(v[0])}</textarea><textarea rows="1" data-fi="${fi}" data-j="${j}" data-k="1" aria-label="${esc((f.hint || [])[1] || '')}">${esc(v[1])}</textarea></div>`).join('');
  else if (f.kind === 'ref') body = line(draft ? value : refText(value));
  else if (f.kind === 'refs') body = value.map((v, j) => `<div class="ms-item"><span>${j + 1}</span>${line(draft ? v : refText(v), j)}</div>`).join('');
  else return '';
  return `<div class="ms-field" data-fi="${fi}"><span class="ms-label">${esc(f.label)}</span>${body}<span class="ms-err" hidden></span></div>`;
}
/** 글 토막 꼴의 오른쪽 칸: 누른 글 한 토막 (원고 틀이 그 글을 쓰는 곳이 모두 함께 바뀐다) */
function renderFvUnit() {
  const u = fv.sel && fv.sel.unit;
  const l = fv.ms.lessons[fv.lesson];
  $('#fvBox').hidden = !u;
  $('#fvHint').hidden = !!u;
  $('#fvAll').hidden = true;
  $('#fvHint').textContent = '가운데 책에서 고칠 글을 누르면 여기에 열려요.';
  if (!u) { renderFvMemos(); return; } // 고를 수 없는 곳을 눌렀을 뿐이면 고르던 충돌은 그대로 둔다 (다른 글을 고르거나 책을 닫을 때 정리)
  // 사람에게 뜻 없는 글 번호(data-id)·원고 파일 이름은 보이지 않게 (마우스를 올리면 보인다)
  $('#fvAt').textContent = l ? `${l.no}과 「${l.title}」` : '고른 글';
  $('#fvAt').title = u.f === 'html' ? `글 번호 ${u.line}` : `원고 ${u.f} ${u.line}째 줄`;
  const key = `u:${u.f}:${u.s}`;
  const draft = fv.drafts.get(key);
  const together = draft?.all ?? (fv.sameFor === key.slice(2));
  $('#fvField').innerHTML = `<div class="ms-field" data-unit="${esc(`${u.f}:${u.s}`)}"><span class="ms-label">고칠 글</span>`
    + `<textarea rows="3" data-unit="${esc(`${u.f}:${u.s}`)}">${esc(u.t)}</textarea>`
    + (u.uses > 1 ? `<label class="ms-same"><span class="ms-same-t">같은 글이 다른 ${u.uses - 1}곳에도 있어요</span><span class="ms-same-row"><span>함께 바꾸기</span><input type="checkbox" class="sw" role="switch" id="fvSame"${together ? ' checked' : ''}></span></label>` : '')
    + (u.editions?.length ? `<span class="ms-note">같은 글이 연결된 판 · ${esc(u.editions.map(edName).join(', '))}</span>` : '')
    + (u.sameEditions?.length && u.uses > 1 ? `<span class="ms-note">함께 바꾸기를 선택하면 포함되는 판 · ${esc(u.sameEditions.map(edName).join(', '))}</span>` : '')
    + (u.edited && u.orig ? `<span class="ms-note">처음 글 · 「${esc(u.orig)}」</span>` : '')
    + '<span class="ms-err" hidden></span></div>';
  const target = $('#fvField').querySelector('textarea');
  if (draft) target.value = draft.value;
  const err = $('#fvField .ms-err');
  err.hidden = !fv.failed.has(key);
  err.textContent = fv.failed.get(key) || '';
  target.setAttribute('aria-label', '고칠 글');
  target.classList.add('fv-target');
  const c = fv.conflict;
  if (c && c.key === `${u.f}:${u.s}`) { target.value = c.d.value; renderFvConflict($('#fvField .ms-field')); } // 고르던 중이면 다시 보여 준다
  else if (c) dropFvConflict();
  setTimeout(() => target.focus({ preventScroll: false }), 0);
  $('#fvAskBox').hidden = false;
  renderFvAsk();
  renderFvMemos();
}
/** 오른쪽 칸: 고른 칸(위) + 그 과의 다른 칸 모두(접어 둠) */
function renderFvSide() {
  if (isTextMs()) { renderFvUnit(); return; }
  const l = fv.ms && fv.ms.lessons[fv.lesson];
  const s = fv.sel;
  const f = s && l && l.fields[s.fi];
  $('#fvBox').hidden = !f;
  $('#fvHint').hidden = !!f;
  $('#fvHint').textContent = !fv.ms ? (fv.project ? (DESIGN_OFF ? '이 책은 NAS 에 원고가 없어 앱에서 글을 고칠 수 없어요.' : '이 책은 NAS 에 원고(source)가 없어 글은 고칠 수 없어요. 위 「디자인 만들기」로 PDF 의 색은 바꿀 수 있어요. 글·쪽·사진은 그대로예요.') : '')
    : (l ? `${l.no}과의 칸은 아래에 모두 있어요. 미리보기에서 글을 누르면 그 칸이 여기 열려요.` : '미리보기에서 고칠 글을 누르세요. 원고의 그 칸이 여기 열려요.');
  if (f) {
    $('#fvAt').textContent = `${l.no}과 · ${f.group} · ${f.label}${s.j != null && f.kind !== 'text' ? ` ${s.j + 1}번` : ''}`;
    const key = `${fv.lesson}:${s.fi}`;
    $('#fvField').innerHTML = msFieldHtml(f, s.fi, fv.drafts.get(key));
    const err = $('#fvField .ms-err');
    err.hidden = !fv.failed.has(key);
    err.textContent = fv.failed.get(key) || '';
    const target = $('#fvField').querySelector(`[data-fi="${s.fi}"]${s.j != null ? `[data-j="${s.j}"]` : ''}${s.k != null ? `[data-k="${s.k}"]` : ''}`);
    if (target) { target.classList.add('fv-target'); setTimeout(() => target.focus({ preventScroll: false }), 0); }
    $('#fvAskBox').hidden = !['text', 'texts', 'pairs'].includes(f.kind);
    renderFvAsk();
  }
  $('#fvAll').hidden = !l;
  if (l) {
    $('#fvAllSum').textContent = `${l.no}과 「${l.title}」의 칸 모두`;
    let html = '', group = '';
    l.fields.forEach((x, fi) => {
      if (f && fi === s.fi) return;
      const h = msFieldHtml(x, fi, fv.drafts.get(`${fv.lesson}:${fi}`));
      if (!h) return;
      if (x.group !== group) { group = x.group; html += `<h3>${esc(group)}</h3>`; }
      html += h;
    });
    $('#fvAllForm').innerHTML = html;
    if (!f) $('#fvAll').open = true;
  }
  if (fv.viewText) markFvVisible(fv.viewText, false);
  renderFvMemos();
}
// ── 팀 메모: 글은 그대로 두고 생각만 남긴다 (책에 저장돼 팀 모두가 본다. Claude 에게 가지 않는다) ──
/** 지금 고른 자리의 열쇠 · 위치 · 고른 글 (글 토막 = '파일:자리', 원고 칸 = '과:칸') */
function fvMemoSpot() {
  const u = fv.sel && fv.sel.unit;
  let l = fv.ms && fv.ms.lessons[fv.lesson];
  const ed = fv.ed ? ` · ${edName(fv.ed)}` : '';
  if (u && !l) { const at = memoDocAt({ ed: fv.ed, dataId: fv.selDataId, quote: u.t }); if (at && at.li >= 0) l = fv.ms.lessons[at.li]; }
  if (u) return { key: `${u.f}:${u.s}`, ed: fv.ed || '', dataId: fv.selDataId || '', no: l ? l.no : 0, where: `${l ? `${l.no}과 「${l.title}」 · ` : ''}${ed.slice(3)}`, quote: String(u.t || '').replace(/\s+/g, ' ').slice(0, 120) };
  const f = fv.sel && l && l.fields[fv.sel.fi];
  if (f) return { key: `f:${l.no}:${fv.sel.fi}`, where: `${l.no}과 · ${f.label}${ed}`, quote: '' };
  return null;
}
const fvMemoList = () => ((fv.project && Array.isArray(fv.project.memos)) ? fv.project.memos : []);
function memoItem(m, inList) {
  const when = m.at ? new Date(m.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const who = m.name || String(m.by || '').split('@')[0] || '알 수 없음';
  const mine = m.by && m.by === myEmail();
  const d = m.done;
  const doneWho = d ? (d.name || String(d.by || '').split('@')[0]) : '';
  const check = `<label class="mm-check" title="${d ? '완료 표시 풀기' : '고쳤으면 눌러 완료'}"><input type="checkbox" class="mm-done"${d ? ' checked' : ''} aria-label="작업 완료"></label>`;
  // 책 전체 목록: 메모 글이 먼저, 그 밑에 고른 글 한 줄(누르면 그 자리로), 맨 밑에 쓴 사람·시간
  const quote = inList && m.quote ? `<div class="mm-quote" title="${esc(m.quote)}">「${esc(m.quote)}」</div>` : '';
  return `<li data-m="${esc(m.id)}" class="${d ? 'done' : ''}">${check}<div class="mm-body"><div class="mm-text">${esc(m.text)}</div>${quote}<div class="mm-meta"><span>${esc(who)} · ${esc(when)}${d ? ` · <b class="mm-donewho">완료 ${esc(doneWho)}</b>` : ''}</span>${mine ? '<button type="button" class="mm-del">지우기</button>' : ''}</div></div></li>`;
}
/** 지금 미리보기(같은 판)에서 메모 글이 있는 자리: { pos: 책 안 순서, li: 과 번호(fv.ms.lessons 자리) } */
function memoDocAt(m) {
  const doc = $('#fvPreview') && $('#fvPreview').contentDocument;
  if (!doc || !doc.body || doc.body.dataset.fv !== `${fv.id}:${fv.ed}`) return null;
  if (m.ed && m.ed !== fv.ed) return null;
  if (!m.ed) { const w = String(m.where || ''); if (fv.ed && !w.endsWith(edName(fv.ed))) return null; }
  if (!fv.memoIdx || fv.memoIdx.doc !== doc) { const all = [...doc.querySelectorAll('[data-id]')]; fv.memoIdx = { doc, all, pos: new Map(all.map((e, i) => [e, i])) }; }
  const { all, pos } = fv.memoIdx;
  let el = m.dataId ? all.find(e => e.dataset.id === m.dataId) : null;
  if (!el && m.quote) { const q = normText(m.quote).slice(0, 40); if (q) el = all.find(e => normText(e.textContent).startsWith(q)) || all.find(e => normText(e.textContent).includes(q)); }
  if (!el) return null;
  return { pos: pos.get(el), li: fvLessonOf(el) };
}
/** 메모의 판·과 (예전 메모는 위치 글이나 지금 미리보기에서 찾는다) */
function memoPlace(m) {
  const w = String(m.where || '');
  let edLabel = m.ed ? edName(m.ed) : (w.includes(' · ') ? w.slice(w.lastIndexOf(' · ') + 3) : w.replace(/^고른 글\s*/, ''));
  const lm = w.match(/(\d+)과 「([^」]*)」/);
  let no = Number.isInteger(m.no) && m.no ? m.no : lm ? Number(lm[1]) : 0;
  let title = lm ? lm[2] : '';
  const at = memoDocAt(m);
  if (!no && at && at.li >= 0) { const l = fv.ms.lessons[at.li]; no = l.no; title = l.title; }
  const edIdx = fv.ms ? fv.ms.editions.findIndex(e => (m.ed ? e === m.ed : edName(e) === edLabel)) : -1;
  return { edLabel: edLabel || '판 모름', edIdx: edIdx < 0 ? 999 : edIdx, no, title, pos: at ? at.pos : 1e9 };
}
function renderFvMemos() {
  const all = fvMemoList();
  const spot = fvMemoSpot();
  $('#fvMemoBox').hidden = !spot;
  const order = (list) => [...list.filter(m => !m.done), ...list.filter(m => m.done)];
  if (spot) $('#fvMemos').innerHTML = order(all.filter(m => m.key === spot.key)).map(m => memoItem(m, false)).join('');
  const done = all.filter(m => m.done);
  const open = all.filter(m => !m.done);
  $('#fvMemoAll').hidden = !all.length;
  $('#fvMemoAllSum').textContent = `이 책의 메모 · 남은 ${open.length}개${done.length ? ` · 완료 ${done.length}` : ''}`;
  // 책 순서로: 판 → 과(과 밖의 글이 먼저) → 지금 판이면 책 안의 자리 → 쓴 차례
  const places = new Map(all.map(m => [m, memoPlace(m)]));
  const sortKey = (m) => { const p = places.get(m); return [p.edIdx, p.no, p.pos, m.at || '']; };
  const cmp = (a, b) => { const x = sortKey(a), y = sortKey(b); for (let i = 0; i < x.length; i++) { if (x[i] < y[i]) return -1; if (x[i] > y[i]) return 1; } return 0; };
  const grouped = (list) => {
    let html = '', last = '';
    for (const m of list.slice().sort(cmp)) {
      const p = places.get(m);
      const g = `${p.edLabel}|${p.no}|${p.no || p.pos < 1e9}`;
      if (g !== last) {
        last = g;
        const lesson = p.no ? `${p.no}과${p.title ? ` ${esc(p.title)}` : ''}` : p.pos < 1e9 ? '과 밖의 글 (차례·소개 등)' : '과 모름 · 이 판을 열면 과별로 정리돼요';
        html += `<li class="mm-group"><span class="mm-ed">${esc(p.edLabel)}</span><span class="mm-lesson">${lesson}</span></li>`;
      }
      html += memoItem(m, true);
    }
    return html;
  };
  $('#fvMemoAllList').innerHTML = (open.length ? grouped(open) : '<li class="mm-empty">남은 메모가 없어요.</li>')
    + (done.length ? `<li class="mm-donebox"><details${fv.memoDoneOpen ? ' open' : ''}><summary>완료한 메모 ${done.length}개</summary><ol class="fv-memos">${grouped(done)}</ol></details></li>` : '');
  const det = $('#fvMemoAllList').querySelector('.mm-donebox details');
  if (det) det.addEventListener('toggle', () => { fv.memoDoneOpen = det.open; });
}
let fvMemoBusy = false;
$('#fvMemoSave').addEventListener('click', async () => {
  const spot = fvMemoSpot();
  const text = $('#fvMemoText').value.trim();
  if (!spot || !text || fvMemoBusy || !fv.id) return;
  const id = fv.id;
  fvMemoBusy = true; $('#fvMemoSave').disabled = true; $('#fvMemoSave').textContent = '남기는 중…';
  const vs = (fv.project && fv.project._meta && fv.project._meta.viewers) || [];
  const name = (vs.find(v => v.email === myEmail()) || {}).name || '';
  try {
    const p = await sb.memos.add(id, { ...spot, text, name });
    if (fv.id === id && p && p.id === id) { fv.project = p; $('#fvMemoText').value = ''; renderFvMemos(); toast('메모를 남겼어요. 팀 모두에게 보여요.', 3000); }
  } catch (e) { toast(`메모를 남기지 못했어요: ${errText(e)}`, 6000); }
  finally { fvMemoBusy = false; $('#fvMemoSave').disabled = false; $('#fvMemoSave').textContent = '메모 남기기'; }
});
// 「이 책의 메모」에서 메모를 누르면 그 글 자리로 간다 (사용자 2026-12-30): 판이 다르면 판을 바꾸고, 그 글을 골라 오른쪽에 연다
async function fvJumpToMemo(memoId) {
  const m = fvMemoList().find(x => x.id === memoId);
  if (!m || !fv.ms || !fv.id) return;
  let ed = m.ed && fv.ms.editions.includes(m.ed) ? m.ed : '';
  if (!ed && m.where) ed = fv.ms.editions.find(e => m.where.endsWith(` · ${edName(e)}`)) || ''; // 예전 메모: 위치 글의 판 이름으로
  if (ed && ed !== fv.ed) {
    if (!(await fvReady())) return;
    await fvSwitchEd(ed);
  } else if ($('#fvPreview').hidden) { await refreshFvPreview(); }
  // 새 판 책자가 다 뜰 때까지 (누름 처리도 그때 붙는다) 조금 기다린다
  const want = `${fv.id}:${fv.ed}`;
  let doc = null;
  for (let i = 0; i < 100; i++) {
    const d = $('#fvPreview').contentDocument;
    if (d && d.readyState === 'complete' && d.body && d.body.dataset.fv === want) { doc = d; break; }
    await new Promise(r => setTimeout(r, 100));
  }
  if (!doc) { toast('책자를 띄우는 중이에요. 잠시 뒤 다시 눌러 주세요.', 4000); return; }
  await new Promise(r => setTimeout(r, 50));
  let el = m.dataId ? doc.querySelector(`[data-id="${CSS.escape(m.dataId)}"]`) : null;
  if (!el && m.quote) {
    const q = normText(m.quote).slice(0, 40);
    if (q) el = [...doc.querySelectorAll(isHtmlMs() ? '[data-id]' : 'p, li, h1, h2, h3, h4, td')].find(x => normText(x.textContent).startsWith(q)) || null;
  }
  if (!el) { toast('이 메모의 글을 지금 판에서 찾지 못했어요. 글이 바뀌었거나 다른 판의 글일 수 있어요.', 5000); return; }
  el.scrollIntoView({ block: 'center' });
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); // 누른 것처럼: 오른쪽에 그 글과 메모가 열린다
}
for (const box of ['#fvMemos', '#fvMemoAllList']) {
  $(box).addEventListener('change', async (e) => {
    const c = e.target.closest('.mm-done'); if (!c || !fv.id) return;
    const li = c.closest('li[data-m]'); const id = fv.id;
    const vs = (fv.project && fv.project._meta && fv.project._meta.viewers) || [];
    const name = (vs.find(v => v.email === myEmail()) || {}).name || '';
    c.disabled = true;
    try { const p = await sb.memos.done(id, li.dataset.m, c.checked, name); if (fv.id === id && p && p.id === id) fv.project = p; }
    catch (err) { toast(`완료 표시를 저장하지 못했어요: ${errText(err)}`, 6000); }
    renderFvMemos();
  });
  $(box).addEventListener('click', async (e) => {
    const b = e.target.closest('.mm-del');
    if (!b) {
      // 책 전체 목록에서 메모 글을 누르면 그 자리로 (체크 칸·지우기는 그대로)
      const li = box === '#fvMemoAllList' && !e.target.closest('.mm-check') && e.target.closest('li[data-m]');
      if (li) fvJumpToMemo(li.dataset.m);
      return;
    }
    if (!fv.id) return;
    const li = b.closest('li[data-m]'); const id = fv.id;
    if (!confirm('이 메모를 지울까요?')) return;
    try { const p = await sb.memos.remove(id, li.dataset.m); if (fv.id === id && p && p.id === id) { fv.project = p; renderFvMemos(); } }
    catch (err) { toast(`메모를 지우지 못했어요: ${errText(err)}`, 6000); }
  });
}
/** Claude 부탁 칸 아래 한 줄 안내 (msg 없으면 지운다) */
function askErr(pre, msg) {
  const el = $(`#${pre}AskErr`);
  el.textContent = msg || ''; el.hidden = !msg;
}
function renderFvAsk() {
  const pr = fv.proposal;
  $('#fvProposal').hidden = !pr;
  if (pr) { $('#fvPropText').textContent = pr.text; $('#fvPropWhy').textContent = pr.why || ''; }
  $('#fvAsk').disabled = fv.asking;
  $('#fvAsk').textContent = fv.asking ? '보내는 중…' : '보내기';
}
/** 칸의 지금 값 (화면에서 모은다) */
function fvValue(box, f) {
  const els = [...box.querySelectorAll('textarea, input')];
  if (f.kind === 'text' || f.kind === 'ref') return els[0].value;
  if (f.kind === 'texts' || f.kind === 'refs') return els.map(e => e.value);
  if (f.kind === 'pairs') return f.value.map((_, j) => [0, 1].map(k => els.find(e => e.dataset.j === String(j) && e.dataset.k === String(k)).value));
  return f.value;
}
const fvBox = (index, fi) => (fv.lesson === index ? document.querySelector(`#finView .fv-form .ms-field[data-fi="${fi}"]`) : null);
async function fvSave(index, fi) {
  const key = `${index}:${fi}`;
  fv.timers.delete(key);
  const id = fv.id;
  const l = fv.ms && fv.ms.lessons[index];
  const f = l && l.fields[fi];
  const box = fvBox(index, fi);
  // 칸 화면이 이미 바뀌었으면(다른 과·글을 눌렀으면) 쓸 때 적어 둔 값으로 저장한다
  const draft = fv.drafts.get(key);
  if (!draft) return;
  if (!f || draft.sourceVersion !== fv.ms?.sourceVersion) {
    toast('원고가 바뀌어 이 초안을 같은 자리에 저장할 수 없어요. 복구할 글에서 내용을 복사할 수 있어요.', 6000);
    return;
  }
  const { value } = draft;
  if (box) { box.classList.add('saving'); box.classList.remove('saved'); }
  const prior = fv.pending.get(key) || Promise.resolve();
  const job = prior.then(previous => sb.manuscript.save(id, index, draft.path, value, {
    sourceVersion: draft.sourceVersion, base: previous?.ok ? previous.fieldValue : draft.base,
  })).catch(e => ({ ok: false, error: errText(e) }));
  fv.pending.set(key, job);
  renderFvSaveState();
  const r = await job;
  if (fv.pending.get(key) === job) fv.pending.delete(key);
  if (fv.id !== id) return;
  finishFvSave(key, draft, r);
  const now = fvBox(index, fi);
  if (now) {
    now.classList.remove('saving');
    const err = now.querySelector('.ms-err');
    err.hidden = r.ok; err.textContent = r.ok ? '' : r.error;
    if (r.ok) now.classList.add('saved');
  } else if (!r.ok) toast(`${l.no}과 ${f.label}: ${r.error}`, 8000); // 칸이 화면에 없으면 알림으로

  if (r.ok) {
    f.value = r.fieldValue ?? value;
    const latest = fv.drafts.get(key);
    if (latest && latest !== draft) {
      latest.base = f.value;
      rememberFvDrafts();
    }
    if (f.path.length === 1 && f.path[0] === 'title') { l.title = f.value; renderFvLessons(); }
    if (fv.project) fv.project.manuscript = fv.project.manuscript || { lessons: [] };
    $('#fvReset').hidden = false;
    scheduleFvPreview();
  }
}
/** 함께 보는 분들 (나 말고) 중 이 글을 고치는 분 이름 */
function othersEditing(key) {
  const vs = (fv.project && fv.project._meta && fv.project._meta.viewers) || [];
  return [...new Set(vs.filter(v => v.email !== myEmail() && v.editing === key).map(v => v.name))];
}
/** 책 머리 아래: 함께 보는 분 · 지금 고르고 있는 글을 고치는 분 */
function renderFvPeople() {
  const vs = ((fv.project && fv.project._meta && fv.project._meta.viewers) || []).filter(v => v.email !== myEmail());
  const names = [...new Set(vs.map(v => v.name))];
  const u = fv.sel && fv.sel.unit;
  const busy = u ? othersEditing(`${u.f}:${u.s}`) : [];
  $('#fvPeople').hidden = !names.length;
  $('#fvPeople').textContent = !names.length ? '' : `함께 보는 중: ${names.join(', ')}${busy.length ? ` · ${busy.join(', ')} 님이 지금 이 글을 고치고 있어요` : ''}`;
}
/** 고르지 않고 다른 글로 옮긴 때: 그분 글을 두고, 내 글은 알림으로 남긴다 (잃지 않게) */
function dropFvConflict() {
  const c = fv.conflict;
  if (!c) return;
  fv.conflict = null;
  fv.known.set(c.key, c.theirs);
  renderFvSaveState();
}
/** 같은 글을 함께 고친 때: 오른쪽 칸에 그분 글과 고르는 단추 */
function renderFvConflict(box) {
  const c = fv.conflict;
  const err = box.querySelector('.ms-err');
  if (!c || !err) return;
  err.hidden = false;
  err.innerHTML = `${esc(c.by ? `${c.by} 님이` : '다른 분이')} 방금 이 글을 고쳤어요. 그분 글: 「${esc(c.theirs)}」`
    + '<span class="ms-cf"><button type="button" class="btn" data-cf="mine">내 글로 저장</button><button type="button" class="btn" data-cf="theirs">그분 글로 두기</button></span>';
}
document.querySelector('#finView aside').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cf]');
  const c = fv.conflict;
  if (!b || !c) return;
  fv.conflict = null;
  fv.known.set(c.key, c.theirs); // 그분 글을 본 것으로 — 이제 내 글로 저장하면 덮어쓴다
  const box = [...document.querySelectorAll('#finView .fv-form .ms-field[data-unit]')].find(x => x.dataset.unit === c.key);
  if (box) { const err = box.querySelector('.ms-err'); err.hidden = true; err.textContent = ''; }
  if (b.dataset.cf === 'mine') {
    c.d.before = undefined; // 이번에 덮는 글은 그분 글 — 되돌리면 그분 글로
    c.d.seen = c.theirs;
    fv.drafts.set(`u:${c.key}`, c.d);
    rememberFvDrafts();
    fvSaveUnit(`u:${c.key}`);
    return;
  }
  const key = `u:${c.key}`;
  fv.drafts.delete(key); fv.failed.delete(key);
  rememberFvDrafts(); renderFvSaveState();
  const u = fv.sel && fv.sel.unit;
  if (u && `${u.f}:${u.s}` === c.key) { u.t = c.theirs; u.base = c.theirs; }
  const area = box && box.querySelector('textarea');
  if (area) area.value = c.theirs;
  scheduleFvPreview(300);
});
/** 5초마다 다른 분이 이 책을 고쳤는지 본다 (편집 화면과 같은 방식). 쓰는 중이거나 저장 중이면 다음 번에 */
let fvPolling = false;
async function pollFv() {
  const p = fv.project;
  if (!fv.id || !p || !p._meta || fvPolling || document.hidden || fv.drafts.size || fv.pending.size) return;
  const id = fv.id;
  fvPolling = true;
  try {
    const r = await sb.projects.poll(id, p._meta.offline ? 0 : p._meta.rev);
    if (fv.id !== id) return;
    if (r.same) {
      Object.assign(fv.project._meta, { viewers: r.viewers || [], offline: false });
      renderFvPeople();
      return;
    }
    const by = r.project._meta && r.project._meta.updatedBy;
    const changed = r.project._meta.rev > p._meta.rev;
    fv.project = r.project;
    renderFvPeople(); renderFvMemos();
    if (!changed || !by || by.email === myEmail()) return;
    toast(`${by.name} 님이 고친 내용을 받았어요.`, 4000);
    if (!fv.ms) return;
    // 열어 둔 글을 그분이 고쳤고 내가 아직 손대지 않았으면 오른쪽 칸도 새 글로
    const u = fv.sel && fv.sel.unit;
    if (u && !fv.drafts.has(`u:${u.f}:${u.s}`) && !fv.conflict) {
      const key = `${u.f}:${u.s}`;
      const m = await sb.manuscript.unit(id, u.f, u.s).catch(() => ({ ok: false }));
      const area = [...document.querySelectorAll('#finView .fv-form textarea[data-unit]')].find(x => x.dataset.unit === key);
      if (m.ok && fv.id === id && fv.sel && fv.sel.unit === u && m.t !== fv.known.get(key) && (!area || area.value === fv.known.get(key))) {
        fv.known.set(key, m.t);
        u.t = m.t; u.base = m.t; u.edited = m.edited;
        if (area) area.value = m.t;
      }
    }
    scheduleFvPreview(300);
  } catch { /* 연결이 끊긴 동안은 조용히 기다린다 */ }
  finally { fvPolling = false; }
}
setInterval(pollFv, 5000);
function finishFvSave(key, draft, result) {
  if (result.ok && fv.drafts.get(key) === draft) {
    fv.drafts.delete(key);
    fv.failed.delete(key);
  } else if (!result.ok && !draft?.hist && fv.drafts.get(key) === draft) {
    fv.failed.set(key, result.error || '팀 책장에 저장하지 못했어요.');
  }
  if (result.ok) fv.savedAt = Date.now();
  rememberFvDrafts();
  renderFvSaveState();
}
/** 글 토막 하나 저장 (key = 'u:파일:자리') */
async function fvSaveUnit(key) {
  fv.timers.delete(key);
  const d = fv.drafts.get(key);
  if (!d) return;
  if ((d.sourceVersion && d.sourceVersion !== fv.ms?.sourceVersion) || !isTextMs()) {
    toast('원고가 바뀌어 이 초안을 같은 자리에 저장할 수 없어요. 복구할 글에서 내용을 복사할 수 있어요.', 6000);
    return;
  }
  if (d.hist) fv.drafts.delete(key);
  const id = fv.id;
  const ukey = key.slice(2);
  const boxOf = () => [...document.querySelectorAll('#finView .fv-form .ms-field[data-unit]')].find(b => b.dataset.unit === ukey);
  let box = boxOf();
  if (box) { box.classList.add('saving'); box.classList.remove('saved'); }
  // 같은 글의 저장은 하나씩 줄 세운다 — 앞 저장이 끝나야 서버 글(known)이 맞다 (seen 은 차례가 왔을 때 읽는다)
  const prev = fv.pending.get(key) || Promise.resolve();
  const job = prev.catch(() => {}).then(() => {
    if (fv.id !== id) return { ok: false, gone: true };
    // 되돌리기·다시 하기는 그 걸음이 바꾼 글(d.before)이 지금 서버 글일 때만 쓴다 — 그사이 다른 분이 고쳤으면 충돌로 알린다
    const seen = d.hist ? d.before : fv.known.has(ukey) ? fv.known.get(ukey) : d.seen;
    if (d.before === undefined) d.before = seen; // 되돌리기에 쓸 고치기 전 글
    if (fv.conflict?.key === ukey) return { ok: false, blocked: true };
    return sb.manuscript.save(id, null, { f: d.f, s: d.s, htmlKey: d.selection?.unit?.htmlKey || d.htmlKey, sourceVersion: d.sourceVersion, all: !!d.all, same: d.same, seen }, d.value).catch(e => ({ ok: false, error: errText(e) }));
  });
  fv.pending.set(key, job);
  renderFvSaveState();
  const r = await job;
  if (fv.pending.get(key) === job) fv.pending.delete(key);
  if (fv.id !== id || r.gone || r.blocked) { renderFvSaveState(); return; }
  if (r.ok) {
    fv.known.set(ukey, r.text);
    const latest = fv.drafts.get(key);
    if (latest && latest !== d) latest.seen = r.text;
  }
  finishFvSave(key, d, r);
  box = boxOf();
  if (r.conflict && d.hist) {
    // 되돌리는 사이 다른 분이 같은 글을 고쳤다 — 그분 글을 덮어쓰지 않고, 열어 둔 칸도 그분 글로
    fv.known.set(ukey, r.theirs);
    const u = fv.sel && fv.sel.unit;
    if (u && u.f === d.f && u.s === d.s) { u.t = r.theirs; u.base = r.theirs; }
    if (box) { box.classList.remove('saving'); const area = box.querySelector('textarea'); if (area && !fv.drafts.has(key)) area.value = r.theirs; }
    toast(`${r.by ? `${r.by} 님이` : '다른 분이'} 그사이 이 글을 고쳐서 ${d.hist === 'undo' ? '되돌리지' : '다시 하지'} 않았어요.`, 7000);
    renderFvHistory(); scheduleFvPreview(300);
    return r;
  }
  if (r.conflict) {
    // 다른 분이 그사이 같은 글을 고쳤다 — 덮어쓰지 않고 고르게 한다
    const latest = fv.drafts.get(key) || d;
    fv.conflict = { key: ukey, d: latest, theirs: r.theirs, by: r.by };
    if (box) { box.classList.remove('saving'); renderFvConflict(box); }
    else if (latest.selection) {
      fv.lesson = latest.lesson; fv.sel = latest.selection;
      renderFvLessons(); renderFvSide();
    }
    renderFvSaveState();
    scheduleFvPreview(300);
    return;
  }
  if (box) {
    box.classList.remove('saving');
    const err = box.querySelector('.ms-err');
    err.hidden = r.ok; err.textContent = r.ok ? '' : r.error;
    if (r.ok) box.classList.add('saved');
  } else if (!r.ok && !d.hist) toast(`원고 ${d.f}: ${r.error}`, 8000);
  if (!r.ok && d.hist) { (d.hist === 'undo' ? fv.undo : fv.redo).push(d.entry); renderFvHistory(); } // 못 했으면 그 걸음을 그대로 둔다
  if (r.ok) {
    fvRecord(d, ukey, r.text);
    if (fv.conflict && fv.conflict.key === ukey) fv.conflict = null;
    const u = fv.sel && fv.sel.unit;
    if (u && u.f === d.f && u.s === d.s) {
      if (!u.edited) u.orig = u.orig || u.t; u.t = r.text; u.edited = true; if (d.all) u.base = r.text;
      // 되돌리기·다시 하기로 바뀐 글은 열어 둔 칸에도 (쓰는 중인 칸은 저장 전에 비웠다)
      const area = d.hist && box && box.querySelector('textarea');
      if (area && !fv.drafts.has(key)) area.value = r.text;
    }
    if (fv.ms && Number.isInteger(r.missed)) fv.ms.missed = r.missed;
    if (r.count > 1) fvStatus(`원고의 같은 글 ${r.count}곳을 함께 바꿨어요. 다시 짜는 중이에요…`);
    if (fv.project) fv.project.manuscript = { ...(fv.project.manuscript || {}), edits: [{ f: d.f, s: d.s }] };
    $('#fvReset').hidden = false;
    scheduleFvPreview();
  }
  return r;
}
document.querySelector('#finView aside').addEventListener('input', (e) => {
  const el = e.target;
  fv.typedAt = Date.now();
  if (el.dataset && el.dataset.unit && el.closest('.fv-form')) {
    const key = `u:${el.dataset.unit}`;
    const at = el.dataset.unit.lastIndexOf(':');
    clearTimeout(fv.timers.get(key));
    const draft = {
      f: el.dataset.unit.slice(0, at), s: Number(el.dataset.unit.slice(at + 1)),
      value: el.value, all: !!$('#fvSame')?.checked, same: fv.sel?.unit?.base,
      seen: fv.known.get(el.dataset.unit), sourceVersion: fv.ms.sourceVersion, selection: fv.sel, lesson: fv.lesson, ed: fv.ed,
    };
    fv.drafts.set(key, draft);
    rememberFvDrafts();
    if (fv.conflict?.key === el.dataset.unit) fv.conflict.d = draft;
    else fv.timers.set(key, setTimeout(() => fvSaveUnit(key), 700));
    renderFvSaveState();
    return;
  }
  if (!el.dataset || el.dataset.fi == null || !el.closest('.fv-form')) return;
  const key = `${fv.lesson}:${el.dataset.fi}`;
  clearTimeout(fv.timers.get(key));
  const index = fv.lesson;
  const f = fv.ms && fv.ms.lessons[index] && fv.ms.lessons[index].fields[Number(el.dataset.fi)];
  if (!f) return;
  fv.drafts.set(key, { value: fvValue(el.closest('.ms-field'), f), base: f.value, path: f.path, sourceVersion: fv.ms.sourceVersion });
  rememberFvDrafts();
  fv.timers.set(key, setTimeout(() => fvSave(index, Number(el.dataset.fi)), 700));
  renderFvSaveState();
});
/** 기다리는 저장을 다 끝낸다 (과·책을 바꾸거나 PDF 를 짜기 전에) */
async function fvFlush() {
  for (const [key, t] of [...fv.timers]) {
    clearTimeout(t);
    if (fv.timers.get(key) !== t) continue;
    if (key.startsWith('u:')) { await fvSaveUnit(key); continue; }
    const [i, fi] = key.split(':').map(Number);
    await fvSave(i, fi);
  }
  await Promise.all([...fv.pending.values()]);
}

// ── 되돌리기 · 다시 하기 (완성본 HTML 책의 글) ──────────────────────────────
// 저장된 고침 한 번이 한 걸음이다 (치는 동안은 0.7초 쉬면 저장되므로 그 사이 친 글이 한 걸음). 되돌리기도 보통 저장과 같은 길로
// 서버에 쓰므로 팀원 모두에게 바로 보이고, 그사이 다른 분이 그 글을 고쳤으면 덮어쓰지 않고 알린다
const FV_HISTORY_MAX = 100;
function fvRecord(d, ukey, text) {
  if (d.hist === 'undo') fv.redo.push(d.entry);
  else if (d.hist === 'redo') fv.undo.push(d.entry);
  else if (d.before !== undefined && d.before !== text) {
    fv.undo.push({ ukey, f: d.f, s: d.s, before: d.before, after: text, all: !!d.all });
    if (fv.undo.length > FV_HISTORY_MAX) fv.undo.shift();
    fv.redo = [];
  }
  renderFvHistory();
}
function renderFvHistory() {
  const on = !!(fv.ms && fv.ms.kind === 'text');
  $('#fvUndo').disabled = !on || !fv.undo.length;
  $('#fvRedo').disabled = !on || !fv.redo.length;
  const peek = (e) => (e && e.cover ? '표지 그림' : e && e.ripple ? `다른 곳 ${e.items.length}곳 함께 바꾸기` : e ? `「${String(e.before === undefined ? '' : e.before).slice(0, 30)}」 → 「${String(e.after).slice(0, 30)}」` : '');
  $('#fvUndo').title = fv.undo.length ? `되돌리기 (⌘/Ctrl+Z): ${peek(fv.undo[fv.undo.length - 1])}` : '되돌릴 고침이 없어요 (⌘/Ctrl+Z)';
  $('#fvRedo').title = fv.redo.length ? `다시 하기 (⇧⌘/Ctrl+Shift+Z): ${peek(fv.redo[fv.redo.length - 1])}` : '다시 할 것이 없어요 (⇧⌘/Ctrl+Shift+Z)';
}
let fvHistBusy = false;
async function fvHistory(dir) {
  if (fvHistBusy || fv.resetting || !fv.id || !fv.ms || fv.ms.kind !== 'text') return;
  fvHistBusy = true;
  try {
    if (!(await fvReady())) return; // 치던 글을 먼저 저장해 한 걸음으로
    const e = (dir === 'undo' ? fv.undo : fv.redo).pop();
    renderFvHistory();
    if (!e) { toast(dir === 'undo' ? '되돌릴 고침이 없어요.' : '다시 할 것이 없어요.', 2500); return; }
    if (e.cover) { // 표지 그림 바꾸기 한 걸음 (이 책의 걸음만)
      if (e.id !== fv.id) return;
      const r = await applyCover(e.id, dir === 'undo' ? e.before : e.after);
      if (fv.id !== e.id) return;
      (r.ok ? (dir === 'undo' ? fv.redo : fv.undo) : (dir === 'undo' ? fv.undo : fv.redo)).push(e);
      renderFvHistory();
      toast(r.ok ? `표지 그림을 ${dir === 'undo' ? '되돌렸어요' : '다시 바꿨어요'}.` : `표지 그림을 바꾸지 못했어요: ${r.error || ''}`, r.ok ? 3000 : 6000);
      return;
    }
    if (e.ripple) { // 「다른 곳에도 바꾸기」 한 걸음: 바꾼 곳들을 함께 (이 책을 연 동안만)
      if (e.id !== fv.id) return;
      const back = dir === 'undo';
      const { done, clash } = await rippleWrite(e.items.map(x => ({ book: x.book, f: x.f, s: x.s, from: back ? x.after : x.before, to: back ? x.before : x.after })));
      if (fv.id !== e.id) return;
      if (done.length) { (back ? fv.redo : fv.undo).push(e); } else (back ? fv.undo : fv.redo).push(e);
      renderFvHistory();
      toast(`다른 곳 ${done.length}곳을 ${back ? '되돌렸어요' : '다시 바꿨어요'}.${clash.length ? ` ${clash.length}곳은 그사이 다른 분이 고쳐서 두었어요.` : ''}`, 5000);
      return;
    }
    const key = `u:${e.ukey}`;
    const value = dir === 'undo' ? e.before : e.after;
    // 함께 바꾼 글(같은 글 여러 곳)이면 바꾼 글들을 다시 함께
    // 한 글씩 되돌린다 (「같은 글 함께 바꾸기」로 바꾼 다른 곳은 따로 되돌리지 않는다 — 원래 같던 엉뚱한 글까지 바꾸지 않게)
    fv.drafts.set(key, { f: e.f, s: e.s, value, all: false, before: dir === 'undo' ? e.after : e.before, hist: dir, entry: e });
    const r = await fvSaveUnit(key);
    if (r && r.ok) toast(`${dir === 'undo' ? '되돌렸어요' : '다시 했어요'}: 「${String(value).slice(0, 60)}」`, 3000);
    else if (r && !r.ok && !r.conflict) toast(`${dir === 'undo' ? '되돌리지' : '다시 하지'} 못했어요: ${r.error || ''}`, 6000);
  } finally { fvHistBusy = false; }
}
// ── 고친 글을 다른 판·다른 책에도 (2026-12-20) ─────────────────────────────────────────────
// 같은 id 글은 원래 모든 판에 함께 바뀐다. 글 칸을 떠날 때 고친 것이 있으면, id 가 다른 같은 글(판마다 따로 쓴 글, 12과·4과, 다른 책)을 찾아
// 「다른 곳에도 바꿀까요?」로 보여 준다. 마음대로 바꾸지 않고, 사람이 고른 곳만 바꾼다. 되돌리기 한 걸음으로 함께 되돌린다
const rip = { start: null, job: null, items: [], busy: false };
document.querySelector('#finView aside').addEventListener('focusin', (e) => {
  const el = e.target;
  if (!el.dataset || !el.dataset.unit || !el.closest('.fv-form') || !isHtmlMs()) return;
  if (rip.start && rip.start.ukey === el.dataset.unit && rip.start.id === fv.id) return;
  rip.start = { id: fv.id, ukey: el.dataset.unit, t: fv.known.has(el.dataset.unit) ? fv.known.get(el.dataset.unit) : el.value };
});
document.querySelector('#finView aside').addEventListener('focusout', async (e) => {
  const el = e.target;
  const st = rip.start;
  if (!st || !el.dataset || el.dataset.unit !== st.ukey || st.id !== fv.id) return;
  rip.start = null;
  await fvFlush(); // 치던 글을 먼저 저장
  const after = fv.known.get(st.ukey);
  if (fv.id !== st.id || after === undefined || after === st.t || fv.conflict) return;
  const at = st.ukey.lastIndexOf(':');
  openRipple({ id: st.id, f: st.ukey.slice(0, at), s: Number(st.ukey.slice(at + 1)), before: st.t, after });
});
async function openRipple(q) {
  rip.job = q; rip.items = [];
  const r = await sb.ripple.find(q).catch(e => ({ ok: false, error: errText(e) }));
  if (rip.job !== q || fv.id !== q.id) return;
  rip.items = r.ok ? r.items : [];
  if (rip.items.length) { showRipple(); return; }
  // 똑같은 글이 없으면 창을 띄우지 않고, 글 칸 아래에 비슷한 문장 찾기만 남긴다
  const box = [...document.querySelectorAll('#finView .fv-form .ms-field[data-unit]')].find(b => b.dataset.unit === `${q.f}:${q.s}`);
  if (!box) return;
  box.querySelector('.ms-ripple')?.remove();
  const line = document.createElement('span');
  line.className = 'ms-ripple';
  line.innerHTML = `${r.ok ? '다른 판·다른 책에 똑같은 글은 없어요.' : `다른 곳을 찾지 못했어요: ${esc(r.error || '')}`} <button type="button">비슷한 문장 찾기 (Claude)</button>`;
  line.querySelector('button').addEventListener('click', () => { if (rip.job === q) { showRipple(); findSimilar(); } });
  box.querySelector('.ms-err').before(line);
}
function showRipple() {
  const q = rip.job;
  $('#ripWhat').textContent = `「${q.before.slice(0, 80)}」 → 「${q.after.slice(0, 80)}」로 고쳤어요. 다른 판·다른 책에서 같은 글을 찾았어요. 바꿀 곳만 고르세요. 앱 수정본에만 저장되고 NAS 원본은 그대로예요.`;
  $('#ripStatus').textContent = rip.items.length ? '' : '똑같은 글은 없었어요.';
  renderRipple();
  if (!$('#ripDlg').open) $('#ripDlg').showModal();
}
function renderRipple() {
  $('#ripList').innerHTML = rip.items.map((x, i) => `<li><label><input type="checkbox" data-i="${i}"${x.ai ? '' : ' checked'}>
    <span class="rip-at">${esc(x.title)} · ${esc(x.where)} · 글 ${esc(x.line)}${x.book === fv.id ? ' (이 책)' : ''}${x.ai ? '<span class="rip-ai">Claude 제안</span>' : ''}</span>
    <span class="rip-old">${esc(x.t)}</span><span class="rip-new">${esc(x.next)}</span>${x.why ? `<span class="rip-why">${esc(x.why)}</span>` : ''}</label></li>`).join('');
  $('#ripApply').disabled = rip.busy || !$('#ripList').querySelector('input:checked');
  $('#ripAi').disabled = rip.busy || !!rip.job?.aiDone;
}
async function findSimilar() {
  const q = rip.job;
  if (!q || rip.busy || q.aiDone) return;
  rip.busy = true; renderRipple();
  $('#ripStatus').textContent = '다른 판·다른 책에서 비슷한 문장을 찾는 중이에요… (Claude)';
  const r = await sb.ripple.similar({ ...q, skip: rip.items.map(x => `${x.book}|${x.f}:${x.s}`) }).catch(e => ({ ok: false, error: errText(e) }));
  rip.busy = false;
  if (rip.job !== q) return;
  q.aiDone = true;
  if (r.ok) rip.items = rip.items.concat(r.items);
  $('#ripStatus').textContent = !r.ok ? `비슷한 문장을 찾지 못했어요: ${r.error || ''}` : r.items.length ? `비슷한 문장 ${r.items.length}곳을 찾았어요. Claude 제안은 한 번 더 읽고 골라 주세요.` : '비슷한 문장도 없었어요.';
  renderRipple();
}
$('#ripList').addEventListener('change', () => { $('#ripApply').disabled = rip.busy || !$('#ripList').querySelector('input:checked'); });
$('#ripAi').addEventListener('click', findSimilar);
$('#ripClose').addEventListener('click', () => { rip.job = null; $('#ripDlg').close(); });
/** 고른 곳을 바꾸거나(값 next) 되돌린다. list: [{ book, f, s, from(지금 글), to }] → 된 것 */
async function rippleWrite(list) {
  const r = await sb.ripple.apply(list.map(x => ({ book: x.book, f: x.f, s: x.s, seen: x.from, value: x.to }))).catch(e => ({ ok: false, error: errText(e), results: [] }));
  const done = [], clash = [];
  (r.results || []).forEach((x, i) => { if (x && x.ok) done.push({ ...list[i], to: x.text }); else if (x && x.conflict) clash.push(list[i]); });
  for (const x of done) {
    if (x.book !== fv.id) continue;
    const ukey = `${x.f}:${x.s}`;
    fv.known.set(ukey, x.to);
    // 열어 둔 글이면 칸·글도 새 글로 (안 그러면 옛 글에 이어 쳐서 방금 바꾼 것을 덮는다). 쓰는 중인 칸은 건드리지 않는다
    const u = fv.sel && fv.sel.unit;
    if (u && u.f === x.f && u.s === x.s && !fv.drafts.has(`u:${ukey}`)) {
      if (!u.edited) u.orig = u.orig || u.t;
      u.t = x.to; u.base = x.to; u.edited = true;
      const area = [...document.querySelectorAll('#finView .fv-form textarea[data-unit]')].find(a => a.dataset.unit === ukey);
      if (area) area.value = x.to;
      if (rip.start && rip.start.ukey === ukey) rip.start.t = x.to;
    }
  }
  if (done.some(x => x.book === fv.id)) scheduleFvPreview(300);
  return { done, clash, error: r.ok === false ? r.error : '' };
}
$('#ripApply').addEventListener('click', async () => {
  const q = rip.job;
  if (!q || rip.busy) return;
  const pick = [...$('#ripList').querySelectorAll('input:checked')].map(i => rip.items[Number(i.dataset.i)]).filter(Boolean);
  if (!pick.length) return;
  rip.busy = true; renderRipple();
  $('#ripStatus').textContent = `${pick.length}곳을 바꾸는 중이에요…`;
  const { done, clash, error } = await rippleWrite(pick.map(x => ({ book: x.book, f: x.f, s: x.s, from: x.t, to: x.next })));
  rip.busy = false;
  if (done.length && fv.id === q.id) { fv.undo.push({ ripple: true, id: q.id, items: done.map(x => ({ book: x.book, f: x.f, s: x.s, before: x.from, after: x.to })) }); fv.redo = []; renderFvHistory(); }
  rip.job = null;
  $('#ripDlg').close();
  toast(`다른 곳 ${done.length}곳을 함께 바꿨어요.${clash.length ? ` ${clash.length}곳은 그사이 다른 분이 고쳐서 두었어요.` : ''}${error ? ` ${error}` : ''} 되돌리기로 한 번에 되돌릴 수 있어요.`, 7000);
});
// ── 표지 그림 (2026-12-19): 서버가 Gemini 로 책 내용·청소년 사역에 맞는 글자 없는 그림을 그린다. 첫 쪽 위쪽에 얹고, 제목 글은 HTML 그대로 ─────
// 표지 그림이 아직 없는 HTML 책은 처음 열 때 한 장을 그려 자동으로 넣는다(뺀 책은 cover: null 이라 넣지 않는다). 바꾸기는 「표지 그림」 창, 되돌리기로 되돌린다
const cv = { list: [], busy: false, auto: new Set() };
const curCover = () => (fv.project && fv.project.cover && fv.project.cover.c) || null;
async function applyCover(id, c) {
  const r = await sb.cover.set(id, c).catch(e => ({ ok: false, error: errText(e) }));
  if (r.ok && fv.id === id && fv.project) { fv.project.cover = c ? { c } : null; renderCoverList(); refreshFvPreview(); refreshList(); }
  return r;
}
async function pickCover(c) {
  const id = fv.id, before = curCover();
  if (!id || before === (c || null)) return;
  const r = await applyCover(id, c);
  if (!r.ok) { toast(`표지 그림을 바꾸지 못했어요: ${r.error}`, 6000); return; }
  if (fv.id !== id) return; // 그사이 다른 책을 열었으면 그 책의 되돌리기에 넣지 않는다
  fv.undo.push({ cover: true, id, before, after: c || null }); fv.redo = []; renderFvHistory();
}
async function autoCover(id) {
  if (!isHtmlMs() || fv.ms.bookCover || !fv.project || fv.project.cover !== undefined || cv.auto.has(id)) return;
  cv.auto.add(id);
  const r = await sb.cover.make(id, '', 1).catch(e => ({ ok: false, error: errText(e) }));
  if (!r.ok || !r.candidates.length || fv.id !== id || fv.project.cover !== undefined) return; // 키가 없거나 실패하면 조용히 (창에서 다시 그릴 수 있다)
  cv.list = r.candidates.concat(cv.list);
  await pickCover(r.candidates[0].c);
  toast('책 내용에 맞는 표지 그림을 넣었어요. 위 「표지 그림」에서 바꾸거나, 되돌리기로 뺄 수 있어요.', 7000);
}
function renderCoverList() {
  const now = curCover();
  $('#cvList').innerHTML = cv.list.map((x) => `<li class="${x.c === now ? 'on' : ''}"><img src="${esc(x.url)}" alt="표지 그림 후보">
    <button type="button" class="btn sm ${x.c === now ? '' : 'primary'}" data-c="${esc(x.c)}" ${x.c === now ? 'disabled' : ''}>${x.c === now ? '지금 표지' : '이 그림으로'}</button></li>`).join('');
  $('#cvNone').disabled = !now;
}
$('#fvCover').addEventListener('click', async () => {
  const now = curCover();
  if (now && !cv.list.some(x => x.c === now)) {
    const f = await sb.cover.file(fv.id, now).catch(() => null);
    if (f && f.ok) cv.list.unshift({ c: now, url: f.url });
  }
  $('#cvStatus').textContent = '';
  renderCoverList();
  $('#coverDlg').showModal();
});
$('#cvMake').addEventListener('click', async () => {
  if (cv.busy || !fv.id) return;
  const id = fv.id, n = Number($('#cvCount').value) || 1;
  cv.busy = true; $('#cvMake').disabled = true;
  $('#cvStatus').textContent = `그림 ${n}장을 그리는 중이에요… (30초~1분쯤 걸려요)`;
  const r = await sb.cover.make(id, $('#cvWish').value.trim(), n).catch(e => ({ ok: false, error: errText(e) }));
  cv.busy = false; $('#cvMake').disabled = false;
  if (fv.id !== id) return;
  if (!r.ok) { $('#cvStatus').textContent = r.error; return; }
  cv.list = r.candidates.concat(cv.list).slice(0, 12);
  $('#cvStatus').textContent = `${r.candidates.length}장을 그렸어요. 마음에 드는 그림의 「이 그림으로」를 누르세요.`;
  renderCoverList();
});
$('#cvList').addEventListener('click', (e) => { const b = e.target.closest('button[data-c]'); if (b) pickCover(b.dataset.c); });
$('#cvNone').addEventListener('click', () => pickCover(null));
$('#cvClose').addEventListener('click', () => $('#coverDlg').close());
$('#fvUndo').addEventListener('click', () => fvHistory('undo'));
$('#fvRedo').addEventListener('click', () => fvHistory('redo'));
// 편집 메뉴·단축키(⌘/Ctrl+Z, ⇧⌘/Ctrl+Shift+Z, Ctrl+Y): 완성본 HTML 책이 열려 있으면 책의 글을, 아니면 글 칸 안에서 되돌린다
if (sb.onHistory) sb.onHistory((action) => {
  const act = action === 'redo' ? 'redo' : 'undo';
  if (!$('#finView').hidden && fv.ms && fv.ms.kind === 'text') { fvHistory(act); return; }
  document.execCommand(act);
});

// Claude 에게 맡기기 (고른 줄 하나)
$('#fvAsk').addEventListener('click', async () => {
  const s = fv.sel;
  const note = $('#fvAskNote').value.trim();
  if (!s || !fv.id) return;
  if (!note) { askErr('fv', '어떻게 고칠지 한 줄 써 주세요.'); $('#fvAskNote').focus(); return; }
  askErr('fv');
  await fvFlush();
  fv.asking = true; fv.proposal = null; renderFvAsk();
  const r = await sb.manuscript.ask(fv.id, s, note).catch(e => ({ ok: false, error: errText(e) }));
  fv.asking = false;
  renderFvAsk();
  if (fv.sel !== s) return;
  if (!r.ok) { askErr('fv', '고치지 못했어요. ' + (r.error || '잠시 뒤 다시 해 주세요.')); renderFvAsk(); return; }
  fv.proposal = { text: r.text, why: r.explanation };
  renderFvAsk();
});
$('#fvPropDrop').addEventListener('click', () => { fv.proposal = null; renderFvAsk(); });
$('#fvPropApply').addEventListener('click', () => {
  const s = fv.sel;
  if (!s || !fv.proposal) return;
  const el = s.unit ? $('#fvField').querySelector('textarea[data-unit]')
    : $('#fvField').querySelector(`[data-fi="${s.fi}"]${s.j != null ? `[data-j="${s.j}"]` : ''}${s.k != null ? `[data-k="${s.k}"]` : ''}`);
  if (!el) return;
  el.value = $('#fvPropText').innerText.replace(/\n$/, '');
  fv.proposal = null; $('#fvAskNote').value = '';
  renderFvAsk();
  el.dispatchEvent(new Event('input', { bubbles: true }));
});

// 가운데: 짠 책자 (원래 틀 그대로). 글을 누르면 원고의 그 칸을 연다
const FV_SCREEN_CSS = `<style>
@media screen{body[data-fv-html=true] .page [data-id]{cursor:pointer}body[data-fv-html=true] .page [data-id]:hover{outline:1px solid #31667c;outline-offset:2px}body[data-fv-html=true] .page :not([data-id]):not([data-id] *){cursor:auto}}
@media screen{html{background:#e9e4d9}body{padding:16px 0}.page{margin:0 auto 14px;box-shadow:0 1px 4px rgba(0,0,0,.15)}}
.page p:hover,.page li:hover,.page h1:hover,.page h2:hover,.page h3:hover,.page h4:hover,.page td:hover,.page th:hover,.page span:hover,.page b:hover,.page em:hover,.page dd:hover,.page dt:hover{background:rgba(0,79,104,.10);cursor:pointer}
.fv-sel{outline:2px solid #c42a36;outline-offset:2px}
@media screen{[data-review]{outline:2px dashed #d97706;outline-offset:2px;background-color:rgba(217,119,6,.08)}[data-review].fv-sel{outline:2px solid #c42a36}.fv-review-hit{outline:3px solid #d97706!important;outline-offset:3px}}.fv-over{outline:3px solid #c42a36;outline-offset:-3px}</style>`;
let fvPreviewTimer = null;
const scheduleFvPreview = (ms = 900) => { clearTimeout(fvPreviewTimer); fvPreviewTimer = setTimeout(refreshFvPreview, ms); };
let fvPreviewSeq = 0;
let fvPreviewBusy = false;
/** 원래 색 책자(fv.plain)에 이 책의 지금 디자인 색을 입힌 것 */
function fvColored() {
  const d = !DESIGN_OFF && fv.project ? bookDesignOf(fv.project.booklet) : null;
  return d && FD ? FD.recolorHtml(fv.plain, d, { palette: fv.palette || undefined }) : fv.plain;
}
async function refreshFvPreview() {
  clearTimeout(fvPreviewTimer);
  if (!fv.id || !fv.ms || !fv.ed) return;
  const id = fv.id, ed = fv.ed;
  const seq = ++fvPreviewSeq;
  const fr = $('#fvPreview');
  try { if (fr.contentDocument && fr.contentDocument.body && fr.contentDocument.body.dataset.fv === `${id}:${ed}`) fv.scrollY = fr.contentWindow.scrollY; } catch { /* */ }
  fvStatus(`${edName(ed)}을 짜는 중이에요…`);
  fvPreviewBusy = true;
  const r = await sb.manuscript.preview(id, ed).catch(e => ({ ok: false, error: errText(e) }));
  if (seq === fvPreviewSeq) fvPreviewBusy = false;
  if (seq !== fvPreviewSeq || fv.id !== id || fv.ed !== ed) return;
  if (!r.ok) { fvStatus(r.error); return; }
  fv.over = r.over || [];
  // 메인은 원래 색 책자를 보낸다. 색은 지금(받은 때) 이 책의 디자인으로 — 짜는 사이에 디자인을 바꿔도 새 색이 남는다
  fv.plain = r.html; fv.plainTag = `${id}:${ed}`; fv.palette = r.palette || null; // 틀의 색 (짜기 전 HTML 에서 찾은 것 — PDF 와 같게)
  showFvHtml(fvColored());
  renderFvDesign(); // 대화창에서 디자인을 입혀 다시 짠 때도 이름을 맞춘다
  if ($('#designDlg').open && dz.finished && dz.bookId === id) renderDesignDlg(); // 원래 색 책자가 와야 시안 미리보기를 그린다
  const lost = fv.ms.missed ? `앱에서 고친 글 ${fv.ms.missed}곳은 NAS 원고가 바뀌어 자리를 찾지 못해 이 판에 빠졌어요. 그 글을 다시 눌러 고쳐 주세요.` : '';
  fvStatus(overText(edName(ed), fv.over) || lost || (fv.ms.stale ? 'NAS 에 닿지 못해 지난번에 받은 원고 틀로 짰어요.' : '글을 누르면 오른쪽에서 고칠 수 있어요. 고치면 바로 팀 책장에 저장되고 다시 짜요.'), fv.over.length > 0 || !!lost);
}
/** 짠 책자를 가운데 칸에 (넘친 쪽은 빨간 테두리, 지금 판 표시) */
function showFvHtml(html) {
  const fr = $('#fvPreview');
  try { if (fr.contentDocument && fr.contentDocument.body && fr.contentDocument.body.dataset.fv === `${fv.id}:${fv.ed}`) fv.scrollY = fr.contentWindow.scrollY; } catch { /* */ }
  const over = fv.over.map(n => `.page[data-n="${CSS.escape(String(n))}"],.page[data-page="${CSS.escape(String(n))}"]`).join(',');
  $('#fvPdfFrame').hidden = true; fr.hidden = false;
  fr.srcdoc = html.replace('</head>', `${FV_SCREEN_CSS}${over ? `<style>${over}{outline:3px solid #c42a36;outline-offset:-3px}</style>` : ''}</head>`)
    .replace(/<body([^>]*)>/, `<body$1 data-fv="${esc(`${fv.id}:${fv.ed}`)}" data-fv-html="${isHtmlMs()}">`);
}
function fitFv() {
  const fr = $('#fvPreview');
  const doc = fr.contentDocument;
  if (!doc || !doc.body) return;
  doc.documentElement.style.zoom = '';
  const page = doc.querySelector('.page');
  const w = page ? page.getBoundingClientRect().width : doc.body.getBoundingClientRect().width;
  if (!w) return;
  const fit = Math.max(0.5, Math.min(1.8, (fr.clientWidth - 40) / w));
  // 한 페이지 보기 (사용자 2026-12-20): 한 쪽이 창 높이(와 너비) 안에 통째로 들어오는 배율. +/−/폭 맞춤을 누르면 풀린다
  const h = page ? page.getBoundingClientRect().height : 0;
  const pageZ = h ? Math.min((fr.clientHeight - 32) / h, (fr.clientWidth - 40) / w) : 0;
  const z = fvPageMode && pageZ > 0 ? pageZ : fit * userZoom;
  doc.documentElement.style.zoom = String(Math.round(Math.max(0.2, Math.min(3, z)) * 1000) / 1000);
  $('#fvZoomPct').textContent = fvPageMode && pageZ > 0 ? `${Math.round(pageZ / fit * 100)}%` : `${Math.round(userZoom * 100)}%`;
  $('#fvZoomPage').classList.toggle('on', fvPageMode);
  $('#fvZoomPage').setAttribute('aria-pressed', String(fvPageMode));
}
let fvPageMode = false;
/** 한 페이지 보기: 지금 창 맨 위에 걸친 쪽을 골라, 배율을 맞춘 뒤 그 쪽 머리로 옮긴다 */
function fvShowOnePage() {
  const fr = $('#fvPreview');
  const doc = fr.contentDocument;
  let target = null;
  if (doc) {
    const pages = [...doc.querySelectorAll('.page')];
    target = pages.find(pg => pg.getBoundingClientRect().bottom > fr.clientHeight * 0.3) || pages[0] || null;
  }
  fvPageMode = true;
  fitFv();
  if (target) target.scrollIntoView({ block: 'center' });
}
new ResizeObserver(() => fitFv()).observe($('#fvPreview'));
$('#fvZoomIn').addEventListener('click', () => setZoom(userZoom + 0.1));
$('#fvZoomOut').addEventListener('click', () => setZoom(userZoom - 0.1));
$('#fvZoomFit').addEventListener('click', () => setZoom(1));
$('#fvZoomPage').addEventListener('click', fvShowOnePage);
$('#finView').addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(userZoom + (e.deltaY < 0 ? 0.1 : -0.1)); } }, { passive: false });
/** 누른 쪽이 속한 과 (그 쪽부터 앞으로 거슬러 과 첫 쪽의 제목을 찾는다) */
function fvLessonOf(el) {
  // HTML 책: 쪽이 article.lesson[data-lesson] 안에 있다
  const art = isHtmlMs() && el.closest('article.lesson[data-lesson]');
  if (art) { const no = Number(art.dataset.lesson); const i = fv.ms.lessons.findIndex(l => l.no === no); if (i >= 0) return i; }
  const titles = fv.ms ? fv.ms.lessons.map(l => normText(l.title)) : [];
  for (let page = el.closest('.page'); page; page = page.previousElementSibling) {
    const h = page.querySelector('.hero h1, h1');
    const i = h ? titles.indexOf(normText(h.textContent)) : -1;
    if (i >= 0) return i;
  }
  return -1;
}
const normText = (s) => String(s || '').replace(/\s+/g, '');
function scrollFvToLesson(i) {
  const doc = $('#fvPreview').contentDocument;
  const l = fv.ms && fv.ms.lessons[i];
  if (!doc || !l) return;
  if (isHtmlMs()) { const a = doc.querySelector(`article.lesson[data-lesson="${CSS.escape(String(l.no))}"]`); if (a) { (a.querySelector('.page') || a).scrollIntoView({ block: 'start' }); return; } }
  const t = normText(l.title);
  const hs = [...doc.querySelectorAll('.hero h1, h1')].filter(h => normText(h.textContent) === t);
  const h = hs.find(x => x.closest('.hero')) || hs[0];
  if (h) (h.closest('.page') || h).scrollIntoView({ block: 'start' });
}
// 가운데를 내리면 오른쪽이 따라간다: 지금 보이는 쪽의 과를 왼쪽에서 고르고, 그 쪽에 찍힌 원고 칸을 오른쪽에서 형광펜처럼 표시하며 그 칸으로 내린다
let fvSyncTimer = null;
function fvScrolled() { clearTimeout(fvSyncTimer); fvSyncTimer = setTimeout(syncFvToView, 120); }
/** 미리보기 창에 지금 보이는 글과, 화면 위쪽(⅓)에 걸친 쪽 */
function fvViewOf(fr) {
  const doc = fr.contentDocument, win = fr.contentWindow;
  if (!doc || !doc.body || !doc.body.dataset.fv || !win) return null;
  const vh = win.innerHeight;
  const shows = (r) => r.bottom > 0 && r.top < vh && r.height > 0;
  const pages = [...doc.querySelectorAll('.page')];
  const seen = pages.filter(pg => shows(pg.getBoundingClientRect()));
  const mark = vh / 3;
  const page = seen.find(pg => { const r = pg.getBoundingClientRect(); return r.top <= mark && r.bottom > mark; }) || seen[0] || null;
  const parts = [];
  for (const root of (seen.length ? seen : [doc.body])) {
    const walk = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let last = null, lastShows = false;
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.nodeValue.trim()) continue;
      const el = n.parentElement;
      if (el !== last) { last = el; lastShows = shows(el.getBoundingClientRect()); }
      if (lastShows) parts.push(n.nodeValue);
    }
  }
  return { page, seen, text: parts.join(' ') };
}
let fvSyncing = false;
async function syncFvToView() {
  const fr = $('#fvPreview');
  if (fvSyncing) { fvScrolled(); return; }
  if (!fv.ms || !fv.id || fr.hidden) return;
  const view = fvViewOf(fr);
  if (!view) return;
  fv.viewText = view.text;
  // 방금 오른쪽에 쓰는 중이었으면 과를 바꾸거나 오른쪽을 움직이지 않는다 (표시만)
  const typing = Date.now() - (fv.typedAt || 0) < 2000 || fv.asking;
  const i = view.page ? fvLessonOf(view.page) : -1;
  // 고른 칸이 있는 과의 쪽이 아직 화면에 보이면 그 과를 지킨다 (과 경계에서 누른 칸이 사라지지 않게)
  const keep = fv.sel && !isTextMs() && view.seen.some(pg => fvLessonOf(pg) === fv.lesson);
  if (i >= 0 && i !== fv.lesson && !typing && !keep && !fv.picking) {
    const id = fv.id;
    if (isTextMs()) { fv.lesson = i; renderFvLessons(); renderFvEditable(); } // 글 토막 꼴: 누른 글은 그대로 둔다
    else {
      if (fv.drafts.size || fv.pending.size) return;
      // 고르는 사이 미리보기에서 글을 눌렀으면 그 칸이 이긴다
      const clicks = fv.clicks || 0;
      fvSyncing = true;
      try { await fvFlush(); } finally { fvSyncing = false; }
      if (fv.id !== id || (fv.clicks || 0) !== clicks || fv.picking || fv.lesson === i) return;
      fv.lesson = i; fv.sel = null; fv.proposal = null;
      renderFvLessons(); renderFvSide();
    }
    if (fv.id !== id) return;
    const li = document.querySelector(`#fvLessons li[data-i="${i}"]`);
    if (li) li.scrollIntoView({ block: 'nearest' });
  }
  markFvVisible(view.text, !typing);
}
/** 오른쪽: 보이는 글의 칸에 표시, scroll 이면 맨 위 칸이 보이게 오른쪽을 내린다 */
function markFvVisible(text, scroll) {
  const aside = document.querySelector('#finView aside');
  aside.querySelectorAll('.fv-vis').forEach(x => x.classList.remove('fv-vis'));
  if (!fv.ms || isTextMs()) return;
  const l = fv.ms.lessons[fv.lesson];
  if (!l || !l.fields) return;
  const boxes = window.WolkoSync.visible(l.fields, text)
    .map(fi => aside.querySelector(`.fv-form .ms-field[data-fi="${fi}"]`)).filter(Boolean);
  boxes.forEach(b => b.classList.add('fv-vis'));
  if (!scroll || !boxes.length) return;
  // 고른 칸이 있으면 그 칸만 따라간다 (목록을 열거나 다른 칸으로 옮기지 않는다)
  let box = boxes[0];
  if (fv.sel) {
    box = boxes.find(b => $('#fvField').contains(b));
    if (!box) return;
  } else if (!$('#fvAll').hidden && !$('#fvAll').open && boxes.some(b => $('#fvAll').contains(b))) $('#fvAll').open = true;
  let sp = box.parentElement;
  while (sp && sp !== document.body) { const o = getComputedStyle(sp).overflowY; if ((o === 'auto' || o === 'scroll') && sp.scrollHeight > sp.clientHeight) break; sp = sp.parentElement; }
  if (!sp || sp === document.body) return;
  const top = sp.scrollTop + box.getBoundingClientRect().top - sp.getBoundingClientRect().top - 48;
  if (Math.abs(top - sp.scrollTop) > 8) sp.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
}
function fvEditableElements() {
  const doc = $('#fvPreview').contentDocument;
  if (!isHtmlMs() || doc?.body?.dataset.fv !== `${fv.id}:${fv.ed}`) return [];
  return [...doc.querySelectorAll('[data-id]')].filter(el =>
    el.textContent.trim() && (fv.lesson < 0 ? fvLessonOf(el) < 0 : fvLessonOf(el) === fv.lesson));
}
function renderFvEditable() {
  const list = fvEditableElements();
  const box = $('#fvEditable');
  const markup = list.map((el, i) => {
    const text = el.textContent.replace(/\s+/g, ' ').trim();
    const snippet = text.length > 90 ? text.slice(0, 90) + '…' : text;
    return `<li><button type="button" data-fragment="${i}">${esc(snippet)}</button></li>`;
  }).join('');
  box.hidden = !list.length;
  const items = $('#fvEditableItems');
  if (items.innerHTML !== markup) items.innerHTML = markup;
}
$('#fvEditableItems').addEventListener('click', e => {
  const button = e.target.closest('[data-fragment]');
  if (!button) return;
  const el = fvEditableElements()[Number(button.dataset.fragment)];
  if (!el) return;
  el.scrollIntoView({ block: 'center' });
  el.click();
});
$('#fvPreview').addEventListener('load', () => {
  const fr = $('#fvPreview');
  const doc = fr.contentDocument;
  if (!doc || !doc.body || !doc.body.dataset.fv) return;
  fitFv();
  renderFvReviews();
  renderFvEditable();
  try { fr.contentWindow.scrollTo(0, fv.scrollY || 0); } catch { /* */ }
  fr.contentWindow.addEventListener('scroll', fvScrolled, { passive: true });
  fvScrolled();
  renderFvMemos(); // 책 안의 자리 순으로 메모 목록을 다시 놓는다
  doc.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(userZoom + (e.deltaY < 0 ? 0.1 : -0.1)); } }, { passive: false });
  doc.addEventListener('click', async (e) => {
    e.preventDefault();
    fv.clicks = (fv.clicks || 0) + 1;
    let el = e.target;
    // HTML 책: 고칠 수 있는 글은 [data-id] — 누른 곳에서 가장 가까운 것
    const idEl = isHtmlMs() && el.closest && el.closest('[data-id]');
    if (idEl) el = idEl;
    while (!idEl && el && el !== doc.body && (el.textContent || '').trim().length < 2) el = el.parentElement;
    if (!el || el === doc.body || el.classList.contains('page')) return;
    doc.querySelectorAll('.fv-sel').forEach(x => x.classList.remove('fv-sel'));
    el.classList.add('fv-sel');
    const prefer = fvLessonOf(el);
    const id = fv.id;
    fv.selDataId = idEl ? idEl.dataset.id : '';
    if (!(await fvReady())) return;
    const page = el.closest('.page');
    const r = await sb.manuscript.locate(id, el.textContent, prefer, page ? page.textContent : '', idEl ? idEl.dataset.id : undefined, fv.ed).catch(err => ({ ok: false, error: errText(err) }));
    if (fv.id !== id) return;
    if (!r.ok) { toast(r.error, 5000); return; }
    if (!(await fvReady())) return; // 찾는 사이에 쓴 글도 칸을 바꾸기 전에 저장한다
    if (fv.id !== id) return;
    if (!r.at) {
      fv.sel = null; fv.proposal = null;
      if (prefer >= 0) fv.lesson = prefer;
      renderFvLessons(); renderFvSide();
      $('#fvHint').textContent = isHtmlMs() ? '이 글은 앱에서 고칠 수 있게 표시된 글(data-id)이 아니에요. 쪽 번호·꾸밈 글일 수 있어요. 고쳐야 하면 리소스 개발 쪽에 data-id 를 달아 달라고 해 주세요.'
        : isTextMs() ? '이 글은 원고에서 찾지 못했어요. 성경 본문·차례·쪽 번호처럼 틀이 만드는 글일 수 있어요.'
        : '이 글은 원고 칸에서 찾지 못했어요. 성경 본문·차례·쪽 번호처럼 틀이 만드는 글일 수 있어요.' + (fv.lesson >= 0 ? ' 아래 칸 목록에서 고를 수도 있어요.' : '');
      return;
    }
    if (r.at.unit) {
      r.at.unit.base = r.at.unit.t; // 「함께 바꾸기」는 고를 때의 글과 같은 곳들을
      const key = `${r.at.unit.f}:${r.at.unit.s}`;
      if (!fv.drafts.has(`u:${key}`)) fv.known.set(key, r.at.unit.t);
      sb.projects.presence(id, key); // 다른 분 화면에 「○○ 님이 이 글을 고치는 중」
      const who = othersEditing(key);
      if (who.length) toast(`${who.join(', ')} 님이 지금 이 글을 고치고 있어요. 함께 고치면 나중에 저장하는 쪽에서 어느 글로 할지 물어봐요.`, 6000);
    } else sb.projects.presence(id);
    fv.lesson = r.at.unit ? prefer : r.at.index; fv.sel = r.at; fv.proposal = null;
    $('#fvAskNote').value = ''; askErr('fv');
    renderFvLessons(); renderFvSide();
    $('#fvAll').open = false;
    renderFvEditable();
  });
});

// PDF 받기 (고친 원고로 같은 디자인)
async function fvRender(bleed) {
  if (!fv.id || !fv.ed) return;
  const label = edName(fv.ed);
  const id = fv.id, ed = fv.ed;
  if (!(await fvReady('저장하지 못한 글이 있어 PDF를 만들지 않았어요. 먼저 그 글을 저장해 주세요.'))) return;
  if (fv.id !== id || fv.ed !== ed) return;
  $('#fvPdf').disabled = $('#fvPrint').disabled = true;
  fvStatus(`${label}${bleed ? ' 인쇄소용' : ''} PDF 를 짜는 중이에요…`);
  const r = await sb.manuscript.render(id, ed, { bleed }).catch(err => ({ ok: false, error: errText(err) }));
  $('#fvPdf').disabled = $('#fvPrint').disabled = false;
  if (fv.id !== id) { if (r.ok) toast(`${label} PDF 를 내려받기 폴더에 저장했어요.`); else toast(r.error, 6000); return; }
  fvStatus(r.ok ? (overText(label, r.over) || '내려받기 폴더에 저장했어요.') : r.error, !r.ok || !!(r.over && r.over.length));
}
// NAS 「앱 수정본」: 고치면 앱이 조금 뒤 NAS 책 폴더 안 「앱 수정본」에 고친 원고·고친 곳 목록을 쓴다 (NAS 원본은 그대로)
function renderFvNas(st) {
  const box = $('#fvNas');
  const show = !!(fv.ms && fv.project && fv.project.finished && !fv.project.finished.local);
  fv.nas = show ? st : null;
  renderFvSaveState();
  box.hidden = !show;
  if (!show) return;
  const when = st && st.at ? new Date(st.at).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }) : '';
  $('#fvNasText').textContent = !st ? '고친 글은 조금 뒤 NAS 책 폴더의 「앱 수정본」에 저절로 저장돼요. 원본은 그대로예요.'
    : st.pending ? '팀 책장에 저장했어요. NAS 반영을 기다리고 있어요.'
    : st.ok ? `${when} NAS에 저장했어요${st.count ? ` (고친 글 ${st.count}곳)` : ' (고친 글 없음)'}.`
      : `NAS에 저장하지 못했어요: ${st.error}`;
  $('#fvNasText').classList.toggle('warn', st?.ok === false);
}
sb.manuscript.onNas((st) => { if (st && st.id === fv.id) renderFvNas(st); });
$('#fvNasPush').addEventListener('click', async () => {
  if (!fv.id) return;
  const id = fv.id;
  if (!(await fvReady()) || fv.id !== id) return;
  $('#fvNasText').textContent = 'NAS에 저장하는 중이에요…';
  const st = await sb.manuscript.nasPush(id).catch(e => ({ ok: false, error: errText(e) }));
  if (fv.id === id) renderFvNas(st);
});
$('#fvPdf').addEventListener('click', () => fvRender(false));
$('#fvPrint').addEventListener('click', () => fvRender(true));
$('#fvReset').addEventListener('click', async () => {
  if (!fv.id || fvHistBusy || fv.resetting || !confirm('이 책에서 고친 글을 모두 지우고 NAS 원본 글로 되돌릴까요?\n팀원 모두에게 적용되고, 「되돌리기」로도 다시 살릴 수 없어요.')) return;
  const id = fv.id;
  const view = $('#finView');
  fv.resetting = true;
  view.inert = true;
  try {
    if (!(await fvReady()) || fv.id !== id) return;
    await sb.manuscript.reset(id);
    await openFinished(id);
  } catch (error) {
    toast(`원본으로 되돌리지 못했어요. ${errText(error)}`, 8000);
  } finally {
    view.inert = false;
    fv.resetting = false;
  }
});
$('#fvRemove').addEventListener('click', async () => {
  const p = fv.project;
  if (!p || !confirm(`「${p.titleKo || p.title}」을(를) 팀 책장에서 뺄까요?\n모든 팀원의 책장에서 사라져요. NAS 의 원본 책은 그대로 남아 「NAS의 HTML 책」에서 다시 꽂을 수 있어요.`)) return;
  if (!(await fvReady())) return;
  await sb.projects.remove(p.id);
  await closeFinished();
});

// 팀원이 올리거나 고친 책이 보이도록 책장을 15초마다 새로 받는다
setInterval(() => { if (!$('#library').hidden && !document.hidden && state.auth.loggedIn) refreshList().catch(() => {}); }, 15000);

// ── 목록에서 여러 문서 고르기 ─────────────────────────────
const picked = new Set();
function renderPicks() {
  const n = picked.size;
  $('#bulkBar').hidden = !n;
  $('#pickCount').textContent = n ? `${n}개 선택` : '';
  const all = $('#pickAll');
  all.checked = n > 0 && n === state.projects.length;
  all.indeterminate = n > 0 && n < state.projects.length;
}
$('#pickAll').addEventListener('change', (e) => {
  picked.clear();
  if (e.target.checked) document.querySelectorAll('#projects li[data-id]').forEach(li => picked.add(li.dataset.id)); // 찾기로 보이는 책만
  document.querySelectorAll('#projects .pick').forEach(c => { c.checked = e.target.checked; c.closest('li').querySelector('.cover').classList.toggle('picked', e.target.checked); });
  renderPicks();
});
$('#projects').addEventListener('change', (e) => {
  if (!e.target.matches('.pick')) return;
  const id = e.target.closest('li').dataset.id;
  if (e.target.checked) picked.add(id); else picked.delete(id);
  e.target.closest('li').querySelector('.cover').classList.toggle('picked', e.target.checked);
  renderPicks();
});
$('#bulkTranslate').addEventListener('click', async () => {
  if (!state.auth.loggedIn) { toast('번역하려면 먼저 로그인해 주세요.'); openLogin(); return; }
  let n = 0;
  const refused = [];
  for (const id of picked) {
    const p = state.projects.find(x => x.id === id);
    if (isBusy(id) || !p || p.translated === p.total) continue;
    if (remoteRun(p.run) && locksBook(p.run)) { refused.push(runText(p.run)); continue; }
    state.progress[id] = { state: 'running', done: 0, batches: 0 };
    const r = await sb.translate.start(id);
    if (!r.ok) { delete state.progress[id]; refused.push(r.error); continue; }
    n++;
  }
  toast(n ? `${n}개 문서 번역을 시작했어요.${refused.length ? ` ${refused.length}개는 다른 분이 번역하고 있어요.` : ''}` : refused.length ? refused[0] : '고른 문서는 모두 번역이 끝나 있어요.', 5000);
  refreshList();
  if (state.current && picked.has(state.current.id)) renderProgress();
});
$('#bulkPdf').addEventListener('click', async () => {
  toast(`책자 ${picked.size}개를 만드는 중이에요…`, 20000);
  const r = await sb.booklet.pdfMany([...picked]).catch(e => ({ ok: false, error: errText(e) }));
  const miss = (r.failed || []).length ? ` ${r.failed.length}권은 만들지 못했어요 (${r.failed.map(f => f.title).join(', ')}).` : '';
  if (r.ok) toast(`책자 PDF ${r.files.length}개를 저장했어요.${miss}`, miss ? 8000 : undefined);
  else if (!r.canceled) toast(`${r.error || '저장하지 못했어요.'}${miss}`, 8000);
  else toast('저장을 취소했어요.');
  refreshList();
});
$('#bulkRemove').addEventListener('click', async () => {
  if (!confirm(`고른 책 ${picked.size}권을 팀 책장에서 지울까요?\n모든 팀원의 책장에서 사라지고 되돌릴 수 없어요.`)) return;
  for (const id of picked) {
    const run = state.progress[id];
    if (run && (run.state === 'running' || run.state === 'waiting')) await sb.translate.stop(id);
    dropEdits(id);
    await sb.projects.remove(id);
    if (state.current && state.current.id === id) showLibrary();
  }
  picked.clear();
  refreshList();
});
$('#projects').addEventListener('click', (e) => {
  if (e.target.closest('#dropTile')) { doImport(); return; }
  if (e.target.closest('#loginTile')) { openLogin(); return; }
  if (e.target.matches('.pick')) return;
  const li = e.target.closest('li[data-id]');
  if (!li || !e.target.closest('.cover, .bk-name')) return;
  const id = li.dataset.id;
  const p = state.projects.find(x => x.id === id);
  if (p && p.stage === 'finished') { openFinished(id); return; }
  const remote = p && remoteRun(p.run);
  if (remote && locksBook(remote)) { toast(`${runText(remote)}이에요. 끝나면 표지에 색이 들어오고, 그때 열 수 있어요.`, 5000); return; }
  if (isBusy(id) || (p && locksBook(p.run))) { toast('번역이 끝나면 표지에 색이 들어오고, 그때 열 수 있어요.'); return; }
  if (p && p.total > 0 && p.translated < p.total) {
    // 멈춘 번역: 이어서 번역하거나, 그래도 열어 볼 수 있다
    if (confirm(`번역이 ${p.total - p.translated}문단 남았어요. 이어서 번역할까요?\n(취소를 누르면 지금 상태로 열어요)`)) { startTranslate(id).then(refreshList); return; }
  }
  openProject(id);
});

// 책장 ↔ 편집 화면
/** 고치던 글을 저장하고 보내는 중인 저장이 끝나기를 (잠깐) 기다린다 — 다른 책으로 옮기기 전에 */
const settleEdits = () => Promise.race([flushPending(), new Promise(r => setTimeout(r, 8000))]);
async function openProject(id) {
  await settleEdits();
  state.current = await sb.projects.load(id);
  sb.projects.presence(id);
  memo.blockId = null;
  $('#memoCompose').hidden = true;
  $('#library').hidden = true; $('#project').hidden = false;
  renderProject();
}
async function showLibrary() {
  await settleEdits();
  if (state.current) sb.projects.presence(null);
  state.current = null;
  $('#project').hidden = true; $('#library').hidden = false;
  $('#preview').srcdoc = '';
  $('#edPreview').srcdoc = '';
  edv.sel = null; edv.proposal = null;
  refreshList();
}
$('#backBtn').addEventListener('click', showLibrary);

// ── 프로젝트 화면 ─────────────────────────────────────────
function renderProject() {
  const p = state.current;
  $('#pTitle').textContent = p.titleKo || p.title;
  $('#pSource').textContent = `원본: ${p.sourceName}${p.images ? ` · 그림 ${p.images}개는 책자에 넣지 않았어요` : ''}`;
  renderProgress();
  renderTab();
}

/** 머리에 함께 보는 사람, 다른 컴퓨터의 번역, 끊긴 연결, NAS 파일 단추를 보여 준다 */
function renderPeople() {
  const p = state.current;
  if (!p) return;
  const m = p._meta || {};
  const bits = [];
  if (m.unsent) bits.push(`서버에 저장하지 못해 고친 내용 ${m.unsent}건을 이 컴퓨터에 두었어요. 연결되면 저절로 팀 책장에 올려요.`);
  else if (m.offline) bits.push('인터넷이 끊겨 마지막으로 받은 책을 보여 드려요. 고친 내용은 연결되면 올려요.');
  const remote = remoteRun(m.run);
  if (remote) bits.push(runText(remote));
  const seen = others(m.viewers);
  if (seen.length) bits.push(`${namesOf(seen)} 님이 함께 보는 중`);
  const el = $('#pPeople');
  el.textContent = bits.join(' · ');
  el.hidden = !bits.length;
  el.classList.toggle('warn', !!(m.offline || m.unsent));
  const files = Array.isArray(p.files) ? p.files : [];
  // 두 판 PDF(이름에 「코어 트레이닝판」·「교회 공과판」)는 그 판 탭의 「NAS에 올린 이 판 PDF」에서 받는다
  const isEditionPdf = (f) => /코어 트레이닝판|교회 공과판/.test(String(f.name || ''));
  const latest = (kind) => files.filter(f => f.kind === kind && !(kind === 'pdf' && isEditionPdf(f))).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
  for (const [btn, kind] of [['#srcFileBtn', 'source'], ['#pdfFileBtn', 'pdf']]) {
    const f = latest(kind);
    $(btn).hidden = !f;
    if (f) { $(btn).dataset.key = f.key; $(btn).title = `${f.name}${f.by && f.by.name ? ` · ${f.by.name}` : ''} · ${fmtTime(f.at)} (NAS)`; }
  }
}

function renderProgress() {
  const p = state.current;
  if (!p) return;
  const st = statsOf(p);
  const run = state.progress[p.id];
  $('#barTranslated').style.width = `${st.total ? (st.translated / st.total) * 100 : 0}%`;
  $('#barApproved').style.width = `${st.total ? (st.approved / st.total) * 100 : 0}%`;
  let text = `번역 ${st.translated}/${st.total}`;
  if (run && run.kind === 'revise' && run.state === 'running') text += ` · 전체 지시대로 다듬는 중 (${run.done}/${run.batches} 묶음)`;
  else if (run && run.state === 'running') text += ` · 번역 중 (${run.done}/${run.batches} 묶음)`;
  else if (p._meta && p._meta.unsent) text += ' · 연결되면 올림';
  else if (st.translated === st.total) text += ' · 저장됨';
  if (run && run.state === 'waiting') text += ` · 잠시 기다리는 중 (${Math.round(run.waitMs / 1000)}초): ${run.message}`;
  $('#progressText').textContent = text;
  const busy = run && (run.state === 'running' || run.state === 'waiting');
  const remote = remoteRun(p._meta && p._meta.run);
  $('#instrRun').disabled = !!busy || !!remote;
  $('#instrUndo').hidden = !(p.lastRevise && p.lastRevise.changed) || !!busy || !!remote;
  $('#translateBtn').textContent = busy ? (run.kind === 'revise' ? '다듬기 멈추기' : '번역 멈추기') : remote ? runText(remote) : st.translated === st.total ? '번역 끝남' : st.translated ? '이어서 번역' : '번역 시작';
  $('#translateBtn').disabled = (!busy && st.translated === st.total) || (!busy && !!remote);
  renderPeople();
}

function renderTab() {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.dataset.tab === state.tab));
  for (const k of ['review', 'outline', 'booklet', 'notes']) $(`#tab-${k}`).hidden = k !== state.tab;
  $('#tab-edition').hidden = !isEdTab();
  if (isEdTab()) { edv.scrollY = 0; renderEdition(); }
  if (state.tab === 'review') renderReview();
  if (state.tab === 'outline') renderOutline();
  if (state.tab === 'booklet') renderBooklet();
  if (state.tab === 'notes') renderNotes();
}
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => { state.tab = t.dataset.tab; renderTab(); }));

function renderReview() {
  const p = state.current;
  const onlyOpen = $('#onlyOpen').checked;
  $('#review').innerHTML = p.sections.map(s => {
    const rows = s.blocks.filter(b => !onlyOpen || b.status !== 'approved').map(b => `
      <div class="row kind-${esc(b.type)} ${b.status === 'approved' ? 'approved' : ''}" data-id="${esc(b.id)}">
        <div class="src"><select class="type" title="문단 종류">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${k === b.type ? 'selected' : ''}>${v}</option>`).join('')}</select><div class="srctext">${esc(b.src)}</div></div>
        <div class="dst"><textarea placeholder="${b.status === 'pending' ? '번역을 시작하면 여기에 채워져요. 직접 써도 돼요.' : ''}">${esc(b.ko)}</textarea></div>
        <div class="ctrl"><span class="st ${esc(b.status)}">${STATUS[b.status] || b.status}</span>
          <button class="btn sm approve">${b.status === 'approved' ? '감수 취소' : '감수 완료'}</button>
          <button class="btn sm ghost term" title="원문이나 번역에서 고른 단어를 용어집에 넣어요">용어집에 넣기</button></div>
      </div>`).join('');
    if (!rows) return '';
    return `<section class="sec" data-sec="${esc(s.id)}"><div class="sec-head"><h3>${esc(s.title)}</h3><button class="btn sm approve-all">이 장 모두 감수 완료</button></div>${rows}</section>`;
  }).join('') || '<p class="muted">감수할 문단이 모두 끝났어요.</p>';
  // 저장하지 못한 글은 다시 그려도 칸에 되살린다 (기준 글도 그때 본 글로 — 그사이 바뀐 글을 덮지 않게)
  for (const d of drafts.values()) {
    if (d.bookId !== p.id) continue;
    const row = document.querySelector(`#review .row[data-id="${CSS.escape(d.id)}"]`);
    if (!row) continue;
    const ta = $('textarea', row);
    ta.defaultValue = d.base; ta.value = d.ko;
    row.classList.add('unsaved');
  }
  for (const c of clashes.values()) {
    if (c.bookId !== p.id || c.email !== myEmail()) continue;
    const row = document.querySelector(`#review .row[data-id="${CSS.escape(c.id)}"]`);
    if (row) drawClash(row, c.items);
  }
}
$('#onlyOpen').addEventListener('change', renderReview);
// 고치던 칸에서 나오면, 그사이 번역이 채운 다른 칸을 보이도록 다시 그린다
let reviewStale = false;
$('#review').addEventListener('focusout', () => {
  setTimeout(() => {
    if (reviewStale && state.tab === 'review' && canRedrawReview()) { reviewStale = false; renderReview(); }
  }, 700);
});

function blockById(id) { for (const s of state.current.sections) for (const b of s.blocks) if (b.id === id) return b; return null; }
/** 고친 것을 저장한다. bookId 를 주면 그 책에 (저장이 돌아오기 전에 다른 책으로 옮겨 가도 맞는 책에) */
async function patch(body, bookId = state.current && state.current.id) {
  const r = await sb.projects.patch({ id: bookId, ...body });
  const conflicts = r.conflicts || [];
  delete r.conflicts;
  const here = !!state.current && state.current.id === bookId;
  if (here) { state.current = r; renderProgress(); }
  // 글을 저장한 문단은(감수 완료·내 글로 바꾸기로 저장했어도) 「저장하지 못한 글」을 지운다
  for (const blk of body.blocks || []) {
    if (typeof blk.ko !== 'string') continue;
    drafts.delete(rowKey(bookId, blk.id));
    const row = here && document.querySelector(`#review .row[data-id="${CSS.escape(blk.id)}"]`);
    if (row) row.classList.remove('unsaved');
  }
  for (const c of conflicts) showConflict(c, bookId, here);
  return conflicts;
}
// 고치는 사이 다른 곳(전체 다듬기, 다른 분)에서 같은 문단이 바뀌었을 때: 새 글을 보여 주고, 내가 쓴 글은 옆에 남겨 고를 수 있게 한다.
// 남긴 글은 「내 글로 바꾸기」나 「이 글 버리기」를 누를 때까지 화면을 다시 그려도, 프로그램을 껐다 켜도 남는다
const CLASH_STORE = 'sourcebook.clashes';
// 계정마다 따로 (다른 분이 이 컴퓨터로 로그인해도 내 글이 그분 이름으로 저장되지 않게), 한 문단에 여러 번 부딪쳐도 글마다 남긴다
const clashes = new Map((() => { try { return JSON.parse(localStorage.getItem(CLASH_STORE) || '[]').filter(([, v]) => v && Array.isArray(v.items)); } catch { return []; } })());
const myEmail = () => (state.auth && state.auth.email) || '';
const clashKey = (bookId, id) => `${myEmail()}|${rowKey(bookId, id)}`;
function saveClashes() { try { localStorage.setItem(CLASH_STORE, JSON.stringify([...clashes].slice(-200))); } catch { /* */ } }
/** 남긴 글 하나를 지운다 (바꾸었거나 버렸을 때). 남은 글이 없으면 상자도 지운다 */
function removeClash(bookId, id, text) {
  const key = clashKey(bookId, id);
  const c = clashes.get(key);
  if (c) { c.items = c.items.filter(t => t !== text); if (!c.items.length) clashes.delete(key); }
  saveClashes();
  const row = state.current && state.current.id === bookId && document.querySelector(`#review .row[data-id="${CSS.escape(id)}"]`);
  if (row) { const left = clashes.get(key); if (left) drawClash(row, left.items); else { const box = $('.conflict', row); if (box) box.remove(); } }
}
function showConflict(c, bookId, here = true) {
  const key = clashKey(bookId, c.id);
  const cur = clashes.get(key);
  const items = [...(cur ? cur.items.filter(t => t !== c.mine) : []), c.mine].slice(-10);
  clashes.set(key, { bookId, id: c.id, email: myEmail(), items });
  saveClashes();
  toast('이 문단이 그사이 다른 곳에서 바뀌어서, 쓰신 글은 저장하지 않고 옆에 남겨 뒀어요.', 6000);
  const row = here && document.querySelector(`#review .row[data-id="${CSS.escape(c.id)}"]`);
  if (!row) return;
  const ta = $('textarea', row);
  ta.value = ta.defaultValue = c.theirs;
  drawClash(row, items);
}
function drawClash(row, items) {
  let box = $('.conflict', row);
  if (!box) { box = document.createElement('div'); box.className = 'conflict'; $('.dst', row).appendChild(box); }
  box.innerHTML = `<small>내가 쓴 글 (그사이 다른 곳에서 바뀌어 넣지 않았어요)</small>${items.map((t, i) => `<div class="mine" data-i="${i}"><p>${esc(t)}</p><button class="btn sm keep-mine">내 글로 바꾸기</button> <button class="btn sm ghost drop-mine">이 글 버리기</button></div>`).join('')}`;
  box._items = items.slice();
}

// 번역 고침 — 입력이 멈추면 저장
// 문단 id 는 책마다 겹칠 수 있어(s1-b2) 책 id 와 함께 「책:문단」으로 묶는다
const rowKey = (bookId, id) => `${bookId}:${id}`;
const pending = new Map(); // 책:문단 → { t: 타이머, save } (입력을 멈추면 저장)
// 한 문단의 저장은 차례로 한다 — 앞 저장이 돌아온 뒤에 다음 저장이 그 글을 기준(base)으로 삼게
const rowJobs = new Map();
const drafts = new Map(); // 책:문단 → { bookId, id, ko, base } 저장하지 못한 글
let rowActive = 0; // 보내는 중이거나 줄 서 있는 문단 저장 수
function inRow(id, job) {
  rowActive++;
  const next = (rowJobs.get(id) || Promise.resolve()).then(job);
  const settled = next.then(() => {}, () => {}).finally(() => { rowActive--; });
  rowJobs.set(id, settled);
  return next;
}
const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');
/** 저장하지 못한 글이 있는 칸 (화면을 다시 그리면 지워지므로 건드리지 않는다) */
const unsavedRows = () => [...drafts.values()].some(d => state.current && d.bookId === state.current.id) || [...document.querySelectorAll('#review .row textarea')].some(ta => ta.value !== ta.defaultValue);
/** 화면을 통째로 다시 그려도 되는지 — 입력 중, 저장 대기·중, 저장하지 못한 칸이 없을 때만 */
const canRedrawReview = () => !(document.activeElement && ['TEXTAREA', 'INPUT'].includes(document.activeElement.tagName)) && !pending.size && !rowActive && !unsavedRows();
function saveRow(bookId, id, ta) {
  const key = rowKey(bookId, id);
  pending.delete(key);
  const row = ta.closest('.row');
  return inRow(key, async () => {
    const ko = ta.value;
    // 이미 저장된 글 (저장하지 못한 글을 원래대로 되돌린 경우도)
    if (ko === ta.defaultValue) { drafts.delete(key); if (row) row.classList.remove('unsaved'); return; }
    const b = state.current && state.current.id === bookId ? blockById(id) : null;
    const status = b ? (b.status === 'approved' ? 'approved' : ko.trim() ? 'translated' : 'pending') : undefined;
    try {
      const bad = await patch({ blocks: [{ id, ko, base: ta.defaultValue, ...(status ? { status } : {}) }] }, bookId);
      // 저장한 글이 이제 서버의 글이다 (그사이 더 쓴 글은 다음 저장이 이것을 기준으로 보낸다)
      if (!bad.length) ta.defaultValue = ko;
    } catch (e) {
      // 저장하지 못했다: 쓴 글은 칸에 그대로 두고(다시 그려도 되살림) 알린다. 다시 쓰거나 로그인하면 다시 저장한다
      if (row) row.classList.add('unsaved');
      drafts.set(key, { bookId, id, ko: ta.value, base: ta.defaultValue });
      const msg = errText(e) || '저장하지 못했어요.';
      toast(`이 문단을 저장하지 못했어요: ${msg} 쓰신 글은 칸에 그대로 있어요.`, 7000);
      if (/로그인/.test(msg)) { state.auth.loggedIn = false; renderAuth(); if (!$('#loginDlg').open) openLogin(); }
      throw e;
    }
  });
}
$('#review').addEventListener('input', (e) => {
  if (!e.target.matches('textarea') || !state.current) return;
  const id = e.target.closest('.row').dataset.id;
  const bookId = state.current.id;
  const key = rowKey(bookId, id);
  const ta = e.target;
  const save = () => saveRow(bookId, id, ta);
  if (pending.has(key)) clearTimeout(pending.get(key).t);
  pending.set(key, { t: setTimeout(() => save().catch(() => {}), 600), save });
});
/** 지우는 책의 저장 대기·저장하지 못한 글을 버린다 (지운 책에 저장하려다 오류가 나지 않게) */
function dropEdits(bookId) {
  for (const [k, j] of pending) if (k.startsWith(`${bookId}:`)) { clearTimeout(j.t); pending.delete(k); }
  for (const k of [...drafts.keys()]) if (k.startsWith(`${bookId}:`)) drafts.delete(k);
  for (const [k, c] of [...clashes]) if (c.bookId === bookId) clashes.delete(k);
  saveClashes();
}
/** 저장하지 못하고 남은 칸을 다시 저장한다 (로그인한 뒤) */
function resaveUnsaved() {
  document.querySelectorAll('#review .row').forEach(row => {
    const ta = $('textarea', row);
    if (state.current && ta && ta.value !== ta.defaultValue && !pending.has(rowKey(state.current.id, row.dataset.id))) saveRow(state.current.id, row.dataset.id, ta).catch(() => {});
  });
}
/** 아직 저장하지 않은 입력을 바로 저장하고, 보내는 중인 저장이 끝나기를 기다린다 (창을 닫거나 프로그램을 끄기 직전) */
async function flushPending() {
  await flushEdPart();
  const jobs = [...pending.values()];
  for (const j of jobs) clearTimeout(j.t);
  await Promise.all(jobs.map(j => j.save().catch(() => {})));
  await Promise.all([...rowJobs.values()]);
}
sb.onFlush(async () => { await flushPending(); await fvFlush(); });
$('#review').addEventListener('change', async (e) => {
  if (!e.target.matches('select.type')) return;
  const row = e.target.closest('.row');
  await patch({ blocks: [{ id: row.dataset.id, type: e.target.value }] });
  row.className = row.className.replace(/kind-\S+/, `kind-${e.target.value}`);
});
$('#review').addEventListener('click', async (e) => {
  const row = e.target.closest('.row');
  if (e.target.matches('.approve') && row) {
    const b = blockById(row.dataset.id);
    const ta = $('textarea', row);
    if (b.status !== 'approved' && !ta.value.trim()) { toast('번역이 비어 있어요.'); return; }
    const bookId = state.current.id;
    const key = rowKey(bookId, b.id);
    if (pending.has(key)) clearTimeout(pending.get(key).t), pending.delete(key);
    const bad = await inRow(key, () => patch({ blocks: [{ id: b.id, ko: ta.value, base: ta.defaultValue, status: b.status === 'approved' ? 'translated' : 'approved' }] }, bookId));
    if (!bad.length && state.current && state.current.id === bookId) renderReview();
  } else if (e.target.matches('.keep-mine') && row) {
    const box = e.target.closest('.conflict');
    const ta = $('textarea', row);
    const mine = box._items[Number(e.target.closest('.mine').dataset.i)];
    const bookId = state.current.id;
    const id = row.dataset.id;
    const bad = await inRow(rowKey(bookId, id), () => patch({ blocks: [{ id, ko: mine, base: ta.defaultValue, status: 'translated' }] }, bookId));
    if (!bad.length) { ta.value = ta.defaultValue = mine; removeClash(bookId, id, mine); }
  } else if (e.target.matches('.drop-mine') && row) {
    if (!confirm('옆에 남겨 둔 이 글을 버릴까요? 되돌릴 수 없어요.')) return;
    const box = e.target.closest('.conflict');
    removeClash(state.current.id, row.dataset.id, box._items[Number(e.target.closest('.mine').dataset.i)]);
  } else if (e.target.matches('.approve-all')) {
    const sec = state.current.sections.find(s => s.id === e.target.closest('.sec').dataset.sec);
    const blocks = sec.blocks.filter(b => b.ko.trim()).map(b => ({ id: b.id, status: 'approved' }));
    if (blocks.length < sec.blocks.length) toast('번역이 빈 문단은 빼고 감수 완료로 바꿨어요.');
    await patch({ blocks });
    renderReview();
  } else if (e.target.matches('.term') && row) {
    const sel = window.getSelection().toString().trim();
    const ta = $('textarea', row);
    const koSel = ta.selectionEnd > ta.selectionStart ? ta.value.slice(ta.selectionStart, ta.selectionEnd).trim() : '';
    openGlossary({ en: koSel ? '' : sel, ko: koSel });
  }
});

function renderOutline() {
  const p = state.current;
  $('#outline').innerHTML = `<p class="muted" style="margin-bottom:12px">문서를 ${p.sections.length}개 장으로 나눴어요. 장 이름은 작업용이고, 책자에는 번역된 장 제목이 들어가요. 문단 종류는 「번역문 고치기」 탭에서 바꿀 수 있어요.</p>` + p.sections.map(s => {
    const counts = {};
    for (const b of s.blocks) counts[b.type] = (counts[b.type] || 0) + 1;
    return `<div class="outline-sec" data-sec="${esc(s.id)}"><input value="${esc(s.title)}"><div class="counts">${Object.entries(counts).map(([k, n]) => `<span>${TYPES[k] || k} ${n}</span>`).join('')}</div></div>`;
  }).join('');
}
$('#outline').addEventListener('change', (e) => {
  const sec = e.target.closest('.outline-sec');
  if (sec) patch({ sections: [{ id: sec.dataset.sec, title: e.target.value }] });
});

function renderBooklet() {
  const p = state.current;
  const bk = p.booklet || {};
  const f = $('#bookletForm');
  if (!$('.themes', f)) {
    const box = document.createElement('div');
    box.className = 'themes';
    f.prepend(box);
  }
  // 「디자인 만들기」로 고른 디자인이 있으면 그것, 없으면 기본 테마 넷 중 하나
  const design = bookDesignOf(bk);
  const cur = design ? '' : (THEME_NAME[bk.theme] ? bk.theme : 'wave');
  $('#project').style.setProperty('--acc', design ? design.colors.main : THEME_ACC[cur]);
  $('#bookHead').textContent = `한국어 책자 · ${design ? `${design.name} 디자인` : `${THEME_NAME[cur]} 테마`}`;
  $('.themes', f).innerHTML = THEMES.map(([k, name, desc, sw]) => `<button type="button" class="theme ${k === cur ? 'on' : ''}" data-theme="${k}"><div class="sw" style="background:${sw}"></div><b>${name}</b><small>${desc}</small></button>`).join('');
  renderDesignArea();
  for (const k of ['title', 'subtitle', 'series', 'originalCredit', 'team', 'edition']) f.elements[k].value = bk[k] || '';
  f.elements.title.placeholder = p.titleKo || p.title;
  renderSource();
  $('#instrText').value = p.instruction || '';
  renderMemos();
  refreshPreview();
}
// ── 책 전체 지시 ─────────────────────────────────────────
$('#instrSave').addEventListener('click', async () => {
  await patch({ instruction: $('#instrText').value.trim() });
  toast('지시를 저장했어요. 앞으로 번역할 때 이 지시를 따라요.');
});
$('#instrRun').addEventListener('click', async () => {
  const text = $('#instrText').value.trim();
  if (!text) { toast('지시를 써 주세요.'); $('#instrText').focus(); return; }
  if (!state.auth.loggedIn) { openLogin(); return; }
  if (!confirm('번역된 문단을 모두 이 지시대로 다듬을까요?\n바뀐 문단은 「전체 다듬기 되돌리기」로 한 번에 되돌릴 수 있어요.')) return;
  const id = state.current.id;
  const r = await sb.revise.all(id, text);
  if (!r.ok) { toast(r.error, 5000); return; }
  state.progress[id] = { kind: 'revise', state: 'running', done: 0, batches: 0 };
  renderProgress();
  toast('지시대로 다듬기 시작했어요. 끝나면 알려 드릴게요.', 5000);
});
$('#instrUndo').addEventListener('click', async () => {
  if (!confirm('마지막 전체 다듬기를 되돌릴까요?')) return;
  const r = await sb.revise.undoAll(state.current.id);
  if (!r.ok) { toast(r.error); return; }
  state.current = r.project;
  toast(`${r.undone}문단을 되돌렸어요.${r.kept ? ` 그 뒤 손으로 고친 ${r.kept}문단은 그대로 뒀어요.` : ''}`, 6000);
  renderProgress(); renderBooklet();
});
// 왼쪽 원문: 문단을 누르면 책자의 같은 문단으로 가고 메모 창이 열린다
const SRC_CLASS = { heading: 'h', subheading: 'sh', quote: 'q', scripture: 'q', question: 'qs', note: 'nt', list: 'li' };
function renderSource() {
  const p = state.current;
  readingId = null;
  $('#srcList').innerHTML = p.sections.map(s => s.blocks.map(b => `<p class="sb ${SRC_CLASS[b.type] || ''} ${b.id === memo.blockId ? 'sel' : ''}" data-b="${esc(b.id)}">${esc(b.src.replace(/\*\*?/g, ''))}</p>`).join('')).join('');
}
let readingId = null;
function syncSource(doc) {
  const line = doc.defaultView.innerHeight * 0.3;
  let cur = null;
  for (const el of doc.querySelectorAll('[data-b]')) {
    const r = el.getBoundingClientRect();
    if (r.top <= line) { if (r.bottom > 0) cur = el; } else { if (!cur) cur = el; break; }
  }
  const id = cur && cur.dataset.b;
  if (!id || id === readingId) return;
  readingId = id;
  document.querySelectorAll('#srcList .sb.reading').forEach(el => el.classList.remove('reading'));
  const src = $(`#srcList [data-b="${CSS.escape(id)}"]`);
  if (!src) return;
  src.classList.add('reading');
  const col = $('.col-src');
  const top = src.getBoundingClientRect().top - col.getBoundingClientRect().top + col.scrollTop;
  col.scrollTo({ top: Math.max(0, top - col.clientHeight * 0.3), behavior: 'smooth' });
}
function markSource(scroll) {
  document.querySelectorAll('#srcList .sb').forEach(el => el.classList.toggle('sel', el.dataset.b === memo.blockId));
  const el = memo.blockId && $(`#srcList [data-b="${CSS.escape(memo.blockId)}"]`);
  if (el && scroll) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function selectBlock(id, from) {
  memo.blockId = id;
  const b = blockById(id);
  $('#memoTarget').textContent = b ? (b.ko || b.src) : '';
  $('#memoText').value = '';
  $('#memoCompose').hidden = false;
  $('#memoText').focus();
  decoratePreview();
  markSource(from !== 'src');
  if (from !== 'preview') {
    const el = $('#preview').contentDocument && $('#preview').contentDocument.querySelector(`[data-b="${CSS.escape(id)}"]`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}
$('#srcList').addEventListener('click', (e) => { const el = e.target.closest('.sb'); if (el) selectBlock(el.dataset.b, 'src'); });
$('#bookletForm').addEventListener('click', async (e) => {
  const t = e.target.closest('.theme');
  if (!t) return;
  await patch({ booklet: { theme: t.dataset.theme } });
  renderBooklet();
});
// ── 디자인 만들기 ─────────────────────────────────────────
// 「디자인 만들기」를 누르면 Claude 가 이 책에 맞는 시안 셋을 만든다. 마음에 드는 것이 없으면 다시 만들고,
// 만든 시안은 모두 팀 서버에 쌓여 「만든 디자인」에서 누구나 다시 쓸 수 있다 (서버가 서버 키로 Claude 를 부른다)
const dz = { list: [], loaded: false, at: 0, loading: null, gen: 0, listError: '', stale: false, bookId: null,
  making: new Set(), drafts: new Map(), errors: new Map(), shown: '' };

// ── 표지 그림 (서버가 Gemini 로 그린 글자 없는 그림, 2026-12-19) ──
// 시안이 나오면 셋의 그림을 바로 그리게 하고(1분 안팎), 목록·책장의 그림은 이 컴퓨터에 받아 둔 작은 그림으로 보여 준다
function artThumb(d) {
  if (!d || !d.id) return '';
  const a = art.get(d.id);
  // 처음 보는 그림이면 받아 둔 것·서버에 있는 것을 찾는다. 그리는 중에 책에 입힌 디자인은 artAt 이 없을 수 있어 설명(art)만 있어도 찾는다
  // (없다고 들으면 { none } 으로 남겨 다시 묻지 않는다)
  if (!a && (d.art || d.artAt)) loadArt(d);
  return a && a.thumb ? a.thumb : '';
}
/** 그림이 새로 생기면 보이는 곳을 다시 그린다 (목록·현재 디자인·책장·시안 미리보기) */
let redrawTimer = null;
function redrawArt() {
  clearTimeout(redrawTimer);
  redrawTimer = setTimeout(redrawNow, 250); // 여러 그림이 잇달아 와도 한 번만
}
function redrawNow() {
  // 시안 칸은 그림 상태가 열쇠에 들어 있어 바뀐 것만 다시 그린다. 책장은 받아 둔 목록으로 다시 그린다 (서버를 부르지 않음)
  if ($('#designDlg').open) renderDesignDlg();
  renderDesignArea(); renderFvDesign();
  lastListKey = '';
  refreshList({ cached: true });
}
// 목록에 그림 있는 디자인이 많아도 한 번에 셋씩만 받는다 (받아 둔 것은 곧바로)
const artQueue = [];
let artBusy = 0;
function loadArt(d) {
  art.set(d.id, { loading: true });
  artQueue.push(d.id);
  pumpArt();
}
function pumpArt() {
  while (artBusy < 3 && artQueue.length) {
    const id = artQueue.shift();
    artBusy++;
    sb.designs.art(id).then((r) => {
      if ((art.get(id) || {}).loading) art.set(id, r && r.ok ? { thumb: r.thumb, url: r.url } : { none: true });
      if (r && r.ok) redrawArt();
    }).catch(() => { if ((art.get(id) || {}).loading) art.set(id, { none: true }); })
      .finally(() => { artBusy--; pumpArt(); });
  }
}
/** 그림 그리기 (again: 다시 그리기). 디자인 값에도 그린 때를 적어 책에 입힐 때 같이 들어가게 */
async function drawArt(d, { again = false } = {}) {
  if (!d || !d.id || !d.art) return;
  const now = art.get(d.id);
  if (now && now.drawing) return;
  art.set(d.id, { drawing: true });
  renderDesignDlg();
  let r;
  try { r = await sb.designs.art(d.id, { make: !again, again }); } catch (e) { r = { ok: false, error: e.message }; }
  if (r && r.ok) {
    const at = new Date().toISOString();
    for (const x of [...dz.list, ...[...dz.drafts.values()].flat()]) if (x.id === d.id) x.artAt = at;
    art.set(d.id, { thumb: r.thumb, url: r.url });
    redrawArt();
    // 이미 이 디자인을 입힌 책이면 표지 미리보기도 새 그림으로
    if (state.current && state.tab === 'booklet' && currentDesignOf(state.current) === d.id) renderBooklet();
  } else {
    art.set(d.id, { error: (r && r.error) || '그림을 그리지 못했어요.' });
    renderDesignDlg();
  }
}
const currentDesignOf = (p) => { const x = p ? bookDesignOf(p.booklet) : null; return x ? x.id || '' : ''; };
/** 시안 카드 아래 그림 상태 한 줄 */
function artLine(d) {
  if (!d.art) return '';
  const a = art.get(d.id) || {};
  if (a.drawing) return '<small class="ds-artline">표지 그림을 그리는 중이에요. 1분쯤 걸려요.</small>';
  if (a.error) return `<small class="ds-artline err">그림을 못 그렸어요: ${esc(a.error)}</small><button type="button" class="btn sm ghost ds-redraw">그림 다시 그리기</button>`;
  if (a.thumb) return '<button type="button" class="btn sm ghost ds-redraw">그림 다시 그리기</button>';
  return '<button type="button" class="btn sm ghost ds-redraw">표지 그림 그리기</button>';
}
/** 시안 미리보기: 표지와 첫 장을 나란히 (A5 두 쪽 = 148mm × 2 + 사이 24px) */
const THUMB_W = 1143;
const THUMB_H = 794;
const THUMB_CSS = `<style>@media screen{html{background:transparent;overflow:hidden}body{margin:0;width:${THUMB_W}px;height:${THUMB_H}px;display:flex;gap:24px;align-items:flex-start;overflow:hidden}.front{display:none}.cover{flex:none;width:148mm;margin:0}.chapter{flex:none;width:148mm;height:210mm;padding:20mm 18mm;background:#fff;overflow:hidden}.chapter~.chapter{display:none}}</style>`;
const bookTitleOf = (p) => (p && ((p.booklet && p.booklet.title) || p.titleKo || p.title)) || '';

function renderDesignArea() {
  const f = $('#bookletForm');
  // 「디자인 만들기」는 뺐다 (사용자 결정 2026-12-19: 시안이 색만 바뀌고 표지가 좋지 않다. 디자인은 리소스 개발 쪽에서 마친다)
  const old = $('.ds-area', f); if (old) old.remove();
  if (DESIGN_OFF || !W || !state.current) return;
  let box = $('.ds-area', f);
  if (!box) { box = document.createElement('div'); box.className = 'ds-area'; $('.themes', f).after(box); }
  const p = state.current;
  const design = bookDesignOf(p.booklet);
  const making = dz.making.has(p.id);
  box.innerHTML = `${design ? `<div class="ds-current">${miniCoverHtml(design, { title: bookTitleOf(p) })}<div class="ds-current-text"><b>${esc(design.name)}</b><small>Claude가 만든 디자인${design.mood ? ` · ${esc(design.mood)}` : ''}</small></div></div>` : ''}
    <div class="ds-buttons"><button type="button" class="btn sm" id="dsOpenMake">${making ? '시안 만드는 중' : '디자인 만들기'}</button><button type="button" class="btn sm ghost" id="dsOpenList">만든 디자인</button></div>`;
}
$('#bookletForm').addEventListener('click', (e) => {
  if (e.target.closest('#dsOpenMake')) openDesigns({ make: true });
  else if (e.target.closest('#dsOpenList')) openDesigns();
});

/** 디자인 창이 다루는 책 — 완성본 화면에서 열었으면 그 완성본, 아니면 편집 중인 책 */
const dzProject = () => (dz.finished ? (fv.id === dz.bookId ? fv.project : null) : (state.current && state.current.id === dz.bookId ? state.current : null));
function openDesigns({ make = false, project = state.current } = {}) {
  if (!W || !project) return;
  if (!state.auth.loggedIn) { openLogin(); return; }
  const id = project.id;
  // 다른 책으로 바꾸면 바라는 느낌 칸도 비운다 (앞 책의 느낌이 이 책 시안에 섞이지 않게)
  if (dz.bookId !== id) { dz.bookId = id; dz.shown = ''; $('#dsHint').value = ''; }
  dz.finished = project.stage === 'finished';
  const pdfOnly = dz.finished && fv.id === id && !fv.ms;
  if (pdfOnly) loadFvPalette();
  $('#dsWhere').textContent = pdfOnly
    ? `「${bookTitleOf(project)}」에 맞춰 Claude가 시안을 만들어요. 원고가 없는 책이라 다 짠 PDF 의 글·쪽·사진은 그대로 두고 색만 바꿔요. 미리보기는 색이 어떻게 바뀌는지 보여 주고, 「이 디자인 쓰기」를 누르면 가운데에 색을 입힌 PDF 가 떠요.`
    : dz.finished
    ? `「${bookTitleOf(project)}」 완성본에 맞춰 Claude가 시안을 만들어요. 완성본은 원래 틀의 쪽 짜임과 글꼴은 그대로 두고 색만 바꿔요. 만든 시안은 모두 팀 목록에 남아요.`
    : `「${bookTitleOf(project)}」에 맞춰 Claude가 시안을 만들어요. 만든 시안은 모두 팀 목록에 남아요.`;
  renderDesignDlg();
  if (!$('#designDlg').open) $('#designDlg').showModal();
  loadDesigns();
  // 이미 이 책의 시안이 나와 있으면 그것을 보여 준다 (더 만들기는 창 안의 버튼으로)
  if (make && !dz.making.has(id) && !(dz.drafts.get(id) || []).length) makeDesigns(id);
}
$('#dsClose').addEventListener('click', () => $('#designDlg').close());
$('#dsMake').addEventListener('click', () => { if (dz.bookId) makeDesigns(dz.bookId); });
$('#dsHint').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('#dsMake').click(); } });

async function makeDesigns(id) {
  if (dz.making.has(id)) return;
  const gen = dz.gen;
  const title = bookTitleOf(state.projects.find(b => b.id === id) || (state.current && state.current.id === id ? state.current : null)) || '이 책';
  dz.making.add(id);
  dz.errors.delete(id);
  renderDesignDlg(); renderDesignArea(); renderFvDesign();
  let r;
  try { r = await sb.designs.make(id, $('#dsHint').value.trim()); } catch (e) { r = { ok: false, error: e.message }; }
  if (gen !== dz.gen) return; // 그사이 로그아웃했다
  dz.making.delete(id);
  const here = $('#designDlg').open && dz.bookId === id;
  const fin = (state.projects.find(b => b.id === id) || (fv.id === id ? fv.project : {}) || {}).stage === 'finished';
  if (r.ok) {
    dz.drafts.set(id, r.designs);
    if (!fin) for (const d of r.designs) drawArt(d); // 셋을 한꺼번에 그린다 (완성본은 색만 바꾸니 그림이 없다)
    // 서버 목록을 다시 받기 전에도 새 시안이 목록 맨 앞에 보이게
    dz.list = [...r.designs, ...dz.list.filter(d => !r.designs.some(x => x.id === d.id))];
    if (!here) toast(`「${title}」 디자인 시안 3개가 나왔어요. ${fin ? '완성본 화면의 「디자인 만들기」' : '책자 탭의 「만든 디자인」'}에서 골라 주세요.`, 7000);
  } else {
    dz.errors.set(id, r.error || '시안을 만들지 못했어요.');
    if (!here) toast(`디자인 시안을 만들지 못했어요: ${r.error}`, 7000);
  }
  renderDesignDlg(); renderDesignArea(); renderFvDesign();
}

function loadDesigns({ force = false } = {}) {
  if (dz.loading) return dz.loading;
  if (!force && dz.loaded && Date.now() - dz.at < 30000) { renderSaved(); return Promise.resolve(); }
  const gen = dz.gen;
  const job = sb.designs.list().then((r) => {
    if (gen !== dz.gen) return;
    dz.list = r.designs || [];
    dz.listError = r.error || '';
    dz.stale = !!r.stale;
    dz.loaded = true; dz.at = Date.now();
  }).catch((e) => { if (gen === dz.gen) dz.listError = e.message; })
    .finally(() => { if (dz.loading === job) dz.loading = null; renderSaved(); });
  dz.loading = job;
  return job;
}

function renderDesignDlg() {
  const id = dz.bookId;
  if (!id) return;
  const making = dz.making.has(id);
  const drafts = dz.drafts.get(id) || [];
  $('#dsMake').disabled = making;
  $('#dsMake').textContent = drafts.length ? '새 시안 3개 더 만들기' : '시안 3개 만들기';
  const err = dz.errors.get(id);
  const st = $('#dsStatus');
  st.classList.toggle('err', !!err && !making);
  st.textContent = making ? 'Claude가 이 책에 맞는 시안 3개를 만들고 있어요. 1분쯤 걸려요. 창을 닫아도 계속 만들어요.'
    : err ? `시안을 만들지 못했어요: ${err}`
      : drafts.length ? '마음에 드는 시안의 「이 디자인 쓰기」를 누르세요. 마음에 드는 것이 없으면 바라는 느낌을 적고 새 시안을 만들어 보세요. 앞의 시안은 아래 목록에 남아요.'
        : '「시안 3개 만들기」를 누르면 Claude가 이 책의 제목과 내용을 보고 서로 다른 시안 셋을 만들어요.';
  // 시안 칸은 바뀔 때만 다시 그린다 (미리보기 깜박임 방지)
  const key = making ? `${id}:making` : `${id}:${drafts.map(d => `${d.id}/${JSON.stringify(art.get(d.id) || {})}`).join(',')}:${currentDesignId()}${dz.finished ? `:${fv.plainTag}:${fv.pdfPal ? `${fv.pdfPal.id}/${fv.pdfPal.palette ? 'ok' : fv.pdfPal.loading ? 'wait' : 'err'}` : ''}` : ''}`;
  if (key !== dz.shown) {
    dz.shown = key;
    const box = $('#dsDrafts');
    if (making) box.innerHTML = [1, 2, 3].map(n => `<div class="ds-card wait"><div class="ds-thumb"><span>시안 ${n}</span></div><div class="ds-card-text"><b>만드는 중</b><small>색과 표지 모양을 고르고 있어요</small></div></div>`).join('');
    else if (!drafts.length) box.innerHTML = '';
    else {
      const on = currentDesignId();
      box.innerHTML = drafts.map((d, i) => `<article class="ds-card" data-id="${esc(d.id)}">
        <div class="ds-thumb"><iframe tabindex="-1" title="시안 ${i + 1} 미리보기"></iframe></div>
        <div class="ds-card-text"><b>${esc(d.name)}</b><small>${esc(d.mood)}</small><small class="ds-about">${esc(W.describe(d))}</small>${dz.finished ? '' : artLine(d)}</div>
        <button type="button" class="btn sm ${d.id === on ? '' : 'primary'} ds-use" ${d.id === on ? 'disabled' : ''}>${d.id === on ? '지금 쓰는 디자인' : '이 디자인 쓰기'}</button>
      </article>`).join('');
      fitThumbs();
      drafts.forEach(async (d, i) => {
        let html = '';
        if (dz.finished) html = finishedThumb(d);
        else {
          try { html = await sb.designs.sample(id, d); } catch { /* 미리보기만 못 보여 준다 */ }
          if (html) html = html.replace('</head>', `${THUMB_CSS}</head>`);
        }
        const frame = box.querySelectorAll('.ds-card iframe')[i];
        if (html && frame && frame.isConnected) frame.srcdoc = html;
      });
    }
  }
  renderSaved();
}
/** 미리보기(두 쪽, THUMB_W px)를 칸 너비에 맞게 줄인다 */
function fitThumbs() {
  for (const t of document.querySelectorAll('#dsDrafts .ds-thumb')) t.style.setProperty('--k', String(t.clientWidth / THUMB_W));
}
new ResizeObserver(fitThumbs).observe($('#dsDrafts'));
const currentDesignId = () => {
  const p = dzProject();
  const d = p ? bookDesignOf(p.booklet) : null;
  return d ? d.id || '' : '';
};

function renderSaved() {
  const ul = $('#dsSaved');
  const id = dz.bookId;
  if (!id) return;
  const drafts = new Set((dz.drafts.get(id) || []).map(d => d.id));
  const list = dz.list.filter(d => !drafts.has(d.id)); // 위 시안 칸에 보이는 것은 빼고
  const on = currentDesignId();
  const p = dzProject();
  $('#dsReset').hidden = !(dz.finished && on);
  $('#dsCount').textContent = list.length ? `${list.length}개` : '';
  const note = $('#dsSavedNote');
  note.hidden = !(dz.listError || !list.length);
  note.textContent = dz.listError ? (dz.stale ? `인터넷이 끊겨 마지막으로 받은 목록이에요. (${dz.listError})` : `목록을 받지 못했어요: ${dz.listError}`)
    : !dz.loaded ? '목록을 받는 중이에요.' : '아직 만든 디자인이 없어요.';
  ul.innerHTML = list.map(d => `<li class="ds-item ${d.id === on ? 'on' : ''}" data-id="${esc(d.id)}">
    ${miniCoverHtml(d, { series: p ? (p.booklet && p.booklet.series) || '' : '', title: p ? bookTitleOf(p) : d.name })}
    <div class="ds-item-text"><b>${esc(d.name)}</b><small>${esc([d.createdName, fmtDay(d.createdAt)].filter(Boolean).join(' · '))}</small>${d.bookTitle ? `<small class="ds-for">「${esc(d.bookTitle)}」에 맞춰 만듦</small>` : ''}</div>
    <div class="ds-item-actions"><button type="button" class="btn sm ${d.id === on ? '' : 'primary'} ds-use" ${d.id === on ? 'disabled' : ''}>${d.id === on ? '쓰는 중' : '쓰기'}</button><button type="button" class="btn sm ghost ds-del">지우기</button></div>
  </li>`).join('');
}

$('#designDlg').addEventListener('click', async (e) => {
  const use = e.target.closest('.ds-use');
  const del = e.target.closest('.ds-del');
  const redraw = e.target.closest('.ds-redraw');
  if (!use && !del && !redraw) return;
  const el = e.target.closest('[data-id]');
  const d = el && dz.list.find(x => x.id === el.dataset.id) || (dz.drafts.get(dz.bookId) || []).find(x => el && x.id === el.dataset.id);
  if (!d) return;
  if (redraw) { const a = art.get(d.id) || {}; drawArt(d, { again: !!a.thumb }); return; }
  if (use) await useDesign(d);
  else await removeDesign(d);
});
async function useDesign(d) {
  const id = dz.bookId;
  const spec = W.normalizeDesign(d);
  if (!spec || !spec.id) return;
  if (dz.finished) {
    if (!(await setFinishedDesign(id, { theme: W.themeKey(spec.id), design: spec }))) return;
    $('#designDlg').close();
    toast(`「${spec.name}」 디자인 색을 완성본에 입혔어요. 판마다 미리보기와 PDF에 들어가요.`, 5000);
    return;
  }
  try {
    await patch({ booklet: { theme: W.themeKey(spec.id), design: spec } }, id);
  } catch (e) { toast(`디자인을 입히지 못했어요: ${e.message}`, 5000); return; }
  if (state.current && state.current.id === id && state.tab === 'booklet') renderBooklet();
  $('#designDlg').close();
  toast(`「${spec.name}」 디자인을 입혔어요. 책자 PDF와 두 판 책에도 이 디자인이 들어가요.`, 5000);
  refreshList();
}
$('#dsReset').addEventListener('click', async () => {
  if (!dz.finished || !dz.bookId) return;
  // 기본 테마로 바꾸면 디자인 사본이 지워진다 (lib/edits.js) — 완성본은 테마를 쓰지 않으니 색이 원래 틀 그대로 돌아간다
  if (!(await setFinishedDesign(dz.bookId, { theme: 'wave' }))) return;
  $('#designDlg').close();
  toast('완성본을 원래 틀의 색으로 되돌렸어요.', 4000);
});

// ── 완성본 디자인: 원래 틀로 짠 책자의 색만 디자인 색으로 바꾼다 (lib/findesign.js) ──
/** 완성본 머리의 「디자인 만들기」 단추와 지금 디자인 이름 — 원고로 짠 책자, 또는 원고 없이 PDF 만 있는 책 (PDF 의 색을 바꾼다) */
function renderFvDesign() {
  const p = fv.project;
  const can = !DESIGN_OFF && !!(W && FD && p && (fv.ms || fvPdfItems().length));
  const d = can ? bookDesignOf(p.booklet) : null;
  $('#fvDsMake').hidden = !can;
  $('#fvDsMake').textContent = can && dz.making.has(p.id) ? '시안 만드는 중' : '디자인 만들기';
  $('#fvDsNow').hidden = !d;
  $('#fvDsNow').textContent = d ? `디자인 · ${d.name}` : '';
  $('#fvDsNow').title = d ? `${d.name}${d.mood ? ` — ${d.mood}` : ''} (Claude가 만든 디자인 색)` : '';
}
$('#fvDsMake').addEventListener('click', () => { if (fv.project) openDesigns({ make: true, project: fv.project }); });
/** 완성본에 디자인을 입히거나(theme d-…, design) 빼고(theme 기본) 가운데 책자를 바로 다시 칠한다 */
async function setFinishedDesign(id, booklet) {
  let r;
  try { r = await sb.projects.patch({ id, booklet }); } catch (e) { toast(`디자인을 바꾸지 못했어요: ${errText(e)}`, 5000); return false; }
  if (r) delete r.conflicts;
  if (fv.id === id && r && r.id === id) {
    fv.project = r;
    renderFvDesign();
    // 원고 없는 책: 띄운 PDF 를 새 디자인 색으로 다시 (색 입힌 사본은 디자인마다 한 번 만들어 둔다)
    if (!fv.ms) { if (fv.pdfPath) showFvPdf(fv.pdfPath); }
    // 지금 판의 원래 색 책자가 있으면 다시 짜지 않고 색만 바꿔 바로 보여 준다 (PDF 는 받을 때 같은 디자인으로 짠다).
    // 판을 바꿔 짜는 중이면 그 결과가 올 때 새 디자인으로 칠해진다
    else if (fv.plain && fv.ed && fv.plainTag === `${fv.id}:${fv.ed}` && !$('#fvPreview').hidden) showFvHtml(fvColored());
    else if (!fvPreviewBusy) scheduleFvPreview(0);
  }
  refreshList();
  return true;
}
/** 시안 미리보기(완성본): 지금 판의 표지와 첫 과 첫 쪽을 그 시안 색으로. 책을 다 짜기 전이면 빈 것 */
const FIN_THUMB_CSS = `<style>@media screen{html{background:transparent;overflow:hidden}body{margin:0;padding:0;width:${THUMB_W}px;height:${THUMB_H}px;display:flex;gap:14px;justify-content:center;align-items:flex-start;overflow:hidden}.page{flex:none;zoom:.79;margin:0;box-shadow:none}}</style>`;
function finishedThumb(d) {
  if (FD && !fv.ms && fv.id === dz.bookId) return pdfThumb(d);
  if (!FD || !fv.plain || fv.id !== dz.bookId) return '';
  if (!fv.sample || fv.sample.src !== fv.plain) {
    const doc = new DOMParser().parseFromString(fv.plain, 'text/html');
    const pages = [...doc.querySelectorAll('.page')];
    const keep = [pages[0], pages.slice(1).find(pg => pg.querySelector('.hero')) || pages[1]].filter(Boolean);
    for (const pg of pages) if (!keep.includes(pg)) pg.remove();
    doc.querySelectorAll('script').forEach(x => x.remove());
    fv.sample = { src: fv.plain, html: `<!DOCTYPE html>${doc.documentElement.outerHTML}`, palette: fv.palette || FD.templatePalette(fv.plain) };
  }
  return FD.recolorHtml(fv.sample.html, d, { palette: fv.sample.palette }).replace('</head>', `${FIN_THUMB_CSS}</head>`);
}
/**
 * 원고 없는 책의 시안 미리보기: PDF 에서 찾은 틀 색과 그 시안으로 바뀔 색, 같은 색으로 그린 작은 쪽 둘(지금 · 바꾼 뒤).
 * (PDF 쪽을 그림으로 그려 보여 줄 수는 없어서, 색이 어떻게 바뀌는지를 보여 준다. 「이 디자인 쓰기」를 누르면 가운데에 색 입힌 PDF 가 뜬다)
 */
function pdfThumb(d) {
  const st = fv.pdfPal && fv.pdfPal.id === fv.id ? fv.pdfPal : null;
  const pal = st && st.palette;
  const note = (text) => `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html{background:transparent;overflow:hidden}body{margin:0;width:${THUMB_W}px;height:${THUMB_H}px;display:grid;place-items:center;font-family:'Noto Sans KR',sans-serif;font-size:52px;color:#5f6d70;text-align:center;padding:0 80px;box-sizing:border-box}</style></head><body>${esc(text)}</body></html>`;
  if (!pal) return note(st && st.error ? `PDF 의 색을 읽지 못했어요. ${st.error}` : 'PDF 의 색을 읽는 중이에요…');
  const rgb = (hex) => (hex ? FD.hexRgb(hex.slice(1)) : null);
  const hex = (c) => `#${[c.r, c.g, c.b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
  const palette = { main: rgb(pal.main), accent: rgb(pal.accent), ink: rgb(pal.ink) };
  if (!palette.main && !palette.accent) return note('이 PDF 에서 바꿀 색(책의 주된 색)을 찾지 못했어요.');
  const map = FD.mapper(palette, d);
  const to = (h) => { if (!h) return null; const c = map(rgb(h)); return c ? hex(c) : h; };
  const tint = (h, l) => { const x = FD.rgbHsl(rgb(h)); return hex(FD.hslRgb({ h: x.h, s: x.s * 0.55, l })); }; // 옅은 칸 색
  const before = { main: pal.main || pal.accent, accent: pal.accent || pal.main, ink: pal.ink || '#222222' };
  before.light = tint(before.main, 0.93);
  const after = { main: to(before.main), accent: to(before.accent), ink: to(before.ink), light: to(before.light) };
  const page = (c, label) => `<div class="col"><div class="tag">${label}</div><div class="pg"><div class="band" style="background:${c.main}"></div>
    <div class="ttl" style="color:${c.main}">${esc(bookTitleOf(fv.project) || '책 제목')}</div><div class="rule" style="background:${c.accent}"></div>
    <div class="box" style="background:${c.light};border-color:${c.main}"><i style="background:${c.main}"></i><i style="background:${c.ink};width:70%"></i></div>
    ${[92, 86, 95, 78].map(w => `<i class="ln" style="background:${c.ink};width:${w}%"></i>`).join('')}
    <div class="pill" style="background:${c.accent}"></div></div></div>`;
  const chips = [['주색', before.main, after.main], ['강조색', before.accent, after.accent], ['글자색', before.ink, after.ink]]
    .map(([n, a, b]) => `<div class="chip"><b>${n}</b><span><i style="background:${a}"></i><em>→</em><i style="background:${b}"></i></span></div>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
html{background:transparent;overflow:hidden}body{margin:0;width:${THUMB_W}px;height:${THUMB_H}px;display:flex;gap:40px;align-items:center;justify-content:center;font-family:'Noto Sans KR',sans-serif;overflow:hidden}
.col{display:flex;flex-direction:column;align-items:center;gap:14px}.tag{font-size:46px;font-weight:700;color:#3c4a4e}
.pg{position:relative;width:340px;height:600px;background:#fbf8f2;box-shadow:0 2px 10px rgba(0,0,0,.14);padding:84px 34px 0;box-sizing:border-box;overflow:hidden}
.band{position:absolute;left:0;right:0;top:0;height:56px}
.ttl{font-size:44px;font-weight:700;margin:6px 0 12px;line-height:1.15;max-height:102px;overflow:hidden}.rule{height:9px;width:120px;margin-bottom:26px;border-radius:5px}
.box{border:3px solid;border-radius:10px;padding:16px;margin-bottom:24px}.box i{display:block;height:13px;border-radius:7px;margin:9px 0;width:85%}
.ln{display:block;height:12px;border-radius:6px;margin:16px 0;opacity:.85}.pill{position:absolute;left:34px;bottom:34px;width:150px;height:40px;border-radius:20px}
.chips{display:flex;flex-direction:column;gap:30px}.chip{display:flex;flex-direction:column;gap:8px;font-size:40px;color:#333}.chip b{font-weight:700}
.chip span{display:flex;align-items:center;gap:12px}.chip i{width:92px;height:72px;border-radius:12px;box-shadow:inset 0 0 0 2px rgba(0,0,0,.12)}.chip em{font-style:normal;color:#777;font-size:44px}
</style></head><body>${page(before, '지금')}<div class="chips">${chips}</div>${page(after, '바꾼 뒤')}</body></html>`;
}
/** 원고 없는 책: 책의 틀 색(첫 PDF 에서 찾은 것 — 색 입히기와 같은 것)을 받아 둔다. 디자인 창이 열려 있으면 시안 미리보기를 다시 그린다 */
async function loadFvPalette() {
  if (fv.ms || !fv.project || !fvPdfItems().length) return;
  const id = fv.id;
  if (fv.pdfPal && fv.pdfPal.id === id && (fv.pdfPal.palette || fv.pdfPal.loading)) return;
  fv.pdfPal = { id, palette: null, loading: true };
  const redraw = () => { if ($('#designDlg').open && dz.finished && dz.bookId === id) { dz.shown = ''; renderDesignDlg(); } };
  redraw();
  const r = await sb.finished.palette(id).catch(e => ({ ok: false, error: errText(e) }));
  if (fv.id !== id || !fv.pdfPal || fv.pdfPal.id !== id) return;
  fv.pdfPal = { id, palette: r.ok ? r.palette : null, error: r.ok ? '' : (r.error || '') };
  redraw();
}
async function removeDesign(d) {
  if (!confirm(`「${d.name}」 디자인을 팀 목록에서 지울까요?\n이미 이 디자인을 입힌 책은 모양이 그대로예요.`)) return;
  const r = await sb.designs.remove(d.id);
  if (!r.ok) { toast(`지우지 못했어요: ${r.error}`, 5000); return; }
  dz.list = dz.list.filter(x => x.id !== d.id);
  for (const [k, v] of dz.drafts) dz.drafts.set(k, v.filter(x => x.id !== d.id));
  dz.shown = '';
  renderDesignDlg();
}
/** 로그아웃하면 디자인 목록·시안을 비운다 (다른 계정으로 들어와도 섞이지 않게) */
function resetDesigns() {
  dz.gen++;
  dz.list = []; dz.loaded = false; dz.at = 0; dz.listError = ''; dz.stale = false; dz.loading = null;
  dz.making.clear(); dz.drafts.clear(); dz.errors.clear(); dz.shown = ''; dz.bookId = null;
  $('#dsHint').value = '';
  if ($('#designDlg').open) $('#designDlg').close();
}

$('#bookletForm').addEventListener('change', async (e) => {
  if (!e.target.name) return;
  await patch({ booklet: { [e.target.name]: e.target.value } });
  refreshPreview();
});
const SCREEN_CSS = '<style>@media screen{html{background:#e9eef0}body{width:148mm;margin:16px auto;background:#fff;padding:20mm 18mm;box-shadow:0 1px 4px rgba(0,0,0,.12)}.cover{margin:-20mm -18mm 20mm;height:210mm}.front{min-height:150mm;border-bottom:1px dashed #c9d6db;margin-bottom:16mm}.chapter{border-top:1px dashed #c9d6db;padding-top:6mm}.colophon{height:auto}}</style>';
async function refreshPreview() {
  const html = await sb.booklet.preview(state.current.id);
  $('#preview').srcdoc = html.replace('</head>', `${SCREEN_CSS}</head>`);
}
$('#refreshPreview').addEventListener('click', refreshPreview);

function renderNotes() {
  const p = state.current;
  const title = (id) => (p.sections.find(s => s.id === id) || {}).title || '';
  $('#notes').innerHTML = p.notes.length ? p.notes.map(n => `<li><b>${esc(title(n.section))}</b> · ${esc(n.text)}</li>`).join('') : '<li class="muted">번역하면서 확인이 필요한 곳(성경 본문, 문화 차이로 바꾼 표현 등)이 여기에 모여요.</li>';
  $('#log').innerHTML = [...p.log].reverse().map(l => `<li><time>${esc(fmtTime(l.at))}</time>${esc(l.text)}</li>`).join('');
}

// ── 버튼들 ───────────────────────────────────────────────
async function doImport(file, { modules = false } = {}) {
  const results = modules ? await sb.projects.importModules() : await sb.projects.import(file);
  const ok = results.filter(r => r.ok);
  for (const r of results) if (!r.ok && !r.canceled) toast(`${r.file}: ${r.error}`, 6000);
  // 그대로 넣은 PDF 는 완성본 — 번역하지 않는다
  for (const r of ok) if (r.finished) toast(`「${r.project.titleKo || r.project.title}」을(를) 완성본으로 책장에 넣었어요.`, 6000);
  // 모듈로 만든 책은 무엇을 찾았는지 알려 준다 (과 수·문서·그림)
  for (const r of ok) if (r.note) toast(`모듈 책을 만들었어요 · ${r.note}${r.failed && r.failed.length ? ` · 읽지 못한 문서 ${r.failed.length}개` : ''}. 번역이 끝나면 12과 공과(교사용·초등용·중고등용)와 4주 강의안으로 엮어요.`, 9000);
  // 올린 문서는 책장에 회색 표지로 두고 번역한다. 100% 끝나면 색이 들어오고 열 수 있다
  if (ok.length && state.current) showLibrary();
  for (const r of ok.filter(x => !x.finished)) {
    const note = koreanNote(r.project);
    if (await startTranslate(r.project.id, { quiet: !!note }) && note) toast(note, 6000);
  }
  refreshList();
}
$('#importBtn').addEventListener('click', () => doImport());
// HTML 책 올리기: 이 컴퓨터의 HTML 책 폴더를 홈페이지를 거쳐 NAS 에 올리고, 팀 책장에 꽂는다 (이미 꽂힌 책이면 그 책을 연다)
const up = { dir: '', busy: false };
const sizeText = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
function upErr(text, { local = false } = {}) {
  $('#upErr').hidden = !text; $('#upErr').textContent = text || '';
  $('#upLocal').hidden = !local;
}
$('#htmlFolderBtn').addEventListener('click', async () => {
  let r;
  try { r = await sb.modules.pickHtmlFolder(); } catch (err) { r = { ok: false, error: errText(err) }; }
  if (r.canceled) return;
  if (!r.ok) { toast(r.error || 'HTML 책 폴더를 읽지 못했어요.', 6000); return; }
  up.dir = r.dir;
  const sk = r.skipped || [];
  $('#upWhat').textContent = `「${r.title}」 · ${r.editions.join('·')} · 파일 ${r.count}개 (${sizeText(r.bytes)})`
    + (sk.length ? ` · 올리지 않는 파일 ${sk.length}개: ${sk.slice(0, 6).join(', ')}${sk.length > 6 ? ' …' : ''} (html 폴더 바로 안과 images·fonts 폴더의 책 파일만 올려요. 그림이 빠지면 그 폴더로 옮겨 주세요)` : '');
  $('#upDest').value = r.suggest || '';
  $('#upStatus').hidden = true;
  upErr('');
  $('#upGo').disabled = false;
  $('#uploadDlg').showModal();
  $('#upDest').focus();
});
$('#upCancel').addEventListener('click', () => { if (!up.busy) $('#uploadDlg').close(); });
$('#uploadDlg').addEventListener('cancel', (e) => { if (up.busy) e.preventDefault(); });
sb.modules.onUpload((d) => {
  if (!up.busy) return;
  $('#upStatus').hidden = false;
  $('#upStatus').textContent = d.name ? `올리는 중이에요… ${d.done + 1}/${d.total} · ${d.name}` : `${d.total}개를 다 올렸어요. 책장에 꽂는 중이에요…`;
});
$('#uploadForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (up.busy) return;
  const dest = $('#upDest').value.trim();
  if (!dest) return;
  up.busy = true; $('#upGo').disabled = true; $('#upCancel').disabled = true; upErr('');
  try {
    const r = await sb.modules.uploadHtml(up.dir, dest).catch(err => ({ ok: false, error: errText(err) }));
    if (!r.ok) {
      $('#upStatus').hidden = true;
      upErr(r.oldNas ? `${r.error} NAS 프로그램을 새 판으로 바꾸기 전까지는 「이 컴퓨터에서만 열기」로 볼 수 있어요. 그렇게 연 책은 이 컴퓨터에서만 제대로 보이고 다른 작업자와 함께 고칠 수 없어요.` : r.error, { local: !!r.oldNas });
      return;
    }
    await refreshList();
    const have = state.projects.find(b => b.stage === 'finished' && b.fromPath === r.ref);
    let bookId = have ? have.id : null;
    if (!bookId) {
      const m = await sb.modules.makeHtmlBook(r.ref, r.module).catch(err => ({ ok: false, error: errText(err) }));
      if (!m.ok) { upErr(`NAS 에는 올렸지만 책장에 꽂지 못했어요: ${m.error}`); return; }
      bookId = m.project.id;
      await refreshList();
    }
    $('#uploadDlg').close();
    toast(have ? `「${have.titleKo || have.bookTitle || have.title}」을 새 판으로 올렸어요. 함께 보는 분들도 다시 열면 새 판이 보여요.` : 'NAS 에 올리고 팀 책장에 꽂았어요. 고친 글은 팀 모두에게 보이고 NAS 「앱 수정본」에도 저장돼요.', 7000);
    openFinished(bookId);
  } finally {
    up.busy = false; $('#upGo').disabled = false; $('#upCancel').disabled = false;
  }
});
$('#upLocal').addEventListener('click', async () => {
  if (up.busy || !up.dir) return;
  let r;
  try { r = await sb.modules.openHtmlFolder(up.dir); } catch (err) { r = { ok: false, error: errText(err) }; }
  if (!r.ok) { upErr(r.error || 'HTML 책을 열지 못했어요.', { local: true }); return; }
  $('#uploadDlg').close();
  await refreshList();
  toast('이 컴퓨터에서만 여는 임시 책이에요. 고친 글은 책장에만 남고, 다른 작업자 화면에서는 제대로 보이지 않아요.', 8000);
  openFinished(r.project.id);
});
$('#moduleBtn').addEventListener('click', () => doImport(null, { modules: true }));
const lib = $('#library');
lib.addEventListener('dragover', (e) => { e.preventDefault(); if (!simpleMode()) lib.classList.add('drag'); });
lib.addEventListener('dragleave', (e) => { if (!lib.contains(e.relatedTarget)) lib.classList.remove('drag'); });
lib.addEventListener('drop', async (e) => {
  e.preventDefault(); lib.classList.remove('drag');
  if (simpleMode()) { toast('지금은 간단 보기예요. 문서를 번역하려면 위 「번역·엮기 켜기」를 누르세요.', 6000); return; }
  for (const f of e.dataTransfer.files) await doImport(f);
});
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => e.preventDefault());

// 올린 문서는 바로 번역을 시작한다. 로그인 전이면 로그인 창을 띄우고, 로그인하면 이어서 시작한다
async function startTranslate(id, { quiet = false } = {}) {
  if (!state.auth.loggedIn) { if (!pendingTranslate.includes(id)) pendingTranslate.push(id); toast('번역하려면 월코 포탈 계정으로 로그인해 주세요.'); if (!$('#loginDlg').open) openLogin(); return false; }
  state.progress[id] = { state: 'running', done: 0, batches: 0 };
  if (state.current && state.current.id === id) renderProgress();
  const r = await sb.translate.start(id);
  if (!r.ok) {
    delete state.progress[id];
    if (state.current && state.current.id === id) renderProgress();
    toast(r.error || '번역을 시작하지 못했어요.', 6000);
    return false;
  }
  if (!quiet) toast('번역을 시작했어요. 다 끝나면 표지에 색이 들어와요.', 5000);
  return true;
}
$('#translateBtn').addEventListener('click', async () => {
  const p = state.current;
  const run = state.progress[p.id];
  if (run && (run.state === 'running' || run.state === 'waiting')) { await sb.translate.stop(p.id); return; }
  const remote = remoteRun(p._meta && p._meta.run);
  if (remote) { toast(`${runText(remote)}이에요.`); return; }
  await startTranslate(p.id);
});
let previewTimer = null;
let listTimer = null;
/**
 * 서버에서 받은 새 판을 화면에 넣는다 — 번역이 채운 문단, 다른 분이 고친 문단.
 * 입력 중이거나 아직 저장하지 않은 칸은 건드리지 않는다
 */
function showFresh(project, { quietPreview = false } = {}) {
  const cur = state.current;
  if (!cur || cur.id !== project.id) return;
  // 늦게 온 옛 판은 버린다 (내가 방금 저장한 판이 더 새것일 수 있다)
  if (cur._meta && project._meta && project._meta.rev < cur._meta.rev) return;
  state.current = project;
  renderProgress();
  const typing = document.activeElement && ['TEXTAREA', 'INPUT'].includes(document.activeElement.tagName);
  if (state.tab === 'review') {
    // 감수 중인 칸을 덮지 않도록, 입력 중이 아닐 때만 다시 그린다
    if (canRedrawReview()) renderReview();
    else {
      // 입력 중인 칸은 두고, 손대지 않은 다른 칸(빈 칸, 전체 다듬기·다른 분이 바꾼 칸)에만 새 글을 채운다
      reviewStale = true;
      document.querySelectorAll('#review .row').forEach(row => {
        const ta = $('textarea', row);
        const b = blockById(row.dataset.id);
        if (ta === document.activeElement || !b || pending.has(rowKey(project.id, b.id)) || ta.value !== ta.defaultValue || (b.ko || '') === ta.value) return;
        ta.value = ta.defaultValue = b.ko || '';
        const st = $('.st', row); st.className = `st ${b.status}`; st.textContent = STATUS[b.status];
      });
    }
  } else if (state.tab === 'booklet') {
    renderMemos();
    if (document.activeElement !== $('#instrText') && $('#instrText').value.trim() === (cur.instruction || '').trim()) $('#instrText').value = project.instruction || '';
    if (!typing) {
      const f = $('#bookletForm');
      for (const k of ['title', 'subtitle', 'series', 'originalCredit', 'team', 'edition']) if (f.elements[k].value === ((cur.booklet || {})[k] || '')) f.elements[k].value = (project.booklet || {})[k] || '';
    }
    // 미리보기는 너무 잦지 않게 새로 그린다
    if (!quietPreview) { clearTimeout(previewTimer); previewTimer = setTimeout(() => { memo.scrollY = (() => { try { return $('#preview').contentWindow.scrollY; } catch { return 0; } })(); refreshPreview(); }, 1500); }
  } else if (state.tab === 'notes') renderNotes();
  else if (state.tab === 'outline' && !typing) renderOutline();
  else if (isEdTab()) { renderEdition({ preview: false }); if (!quietPreview || edChanged(cur, project)) scheduleEdPreview(); }
}

/** 편집 화면을 연 동안 5초마다 다른 분이 고쳤는지 본다 */
let polling = false;
async function pollCurrent() {
  const p = state.current;
  if (!p || polling || !p._meta || document.hidden) return;
  polling = true;
  try {
    const r = await sb.projects.poll(p.id, p._meta.offline ? 0 : p._meta.rev);
    if (!state.current || state.current.id !== p.id) return;
    if (r.same) {
      Object.assign(state.current._meta, { run: r.run, viewers: r.viewers, offline: false });
      renderProgress();
      return;
    }
    const before = p._meta.rev;
    const by = r.project._meta.updatedBy;
    showFresh(r.project);
    // 내 번역이 저장한 것은 알리지 않는다
    if (r.project._meta.rev > before && by && by.email !== state.auth.email && !isBusy(p.id)) toast(`${by.name} 님이 고친 내용을 받았어요.`, 4000);
  } catch { /* 연결이 끊긴 동안은 조용히 기다린다 */ }
  finally { polling = false; }
}
setInterval(pollCurrent, 5000);

sb.translate.onProgress(async (d) => {
  state.progress[d.id] = d;
  if (state.current && state.current.id === d.id && state.current._meta) {
    const r = await sb.projects.poll(d.id, state.current._meta.rev).catch(() => null);
    if (r && r.project) showFresh(r.project, { quietPreview: d.state !== 'running' });
    else renderProgress();
    if (state.tab === 'booklet' && d.state === 'finished') { clearTimeout(previewTimer); refreshPreview(); }
  }
  if (d.kind === 'revise' && d.state === 'finished') {
    toast(`전체 지시대로 ${d.changed}문단을 다듬었어요. 마음에 들지 않으면 「전체 다듬기 되돌리기」를 누르세요.`, 7000);
    if (state.current && state.current.id === d.id && state.tab === 'booklet') renderBooklet();
  } else if (d.state === 'finished') {
    const p = state.projects.find(x => x.id === d.id);
    toast(`${p ? `「${p.bookTitle || p.title}」 ` : ''}번역이 끝났어요. 표지를 눌러 책자를 확인하세요.`, 6000);
  }
  if (d.state === 'error') { toast(d.message, 6000); if (/로그인/.test(d.message)) { state.auth.loggedIn = false; renderAuth(); } }
  // 책장은 번역이 끝나거나 멈출 때만 다시 그린다 (진행 중 숫자는 보여 주지 않는다)
  if (!$('#library').hidden && d.state !== 'running' && d.state !== 'waiting') { clearTimeout(listTimer); listTimer = setTimeout(refreshList, 0); }
});

$('#pdfBtn').addEventListener('click', async () => {
  const st = statsOf(state.current);
  if (st.translated < st.total && !confirm(`번역되지 않은 문단 ${st.total - st.translated}개는 영어 원문으로 들어가요. 그래도 만들까요?`)) return;
  toast('책자를 만드는 중이에요…', 10000);
  const r = await sb.booklet.pdf(state.current.id);
  if (r.ok) { toast('책자 PDF 를 저장했어요.'); state.current = await sb.projects.load(state.current.id); renderProgress(); refreshList(); }
});
$('#removeBtn').addEventListener('click', async () => {
  if (!confirm(`「${state.current.titleKo || state.current.title}」을(를) 팀 책장에서 지울까요?\n모든 팀원의 책장에서 사라지고 되돌릴 수 없어요.`)) return;
  dropEdits(state.current.id);
  await sb.projects.remove(state.current.id);
  showLibrary();
});
// NAS 에 둔 원본·책자 PDF 받기 (내려받기 폴더에 저장)
for (const btn of ['#srcFileBtn', '#pdfFileBtn']) {
  $(btn).addEventListener('click', async () => {
    toast('NAS 에서 받는 중이에요…', 20000);
    const r = await sb.files.download(state.current.id, $(btn).dataset.key);
    toast(r.ok ? '내려받기 폴더에 저장했어요.' : r.error, 5000);
  });
}

// ── 로그인 ───────────────────────────────────────────────
function renderAuth() {
  $('#accountBtn').textContent = state.auth.loggedIn ? `${state.auth.email} · 로그아웃` : '로그인';
}
function openLogin() {
  const f = $('#loginForm');
  f.elements.email.value = state.auth.email || '';
  f.elements.server.value = state.auth.server || '';
  $('#loginErr').hidden = true;
  $('#loginDlg').showModal();
}
$('#accountBtn').addEventListener('click', async () => {
  if (state.auth.loggedIn) { if (confirm('로그아웃할까요?') && await fvReady()) { if (fv.id) await closeFinished(); await settleEdits(); await sb.auth.logout(); resetDesigns(); state.auth.loggedIn = false; renderAuth(); showLibrary(); } return; }
  openLogin();
});
// 엔터는 폼의 첫 제출 단추를 누른 것과 같아서, 닫기는 제출 단추가 아니게 두고 엔터가 로그인이 되게 한다
$('#glossClose').addEventListener('click', () => $('#glossaryDlg').close());
$('#loginCancel').addEventListener('click', () => { pendingTranslate = []; $('#loginDlg').close(); });
$('#loginSubmit').addEventListener('click', async (e) => {
  e.preventDefault();
  const f = $('#loginForm');
  if (!f.reportValidity()) return;
  const sv = await sb.auth.setServer(f.elements.server.value);
  if (!sv.ok) { $('#loginErr').textContent = sv.error; $('#loginErr').hidden = false; return; }
  const r = await sb.auth.login(f.elements.email.value.trim(), f.elements.password.value);
  if (!r.ok) { $('#loginErr').textContent = r.error; $('#loginErr').hidden = false; return; }
  f.elements.password.value = '';
  state.auth = await sb.auth.status();
  renderAuth();
  $('#loginDlg').close();
  toast('로그인했어요.');
  resaveUnsaved();
  const ids = pendingTranslate; pendingTranslate = [];
  for (const id of ids) await startTranslate(id);
  if (!state.current) refreshList();
});

// ── 용어집 ───────────────────────────────────────────────
let gloss = [];
let glossBase = [];
async function openGlossary(prefill) {
  if (!state.auth.loggedIn) { openLogin(); return; }
  const r = await sb.glossary.get();
  if (r.error) { toast(r.error); return; }
  gloss = r.items.map(x => ({ ...x }));
  glossBase = r.isDefault ? [] : r.items.map(x => ({ ...x }));
  if (prefill && (prefill.en || prefill.ko)) gloss.unshift({ en: prefill.en || '', ko: prefill.ko || '', keep: false, note: '' });
  $('#glossaryInfo').textContent = `${r.isDefault ? '기본 용어집이에요. ' : ''}${r.updatedBy ? `마지막 수정: ${r.updatedBy} · ${fmtTime(r.updatedAt)}. ` : ''}팀 전체가 같은 용어집을 써요. 고친 내용은 다음 번역부터 반영돼요.`;
  $('#glossSearch').value = '';
  $('#glossErr').hidden = true;
  renderGloss();
  $('#glossaryDlg').showModal();
  if (prefill) { const first = $('#glossBody input[type=text]'); if (first) first.focus(); }
}
function renderGloss() {
  const q = $('#glossSearch').value.trim().toLowerCase();
  $('#glossBody').innerHTML = gloss.map((g, i) => (!q || `${g.en} ${g.ko} ${g.note}`.toLowerCase().includes(q)) ? `<tr data-i="${i}"><td><input type="text" data-k="en" value="${esc(g.en)}"></td><td><input type="text" data-k="ko" value="${esc(g.ko)}"></td><td><input type="checkbox" data-k="keep" ${g.keep ? 'checked' : ''}></td><td><input type="text" data-k="note" value="${esc(g.note)}"></td><td><button type="button" class="btn sm ghost danger del">빼기</button></td></tr>` : '').join('');
}
$('#glossaryBtn').addEventListener('click', () => openGlossary());
$('#glossSearch').addEventListener('input', renderGloss);
$('#glossAdd').addEventListener('click', () => { gloss.unshift({ en: '', ko: '', keep: false, note: '' }); $('#glossSearch').value = ''; renderGloss(); $('#glossBody input').focus(); });
$('#glossBody').addEventListener('input', (e) => { const tr = e.target.closest('tr'); const k = e.target.dataset.k; gloss[tr.dataset.i][k] = k === 'keep' ? e.target.checked : e.target.value; });
$('#glossBody').addEventListener('change', (e) => { if (e.target.dataset.k === 'keep') gloss[e.target.closest('tr').dataset.i].keep = e.target.checked; });
$('#glossBody').addEventListener('click', (e) => { if (e.target.matches('.del')) { gloss.splice(+e.target.closest('tr').dataset.i, 1); renderGloss(); } });
$('#glossSave').addEventListener('click', async () => {
  const items = gloss.filter(g => g.en.trim() && (g.ko.trim() || g.keep));
  const r = await sb.glossary.save({ items, base: glossBase });
  if (r.error) { $('#glossErr').textContent = r.error; $('#glossErr').hidden = false; return; }
  $('#glossaryDlg').close();
  toast(`용어집을 저장했어요 (${r.items.length}개).`);
});

// ── 업데이트 (누를 때마다 NAS 확인 → 새 버전이면 받아서 설치. NAS 가 안 보이면 로그인한 계정으로 홈페이지를 거쳐 받는다) ──
let updateBusy = false;
$('#updateBtn').addEventListener('click', async () => {
  if (updateBusy) return;
  const btn = $('#updateBtn');
  updateBusy = true; btn.disabled = true; btn.textContent = '확인 중…';
  try {
    let r = await sb.update.check();
    // NAS 폴더를 아직 모르거나, 찾지 못하거나, 엉뚱한 폴더를 골라 뒀으면 한 번 다시 고른다
    const ASK = {
      unset: `NAS 의 「월코 소스북 설치파일」 폴더를 한 번만 골라 주세요.\n(wolko › Media & Resources › Translations 안에 있어요)${r.loggedIn ? '' : '\n\n로그인해 두면 NAS 에 연결돼 있지 않아도 홈페이지를 거쳐 업데이트할 수 있어요.'}`,
      offline: `NAS 폴더를 열지 못했어요${r.dir ? `\n(${r.dir})` : ''}.\nNAS 가 연결돼 있는지 확인하고, 폴더를 다시 골라 주세요.`,
      empty: `고른 폴더에서 설치 파일을 찾지 못했어요${r.dir ? `\n(${r.dir})` : ''}.\nNAS 의 「월코 소스북 설치파일」 폴더를 다시 골라 주세요.`,
    };
    // 홈페이지를 거쳐 확인하지 못했을 때도(NAS 서비스가 예전 판, 연결 끊김 등) 사무실이라면 NAS 폴더를 골라 받을 수 있게 한다
    if (r.state === 'error' && r.via === 'server') {
      ASK.error = `홈페이지를 거쳐 업데이트를 확인하지 못했어요${r.error ? `:\n${r.error}` : '.'}\n\nNAS 에 연결돼 있다면 「월코 소스북 설치파일」 폴더를 골라 거기서 받을 수 있어요. 폴더를 고를까요?`;
      if (/로그인/.test(r.error || '')) { state.auth.loggedIn = false; renderAuth(); }
    }
    if (ASK[r.state] && confirm(ASK[r.state])) {
      const f = await sb.update.pickFolder();
      if (f.ok) r = await sb.update.check();
      else if (f.error) { toast(f.error, 7000); return; }
      else if (r.state === 'error') return;
    } else if (ASK.error && r.state === 'error') return;
    if (r.state === 'latest') toast(`최신 버전이에요 (${r.current}).`);
    else if (r.state === 'unset') toast('업데이트 폴더를 고르지 않았어요.');
    else if (r.state === 'offline') toast('NAS 폴더를 열지 못했어요. NAS 연결을 확인해 주세요.', 5000);
    else if (r.state === 'empty') toast('고른 폴더에 설치 파일이 없어요. 「월코 소스북 설치파일」 폴더를 골라 주세요.', 6000);
    else if (r.state === 'error') {
      toast(r.error ? `업데이트를 확인하지 못했어요: ${r.error}` : '업데이트 정보를 읽지 못했어요.', 7000);
      if (/로그인/.test(r.error || '')) { state.auth.loggedIn = false; renderAuth(); }
    } else if (r.state === 'available' && confirm(`새 버전 ${r.version} 이(가) 있어요 (지금 ${r.current}). 받아서 설치할까요?${r.via === 'server' ? `\nNAS 폴더가 보이지 않아 홈페이지를 거쳐 받아요${r.file && r.file.size ? ` (약 ${Math.ceil(r.file.size / 1048576)}MB)` : ''}.` : ''}\n설치가 끝나면 프로그램이 저절로 다시 열려요. 작업 내용은 그대로 남아요.`)) {
      btn.textContent = '받는 중…';
      const off = sb.update.onProgress((p) => { btn.textContent = `받는 중 ${p}%`; });
      const d = await sb.update.download();
      off();
      if (d.ok && d.mode === 'auto') { btn.textContent = '설치 중…'; toast('새 버전을 설치하고 있어요. 잠시 뒤 프로그램이 다시 열려요.', 15000); return; }
      if (d.ok) toast('새 버전을 받아 설치 창을 열었어요. 이 프로그램을 닫고 설치를 마쳐 주세요. (맥은 열린 창에서 앱을 응용 프로그램 폴더로 끌어 놓으면 돼요)', 10000);
      else toast(d.error, 6000);
    }
  } finally { updateBusy = false; btn.disabled = false; btn.textContent = '업데이트 확인'; }
});

(async () => {
  state.auth = await sb.auth.status();
  renderAuth();
  const info = await sb.launchInfo();
  state.device = info.device;
  $('#appVer').textContent = `v${info.version}`;
  if (info.updatedFrom) toast(`${info.version} 버전으로 업데이트했어요.`, 6000);
  await refreshList();
})();

// 팀 책장 소식 (NAS 에 원본·PDF 를 올림, 예전 책을 옮김 등)
sb.projects.onNotice((d) => { toast(d.message, 6000); if (d.refresh && !state.current) refreshList(); });
sb.projects.onChanged((d) => { if (state.current && state.current.id === d.id) pollCurrent(); else if (!$('#library').hidden) refreshList(); });

// 처리하지 못한 오류(로그인 풀림, 연결 끊김 등)는 알림으로 보여 준다
window.addEventListener('unhandledrejection', (e) => {
  const msg = String((e.reason && e.reason.message) || e.reason || '').replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');
  if (!msg) return;
  toast(msg, 6000);
  if (/로그인/.test(msg)) { state.auth.loggedIn = false; renderAuth(); if (!$('#loginDlg').open) openLogin(); }
});

// ── 책자 메모 (미리보기에서 찍어 남기고 Claude 가 고친 안을 반영) ─────────────
const PREVIEW_CSS = `[data-b]{cursor:pointer;position:relative;border-radius:2px;transition:background .15s}
[data-b]:hover{background:rgba(0,79,104,.06)}
[data-b].has-memo{background:rgba(255,206,84,.22)}
[data-b].sel{outline:2px solid #004f68;outline-offset:3px}
[data-b][data-pin]::after{content:attr(data-pin);position:absolute;right:-13mm;top:0;font:700 10px 'Noto Sans KR',sans-serif;color:#004f68;border:1px solid #004f68;border-radius:3px;padding:0 4px;background:#fff;text-decoration:none;text-indent:0}`;

function openMemos(p) {
  const out = [];
  for (const s of p.sections) for (const b of s.blocks) for (const c of b.comments || []) out.push({ b, c });
  return out;
}
function decoratePreview() {
  const doc = $('#preview').contentDocument;
  if (!doc || !state.current) return;
  if (!doc.getElementById('memo-css')) { const st = doc.createElement('style'); st.id = 'memo-css'; st.textContent = PREVIEW_CSS; doc.head.appendChild(st); }
  doc.querySelectorAll('[data-b]').forEach(el => { el.classList.remove('has-memo', 'sel'); el.removeAttribute('data-pin'); });
  openMemos(state.current).filter(x => x.c.state === 'open' || x.c.state === 'proposed').forEach((x, i) => {
    const el = doc.querySelector(`[data-b="${CSS.escape(x.b.id)}"]`);
    if (el) { el.classList.add('has-memo'); el.dataset.pin = el.dataset.pin ? `${el.dataset.pin},${i + 1}` : String(i + 1); }
  });
  if (memo.blockId) { const el = doc.querySelector(`[data-b="${CSS.escape(memo.blockId)}"]`); if (el) el.classList.add('sel'); }
  if (!doc.body.dataset.memoBound) {
    doc.body.dataset.memoBound = '1';
    // 책자를 내려 읽으면 왼쪽 원문도 같은 문단으로 따라가고, 읽는 문단을 표시한다
    let raf = 0;
    doc.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(userZoom + (e.deltaY < 0 ? 0.1 : -0.1)); } }, { passive: false });
    doc.addEventListener('keydown', (e) => document.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey })));
    doc.defaultView.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; syncSource(doc); }); }, { passive: true });
    syncSource(doc);
    doc.addEventListener('click', (e) => {
      const el = e.target.closest('[data-b]');
      if (!el) return;
      selectBlock(el.dataset.b, 'preview');
    });
  }
}
// 책자 미리보기를 가운데 칸 너비에 맞춰 키우거나 줄인다 (창 크기를 바꾸면 따라간다)
function fitPreview(fr = $('#preview')) {
  const doc = fr.contentDocument;
  if (!doc || !doc.body) return;
  doc.documentElement.style.zoom = '';
  const page = doc.body.getBoundingClientRect().width;
  if (!page) return;
  const fit = Math.max(0.5, Math.min(1.8, (fr.clientWidth - 40) / page));
  const z = Math.max(0.4, Math.min(3, fit * userZoom));
  doc.documentElement.style.zoom = String(Math.round(z * 1000) / 1000);
  $('#zoomPct').textContent = $('#edZoomPct').textContent = `${Math.round(userZoom * 100)}%`;
}
// 확대: 1 = 칸 너비에 맞춤. 원문 글자도 같은 비율로 키운다
let userZoom = Number(localStorage.getItem('sb.zoom')) || 1;
function setZoom(z) {
  fvPageMode = false; // 배율을 바꾸면 한 페이지 보기는 풀린다
  userZoom = Math.round(Math.max(0.6, Math.min(2.5, z)) * 10) / 10;
  localStorage.setItem('sb.zoom', String(userZoom));
  $('#project').style.setProperty('--read-scale', String(userZoom));
  fitPreview($('#preview'));
  fitPreview($('#edPreview'));
  fitFv();
}
$('#zoomIn').addEventListener('click', () => setZoom(userZoom + 0.1));
$('#zoomOut').addEventListener('click', () => setZoom(userZoom - 0.1));
$('#zoomFit').addEventListener('click', () => setZoom(1));
// Ctrl/⌘ + 휠, Ctrl/⌘ + = / - / 0 으로도 확대
document.addEventListener('keydown', (e) => {
  if (($('#project').hidden && $('#finView').hidden) || !(e.ctrlKey || e.metaKey)) return;
  if (e.key === '=' || e.key === '+') { e.preventDefault(); setZoom(userZoom + 0.1); }
  else if (e.key === '-') { e.preventDefault(); setZoom(userZoom - 0.1); }
  else if (e.key === '0') { e.preventDefault(); setZoom(1); }
});
$('#project').style.setProperty('--read-scale', String(userZoom));
$('#project').addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(userZoom + (e.deltaY < 0 ? 0.1 : -0.1)); } }, { passive: false });
new ResizeObserver(() => fitPreview($('#preview'))).observe($('#preview'));
new ResizeObserver(() => fitPreview($('#edPreview'))).observe($('#edPreview'));
$('#edZoomIn').addEventListener('click', () => setZoom(userZoom + 0.1));
$('#edZoomOut').addEventListener('click', () => setZoom(userZoom - 0.1));
$('#edZoomFit').addEventListener('click', () => setZoom(1));
$('#preview').addEventListener('load', () => {
  const y = memo.scrollY || 0;
  fitPreview();
  decoratePreview();
  try { $('#preview').contentWindow.scrollTo(0, y); } catch { /* 처음 열 때 */ }
});

function renderMemos() {
  const p = state.current;
  const items = openMemos(p);
  const live = items.filter(x => x.c.state === 'open' || x.c.state === 'proposed');
  const done = items.filter(x => x.c.state === 'applied' || x.c.state === 'dismissed').reverse();
  $('#reviseAll').disabled = !live.some(x => x.c.state === 'open');
  const card = ({ b, c }, n) => {
    const busy = memo.busy.has(c.id);
    const target = esc((b.ko || b.src).replace(/\*\*?/g, '').slice(0, 60));
    let body = `<p class="note-text">${esc(c.note)}</p>`;
    if (c.state === 'proposed') body += `<div class="before">${esc(c.base || '')}</div><div class="proposal" contenteditable="true" spellcheck="false">${esc(c.proposal)}</div>${c.explanation ? `<p class="why">${esc(c.explanation)}</p>` : ''}`;
    if (c.state === 'applied') body += `<p class="why">반영했어요 · ${esc(fmtTime(c.appliedAt))}</p>`;
    if (c.state === 'dismissed') body += '<p class="why">버린 메모</p>';
    const acts = c.state === 'open' ? `<button class="btn sm ghost dismiss">버리기</button><button class="btn sm primary ask" ${busy ? 'disabled' : ''}>${busy ? '고치는 중…' : 'Claude에게 부탁하기'}</button>`
      : c.state === 'proposed' ? `<button class="btn sm ghost dismiss">버리기</button><button class="btn sm ask" ${busy ? 'disabled' : ''}>${busy ? '다시 고치는 중…' : '다시 고치기'}</button><button class="btn sm primary apply">반영</button>`
      : c.state === 'applied' && b.history && b.history.length && b.history[b.history.length - 1].note === c.note ? '<button class="btn sm ghost undo">되돌리기</button>' : '';
    return `<li class="memo ${n ? '' : 'done'} ${b.id === memo.blockId ? 'on' : ''}" data-b="${esc(b.id)}" data-c="${esc(c.id)}"><div class="mh">${n ? `<span class="pin">${n}</span>` : '<span></span>'}<span class="muted small">${target}</span></div>${body}<div class="acts">${acts}</div></li>`;
  };
  $('#memoList').innerHTML = live.map((x, i) => card(x, i + 1)).join('') + done.map(x => card(x, 0)).join('') || '';
}

async function afterMemoChange(project) {
  if (project) state.current = project;
  renderMemos();
  renderProgress();
  memo.scrollY = (() => { try { return $('#preview').contentWindow.scrollY; } catch { return 0; } })();
  await refreshPreview();
}
async function askClaude(blockId, commentId) {
  if (!state.auth.loggedIn) { openLogin(); return; }
  memo.busy.add(commentId); renderMemos();
  const r = await sb.comments.revise(state.current.id, blockId, commentId);
  memo.busy.delete(commentId);
  if (!r.ok) { toast(r.error, 6000); renderMemos(); return; }
  state.current = r.project;
  renderMemos();
}
$('#memoCancel').addEventListener('click', () => { $('#memoCompose').hidden = true; memo.blockId = null; decoratePreview(); markSource(false); });
async function saveMemo() {
  const note = $('#memoText').value.trim();
  if (!note) { toast('메모를 써 주세요.'); return null; }
  const before = new Set(openMemos(state.current).map(x => x.c.id));
  const project = await sb.comments.add(state.current.id, memo.blockId, note);
  $('#memoCompose').hidden = true;
  const added = openMemos(project).find(x => !before.has(x.c.id));
  await afterMemoChange(project);
  return added;
}
$('#memoSave').addEventListener('click', saveMemo);
$('#memoAsk').addEventListener('click', async () => { const a = await saveMemo(); if (a) askClaude(a.b.id, a.c.id); });
$('#reviseAll').addEventListener('click', async () => {
  const open = openMemos(state.current).filter(x => x.c.state === 'open');
  for (const x of open) await askClaude(x.b.id, x.c.id);
});
$('#memoList').addEventListener('click', async (e) => {
  const li = e.target.closest('.memo');
  if (!li) return;
  const { b: blockId, c: commentId } = li.dataset;
  const id = state.current.id;
  if (e.target.matches('.ask')) return askClaude(blockId, commentId);
  if (e.target.matches('.dismiss')) return afterMemoChange(await sb.comments.dismiss(id, blockId, commentId));
  if (e.target.matches('.apply')) {
    const p = await sb.comments.apply(id, blockId, commentId, $('.proposal', li).innerText.trim());
    if (p.applyConflict) toast('Claude가 안을 만든 뒤 이 문단이 다른 곳에서 바뀌었어요. 덮어쓰지 않았으니 「다시 고치기」로 지금 글에 맞춘 안을 받아 주세요.', 8000);
    return afterMemoChange(p);
  }
  if (e.target.matches('.undo')) {
    const p = await sb.comments.undo(id, blockId);
    if (p.undoRefused) { toast('반영한 뒤 손으로 더 고친 문단이라 되돌리지 않았어요. 번역·감수 탭에서 직접 고쳐 주세요.', 6000); return; }
    return afterMemoChange(p);
  }
  // 카드를 누르면 미리보기에서 그 문단으로
  memo.blockId = blockId;
  decoratePreview(); renderMemos(); markSource(true);
  const el = $('#preview').contentDocument && $('#preview').contentDocument.querySelector(`[data-b="${CSS.escape(blockId)}"]`);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
});


// ── 두 판 (코어 트레이닝판 · 교회 공과판) ──────────────────────────
const ED_LABEL = { training: '코어 트레이닝판', lesson: '교회 공과판', lecture: '4주 강의안' };
// 공과판 student 는 예전 「학생용」 자리 (이제 중고등용, 초등용은 elementary) — lib/editions.js BOOKS 와 같게
const ED_BOOKS = { training: [['leader', '강사용 지침서'], ['participant', '참가자 노트']], lesson: [['teacher', '교사용'], ['elementary', '초등용'], ['student', '중고등용'], ['cards', '친구 초대 카드']], lecture: [['leader', '4주 강의안']] };
const UNIT_WORD = { training: '세션', lesson: '과', lecture: '주' };
const ED_TABS = { 'ed-training': 'training', 'ed-lesson': 'lesson', 'ed-lecture': 'lecture' };
const isEdTab = () => !!ED_TABS[state.tab];
const edKind = () => ED_TABS[state.tab] || 'training';
/** 목록·메모에 보일 세션·과·주 번호 */
const edNo = (kind, i, short = false) => (kind === 'training' ? (short ? `S${i + 1}` : `세션 ${i + 1}`) : kind === 'lecture' ? `${i + 1}주` : `${i + 1}과`);
const edOf = (p, kind) => (p && p.editions && p.editions[kind]) || null;
const edProgress = (ed) => { const u = ed ? ed.units : []; return { total: u.length, built: u.filter(x => x.status === 'built').length, failed: u.filter(x => x.status === 'failed').length }; };
const strip = (t) => String(t || '').replace(/\[\[([^\]\n]{1,60})\]\]/g, '$1');
const getAt = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
/** 이 컴퓨터의 엮기가 지금 이 판을 엮는지 / 이 세션·과를 쓰는지 (여러 판·과를 함께 엮어 active 목록이 온다) */
const edRunKind = (run, kind) => !!run && (Array.isArray(run.active) ? run.active.some(a => a.kind === kind) : run.kind === kind);
const edRunUnit = (run, kind, i) => !!run && (Array.isArray(run.active) ? run.active.some(a => a.kind === kind && a.index === i) : run.kind === kind && run.index === i);
const edRunning = (id) => { const r = edv.progress[id]; return !!(r && ['planning', 'running', 'waiting'].includes(r.state)); };
/** 두 판 내용이 바뀌었는지 (미리보기를 새로 그릴지) */
const edChanged = (a, b) => JSON.stringify((a && a.editions) || null) !== JSON.stringify((b && b.editions) || null) || JSON.stringify((a && a.booklet) || null) !== JSON.stringify((b && b.booklet) || null);

function renderEdition({ preview = true } = {}) {
  const p = state.current;
  if (!p) return;
  const kind = edKind();
  const ed = edOf(p, kind);
  const pr = edProgress(ed);
  const run = edv.progress[p.id];
  const mine = edRunning(p.id);
  const remote = remoteRun(p._meta && p._meta.run);
  const st = statsOf(p);
  const full = st.total > 0 && st.translated === st.total;
  const word = UNIT_WORD[kind];
  $('#edHead').textContent = ED_LABEL[kind];
  $('#edPartUndo').textContent = `이 ${word} 마지막 고침 되돌리기`;
  $('#edReplanNote').textContent = kind === 'lecture' ? '교회 공과판의 과를 네 주로 다시 묶고 새로 엮어요. 지금 엮은 내용과 고친 글은 사라져요.' : `${word}${kind === 'training' ? '을' : '를'} 처음부터 다시 나누고 새로 엮어요. 지금 엮은 내용과 고친 글은 사라져요.`;
  const lessonEd = edOf(p, 'lesson');
  let text;
  if (!full) text = '번역을 모두 마치면 판으로 엮을 수 있어요.';
  else if (kind === 'lecture' && !ed) text = !lessonEd ? '교회 공과판을 나눈 뒤에, 그 12과를 한 주에 세 과씩 네 주(한 주 한 시간)로 묶어 강의안을 써요.' : mine && edRunKind(run, kind) ? '공과의 과를 네 주로 묶는 중이에요…' : mine ? '다른 판을 엮는 중이에요. 끝나면 이어서 강의안을 써요.' : '아직 엮지 않았어요. 「엮기」를 누르면 교회 공과판의 과를 네 주로 묶고, 주마다 한 시간 강의안을 써요.';
  else if (!ed) text = mine && edRunKind(run, kind) ? `번역본을 ${word}로 나누는 중이에요…` : mine ? '다른 판을 엮는 중이에요. 끝나면 이어서 이 판을 엮어요.' : `아직 엮지 않았어요. 「엮기」를 누르면 Claude가 번역본을 ${word}로 나누고, 하나씩 채워요.`;
  else text = `${word} ${pr.total}개 중 ${pr.built}개 엮음${pr.failed ? ` · ${pr.failed}개는 엮지 못함` : ''}`;
  // 공과판을 그사이 다시 나눴으면 4주 강의안 묶음이 예전 것 — 말없이 지우지 않고 알린다
  const stale = kind === 'lecture' && ed && lessonEd && ed.fromPlannedAt && ed.fromPlannedAt !== lessonEd.plannedAt;
  if (stale) text += ' · 교회 공과판을 다시 나눠서 이 묶음은 예전 과 차례예요. 「다시 묶고 엮기」로 새로 묶을 수 있어요.';
  if (mine && edRunKind(run, kind) && ed) {
    // 여러 판을 함께 엮어 마지막 소식(run.state)은 다른 판 것일 수 있다 — 이 판이 나누는 중인지는 active 로, 기다림은 이 판 소식일 때만
    const planning = Array.isArray(run.active) ? run.active.some(a => a.kind === kind && a.index === -1) : run.state === 'planning';
    text += planning ? ' · 다시 나누는 중' : run.state === 'waiting' && run.kind === kind ? ` · 잠시 기다리는 중 (${Math.round((run.waitMs || 0) / 1000)}초)` : ' · 엮는 중';
  }
  if (remote && remote.kind === 'edition') text += ` · ${runText(remote)}`;
  $('#edStatus').textContent = text;
  $('#edStatus').classList.toggle('warn', !!pr.failed || !!stale);
  const blocked = !full || !!remote || isBusy(p.id);
  const b = $('#edBuild');
  b.textContent = mine ? '엮기 멈추기' : !ed ? '엮기' : pr.built < pr.total ? '이어서 엮기' : '모두 엮음';
  b.disabled = !mine && (blocked || (!!ed && pr.built === pr.total));
  $('#edPdf').disabled = !ed || !pr.built;
  $('#edReplan').disabled = mine || blocked;
  if (document.activeElement !== $('#edHint')) $('#edHint').value = (ed && ed.hint) || '';
  // 4주 강의안은 공과판의 과를 그대로 네 주로 묶으므로 나누기 지시를 받지 않는다
  $('#edHint').hidden = kind === 'lecture';
  $('#edReplan').textContent = kind === 'lecture' ? '다시 묶고 엮기' : '다시 나누고 엮기';
  // 팀이 NAS 에 올린 이 판 PDF (책마다 가장 최근 것)
  // 같은 폴더에 두 번 저장해 「… (2).pdf」가 된 것도 같은 책으로 본다. 책 차례대로 놓는다.
  const seenName = new Set();
  const pdfName = (f) => String(f.name || '').replace(/ \(\d+\)(?=\.pdf$)/i, '');
  const bookAt = (f) => { const i = ED_BOOKS[kind].findIndex(([, n]) => pdfName(f).endsWith(`${n}.pdf`)); return i < 0 ? 99 : i; };
  const pdfs = (Array.isArray(p.files) ? p.files : []).filter(f => f.kind === 'pdf' && String(f.name || '').includes(ED_LABEL[kind]))
    .sort((a, b) => String(b.at).localeCompare(String(a.at))).filter(f => !seenName.has(pdfName(f)) && seenName.add(pdfName(f))).slice(0, 6)
    .sort((a, b) => bookAt(a) - bookAt(b));
  $('#edFiles').hidden = !pdfs.length;
  $('#edFiles').innerHTML = pdfs.length ? `<h3>NAS에 올린 이 판 PDF</h3>${pdfs.map(f => `<button type="button" class="btn ghost sm" data-key="${esc(f.key)}" title="${esc(`${f.name}${f.by && f.by.name ? ` · ${f.by.name}` : ''} · ${fmtTime(f.at)}`)}">${esc(pdfName(f).replace(/\.pdf$/i, '').split(' - ').pop())} 받기</button>`).join('')}` : '';
  // 세션·과 목록 (다시 그려도 키보드로 고르던 자리는 그대로)
  const focusLi = document.activeElement && document.activeElement.closest && document.activeElement.closest('#edUnits li[data-u]');
  const focusAt = focusLi ? { u: focusLi.dataset.u, redo: document.activeElement.classList.contains('redo') } : null;
  $('#edUnits').innerHTML = ed ? ed.units.map((u, i) => {
    const now = mine && edRunUnit(run, kind, i);
    const label = now ? '엮는 중' : u.status === 'built' ? '엮음' : u.status === 'failed' ? '엮지 못함' : '기다림';
    const title = strip((u.body && u.body.title) || u.plan.title);
    const sub = kind !== 'lesson' ? ((u.body && u.body.minutes) || u.plan.minutes ? `${(u.body && u.body.minutes) || u.plan.minutes}분` : '') : strip((u.body && u.body.step_label) || u.plan.step_label);
    const redo = (u.status !== 'planned') ? `<button type="button" class="btn ghost sm redo" ${mine || blocked ? 'disabled' : ''}>다시 쓰기</button>` : '';
    return `<li data-u="${i}" tabindex="0" class="${edv.sel && edv.sel.kind === kind && edv.sel.index === i ? 'on' : ''}" title="${esc(u.error || '')}"><span class="no">${edNo(kind, i, true)}</span><span class="t">${esc(title)}</span><span class="st ${now ? 'now' : esc(u.status)}">${esc(label)}${sub ? ` · ${esc(sub)}` : ''}${redo}</span></li>`;
  }).join('') : '';
  if (focusAt) {
    const li = $(`#edUnits li[data-u="${focusAt.u}"]`);
    const target = li && (focusAt.redo ? $('.redo:not([disabled])', li) || li : li);
    if (target) target.focus({ preventScroll: true });
  }
  // 확인할 것 (Claude 가 남긴 메모 — 책에는 찍히지 않는다)
  const notes = ed ? [...(ed.notes || []).map(n => [`${word} 나누기`, n]), ...ed.units.flatMap((u, i) => ((u.body && u.body.notes) || []).map(n => [edNo(kind, i), n]))] : [];
  $('#edNotes').innerHTML = notes.length ? `<h3>확인할 것</h3><p class="muted small">Claude가 남긴 메모예요. 책에는 찍히지 않아요.</p><ul>${notes.map(([w, n]) => `<li><b>${esc(w)}</b> ${esc(n)}</li>`).join('')}</ul>` : '';
  $('#edBooks').innerHTML = ED_BOOKS[kind].map(([k, n]) => `<button type="button" data-book="${k}" class="${k === edv.book[kind] ? 'on' : ''}">${n}</button>`).join('');
  // 다시 나눴으면(다른 나누기) 고르던 글을 놓는다
  if (edv.sel && edv.sel.kind === kind && (!ed || ed.plannedAt !== edv.sel.plannedAt)) { edv.sel = null; edv.proposal = null; }
  renderEdPart();
  if (preview) refreshEdPreview();
}

// 화면 미리보기 쪽 바탕은 인쇄와 같은 크림(edition.css 의 @page), 초대 카드 A4 는 흰색
const ED_SCREEN_CSS = `<style>@media screen{html{background:#e9e4d9}body{width:188mm;margin:16px auto;background:#f8f4ec;padding:16mm 17mm 18mm;box-shadow:0 1px 4px rgba(0,0,0,.12)}
.cover{margin:-16mm -17mm 16mm;height:257mm}.front{min-height:0;border-bottom:1px dashed #c9c1b2;padding-bottom:10mm;margin-bottom:10mm}.toc{min-height:0}
.unit{border-top:1px dashed #c9c1b2;padding-top:10mm;margin-top:10mm}.unit:first-of-type{border-top:0}
body.book-cards{width:210mm;padding:0;background:none;box-shadow:none}.sheet{background:#fff;margin-bottom:10mm;box-shadow:0 1px 4px rgba(0,0,0,.12)}}
[data-e]{cursor:pointer;border-radius:2px;transition:background .15s}[data-e]:hover{background:rgba(0,79,104,.10)}
.front-c [data-e]:hover,.u-head [data-e]:hover,.mini-card [data-e]:hover{background:rgba(255,255,255,.18)}
[data-e].sel{outline:2px solid #c42a36;outline-offset:2px}</style>`;
let edPreviewTimer = null;
const scheduleEdPreview = (ms = 900) => { clearTimeout(edPreviewTimer); edPreviewTimer = setTimeout(refreshEdPreview, ms); };
let edPreviewSeq = 0;
async function refreshEdPreview() {
  const p = state.current;
  if (!p || !isEdTab()) return;
  const kind = edKind();
  const fr = $('#edPreview');
  const seq = ++edPreviewSeq;
  if (!edOf(p, kind)) {
    fr.srcdoc = `<html><body style="font-family:'Noto Sans KR',sans-serif;color:#6b5d51;background:#ebe4d6;padding:48px;line-height:1.8">${esc(ED_LABEL[kind])}은 아직 엮지 않았어요.<br>번역이 모두 끝나면 Claude가 코어 트레이닝판 · 교회 공과판(12과) · 4주 강의안으로 엮어요. 왼쪽 「엮기」로 바로 시작할 수도 있어요.</body></html>`;
    return;
  }
  try { if (fr.contentWindow && fr.contentDocument && fr.contentDocument.body && fr.contentDocument.body.dataset.edBook === `${kind}:${edv.book[kind]}`) edv.scrollY = fr.contentWindow.scrollY; } catch { /* */ }
  const html = await sb.editions.preview(p.id, kind, edv.book[kind]);
  // 기다리는 사이 다른 책·판으로 옮겼으면 버린다
  if (seq !== edPreviewSeq || !state.current || state.current.id !== p.id || edKind() !== kind) return;
  fr.srcdoc = html.replace('</head>', `${ED_SCREEN_CSS}</head>`).replace('<body ', `<body data-ed-book="${kind}:${edv.book[kind]}" `);
}
$('#edPreview').addEventListener('load', () => {
  const fr = $('#edPreview');
  const doc = fr.contentDocument;
  if (!doc || !doc.body) return;
  fitPreview(fr);
  markEdSel();
  try { fr.contentWindow.scrollTo(0, edv.scrollY || 0); } catch { /* */ }
  doc.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(userZoom + (e.deltaY < 0 ? 0.1 : -0.1)); } }, { passive: false });
  doc.addEventListener('keydown', (e) => document.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey })));
  doc.addEventListener('click', (e) => {
    const el = e.target.closest('[data-e]');
    if (!el) return;
    const [i, partPath] = el.dataset.e.split('|');
    selectPart(Number(i), partPath, el.dataset.l || '');
  });
});
function markEdSel() {
  const doc = $('#edPreview').contentDocument;
  if (!doc) return;
  doc.querySelectorAll('[data-e].sel').forEach(el => el.classList.remove('sel'));
  const s = edv.sel;
  if (s && s.kind === edKind()) doc.querySelectorAll(`[data-e="${CSS.escape(`${s.index}|${s.path}`)}"]`).forEach(el => el.classList.add('sel'));
}

// 고칠 글 고르기 · 저장
let edSaveTimer = null;
function selectPart(index, partPath, label) {
  const p = state.current;
  const kind = edKind();
  const ed = edOf(p, kind);
  const u = ed && ed.units[index];
  const text = u && u.body ? getAt(u.body, partPath) : undefined;
  if (typeof text !== 'string') return;
  flushEdPart();
  edv.sel = { kind, plannedAt: ed.plannedAt, index, path: partPath, base: text, label };
  edv.proposal = null;
  $('#edPartText').value = text;
  $('#edAskNote').value = ''; askErr('ed');
  renderEdPart();
  markEdSel();
  document.querySelectorAll('#edUnits li').forEach(li => li.classList.toggle('on', Number(li.dataset.u) === index));
  $('#edPartText').focus();
}
function renderEdPart() {
  const s = edv.sel;
  const ok = !!s && s.kind === edKind();
  $('#edPartBox').hidden = !ok;
  $('#edPartHint').hidden = ok;
  if (!ok) return;
  $('#edPartWhere').textContent = s.label;
  const pr = edv.proposal;
  $('#edProposal').hidden = !pr;
  if (pr) {
    $('#edPropLabel').textContent = pr.mine ? '내가 쓴 글 (그사이 다른 곳에서 바뀌어 넣지 않았어요)' : 'Claude가 고친 글 · 눌러서 더 다듬을 수 있어요';
    $('#edPropText').textContent = pr.text;
    $('#edPropWhy').textContent = pr.why || '';
  }
  $('#edAsk').disabled = edv.asking;
  $('#edAsk').textContent = edv.asking ? '보내는 중…' : '보내기';
}
/**
 * 고른 글을 저장한다. text 를 주면 그 글로(Claude 안 반영), base 는 그 안을 만들 때 본 글 (없으면 저장할 때의 s.base).
 * 저장은 한 줄로 차례차례 보낸다 — 앞 저장이 늦게 끝나도 다음 저장이 옛 기준으로 가서 「다른 곳에서 바뀜」으로 잘못 걸리지 않게.
 * 고를 글(s)과 글은 부를 때 잡는다 (다른 글을 고르기 직전 flush 가 그 글을 저장하도록).
 */
let edSaveChain = Promise.resolve();
function saveEdPart(text = $('#edPartText').value, base) {
  clearTimeout(edSaveTimer);
  const s = edv.sel;
  if (!s || !state.current) return Promise.resolve();
  const gen = s.gen || 0;
  const bookId = state.current.id;
  const run = edSaveChain.then(() => saveEdPartNow(s, gen, bookId, text, base));
  edSaveChain = run.catch(() => {});
  return run;
}
async function saveEdPartNow(s, gen, bookId, text, base) {
  // 앞 저장이 「다른 곳에서 바뀜」에 걸렸으면, 그 전에 줄 서 있던 저장은 보내지 않는다 (쓴 글은 옆 상자에 남아 있다)
  if ((s.gen || 0) !== gen) return;
  const from = base === undefined ? s.base : base;
  if (text === from) return;
  const r = await sb.editions.edit({ id: bookId, kind: s.kind, plannedAt: s.plannedAt, index: s.index, path: s.path, text, base: from });
  const out = r.edit || {};
  delete r.edit;
  if (state.current && state.current.id === bookId) { state.current = r; renderProgress(); }
  const here = edv.sel === s;
  if (out.conflict) {
    s.gen = gen + 1;
    s.base = out.theirs;
    if (here) {
      // 그사이 더 쓴 글이 있으면 그것을 남긴다
      const typed = $('#edPartText').value;
      const keep = typed !== text && typed !== from && typed !== out.theirs ? typed : text;
      clearTimeout(edSaveTimer);
      $('#edPartText').value = out.theirs;
      edv.proposal = { text: keep, mine: true, why: '' };
      toast('이 글이 그사이 다른 곳에서 바뀌어서, 쓰신 글은 넣지 않고 옆에 남겨 뒀어요.', 6000);
    } else toast('고친 글이 그사이 다른 곳에서 바뀌어 넣지 못했어요. 그 자리를 다시 눌러 확인해 주세요.', 6000);
  } else if (out.missing) {
    toast('이 글을 찾지 못했어요. 그사이 다시 엮었을 수 있어요.', 5000);
    if (here) { edv.sel = null; edv.proposal = null; }
  } else s.base = text;
  // 다른 글로 옮겨 간 뒤에도 미리보기는 새 글로 (남의 고침 받아오기는 이미 최신이라 다시 그리지 않는다)
  if (isEdTab() && state.current && state.current.id === bookId) { renderEdition({ preview: false }); scheduleEdPreview(200); }
}
/** 아직 저장하지 않은 고침을 저장 (다른 글을 고르거나 창을 닫기 전) */
async function flushEdPart() {
  const s = edv.sel;
  if (s && !$('#edPartBox').hidden && $('#edPartText').value !== s.base) {
    try { await saveEdPart(); } catch (e) { toast(`고친 글을 저장하지 못했어요: ${errText(e)}`, 6000); }
  }
  // 줄 서 있던 저장까지 끝난 뒤에 되돌리기 · 고친 안 받기 · 다시 쓰기가 가도록
  await edSaveChain;
}
$('#edPartText').addEventListener('input', () => { clearTimeout(edSaveTimer); edSaveTimer = setTimeout(() => saveEdPart().catch(e => toast(`저장하지 못했어요: ${errText(e)}`, 6000)), 1200); });
$('#edPartSave').addEventListener('click', () => saveEdPart().catch(e => toast(`저장하지 못했어요: ${errText(e)}`, 6000)));
$('#edPartUndo').addEventListener('click', async () => {
  const s = edv.sel;
  if (!s) return;
  await flushEdPart();
  const r = await sb.editions.undo({ id: state.current.id, kind: s.kind, plannedAt: s.plannedAt, index: s.index });
  const out = r.undo || {};
  delete r.undo;
  state.current = r;
  if (out.none) toast('되돌릴 고침이 없어요.');
  else if (out.refused) toast('그 뒤에 또 고친 글이라 되돌리지 않았어요.', 5000);
  else {
    toast(out.path === '*' ? '다시 쓰기 전으로 되돌렸어요.' : '마지막 고침을 되돌렸어요.');
    const u = edOf(r, s.kind) && edOf(r, s.kind).units[s.index];
    const now = u && u.body ? getAt(u.body, s.path) : undefined;
    if (typeof now === 'string') { s.base = now; $('#edPartText').value = now; } else { edv.sel = null; }
  }
  renderEdition();
});
$('#edAsk').addEventListener('click', async () => {
  const s = edv.sel;
  const note = $('#edAskNote').value.trim();
  if (!s) return;
  if (!note) { askErr('ed', '어떻게 고칠지 한 줄 써 주세요.'); $('#edAskNote').focus(); return; }
  askErr('ed');
  await flushEdPart();
  edv.asking = true; renderEdPart();
  const r = await sb.editions.revise({ id: state.current.id, kind: s.kind, plannedAt: s.plannedAt, index: s.index, path: s.path, note }).catch(e => ({ ok: false, error: errText(e) }));
  edv.asking = false;
  if (edv.sel !== s) return;
  if (!r.ok) { askErr('ed', '고치지 못했어요. ' + (r.error || '잠시 뒤 다시 해 주세요.')); renderEdPart(); return; }
  edv.proposal = { text: r.text, why: r.explanation, base: r.base };
  renderEdPart();
});
$('#edPropDrop').addEventListener('click', () => { edv.proposal = null; renderEdPart(); });
$('#edPropApply').addEventListener('click', async () => {
  const s = edv.sel;
  const pr = edv.proposal;
  if (!s || !pr) return;
  const text = $('#edPropText').innerText.replace(/\n$/, '');
  edv.proposal = null;
  // 내 글: 지금 서버 글을 기준으로 바꾼다. Claude 안: 그 안을 만들 때 본 글이 그대로일 때만
  await saveEdPart(text, pr.mine ? undefined : pr.base);
  if (edv.sel === s && s.base === text) $('#edPartText').value = text;
  renderEdPart();
});

$('#edFiles').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-key]');
  if (!btn || !state.current) return;
  toast('NAS 에서 받는 중이에요…', 20000);
  const r = await sb.files.download(state.current.id, btn.dataset.key);
  toast(r.ok ? '내려받기 폴더에 저장했어요.' : r.error, 5000);
});
// 책 고르기 · 세션·과 목록
$('#edBooks').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-book]');
  if (!btn) return;
  edv.book[edKind()] = btn.dataset.book;
  edv.scrollY = 0;
  renderEdition();
});
$('#edUnits').addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('li[data-u]')) { e.preventDefault(); e.target.click(); }
});
$('#edUnits').addEventListener('click', async (e) => {
  const li = e.target.closest('li[data-u]');
  if (!li) return;
  const i = Number(li.dataset.u);
  if (e.target.closest('.redo')) {
    if (!confirm('이 자리를 Claude가 새로 써요. 손으로 고친 글도 바뀌어요.\n(「마지막 고침 되돌리기」로 다시 쓰기 전으로 한 번 되돌릴 수 있어요)')) return;
    await flushEdPart();
    return startEditionBuild({ units: [i] });
  }
  const doc = $('#edPreview').contentDocument;
  const el = doc && doc.querySelector(`[data-u="${i}"]`);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// 엮기 · 멈추기 · 다시 나누기 · PDF
async function startEditionBuild(opts = {}) {
  const p = state.current;
  if (!state.auth.loggedIn) { openLogin(); return; }
  const kind = edKind();
  edv.progress[p.id] = { id: p.id, kind, state: 'running', index: -1 };
  renderEdition({ preview: false });
  const r = await sb.editions.build(p.id, { kinds: [kind], ...opts });
  if (!r.ok) { delete edv.progress[p.id]; toast(r.error || '엮기를 시작하지 못했어요.', 6000); renderEdition({ preview: false }); return; }
  toast(`${ED_LABEL[kind]}을 엮기 시작했어요. ${UNIT_WORD[kind]}가 하나씩 채워져요.`, 5000);
}
$('#edBuild').addEventListener('click', async () => {
  const p = state.current;
  if (edRunning(p.id)) { await sb.editions.stop(p.id); return; }
  startEditionBuild();
});
$('#edReplan').addEventListener('click', async () => {
  const ed = edOf(state.current, edKind());
  if (ed && !confirm(`${ED_LABEL[edKind()]}을 처음부터 다시 나누고 새로 엮을까요?\n지금 엮은 내용과 손으로 고친 글은 사라져요.`)) return;
  await flushEdPart();
  edv.sel = null; edv.proposal = null;
  startEditionBuild({ replan: true, hint: $('#edHint').value.trim() });
});
$('#edPdf').addEventListener('click', async () => {
  const kind = edKind();
  const pr = edProgress(edOf(state.current, kind));
  await flushEdPart();
  if (pr.built < pr.total && !confirm(`아직 엮지 않은 ${UNIT_WORD[kind]} ${pr.total - pr.built}개는 빼고 만들어요. 그래도 만들까요?`)) return;
  toast(`${ED_LABEL[kind]} PDF 를 만드는 중이에요…`, 20000);
  const r = await sb.editions.pdf(state.current.id, kind);
  if (r.ok) toast(`${ED_LABEL[kind]} PDF ${r.files.length}개를 저장했어요. NAS 에도 올려요.`, 6000);
  else if (!r.canceled) toast(r.error || '저장하지 못했어요.', 6000);
});

// 엮기 진행 소식 (이 컴퓨터에서 엮는 것)
sb.editions.onProgress(async (d) => {
  const was = edRunning(d.id);
  edv.progress[d.id] = d;
  // 엮기가 시작되면 책장 표지에 「두 판으로 엮는 중」이 보이게 한 번 새로 받는다
  if (!was && edRunning(d.id) && !$('#library').hidden) refreshList();
  const here = state.current && state.current.id === d.id;
  if (here && state.current._meta) {
    const r = await sb.projects.poll(d.id, state.current._meta.rev).catch(() => null);
    if (r && r.project) showFresh(r.project, { quietPreview: true });
    else if (isEdTab()) renderEdition({ preview: false });
  }
  const p = state.projects.find(x => x.id === d.id) || (here ? state.current : null);
  const name = p ? `「${p.bookTitle || p.titleKo || p.title}」 ` : '';
  if (d.state === 'finished') toast(d.failed && d.failed.length ? `${name}엮기를 마쳤어요. ${d.failed.length}곳은 엮지 못했어요. 그 자리에서 「다시 쓰기」를 눌러 주세요.` : `${name}${d.kind && ED_LABEL[d.kind] && d.auto === false ? ED_LABEL[d.kind] : '판'}을 엮었어요.`, 7000);
  if (d.state === 'error') { toast(d.message, 6000); if (/로그인/.test(d.message || '')) { state.auth.loggedIn = false; renderAuth(); } }
  if (!$('#library').hidden && !['running', 'waiting', 'planning'].includes(d.state)) refreshList();
});
