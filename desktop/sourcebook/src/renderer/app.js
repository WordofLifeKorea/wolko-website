'use strict';
/* 월코 소스북 — 화면 */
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

const state = { projects: [], current: null, auth: { loggedIn: false }, progress: {}, tab: 'booklet' };
let pendingTranslate = []; // 로그인 뒤 바로 번역할 작업들
const memo = { blockId: null, busy: new Set() };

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
async function refreshList() {
  state.projects = await sb.projects.list();
  const ul = $('#projects');
  const busyN = state.projects.filter(p => isBusy(p.id)).length;
  $('#libSummary').textContent = state.projects.length ? `책자 ${state.projects.length}권${busyN ? ` · 번역 중 ${busyN}권` : ''}` : '아직 올린 문서가 없어요';
  ul.innerHTML = state.projects.map(p => {
    const theme = THEME_NAME[p.theme] ? p.theme : 'wave';
    const busy = isBusy(p.id);
    // 번역이 100% 끝날 때까지 표지를 회색으로 잠가 둔다 (진행률은 보여 주지 않는다)
    const locked = busy || (p.total > 0 && p.translated < p.total);
    const stage = busy ? (state.progress[p.id].kind === 'revise' ? '다듬는 중' : '번역 중') : locked ? '번역 멈춤' : (STAGES[stageIndex(p.stage)] || STAGES[0])[1];
    const foot = `<span class="cv-foot">${esc(stage)}</span>`;
    const title = p.bookTitle || p.title;
    return `<li class="book ${locked ? 'locked' : ''} ${busy ? 'busy' : ''}" data-id="${esc(p.id)}">
      <button type="button" class="cover theme-${theme} ${picked.has(p.id) ? 'picked' : ''}" aria-label="${esc(title)} ${locked ? (busy ? '번역 중' : '번역 멈춤') : '열기'}">
        <span class="cv-series">${esc(p.series || 'WOLKO SOURCEBOOK')}</span>
        <span class="cv-title">${esc(title)}</span>
        ${theme === 'ink' ? '<span class="cv-line"></span>' : ''}${foot}
      </button>
      <input type="checkbox" class="pick" aria-label="${esc(title)} 선택" ${picked.has(p.id) ? 'checked' : ''}>
      <span class="bk-name">${esc(title)}</span><span class="bk-meta">${esc(stage)} · ${esc(THEME_NAME[theme])}</span>
    </li>`;
  }).join('') + `<li class="drop-tile"><button type="button" id="dropTile">Word·PDF를<br>여기에 놓으면<br>바로 번역해요</button></li>`;
  for (const id of [...picked]) if (!state.projects.some(p => p.id === id)) picked.delete(id);
  $('.pick-all').hidden = !state.projects.length;
  renderPicks();
}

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
  if (e.target.checked) for (const p of state.projects) picked.add(p.id);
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
  for (const id of picked) {
    const run = state.progress[id];
    if (run && (run.state === 'running' || run.state === 'waiting')) continue;
    const st = statsOf(await sb.projects.load(id));
    if (st.translated === st.total) continue;
    state.progress[id] = { state: 'running', done: 0, batches: 0 };
    sb.translate.start(id);
    n++;
  }
  toast(n ? `${n}개 문서 번역을 시작했어요.` : '고른 문서는 모두 번역이 끝나 있어요.');
  refreshList();
  if (state.current && picked.has(state.current.id)) renderProgress();
});
$('#bulkPdf').addEventListener('click', async () => {
  toast(`책자 ${picked.size}개를 만드는 중이에요…`, 20000);
  const r = await sb.booklet.pdfMany([...picked]);
  if (r.ok) toast(`책자 PDF ${r.files.length}개를 저장했어요.`); else if (!r.canceled) toast(r.error || '저장하지 못했어요.', 6000); else toast('저장을 취소했어요.');
  refreshList();
});
$('#bulkRemove').addEventListener('click', async () => {
  if (!confirm(`고른 문서 ${picked.size}개를 지울까요? 되돌릴 수 없어요.`)) return;
  for (const id of picked) {
    const run = state.progress[id];
    if (run && (run.state === 'running' || run.state === 'waiting')) await sb.translate.stop(id);
    await sb.projects.remove(id);
    if (state.current && state.current.id === id) showLibrary();
  }
  picked.clear();
  refreshList();
});
$('#projects').addEventListener('click', (e) => {
  if (e.target.closest('#dropTile')) { doImport(); return; }
  if (e.target.matches('.pick')) return;
  const li = e.target.closest('li[data-id]');
  if (!li || !e.target.closest('.cover, .bk-name')) return;
  const id = li.dataset.id;
  if (isBusy(id)) { toast('번역이 끝나면 표지에 색이 들어오고, 그때 열 수 있어요.'); return; }
  const p = state.projects.find(x => x.id === id);
  if (p && p.total > 0 && p.translated < p.total) {
    // 멈춘 번역: 이어서 번역하거나, 그래도 열어 볼 수 있다
    if (confirm(`번역이 ${p.total - p.translated}문단 남았어요. 이어서 번역할까요?\n(취소를 누르면 지금 상태로 열어요)`)) { startTranslate(id).then(refreshList); return; }
  }
  openProject(id);
});

