/*
 * 불렛포인트 웹 편집 화면 (/portal/bulletpoint).
 * 문서(곡·예배 순서)는 앱과 같은 동기화 창구(/api/bulletpoint/changes · push)로 받고 올린다.
 * 고치면 1.5초 뒤 저장하고, 겹치면(conflict) 예배 순서는 합치고 곡은 서버 판을 불러온다(내 판은 서버 기록에 남는다).
 * 규칙은 bulletpoint-core.js(앱에서 묶어 온 것)와 bulletpoint-model.js 에 있다. 송출은 맥 앱이 한다.
 */
(() => {
  'use strict';
  const C = window.BulletPointCore;
  const M = window.BulletPointModel;
  const tokenKey = 'wolko-hub-token';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const TEXT = {
    ko: {
      pageTitle: '불렛포인트', loading: '불러오는 중…', loginTitle: '포탈 로그인', loginHelp: '포탈 계정으로 로그인하면 불렛포인트의 곡과 예배 순서를 고칠 수 있어요.',
      email: '이메일', password: '비밀번호', loginBtn: '로그인하고 계속하기', loginFail: '로그인하지 못했어요. 이메일과 비밀번호를 확인해 주세요.', close: '닫기',
      tabServices: '예배 순서', tabSongs: '곡', saved: '저장됨', saving: '저장하는 중…', saveFail: '저장하지 못했어요. 곧 다시 시도해요.', saveRefused: '저장하지 못한 문서가 있어요. 내용을 조금 고치면 다시 올려요. (너무 긴 문서는 저장되지 않아요.)', changedUnder: '다른 사람이 방금 이 문서를 고쳐서 화면을 새로 불러왔어요. 한 번 더 고쳐 주세요.', changedUnderKept: '다른 사람이 방금 이 문서를 고쳐서 화면을 새로 불러왔어요. 방금 쓰신 글은 아래에 남겨 두었으니, 필요한 부분을 복사해 다시 넣어 주세요.', keptLabel: '방금 쓰신 글', offline: '연결되지 않았어요. 곧 다시 시도해요.',
      newService: '새 예배 순서', open: '열기', copy: '복사', preview: '미리 보기', noServices: '예배 순서가 없어요. "새 예배 순서"로 만들어 보세요.', items: (n) => `항목 ${n}개`,
      back: '목록으로', name: '이름', date: '날짜', up: '위로', down: '아래로', remove: '빼기', order: '섹션 순서', editSlides: '고치기',
      addSong: '곡 넣기', addSlides: '슬라이드 묶음 더하기', sermon: '설교', announce: '광고', worshipText: '찬양 모양 글', activity: '활동', copyLink: '미리 보기 링크 복사', linkCopied: '미리 보기 링크를 복사했어요. 포털에 로그인한 사람이 볼 수 있어요.',
      history: '지난 판 보기', orderHelp: '이 예배에서만 쓰는 순서예요. 섹션을 눌러 더하고, 화살표로 옮겨요.', orderDefault: '곡 기본 순서로', left: '앞으로', right: '뒤로',
      itemTitle: '묶음 이름', slideTitle: '제목', points: '요점 (한 줄에 하나)', verseRef: '성경 구절 (예: 요 3:16)', verseAdd: '구절 넣기', verseRemove: '구절 빼기', verseLoading: '구절을 찾는 중…',
      text: '글', linesKo: '한국어 줄', linesEn: '영어 줄', addSlide: '슬라이드 더하기', removeSlide: '이 슬라이드 빼기',
      search: '제목·가사·초성으로 찾기 (예: ㅈㅇㅎ)', newSong: '새 곡', edit: '고치기', hide: '숨기기', restore: '되살리기', showHidden: '숨긴 곡 보기', showLibrary: '보관함으로',
      noSongs: '곡이 없어요. "새 곡"으로 만들어 보세요.', noMatch: '찾는 곡이 없어요.', noHidden: '숨긴 곡이 없어요.', add: '넣기', pickSong: '넣을 곡 고르기',
      titleKo: '제목 (한국어)', titleEn: '제목 (영어)', lyrics: '가사', lyricsHelp: '섹션마다 "1절", "후렴" 같은 이름을 한 줄로 쓰고 그 아래에 가사를 적어요. 빈 줄로 섹션을 나눠요. 같은 섹션을 다시 부르려면 이름만 한 번 더 써요.',
      create: '만들기', cancel: '취소', newSongTitle: '새 곡 만들기',
      historyTitle: '지난 판', historyNone: '지난 판이 없어요.', replaced: '고치기 전의 판', conflict: '겹쳐서 저장되지 않은 판', current: '지금 판', restoreThis: '이 판으로 되살리기', restored: '되살렸어요. 새 판으로 저장돼요.',
      replacedNotice: (what, who) => `${what}: 다른 사람(${who})이 같은 때 고친 내용으로 바뀌었어요. 여기서 고친 내용은 지난 판에 남아 있어요.`,
      songWord: (t) => `곡 ‘${t}’`, serviceWord: (t) => `예배 순서 ‘${t}’`, missing: '이 예배 순서를 찾지 못했어요.', previewOnly: '읽기 전용 미리 보기', toEditor: '고치러 가기', untitled: '제목 없음',
    },
    en: {
      pageTitle: 'BulletPoint', loading: 'Loading…', loginTitle: 'Portal sign-in', loginHelp: 'Sign in with your portal account to edit BulletPoint songs and service orders.',
      email: 'Email', password: 'Password', loginBtn: 'Sign in and continue', loginFail: 'Could not sign in. Check your email and password.', close: 'Close',
      tabServices: 'Service orders', tabSongs: 'Songs', saved: 'Saved', saving: 'Saving…', saveFail: 'Could not save. Trying again soon.', saveRefused: 'One document could not be saved. Edit it and it will be sent again. (Very long documents cannot be saved.)', changedUnder: 'Someone else just changed this document, so the screen was reloaded. Please make your change again.', changedUnderKept: 'Someone else just changed this document, so the screen was reloaded. What you typed is kept below; copy what you need back in.', keptLabel: 'What you typed', offline: 'Not connected. Trying again soon.',
      newService: 'New service order', open: 'Open', copy: 'Copy', preview: 'Preview', noServices: 'No service orders yet. Make one with "New service order".', items: (n) => `${n} item${n === 1 ? '' : 's'}`,
      back: 'Back to list', name: 'Name', date: 'Date', up: 'Up', down: 'Down', remove: 'Remove', order: 'Section order', editSlides: 'Edit',
      addSong: 'Add a song', addSlides: 'Add slides', sermon: 'Sermon', announce: 'Announcement', worshipText: 'Lyrics-style text', activity: 'Activity', copyLink: 'Copy preview link', linkCopied: 'Preview link copied. Anyone signed in to the portal can view it.',
      history: 'Earlier versions', orderHelp: 'This order is used only in this service. Tap a section to add it; use the arrows to move.', orderDefault: 'Use the song default', left: 'Earlier', right: 'Later',
      itemTitle: 'Group name', slideTitle: 'Title', points: 'Points (one per line)', verseRef: 'Bible verse (e.g. John 3:16)', verseAdd: 'Insert verse', verseRemove: 'Remove verse', verseLoading: 'Looking up the verse…',
      text: 'Text', linesKo: 'Korean lines', linesEn: 'English lines', addSlide: 'Add a slide', removeSlide: 'Remove this slide',
      search: 'Search by title, lyrics or initials (e.g. ㅈㅇㅎ)', newSong: 'New song', edit: 'Edit', hide: 'Hide', restore: 'Restore', showHidden: 'Show hidden songs', showLibrary: 'Back to library',
      noSongs: 'No songs yet. Make one with "New song".', noMatch: 'No matching songs.', noHidden: 'No hidden songs.', add: 'Add', pickSong: 'Pick a song to add',
      titleKo: 'Title (Korean)', titleEn: 'Title (English)', lyrics: 'Lyrics', lyricsHelp: 'Write a section name such as "1절" or "후렴" on its own line, then the lyrics under it. Separate sections with a blank line. To repeat a section, write just its name again.',
      create: 'Create', cancel: 'Cancel', newSongTitle: 'New song',
      historyTitle: 'Earlier versions', historyNone: 'No earlier versions.', replaced: 'Version before an edit', conflict: 'Overlapping version that was not saved', current: 'Current version', restoreThis: 'Restore this version', restored: 'Restored. It is saved as a new version.',
      replacedNotice: (what, who) => `${what}: replaced by an edit someone else (${who}) made at the same time. Your edit is kept in earlier versions.`,
      songWord: (t) => `Song “${t}”`, serviceWord: (t) => `Service order “${t}”`, missing: 'This service order was not found.', previewOnly: 'Read-only preview', toEditor: 'Go to editor', untitled: 'Untitled',
    },
  };
  let lang = (() => { try { return localStorage.getItem('wolkoCarLang') === 'en' ? 'en' : 'ko'; } catch { return 'ko'; } })();
  const t = (k, ...a) => { const v = TEXT[lang][k]; return typeof v === 'function' ? v(...a) : v; };

  // ── 상태 ──
  const docs = new Map();           // 'kind:id' → { kind, id, seq, body, base, dirty, overrode }
  let cursor = 0;
  let saveTimer = null;
  let saving = false;
  let solo = false;
  let loadGen = 0;
  const view = { tab: 'services', serviceId: null, songId: null, openItem: null, openMode: null, showHidden: false, q: '', picking: false, newSong: false };
  const previewId = new URLSearchParams(location.search).get('view');

  const GROUP_EN = { pre: 'Before service', worship: 'Worship', activity: 'Activity', word: 'Message', announce: 'Announcements', post: 'After service' };
  // 모르는 묶음(새 앱 버전)은 이름 그대로 보여 빈 머리글이 생기지 않게
  const groupLabel = (g) => (lang === 'en' ? GROUP_EN[g] : C.GROUP_LABEL[g]) || String(g || '');
  const bodies = (kind) => [...docs.values()].filter((d) => d.kind === kind).map((d) => d.body);
  const songs = () => bodies('song');
  const services = () => bodies('service');
  const songTitle = (s) => s.title.ko || s.title.en || t('untitled');
  const headers = () => ({ Authorization: `Bearer ${sessionStorage.getItem(tokenKey) || ''}` });

  /** 글 칸을 고치는 중이면 화면을 다시 그리지 않는다(치던 글이 사라진다) */
  const typing = () => { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && $('bpView').contains(a); };
  let renderPending = false;
  /** 다른 사람의 수정이 들어왔을 때: 치는 중이면 미뤘다가 글 칸에서 나올 때 다시 그린다 */
  const renderSoon = () => { if (typing()) renderPending = true; else render(); };
  /** 화면에 그려 둔 판(열어 둔 예배 순서·곡의 updatedAt). 그 뒤 문서가 바뀌었으면 화면의 칸은 낡은 것이다 */
  const stamp = { service: null, song: null };
  const stampNow = () => { const a = getService(view.serviceId); const b = getSong(view.songId); stamp.service = a ? a.updatedAt : null; stamp.song = b ? b.updatedAt : null; };
  function stale(kept) {
    const a = getService(view.serviceId); const b = getSong(view.songId);
    if ((a ? a.updatedAt : null) === stamp.service && (b ? b.updatedAt : null) === stamp.song) return false;
    notice(t(kept ? 'changedUnderKept' : 'changedUnder'), kept);
    render();
    return true;
  }

  function setStatus(text) { $('bpStatus').textContent = text || ''; }
  /** 알림 줄. kept가 있으면 그 아래에 사용자가 치던 글을 읽기 전용 칸으로 남긴다(복사해서 다시 넣을 수 있게) */
  function notice(text, kept) {
    const n = $('bpNotice'); n.textContent = text || ''; n.hidden = !text;
    let box = $('bpKept');
    if (!kept) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement('textarea'); box.id = 'bpKept'; box.readOnly = true; box.className = 'bp-kept'; n.insertAdjacentElement('afterend', box); }
    box.setAttribute('aria-label', t('keptLabel'));
    box.value = kept;
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, { ...opts, headers: { ...headers(), ...(opts.headers || {}) } });
    if (res.status === 401) { showLogin(); throw new Error('unauthorized'); }
    return res;
  }

  // ── 받기 ──
  async function pull() {
    const gen = loadGen;
    for (;;) {
      const res = await api(`/api/bulletpoint/changes?since=${cursor}`);
      if (!res.ok) throw new Error('offline');
      const page = await res.json();
      if (gen !== loadGen) return 0;
      const n = M.applyRemote(docs, page.docs || []);
      cursor = page.next;
      if (!page.more) return n;
    }
  }

  // ── 고치기와 저장 ──
  function edit(kind, body) {
    const key = M.keyOf(kind, body.id);
    const have = docs.get(key);
    docs.set(key, have ? { ...have, body, dirty: true } : { kind, id: body.id, seq: null, body, base: null, dirty: true });
    if (kind === 'service' && body.id === view.serviceId) stamp.service = body.updatedAt;
    if (kind === 'song' && body.id === view.songId) stamp.song = body.updatedAt;
    setStatus(t('saving'));
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 1500);
  }

  async function save() {
    if (saving) { clearTimeout(saveTimer); saveTimer = setTimeout(save, 500); return; }
    // 서버가 거절한 판(refused)은 고쳐질 때까지 다시 보내지 않는다. 묶음이 거절되면 하나씩 보내 어느 문서인지 가린다
    const pending = [...docs.values()].filter((d) => d.dirty && d.refused !== d.body);
    const dirty = pending.slice(0, solo ? 1 : 20);
    if (!dirty.length) { setStatus([...docs.values()].some((d) => d.dirty) ? t('saveRefused') : t('saved')); return; }
    saving = true;
    const sent = dirty.map((d) => ({ key: M.keyOf(d.kind, d.id), body: d.body }));
    try {
      const res = await api('/api/bulletpoint/push', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schema: 1, docs: dirty.map((d) => ({ kind: d.kind, id: d.id, baseSeq: d.seq, ...(d.overrode != null ? { overrode: d.overrode } : {}), updatedAt: d.body.updatedAt, deleted: false, body: d.body })) }),
      });
      if (res.status === 403) { saving = false; setStatus(t('saveRefused')); return; }
      if (res.status === 400) {
        saving = false;
        if (dirty.length > 1) solo = true;
        else { const d = dirty[0]; const k = M.keyOf(d.kind, d.id); const cur = docs.get(k); if (cur) docs.set(k, { ...cur, refused: d.body }); }
        save();
        return;
      }
      if (!res.ok) throw new Error('save');
      const { results } = await res.json();
      const notices = [];
      let redraw = false;
      for (const r of results) {
        const key = M.keyOf(r.kind, r.id);
        const d = docs.get(key);
        const was = sent.find((s) => s.key === key);
        if (!d || !was) continue;
        if (r.result === 'saved') {
          // 보내는 사이 또 고쳤으면 아직 저장할 것이 남았다
          docs.set(key, { ...d, seq: r.seq, base: was.body, overrode: null, dirty: d.body !== was.body });
        } else {
          const theirs = r.doc;
          const c = M.resolveConflict(r.kind, d.base, theirs.body, d.body);
          if (c.droppedLocal) {
            const who = theirs.updatedByName || theirs.updatedBy || '?';
            notices.push(t('replacedNotice', r.kind === 'song' ? t('songWord', songTitle(theirs.body)) : t('serviceWord', theirs.body.name), who));
          }
          const open = (r.kind === 'service' && r.id === view.serviceId) || (r.kind === 'song' && r.id === view.songId);
          if (c.take === 'theirs') { docs.set(key, { ...d, seq: theirs.seq, body: theirs.body, base: theirs.body, overrode: null, dirty: false }); if (open) redraw = true; }
          else {
            const next = C.touch(c.body);
            docs.set(key, { ...d, seq: theirs.seq, body: next, base: theirs.body, overrode: c.droppedTheirs ? theirs.seq : null, dirty: true });
            // 내 판이 그대로 이겼으면 화면은 그대로 맞다(판 표시만 따라간다). 합쳤으면 화면을 새로 그린다
            if (open && c.take === 'local') stamp[r.kind] = next.updatedAt; else if (open) redraw = true;
          }
        }
      }
      if (notices.length) notice(notices.join('\n'));
      if (notices.length || redraw) renderSoon();
      saving = false;
      if ([...docs.values()].some((d) => d.dirty && d.refused !== d.body)) save();
      else { solo = false; setStatus([...docs.values()].some((d) => d.dirty) ? t('saveRefused') : t('saved')); }
    } catch (e) {
      saving = false;
      if (e.message === 'unauthorized') return;
      setStatus(t('saveFail'));
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, 10000);
    }
  }

  const getService = (id) => docs.get(M.keyOf('service', id))?.body;
  const getSong = (id) => docs.get(M.keyOf('song', id))?.body;
  const putService = (svc) => edit('service', svc);

  // ── 그리기 ──
  const btn = (act, label, attrs = '', cls = '') => `<button type="button" class="bp-btn ${cls}" data-act="${act}" ${attrs}>${esc(label)}</button>`;

  function renderServices() {
    const list = services().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.name).localeCompare(String(b.name), 'ko'));
    const rows = list.map((s) => `
      <div class="bp-row">
        <div class="bp-row-main"><strong>${esc(s.name)}</strong><span class="bp-muted">${esc(s.date)} · ${esc(t('items', s.items.length))}</span></div>
        <div class="bp-actions">${btn('open-service', t('open'), `data-id="${esc(s.id)}"`, 'primary')}${btn('copy-service', t('copy'), `data-id="${esc(s.id)}"`)}${btn('preview-service', t('preview'), `data-id="${esc(s.id)}"`)}</div>
      </div>`).join('');
    return `<div class="bp-head"><h2>${esc(t('tabServices'))}</h2>${btn('new-service', t('newService'), '', 'primary')}</div>
      <div class="bp-card">${rows || `<p class="bp-empty">${esc(t('noServices'))}</p>`}</div>`;
  }

  function orderEditor(svc, item) {
    const song = getSong(item.songId);
    if (!song) return '';
    const order = item.order || song.defaultOrder;
    const label = (id) => { const sec = song.sections.find((x) => x.id === id); return sec ? C.labelText(sec.label, lang) : '?'; };
    const chips = order.map((id, i) => `<span class="bp-chip">${esc(label(id))}
      <button type="button" data-act="order-move" data-i="${i}" data-d="-1" aria-label="${esc(label(id))} ${esc(t('left'))}">←</button>
      <button type="button" data-act="order-move" data-i="${i}" data-d="1" aria-label="${esc(label(id))} ${esc(t('right'))}">→</button>
      <button type="button" data-act="order-del" data-i="${i}" aria-label="${esc(label(id))} ${esc(t('remove'))}">×</button></span>`).join('');
    const adds = song.sections.map((sec) => btn('order-add', `+ ${C.labelText(sec.label, lang)}`, `data-sec="${esc(sec.id)}"`)).join('');
    return `<div class="bp-sub"><p class="bp-muted">${esc(t('orderHelp'))}</p><div class="bp-chips">${chips}</div><div class="bp-actions">${adds}${btn('order-reset', t('orderDefault'))}</div></div>`;
  }

  function slidesEditor(item) {
    const slides = item.slides.map((sl, i) => {
      let fields;
      if (sl.mode === 'sermon') {
        fields = `<label class="bp-field"><span>${esc(t('slideTitle'))}</span><input data-f="slide-title" data-i="${i}" value="${esc(sl.title)}"></label>
          <label class="bp-field"><span>${esc(t('points'))}</span><textarea data-f="slide-points" data-i="${i}">${esc(sl.points.join('\n'))}</textarea></label>
          <label class="bp-field"><span>${esc(t('verseRef'))}</span><input data-f="verse-ref" data-i="${i}" value="${esc(sl.verse ? sl.verse.ref : '')}"></label>
          <div class="bp-actions">${btn('verse-add', t('verseAdd'), `data-i="${i}"`)}${sl.verse ? btn('verse-remove', t('verseRemove'), `data-i="${i}"`) : ''}</div>
          ${sl.verse ? `<p class="bp-verse">${esc(sl.verse.text.ko || '')}${sl.verse.text.en ? `<br>${esc(sl.verse.text.en)}` : ''}</p>` : ''}`;
      } else if (sl.mode === 'announce') {
        fields = `<label class="bp-field"><span>${esc(t('text'))}</span><textarea data-f="slide-text" data-i="${i}">${esc(sl.text)}</textarea></label>`;
      } else {
        fields = `<div class="bp-two"><label class="bp-field"><span>${esc(t('linesKo'))}</span><textarea data-f="slide-ko" data-i="${i}">${esc(sl.lines.ko.join('\n'))}</textarea></label>
          <label class="bp-field"><span>${esc(t('linesEn'))}</span><textarea data-f="slide-en" data-i="${i}">${esc(sl.lines.en.join('\n'))}</textarea></label></div>`;
      }
      return `<div class="bp-sub">${fields}<div class="bp-actions">${item.slides.length > 1 ? btn('slide-remove', t('removeSlide'), `data-i="${i}"`) : ''}</div></div>`;
    }).join('');
    return `<div class="bp-sub"><label class="bp-field"><span>${esc(t('itemTitle'))}</span><input data-f="item-title" value="${esc(item.title)}"></label>${slides}<div class="bp-actions">${btn('slide-add', t('addSlide'))}</div></div>`;
  }

  function songPicker() {
    const used = C.lastUsedBySong({ services: services() });
    const list = C.sortForList(songs().filter((s) => !s.hidden && C.songMatches(s, view.q)), used).slice(0, 60);
    const rows = list.map((s) => `<div class="bp-row"><div class="bp-row-main"><strong>${esc(songTitle(s))}</strong><span class="bp-muted">${esc(used.get(s.id) ? C.lastUsedLabel(used.get(s.id)) : '')}</span></div>
      <div class="bp-actions">${btn('pick-song', t('add'), `data-id="${esc(s.id)}"`, 'primary')}</div></div>`).join('');
    return `<div class="bp-sub"><div class="bp-head"><strong>${esc(t('pickSong'))}</strong>${btn('pick-cancel', t('cancel'))}</div>
      <input class="bp-search" id="bpSearch" type="search" placeholder="${esc(t('search'))}" value="${esc(view.q)}" aria-label="${esc(t('search'))}">
      <div id="bpPickList">${rows || `<p class="bp-empty">${esc(t('noMatch'))}</p>`}</div></div>`;
  }

  function renderService(svc) {
    let html = `<div class="bp-head">${btn('back', `‹ ${t('back')}`)}<div class="bp-actions">${btn('copy-link', t('copyLink'))}${btn('history', t('history'), `data-kind="service" data-id="${esc(svc.id)}"`)}</div></div>
      <div class="bp-card"><div class="bp-two">
        <label class="bp-field"><span>${esc(t('name'))}</span><input data-f="svc-name" value="${esc(svc.name)}"></label>
        <label class="bp-field"><span>${esc(t('date'))}</span><input type="date" data-f="svc-date" value="${esc(svc.date)}"></label></div>`;
    let group = null;
    // 옛 앱이 어긋나게 저장한 순서도 묶음 순서대로 보인다(↑↓는 이 순서로 옮긴다)
    const items = C.sortByGroup(svc.items);
    items.forEach((it, i) => {
      // 활동은 group 'word' + section 'activity'로 저장된다. 묶음은 앱 규칙(effectiveGroup)으로 본다
      const g = C.effectiveGroup(it);
      if (g !== group) { group = g; html += `<p class="bp-group">${esc(groupLabel(group))}</p>`; }
      const title = C.itemTitle(it, songs());
      const canUp = i > 0 && C.effectiveGroup(items[i - 1]) === g;
      const canDown = i < items.length - 1 && C.effectiveGroup(items[i + 1]) === g;
      const open = view.openItem === it.id;
      html += `<div class="bp-row"><div class="bp-row-main"><strong>${esc(title)}</strong></div><div class="bp-actions">
        ${btn('item-move', '↑', `data-id="${esc(it.id)}" data-d="-1" aria-label="${esc(title)} ${esc(t('up'))}" ${canUp ? '' : 'disabled'}`)}
        ${btn('item-move', '↓', `data-id="${esc(it.id)}" data-d="1" aria-label="${esc(title)} ${esc(t('down'))}" ${canDown ? '' : 'disabled'}`)}
        ${btn('item-open', it.kind === 'song' ? t('order') : t('editSlides'), `data-id="${esc(it.id)}" aria-expanded="${open}"`)}
        ${btn('item-remove', t('remove'), `data-id="${esc(it.id)}" aria-label="${esc(title)} ${esc(t('remove'))}"`)}</div></div>`;
      if (open) html += it.kind === 'song' ? orderEditor(svc, it) : slidesEditor(it);
    });
    html += view.picking ? songPicker() : `<div class="bp-actions" style="margin-top:14px">${btn('add-song', `+ ${t('addSong')}`, '', 'primary')}
      ${btn('add-slides', `+ ${t('sermon')}`, 'data-group="word" data-mode="sermon"')}${btn('add-slides', `+ ${t('announce')}`, 'data-group="announce" data-mode="announce"')}${btn('add-slides', `+ ${t('worshipText')}`, 'data-group="worship" data-mode="worship"')}${btn('add-slides', `+ ${t('activity')}`, 'data-group="activity" data-mode="worship"')}</div>`;
    return html + '</div>';
  }

  function songRows() {
    const used = C.lastUsedBySong({ services: services() });
    const all = songs();
    if (view.showHidden) {
      const hidden = all.filter((s) => s.hidden).sort((a, b) => songTitle(a).localeCompare(songTitle(b), 'ko'));
      return hidden.map((s) => `<div class="bp-row"><div class="bp-row-main"><strong>${esc(songTitle(s))}</strong></div><div class="bp-actions">${btn('song-hide', t('restore'), `data-id="${esc(s.id)}" data-hidden="0"`)}</div></div>`).join('') || `<p class="bp-empty">${esc(t('noHidden'))}</p>`;
    }
    const visible = all.filter((s) => !s.hidden);
    if (!visible.length) return `<p class="bp-empty">${esc(t('noSongs'))}</p>`;
    const list = C.sortForList(visible.filter((s) => C.songMatches(s, view.q)), used).slice(0, 200);
    return list.map((s) => {
      const first = s.sections[0] ? (s.sections[0].lines.ko[0] || s.sections[0].lines.en[0] || '') : '';
      const u = used.get(s.id);
      return `<div class="bp-row"><div class="bp-row-main"><strong>${esc(songTitle(s))}</strong><span class="bp-muted">${esc([first, u ? C.lastUsedLabel(u) : ''].filter(Boolean).join(' · '))}</span></div>
        <div class="bp-actions">${btn('open-song', t('edit'), `data-id="${esc(s.id)}"`, 'primary')}${btn('song-hide', t('hide'), `data-id="${esc(s.id)}" data-hidden="1" aria-label="${esc(songTitle(s))} ${esc(t('hide'))}"`)}</div></div>`;
    }).join('') || `<p class="bp-empty">${esc(t('noMatch'))}</p>`;
  }

  function renderSongs() {
    if (view.newSong) {
      return `<div class="bp-head"><h2>${esc(t('newSongTitle'))}</h2></div><div class="bp-card">
        <label class="bp-field"><span>${esc(t('titleKo'))}</span><input id="bpNewTitle"></label>
        <label class="bp-field"><span>${esc(t('lyrics'))}</span><textarea class="bp-lyrics" id="bpNewLyrics"></textarea></label>
        <p class="bp-muted">${esc(t('lyricsHelp'))}</p><div class="bp-actions">${btn('new-song-create', t('create'), '', 'primary')}${btn('new-song-cancel', t('cancel'))}</div></div>`;
    }
    return `<div class="bp-head"><h2>${esc(t('tabSongs'))}</h2><div class="bp-actions">${btn('new-song', t('newSong'), '', 'primary')}${btn('toggle-hidden', view.showHidden ? t('showLibrary') : t('showHidden'))}</div></div>
      <div class="bp-card">${view.showHidden ? '' : `<input class="bp-search" id="bpSearch" type="search" placeholder="${esc(t('search'))}" value="${esc(view.q)}" aria-label="${esc(t('search'))}">`}<div id="bpSongList">${songRows()}</div></div>`;
  }

  function renderSong(song) {
    return `<div class="bp-head">${btn('back', `‹ ${t('back')}`)}<div class="bp-actions">${btn('history', t('history'), `data-kind="song" data-id="${esc(song.id)}"`)}</div></div>
      <div class="bp-card"><div class="bp-two">
        <label class="bp-field"><span>${esc(t('titleKo'))}</span><input data-f="song-ko" value="${esc(song.title.ko || '')}"></label>
        <label class="bp-field"><span>${esc(t('titleEn'))}</span><input data-f="song-en" value="${esc(song.title.en || '')}"></label></div>
        <label class="bp-field"><span>${esc(t('lyrics'))}</span><textarea class="bp-lyrics" data-f="song-text">${esc(M.songText(song))}</textarea></label>
        <p class="bp-muted">${esc(t('lyricsHelp'))}</p></div>`;
  }

  function renderPreview() {
    const svc = getService(previewId);
    if (!svc) return `<div class="bp-card"><p class="bp-empty">${esc(t('missing'))}</p></div>`;
    const items = M.previewOf(svc, songs()).map((it) => `<div class="bp-preview-item"><span class="bp-muted">${esc(it.group)}</span><h3>${esc(it.title)}</h3>
      ${it.blocks.map((b) => `<p class="bp-preview-block">${b.label ? `<b>${esc(b.label)}</b>` : ''}${b.lines.map(esc).join('<br>')}</p>`).join('')}</div>`).join('');
    return `<div class="bp-card bp-preview"><div class="bp-head"><div><h2>${esc(svc.name)}</h2><span class="bp-muted">${esc(svc.date)} · ${esc(t('previewOnly'))}</span></div>
      <a class="bp-btn" href="/portal/bulletpoint">${esc(t('toEditor'))}</a></div>${items}</div>`;
  }

  function render() {
    document.querySelectorAll('[data-t]').forEach((el) => { const v = TEXT[lang][el.dataset.t]; if (typeof v === 'string') el.textContent = v; });
    document.documentElement.lang = lang;
    $('langKoBtn').classList.toggle('active', lang === 'ko');
    $('langEnBtn').classList.toggle('active', lang === 'en');
    if (previewId) { $('bpTabs').hidden = true; $('bpView').innerHTML = renderPreview(); return; }
    document.querySelectorAll('#bpTabs [data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === view.tab)));
    const svc = view.serviceId && getService(view.serviceId);
    const song = view.songId && getSong(view.songId);
    $('bpView').innerHTML = view.tab === 'services' ? (svc ? renderService(svc) : renderServices()) : (song ? renderSong(song) : renderSongs());
    renderPending = false;
    stampNow();
  }

  // ── 지난 판 ──
  async function showHistory(kind, id) {
    $('bpModalTitle').textContent = t('historyTitle');
    $('bpModalBody').innerHTML = `<p class="bp-muted">${esc(t('loading'))}</p>`;
    $('bpModal').hidden = false;
    try {
      const res = await api(`/api/bulletpoint/history?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`);
      const data = await res.json();
      const when = (iso) => new Date(iso).toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR', { dateStyle: 'medium', timeStyle: 'short' });
      const rows = (data.versions || []).map((v) => `<div class="bp-row"><div class="bp-row-main"><strong>${esc(when(v.savedAt))}</strong><span class="bp-muted">${esc(v.updatedByName || v.updatedBy || '')} · ${esc(t(v.outcome === 'conflict' ? 'conflict' : 'replaced'))}</span></div>
        <div class="bp-actions">${btn('history-restore', t('restoreThis'), `data-hid="${v.hid}"`)}</div></div>`).join('');
      $('bpModalBody').innerHTML = (data.current ? `<p class="bp-muted">${esc(t('current'))}: ${esc(when(data.current.savedAt))} · ${esc(data.current.updatedByName || data.current.updatedBy || '')}</p>` : '') + (rows || `<p class="bp-empty">${esc(t('historyNone'))}</p>`);
    } catch { $('bpModalBody').innerHTML = `<p class="bp-empty">${esc(t('offline'))}</p>`; }
  }

  async function restoreVersion(hid) {
    let v;
    try {
      const res = await api(`/api/bulletpoint/history?hid=${encodeURIComponent(hid)}`);
      if (!res.ok) throw new Error('history');
      v = await res.json();
    } catch { $('bpModalBody').innerHTML = `<p class="bp-empty">${esc(t('offline'))}</p>`; return; }
    if (v.kind !== 'song' && v.kind !== 'service') return;
    edit(v.kind, C.touch(v.body));
    $('bpModal').hidden = true;
    notice(t('restored'));
    render();
  }

  // ── 누르기 ──
  const lines = (s) => String(s).split('\n').map((x) => x.trim()).filter(Boolean);
  function currentItem() { const svc = getService(view.serviceId); return svc ? { svc, item: svc.items.find((x) => x.id === view.openItem) } : {}; }
  function patchSlide(i, patch) {
    const { svc, item } = currentItem();
    if (!item || item.kind !== 'slides') return;
    putService(M.updateItem(svc, item.id, { slides: item.slides.map((sl, k) => (k === i ? C.touch({ ...sl, ...patch }) : sl)) }));
  }

  async function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    const id = b.dataset.id;
    // 열어 둔 문서가 그사이 바뀌었으면(다른 사람의 수정) 낡은 화면의 단추로 고치지 않는다
    if (/^(item-|order-|slide-|verse-|pick-song|add-slides)/.test(act) && stale()) return;
    const svc = getService(view.serviceId);
    if (act === 'open-service') Object.assign(view, { serviceId: id, openItem: null, picking: false, q: '' });
    else if (act === 'new-service') { const s = C.newService(); s.name = lang === 'en' ? 'New service' : '새 예배'; edit('service', s); view.serviceId = s.id; }
    else if (act === 'copy-service') { const s = M.copyService(getService(id), C.todayIso(), lang === 'en' ? ' (copy)' : ' (복사)'); edit('service', s); view.serviceId = s.id; }
    else if (act === 'preview-service') { location.href = `/portal/bulletpoint?view=${encodeURIComponent(id)}`; return; }
    else if (act === 'back') Object.assign(view, { serviceId: null, songId: null, openItem: null, picking: false, q: '' });
    else if (act === 'copy-link') {
      const url = `${location.origin}/portal/bulletpoint?view=${encodeURIComponent(view.serviceId)}`;
      try { await navigator.clipboard.writeText(url); notice(t('linkCopied')); } catch { notice(url); }
      return;
    }
    else if (act === 'history') { showHistory(b.dataset.kind, id); return; }
    else if (act === 'history-restore') { restoreVersion(b.dataset.hid); return; }
    else if (act === 'item-move' && svc) putService(M.moveItem(svc, id, Number(b.dataset.d)));
    else if (act === 'item-remove' && svc) { putService(M.removeItem(svc, id)); if (view.openItem === id) view.openItem = null; }
    else if (act === 'item-open') view.openItem = view.openItem === id ? null : id;
    else if (act === 'add-song') Object.assign(view, { picking: true, q: '' });
    else if (act === 'pick-cancel') view.picking = false;
    else if (act === 'pick-song' && svc) { putService(M.addSong(svc, id)); view.picking = false; }
    else if (act === 'add-slides' && svc) { const next = M.addSlides(svc, b.dataset.group, b.dataset.mode); putService(next); view.openItem = next.items.find((x) => !svc.items.some((y) => y.id === x.id)).id; }
    else if (act.startsWith('order-')) {
      const { item } = currentItem();
      const song = item && getSong(item.songId);
      if (!item || !song) return;
      const order = (item.order || song.defaultOrder).slice();
      const i = Number(b.dataset.i);
      if (act === 'order-add') order.push(b.dataset.sec);
      else if (act === 'order-del') order.splice(i, 1);
      else if (act === 'order-move') { const j = i + Number(b.dataset.d); if (j < 0 || j >= order.length) return; [order[i], order[j]] = [order[j], order[i]]; }
      putService(M.setItemOrder(svc, item.id, act === 'order-reset' ? null : order));
    }
    else if (act === 'slide-add') { const { item } = currentItem(); if (item) putService(M.updateItem(svc, item.id, { slides: [...item.slides, C.newFreeSlide(item.slides[0] ? item.slides[0].mode : 'worship')] })); }
    else if (act === 'slide-remove') { const { item } = currentItem(); if (item) putService(M.updateItem(svc, item.id, { slides: item.slides.filter((_, k) => k !== Number(b.dataset.i)) })); }
    else if (act === 'verse-remove') patchSlide(Number(b.dataset.i), { verse: null });
    else if (act === 'verse-add') {
      const i = Number(b.dataset.i);
      const ref = document.querySelector(`[data-f="verse-ref"][data-i="${i}"]`).value.trim();
      if (!ref) return;
      const at = `${view.serviceId}:${view.openItem}`;
      setStatus(t('verseLoading'));
      try {
        const res = await api(`/api/bulletpoint/verse?ref=${encodeURIComponent(ref)}`);
        const data = await res.json();
        if (!res.ok) { notice(data.error || t('offline')); setStatus(''); return; }
        // 찾는 사이 다른 항목을 열었으면 넣지 않는다
        if (at !== `${view.serviceId}:${view.openItem}` || stale()) return;
        patchSlide(i, { verse: { ref: data.ref, text: { ko: data.ko || '', en: data.en || '' } } });
      } catch { setStatus(t('offline')); return; }
    }
    else if (act === 'open-song') view.songId = id;
    else if (act === 'song-hide') { const s = getSong(id); if (s) edit('song', C.touch(b.dataset.hidden === '1' ? { ...s, hidden: true } : { ...s, hidden: false, mergedInto: null })); }
    else if (act === 'toggle-hidden') view.showHidden = !view.showHidden;
    else if (act === 'new-song') view.newSong = true;
    else if (act === 'new-song-cancel') view.newSong = false;
    else if (act === 'new-song-create') { const s = M.newSongFromText($('bpNewTitle').value, $('bpNewLyrics').value); edit('song', s); Object.assign(view, { newSong: false, songId: s.id }); }
    render();
  }

  // 글 칸은 고치고 나올 때(change) 저장한다: 치는 동안 화면을 다시 그리지 않는다
  function onChange(e) {
    const f = e.target.dataset && e.target.dataset.f;
    if (!f) return;
    // 열어 둔 문서가 그사이 바뀌었으면 낡은 칸의 글로 덮지 않는다(다른 사람의 수정을 지우게 된다)
    if (stale(e.target.value)) return;
    const v = e.target.value;
    const i = Number(e.target.dataset.i);
    const svc = getService(view.serviceId);
    const song = getSong(view.songId);
    if (f === 'svc-name' && svc) putService(C.touch({ ...svc, name: v.trim() || svc.name }));
    else if (f === 'svc-date' && svc) putService(C.touch({ ...svc, date: v }));
    else if (f === 'item-title') { const { item } = currentItem(); if (item) putService(M.updateItem(svc, item.id, { title: v })); }
    else if (f === 'slide-title') patchSlide(i, { title: v });
    else if (f === 'slide-points') patchSlide(i, { points: lines(v) });
    else if (f === 'slide-text') patchSlide(i, { text: v });
    else if (f === 'slide-ko' || f === 'slide-en') { const { item } = currentItem(); const sl = item && item.slides[i]; if (sl) patchSlide(i, { lines: { ...sl.lines, [f === 'slide-ko' ? 'ko' : 'en']: lines(v) } }); }
    else if (f === 'song-ko' && song) edit('song', C.touch({ ...song, title: { ...song.title, ko: v.trim() } }));
    else if (f === 'song-en' && song) edit('song', C.touch({ ...song, title: { ...song.title, en: v.trim() } }));
    else if (f === 'song-text' && song) edit('song', M.editSongText(song, v));
  }

  function onInput(e) {
    if (e.target.id !== 'bpSearch') return;
    view.q = e.target.value;
    if (view.picking) { const tmp = document.createElement('div'); tmp.innerHTML = songPicker(); $('bpPickList').innerHTML = tmp.querySelector('#bpPickList').innerHTML; }
    else $('bpSongList').innerHTML = songRows();
  }

  // ── 시작 ──
  function showLogin() { $('loadStatus').hidden = true; $('bpApp').hidden = true; $('loginPanel').hidden = false; }

  async function start() {
    $('loginPanel').hidden = true;
    $('loadStatus').hidden = false;
    loadGen++;
    try {
      await pull();
      $('loadStatus').hidden = true;
      $('bpApp').hidden = false;
      render();
      // 다시 로그인한 경우: 올리지 못한 수정이 있으면 이어서 올린다
      if ([...docs.values()].some((d) => d.dirty)) save(); else setStatus(t('saved'));
    } catch (e) {
      if (e.message !== 'unauthorized') { $('loadStatus').textContent = t('offline'); setTimeout(start, 10000); }
    }
  }

  function setLang(next) { if (next === lang) return; lang = next; try { localStorage.setItem('wolkoCarLang', lang); } catch {} render(); }

  document.addEventListener('DOMContentLoaded', () => {
    $('bpView').addEventListener('click', onClick);
    $('bpModalBody').addEventListener('click', onClick);
    $('bpView').addEventListener('change', onChange);
    $('bpView').addEventListener('input', onInput);
    // 글 칸에서 나올 때 미뤄 둔 다시 그리기를 한다. 단추를 누르러 나온 경우는 그 누르기가 처리한다
    $('bpView').addEventListener('focusout', (e) => { if (renderPending && !(e.relatedTarget && $('bpView').contains(e.relatedTarget))) setTimeout(() => { if (renderPending && !typing()) render(); }, 0); });
    $('bpModalClose').addEventListener('click', () => { $('bpModal').hidden = true; });
    $('bpTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (!b) return; Object.assign(view, { tab: b.dataset.tab, serviceId: null, songId: null, openItem: null, picking: false, newSong: false, q: '' }); render(); });
    $('langKoBtn').addEventListener('click', () => setLang('ko'));
    $('langEnBtn').addEventListener('click', () => setLang('en'));
    $('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('loginError').textContent = '';
      try {
        const res = await fetch('/api/hub/account-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: $('loginEmail').value, password: $('loginPassword').value }) });
        const data = await res.json().catch(() => ({}));
        $('loginPassword').value = '';
        if (!res.ok || !data.hubToken) { $('loginError').textContent = data.error || t('loginFail'); return; }
        sessionStorage.setItem(tokenKey, data.hubToken);
        start();
      } catch { $('loginError').textContent = t('offline'); }
    });
    // 화면을 보고 있을 때 30초마다 다른 사람의 수정을 받는다. 글 칸을 고치는 중이면 다시 그리지 않는다
    setInterval(async () => {
      if (document.visibilityState !== 'visible' || $('bpApp').hidden) return;
      try {
        const n = await pull();
        if (n) renderSoon();
      } catch { /* 다음에 다시 */ }
    }, 30000);
    window.addEventListener('beforeunload', (e) => { if ([...docs.values()].some((d) => d.dirty)) { e.preventDefault(); e.returnValue = ''; } });
    render();
    if (sessionStorage.getItem(tokenKey)) start(); else showLogin();
  });
})();
