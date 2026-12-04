/* 디보션 · 모임 기록 — 연도 · 월 · 모임 날짜별로 한 칸씩, 그날의 디보션과 광고 · 기도제목을 모아 본다. 데이터는 /api/portal/devotions
   kind 'record' = 녹음에서 디보션만 정리한 기록(두 언어, 코드에 있어 화면에서 못 고침)
   kind 'post'   = 올린 기록(한국어 + 영어판 en, 본인만 고침) — 사람 이름 · 사정이 담긴 광고 · 기도제목은 이쪽으로만 올린다
   올린 사람은 보여 주지 않는다. 거르기: 전체 · 디보션 · 광고 · 기도제목 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var TOKEN_KEY = 'wolko-hub-token', API = '/api/portal/devotions';
  var I18N = {
    ko: {
      docTitle: '디보션 · 모임 기록 — WOLKO', pageTitle: '디보션 · 모임 기록', loading: '불러오는 중…',
      intro: '스태프 모임의 디보션과 광고 · 기도제목을 날짜별로 모아 봐요. 위의 KO · EN 으로 언어를 바꿀 수 있어요.',
      loginTitle: '포탈 로그인', loginHelp: 'WOLKO 포탈 계정으로 로그인해 주세요.', email: '이메일', password: '비밀번호', loginBtn: '로그인하고 계속하기', loginFail: '로그인하지 못했어요.',
      listTitle: function (n) { return '모임 기록 (' + n + ')'; }, listTitleBare: '모임 기록', newBtn: '기록 올리기', formNew: '새 모임 기록', formEdit: '모임 기록 고치기',
      fDate: '모임 날짜', fSpeaker: '디보션 전한 사람', fTitle: '디보션 제목', fVerseRef: '본문 말씀', fVerseText: '말씀 구절 (선택)', fBody: '디보션 내용', fNotes: '광고 · 일정 · 할 일 · 기도제목',
      verseRefPh: '예: 시편 144:3', bodyPh: '- 요점을 줄마다 "- " 로 시작해 적으면 목록으로 보여요.', notesPh: '## 일정\n- 12/9(화) 캠프 회의\n## 할 일\n- [ ] 포스터 인쇄 — 담당: 지은(?)\n## 기도제목\n- …',
      hint: '디보션 내용이나 광고 · 기도제목 중 하나는 적어 주세요. "## 제목" 은 소제목, "- " 는 목록, "- [ ] " 는 할 일로 보여요. 확실하지 않은 이름 옆에는 (?) 를 붙여 주세요. 영어판은 위의 English 에 적어요.',
      formLang: '언어', formLangKo: '한국어', formLangEn: 'English', enMissing: '영어판이 아직 없어 한국어로 보여요.', koMissing: '한국어판이 아직 없어 영어로 보여요.',
      post: '올리기', save: '저장', posting: '저장하는 중…', cancel: '취소', edit: '수정', del: '삭제', delConfirm: '이 모임 기록을 지울까요?',
      searchPh: '날짜 · 이름 · 말씀 · 내용으로 찾기', filterGroup: '거르기', fAll: '전체', tabDev: '디보션', tabNotes: '광고 · 기도제목', discard: '적던 내용이 지워져요. 닫을까요?',
      empty: '아직 올라온 모임 기록이 없어요.', noMatch: '조건에 맞는 모임 기록이 없어요.', needBody: '디보션 내용이나 모임 기록을 적어 주세요.',
      sessionEnd: '로그인이 끝났어요. 다시 로그인해 주세요.', failed: '불러오지 못했어요.',
      devotion: '디보션', meeting: '광고 · 기도제목', edited: '고침',
      weekday: ['일', '월', '화', '수', '목', '금', '토'], date: function (y, m, d, w) { return m + '월 ' + d + '일 (' + w + ')'; },
      year: function (y) { return y + '년'; }, month: function (y, m) { return m + '월'; },
    },
    en: {
      docTitle: 'Devotions & Notes — WOLKO', pageTitle: 'Devotions & Notes', loading: 'Loading…',
      intro: 'Devotions, announcements and prayer requests from staff meetings, by date. Switch the language with KO · EN above.',
      loginTitle: 'Portal sign-in', loginHelp: 'Please sign in with your WOLKO portal account.', email: 'Email', password: 'Password', loginBtn: 'Sign in and continue', loginFail: 'Could not sign in.',
      listTitle: function (n) { return 'Meeting notes (' + n + ')'; }, listTitleBare: 'Meeting notes', newBtn: 'Add notes', formNew: 'New meeting notes', formEdit: 'Edit meeting notes',
      fDate: 'Meeting date', fSpeaker: 'Devotion by', fTitle: 'Devotion title', fVerseRef: 'Scripture', fVerseText: 'Verse text (optional)', fBody: 'Devotion', fNotes: 'Announcements · schedule · to-dos · prayer',
      verseRefPh: 'e.g. Psalm 144:3', bodyPh: '- Start each point with "- " to show it as a list.', notesPh: '## Schedule\n- Tue 12/9 camp meeting\n## To-do\n- [ ] Print posters — Jieun(?)\n## Prayer\n- …',
      hint: 'Fill in the devotion or the announcements (or both). "## Title" is a subheading, "- " a list item, "- [ ] " a to-do. Add (?) after a name you are not sure of. Put the Korean version under 한국어.',
      formLang: 'Language', formLangKo: '한국어', formLangEn: 'English', enMissing: 'No English version yet; showing Korean.', koMissing: 'No Korean version yet; showing English.',
      post: 'Post', save: 'Save', posting: 'Saving…', cancel: 'Cancel', edit: 'Edit', del: 'Delete', delConfirm: 'Delete these meeting notes?',
      searchPh: 'Search by date, name, scripture or text', filterGroup: 'Filter', fAll: 'All', tabDev: 'Devotions', tabNotes: 'Announcements · Prayer', discard: 'What you typed will be lost. Close the form?',
      empty: 'No meeting notes yet.', noMatch: 'No meeting notes match.', needBody: 'Please fill in the devotion or the meeting notes.',
      sessionEnd: 'Your session ended. Please sign in again.', failed: 'Could not load.',
      devotion: 'Devotion', meeting: 'Announcements · Prayer', edited: 'edited',
      weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], date: function (y, m, d, w) { return w + ', ' + new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }); },
      year: function (y) { return String(y); }, month: function (y, m) { return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' }); },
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
  /** 정리한 글 — "## 소제목", "- 목록"(· ● 도), "- [ ] 할 일"(완료는 "- [x] "), 그 밖의 줄은 문단(빈 줄로 나눔)
      줄 앞 들여쓰기를 살린다: 들여 쓴 목록은 한 단계 안쪽 항목, 목록 아래 들여 쓴 글(번역 줄 등)은 바로 위 항목에 붙는다 */
  var SUB_RE = /^\s*(?:#{1,3}|■)\s+(.+)$/;   // 소제목 줄: "## 일정" 이나 붙여 넣은 "■ 일정"
  function rich(text) {
    var out = [], list = null, para = [];
    function indentOf(raw) { return Math.min(4, Math.ceil(/^ */.exec(raw)[0].length / 2)); }   // 줄 앞 빈칸 두 칸마다 한 단계(4단계까지)
    function indCls(level) { return level ? ' dv-ind' + level : ''; }
    // 문단: 들여 쓰지 않은 줄끼리는 <br> 로, 들여 쓴 줄은 한 줄짜리 칸(앞뒤에 <br> 을 붙이면 빈 줄이 생긴다)
    function flushPara() {
      if (!para.length) return;
      out.push('<p class="dv-p">' + para.map(function (l, i) { return l.level ? '<span class="dv-line' + indCls(l.level) + '">' + l.html + '</span>' : l.html + (para[i + 1] && !para[i + 1].level ? '<br>' : ''); }).join('') + '</p>');
      para = [];
    }
    function flushList() { if (list) { out.push('<ul class="' + list.cls + '">' + list.items.map(function (it) { return '<li' + (it.cls ? ' class="' + it.cls + '"' : '') + '>' + it.html + '</li>'; }).join('') + '</ul>'); list = null; } }
    function addItem(cls, level, html) {
      flushPara(); if (!list || list.cls !== cls) { flushList(); list = { cls: cls, items: [] }; }
      list.items.push({ cls: indCls(level).trim(), html: html });
    }
    String(text || '').split('\n').forEach(function (raw) {
      var line = raw.replace(/\s+$/, ''), level = indentOf(line), m;
      if (!line.trim()) { flushPara(); flushList(); return; }
      if ((m = SUB_RE.exec(line))) { flushPara(); flushList(); out.push('<h5 class="dv-sub">' + esc(m[1]) + '</h5>'); return; }
      if ((m = /^\s*[-*•]\s*\[( |x|X)\]\s+(.+)$/.exec(line))) {
        var done = m[1] !== ' ';
        addItem('dv-todo', level, '<span class="dv-box" aria-hidden="true">' + (done ? '✓' : '') + '</span><span>' + linkify(esc(m[2])) + '</span>');
        if (done) list.items[list.items.length - 1].cls = (list.items[list.items.length - 1].cls + ' is-done').trim();
        return;
      }
      if ((m = /^\s*[-*•·●○◦▪‣⁃–]\s+(.+)$/.exec(line))) { addItem('dv-ul', level, linkify(esc(m[1]))); return; }
      if (list && level) {   // 목록 항목 아래 들여 쓴 줄 → 그 항목 안의 다음 줄
        var last = list.items[list.items.length - 1], html = '<span class="dv-line">' + linkify(esc(line.trim())) + '</span>';
        if (list.cls === 'dv-todo') last.html = last.html.replace(/<\/span>$/, html + '</span>'); else last.html += html;
        return;
      }
      flushList(); para.push({ level: level, html: linkify(esc(line.trim())) });
    });
    flushPara(); flushList();
    return out.join('');
  }
  /** 올린 기록의 칸 — 화면이 영어면 영어판(en), 없으면 한국어 */
  function P(p, key) { var en = p.en && p.en[key]; return (lang === 'en' ? en || p[key] : p[key] || en) || ''; }   // 한쪽 언어로만 쓴 기록도 비어 보이지 않게 다른 쪽으로
  /** 화면 언어로 쓴 판이 없어 다른 언어로 보이는지 → 안내 문구 키 */
  function missingNote(p, keys) {
    var has = function (k) { return lang === 'en' ? p.en && p.en[k] : p[k]; }, other = function (k) { return lang === 'en' ? p[k] : p.en && p.en[k]; };
    return keys.some(other) && !keys.some(has) ? (lang === 'en' ? 'enMissing' : 'koMissing') : '';
  }
  function noteHtml(key) { return key ? '<p class="dv-note">' + esc(t(key)) + '</p>' : ''; }

  /** 정리본의 { ko, en } 에서 화면 언어 쪽 */
  function L(v) { return v && typeof v === 'object' ? (v[lang] || v.ko || v.en || '') : (v || ''); }
  function headers(json) { var h = { Authorization: 'Bearer ' + (sessionStorage.getItem(TOKEN_KEY) || '') }; if (json) h['Content-Type'] = 'application/json'; return h; }
  function show(which) { $('loadStatus').hidden = which !== 'loading'; $('loginPanel').hidden = which !== 'login'; $('app').hidden = which !== 'app'; }
  function todayKst() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10); }
  function fmtDate(ymd) {
    var y = Number(ymd.slice(0, 4)), m = Number(ymd.slice(5, 7)), d = Number(ymd.slice(8, 10));
    return t('date', y, m, d, I18N[lang].weekday[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]);
  }

  var data = { devotions: [], total: 0 }, filter = 'all', query = '', openIds = null, editingId = null, loadError = '', formLang = 'ko';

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
    var h = verseHtml(L(r.verse && r.verse.ref), L(r.verse && r.verse.text));   // 「디보션」 머리말은 날짜 칸이 붙인다
    if (r.intro) h += rich(L(r.intro));
    if (r.points && r.points.length) {
      h += '<ol class="dv-points">' + r.points.map(function (p, i) {
        return '<li><span class="dv-num">' + String(i + 1).padStart(2, '0') + '</span><div><p class="dv-ptitle">' + esc(L(p.title)) + '</p>'
          + (p.refs ? '<p class="dv-refs">' + esc(L(p.refs)) + '</p>' : '') + (p.text ? '<p class="dv-ptext">' + esc(L(p.text)) + '</p>' : '') + '</div></li>';
      }).join('') + '</ol>';
    }
    if (r.closing) h += '<p class="dv-closing">' + esc(L(r.closing)) + '</p>';
    if (r.note) h += '<p class="dv-note">' + esc(L(r.note)) + '</p>';
    return h;
  }
  var DEV_KEYS = ['title', 'verseText', 'body'];   // 말씀 장절 · 전한 사람은 두 언어가 같아서 영어 칸을 비워 두는 일이 많다
  function postHasDev(p) { return !!(P(p, 'body') || P(p, 'verseRef') || P(p, 'verseText')); }
  function postHasNotes(p) { return !!P(p, 'notes'); }
  function ownButtons(p) {
    if (!p.canEdit && !p.canDelete) return '';
    return '<div class="dv-actions">' + (p.editedAt ? '<span class="dv-by">' + esc(t('edited')) + '</span>' : '') + '<span class="dv-own">'
      + (p.canEdit ? '<button type="button" class="dv-edit wb-2" data-edit="' + esc(p.id) + '">' + esc(t('edit')) + '</button>' : '')
      + (p.canDelete ? '<button type="button" class="dv-del wb-2" data-del="' + esc(p.id) + '">' + esc(t('del')) + '</button>' : '') + '</span></div>';
  }
  /** 올린 기록의 디보션 부분 */
  function postDevotion(p) {
    var speaker = P(p, 'speaker'), title = P(p, 'title');
    return noteHtml(missingNote(p, ['body']) || missingNote(p, DEV_KEYS))   // 제목만 영어로 쓰고 내용은 한국어인 경우도 안내
      + (title || speaker ? '<p class="dv-ptitle dv-ptitle-lead">' + esc(title) + (speaker ? '<span class="dv-speaker-inline">' + esc(speaker) + '</span>' : '') + '</p>' : '')
      + verseHtml(P(p, 'verseRef'), P(p, 'verseText')) + rich(P(p, 'body'));
  }
  /** 올린 기록의 광고 · 기도제목 부분 */
  function postNotes(p) { return noteHtml(missingNote(p, ['notes'])) + rich(P(p, 'notes')); }

  function applyText() {
    document.documentElement.lang = lang;
    document.title = t('docTitle');
    document.querySelectorAll('[data-t]').forEach(function (el) { var v = t(el.dataset.t); if (typeof v === 'string') el.textContent = v; });
    document.querySelectorAll('[data-ph]').forEach(function (el) { el.placeholder = t(el.dataset.ph); });
    document.querySelectorAll('[data-aria]').forEach(function (el) { el.setAttribute('aria-label', t(el.dataset.aria)); });
    $('formTitle').textContent = editingId ? t('formEdit') : t('formNew');
    $('formSave').textContent = editingId ? t('save') : t('post');
    $('langKoBtn').classList.toggle('is-active', lang === 'ko'); $('langEnBtn').classList.toggle('is-active', lang === 'en');
    $('formKo').hidden = formLang !== 'ko'; $('formEn').hidden = formLang !== 'en';
    document.querySelectorAll('.dv-formlang button').forEach(function (b) { var on = b.dataset.flang === formLang; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  }

  /** 모임 날짜별로 묶기 — { date, records, posts } 를 최신 날짜부터 */
  function groupsOf(list) {
    var by = {}, order = [];
    list.forEach(function (x) { if (!by[x.date]) { by[x.date] = { date: x.date, records: [], posts: [] }; order.push(x.date); } by[x.date][x.kind === 'record' ? 'records' : 'posts'].push(x); });
    return order.sort(function (a, b) { return b.localeCompare(a); }).map(function (d) { return by[d]; });
  }
  function groupHasDev(g) { return g.records.length > 0 || g.posts.some(postHasDev); }
  function groupHasNotes(g) { return g.posts.some(postHasNotes); }
  function groupCard(g, q) {
    var showDev = filter !== 'notes' && groupHasDev(g), showNotes = filter !== 'devotion' && groupHasNotes(g);
    // 칸 제목: 디보션이 보이면 디보션 제목, 광고 · 기도제목만이면 그날 글의 소제목들(일정 · 할 일 · 기도제목 …)
    var titles = showDev ? g.records.map(function (r) { return L(r.title); }).concat(g.posts.filter(postHasDev).map(function (p) { return P(p, 'title'); })).filter(Boolean) : [];
    var speakers = showDev ? g.records.map(function (r) { return L(r.speaker); }).concat(g.posts.filter(postHasDev).map(function (p) { return P(p, 'speaker'); })).filter(Boolean) : [];
    if (!titles.length && showNotes) {
      var heads = [];
      g.posts.filter(postHasNotes).forEach(function (p) { P(p, 'notes').split('\n').forEach(function (l) { var m = SUB_RE.exec(l); if (m && heads.indexOf(m[1].trim()) < 0) heads.push(m[1].trim()); }); });
      titles = heads.slice(0, 4);
    }
    var kinds = [showDev ? t('devotion') : '', showNotes ? t('meeting') : ''].filter(Boolean).join(' / ');   // 이름 안에 「·」가 있어 「/」로 잇는다
    var body = '';
    if (showDev) {
      body += '<div class="dv-part"><h4 class="dv-label">' + esc(t('devotion')) + '</h4>'
        + g.records.map(recordBody).join('<hr class="dv-sep">')
        + g.posts.filter(postHasDev).map(function (p, k) { return (g.records.length || k ? '<hr class="dv-sep">' : '') + postDevotion(p) + (showNotes && postHasNotes(p) ? '' : ownButtons(p)); }).join('')
        + '</div>';
    }
    if (showNotes) {
      body += '<div class="dv-part"><h4 class="dv-label">' + esc(t('meeting')) + '</h4>'
        + g.posts.filter(postHasNotes).map(function (p, k) { return (k ? '<hr class="dv-sep">' : '') + postNotes(p) + ownButtons(p); }).join('') + '</div>';
    }
    var title = titles.length ? titles.join(' · ') : t('meeting');
    if (title === kinds) kinds = '';
    return '<details class="dv-item" data-date="' + esc(g.date) + '"' + (openIds[g.date] || q ? ' open' : '') + '><summary>'
      + '<span class="dv-date">' + esc(fmtDate(g.date)) + '</span>'
      + '<span class="dv-title">' + esc(title) + '</span>'
      + '<span class="dv-meta">' + (speakers.length ? '<span class="dv-speaker">' + esc(speakers.join(', ')) + '</span>' : '') + '<span class="dv-kinds">' + esc(kinds) + '</span></span>'
      + '</summary><div class="dv-body">' + body + '</div></details>';
  }

  function render() {
    applyText();
    $('listTitle').textContent = loadError ? t('listTitleBare') : t('listTitle', groupsOf(data.devotions).length);
    document.querySelectorAll('.dv-filter button[data-filter]').forEach(function (b) { var on = b.dataset.filter === filter; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    var q = query.trim().toLowerCase();
    var groups = groupsOf(data.devotions.filter(function (x) { return !q || haystack(x).indexOf(q) >= 0; }))
      .filter(function (g) { return filter === 'devotion' ? groupHasDev(g) : filter === 'notes' ? groupHasNotes(g) : true; });
    if (!openIds) { openIds = {}; var all = groupsOf(data.devotions); if (all[0]) openIds[all[0].date] = 1; }   // 처음 열면 가장 최근 모임만 펼쳐 둔다
    // 연도 → 월 → 날짜 칸
    var html = '', curY = '', curM = '';
    groups.forEach(function (g) {
      var y = g.date.slice(0, 4), m = g.date.slice(5, 7);
      if (y !== curY) { if (curY) html += '</div></section>'; html += '<section class="dv-year"><h3 class="dv-year-title">' + esc(t('year', Number(y))) + '</h3><div class="dv-year-body">'; curY = y; curM = ''; }
      if (m !== curM) { html += '<h4 class="dv-month-title">' + esc(t('month', Number(y), Number(m))) + '</h4>'; curM = m; }
      html += groupCard(g, q);
    });
    if (curY) html += '</div></section>';
    $('dvList').innerHTML = html;
    $('dvEmpty').hidden = groups.length > 0;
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
  var EN_FIELDS = { eSpeaker: 'speaker', eTitle: 'title', eVerseRef: 'verseRef', eVerseText: 'verseText', eBody: 'body', eNotes: 'notes' };   // 영어판(en)
  function openForm(item) {
    editingId = item ? item.id : null;
    formLang = lang;   // 지금 화면 언어 쪽부터
    Object.keys(FIELDS).forEach(function (id) { $(id).value = item ? (item[FIELDS[id]] || '') : ''; });
    Object.keys(EN_FIELDS).forEach(function (id) { $(id).value = item && item.en ? (item.en[EN_FIELDS[id]] || '') : ''; });
    if (!item) $('fDate').value = todayKst();
    $('fDate').max = todayKst();
    $('formError').textContent = '';
    $('dvFormWrap').hidden = false; $('newBtn').setAttribute('aria-expanded', 'true');
    formStart = formValue();
    applyText();
    $('dvFormWrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
    (formLang === 'en' ? (item ? $('eBody') : $('eSpeaker')) : (item ? $('fBody') : $('fSpeaker'))).focus({ preventScroll: true });
  }
  var formStart = '';
  function formValue() { return Object.keys(FIELDS).concat(Object.keys(EN_FIELDS)).map(function (id) { return $(id).value; }).join('\u0001'); }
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
    var body = { en: {} };
    // 첫 줄 들여쓰기는 남기고 앞뒤 빈 줄과 끝 빈칸만 지운다
    var tidy = function (v) { return v.replace(/^\s*\n/, '').replace(/\s+$/, ''); };
    Object.keys(FIELDS).forEach(function (id) { body[FIELDS[id]] = tidy($(id).value); });
    Object.keys(EN_FIELDS).forEach(function (id) { body.en[EN_FIELDS[id]] = tidy($(id).value); });
    if (!body.body && !body.notes && !body.en.body && !body.en.notes) { $('formError').textContent = t('needBody'); return; }
    if (editingId) { body.action = 'edit'; body.id = editingId; }
    var btn = $('formSave'); btn.disabled = true; btn.textContent = t('posting');
    try {
      var out = await api('POST', API, body);
      take(out);
      var shownDate = body.date;
      if (shownDate) { openIds = openIds || {}; openIds[shownDate] = 1; }
      closeForm(); render();
      var el = shownDate && document.querySelector('.dv-item[data-date="' + shownDate.replace(/"/g, '') + '"]');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) { $('formError').textContent = err.message; }
    btn.disabled = false; applyText();
  });

  // 펼침 상태 기억 — 찾는 중에 저절로 펼친 것은 기억하지 않는다
  document.addEventListener('toggle', function (e) { var d = e.target; if (d && d.classList && d.classList.contains('dv-item') && openIds && !query.trim()) { if (d.open) openIds[d.dataset.date] = 1; else delete openIds[d.dataset.date]; } }, true);
  document.addEventListener('click', async function (e) {
    var f = e.target.closest && e.target.closest('.dv-filter button[data-filter]');   // 양식의 언어 탭(.dv-formlang)도 같은 모양이라 data-filter 로 가른다
    if (f) { filter = f.dataset.filter; render(); return; }
    var fl = e.target.closest && e.target.closest('.dv-formlang button');
    if (fl) { formLang = fl.dataset.flang; applyText(); return; }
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