// 책장 ↔ 편집 화면
async function openProject(id) {
  state.current = await sb.projects.load(id);
  memo.blockId = null;
  $('#memoCompose').hidden = true;
  $('#library').hidden = true; $('#project').hidden = false;
  renderProject();
}
function showLibrary() {
  state.current = null;
  $('#project').hidden = true; $('#library').hidden = false;
  $('#preview').srcdoc = '';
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
  else if (st.translated === st.total) text += ' · 저장됨';
  if (run && run.state === 'waiting') text += ` · 잠시 기다리는 중 (${Math.round(run.waitMs / 1000)}초): ${run.message}`;
  $('#progressText').textContent = text;
  const busy = run && (run.state === 'running' || run.state === 'waiting');
  $('#instrRun').disabled = !!busy;
  $('#instrUndo').hidden = !(p.lastRevise && p.lastRevise.changed) || !!busy;
  $('#translateBtn').textContent = busy ? (run.kind === 'revise' ? '다듬기 멈추기' : '번역 멈추기') : st.translated === st.total ? '번역 끝남' : st.translated ? '이어서 번역' : '번역 시작';
  $('#translateBtn').disabled = !busy && st.translated === st.total;
}

function renderTab() {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.dataset.tab === state.tab));
  for (const k of ['review', 'outline', 'booklet', 'notes']) $(`#tab-${k}`).hidden = k !== state.tab;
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
}
$('#onlyOpen').addEventListener('change', renderReview);
// 고치던 칸에서 나오면, 그사이 번역이 채운 다른 칸을 보이도록 다시 그린다
let reviewStale = false;
$('#review').addEventListener('focusout', () => {
  setTimeout(() => {
    if (reviewStale && state.tab === 'review' && !(document.activeElement && document.activeElement.tagName === 'TEXTAREA') && !pending.size) { reviewStale = false; renderReview(); }
  }, 700);
});

function blockById(id) { for (const s of state.current.sections) for (const b of s.blocks) if (b.id === id) return b; return null; }
async function patch(body) {
  const r = await sb.projects.patch({ id: state.current.id, ...body });
  const conflicts = r.conflicts || [];
  delete r.conflicts;
  state.current = r;
  renderProgress();
  for (const c of conflicts) showConflict(c);
  return conflicts;
}
// 고치는 사이 다른 곳(전체 다듬기 등)에서 같은 문단이 바뀌었을 때: 새 글을 보여 주고, 내가 쓴 글은 따로 남겨 고를 수 있게 한다
function showConflict(c) {
  const row = document.querySelector(`#review .row[data-id="${CSS.escape(c.id)}"]`);
  toast('이 문단이 그사이 다른 곳에서 바뀌어서, 쓰신 글은 저장하지 않고 옆에 남겨 뒀어요.', 6000);
  if (!row) return;
  const ta = $('textarea', row);
  ta.value = ta.defaultValue = c.theirs;
  let box = $('.conflict', row);
  if (!box) { box = document.createElement('div'); box.className = 'conflict'; $('.dst', row).appendChild(box); }
  box.innerHTML = `<small>내가 쓴 글</small><p>${esc(c.mine)}</p><button class="btn sm keep-mine">내 글로 바꾸기</button>`;
  box.dataset.mine = c.mine;
}

