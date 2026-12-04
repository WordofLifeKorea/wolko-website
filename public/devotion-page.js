/* 디보션 · 모임 기록 — 모임 날짜별로 디보션과 광고 · 기도제목을 모아 본다. 데이터는 /api/portal/devotions
   kind 'record' = 녹음에서 디보션만 정리한 기록(두 언어, 코드에 있어 화면에서 못 고침)
   kind 'post'   = 스태프가 올린 기록(쓴 그대로 보임, 본인만 고침) — 사람 이름 · 사정이 담긴 광고 · 기도제목은 이쪽으로만 올린다 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var TOKEN_KEY = 'wolko-hub-token', API = '/api/portal/devotions';
  var I18N = {
    ko: {
      docTitle: '디보션 · 모임 기록 — WOLKO', pageTitle: '디보션 · 모임 기록', loading: '불러오는 중…',
      intro: '스태프 모임의 디보션과 광고 · 기도제목을 날짜별로 모아 봐요.',
      loginTitle: '포탈 로그인', loginHelp: 'WOLKO 포탈 계정으로 로그인해 주세요.', email: '이메일', password: '비밀번호', loginBtn: '로그인하고 계속하기', loginFail: '로그인하지 못했어요.',
      listTitle: function (n) { return '모임 기록 (' + n + ')'; }, listTitleBare: '모임 기록', newBtn: '기록 올리기', formNew: '새 모임 기록', formEdit: '모임 기록 고치기',
      fDate: '모임 날짜', fSpeaker: '디보션 전한 사람', fTitle: '디보션 제목', fVerseRef: '본문 말씀', fVerseText: '말씀 구절 (선택)', fBody: '디보션 내용', fNotes: '모임 기록 (광고 · 일정 · 기도제목 · 감사 제목)',
      verseRefPh: '예: 시편 144:3', bodyPh: '디보션에서 나눈 말씀과 요점을 적어 주세요.', notesPh: '광고, 일정, 기도제목, 감사 제목을 적어 주세요.',
      hint: '디보션 내용이나 모임 기록 중 하나는 적어 주세요. 줄을 바꾸면 그대로 보여요. 올린 기록은 내가 올린 것만 고치고 지울 수 있어요.',
      post: '올리기', save: '저장', posting: '저장하는 중…', cancel: '취소', edit: '수정', del: '삭제', delConfirm: '이 모임 기록을 지울까요?',
      searchPh: '날짜 · 이름 · 말씀 · 내용으로 찾기', filterGroup: '거르기', fAll: '전체', fMine: '내가 올린 것', discard: '적던 내용이 지워져요. 닫을까요?',
      empty: '아직 올라온 모임 기록이 없어요.', noMatch: '조건에 맞는 모임 기록이 없어요.', needBody: '디보션 내용이나 모임 기록을 적어 주세요.',
      sessionEnd: '로그인이 끝났어요. 다시 로그인해 주세요.', failed: '불러오지 못했어요.',
      devotion: '디보션', meeting: '모임 기록',
      summarized: '녹음 정리본', postedBy: function (n) { return n + ' 올림'; }, edited: '고침',
      weekday: ['일', '월', '화', '수', '목', '금', '토'], date: function (y, m, d, w) { return y + '년 ' + m + '월 ' + d + '일 (' + w + ')'; },
    },
    en: {
      docTitle: 'Devotions & Notes — WOLKO', pageTitle: 'Devotions & Notes', loading: 'Loading…',
      intro: 'Devotions, announcements and prayer requests from staff meetings, by date.',
      loginTitle: 'Portal sign-in', loginHelp: 'Please sign in with your WOLKO portal account.', email: 'Email', password: 'Password', loginBtn: 'Sign in and continue', loginFail: 'Could not sign in.',
      listTitle: function (n) { return 'Meeting notes (' + n + ')'; }, listTitleBare: 'Meeting notes', newBtn: 'Add notes', formNew: 'New meeting notes', formEdit: 'Edit meeting notes',
      fDate: 'Meeting date', fSpeaker: 'Devotion by', fTitle: 'Devotion title', fVerseRef: 'Scripture', fVerseText: 'Verse text (optional)', fBody: 'Devotion', fNotes: 'Meeting notes (announcements, dates, prayer, praise)',
      verseRefPh: 'e.g. Psalm 144:3', bodyPh: 'What was shared in the devotion, and its main points.', notesPh: 'Announcements, dates, prayer requests and praises.',
      hint: 'Fill in the devotion or the meeting notes (or both). Line breaks are kept. You can only edit or delete notes you posted.',
      post: 'Post', save: 'Save', posting: 'Saving…', cancel: 'Cancel', edit: 'Edit', del: 'Delete', delConfirm: 'Delete these meeting notes?',
      searchPh: 'Search by date, name, scripture or text', filterGroup: 'Filter', fAll: 'All', fMine: 'Mine', discard: 'What you typed will be lost. Close the form?',
      empty: 'No meeting notes yet.', noMatch: 'No meeting notes match.', needBody: 'Please fill in the devotion or the meeting notes.',
      sessionEnd: 'Your session ended. Please sign in again.', failed: 'Could not load.',
      devotion: 'Devotion', meeting: 'Meeting notes',
      summarized: 'From the recording', postedBy: function (n) { return 'Posted by ' + n; }, edited: 'edited',
      weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], date: function (y, m, d, w) { return w + ', ' + new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }); },
    },
  };
  var lang = 'ko';
  try { var saved = localStorage.getItem('wolkoCarLang'); if (saved === 'en' || saved === 'ko') lang = saved; else if ((document.documentElement.lang || '').indexOf('en') === 0) lang = 'en'; } catch (e) { /* 저장값을 못 읽어도 한국어로 */ }
  function t(key, a, b, c, d) { var v = I18N[lang][key]; return typeof v === 'function' ? v(a, b, c, d) : v; }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; }); }
  function linkify(escaped) {
    return escaped.replace(/\b((?:https?:\/\/|www\.)[A-Za-z0-9\-._~:\/?#\[\]@!$&'()*+,;=%]+)/g, function (m) {
      var tail = (/(?:&quot;|&#39;|&gt;|&lt;|[.,;:!?)\]'])+$/.exec(m) || [''])[0], url = tail ? m.slice(0, m.length - tail.length) : m;
      if (!url) return m;
      return '<a href="' + (/^www\./i.test(url) ? 'https://' + url : url) + '" target="_blank" rel="noopener noreferrer">' + url + '</a>' + tail;
    });
  }
  /** 글을 문단으로 — 빈 줄로 문단을 나누고, 문단 안 줄은 한 줄씩. 줄 앞 빈칸은 두 칸마다 한 단계 들여 쓴다(4단계까지) */
  function line(raw) {
    var lead = /^ */.exec(raw)[0].length, level = Math.min(4, Math.ceil(lead / 2)), text = raw.slice(lead);
    if (!text) return '<span class="dv-line">\u00a0</span>';   // 예전 기록의 빈칸만 있는 줄도 빈 줄로 보인다
    // "- " "· " "● " "1." 로 시작하는 줄은 넘어간 줄이 글머리표 뒤에 맞춰 이어진다(번호는 조금 더 넓게)
    var hang = /^[-*•·●○◦▪▫■□‣⁃–]\s/.test(text) ? ' dv-hang' : /^\d{1,2}[.)]\s/.test(text) ? ' dv-hangn' : '';
    return '<span class="dv-line' + (level ? ' dv-ind' + level : '') + hang + '">' + linkify(esc(text)) + '</span>';
  }
  function paras(text, cls) {
    return String(text || '').split(/\n{2,}/).filter(function (p) { return p.trim(); }).map(function (p) { return '<p class="' + cls + '">' + p.split('\n').map(line).join('') + '</p>'; }).join('');
  }
  /** 정리본의 { ko, en } 에서 화면 언어 쪽 */
  function L(v) { return v && typeof v === 'object' ? (v[lang] || v.ko || v.en || '') : (v || ''); }
  function headers(json) { var h = { Authorization: 'Bearer ' + (sessionStorage.getItem(TOKEN_KEY) || '') }; if (json) h['Content-Type'] = 'application/json'; return h; }
  function show(which) { $('loadStatus').hidden = which !== 'loading'; $('loginPanel').hidden = which !== 'login'; $('app').hidden = which !== 'app'; }
  function todayKst() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10); }
  function fmtDate(ymd) {
    var y = Number(ymd.slice(0, 4)), m = Number(ymd.slice(5, 7)), d = Number(ymd.slice(8, 10));
    return t('date', y, m, d, I18N[lang].weekday[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]);
  }

  var data = { devotions: [], total: 0 }, filter = 'all', query = '', openIds = null, editingId = null, loadError = '';

  /** 찾기용 글 — 정리본은 두 언어를 모두 넣어, 어느 언어로 찾아도 걸리게 */
  function haystack(x) {
    var parts = [x.date, fmtDate(x.date)];
    (function walk(v) {
      if (v == null) return;
      if (typeof v === 'string') parts.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (typeof v === 'object') Object.keys(v).forEach(function (k) { if (k !== 'id' && k !== 'kind' && k !== 'createdAt') walk(v[k]); });
    })(x);
    return parts.join(' ').toLowerCase();
  }

  function verseHtml(ref, text) {
    if (!ref && !text) return '';
    return '<figure class="dv-verse">' + (text ? '<blockquote>' + esc(text).replace(/\n/g, '<br>') + '</blockquote>' : '') + (ref ? '<figcaption>' + esc(ref) + '</figcaption>' : '') + '</figure>';
  }
  function recordBody(r) {
    var h = '<div class="dv-part"><h4 class="dv-label">' + esc(t('devotion')) + '</h4>' + verseHtml(L(r.verse && r.verse.ref), L(r.verse && r.verse.text));
    if (r.intro) h += paras(L(r.intro), 'dv-p');
    if (r.points && r.points.length) {
      h += '<ol class="dv-points">' + r.points.map(function (p, i) {
        return '<li><span class="dv-num">' + String(i + 1).padStart(2, '0') + '</span><div><p class="dv-ptitle">' + esc(L(p.title)) + '</p>'
          + (p.refs ? '<p class="dv-refs">' + esc(L(p.refs)) + '</p>' : '') + (p.text ? '<p class="dv-ptext">' + esc(L(p.text)) + '</p>' : '') + '</div></li>';
      }).join('') + '</ol>';
    }
    if (r.closing) h += '<p class="dv-closing">' + esc(L(r.closing)) + '</p>';
    h += '</div>';
    if (r.note) h += '<p class="dv-note">' + esc(L(r.note)) + '</p>';
    return h;
  }
  function postBody(p) {
    var h = '';
    if (p.body || p.verseRef || p.verseText) h += '<div class="dv-part"><h4 class="dv-label">' + esc(t('devotion')) + '</h4>' + verseHtml(p.verseRef, p.verseText) + paras(p.body, 'dv-p') + '</div>';
    if (p.notes) h += '<div class="dv-part"><h4 class="dv-label">' + esc(t('meeting')) + '</h4>' + paras(p.notes, 'dv-p') + '</div>';
    h += '<div class="dv-actions"><span class="dv-by">' + esc(t('postedBy', p.name)) + (p.editedAt ? ' · ' + esc(t('edited')) : '') + '</span>'
      + (p.canEdit || p.canDelete ? '<span class="dv-own">' + (p.canEdit ? '<button type="button" class="dv-edit wb-2" data-edit="' + esc(p.id) + '">' + esc(t('edit')) + '</button>' : '')
        + (p.canDelete ? '<button type="button" class="dv-del wb-2" data-del="' + esc(p.id) + '">' + esc(t('del')) + '</button>' : '') + '</span>' : '') + '</div>';
    return h;
  }

  function applyText() {
    document.documentElement.lang = lang;
    document.title = t('docTitle');
    document.querySelectorAll('[data-t]').forEach(function (el) { var v = t(el.dataset.t); if (typeof v === 'string') el.textContent = v; });
    document.querySelectorAll('[data-ph]').forEach(function (el) { el.placeholder = t(el.dataset.ph); });
    document.querySelectorAll('[data-aria]').forEach(function (el) { el.setAttribute('aria-label', t(el.dataset.aria)); });
    $('formTitle').textContent = editingId ? t('formEdit') : t('formNew');
    $('formSave').textContent = editingId ? t('save') : t('post');
    $('langKoBtn').classList.toggle('is-active', lang === 'ko'); $('langEnBtn').classList.toggle('is-active', lang === 'en');
  }

  function render() {
    applyText();
    $('listTitle').textContent = loadError ? t('listTitleBare') : t('listTitle', data.total);
    document.querySelectorAll('.dv-filter button').forEach(function (b) { var on = b.dataset.filter === filter; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    var q = query.trim().toLowerCase();
    var list = data.devotions.filter(function (x) { return (filter !== 'mine' || x.mine) && (!q || haystack(x).indexOf(q) >= 0); });
    if (!openIds) { openIds = {}; if (data.devotions[0]) openIds[data.devotions[0].id] = 1; }   // 처음 열면 가장 최근 모임만 펼쳐 둔다
    $('dvList').innerHTML = list.map(function (x) {
      var title = x.kind === 'record' ? L(x.title) : x.title, speaker = x.kind === 'record' ? L(x.speaker) : x.speaker;
      return '<details class="dv-item" data-id="' + esc(x.id) + '"' + (openIds[x.id] || q ? ' open' : '') + '><summary>'
        + '<span class="dv-date">' + esc(fmtDate(x.date)) + '</span>'
        + '<span class="dv-title">' + esc(title || t('meeting')) + '</span>'
        + '<span class="dv-meta">' + (speaker ? '<span class="dv-speaker">' + esc(speaker) + '</span>' : '') + (x.kind === 'record' ? '<span class="dv-tag">' + esc(t('summarized')) + '</span>' : '') + '</span>'
        + '</summary><div class="dv-body">' + (x.kind === 'record' ? recordBody(x) : postBody(x)) + '</div></details>';
    }).join('');
    $('dvEmpty').hidden = list.length > 0;
    $('dvEmpty').textContent = loadError || (data.devotions.length ? t('noMatch') : t('empty'));
  }

  async function api(method, url, body) {
    var res = await fetch(url, { method: method, headers: headers(!!body), cache: 'no-store', body: body ? JSON.stringify(body) : undefined });
    var out = await res.json().catch(function () { return {}; });
    if (res.status === 401) { sessionStorage.removeItem(TOKEN_KEY); show('login'); throw new Error(t('sessionEnd')); }
    if (!res.ok) throw new Error(out.error || t('failed'));
    return out;
  }
  function take(out) { data = { devotions: out.devotions || [], total: out.total || 0 }; loadError = ''; }
  async function load() {
    try { take(await api('GET', API)); show('app'); render(); }
    // 못 불러오면 개수 없는 제목과 오류 문구를 그대로 둔다(언어를 바꿔도 "(0)" 이나 "기록 없음" 으로 덮지 않는다)
    catch (e) { if ($('loginPanel').hidden) { loadError = e.message; show('app'); render(); } }
  }

  /* 올리기 · 고치기 양식 */
  var FIELDS = { fDate: 'date', fSpeaker: 'speaker', fTitle: 'title', fVerseRef: 'verseRef', fVerseText: 'verseText', fBody: 'body', fNotes: 'notes' };
  function openForm(item) {
    editingId = item ? item.id : null;
    Object.keys(FIELDS).forEach(function (id) { $(id).value = item ? (item[FIELDS[id]] || '') : ''; });
    if (!item) $('fDate').value = todayKst();
    $('fDate').max = todayKst();
    $('formError').textContent = '';
    $('dvFormWrap').hidden = false; $('newBtn').setAttribute('aria-expanded', 'true');
    formStart = formValue();
    applyText();
    $('dvFormWrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
    (item ? $('fBody') : $('fSpeaker')).focus({ preventScroll: true });
  }
  var formStart = '';
  function formValue() { return Object.keys(FIELDS).map(function (id) { return $(id).value; }).join('\u0001'); }
  /** 적던 내용이 있으면 닫기 전에 묻는다 */
  function okToClose() { return $('dvFormWrap').hidden || formValue() === formStart || confirm(t('discard')); }
  function closeForm() { editingId = null; $('dvFormWrap').hidden = true; $('newBtn').setAttribute('aria-expanded', 'false'); applyText(); }

  $('newBtn').addEventListener('click', function () {
    if (!okToClose()) return;
    if (!$('dvFormWrap').hidden && !editingId) closeForm(); else openForm(null);   // 고치던 중이면 새 기록 양식으로 바꾼다
  });
  $('formCancel').addEventListener('click', function () { if (okToClose()) closeForm(); });
  // 적던 내용이 있을 때 페이지를 떠나려 하면 브라우저가 한 번 묻는다
  window.addEventListener('beforeunload', function (e) { if (!$('dvFormWrap').hidden && formValue() !== formStart) { e.preventDefault(); e.returnValue = ''; } });
  $('dvForm').addEventListener('submit', async function (event) {
    event.preventDefault(); $('formError').textContent = '';
    var body = {};
    // 첫 줄 들여쓰기는 남기고 앞뒤 빈 줄과 끝 빈칸만 지운다
    Object.keys(FIELDS).forEach(function (id) { body[FIELDS[id]] = $(id).value.replace(/^\s*\n/, '').replace(/\s+$/, ''); });
    if (!body.body && !body.notes) { $('formError').textContent = t('needBody'); return; }
    if (editingId) { body.action = 'edit'; body.id = editingId; }
    var btn = $('formSave'); btn.disabled = true; btn.textContent = t('posting');
    try {
      var out = await api('POST', API, body);
      take(out);
      var shownId = editingId || out.id;
      if (shownId) { openIds = openIds || {}; openIds[shownId] = 1; }
      closeForm(); render();
      var el = shownId && document.querySelector('.dv-item[data-id="' + shownId.replace(/"/g, '') + '"]');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) { $('formError').textContent = err.message; }
    btn.disabled = false; applyText();
  });

  // 펼침 상태 기억 — 찾는 중에 저절로 펼친 것은 기억하지 않는다
  document.addEventListener('toggle', function (e) { var d = e.target; if (d && d.classList && d.classList.contains('dv-item') && openIds && !query.trim()) { if (d.open) openIds[d.dataset.id] = 1; else delete openIds[d.dataset.id]; } }, true);
  document.addEventListener('click', async function (e) {
    var f = e.target.closest && e.target.closest('.dv-filter button');
    if (f) { filter = f.dataset.filter; render(); return; }
    var edit = e.target.closest && e.target.closest('.dv-edit');
    if (edit) { var item = data.devotions.filter(function (x) { return x.id === edit.dataset.edit; })[0]; if (item && okToClose()) openForm(item); return; }
    var del = e.target.closest && e.target.closest('.dv-del');
    if (del) {
      if (!confirm(t('delConfirm'))) return;
      del.disabled = true;
      try { take(await api('DELETE', API + '?id=' + encodeURIComponent(del.dataset.del))); if (editingId === del.dataset.del) closeForm(); render(); }
      catch (err) { del.disabled = false; alert(err.message); }
    }
  });
  $('dvSearch').addEventListener('input', function () { query = this.value; render(); });
  function setLang(next) { if (next === lang) return; lang = next; try { localStorage.setItem('wolkoCarLang', lang); } catch (e) { /* 저장 못 해도 이 화면은 바뀐다 */ } render(); }
  $('langKoBtn').addEventListener('click', function () { setLang('ko'); });
  $('langEnBtn').addEventListener('click', function () { setLang('en'); });
  $('loginForm').addEventListener('submit', async function (event) {
    event.preventDefault(); $('loginError').textContent = '';
    try {
      var res = await fetch('/api/hub/account-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: $('loginEmail').value, password: $('loginPassword').value }) });
      var body = await res.json().catch(function () { return {}; });
      if (!res.ok) throw new Error(body.error || t('loginFail'));
      sessionStorage.setItem(TOKEN_KEY, body.hubToken); $('loginPassword').value = '';
      show('loading'); await load();
    } catch (error) { $('loginError').textContent = error.message; }
  });

  applyText();
  if (sessionStorage.getItem(TOKEN_KEY)) { show('loading'); load(); } else { show('login'); }
})();
