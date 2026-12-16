/* 업무 진행상황 — 업무관리(/portal/tasks)의 '진행상황' 탭. 김환규 선교사의 업무를 월간 캘린더 · 이 달의 할 일 · 큰 업무별 카드로 보여 준다. 보기 전용(원본은 Notion).
   API: GET /api/portal/work-status. 캘린더에는 일정(회색) · 할 일(작업일, 파랑) · 마감(빨강) · 쉬는 날을 함께 그린다.
   볼 수 있는 사람은 functions/lib/portalAccess.js 의 TOOL_VIEWERS['/portal/work-status'] 에서 정한다(옛 주소 /portal/work-status 는 이 탭으로 넘어온다).
   tasks.js 가 window.WolkoWorkStatus.allowed() 로 탭을 보일지 정하고, 탭을 열 때 open() 을 부른다. 로그인 · 언어 바꾸기는 업무관리 화면이 맡는다. */
(function () {
  'use strict';
  var TOKEN_KEY = 'wolko-hub-token', TOOL = '/portal/work-status';
  var $ = function (id) { return document.getElementById(id); };
  var lang = 'ko';
  try { lang = localStorage.getItem('wolkoCarLang') === 'en' ? 'en' : 'ko'; } catch (e) { /* 기본 한국어 */ }
  var data = null, pending = null, gen = 0, opened = false, failed = false;   // failed: 마지막으로 읽기에 실패해 오류 안내를 보이는 중
  var cursor = '', selectedDay = '';

  var T = {
    ko: {
      pageTitle: '업무 진행상황', loading: '불러오는 중…', retry: '다시 불러오기', refresh: '새로고침',
      today: '오늘', prev: '이전', next: '다음',
      treeTitle: '전체 업무',
      sub: '김환규 선교사 · 화–금 10:00–16:30', updated: '업데이트', source: '원본: Notion 「WOLKO 업무 관리」 · 이 화면은 보기 전용입니다',
      stale: 'Notion 에 잠시 연결되지 않아 마지막으로 읽은 자료를 보여 드립니다.',
      calOff: '캘린더가 연결되지 않아 일정은 보이지 않습니다.', calErr: '캘린더를 읽지 못해 일정은 보이지 않습니다.', offErr: 'Notion 「업무 쉬는 날」을 읽지 못했습니다.',
      monthTitle: function (y, m) { return y + '년 ' + m + '월'; },
      thisWeek: '이번 주', available: '가용', planned: '계획', done: '완료', of: '중', offWeek: '쉬는 주',
      overload: '계획이 가용 시간보다 많아요',
      todoMonth: '이 달의 할 일',
      noTodo: '계획된 할 일이 없습니다.', overdue: '지난 마감', noDateHint: '작업일이 없는 할 일은 캘린더에 안 보이고 이 목록에만 보여요.',
      keyEvent: '일정', keyTask: '할 일', keyDue: '마감', keyOff: '쉬는 날',
      dueDate: function (d) { return md(d) + ' 마감'; }, offHalf: { '오전': '오전 쉼', '오후': '오후 쉼' },
      aOffday: '쉬는 날 마감', aWeekend: '근무일 아닌 날 마감', aEvent: '행사 날 마감', more: function (n) { return '+' + n + '개'; },
      emptyTree: '아직 업무가 없습니다.', noSub: '세부 업무는 아직 없어요', due: '마감', doneAt: '완료', h: 'h',
      st: { '예정': '예정', '진행 중': '진행 중', '보류': '보류', '완료': '완료' },
      errSetupT: 'Notion 연결을 기다리는 중', errSetup: '포탈에 Notion 토큰(NOTION_TOKEN)이 아직 설정되지 않았습니다. 설정되면 바로 보입니다.',
      errViewersT: '정해진 분만 볼 수 있는 화면이에요', errViewers: '진행상황은 김환규 선교사 · Jacob Morse · 사무엘 선교사만 볼 수 있습니다.',
      errAccessT: 'Notion 데이터베이스에 접근할 수 없습니다', errAccess: 'Notion 「WOLKO 업무 관리」 페이지에 포탈용 통합이 연결되어 있는지 확인해 주세요.',
      errAuthT: '다시 로그인해 주세요', errAuth: '포탈 로그인이 끝났습니다. 페이지를 다시 열어 로그인해 주세요.',
      errT: '불러오지 못했습니다', err: '잠시 뒤 다시 시도해 주세요.', wd: ['일', '월', '화', '수', '목', '금', '토'],
    },
    en: {
      pageTitle: 'Work Status', loading: 'Loading…', retry: 'Try again', refresh: 'Refresh',
      today: 'Today', prev: 'Prev', next: 'Next',
      treeTitle: 'All work',
      sub: 'Hwankyu Kim · Tue–Fri 10:00–16:30', updated: 'Updated', source: 'Source: Notion “WOLKO 업무 관리” · this view is read-only',
      stale: 'Notion is briefly unreachable, so this shows the last data read.',
      calOff: 'Calendar is not connected, so events are not shown.', calErr: 'Could not read the calendar, so events are not shown.', offErr: 'Could not read the Notion days-off list.',
      monthTitle: function (y, m) { return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1] + ' ' + y; },
      thisWeek: 'This week', available: 'available', planned: 'planned', done: 'done', of: 'of', offWeek: 'Week off',
      overload: 'More planned than available',
      todoMonth: 'This month',
      noTodo: 'Nothing planned.', overdue: 'Past due', noDateHint: 'Tasks without a work date are not on the calendar, only in this list.',
      keyEvent: 'Event', keyTask: 'Task', keyDue: 'Due', keyOff: 'Day off',
      dueDate: function (d) { return 'Due ' + md(d); }, offHalf: { '오전': 'Morning off', '오후': 'Afternoon off' },
      aOffday: 'Due on a day off', aWeekend: 'Due on a non-work day', aEvent: 'Due on an event day', more: function (n) { return '+' + n + ' more'; },
      emptyTree: 'No work yet.', noSub: 'No detailed tasks yet', due: 'Due', doneAt: 'Done', h: 'h',
      st: { '예정': 'Planned', '진행 중': 'In progress', '보류': 'On hold', '완료': 'Done' },
      errSetupT: 'Waiting for Notion', errSetup: 'The portal does not have a Notion token (NOTION_TOKEN) yet. It will show as soon as it is set.',
      errViewersT: 'This view is for selected people', errViewers: 'Only Hwankyu Kim, Jacob Morse and Samuel Song can see Work Status.',
      errAccessT: 'Cannot reach the Notion database', errAccess: 'Check that the portal integration is connected to the Notion page “WOLKO 업무 관리”.',
      errAuthT: 'Please sign in again', errAuth: 'Your portal sign-in has ended. Reopen the page and sign in.',
      errT: 'Could not load', err: 'Please try again in a moment.', wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    },
  };
  var t = function (k) { return T[lang][k] != null ? T[lang][k] : T.ko[k]; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var pct = function (v) { return v == null ? '–' : Math.round(v * 100) + '%'; };
  var fmtH = function (v) { return (Math.round((v || 0) * 10) / 10) + t('h'); };
  var md = function (d) { if (!d) return ''; var p = d.split('-'); return Number(p[1]) + '/' + Number(p[2]); };
  var DAY = 86400000;
  var addDays = function (d, n) { return new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10); };
  var dow = function (d) { return new Date(d + 'T00:00:00Z').getUTCDay(); };
  var wd = function (d) { return t('wd')[dow(d)]; };
  var mondayOf = function (d) { return addDays(d, -((dow(d) + 6) % 7)); };
  var isMobile = function () { return window.matchMedia('(max-width: 760px)').matches; };
  var WORK_DOW = [2, 3, 4, 5];
  var token = function () { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } };
  var shown = function () { var p = $('statusPane'); return !!p && !p.hidden; };

  /** 이 계정이 진행상황을 볼 수 있는지 — /api/hub/me 의 tools · deniedTools(wolko-access.js 와 같은 기준, 같은 저장 값) */
  var canSee = function (me) {
    if (!me || typeof me !== 'object') return false;
    if (Array.isArray(me.deniedTools) && me.deniedTools.indexOf(TOOL) >= 0) return false;
    return !Array.isArray(me.tools) || me.tools.indexOf(TOOL) >= 0;
  };
  function allowed() {
    var tok = token();
    if (!tok) return Promise.resolve(false);
    var key = 'wolko-hub-me:' + tok.slice(-16), cached = null;
    try { cached = JSON.parse(sessionStorage.getItem(key) || 'null'); } catch (e) { cached = null; }
    return fetch('/api/hub/me', { headers: { Authorization: 'Bearer ' + tok } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (me) {
        if (!me) return canSee(cached);
        try { sessionStorage.setItem(key, JSON.stringify(me)); } catch (e) { /* 저장 안 돼도 괜찮다 */ }
        return canSee(me);
      })
      .catch(function () { return canSee(cached); });   // 서버에 못 물으면 저장된 값으로(자료는 서버가 따로 막는다)
  }

  function show(which) {
    $('wsLoad').hidden = which !== 'loading';
    $('wsError').hidden = which !== 'error';
    $('wsApp').hidden = which !== 'app';
  }
  function applyStatic() {
    document.querySelectorAll('#statusPane [data-t]').forEach(function (el) { var v = t(el.dataset.t); if (typeof v === 'string') el.textContent = v; });
  }

  /* ── 불러오기: 한 번에 하나만, 오래된 응답은 버린다 ── */
  function load(fresh) {
    if (pending) return pending;
    var my = ++gen;
    var tok = token();
    if (!tok) { showError('auth'); return Promise.resolve(); }
    var mine = pending = fetch('/api/portal/work-status' + (fresh ? '?fresh=1' : ''), { headers: { Authorization: 'Bearer ' + tok } })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (body) { return { res: res, body: body }; }); })
      .then(function (r) {
        if (my !== gen) return;
        if (r.res.status === 401) { showError('auth'); return; }   // 다시 로그인은 업무관리 화면이 맡는다(여기서 다시 부르지 않는다)
        if (!r.res.ok) { showError(r.body.code, r.body.code === 'tool_viewers_only' ? '' : ['HTTP ' + r.res.status, r.body.code, r.body.reason].filter(Boolean).join(' · ')); return; }
        data = r.body; failed = false;
        if (!cursor) cursor = data.today;
        show('app'); render();
      })
      .catch(function () { if (my === gen) showError(); })
      .finally(function () { if (pending === mine) pending = null; });
    return pending;
  }
  function showError(code, reason) {
    var k = code === 'auth' ? 'errAuth' : code === 'notion_not_configured' ? 'errSetup' : code === 'notion_access' ? 'errAccess' : code === 'tool_viewers_only' ? 'errViewers' : 'err';
    $('wsErrorTitle').textContent = t(k + 'T'); $('wsErrorText').textContent = t(k) + (reason ? ' (' + reason + ')' : '');
    $('wsRetry').hidden = code === 'auth' || code === 'tool_viewers_only';
    failed = true;
    show('error');
  }

  /* ── 자료 정리 ── */
  /** 아래 업무가 없는 업무(실제로 하는 일)와 그 위 업무 이름들 */
  function leavesWithPath() {
    var out = [];
    (function walk(list, path) {
      list.forEach(function (n) {
        if (n.children && n.children.length) walk(n.children, path.concat(n.title)); else out.push({ n: n, path: path, area: path[0] || n.title });
      });
    })(data.tree || [], []);
    return out;
  }
  var inRange = function (d, a, b) { return !!d && d >= a && d <= b; };
  var overlaps = function (a1, b1, a2, b2) { return !!a1 && a1 <= b2 && (b1 || a1) >= a2; };
  function offName(d) { var o = (data.offDays || []).find(function (x) { return x.date === d; }); return o ? o.name : ''; }
  function halfOf(d) { return (data.halves || []).filter(function (h) { return h.date === d; }).map(function (h) { return h.kind; }); }
  function alertMap() { var m = {}; (data.alerts || []).forEach(function (a) { if (a.taskId) (m[a.taskId] = m[a.taskId] || []).push(a); }); return m; }

  /** 하루 칸에 들어갈 것: 종일 일정 · 시간 일정 · 할 일(작업일) · 마감.
   *  여러 날 이어지는 종일 일정은 시작일과 줄의 첫 칸(rowStart)에만 적어 칸마다 되풀이되지 않게 한다 */
  function itemsOn(d, leaves, rowStart) {
    var items = [];
    (data.calendarItems || []).forEach(function (e) {
      if (!inRange(d, e.from, e.to)) return;
      if (e.allDay && e.to > e.from && d !== e.from && d !== rowStart) return;
      var span = e.allDay && e.to > e.from ? ' (–' + md(e.to) + ')' : '';
      items.push({ kind: 'event', text: (e.allDay ? '' : e.start + ' ') + e.summary + span, sort: e.allDay ? '0' : '1' + e.start });
    });
    leaves.forEach(function (l) {
      var n = l.n;
      if (n.workFrom && inRange(d, n.workFrom, n.workTo || n.workFrom)) items.push({ kind: 'task', text: n.title, done: n.status === '완료', sort: '2' });
      if (n.due === d && n.status !== '완료') items.push({ kind: 'due', text: n.title, sort: '3' });
    });
    return items.sort(function (a, b) { return a.sort.localeCompare(b.sort); });
  }
  function chip(i) { return '<div class="ws-chip ws-chip-' + i.kind + (i.done ? ' ws-chip-done' : '') + '" title="' + esc(i.text) + '">' + (i.kind === 'due' ? '<b>' + esc(t('keyDue')) + '</b> ' : '') + esc(i.text) + '</div>'; }

  /* ── 그리기 ── */
  function render() {
    applyStatic();
    if (!data) return;
    $('wsSub').textContent = t('sub');
    $('wsStale').hidden = !data.stale; $('wsStale').textContent = data.stale ? t('stale') : '';
    var leaves = leavesWithPath();
    renderMonth(leaves);
    $('wsPrev').disabled = !canMove(-1); $('wsNext').disabled = !canMove(1);
    renderTodo(leaves);
    $('wsKey').innerHTML = [['event', 'keyEvent'], ['task', 'keyTask'], ['due', 'keyDue'], ['off', 'keyOff']].map(function (k) { return '<span><i class="ws-sw ws-sw-' + k[0] + '"></i>' + esc(t(k[1])) + '</span>'; }).join('');
    renderAreas();
    var foot = [t('updated') + ' ' + new Date(data.updatedAt).toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }), t('source')];
    if (data.calendar === 'off') foot.push(t('calOff'));
    if (data.calendar === 'error') foot.push(t('calErr'));
    if (data.offDaysSource === 'error') foot.push(t('offErr'));
    $('wsFoot').textContent = foot.join(' · ');
  }

  /** 이번 주 한 줄 요약: 가용 · 계획 · 완료 */
  function weekSummary(mon) {
    var r = (data.weeks || []).find(function (w) { return w.week === mon; });
    if (!r) return { text: '', over: false };
    if (!r.workDays) return { text: t('offWeek'), over: false };
    var parts = lang === 'en'
      ? [fmtH(r.capacity) + ' ' + t('available'), fmtH(r.planHours) + ' ' + t('planned'), r.done + ' ' + t('of') + ' ' + r.planned + ' ' + t('done')]
      : [t('available') + ' ' + fmtH(r.capacity), t('planned') + ' ' + fmtH(r.planHours), r.planned + '개 ' + t('of') + ' ' + r.done + '개 ' + t('done')];
    return { text: parts.join(' · '), over: r.planHours > r.capacity };
  }

  function renderMonth(leaves) {
    var y = Number(cursor.slice(0, 4)), m = Number(cursor.slice(5, 7)), first = cursor.slice(0, 8) + '01', ym = cursor.slice(0, 7);
    $('wsCalTitle').textContent = t('monthTitle')(y, m);
    var sum = weekSummary(mondayOf(data.today));
    $('wsCalSummary').innerHTML = sum.text ? esc(t('thisWeek')) + ' · ' + esc(sum.text) + (sum.over ? ' <b class="ws-over">' + esc(t('overload')) + '</b>' : '') : '';
    var start = mondayOf(first), cells = '', wdh = '';
    [1, 2, 3, 4, 5, 6, 0].forEach(function (w) { wdh += '<span class="ws-mh' + (WORK_DOW.indexOf(w) < 0 ? ' ws-mh-rest' : '') + '">' + esc(t('wd')[w]) + '</span>'; });
    for (var i = 0; i < 42; i++) {
      var d = addDays(start, i);
      if (i % 7 === 0 && i > 0 && d.slice(0, 7) > ym) break;   // 다음 달로 넘어간 줄은 그리지 않는다
      var items = itemsOn(d, leaves, addDays(start, i - (i % 7))), off = offName(d), rest = WORK_DOW.indexOf(dow(d)) < 0;
      halfOf(d).forEach(function (h) { items.unshift({ kind: 'off', text: t('offHalf')[h] }); });
      if (off) items.unshift({ kind: 'off', text: off });
      var cls = 'ws-mcell' + (d.slice(0, 7) !== ym ? ' ws-mout' : '') + (rest ? ' ws-mrest' : '') + (off ? ' ws-off' : '') + (d === data.today ? ' ws-today' : '') + (d === selectedDay ? ' ws-msel' : '');
      var maxShow = isMobile() ? 0 : 2;
      var marks = isMobile()
        ? '<span class="ws-dots">' + ['off', 'event', 'task', 'due'].filter(function (k) { return items.some(function (x) { return x.kind === k; }); }).map(function (k) { return '<i class="ws-dot ws-dot-' + k + '"></i>'; }).join('') + '</span>'
        : items.slice(0, maxShow).map(function (x) { return '<span class="ws-mchip ws-chip-' + x.kind + (x.done ? ' ws-chip-done' : '') + '">' + esc(x.text) + '</span>'; }).join('') + (items.length > maxShow ? '<span class="ws-mmore">' + esc(t('more')(items.length - maxShow)) + '</span>' : '');
      cells += '<button type="button" class="' + cls + '" data-day="' + d + '" aria-pressed="' + (d === selectedDay) + '" aria-label="' + esc(md(d) + ' (' + wd(d) + ')' + (off ? ', ' + off : '') + (items.length ? ', ' + items.map(function (x) { return x.text; }).join(', ') : '')) + '"><span class="ws-mnum">' + Number(d.slice(8)) + '</span>' + marks + '</button>';
    }
    $('wsCalBody').innerHTML = '<div class="ws-month"><div class="ws-mhead">' + wdh + '</div><div class="ws-mgrid">' + cells + '</div></div>';
    renderDayDetail(leaves);
  }

  function renderDayDetail(leaves) {
    var box = $('wsDayDetail');
    if (!selectedDay) { box.hidden = true; return; }
    var items = itemsOn(selectedDay, leaves, selectedDay), off = offName(selectedDay);
    halfOf(selectedDay).forEach(function (h) { items.unshift({ kind: 'off', text: t('offHalf')[h] }); });
    box.hidden = false;
    box.innerHTML = '<p class="ws-dd-title">' + esc(md(selectedDay) + ' (' + wd(selectedDay) + ')') + (off ? ' · ' + esc(off) : '') + '</p>'
      + (items.length ? items.map(chip).join('') : '<p class="ws-empty">' + esc(t('noTodo')) + '</p>');
  }

  /** 할 일 목록 — 보고 있는 달에 계획 · 작업 · 마감이 걸린 업무를 큰 업무별로 */
  function renderTodo(leaves) {
    var a = cursor.slice(0, 8) + '01', b = addDays(addDays(a, 32).slice(0, 8) + '01', -1), title = t('todoMonth');
    var alerts = alertMap();
    var pick = leaves.filter(function (l) {
      var n = l.n;
      return (n.planWeek && n.planWeek >= mondayOf(a) && n.planWeek <= b) || overlaps(n.workFrom, n.workTo, a, b) || inRange(n.due, a, b);
    });
    var showOverdue = a <= data.today && data.today <= b;   // 오늘이 든 달에서만 지난 마감을 위에 모은다
    var overdue = showOverdue ? leaves.filter(function (l) { return l.n.due && l.n.due < data.today && l.n.status !== '완료' && pick.indexOf(l) < 0; }) : [];
    var done = pick.filter(function (l) { return l.n.status === '완료'; }).length;
    $('wsTodoTitle').textContent = title;
    $('wsTodoCount').textContent = pick.length ? (lang === 'en' ? done + ' / ' + pick.length + ' ' + t('done') : pick.length + '개 중 ' + done + '개 ' + t('done')) : '';
    pick.sort(function (x, y) { return String(x.n.due || x.n.workFrom || '9').localeCompare(String(y.n.due || y.n.workFrom || '9')); });
    var groups = [], byArea = {};
    pick.forEach(function (l) { var key = l.path.join(' · ') || l.area; if (!byArea[key]) { byArea[key] = []; groups.push(key); } byArea[key].push(l); });
    var row = function (l) { return todoRow(l.n, alerts); };
    var html = '';
    if (overdue.length) html += '<p class="ws-group ws-red">' + esc(t('overdue')) + '</p><ul class="ws-todos">' + overdue.map(row).join('') + '</ul>';
    html += groups.map(function (g) { return '<p class="ws-group">' + esc(g) + '</p><ul class="ws-todos">' + byArea[g].map(row).join('') + '</ul>'; }).join('');
    if (!pick.length && !overdue.length) html = '<p class="ws-empty">' + esc(t('noTodo')) + '</p>';
    if (pick.some(function (l) { return !l.n.workFrom; })) html += '<p class="ws-note">' + esc(t('noDateHint')) + '</p>';
    $('wsTodoList').innerHTML = html;
  }

  /** 할 일 한 줄 — 상태 칸 · 이름 · 마감/작업일/시간/경고 (이 달의 할 일과 전체 업무 카드가 같이 쓴다) */
  function todoRow(n, alerts) {
    var isDone = n.status === '완료', meta = [], warn = ((alerts || {})[n.id] || []).filter(function (x) { return x.kind !== 'overdue' && x.kind !== 'overload'; });
    if (n.due && !isDone) meta.push('<span class="ws-red">' + esc(t('dueDate')(n.due)) + '</span>');
    if (n.workFrom && !isDone) meta.push(esc(md(n.workFrom) + (n.workTo && n.workTo !== n.workFrom ? '–' + md(n.workTo) : '')));
    if (n.hours) meta.push(esc(fmtH(n.hours)));
    if (isDone) meta.push(esc(t('st')['완료'] + (n.doneAt ? ' ' + md(n.doneAt) : '')));
    else if (n.status === '보류') meta.push('<span class="ws-warn">' + esc(t('st')['보류']) + '</span>');
    warn.forEach(function (x) { var w = { offday: t('aOffday'), weekend: t('aWeekend'), event: t('aEvent') }[x.kind]; if (w) meta.push('<span class="ws-warn">' + esc(w) + '</span>'); });
    return '<li class="ws-todo' + (isDone ? ' ws-todo-done' : '') + '"><span class="ws-box' + (isDone ? ' ws-box-on' : n.status === '진행 중' ? ' ws-box-mid' : '') + '" aria-hidden="true"></span>'
      + '<span class="ws-todo-name">' + esc(n.title) + '<span class="ws-sr"> — ' + esc(t('st')[n.status] || n.status) + '</span>' + (n.memo ? '<span class="ws-memo">' + esc(n.memo) + '</span>' : '') + '</span>'
      + (meta.length ? '<span class="ws-todo-meta">' + meta.join('<span class="ws-sep"> · </span>') + '</span>' : '') + '</li>';
  }
  /** 아래 업무가 없는 업무(실제로 하는 일)만 순서대로 */
  function leavesUnder(n) { return n.children && n.children.length ? n.children.reduce(function (acc, c) { return acc.concat(leavesUnder(c)); }, []) : [n]; }
  function progHtml(p, small) {
    return '<span class="ws-prog' + (small ? ' ws-prog-sm' : '') + '"><span class="ws-track"><span class="ws-fill" style="width:' + Math.round((p || 0) * 100) + '%"></span></span><span class="ws-prog-n">' + pct(p) + '</span></span>';
  }
  /** 전체 업무 — 큰 업무마다 카드 하나: 진행 막대, 그 아래 하위 업무별 세부 업무 목록(늘 펼쳐 둔다) */
  function areaCard(n, alerts) {
    var leaves = leavesUnder(n), done = leaves.filter(function (x) { return x.status === '완료'; }).length;
    var kids = n.children || [], hasKids = function (c) { return !!(c.children && c.children.length); };
    // 하위 업무 중 세부 업무가 있는 것이 하나라도 있으면 하위 업무마다 제목을 단다(세부 업무가 없는 하위 업무가 앞 목록에 섞여 보이지 않게).
    // 모두 세부 업무가 없으면 하위 업무 자체를 체크 목록으로 보여 준다.
    var body = kids.some(hasKids)
      ? kids.map(function (c) {
        var sub = '<div class="ws-subarea"><p class="ws-subhead"><span class="ws-subname"><span class="ws-num">' + esc(c.num) + '</span>' + esc(c.title) + '</span>' + progHtml(c.progress, true) + '</p>';
        if (hasKids(c)) return sub + '<ul class="ws-todos">' + leavesUnder(c).map(function (x) { return todoRow(x, alerts); }).join('') + '</ul></div>';
        return sub + '<p class="ws-area-note">' + esc([t('st')[c.status] || c.status, c.memo, c.due ? t('dueDate')(c.due) : '', t('noSub')].filter(Boolean).join(' · ')) + '</p></div>';
      }).join('')
      : '<ul class="ws-todos">' + kids.map(function (x) { return todoRow(x, alerts); }).join('') + '</ul>';
    var head = '<article class="ws-area"><div class="ws-area-head"><h3 class="ws-area-name"><span class="ws-num">' + esc(n.num) + '</span>' + esc(n.title) + '</h3>';
    if (!kids.length) {   // 아직 세부 업무가 없는 큰 업무: 이름을 되풀이하지 않고 상태 · 메모만(막대는 늘 둔다)
      return head + '<span class="ws-count">' + esc(t('st')[n.status] || n.status) + '</span></div>' + progHtml(n.progress, false)
        + '<p class="ws-area-note">' + esc([n.memo, n.due ? t('dueDate')(n.due) : '', t('noSub')].filter(Boolean).join(' · ')) + '</p></article>';
    }
    return head + '<span class="ws-count">' + esc(lang === 'en' ? done + ' / ' + leaves.length + ' ' + t('done') : leaves.length + '개 중 ' + done + '개 ' + t('done')) + '</span></div>'
      + progHtml(n.progress, false) + body + '</article>';
  }
  function renderAreas() {
    var alerts = alertMap(), tree = data.tree || [];
    $('wsAreas').innerHTML = tree.map(function (n) { return areaCard(n, alerts); }).join('') || '<p class="ws-empty">' + esc(t('emptyTree')) + '</p>';
  }

  /* ── 이동: 자료가 있는 기간(data.window) 안에서만 ── */
  function clampCursor(d) {
    if (!data || !data.window) return d;
    return d < data.window.from ? data.window.from : d > data.window.to ? data.window.to : d;
  }
  function stepped(step) {
    var y = Number(cursor.slice(0, 4)), m = Number(cursor.slice(5, 7)) + step;
    if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; }
    return clampCursor(y + '-' + String(m).padStart(2, '0') + '-15');
  }
  function periodOf(d) { return d.slice(0, 7); }
  /** 자료 끝에 닿아 더 넘길 수 없으면 false */
  function canMove(step) { return !!data && periodOf(stepped(step)) !== periodOf(cursor); }
  function move(step) {
    if (!canMove(step)) return;
    cursor = stepped(step); selectedDay = ''; render();
  }

  /* ── 이벤트 ── */
  function bind() {
    $('wsPrev').addEventListener('click', function () { move(-1); });
    $('wsNext').addEventListener('click', function () { move(1); });
    $('wsToday').addEventListener('click', function () { if (!data) return; cursor = data.today; selectedDay = ''; render(); });
    $('wsCalBody').addEventListener('click', function (e) {
      var c = e.target.closest('.ws-mcell'); if (!c) return;
      selectedDay = selectedDay === c.dataset.day ? '' : c.dataset.day; render();
    });
    $('wsRefresh').addEventListener('click', function () { load(true); });
    $('wsRetry').addEventListener('click', function () { show('loading'); load(true); });
    var rz, wasMobile = isMobile();
    window.addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { var now = isMobile(); if (now !== wasMobile) { wasMobile = now; if (data && shown()) render(); } }, 150); });
  }

  /** 탭을 열 때 — 처음 한 번은 불러오고, 그 뒤로는 그대로 둔다(새로고침 단추로 새로 읽는다) */
  function open() {
    if (!$('statusPane')) return;
    if (!opened) { opened = true; bind(); applyStatic(); show('loading'); load(false); return; }
    if (pending) return;
    if (!data || failed) { show('loading'); load(!!data); return; }   // 앞서 못 불러왔으면(다시 로그인한 뒤 등) 다시 읽는다
    show('app'); render();
  }

  window.WolkoWorkStatus = { allowed: allowed, open: open, canSee: canSee };
})();