// 번역 고침 — 입력이 멈추면 저장
const pending = new Map();
$('#review').addEventListener('input', (e) => {
  if (!e.target.matches('textarea')) return;
  const id = e.target.closest('.row').dataset.id;
  clearTimeout(pending.get(id));
  pending.set(id, setTimeout(async () => {
    pending.delete(id);
    const b = blockById(id);
    const ta = e.target;
    const ko = ta.value;
    const status = b.status === 'approved' ? 'approved' : ko.trim() ? 'translated' : 'pending';
    const bad = await patch({ blocks: [{ id, ko, base: ta.defaultValue, status }] });
    if (!bad.length && ta.value === ko) ta.defaultValue = ko;
  }, 600));
});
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
    const bad = await patch({ blocks: [{ id: b.id, ko: ta.value, base: ta.defaultValue, status: b.status === 'approved' ? 'translated' : 'approved' }] });
    if (!bad.length) renderReview();
  } else if (e.target.matches('.keep-mine') && row) {
    const box = e.target.closest('.conflict');
    const ta = $('textarea', row);
    const mine = box.dataset.mine;
    const bad = await patch({ blocks: [{ id: row.dataset.id, ko: mine, base: ta.defaultValue, status: 'translated' }] });
    if (!bad.length) { ta.value = ta.defaultValue = mine; box.remove(); }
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
  const cur = THEME_NAME[bk.theme] ? bk.theme : 'wave';
  $('#project').style.setProperty('--acc', THEME_ACC[cur]);
  $('#bookHead').textContent = `한국어 책자 · ${THEME_NAME[cur]} 테마`;
  $('.themes', f).innerHTML = THEMES.map(([k, name, desc, sw]) => `<button type="button" class="theme ${k === cur ? 'on' : ''}" data-theme="${k}"><div class="sw" style="background:${sw}"></div><b>${name}</b><small>${desc}</small></button>`).join('');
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
async function doImport(file) {
  const results = await sb.projects.import(file);
  const ok = results.filter(r => r.ok);
  for (const r of results) if (!r.ok) toast(`${r.file}: ${r.error}`, 6000);
  // 올린 문서는 책장에 회색 표지로 두고 번역한다. 100% 끝나면 색이 들어오고 열 수 있다
  if (ok.length && state.current) showLibrary();
  for (const r of ok) await startTranslate(r.project.id);
  refreshList();
}
$('#importBtn').addEventListener('click', () => doImport());
const lib = $('#library');
lib.addEventListener('dragover', (e) => { e.preventDefault(); lib.classList.add('drag'); });
lib.addEventListener('dragleave', (e) => { if (!lib.contains(e.relatedTarget)) lib.classList.remove('drag'); });
lib.addEventListener('drop', async (e) => { e.preventDefault(); lib.classList.remove('drag'); for (const f of e.dataTransfer.files) await doImport(f); });
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => e.preventDefault());

