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
      intro: '스태프 모임의 디보션과 광고 · 기도제목, 미팅 기록을 날짜별로 모아 봐요. 위의 KO · EN 으로 언어를 바꿀 수 있어요.',
      loginTitle: '포탈 로그인', loginHelp: 'WOLKO 포탈 계정으로 로그인해 주세요.', email: '이메일', password: '비밀번호', loginBtn: '로그인하고 계속하기', loginFail: '로그인하지 못했어요.',
      listTitle: function (n) { return '모임 기록 (' + n + ')'; }, listTitleBare: '모임 기록', newBtn: '기록 올리기', formNew: '새 모임 기록', formEdit: '모임 기록 고치기',
      fDate: '모임 날짜', fSpeaker: '디보션 전한 사람', fTitle: '제목', fVerseRef: '본문 말씀', fVerseText: '말씀 구절 (선택)', fBody: '디보션 내용', fNotes: '광고 · 일정 · 할 일 · 기도제목', fMeeting: '미팅 기록 (캘린더 미팅 같은 회의)',
      verseRefPh: '예: 시편 144:3', bodyPh: '- 요점을 줄마다 "- " 로 시작해 적으면 목록으로 보여요.', notesPh: '## 일정\n- 12/9(화) 캠프 회의\n## 할 일\n- [ ] 포스터 인쇄 — 담당: 지은(?)\n## 기도제목\n- …', meetingPh: '## 정한 것\n- 겨울 캠프 날짜 확정\n## 더 이야기할 것\n- …',
      hint: '디보션 내용 · 광고 · 기도제목 · 미팅 기록 중 하나는 적어 주세요. 미팅 기록은 「미팅」 탭에 따로 보이고 포탈 첫 화면에는 올라가지 않아요. "## 제목" 은 소제목, "- " 는 목록, "- [ ] " 는 할 일로 보여요. 확실하지 않은 이름 옆에는 (?) 를 붙여 주세요. 영어판은 맨 위를 EN 으로 바꾸고 적어요.',
      otherOnly: '영어로만 적힌 기록이에요.', trPendingNote: '번역 중이에요 — 잠시 뒤 다시 열어 보세요.', autoTr: '자동 번역',
      trHint: '한쪽 언어만 고치면 다른 언어는 저장할 때 자동으로 다시 번역돼요.', syncFailSave: '저장했어요. 다만 포탈 첫 화면 반영은 실패했어요.', syncFailDel: '지웠어요. 다만 포탈 첫 화면 반영은 실패했어요.',
      post: '올리기', save: '저장', posting: '저장하는 중…', cancel: '취소', edit: '수정', del: '삭제', delConfirm: '이 모임 기록을 지울까요?', delConfirmAll: function (parts) { return '이 글에는 ' + parts + '이 함께 들어 있어요. 지우면 모두 지워져요.\n한 부분만 지우려면 「수정」에서 그 칸을 비워 주세요.\n\n모두 지울까요?'; },
      searchPh: '날짜 · 이름 · 말씀 · 내용으로 찾기', filterGroup: '거르기', fAll: '전체', tabDev: '디보션', tabNotes: '광고 · 기도제목', tabMeeting: '미팅', discard: '적던 내용이 지워져요. 닫을까요?',
      empty: '아직 올라온 모임 기록이 없어요.', noMatch: '조건에 맞는 모임 기록이 없어요.', needBody: '디보션 내용이나 광고 · 기도제목, 미팅 기록 중 하나를 적어 주세요.',
      sessionEnd: '로그인이 끝났어요. 다시 로그인해 주세요.', failed: '불러오지 못했어요.',
      devotion: '디보션', meeting: '광고 · 기도제목', mtg: '미팅', edited: '고침',
      colDev: '디보션', colOther: '광고 · 기도제목 · 미팅', colEmpty: '이 달에는 없어요.',
      weekday: ['일', '월', '화', '수', '목', '금', '토'], date: function (y, m, d, w) { return m + '월 ' + d + '일 (' + w + ')'; },
      year: function (y) { return y + '년'; }, month: function (y, m) { return m + '월'; },
    },
    en: {
      docTitle: 'Devotions & Notes — WOLKO', pageTitle: 'Devotions & Notes', loading: 'Loading…',
      intro: 'Devotions, announcements, prayer requests and meeting minutes from staff meetings, by date. Switch the language with KO · EN above.',
      loginTitle: 'Portal sign-in', loginHelp: 'Please sign in with your WOLKO portal account.', email: 'Email', password: 'Password', loginBtn: 'Sign in and continue', loginFail: 'Could not sign in.',
      listTitle: function (n) { return 'Meeting notes (' + n + ')'; }, listTitleBare: 'Meeting notes', newBtn: 'Add notes', formNew: 'New meeting notes', formEdit: 'Edit meeting notes',
      fDate: 'Meeting date', fSpeaker: 'Devotion by', fTitle: 'Title', fVerseRef: 'Scripture', fVerseText: 'Verse text (optional)', fBody: 'Devotion', fNotes: 'Announcements · schedule · to-dos · prayer', fMeeting: 'Meeting minutes (e.g. calendar meeting)',
      verseRefPh: 'e.g. Psalm 144:3', bodyPh: '- Start each point with "- " to show it as a list.', notesPh: '## Schedule\n- Tue 12/9 camp meeting\n## To-do\n- [ ] Print posters — Jieun(?)\n## Prayer\n- …', meetingPh: '## Decided\n- Winter camp dates confirmed\n## To discuss\n- …',
      hint: 'Fill in at least one of the devotion, announcements or meeting minutes. Meeting minutes show under the Meeting tab and are not posted to the portal home. "## Title" is a subheading, "- " a list item, "- [ ] " a to-do. Add (?) after a name you are not sure of. To write the Korean version, switch the top toggle to KO.',
      otherOnly: 'This record is only in Korean.', trPendingNote: 'Translation in progress — check back shortly.', autoTr: 'Auto-translated',
      trHint: 'If you edit only one language, the other is re-translated automatically when you save.', syncFailSave: 'Saved, but updating the portal home failed.', syncFailDel: 'Deleted, but updating the portal home failed.',
      post: 'Post', save: 'Save', posting: 'Saving…', cancel: 'Cancel', edit: 'Edit', del: 'Delete', delConfirm: 'Delete these meeting notes?', delConfirmAll: function (parts) { return 'This post holds ' + parts + ' together. Deleting removes all of them.\nTo remove just one part, use Edit and clear that field.\n\nDelete everything?'; },
      searchPh: 'Search by date, name, scripture or text', filterGroup: 'Filter', fAll: 'All', tabDev: 'Devotions', tabNotes: 'Announcements · Prayer', tabMeeting: 'Meetings', discard: 'What you typed will be lost. Close the form?',
      empty: 'No meeting notes yet.', noMatch: 'No meeting notes match.', needBody: 'Please fill in the devotion, announcements or meeting minutes.',
      sessionEnd: 'Your session ended. Please sign in again.', failed: 'Could not load.',
      devotion: 'Devotion', meeting: 'Announcements · Prayer', mtg: 'Meeting', edited: 'edited',
      colDev: 'Devotions', colOther: 'Announcements · Prayer · Meetings', colEmpty: 'None this month.',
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
  /** 줄 맨 앞이 날짜 꼴(12/9, 12/9(화), 12월 9일)이면 그 부분만 굵게 — 광고 · 일정 칸에서만 */
  var DATE_LEAD = /^(\d{1,2}\/\d{1,2}(\([^)]{1,3}\))?|\d{1,2}월\s?\d{1,2}일(\([^)]{1,3}\))?)/;
  function dateLead(s) { var m = DATE_LEAD.exec(s); var rest = m && s.slice(m[0].length); return m ? '<b class="dv-when">' + esc(m[0]) + '</b>' + (/^\S/.test(rest) ? WJ : '') + glue(linkify(esc(rest))) : glue(linkify(esc(s))); }   // 「12/9(화)에」 의 「에」도 날짜와 붙여 둔다   // 굵은 날짜(12/9(화))는 한 덩어리라 그대로
  /** 괄호가 앞뒤 글자와 떨어져 줄이 바뀌지 않게 — "(" 바로 뒤 · ")" 바로 앞, 글자에 붙은 괄호의 바깥쪽에 줄 바꿈 금지 문자(U+2060)를 넣는다.
      예: "금(12/3–12/4)에" 가 "…12/4)" ⏎ "에" 로, "파티 (저녁:" 이 "파티 (" ⏎ "저녁:" 으로 갈리지 않는다. 태그와 링크 글자는 건드리지 않는다 */
  var WJ = '\u2060';
  function glue(html) {
    var inA = false;
    return html.split(/(<[^>]+>)/).map(function (part) {
      if (part.charAt(0) === '<') { if (/^<a[\s>]/i.test(part)) inA = true; else if (/^<\/a>/i.test(part)) inA = false; return part; }
      if (inA) return part;
      return part.replace(/([^\s])([(\[（「『【〈《“‘])/g, '$1' + WJ + '$2').replace(/([(\[（「『【〈《“‘])(?=\S)/g, '$1' + WJ)
        .replace(/([^\s])([)\]）」』】〉》”’])/g, '$1' + WJ + '$2').replace(/([)\]）」』】〉》”’])(?=[^\s])/g, '$1' + WJ);
    }).join('');
  }
  /** 정리한 글 — "## 소제목", "- 목록"(· ● 도), "- [ ] 할 일"(완료는 "- [x] "), 그 밖의 줄은 문단(빈 줄로 나눔)
      줄 앞 들여쓰기를 살린다: 들여 쓴 목록은 한 단계 안쪽 항목, 목록 아래 들여 쓴 글(번역 줄 등)은 바로 위 항목에 붙는다 */
  var SUB_RE = /^\s*(?:#{1,3}|■)\s+(.+)$/;   // 소제목 줄: "## 일정" 이나 붙여 넣은 "■ 일정"
  function rich(text, opts) {
    var out = [], list = null, para = [], item = opts && opts.dates ? dateLead : function (s) { return glue(linkify(esc(s))); };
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
        // 미팅 할 일 「… — 담당」 은 담당을 이름표로 — 긴 줄표(—) 뒤 숫자 없는 짧은 이름(네 낱말까지)만. 「12/1 – 12/5」 · 「– confirm by Friday」 는 그대로 둔다
        var who = opts && opts.owners ? /^(.+?)\s+—\s+([^—\d]{1,30})$/.exec(m[2]) : null;
        if (who && who[2].trim().split(/\s+/).length > 4) who = null;
        addItem('dv-todo', level, '<span class="dv-box" aria-hidden="true">' + (done ? '✓' : '') + '</span><span>' + item(who ? who[1] : m[2]) + (who ? '<span class="dv-who">' + glue(esc(who[2])) + '</span>' : '') + '</span>');
        if (done) list.items[list.items.length - 1].cls = (list.items[list.items.length - 1].cls + ' is-done').trim();
        return;
      }
      if ((m = /^\s*[-*•·●○◦▪‣⁃–]\s+(.+)$/.exec(line))) {
        var when = opts && opts.timeline && !level ? WHEN_LEAD.exec(m[1]) : null;   // 미팅 일정: 날짜로 시작하는 줄은 「날짜 | 내용」 한 줄
        if (when) { addItem('dv-tl', 0, '<span class="dv-tl-d">' + glue(esc(when[1])) + '</span><span class="dv-tl-t">' + glue(linkify(esc(m[1].slice(when[0].length)))) + '</span>'); return; }
        addItem('dv-ul', level, item(m[1])); return;
      }
      if (list && level) {   // 목록 항목 아래 들여 쓴 줄 → 그 항목 안의 다음 줄
        var last = list.items[list.items.length - 1], html = '<span class="dv-line">' + glue(linkify(esc(line.trim()))) + '</span>';
        // 할 일 · 일정 줄은 글 칸(마지막 span) 안에 붙인다 — 일정 줄 바깥에 붙이면 좁은 날짜 칸 아래로 떨어진다
        if (list.cls === 'dv-todo' || list.cls === 'dv-tl') last.html = last.html.replace(/<\/span>$/, html + '</span>'); else last.html += html;
        return;
      }
      flushList(); para.push({ level: level, html: glue(linkify(esc(line.trim()))) });
    });
    flushPara(); flushList();
    return out.join('');
  }
  /** 올린 디보션 본문 — 「01 요점 제목 (약 1:2) — 설명」 줄이 둘 넘으면 예전 기록(12/2)처럼 번호 · 제목 · 구절 · 설명 칸으로,
   *  「정리:」 줄은 맺음 칸으로. 그 꼴이 아니면 rich() 그대로 */
  // 「01 …」 · 「1. …」 · 「- 01 …」 · 「## 01 …」 — 들여 쓰지 않은 줄만. 「1 Corinthians 13:4」 처럼 한 자리 숫자만 있는 줄은 요점이 아니다
  var POINT_RE = /^(?:#{1,6}\s*|[-*•]\s*)?(\d{2}|\d{1,2}[.)])\s+(.+)$/;
  // 요점 제목 다음 줄이 구절만 있는 줄(「야고보서 1:2」 · 「벧전 4:12 · 4:10」 · 「(약 1:3–4, 히 12:2)」)이면 구절 칸으로
  // 첫 덩이는 책 이름 + 장:절(「야고보서 1:2」 · 「요한1서 1:9」 · 「Song of Songs 2:1」), 그다음 덩이는 「4:10」 · 「5」 도 된다
  var REF_FIRST = /^(?:[1-3]\s*)?(?:[가-힣]+\d?[가-힣]*|[A-Z][A-Za-z.]*|Song\s+of\s+(?:Songs|Solomon))\s*\d+\s*:\s*\d+(?:\s*[-–—~]\s*\d+)?$/;
  var REF_MORE = /^(?:(?:[1-3]\s*)?(?:[가-힣]+\d?[가-힣]*|[A-Z][A-Za-z.]*|Song\s+of\s+(?:Songs|Solomon))\s*)?\d+(?:\s*:\s*\d+)?(?:\s*[-–—~]\s*\d+)?$/;
  function refsLine(line) {
    var bare = line.replace(/^[(（]\s*|\s*[)）]$/g, ''), chunks = bare.split(/\s*[·,，;]\s*/);
    return bare.length <= 80 && REF_FIRST.test(chunks[0]) && chunks.slice(1).every(function (c) { return REF_MORE.test(c); }) ? chunks.join(' · ') : '';
  }
  var CLOSE_RE = /^\s*(?:[-*•]\s*)?(?:정리|요약|결론|맺음|(?:in\s+)?summary|to\s+sum\s+up|in\s+short|takeaway|conclusion|in\s+conclusion)\s*[:：]\s*(.+)$/i;
  function splitPoint(rest) {
    var dash = /\s+[—–-]\s+/.exec(rest), head = dash ? rest.slice(0, dash.index) : rest, text = dash ? rest.slice(dash.index + dash[0].length) : '';
    var refs = '', m = /^(.*\S)\s*[(（]([^()（）]*\d+\s*:\s*\d[^()（）]*)[)）]\s*$/.exec(head);
    if (m) { head = m[1]; refs = m[2].trim().replace(/\s*[,，;]\s*/g, ' · '); }
    return { title: head.trim(), refs: refs, text: text.trim() };
  }
  var CLOSE_HEAD = /^(?:정리|요약|결론|맺음|(?:in\s+)?summary|takeaway|conclusion)\s*[:：]?$/i;   // 「## 정리」 소제목도 맺음 칸
  function devBody(text) {
    var lines = String(text || '').replace(/\u2060/g, '').split('\n'), at = [], n = 0, closeAt = -1, m;
    function pointAt(i, num) { var x = !/^\s/.test(lines[i]) && POINT_RE.exec(lines[i]); return x && parseInt(x[1], 10) === num; }
    function nextPointAfter(i) { for (var j = i + 1; j < lines.length; j++) if (pointAt(j, n + 1)) return true; return false; }
    // 1) 요점 줄(들여 쓰지 않고 01 · 02 … 차례대로)과 맺음 줄을 찾는다. 뒤에 다음 요점이 또 있으면 맺음이 아니다
    lines.forEach(function (raw, i) {
      if (closeAt >= 0) return;
      var sub = SUB_RE.exec(raw);
      if (n && (CLOSE_RE.test(raw.trim()) || (sub && CLOSE_HEAD.test(sub[1].trim()))) && !nextPointAfter(i)) { closeAt = i; return; }
      if (pointAt(i, n + 1)) { at.push(i); n++; }
    });
    if (at.length < 2) return rich(text);
    var points = at.map(function (i) { var p = splitPoint(POINT_RE.exec(lines[i])[2]); p.body = p.text ? [p.text] : []; return p; }), mid = [], closing = '', after = [];
    // 2) 요점 사이 줄은 모두 그 요점 몫. 마지막 요점은 소제목이나 「빈 줄 다음 글」 앞까지만, 나머지는 맺음 앞 글(mid)로
    points.forEach(function (p, k) {
      var last = k + 1 === at.length, end = last ? (closeAt >= 0 ? closeAt : lines.length) : at[k + 1], blank = false, stop = false;
      lines.slice(at[k] + 1, end).forEach(function (raw) {
        var line = raw.trim();
        if (stop) { mid.push(raw); return; }
        if (!line) { blank = true; if (p.body.length) p.body.push(''); return; }
        if (last && (SUB_RE.test(raw) || (blank && p.body.length))) { stop = true; mid.push(raw); return; }
        var refs = !p.refs && !p.body.length ? refsLine(line) : '';
        if (refs) { p.refs = refs; return; }
        p.body.push(SUB_RE.test(raw) ? SUB_RE.exec(raw)[1] : raw);
        blank = false;
      });
      while (p.body.length && !p.body[p.body.length - 1].trim()) p.body.pop();
    });
    if (closeAt >= 0) {
      var cm = CLOSE_RE.exec(lines[closeAt].trim()), rest = lines.slice(closeAt + 1), i = 0, parts = cm ? [cm[1].trim()] : [];
      if (!cm) while (i < rest.length && !rest[i].trim()) i++;   // 「## 정리」 아래 빈 줄은 건너뛴다
      // 맺음 줄 바로 아래 이어지는 글(빈 줄 · 소제목 · 목록 · 요점 줄 전까지)은 맺음에, 나머지는 rich()
      while (i < rest.length && rest[i].trim() && !SUB_RE.test(rest[i]) && !/^[-*•]\s/.test(rest[i].trim()) && !POINT_RE.test(rest[i])) { parts.push(rest[i].trim()); i++; }
      closing = parts.join(' ');
      if (!closing) after.push(lines[closeAt]);   // 맺음 글이 없으면 소제목 줄을 그대로 둔다
      after = after.concat(rest.slice(i));
    }
    var intro = lines.slice(0, at[0]).join('\n');
    function txt(v) { return glue(linkify(esc(v))); }
    function pbody(body) {
      if (!body.length) return '';
      // 목록 줄이 있으면 rich() 로(목록 · 문단 그대로), 아니면 빈 줄마다 설명 문단
      if (body.some(function (l) { return /^\s*[-*•·●○◦▪‣⁃–]\s/.test(l); })) return '<div class="dv-pbody">' + rich(body.join('\n')) + '</div>';
      return body.join('\n').split(/\n\s*\n/).map(function (x) { return '<p class="dv-ptext">' + txt(x.split('\n').map(function (l) { return l.trim(); }).join(' ')) + '</p>'; }).join('');
    }
    function block(arr) { return arr.join('').trim() ? rich(arr.join('\n')) : ''; }
    return (intro.trim() ? rich(intro) : '')
      + '<ol class="dv-points">' + points.map(function (p, i) {
        return '<li><span class="dv-num">' + String(i + 1).padStart(2, '0') + '</span><div><p class="dv-ptitle">' + glue(esc(p.title)) + '</p>'
          + (p.refs ? '<p class="dv-refs">' + esc(p.refs) + '</p>' : '') + pbody(p.body) + '</div></li>';
      }).join('') + '</ol>'
      + block(mid) + (closing ? '<p class="dv-closing">' + txt(closing) + '</p>' : '') + block(after);
  }
  /** 광고 · 기도제목 — 소제목마다 칸(기도제목 칸은 분홍). 기도 소제목 규칙은 서버(functions/lib/meetingNotes.js)와 같다.
   *  translateHeads: 다른 언어 상자에서 잘 알려진 소제목(광고 · 일정 · 할 일 · 기도제목 · 감사제목)을 화면 언어로 바꿔 보여 준다 */
  var PRAYER_HEADING = /기도|감사\s*(?:제목|나눔|한\s*(?:일|것)|할\s*일|거리)|^감사(?:\s*내용|함|해요)?\s*[:：]?$|pray|thank(?:s\b|ful|sgiving(?:\s*(?:items?|topics?|points?|notes?|list|sharing|subjects?))?\s*[:：]?\s*$)|gratitude|grateful/i;
  var HEAD_MAP = { '광고': 'Announcements', '일정': 'Schedule', '할 일': 'To-do', '정한 것': 'Decided', '기도제목': 'Prayer', '기도': 'Prayer', '감사제목': 'Thanksgiving', '감사': 'Thanksgiving' };
  function headIn(h) {
    if (lang === 'en') return HEAD_MAP[h] || h;
    for (var k in HEAD_MAP) if (HEAD_MAP[k].toLowerCase() === h.toLowerCase()) return k;
    return h;
  }
  /** 미팅 기록 소제목 — 정한 것은 맨 위 넓은 강조 칸, 일정은 날짜 줄, 할 일은 담당 이름표 */
  var KEY_HEAD = /^(?:정한\s*것|정해진\s*것|결정(?:된\s*것|한\s*것|\s*사항)?|결론|(?:key\s+)?decisions?(?:\s+made)?|decided)\s*[:：]?$/i;
  var TIMELINE_HEAD = /^(?:일정|주요\s*일정|schedule|dates?|key\s+dates|timeline|calendar)\s*[:：]?$/i;
  // 일정 줄 앞 날짜: 1/4–1/8 · 4/15(목) · 12/9 (화) · 8/5–8/7(?) · 8월 말 · 12월 9–11일 · 12월 9일–12월 11일 · Late Aug · Dec 9
  var WD = '(?:\\s?\\([^)]{1,6}\\))?';   // 요일 · (?) — 앞에 빈칸 하나 있어도 된다
  var WHEN_LEAD = new RegExp('^((?:'
    + '\\d{1,2}\\/\\d{1,2}' + WD + '(?:\\s*[–~-]\\s*(?:\\d{1,2}\\/)?\\d{1,2}' + WD + ')?'
    + '|\\d{1,2}월\\s?(?:\\d{1,2}일?' + WD + '(?:\\s*[–~-]\\s*(?:\\d{1,2}월\\s?)?\\d{1,2}일' + WD + ')?|초순?|중순|하순|말)'
    + '|(?:early|mid|late|end\\s+of)[- ](?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?'
    + '|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?\\s\\d{1,2}(?:\\s*[–-]\\s*\\d{1,2})?'
    + '))(?:\\s*[:：—–-]\\s*|\\s+)(?=\\S)', 'i');
  function richNotes(text, translateHeads, meeting) {
    var secs = [], cur = { head: '', lines: [] };
    function push() { if (cur.lines.some(function (l) { return l.trim(); })) secs.push(cur); }
    String(text || '').split('\n').forEach(function (raw) {
      var m = SUB_RE.exec(raw);
      if (m) { push(); cur = { head: m[1].trim(), lines: [] }; } else cur.lines.push(raw);
    });
    push();
    return '<div class="dv-secs' + (meeting ? ' is-meeting' : '') + '"><div class="dv-secs-grid">' + secs.map(function (x) {
      var key = meeting && KEY_HEAD.test(x.head), tl = meeting && TIMELINE_HEAD.test(x.head);
      return '<section class="dv-sec' + (PRAYER_HEADING.test(x.head) ? ' is-prayer' : '') + (key ? ' is-key' : '') + (tl ? ' is-timeline' : '') + '">'
        + (x.head ? '<h5 class="dv-sec-h">' + esc(translateHeads ? headIn(x.head) : x.head) + '</h5>' : '')
        + rich(x.lines.join('\n'), { dates: true, timeline: tl, owners: meeting }) + '</section>';
    }).join('') + '</div></div>';
  }
  /* 광고 · 기도제목 칸 끝 */
  /** 올린 기록의 칸 — 화면이 영어면 영어판(en), 없으면 한국어 */
  // 한국어 화면에는 한국어판만, 영어 화면에는 영어판만 — 화면 언어판이 없으면 다른 언어 글은 머리말 붙은 상자(otherBox)에 따로 담는다
  function P(p, key) { return (lang === 'en' ? p.en && p.en[key] : p[key]) || ''; }
  function O(p, key) { return (lang === 'en' ? p[key] : p.en && p.en[key]) || ''; }
  /** 전한 사람 · 본문 장절은 두 언어가 같은 일이 많아 비어 있으면 다른 쪽을 쓴다 — 영어 화면에서는 한글이 없을 때만 */
  function PN(p, key) { var v = P(p, key), o = O(p, key); return v || (o && !(lang === 'en' && /[가-힣]/.test(o)) ? o : ''); }
  function hasAny(p, key) { return !!(P(p, key) || O(p, key)); }
  /** 이 칸들 가운데 자동 번역으로 채운 것이 있으면 작은 표시 */
  function autoLabel(p, keys) { var a = p.auto && p.auto[lang]; return a && keys.some(function (k) { return a.indexOf(k) >= 0; }) ? '<p class="dv-auto">' + esc(t('autoTr')) + '</p>' : ''; }
  function otherBox(p, inner) {
    return '<div class="dv-other-lang"><p class="dv-other-head">' + esc(t('otherOnly')) + (p.trPending ? ' ' + esc(t('trPendingNote')) : '') + '</p>' + inner + '</div>';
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

  var data = { devotions: [], total: 0 }, filter = 'all', query = '', openIds = null, shown = {}, editingId = null, loadError = '';   // openIds: 사람이 여닫은 칸(1 열림 · 0 닫힘), shown: 방금 그린 칸의 펼침 상태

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
  function postHasDev(p) { return hasAny(p, 'body') || hasAny(p, 'verseRef') || hasAny(p, 'verseText'); }
  function postHasNotes(p) { return hasAny(p, 'notes'); }
  function postHasMeeting(p) { return hasAny(p, 'meeting'); }
  function ownButtons(p) {
    if (!p.canEdit && !p.canDelete) return '';
    return '<div class="dv-actions">' + (p.editedAt ? '<span class="dv-by">' + esc(t('edited')) + '</span>' : '') + '<span class="dv-own">'
      + (p.canEdit ? '<button type="button" class="dv-edit wb-2" data-edit="' + esc(p.id) + '">' + esc(t('edit')) + '</button>' : '')
      + (p.canDelete ? '<button type="button" class="dv-del wb-2" data-del="' + esc(p.id) + '">' + esc(t('del')) + '</button>' : '') + '</span></div>';
  }
  /** 올린 기록의 디보션 부분 */
  function postDevotion(p) {
    function dev(title, speaker, ref, text, body) {
      return (title || speaker ? '<p class="dv-ptitle dv-ptitle-lead">' + esc(title) + (speaker ? '<span class="dv-speaker-inline">' + esc(speaker) + '</span>' : '') + '</p>' : '')
        + verseHtml(ref, text) + devBody(body);
    }
    // 내용이 다른 언어에만 있으면(제목만 이 언어로 쓴 경우 포함) 디보션 전체를 다른 언어 상자에
    var here = P(p, 'body') || (!O(p, 'body') && DEV_KEYS.some(function (k) { return P(p, k); }));
    if (here) return autoLabel(p, ['title', 'speaker', 'verseRef', 'verseText', 'body']) + dev(P(p, 'title'), PN(p, 'speaker'), PN(p, 'verseRef'), P(p, 'verseText'), P(p, 'body'));
    return otherBox(p, dev(O(p, 'title'), O(p, 'speaker'), O(p, 'verseRef'), O(p, 'verseText'), O(p, 'body')));
  }
  /** 올린 기록의 광고 · 기도제목 부분 */
  function postNotes(p) { return P(p, 'notes') ? autoLabel(p, ['notes']) + richNotes(P(p, 'notes')) : otherBox(p, richNotes(O(p, 'notes'), true)); }
  /** 미팅 제목 — 디보션이 없는 글이면 제목 칸이 미팅 제목(화면 언어판이 없으면 다른 언어판, 영어 화면에는 한글 제목을 쓰지 않는다) */
  function mtgTitle(p) { if (postHasDev(p)) return ''; var o = O(p, 'title'); return P(p, 'title') || (o && !(lang === 'en' && /[가-힣]/.test(o)) ? o : ''); }
  /** 올린 기록의 미팅 기록 부분 — 소제목마다 칸(광고 · 기도제목과 같은 모양). 날짜 칸 제목이 이 미팅 제목 하나뿐이면 다시 적지 않는다 */
  function postMeeting(p, cardTitle) {
    var title = mtgTitle(p) === cardTitle ? '' : mtgTitle(p), head = title ? '<p class="dv-ptitle dv-ptitle-lead">' + esc(title) + '</p>' : '';
    return P(p, 'meeting') ? autoLabel(p, ['meeting']) + head + richNotes(P(p, 'meeting'), false, true) : head + otherBox(p, richNotes(O(p, 'meeting'), true, true));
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
    $('formKo').hidden = lang !== 'ko'; $('formEn').hidden = lang !== 'en';   // 양식은 맨 위 KO · EN 을 따른다
  }

  /** 모임 날짜별로 묶기 — { date, records, posts } 를 최신 날짜부터 */
  function groupsOf(list) {
    var by = {}, order = [];
    list.forEach(function (x) { if (!by[x.date]) { by[x.date] = { date: x.date, records: [], posts: [] }; order.push(x.date); } by[x.date][x.kind === 'record' ? 'records' : 'posts'].push(x); });
    return order.sort(function (a, b) { return b.localeCompare(a); }).map(function (d) { return by[d]; });
  }
  function groupHasDev(g) { return g.records.length > 0 || g.posts.some(postHasDev); }
  function groupHasNotes(g) { return g.posts.some(postHasNotes); }
  function groupHasMeeting(g) { return g.posts.some(postHasMeeting); }
  /** 찾기용 글(칸 하나) — 그날 글 가운데 이 칸에 보이는 부분만. 날짜는 어느 칸에나 넣는다 */
  var KIND_KEYS = { devotion: ['title', 'speaker', 'verseRef', 'verseText', 'body'], notes: ['notes'], meeting: ['meeting'] };
  function kindHay(g, kind) {
    var parts = [g.date, fmtDate(g.date)];
    if (kind === 'devotion') g.records.forEach(function (r) { parts.push(haystack(r)); });
    g.posts.filter(kind === 'devotion' ? postHasDev : kind === 'notes' ? postHasNotes : postHasMeeting).forEach(function (p) {   // 그 칸이 있는 글에서만
      var keys = kind === 'meeting' && !postHasDev(p) ? ['meeting', 'title'] : KIND_KEYS[kind];
      keys.forEach(function (k) { parts.push(p[k] || '', (p.en && p.en[k]) || ''); });
    });
    return parts.join(' ').toLowerCase();
  }
  /** 그날 보이는 칸 종류 — 디보션, 광고 · 기도제목, 미팅 순서 */
  function kindsOf(g) {
    var on = function (f) { return filter === 'all' || filter === f; };
    return [on('devotion') && groupHasDev(g) ? 'devotion' : '', on('notes') && groupHasNotes(g) ? 'notes' : '', on('meeting') && groupHasMeeting(g) ? 'meeting' : ''].filter(Boolean);
  }
  /** 처음부터 펼쳐 둘 칸 — 「전체」면 가장 최근 모임의 첫 칸(디보션이 있으면 디보션), 탭을 골랐으면 그 종류의 가장 최근 칸.
      사람이 직접 여닫은 칸(openIds 에 1 · 0 으로 적힌 칸)은 이 기본값보다 먼저다. */
  function defaultKey() {
    var all = groupsOf(data.devotions).filter(function (g) { return kindsOf(g).length; });
    return all[0] ? all[0].date + '|' + kindsOf(all[0])[0] : '';
  }
  function isOpen(key, def) { return openIds && key in openIds ? !!openIds[key] : key === def; }
  /** 광고 · 기도제목 칸 제목 — 그날 글의 소제목들(일정 · 할 일 · 기도제목 …) */
  function noteHeads(g) {
    var heads = [];
    g.posts.filter(postHasNotes).forEach(function (p) {
      var mine = P(p, 'notes');   // 화면 언어판이 없으면 다른 언어판의 소제목을 화면 언어로(바꿀 수 없는 한글 소제목은 영어 화면에서 뺀다)
      (mine || O(p, 'notes')).split('\n').forEach(function (l) {
        var m = SUB_RE.exec(l), h = m && (mine ? m[1].trim() : headIn(m[1].trim()));
        if (h && !(lang === 'en' && /[가-힣]/.test(h)) && heads.indexOf(h) < 0) heads.push(h);
      });
    });
    return heads;
  }
  /** 날짜 하나의 칸들 — 디보션, 광고 · 기도제목, 미팅을 한 칸에 이어 붙이지 않고 저마다 따로 펼치는 칸으로 둔다.
      수정 · 삭제 단추는 그 글이 보이는 칸마다 둔다(글 하나가 여러 칸에 걸쳐 있어도 어느 칸에서든 고칠 수 있게).
      only: 이 종류만 그린다(「전체」의 두 열 — 왼쪽 디보션, 오른쪽 광고 · 기도제목 · 미팅). 그릴 칸이 없으면 빈 글 */
  function groupCards(g, q, def, only) {
    var uniq = function (list) { return list.filter(function (v, i, a) { return v && a.indexOf(v) === i; }).slice(0, 4); };
    var all = kindsOf(g), kinds = all.filter(function (k) { return !only || only.indexOf(k) >= 0; });
    if (!kinds.length) return '';
    // 찾는 말이 든 칸만 펼친다(어느 칸인지 가릴 수 없으면 모두). 두 열로 나눠 그려도 그날 모든 칸을 보고 고른다 — 다른 열 칸에 든 말로 이 열 칸이 열리지 않게
    var hit = q ? all.filter(function (k) { return kindHay(g, k).indexOf(q) >= 0; }) : [];
    return '<div class="dv-day" data-date="' + esc(g.date) + '">' + kinds.map(function (kind) {
      var titles = [], speakers = [], label, body;
      if (kind === 'devotion') {
        label = t('devotion');
        titles = uniq(g.records.map(function (r) { return L(r.title); }).concat(g.posts.filter(postHasDev).map(function (p) { return P(p, 'title'); })));
        speakers = g.records.map(function (r) { return L(r.speaker); }).concat(g.posts.filter(postHasDev).map(function (p) { return PN(p, 'speaker'); })).filter(Boolean);
        body = '<div class="dv-part is-dev">' + g.records.map(recordBody).join('<hr class="dv-sep">')
          + g.posts.filter(postHasDev).map(function (p, k) { return (g.records.length || k ? '<hr class="dv-sep">' : '') + postDevotion(p) + ownButtons(p); }).join('') + '</div>';
      } else if (kind === 'notes') {
        label = t('meeting');
        titles = uniq(noteHeads(g));
        body = '<div class="dv-part is-notes">' + g.posts.filter(postHasNotes).map(function (p, k) { return (k ? '<hr class="dv-sep">' : '') + postNotes(p) + ownButtons(p); }).join('') + '</div>';
      } else {
        label = t('mtg');
        titles = uniq(g.posts.filter(postHasMeeting).map(mtgTitle));
        var cardTitle = titles.join(' · ');
        body = '<div class="dv-part is-mtg">' + g.posts.filter(postHasMeeting).map(function (p, k) { return (k ? '<hr class="dv-sep">' : '') + postMeeting(p, cardTitle) + ownButtons(p); }).join('') + '</div>';
      }
      var title = titles.join(' · ') || label, key = g.date + '|' + kind;
      var open = q ? !hit.length || hit.indexOf(kind) >= 0 : isOpen(key, def);
      shown[key] = open;
      return '<details class="dv-item is-' + kind + '" data-key="' + esc(key) + '"' + (open ? ' open' : '') + '><summary>'
        + '<span class="dv-date">' + esc(fmtDate(g.date)) + '</span>'
        + '<span class="dv-title">' + esc(title) + '</span>'
        + '<span class="dv-meta">' + (speakers.length ? '<span class="dv-speaker">' + esc(speakers.join(', ')) + '</span>' : '') + (title === label ? '' : '<span class="dv-kind">' + esc(label) + '</span>') + '</span>'
        + '</summary><div class="dv-body">' + body + '</div></details>';
    }).join('') + '</div>';
  }
  /* 날짜 칸 끝 */

  function render() {
    applyText();
    $('listTitle').textContent = loadError ? t('listTitleBare') : t('listTitle', groupsOf(data.devotions).length);
    document.querySelectorAll('.dv-filter button[data-filter]').forEach(function (b) { var on = b.dataset.filter === filter; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    var q = query.trim().toLowerCase();
    var groups = groupsOf(data.devotions.filter(function (x) { return !q || haystack(x).indexOf(q) >= 0; }))
      .filter(function (g) { return filter === 'devotion' ? groupHasDev(g) : filter === 'notes' ? groupHasNotes(g) : filter === 'meeting' ? groupHasMeeting(g) : true; });
    if (!openIds) openIds = {};
    shown = {};
    var def = defaultKey();
    // 연도 → 월 → 날짜 칸. 「전체」에서는 달마다 두 열로 나눈다 — 왼쪽 디보션, 오른쪽 광고 · 기도제목 · 미팅(둘 다 최신 날짜부터).
    // 폰처럼 좁으면 두 열이 위아래로 쌓인다(디보션 먼저, 열 이름이 소제목). 탭을 고르면 예전처럼 한 줄 목록
    var html = '', curY = '', months = [];
    groups.forEach(function (g) { var ym = g.date.slice(0, 7), last = months[months.length - 1]; if (!last || last.ym !== ym) months.push(last = { ym: ym, groups: [] }); last.groups.push(g); });
    var col = function (cls, head, body) {
      return '<div class="dv-col ' + cls + (body ? '' : ' is-empty') + '"><h5 class="dv-col-h">' + esc(head) + '</h5>' + (body || '<p class="dv-col-empty">' + esc(t('colEmpty')) + '</p>') + '</div>';
    };
    months.forEach(function (mo) {
      var y = mo.ym.slice(0, 4), m = mo.ym.slice(5, 7);
      if (y !== curY) { if (curY) html += '</div></section>'; html += '<section class="dv-year"><h3 class="dv-year-title">' + esc(t('year', Number(y))) + '</h3><div class="dv-year-body">'; curY = y; }
      html += '<h4 class="dv-month-title">' + esc(t('month', Number(y), Number(m))) + '</h4>';
      if (filter !== 'all') { html += mo.groups.map(function (g) { return groupCards(g, q, def); }).join(''); return; }
      var left = mo.groups.map(function (g) { return groupCards(g, q, def, ['devotion']); }).join('');
      var right = mo.groups.map(function (g) { return groupCards(g, q, def, ['notes', 'meeting']); }).join('');
      html += '<div class="dv-cols">' + col('is-dev', t('colDev'), left) + col('is-other', t('colOther'), right) + '</div>';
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

  /** 첫 화면 공지 · 기도제목 반영이 실패했으면 짧게 알린다(모임 기록 저장은 된 것) */
  function syncNote(out, key) { var el = $('syncNote'); if (!el) return; var bad = !!(out && out.sync && out.sync.error); el.hidden = !bad; el.textContent = bad ? t(key) : ''; }

  /* 올리기 · 고치기 양식 */
  var FIELDS = { fDate: 'date', fSpeaker: 'speaker', fTitle: 'title', fVerseRef: 'verseRef', fVerseText: 'verseText', fBody: 'body', fNotes: 'notes', fMeeting: 'meeting' };
  var EN_FIELDS = { eSpeaker: 'speaker', eTitle: 'title', eVerseRef: 'verseRef', eVerseText: 'verseText', eBody: 'body', eNotes: 'notes', eMeeting: 'meeting' };   // 영어판(en)
  function openForm(item) {
    editingId = item ? item.id : null;
    Object.keys(FIELDS).forEach(function (id) { $(id).value = item ? (item[FIELDS[id]] || '') : ''; });
    Object.keys(EN_FIELDS).forEach(function (id) { $(id).value = item && item.en ? (item.en[EN_FIELDS[id]] || '') : ''; });
    if (!item) $('fDate').value = todayKst();
    $('fDate').max = todayKst();
    $('formError').textContent = '';
    $('dvFormWrap').hidden = false; $('newBtn').setAttribute('aria-expanded', 'true');
    formStart = formValue();
    applyText();
    $('dvFormWrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
    (lang === 'en' ? (item ? $('eBody') : $('eSpeaker')) : (item ? $('fBody') : $('fSpeaker'))).focus({ preventScroll: true });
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
    if (!['body', 'notes', 'meeting'].some(function (k) { return body[k] || body.en[k]; })) { $('formError').textContent = t('needBody'); return; }
    if (editingId) { body.action = 'edit'; body.id = editingId; }
    var btn = $('formSave'); btn.disabled = true; btn.textContent = t('posting');
    try {
      var out = await api('POST', API, body);
      take(out); syncNote(out, 'syncFailSave');
      var shownDate = body.date;
      // 방금 적은 칸(디보션 · 광고 · 기도제목 · 미팅)을 펼쳐서 보여 준다
      var kindsWritten = [];
      if (shownDate) {
        openIds = openIds || {};
        var wrote = function (keys) { return keys.some(function (k) { return body[k] || body.en[k]; }); };
        kindsWritten = [wrote(['body', 'verseRef', 'verseText']) ? 'devotion' : '', wrote(['notes']) ? 'notes' : '', wrote(['meeting']) ? 'meeting' : ''].filter(Boolean);
        kindsWritten.forEach(function (k) { openIds[shownDate + '|' + k] = 1; });
      }
      closeForm(); render();
      // 방금 적은 첫 칸으로 간다(지금 탭에 그 칸이 안 보이면 그날 묶음으로). 두 열이면 같은 날 묶음이 열마다 하나씩 있다
      var safeDate = shownDate && shownDate.replace(/["\\]/g, '');
      var day = safeDate && document.querySelector('.dv-day[data-date="' + safeDate + '"]');
      var el = day && (kindsWritten.map(function (k) { return document.querySelector('.dv-item[data-key="' + safeDate + '|' + k + '"]'); }).filter(Boolean)[0] || day);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) { $('formError').textContent = err.message; }
    btn.disabled = false; applyText();
  });

  // 펼침 상태 기억 — 화면이 그리면서 펼친 것(shown 과 같은 상태)과 찾는 중에 여닫은 것은 기억하지 않는다
  document.addEventListener('toggle', function (e) { var d = e.target; if (!d || !d.classList || !d.classList.contains('dv-item') || !openIds) return; var k = d.dataset.key; if (shown[k] === d.open) return; shown[k] = d.open; if (!query.trim()) openIds[k] = d.open ? 1 : 0; }, true);
  // 화면 글을 복사하면 괄호 옆의 보이지 않는 줄 바꿈 금지 문자(U+2060)는 빼고 담는다 — 그대로 붙여 넣어도 깨끗하게
  document.addEventListener('copy', function (e) {
    var sel = window.getSelection && window.getSelection(); if (!sel || sel.isCollapsed || !e.clipboardData) return;
    var list = $('dvList'); if (!list || !list.contains(sel.anchorNode)) return;
    var text = sel.toString(); if (text.indexOf(WJ) < 0) return;
    e.clipboardData.setData('text/plain', text.split(WJ).join('')); e.preventDefault();
  });
  document.addEventListener('click', async function (e) {
    var f = e.target.closest && e.target.closest('.dv-filter button[data-filter]');
    if (f) { filter = f.dataset.filter; render(); return; }
    var edit = e.target.closest && e.target.closest('.dv-edit');
    if (edit) { var item = data.devotions.filter(function (x) { return x.id === edit.dataset.edit; })[0]; if (item && okToClose()) openForm(item); return; }
    var del = e.target.closest && e.target.closest('.dv-del');
    if (del) {
      var target = data.devotions.filter(function (x) { return x.id === del.dataset.del; })[0];
      var parts = target ? [postHasDev(target) ? t('devotion') : '', postHasNotes(target) ? t('meeting') : '', postHasMeeting(target) ? t('mtg') : ''].filter(Boolean) : [];
      if (!confirm(parts.length > 1 ? t('delConfirmAll', parts.join(', ')) : t('delConfirm'))) return;
      del.disabled = true;
      try { var gone = await api('DELETE', API + '?id=' + encodeURIComponent(del.dataset.del)); take(gone); syncNote(gone, 'syncFailDel'); if (editingId === del.dataset.del) closeForm(); render(); }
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
