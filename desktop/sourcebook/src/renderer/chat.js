'use strict';
/* WOLKO Publisher — 오른쪽 「Claude 대화」 (app.js 뒤에 읽는다. app.js 의 state·fv·edv·sb 등을 같이 쓴다)
 *
 * 보낼 때마다 지금 화면(책장 / 번역 책 / 두 판 / 완성본)을 묶어 함께 보낸다. 그 안의 고칠 수 있는 글에는 짧은 id 를 붙이고,
 * Claude 가 <edit id="…">고친 글</edit> 로 답하면 카드로 보여 준다. 사람이 「적용」을 눌러야 책에 들어가고(이미 있는 저장 길을 쓴다),
 * 「되돌리기」는 적용한 뒤 그 글이 다른 곳에서 또 바뀌지 않았을 때만 한다.
 * 책을 연 화면에서는 지금 디자인도 <design-now> 로 보내고, Claude 가 <design>{…}</design> 로 새 디자인을 내면
 * 작은 표지와 함께 카드로 보여 준다. 「적용」은 디자인 만들기와 같은 길(booklet.theme = 'd-chat-…', booklet.design)로 입힌다.
 */
(() => {
  const WC = window.WolkoChat;
  if (!WC || !sb.chat) return;
  const chat = { open: false, busy: false, reqId: null, messages: [], raf: 0 };
  const panel = $('#chat');
  const log = $('#chatLog');
  const input = $('#chatInput');

  // ── 지금 화면 묶기 ─────────────────────────────────────
  const view = () => (!$('#finView').hidden ? 'fin' : (!$('#project').hidden && state.current) ? (isEdTab() ? 'ed' : 'book') : 'lib');
  const TAB_NAME = { booklet: '책자', review: '번역문 고치기', notes: '번역 메모·기록', outline: '정리된 구조' };
  function whereNow() {
    const v = view();
    if (v === 'lib') return '책장';
    if (v === 'book') return `${bookTitleOf(state.current)} · ${TAB_NAME[state.tab] || '책자'}`;
    if (v === 'ed') {
      const kind = edKind();
      const book = (ED_BOOKS[kind].find(b => b[0] === edv.book[kind]) || [])[1] || '';
      return `${bookTitleOf(state.current)} · ${ED_LABEL[kind]}${book ? ` ${book}` : ''}`;
    }
    const l = fv.ms && fv.ms.lessons[fv.lesson];
    return `${$('#fvTitle').textContent} · 완성본${fv.ed ? ` ${edName(fv.ed)}` : ''}${l && !isTextMs() ? ` · ${l.no}과` : ''}`;
  }
  const frameText = (fr, max = 30000) => { try { return (fr.contentDocument.body.innerText || '').replace(/\n{3,}/g, '\n\n').slice(0, max); } catch { return ''; } };

  /** 책의 지금 디자인을 Claude 가 읽을 글로 (디자인 값이 없으면 기본 테마 이름) */
  function designNow(p) {
    const bk = (p && p.booklet) || {};
    const d = bookDesignOf(bk);
    if (d) {
      return JSON.stringify({ name: d.name, colors: { main: d.colors.main, accent: d.colors.accent, ink: d.colors.ink }, cover: d.cover, type: { title: d.type.title }, heading: d.heading, box: d.box, corner: d.corner });
    }
    const t = THEME_NAME[bk.theme] ? bk.theme : 'wave';
    return `기본 테마 「${THEME_NAME[t]}」 (디자인 값 없음 — 새 디자인을 내면 이 테마 대신 입혀져요)`;
  }

  function libScreen() {
    const list = (state.projects || []).map(p => `- ${p.bookTitle || p.title}${p.stage === 'finished' ? ' (완성본)' : ''}`).join('\n');
    return { where: '책장', note: '책을 열면 그 책의 글을 함께 볼 수 있어요.', extra: list ? `책장의 책:\n${list}` : '' };
  }
  function bookScreen() {
    const p = state.current;
    const flat = [];
    p.sections.forEach(s => s.blocks.forEach(b => flat.push({ s, b })));
    const sel = memo.blockId ? flat.findIndex(x => x.b.id === memo.blockId) : -1;
    const items = flat.map(({ s, b }, i) => {
      const label = `${TYPES[b.type] || '본문'}${s.title ? ` · ${s.title}` : ''}${b.status === 'approved' ? ' · 감수 완료' : ''}`;
      return { id: WC.ID_RE.test(`b.${b.id}`) ? `b.${b.id}` : `p${i + 1}`, label, text: b.ko || '', source: b.src || '', pri: sel >= 0 ? Math.abs(i - sel) : i, target: { kind: 'block', bookId: p.id, blockId: b.id, base: b.ko || '', label } };
    });
    const bk = p.booklet || {};
    const extra = [bk.title && `책 제목: ${bk.title}`, bk.subtitle && `부제: ${bk.subtitle}`, p.instruction && `책 전체 지시: ${p.instruction}`].filter(Boolean).join('\n');
    return {
      where: `번역 책 · ${TAB_NAME[state.tab] || '책자'} 탭`, book: bookTitleOf(p), selected: sel >= 0 ? items[sel].id : '', items, extra,
      design: designNow(p), designBook: p.id,
      note: '영어 원문을 번역한 책이에요. 아래 글은 문단마다 원문과 지금 한국어 번역이에요.',
    };
  }
  function edScreen() {
    const p = state.current;
    const kind = edKind();
    const ed = edOf(p, kind);
    const base = { where: whereNow(), book: bookTitleOf(p), design: designNow(p), designBook: p.id };
    if (!ed || !ed.units || !ed.units.length) return { ...base, note: `${ED_LABEL[kind]}은 아직 엮지 않았어요.` };
    const doc = $('#edPreview').contentDocument;
    const seen = new Set();
    const items = [];
    const s = edv.sel && edv.sel.kind === kind ? edv.sel : null;
    let selected = '';
    (doc ? [...doc.querySelectorAll('[data-e]')] : []).forEach((el) => {
      const key = el.dataset.e;
      if (seen.has(key)) return;
      seen.add(key);
      const cut = key.indexOf('|');
      const index = Number(key.slice(0, cut));
      const path = key.slice(cut + 1);
      const u = ed.units[index];
      const text = u && u.body ? getAt(u.body, path) : undefined;
      if (typeof text !== 'string') return;
      // 판·책·세션·경로로 만든 id (화면이 바뀌어도 같은 글이면 같은 id). 길면 차례 번호로
      const stable = `${kind[0]}${(edv.book[kind] || '')[0] || ''}${index + 1}.${path}`;
      const id = WC.ID_RE.test(stable) ? stable : `e${items.length + 1}`;
      const mine = s && s.index === index && s.path === path;
      if (mine) selected = id;
      const label = el.dataset.l || `${UNIT_WORD[kind]} ${index + 1}`;
      items.push({ id, label, text, pri: mine ? -1 : (s ? Math.abs(index - s.index) * 1000 : index * 1000) + items.length, target: { kind: 'ed', bookId: p.id, edKind: kind, plannedAt: ed.plannedAt, index, path, base: text, label } });
    });
    return { ...base, selected, items, note: '번역한 책을 두 판으로 엮은 책이에요. [[낱말]] 은 빈칸(강사·교사용에는 정답으로 찍힘)이에요.' };
  }
  function fvScreen() {
    const book = $('#fvTitle').textContent;
    const FIXED = ' 완성본의 디자인은 NAS 원고 틀이 정해서 여기서는 바꿀 수 없어요.';
    // 원고가 없는 완성본: 글은 못 고치지만 PDF 의 색은 디자인 색으로 바꿀 수 있다 (lib/pdfrecolor.js)
    if (!fv.ms) {
      const pdfDesign = !!(fv.project && W && FD && fvPdfItems().length);
      const pdes = pdfDesign ? { design: designNow(fv.project), designBook: fv.id } : {};
      const PNOTE = pdfDesign ? ' 새 디자인을 입히면 다 짠 PDF 의 글·쪽·사진은 그대로이고 그림과 글자의 색(주색·강조색·글자색)만 바뀌어요.' : FIXED;
      return { where: '완성본', book, ...pdes, note: `${fv.note || '이 책은 원고가 없어 다 짠 PDF 로만 볼 수 있어요. 글은 여기서 고칠 수 없어요.'}${PNOTE}` };
    }
    // 원고가 있으면 디자인 만들기와 같은 길로 디자인 색을 입힐 수 있다 (lib/findesign.js — 쪽 짜임·글꼴은 원래 틀 그대로)
    const canDesign = !!(fv.project && W && FD);
    const des = canDesign ? { design: designNow(fv.project), designBook: fv.id } : {};
    const NOTE = canDesign ? ' 완성본에 새 디자인을 입히면 원래 틀의 쪽 짜임·표지 모양·글꼴은 그대로이고 색(주색·강조색·글자색)만 바뀌어요.' : FIXED;
    if (isTextMs()) {
      const u = fv.sel && fv.sel.unit;
      const items = u ? [{ id: 'u1', label: `원고 ${u.f} ${u.line}째 줄`, text: u.t, pri: -1, target: { kind: 'fvu', bookId: fv.id, key: `${u.f}:${u.s}`, base: u.t, label: `원고 ${u.f} ${u.line}째 줄` } }] : [];
      return {
        where: whereNow(), book, items, selected: u ? 'u1' : '', extra: frameText($('#fvPreview')), ...des,
        note: `다 짠 완성본 책자예요. 고칠 수 있는 글은 미리보기에서 누른 한 토막뿐이에요${u ? '' : '(지금은 누른 글이 없어요)'}. 다른 글을 고치려면 미리보기에서 그 글을 눌러 달라고 하세요.${NOTE}`,
      };
    }
    const items = [];
    let selected = '';
    const s = fv.sel;
    fv.ms.lessons.forEach((l, i) => l.fields.forEach((f, fi) => {
      if (!['text', 'texts', 'pairs'].includes(f.kind)) return;
      const add = (text, j, k, tail) => {
        if (typeof text !== 'string') return;
        const id = `L${i + 1}.${fi + 1}${j != null ? `.${j + 1}` : ''}${k != null ? `.${k + 1}` : ''}`;
        const mine = s && s.index === i && s.fi === fi && (s.j ?? null) === (j ?? null) && (s.k ?? null) === (k ?? null);
        if (mine) selected = id;
        const label = `${l.no}과 · ${f.group} · ${f.label}${tail}`;
        const near = fv.lesson >= 0 ? Math.abs(i - fv.lesson) : i;
        items.push({ id, label, text, pri: mine ? -1 : near * 1000 + fi, target: { kind: 'fv', bookId: fv.id, lesson: i, fi, j, k, base: text, label } });
      };
      if (f.kind === 'text') add(f.value, null, null, '');
      else if (f.kind === 'texts') f.value.forEach((v, j) => add(v, j, null, ` ${j + 1}번`));
      else f.value.forEach((v, j) => [0, 1].forEach(k => add(v[k], j, k, ` ${j + 1}번 ${(f.hint || [])[k] || (k ? '뒤' : '앞')}`)));
    }));
    const list = fv.ms.lessons.map(l => `- ${l.no}과 ${l.title}${l.unit ? ` (${l.unit})` : ''}`).join('\n');
    return { where: whereNow(), book, selected, items, extra: `과 목록:\n${list}`, ...des, note: `다 짠 완성본 책자의 원고예요. 원고 칸을 고치면 같은 디자인으로 다시 짜요. {낱말} 은 빈칸 정답 표기예요.${NOTE}` };
  }
  function screenNow() {
    const v = view();
    try {
      if (v === 'fin') return fvScreen();
      if (v === 'ed') return edScreen();
      if (v === 'book') return bookScreen();
    } catch (e) { console.error(e); }
    return libScreen();
  }

  // ── 고친 안 넣기 · 되돌리기 (이미 있는 저장 길로) ─────────────────
  const fvEl = (t) => document.querySelector(`#finView .fv-form :is(textarea,input)[data-fi="${t.fi}"]${t.j != null ? `[data-j="${t.j}"]` : ':not([data-j])'}${t.k != null ? `[data-k="${t.k}"]` : ''}`);
  const CHANGED = '그사이 이 글이 바뀌어서 넣지 않았어요. 지금 글로 다시 물어봐 주세요.';
  async function fvPut(el, from, to) {
    if (el.value !== from) return { ok: false, error: CHANGED };
    el.value = to;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await fvFlush();
    const box = el.isConnected ? el.closest('.ms-field') : null;
    const err = box && box.querySelector('.ms-err');
    if (err && !err.hidden && err.textContent) return { ok: false, error: err.textContent };
    return { ok: true };
  }
  /** from(지금 글이어야 함) → to. 되돌리기는 from/to 를 바꿔 부른다. block 은 at 을 돌려받고 되돌릴 때 at 으로 */
  async function put(t, from, to, undoAt) {
    if (t.kind === 'block') {
      const r = undoAt ? await sb.chat.undoBlock(t.bookId, t.blockId, undoAt) : await sb.chat.setBlock(t.bookId, t.blockId, to, from);
      const o = r.chat || {};
      delete r.chat;
      if (state.current && state.current.id === t.bookId) showFresh(r);
      if (o.missing) return { ok: false, error: '그 문단을 찾지 못했어요.' };
      if (o.conflict || o.refused) return { ok: false, error: undoAt ? '넣은 뒤 이 문단이 또 바뀌어서 되돌리지 않았어요. 번역문 고치기 탭에서 직접 고쳐 주세요.' : CHANGED };
      return { ok: true, at: o.same ? null : o.at };
    }
    if (t.kind === 'ed') {
      if (state.current && state.current.id === t.bookId) await flushEdPart();
      const r = await sb.editions.edit({ id: t.bookId, kind: t.edKind, plannedAt: t.plannedAt, index: t.index, path: t.path, text: to, base: from });
      const o = r.edit || {};
      delete r.edit;
      if (state.current && state.current.id === t.bookId) {
        state.current = r; renderProgress();
        if (isEdTab()) { renderEdition({ preview: false }); scheduleEdPreview(200); }
      }
      if (o.missing) return { ok: false, error: '그 글을 찾지 못했어요. 그사이 다시 엮었을 수 있어요.' };
      if (o.conflict) return { ok: false, error: CHANGED };
      const s = edv.sel;
      if (s && s.kind === t.edKind && s.index === t.index && s.path === t.path) { s.base = to; $('#edPartText').value = to; }
      return { ok: true };
    }
    if ($('#finView').hidden || fv.id !== t.bookId) return { ok: false, error: '그 책의 완성본 화면을 다시 연 뒤 눌러 주세요.' };
    if (t.kind === 'fv') {
      await fvFlush();
      if (fv.lesson !== t.lesson) await pickFvLesson(t.lesson, true);
      const el = fvEl(t);
      if (!el) return { ok: false, error: '그 칸을 찾지 못했어요.' };
      return fvPut(el, from, to);
    }
    if (t.kind === 'fvu') {
      const u = fv.sel && fv.sel.unit;
      const el = $('#fvField textarea[data-unit]');
      if (!u || `${u.f}:${u.s}` !== t.key || !el) return { ok: false, error: '미리보기에서 그 글을 다시 누른 뒤 눌러 주세요.' };
      return fvPut(el, from, to);
    }
    return { ok: false, error: '넣을 수 없는 글이에요.' };
  }

  // ── 디자인 입히기 · 되돌리기 (디자인 만들기와 같은 저장 길) ─────────────
  /** 그 책이 지금 열려 있으면 그 책 (번역 책·두 판은 state.current, 완성본은 fv.project) */
  const openBook = (bookId) => (state.current && state.current.id === bookId && !$('#project').hidden ? state.current
    : (!$('#finView').hidden && fv.id === bookId && fv.project ? fv.project : null));
  async function setBookDesign(bookId, booklet) {
    if (state.current && state.current.id === bookId) { await patch({ booklet }, bookId); return; }
    const r = await sb.projects.patch({ id: bookId, booklet });
    delete r.conflicts;
    if (fv.id === bookId) fv.project = r;
  }
  function refreshAfterDesign(bookId) {
    if (state.current && state.current.id === bookId && !$('#project').hidden) {
      if (isEdTab()) scheduleEdPreview(100);
      else if (state.tab === 'booklet') renderBooklet();
    }
    if (!$('#finView').hidden && fv.id === bookId) {
      renderFvDesign();
      if (fv.ms) refreshFvPreview();
      else if (fv.pdfPath) showFvPdf(fv.pdfPath); // 원고 없는 책은 PDF 를 새 디자인 색으로 다시
    }
    refreshList();
  }
  async function applyDesign(t, spec) {
    const p = openBook(t.bookId);
    if (!p) return { ok: false, error: '그 책을 연 화면에서 눌러 주세요.' };
    const bk = p.booklet || {};
    const prev = W.isDesignTheme(bk.theme) && bk.design ? { theme: bk.theme, design: bk.design } : { theme: THEME_NAME[bk.theme] ? bk.theme : 'wave' };
    const d = W.normalizeDesign({ ...spec, id: `chat-${Date.now().toString(36)}` });
    const key = W.themeKey(d.id);
    await setBookDesign(t.bookId, { theme: key, design: d });
    refreshAfterDesign(t.bookId);
    return { ok: true, key, prev, name: d.name };
  }
  async function undoDesign(t, c) {
    const p = openBook(t.bookId);
    if (!p) return { ok: false, error: '그 책을 연 화면에서 눌러 주세요.' };
    if (!p.booklet || p.booklet.theme !== c.key) return { ok: false, error: '입힌 뒤 디자인이 또 바뀌어서 되돌리지 않았어요.' };
    await setBookDesign(t.bookId, c.prev.design ? { theme: c.prev.theme, design: c.prev.design } : { theme: c.prev.theme });
    refreshAfterDesign(t.bookId);
    return { ok: true };
  }

  // ── 그리기 ─────────────────────────────────────────
  const EMPTY = `<div class="chat-empty"><p><b>Claude와 바로 이야기해요.</b> 지금 보고 있는 책·과를 Claude가 함께 봐요.</p>
    <p class="muted small">예: 「이 과 토의 질문을 중고등부 눈높이로 바꿔 줘」, 「3과 핵심 구절 설명을 더 짧게」, 「표지를 더 밝고 따뜻한 색으로」</p>
    <p class="muted small">글이나 책 디자인을 바꿔 달라고 하면 고친 안을 카드로 보여 줘요. 「적용」을 눌러야 책에 들어가고, 「되돌리기」로 되돌릴 수 있어요.</p></div>`;
  function cardHtml(m, mi, seg, k) {
    const t = m.targets && m.targets[seg.id];
    const c = (m.cards && m.cards[k]) || {};
    const text = c.text != null ? c.text : seg.text;
    // 답을 받는 동안에는 카드를 손대지 못하게 (조각마다 다시 그린다). 닫히지 않은 안(멈춤·끊김)은 넣을 수 없다
    const writing = m.pending;
    const cut = !seg.done && !m.pending;
    const label = t ? t.label : `${seg.id} (지금 화면에 없는 글)`;
    let acts = '';
    if (writing) acts = `<span class="ce-msg muted small">${seg.done ? '답이 끝나면 넣을 수 있어요' : '고친 안을 쓰는 중…'}</span>`;
    else if (cut) acts = '<span class="ce-msg small">답이 끊겨 고친 안이 덜 왔어요. 넣지 않아요.</span><button type="button" class="btn sm ghost ce-copy">복사</button>';
    else if (!t) acts = '<span class="ce-msg small">이 글은 보낼 때 화면에 없어서 넣을 수 없어요. 복사해서 직접 넣어 주세요.</span><button type="button" class="btn sm ghost ce-copy">복사</button>';
    else if (c.state === 'applied') acts = `<span class="ce-msg ok small">적용했어요</span>${c.undoable ? '<button type="button" class="btn sm ghost ce-undo">되돌리기</button>' : ''}`;
    else acts = `${c.error ? `<span class="ce-msg err small">${esc(c.error)}</span>` : c.state === 'undone' ? '<span class="ce-msg muted small">되돌렸어요</span>' : ''}<button type="button" class="btn sm ghost ce-copy">복사</button><button type="button" class="btn sm primary ce-apply"${c.busy ? ' disabled' : ''}>${c.busy ? '넣는 중…' : '적용'}</button>`;
    const editable = !writing && !cut && t && c.state !== 'applied' && !c.busy;
    return `<div class="chat-edit${c.state === 'applied' ? ' done' : ''}" data-m="${mi}" data-k="${k}">
      <div class="ce-label">${esc(label)}</div>
      ${t && t.base ? `<details class="ce-before"><summary>지금 글 보기</summary><div>${esc(t.base)}</div></details>` : ''}
      <div class="ce-text"${editable ? ' contenteditable="plaintext-only" spellcheck="false"' : ''}>${esc(text)}</div>
      <div class="ce-acts">${acts}</div></div>`;
  }
  /** 새 디자인 카드: 작은 표지·이름·설명·색, 「적용」「되돌리기」 */
  function designCardHtml(m, mi, seg, k) {
    const c = (m.dcards && m.dcards[k]) || {};
    const t = m.designTarget;
    const wrap = (inner, cls = '') => `<div class="chat-edit chat-design${cls}" data-m="${mi}" data-k="${k}">${inner}</div>`;
    if (!seg.done) return wrap(`<div class="ce-label">새 디자인</div><div class="ce-acts"><span class="ce-msg small${m.pending ? ' muted' : ''}">${m.pending ? '디자인을 짜는 중…' : '답이 끊겨 디자인이 덜 왔어요. 다시 물어봐 주세요.'}</span></div>`);
    const d = seg.spec && W ? W.normalizeDesign(seg.spec) : null;
    if (!d) return wrap('<div class="ce-label">새 디자인</div><div class="ce-acts"><span class="ce-msg small">디자인 값을 읽지 못했어요. 다시 물어봐 주세요.</span></div>');
    const p = t && openBook(t.bookId);
    const title = p ? bookTitleOf(p) : (t && t.title) || d.name;
    const sw = ['main', 'accent', 'ink'].map(n => `<i style="background:${d.colors[n]}" title="${n === 'main' ? '주색' : n === 'accent' ? '강조색' : '글자색'} ${d.colors[n]}"></i>`).join('');
    let acts = '';
    if (m.pending) acts = '<span class="ce-msg muted small">답이 끝나면 입힐 수 있어요</span>';
    else if (!t) acts = '<span class="ce-msg small">책을 연 화면에서 물어본 디자인만 입힐 수 있어요.</span>';
    else if (c.state === 'applied') acts = `<span class="ce-msg ok small">입혔어요</span><button type="button" class="btn sm ghost cd-undo"${c.busy ? ' disabled' : ''}>되돌리기</button>`;
    else acts = `${c.error ? `<span class="ce-msg err small">${esc(c.error)}</span>` : c.state === 'undone' ? '<span class="ce-msg muted small">되돌렸어요</span>' : ''}<button type="button" class="btn sm primary cd-apply"${c.busy ? ' disabled' : ''}>${c.busy ? '입히는 중…' : '적용'}</button>`;
    return wrap(`<div class="cd-row">${miniCoverHtml(d, { title })}<div class="cd-info"><div class="ce-label">새 디자인 · ${esc(d.name)}</div>
      <div class="muted small">${esc(W.describe(d))}</div>${d.mood ? `<div class="small">${esc(d.mood)}</div>` : ''}<div class="cd-sw">${sw}</div></div></div>
      <div class="ce-acts">${acts}</div>`, c.state === 'applied' ? ' done' : '');
  }
  function msgHtml(m, mi) {
    if (m.role === 'user') return `<div class="chat-msg user" data-m="${mi}"><div class="bubble">${WC.inline(esc(m.content))}</div>${m.where ? `<div class="where muted small">${esc(m.where)}</div>` : ''}</div>`;
    let k = -1;
    let dk = -1;
    const body = WC.parseReply(m.content).map(seg => (seg.type === 'edit' ? cardHtml(m, mi, seg, ++k)
      : seg.type === 'design' ? designCardHtml(m, mi, seg, ++dk) : `<div class="txt">${WC.inline(esc(seg.text.trim()))}</div>`)).join('');
    const wait = m.pending && !m.content ? `<div class="chat-wait muted small">${m.thinking ? 'Claude가 생각하는 중…' : 'Claude에게 보내는 중…'}</div>` : '';
    const tail = m.error ? `<div class="chat-err small">${esc(m.error)}${m.retry ? ' <button type="button" class="btn sm ghost chat-retry">다시 보내기</button>' : ''}</div>` : m.note ? `<div class="muted small">${esc(m.note)}</div>` : '';
    return `<div class="chat-msg bot" data-m="${mi}">${body}${wait}${tail}</div>`;
  }
  function render() {
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
    log.innerHTML = chat.messages.length ? chat.messages.map(msgHtml).join('') : EMPTY;
    if (atEnd) log.scrollTop = log.scrollHeight;
    renderForm();
  }
  /** 답을 받는 동안에는 그 말만 다시 그린다 */
  function renderMsg(mi) {
    const el = log.querySelector(`.chat-msg[data-m="${mi}"]`);
    if (!el) { render(); return; }
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
    el.outerHTML = msgHtml(chat.messages[mi], mi);
    if (atEnd) log.scrollTop = log.scrollHeight;
  }
  function renderForm() {
    $('#chatSend').textContent = chat.busy ? '멈추기' : '보내기';
    $('#chatSend').classList.toggle('primary', !chat.busy);
    $('#chatNew').disabled = chat.busy || !chat.messages.length;
    $('#chatWhere').textContent = whereNow();
  }

  function setOpen(open) {
    chat.open = open;
    panel.hidden = !open;
    document.body.classList.toggle('chat-on', open);
    document.body.classList.toggle('chat-off', !open);
    $('#chatOpen').hidden = open;
    $('#chatOpen').setAttribute('aria-expanded', String(open));
    try { localStorage.setItem('sb.chat', open ? '1' : '0'); } catch { /* */ }
    if (open) { renderForm(); if (!log.innerHTML) render(); setTimeout(() => input.focus(), 0); }
  }
  $('#chatOpen').addEventListener('click', () => setOpen(true));
  $('#chatClose').addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'j' || e.key === 'J')) { e.preventDefault(); setOpen(!chat.open); }
  });
  $('#chatNew').addEventListener('click', () => {
    if (chat.busy) return;
    chat.messages = [];
    render();
    input.focus();
  });
  // 보는 화면이 바뀌면 머리에 적어 둔다 (열려 있을 때만, 가볍게)
  setInterval(() => { if (chat.open && !document.hidden) $('#chatWhere').textContent = whereNow(); }, 2000);

  // ── 보내기 ─────────────────────────────────────────
  sb.chat.onEvent((ev) => {
    if (!ev || ev.reqId !== chat.reqId) return;
    const mi = chat.messages.length - 1;
    const m = chat.messages[mi];
    if (!m || !m.pending) return;
    if (ev.type === 'text') m.content += ev.text;
    else if (ev.type === 'thinking') m.thinking = true;
    else if (ev.type === 'reset') { m.content = ''; m.cards = {}; m.dcards = {}; }
    else return;
    if (!chat.raf) chat.raf = requestAnimationFrame(() => { chat.raf = 0; renderMsg(chat.messages.length - 1); });
  });

  async function send(text) {
    if (chat.busy) return;
    if (!state.auth.loggedIn) { openLogin(); return; }
    const scr = screenNow();
    const built = WC.buildScreen(scr);
    const targets = {};
    for (const it of scr.items || []) if (built.ids.includes(it.id)) targets[it.id] = it.target;
    const history = WC.clipHistory([...chat.messages.map(x => ({ role: x.role, content: x.content })), { role: 'user', content: text }]);
    chat.messages.push({ role: 'user', content: text, where: scr.where || whereNow() });
    // 책을 연 화면에서 보냈으면 그 책에 디자인을 입힐 수 있다
    const designTarget = scr.design && scr.designBook ? { bookId: scr.designBook, title: scr.book || '' } : null;
    const m = { role: 'assistant', content: '', targets, cards: {}, dcards: {}, designTarget, pending: true };
    chat.messages.push(m);
    const reqId = `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    chat.reqId = reqId; chat.busy = true;
    log.setAttribute('aria-busy', 'true');
    render();
    log.scrollTop = log.scrollHeight;
    const r = await sb.chat.send(reqId, history, built.text).catch(e => ({ ok: false, error: errText(e) }));
    if (chat.raf) { cancelAnimationFrame(chat.raf); chat.raf = 0; }
    m.pending = false; chat.busy = false; chat.reqId = null;
    log.removeAttribute('aria-busy');
    if (!r.ok) {
      if (r.status === 401) { m.error = '로그인이 풀렸어요. 다시 로그인한 뒤 보내 주세요.'; openLogin(); }
      else if (r.status === -1) m.note = m.content ? '멈췄어요.' : '';
      else m.error = r.error || '보내지 못했어요.';
      m.retry = r.status !== -1;
      if (r.status === -1 && !m.content) chat.messages.splice(chat.messages.indexOf(m), 1);
    } else if (r.type === 'error') { m.error = r.error; m.retry = true; }
    else if (r.stop === 'refusal') { m.error = '이 요청에는 Claude가 답하지 않았어요. 말을 바꿔 다시 물어봐 주세요.'; m.content = ''; }
    else if (r.stop === 'max_tokens') m.note = '답이 길어 끝까지 받지 못했어요. 「이어서」라고 보내면 이어 써요.';
    render();
  }
  $('#chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (chat.busy) { sb.chat.stop(chat.reqId); return; }
    const text = input.value.trim();
    if (!text) return;
    if (!state.auth.loggedIn) { openLogin(); return; } // 쓴 말은 그대로 둔다
    input.value = '';
    send(text);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!chat.busy) $('#chatForm').requestSubmit(); }
  });

  // ── 카드 단추 ────────────────────────────────────────
  log.addEventListener('input', (e) => {
    const box = e.target.closest('.chat-edit');
    if (!box || !e.target.classList.contains('ce-text')) return;
    const m = chat.messages[Number(box.dataset.m)];
    const k = Number(box.dataset.k);
    m.cards[k] = { ...(m.cards[k] || {}), text: e.target.innerText.replace(/\n$/, '') };
  });
  log.addEventListener('click', async (e) => {
    if (e.target.closest('.chat-retry')) {
      if (chat.busy) return;
      // 실패한 답과 그 질문을 빼고 같은 말을 다시 보낸다
      const last = chat.messages[chat.messages.length - 1];
      const q = chat.messages[chat.messages.length - 2];
      if (!last || last.role !== 'assistant' || !q || q.role !== 'user') return;
      if (!state.auth.loggedIn) { openLogin(); return; } // 로그인 전엔 질문을 지우지 않는다
      chat.messages.splice(-2, 2);
      send(q.content);
      return;
    }
    const dbox = e.target.closest('.chat-design');
    if (dbox) { await designClick(e, dbox); return; }
    const box = e.target.closest('.chat-edit');
    if (!box) return;
    const mi = Number(box.dataset.m);
    const k = Number(box.dataset.k);
    const m = chat.messages[mi];
    const seg = WC.parseReply(m.content).filter(s => s.type === 'edit')[k];
    if (!seg) return;
    const c = m.cards[k] = m.cards[k] || {};
    const text = c.text != null ? c.text : seg.text;
    if (e.target.closest('.ce-copy')) {
      try { await navigator.clipboard.writeText(text); toast('복사했어요.'); } catch { toast('복사하지 못했어요.'); }
      return;
    }
    const t = m.targets[seg.id];
    if (!t || c.busy || m.pending || !seg.done) return;
    if (e.target.closest('.ce-apply')) {
      if (!text.trim()) { c.error = '빈 글은 넣을 수 없어요.'; renderMsg(mi); return; }
      // 같은 글을 앞 카드에서 이미 바꿨으면 그 글을 기준으로 (같은 답의 다른 카드, 앞 답의 카드)
      const from = t.now != null ? t.now : t.base;
      c.busy = true; c.error = ''; renderMsg(mi);
      const r = await put(t, from, text).catch(err => ({ ok: false, error: errText(err) }));
      c.busy = false;
      if (r.ok) { Object.assign(c, { state: 'applied', before: from, after: text, at: r.at || null, undoable: t.kind !== 'block' || !!r.at }); t.now = text; }
      else c.error = r.error;
      renderMsg(mi);
      return;
    }
    if (e.target.closest('.ce-undo') && c.state === 'applied') {
      c.busy = true; renderMsg(mi);
      const r = await put(t, c.after, c.before, t.kind === 'block' ? c.at : null).catch(err => ({ ok: false, error: errText(err) }));
      c.busy = false;
      if (r.ok) { c.state = 'undone'; c.error = ''; t.now = c.before; }
      else { toast(r.error, 7000); }
      renderMsg(mi);
    }
  });

  async function designClick(e, box) {
    const mi = Number(box.dataset.m);
    const k = Number(box.dataset.k);
    const m = chat.messages[mi];
    if (!m || m.pending) return;
    const seg = WC.parseReply(m.content).filter(s => s.type === 'design')[k];
    const t = m.designTarget;
    if (!seg || !seg.done || !seg.spec || !t) return;
    m.dcards = m.dcards || {};
    const c = m.dcards[k] = m.dcards[k] || {};
    if (c.busy) return;
    if (e.target.closest('.cd-apply') && c.state !== 'applied') {
      c.busy = true; c.error = ''; renderMsg(mi);
      const r = await applyDesign(t, seg.spec).catch(err => ({ ok: false, error: errText(err) }));
      c.busy = false;
      if (r.ok) {
        Object.assign(c, { state: 'applied', key: r.key, prev: r.prev });
        toast(`「${r.name}」 디자인을 입혔어요. 책자 PDF와 두 판 책에도 이 디자인이 들어가요.`, 5000);
      } else c.error = r.error;
      renderMsg(mi);
      return;
    }
    if (e.target.closest('.cd-undo') && c.state === 'applied') {
      c.busy = true; renderMsg(mi);
      const r = await undoDesign(t, c).catch(err => ({ ok: false, error: errText(err) }));
      c.busy = false;
      if (r.ok) { c.state = 'undone'; c.error = ''; } else toast(r.error, 7000);
      renderMsg(mi);
    }
  }

  let saved = '0';
  try { saved = localStorage.getItem('sb.chat') || '0'; } catch { /* */ }
  render();
  setOpen(saved === '1');
})();