// 올린 문서는 바로 번역을 시작한다. 로그인 전이면 로그인 창을 띄우고, 로그인하면 이어서 시작한다
async function startTranslate(id) {
  if (!state.auth.loggedIn) { if (!pendingTranslate.includes(id)) pendingTranslate.push(id); toast('번역하려면 월코 포탈 계정으로 로그인해 주세요.'); if (!$('#loginDlg').open) openLogin(); return; }
  state.progress[id] = { state: 'running', done: 0, batches: 0 };
  if (state.current && state.current.id === id) renderProgress();
  toast('번역을 시작했어요. 다 끝나면 표지에 색이 들어와요.', 5000);
  await sb.translate.start(id);
}
$('#translateBtn').addEventListener('click', async () => {
  const p = state.current;
  const run = state.progress[p.id];
  if (run && (run.state === 'running' || run.state === 'waiting')) { await sb.translate.stop(p.id); return; }
  await startTranslate(p.id);
});
let previewTimer = null;
let listTimer = null;
sb.translate.onProgress(async (d) => {
  state.progress[d.id] = d;
  if (state.current && state.current.id === d.id) {
    state.current = await sb.projects.load(d.id);
    renderProgress();
    // 감수 중인 칸을 덮지 않도록, 입력 중이 아닐 때만 다시 그린다
    if (state.tab === 'review') {
      if (!(document.activeElement && document.activeElement.tagName === 'TEXTAREA')) renderReview();
      else {
        // 입력 중인 칸은 두고, 손대지 않은 다른 칸(빈 칸, 전체 다듬기로 바뀐 칸)에만 새 글을 채운다
        reviewStale = true;
        document.querySelectorAll('#review .row').forEach(row => {
          const ta = $('textarea', row);
          const b = blockById(row.dataset.id);
          if (ta === document.activeElement || !b || pending.has(b.id) || ta.value !== ta.defaultValue || (b.ko || '') === ta.value) return;
          ta.value = ta.defaultValue = b.ko || '';
          const st = $('.st', row); st.className = `st ${b.status}`; st.textContent = STATUS[b.status];
        });
      }
    }
    // 책자 탭이면 번역되는 대로 미리보기를 새로 그린다 (너무 잦지 않게)
    if (state.tab === 'booklet' && d.state === 'running') { clearTimeout(previewTimer); previewTimer = setTimeout(refreshPreview, 1500); }
    if (d.state === 'finished' && state.tab === 'booklet') { clearTimeout(previewTimer); refreshPreview(); }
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
  if (!confirm(`「${state.current.title}」 작업을 지울까요? 되돌릴 수 없어요.`)) return;
  await sb.projects.remove(state.current.id);
  showLibrary();
});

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
  if (state.auth.loggedIn) { if (confirm('로그아웃할까요?')) { await sb.auth.logout(); state.auth.loggedIn = false; renderAuth(); } return; }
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
  const ids = pendingTranslate; pendingTranslate = [];
  for (const id of ids) await startTranslate(id);
  if (ids.length && !state.current) refreshList();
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

// ── 업데이트 (누를 때마다 NAS 확인 → 새 버전이면 받아서 설치 창 열기) ─────────
let updateBusy = false;
$('#updateBtn').addEventListener('click', async () => {
  if (updateBusy) return;
  const btn = $('#updateBtn');
  updateBusy = true; btn.disabled = true; btn.textContent = '확인 중…';
  try {
    let r = await sb.update.check();
    // NAS 폴더를 아직 모르거나 찾지 못하면 한 번 골라 둔다
    if ((r.state === 'unset' || r.state === 'offline') && confirm(r.state === 'unset' ? 'NAS 의 「월코 소스북 설치파일」 폴더를 한 번만 골라 주세요.\n(wolko › Media & Resources › Translations 안에 있어요)' : 'NAS 폴더를 찾지 못했어요. NAS 가 연결돼 있는지 확인하고, 폴더를 다시 골라 주세요.')) {
      const f = await sb.update.pickFolder();
      if (f.ok) r = await sb.update.check();
    }
    if (r.state === 'latest') toast(`최신 버전이에요 (${r.current}).`);
    else if (r.state === 'unset') toast('업데이트 폴더를 고르지 않았어요.');
    else if (r.state === 'offline') toast('NAS 폴더를 열지 못했어요. NAS 연결을 확인해 주세요.', 5000);
    else if (r.state === 'error') toast('업데이트 정보를 읽지 못했어요.', 5000);
    else if (r.state === 'available' && confirm(`새 버전 ${r.version} 이(가) 있어요 (지금 ${r.current}). 받아서 설치할까요?\n설치가 끝나면 프로그램이 저절로 다시 열려요. 작업 내용은 그대로 남아요.`)) {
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
  await refreshList();
})();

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
function fitPreview() {
  const fr = $('#preview');
  const doc = fr.contentDocument;
  if (!doc || !doc.body) return;
  doc.documentElement.style.zoom = '';
  const page = doc.body.getBoundingClientRect().width;
  if (!page) return;
  const fit = Math.max(0.5, Math.min(1.8, (fr.clientWidth - 40) / page));
  const z = Math.max(0.4, Math.min(3, fit * userZoom));
  doc.documentElement.style.zoom = String(Math.round(z * 1000) / 1000);
  $('#zoomPct').textContent = `${Math.round(userZoom * 100)}%`;
}
// 확대: 1 = 칸 너비에 맞춤. 원문 글자도 같은 비율로 키운다
let userZoom = Number(localStorage.getItem('sb.zoom')) || 1;
function setZoom(z) {
  userZoom = Math.round(Math.max(0.6, Math.min(2.5, z)) * 10) / 10;
  localStorage.setItem('sb.zoom', String(userZoom));
  $('#project').style.setProperty('--read-scale', String(userZoom));
  fitPreview();
}
$('#zoomIn').addEventListener('click', () => setZoom(userZoom + 0.1));
$('#zoomOut').addEventListener('click', () => setZoom(userZoom - 0.1));
$('#zoomFit').addEventListener('click', () => setZoom(1));
// Ctrl/⌘ + 휠, Ctrl/⌘ + = / - / 0 으로도 확대
document.addEventListener('keydown', (e) => {
  if ($('#project').hidden || !(e.ctrlKey || e.metaKey)) return;
  if (e.key === '=' || e.key === '+') { e.preventDefault(); setZoom(userZoom + 0.1); }
  else if (e.key === '-') { e.preventDefault(); setZoom(userZoom - 0.1); }
  else if (e.key === '0') { e.preventDefault(); setZoom(1); }
});
$('#project').style.setProperty('--read-scale', String(userZoom));
$('#project').addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(userZoom + (e.deltaY < 0 ? 0.1 : -0.1)); } }, { passive: false });
new ResizeObserver(() => fitPreview()).observe($('#preview'));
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
    const acts = c.state === 'open' ? `<button class="btn sm ghost dismiss">버리기</button><button class="btn sm primary ask" ${busy ? 'disabled' : ''}>${busy ? 'Claude가 고치는 중…' : 'Claude에게 맡기기'}</button>`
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
  if (e.target.matches('.apply')) return afterMemoChange(await sb.comments.apply(id, blockId, commentId, $('.proposal', li).innerText.trim()));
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
