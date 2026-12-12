/* 업무 진행상황(/portal/work-status) — 김환규 선교사의 업무를 캘린더(주간 · 월간)와 할 일 목록으로 보여 준다. 보기 전용(원본은 Notion).
   API: GET /api/portal/work-status. 캘린더에는 일정(회색) · 할 일(작업일, 파랑) · 마감(빨강) · 쉬는 날을 함께 그린다. */
(function () {
  'use strict';
  var TOKEN_KEY = 'wolko-hub-token';
  var $ = function (id) { return document.getElementById(id); };
  var lang = 'ko';
  try { lang = localStorage.getItem('wolkoCarLang') === 'en' ? 'en' : 'ko'; } catch (e) { /* 기본 한국어 */ }
  var data = null, open = {}, pending = null, gen = 0;
  var view = 'week', cursor = '', selectedDay = '', allOpen = false;
  try { view = localStorage.getItem('wolkoWorkView') === 'month' ? 'month' : 'week'; } catch (e) { /* 기본 주간 */ }

  var T = {
    ko: {
      pageTitle: '업무 진행상황', loading: '불러오는 중…', loginTitle: '포탈 로그인', loginHelp: 'WOLKO 포탈 계정으로 로그인해 주세요.',
      email: '이메일', password: '비밀번호', loginBtn: '로그인하고 계속하기', loginFail: '로그인하지 못했습니다.', retry: '다시 불러오기', refresh: '새로고침',
      viewWeek: '주간', viewMonth: '월간', today: '오늘', prev: '이전', next: '다음',
      treeTitle: '전체 업무', expandAll: '모두 펼치기', collapseAll: '모두 접기', expandOne: '펼치기', collapseOne: '접기',
      sub: '김환규 선교사 · 화–금 10:00–16:30', updated: '업데이트', source: '원본: Notion 「WOLKO 업무 관리」 · 이 페이지는 보기 전용입니다',
      stale: 'Notion 에 잠시 연결되지 않아 마지막으로 읽은 자료를 보여 드립니다.',
      calOff: '캘린더가 연결되지 않아 일정은 보이지 않습니다.', calErr: '캘린더를 읽지 못해 일정은 보이지 않습니다.', offErr: 'Notion 「업무 쉬는 날」을 읽지 못했습니다.',
      weekTitle: function (mon) { var d = new Date(addDays(mon, 1) + 'T00:00:00Z'); return (d.getUTCMonth() + 1) + '월 ' + weekOfMonth(mon) + '주차'; },
      monthTitle: function (y, m) { return y + '년 ' + m + '월'; },
      available: '가용', planned: '계획', done: '완료', of: '중', offWeek: '쉬는 주',
      overload: '계획이 가용 시간보다 많아요',
      todoWeek: '이번 주 할 일', todoThatWeek: '이 주의 할 일', todoMonth: '이 달의 할 일',
      noTodo: '계획된 할 일이 없습니다.', overdue: '지난 마감', noDateHint: '작업일이 없는 할 일은 캘린더에 안 보이고 이 목록에만 보여요.',
      keyEvent: '일정', keyTask: '할 일', keyDue: '마감', keyOff: '쉬는 날',
      dueOn: function (d) { return wd(d) + ' 마감'; }, dueDate: function (d) { return md(d) + ' 마감'; }, offHalf: { '오전': '오전 쉼', '오후': '오후 쉼' },
      aOffday: '쉬는 날 마감', aWeekend: '근무일 아닌 날 마감', aEvent: '행사 날 마감', more: function (n) { return '+' + n + '개'; },
      emptyTree: '아직 업무가 없습니다.', due: '마감', doneAt: '완료', h: 'h',
      st: { '예정': '예정', '진행 중': '진행 중', '보류': '보류', '완료': '완료' },
      errSetupT: 'Notion 연결을 기다리는 중', errSetup: '포탈에 Notion 토큰(NOTION_TOKEN)이 아직 설정되지 않았습니다. 설정되면 바로 보입니다.',
      errAccessT: 'Notion 데이터베이스에 접근할 수 없습니다', errAccess: 'Notion 「WOLKO 업무 관리」 페이지에 포탈용 통합이 연결되어 있는지 확인해 주세요.',
      errT: '불러오지 못했습니다', err: '잠시 뒤 다시 시도해 주세요.', wd: ['일', '월', '화', '수', '목', '금', '토'],
    },
    en: {
      pageTitle: 'Work Status', loading: 'Loading…', loginTitle: 'Portal sign-in', loginHelp: 'Sign in with your WOLKO portal account.',
      email: 'Email', password: 'Password', loginBtn: 'Sign in', loginFail: 'Could not sign in.', retry: 'Try again', refresh: 'Refresh',
      viewWeek: 'Week', viewMonth: 'Month', today: 'Today', prev: 'Prev', next: 'Next',
      treeTitle: 'All work', expandAll: 'Expand all', collapseAll: 'Collapse all', expandOne: 'Expand', collapseOne: 'Collapse',
      sub: 'Hwankyu Kim · Tue–Fri 10:00–16:30', updated: 'Updated', source: 'Source: Notion “WOLKO 업무 관리” · this page is view-only',
      stale: 'Notion is briefly unreachable, so this shows the last data read.',
      calOff: 'Calendar is not connected, so events are not shown.', calErr: 'Could not read the calendar, so events are not shown.', offErr: 'Could not read the Notion days-off list.',
      weekTitle: function (mon) { var tue = addDays(mon, 1); return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(tue.slice(5, 7)) - 1] + ' week ' + weekOfMonth(mon); },
      monthTitle: function (y, m) { return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1] + ' ' + y; },
      available: 'available', planned: 'planned', done: 'done', of: 'of', offWeek: 'Week off',
      overload: 'More planned than available',
      todoWeek: 'This week', todoThatWeek: 'That week', todoMonth: 'This month',
      noTodo: 'Nothing planned.', overdue: 'Past due', noDateHint: 'Tasks without a work date are not on the calendar, only in this list.',
      keyEvent: 'Event', keyTask: 'Task', keyDue: 'Due', keyOff: 'Day off',
      dueOn: function (d) { return 'Due ' + wd(d); }, dueDate: function (d) { return 'Due ' + md(d); }, offHalf: { '오전': 'Morning off', '오후': 'Afternoon off' },
      aOffday: 'Due on a day off', aWeekend: 'Due on a non-work day', aEvent: 'Due on an event day', more: function (n) { return '+' + n + ' more'; },
      emptyTree: 'No work yet.', due: 'Due', doneAt: 'Done', h: 'h',
      st: { '예정': 'Planned', '진행 중': 'In progress', '보류': 'On hold', '완료': 'Done' },
      errSetupT: 'Waiting for Notion', errSetup: 'The portal does not have a Notion token (NOTION_TOKEN) yet. It will show as soon as it is set.',
      errAccessT: 'Cannot reach the Notion database', errAccess: 'Check that the portal integration is connected to the Notion page “WOLKO 업무 관리”.',
      errT: 'Could not load', err: 'Please try again in a moment.', wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    },
  };
  var t = function (k) { return T[lang][k] != null ? T[lang][k] : T.ko[k]; };
  var STATUS_COLOR = { '예정': '#9aabb4', '진행 중': '#007ea1', '보류': '#e0a526', '완료': '#22a06b' };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var pct = function (v) { return v == null ? '–' : Math.round(v * 100) + '%'; };
  var fmtH = function (v) { return (Math.round((v || 0) * 10) / 10) + t('h'); };
  var md = function (d) { if (!d) return ''; var p = d.split('-'); return Number(p[1]) + '/' + Number(p[2]); };
  var DAY = 86400000;
  var addDays = function (d, n) { return new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10); };
  var dow = function (d) { return new Date(d + 'T00:00:00Z').getUTCDay(); };
  var wd = function (d) { return t('wd')[dow(d)]; };
  var mondayOf = function (d) { return addDays(d, -((dow(d) + 6) % 7)); };
  /** 그 주(화요일 기준)가 그 달의 몇째 주인지 */
  /** 몇째 주인지: 제목의 달을 화요일로 정하므로 번호도 화요일 날짜로 센다(그 달의 첫 화요일이 있는 주 = 1주차) */
  function weekOfMonth(mon) { var tue = addDays(mon, 1); return Math.floor((Number(tue.slice(8)) - 1) / 7) + 1; }
  var isMobile = function () { return window.matchMedia('(max-width: 760px)').matches; };
  var WORK_DOW = [2, 3, 4, 5];

  function show(which) {
    $('loadStatus').hidden = which !== 'loading';
    $('loginPanel').hidden = which !== 'login';
    $('errorPanel').hidden = which !== 'error';
    $('app').hidden = which !== 'app';
  }
  function applyStatic() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-t]').forEach(function (el) { var v = t(el.dataset.t); if (typeof v === 'string') el.textContent = v; });
    document.title = t('pageTitle') + ' — WOLKO';
    $('langKoBtn').classList.toggle('active', lang === 'ko');
    $('langEnBtn').classList.toggle('active', lang === 'en');
    $('prevBtn').textContent = t('prev'); $('nextBtn').textContent = t('next');
  }

  /* ── 불러오기: 한 번에 하나만, 오래된 응답은 버린다 ── */
  function load(fresh) {
    if (pending) return pending;
    var my = ++gen;
    var token = sessionStorage.getItem(TOKEN_KEY);
    if (!token) { show('login'); return Promise.resolve(); }
    var mine = pending = fetch('/api/portal/work-status' + (fresh ? '?fresh=1' : ''), { headers: { Authorization: 'Bearer ' + token } })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (body) { return { res: res, body: body }; }); })
      .then(function (r) {
        if (my !== gen) return;
        if (r.res.status === 401) { sessionStorage.removeItem(TOKEN_KEY); show('login'); return; }
        if (!r.res.ok) { showError(r.body.code, ['HTTP ' + r.res.status, r.body.code, r.body.reason].filter(Boolean).join(' · ')); return; }
        data = r.body;
        if (!cursor) cursor = data.today;
        show('app'); render();
      })
      .catch(function () { if (my === gen) showError(); })
      .finally(function () { if (pending === mine) pending = null; });
    return pending;
  }
  function showError(code, reason) {
    var k = code === 'notion_not_configured' ? 'errSetup' : code === 'notion_access' ? 'errAccess' : 'err';
    $('errorTitle').textContent = t(k + 'T'); $('errorText').textContent = t(k) + (reason ? ' (' + reason + ')' : '');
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
    $('subLine').textContent = t('sub');
    $('staleNote').hidden = !data.stale; $('staleNote').textContent = data.stale ? t('stale') : '';
    $('viewWeek').classList.toggle('active', view === 'week'); $('viewWeek').setAttribute('aria-pressed', String(view === 'week'));
    $('viewMonth').classList.toggle('active', view === 'month'); $('viewMonth').setAttribute('aria-pressed', String(view === 'month'));
    var leaves = leavesWithPath();
    if (view === 'week') renderWeek(leaves); else renderMonth(leaves);
    $('prevBtn').disabled = !canMove(-1); $('nextBtn').disabled = !canMove(1);
    renderTodo(leaves);
    $('calKey').innerHTML = [['event', 'keyEvent'], ['task', 'keyTask'], ['due', 'keyDue'], ['off', 'keyOff']].map(function (k) { return '<span><i class="ws-sw ws-sw-' + k[0] + '"></i>' + esc(t(k[1])) + '</span>'; }).join('');
    $('allBody').hidden = !allOpen; $('allToggle').setAttribute('aria-expanded', String(allOpen)); $('allToggle').querySelector('.ws-all-sign').textContent = allOpen ? '−' : '+';
    if (allOpen) renderTree();
    var foot = [t('updated') + ' ' + new Date(data.updatedAt).toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }), t('source')];
    if (data.calendar === 'off') foot.push(t('calOff'));
    if (data.calendar === 'error') foot.push(t('calErr'));
    if (data.offDaysSource === 'error') foot.push(t('offErr'));
    $('footLine').textContent = foot.join(' · ');
  }

  /** 주 한 줄 요약: 가용 · 계획 · 완료 */
  function weekSummary(mon) {
    var r = (data.weeks || []).find(function (w) { return w.week === mon; });
    if (!r) return { text: '', over: false };
    if (!r.workDays) return { text: t('offWeek'), over: false };
    var parts = lang === 'en'
      ? [fmtH(r.capacity) + ' ' + t('available'), fmtH(r.planHours) + ' ' + t('planned'), r.done + ' ' + t('of') + ' ' + r.planned + ' ' + t('done')]
      : [t('available') + ' ' + fmtH(r.capacity), t('planned') + ' ' + fmtH(r.planHours), r.planned + '개 ' + t('of') + ' ' + r.done + '개 ' + t('done')];
    return { text: parts.join(' · '), over: r.planHours > r.capacity };
  }

  function renderWeek(leaves) {
    var mon = mondayOf(cursor), days = WORK_DOW.map(function (w) { return addDays(mon, w - 1); });
    $('calTitle').textContent = t('weekTitle')(mon) + ' · ' + md(days[0]) + '–' + md(days[3]);
    var sum = weekSummary(mon);
    $('calSummary').innerHTML = esc(sum.text) + (sum.over ? ' <b class="ws-over">' + esc(t('overload')) + '</b>' : '');
    $('calBody').innerHTML = '<div class="ws-week">' + days.map(function (d) {
      var off = offName(d), half = halfOf(d), items = itemsOn(d, leaves, days[0]);
      var cls = 'ws-day' + (d === data.today ? ' ws-today' : '') + (off ? ' ws-off' : '') + (items.some(function (i) { return i.kind === 'due'; }) ? ' ws-hasdue' : '');
      return '<div class="' + cls + '"><div class="ws-day-head"><span class="ws-day-wd">' + esc(wd(d)) + '</span><span class="ws-day-num">' + Number(d.slice(8)) + '</span></div>'
        + (off ? '<div class="ws-chip ws-chip-off">' + esc(off) + '</div>' : '')
        + half.map(function (h) { return '<div class="ws-chip ws-chip-off">' + esc(t('offHalf')[h]) + '</div>'; }).join('')
        + items.map(chip).join('')
        + '</div>';
    }).join('') + '</div>';
    $('dayDetail').hidden = true;
  }

  function renderMonth(leaves) {
    var y = Number(cursor.slice(0, 4)), m = Number(cursor.slice(5, 7)), first = cursor.slice(0, 8) + '01', ym = cursor.slice(0, 7);
    $('calTitle').textContent = t('monthTitle')(y, m);
    $('calSummary').textContent = '';
    var start = mondayOf(first), cells = '', wdh = '';
    [1, 2, 3, 4, 5, 6, 0].forEach(function (w) { wdh += '<span class="ws-mh' + (WORK_DOW.indexOf(w) < 0 ? ' ws-mh-rest' : '') + '">' + esc(t('wd')[w]) + '</span>'; });
    for (var i = 0; i < 42; i++) {
      var d = addDays(start, i);
      if (i % 7 === 0 && i > 0 && d.slice(0, 7) > ym) break;   // 다음 달로 넘어간 줄은 그리지 않는다
      var items = itemsOn(d, leaves, addDays(start, i - (i % 7))), off = offName(d), rest = WORK_DOW.indexOf(dow(d)) < 0;
      if (off) items.unshift({ kind: 'off', text: off });
      var cls = 'ws-mcell' + (d.slice(0, 7) !== ym ? ' ws-mout' : '') + (rest ? ' ws-mrest' : '') + (off ? ' ws-off' : '') + (d === data.today ? ' ws-today' : '') + (d === selectedDay ? ' ws-msel' : '');
      var maxShow = isMobile() ? 0 : 2;
      var marks = isMobile()
        ? '<span class="ws-dots">' + ['off', 'event', 'task', 'due'].filter(function (k) { return items.some(function (x) { return x.kind === k; }); }).map(function (k) { return '<i class="ws-dot ws-dot-' + k + '"></i>'; }).join('') + '</span>'
        : items.slice(0, maxShow).map(function (x) { return '<span class="ws-mchip ws-chip-' + x.kind + (x.done ? ' ws-chip-done' : '') + '">' + esc(x.text) + '</span>'; }).join('') + (items.length > maxShow ? '<span class="ws-mmore">' + esc(t('more')(items.length - maxShow)) + '</span>' : '');
      cells += '<button type="button" class="' + cls + '" data-day="' + d + '" aria-pressed="' + (d === selectedDay) + '" aria-label="' + esc(md(d) + ' (' + wd(d) + ')' + (off ? ', ' + off : '') + (items.length ? ', ' + items.map(function (x) { return x.text; }).join(', ') : '')) + '"><span class="ws-mnum">' + Number(d.slice(8)) + '</span>' + marks + '</button>';
    }
    $('calBody').innerHTML = '<div class="ws-month"><div class="ws-mhead">' + wdh + '</div><div class="ws-mgrid">' + cells + '</div></div>';
    renderDayDetail(leaves);
  }

  function renderDayDetail(leaves) {
    var box = $('dayDetail');
    if (!selectedDay || view !== 'month') { box.hidden = true; return; }
    var items = itemsOn(selectedDay, leaves, selectedDay), off = offName(selectedDay);
    box.hidden = false;
    box.innerHTML = '<p class="ws-dd-title">' + esc(md(selectedDay) + ' (' + wd(selectedDay) + ')') + (off ? ' · ' + esc(off) : '') + '</p>'
      + (items.length ? items.map(chip).join('') : '<p class="ws-empty">' + esc(t('noTodo')) + '</p>');
  }

  /** 할 일 목록 — 보고 있는 주(또는 달)에 계획 · 작업 · 마감이 걸린 업무를 큰 업무별로 */
  function renderTodo(leaves) {
    var a, b, title;
    if (view === 'week') {
      a = mondayOf(cursor); b = addDays(a, 6);
      title = a === mondayOf(data.today) ? t('todoWeek') : t('todoThatWeek');
    } else { a = cursor.slice(0, 8) + '01'; b = addDays(addDays(a, 32).slice(0, 8) + '01', -1); title = t('todoMonth'); }
    var alerts = alertMap();
    var pick = leaves.filter(function (l) {
      var n = l.n;
      return (n.planWeek && n.planWeek >= mondayOf(a) && n.planWeek <= b) || overlaps(n.workFrom, n.workTo, a, b) || inRange(n.due, a, b);
    });
    var showOverdue = a <= data.today && data.today <= b;   // 오늘이 든 주(달)에서만 지난 마감을 위에 모은다
    var overdue = showOverdue ? leaves.filter(function (l) { return l.n.due && l.n.due < data.today && l.n.status !== '완료' && pick.indexOf(l) < 0; }) : [];
    var done = pick.filter(function (l) { return l.n.status === '완료'; }).length;
    $('todoTitle').textContent = title;
    $('todoCount').textContent = pick.length ? (lang === 'en' ? done + ' / ' + pick.length + ' ' + t('done') : pick.length + '개 중 ' + done + '개 ' + t('done')) : '';
    pick.sort(function (x, y) { return String(x.n.due || x.n.workFrom || '9').localeCompare(String(y.n.due || y.n.workFrom || '9')); });
    var groups = [], byArea = {};
    pick.forEach(function (l) { var key = l.path.join(' · ') || l.area; if (!byArea[key]) { byArea[key] = []; groups.push(key); } byArea[key].push(l); });
    var row = function (l) {
      var n = l.n, isDone = n.status === '완료', meta = [], warn = (alerts[n.id] || []).filter(function (x) { return x.kind !== 'overdue' && x.kind !== 'overload'; });
      if (n.due && !isDone) meta.push('<span class="ws-red">' + esc(view === 'week' && inRange(n.due, a, b) ? t('dueOn')(n.due) : t('dueDate')(n.due)) + '</span>');
      if (n.workFrom && !isDone) meta.push(esc(md(n.workFrom) + (n.workTo && n.workTo !== n.workFrom ? '–' + md(n.workTo) : '')));
      if (n.hours) meta.push(esc(fmtH(n.hours)));
      if (isDone) meta.push(esc(t('st')['완료']));
      warn.forEach(function (x) { var w = { offday: t('aOffday'), weekend: t('aWeekend'), event: t('aEvent') }[x.kind]; if (w) meta.push('<span class="ws-warn">' + esc(w) + '</span>'); });
      return '<li class="ws-todo' + (isDone ? ' ws-todo-done' : '') + '"><span class="ws-box' + (isDone ? ' ws-box-on' : n.status === '진행 중' ? ' ws-box-mid' : '') + '" aria-hidden="true"></span>'
        + '<span class="ws-todo-name">' + esc(n.title) + '<span class="ws-sr"> — ' + esc(t('st')[n.status] || n.status) + '</span></span>'
        + '<span class="ws-todo-meta">' + meta.join('<span class="ws-sep"> · </span>') + '</span></li>';
    };
    var html = '';
    if (overdue.length) html += '<p class="ws-group ws-red">' + esc(t('overdue')) + '</p><ul class="ws-todos">' + overdue.map(row).join('') + '</ul>';
    html += groups.map(function (g) { return '<p class="ws-group">' + esc(g) + '</p><ul class="ws-todos">' + byArea[g].map(row).join('') + '</ul>'; }).join('');
    if (!pick.length && !overdue.length) html = '<p class="ws-empty">' + esc(t('noTodo')) + '</p>';
    if (pick.some(function (l) { return !l.n.workFrom; })) html += '<p class="ws-note">' + esc(t('noDateHint')) + '</p>';
    $('todoList').innerHTML = html;
  }

  function nodeHtml(n, depth) {
    var kids = n.children || [], has = kids.length > 0, isOpen = !!open[n.id];
    var meta = [];
    if (n.workFrom) meta.push(md(n.workFrom) + (n.workTo && n.workTo !== n.workFrom ? '–' + md(n.workTo) : ''));
    if (n.due) meta.push(t('due') + ' ' + md(n.due));
    if (n.doneAt) meta.push(t('doneAt') + ' ' + md(n.doneAt));
    if (n.hours) meta.push(fmtH(n.hours));
    var row = '<div class="ws-node ws-depth-' + Math.min(depth, 2) + '" role="treeitem" aria-level="' + (depth + 1) + '"' + (has ? ' aria-expanded="' + isOpen + '"' : '') + '>'
      + (has ? '<button type="button" class="ws-tog" data-id="' + esc(n.id) + '" aria-label="' + esc((isOpen ? t('collapseOne') : t('expandOne')) + ': ' + n.title) + '">' + (isOpen ? '−' : '+') + '</button>' : '<span class="ws-tog-sp"></span>')
      + '<span class="ws-num">' + esc(n.num) + '</span>'
      + '<span class="ws-name">' + esc(n.title) + (n.memo ? '<span class="ws-memo">' + esc(n.memo) + '</span>' : '') + '</span>'
      + '<span class="ws-meta">' + esc(meta.join(' · ')) + '</span>'
      + '<span class="ws-st" style="--st:' + (STATUS_COLOR[n.status] || '#9aabb4') + '">' + esc(t('st')[n.status] || n.status) + '</span>'
      + '<span class="ws-prog' + (n.progress == null ? ' ws-prog-none' : '') + '"><span class="ws-track ws-track-sm"><span class="ws-fill" style="width:' + Math.round((n.progress || 0) * 100) + '%"></span></span><span class="ws-prog-n">' + pct(n.progress) + '</span></span>'
      + '</div>';
    return row + (has && isOpen ? '<div class="ws-kids" role="group">' + kids.map(function (c) { return nodeHtml(c, depth + 1); }).join('') + '</div>' : '');
  }
  function renderTree() { $('tree').innerHTML = (data.tree || []).map(function (n) { return nodeHtml(n, 0); }).join('') || '<p class="ws-empty">' + esc(t('emptyTree')) + '</p>'; }
  function setAll(v) { (function walk(list) { list.forEach(function (n) { if (n.children && n.children.length) { open[n.id] = v; walk(n.children); } }); })(data.tree || []); renderTree(); }

  /* ── 이동: 자료가 있는 기간(data.window) 안에서만 ── */
  function clampCursor(d) {
    if (!data || !data.window) return d;
    return d < data.window.from ? data.window.from : d > data.window.to ? data.window.to : d;
  }
  function stepped(step) {
    if (view === 'week') return clampCursor(addDays(mondayOf(cursor), 7 * step + 1));
    var y = Number(cursor.slice(0, 4)), m = Number(cursor.slice(5, 7)) + step;
    if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; }
    return clampCursor(y + '-' + String(m).padStart(2, '0') + '-15');
  }
  function periodOf(d) { return view === 'week' ? mondayOf(d) : d.slice(0, 7); }
  /** 자료 끝에 닿아 더 넘길 수 없으면 false */
  function canMove(step) { return !!data && periodOf(stepped(step)) !== periodOf(cursor); }
  function move(step) {
    if (!canMove(step)) return;
    cursor = stepped(step); selectedDay = ''; render();
  }
  function setView(v) { view = v; try { localStorage.setItem('wolkoWorkView', v); } catch (e) { /* 이번만 */ } selectedDay = ''; render(); }

  /* ── 이벤트 ── */
  $('prevBtn').addEventListener('click', function () { move(-1); });
  $('nextBtn').addEventListener('click', function () { move(1); });
  $('todayBtn').addEventListener('click', function () { if (!data) return; cursor = data.today; selectedDay = ''; render(); });
  $('viewWeek').addEventListener('click', function () { setView('week'); });
  $('viewMonth').addEventListener('click', function () { setView('month'); });
  $('calBody').addEventListener('click', function (e) {
    var c = e.target.closest('.ws-mcell'); if (!c) return;
    selectedDay = selectedDay === c.dataset.day ? '' : c.dataset.day; render();
  });
  $('allToggle').addEventListener('click', function () { allOpen = !allOpen; render(); });
  $('tree').addEventListener('click', function (e) { var b = e.target.closest('.ws-tog'); if (!b) return; open[b.dataset.id] = !open[b.dataset.id]; renderTree(); });
  $('expandAll').addEventListener('click', function () { setAll(true); });
  $('collapseAll').addEventListener('click', function () { setAll(false); });
  $('refreshBtn').addEventListener('click', function () { load(true); });
  $('retryBtn').addEventListener('click', function () { show('loading'); load(true); });
  function setLang(next) { if (next === lang) return; lang = next; try { localStorage.setItem('wolkoCarLang', lang); } catch (e) { /* 이 화면만 바뀐다 */ } render(); if (!data) applyStatic(); }
  $('langKoBtn').addEventListener('click', function () { setLang('ko'); });
  $('langEnBtn').addEventListener('click', function () { setLang('en'); });
  var rz, wasMobile = isMobile();
  window.addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { var now = isMobile(); if (now !== wasMobile) { wasMobile = now; if (data && !$('app').hidden) render(); } }, 150); });

  $('loginForm').addEventListener('submit', async function (event) {
    event.preventDefault(); $('loginError').textContent = '';
    try {
      var res = await fetch('/api/hub/account-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: $('loginEmail').value, password: $('loginPassword').value }) });
      var body = await res.json().catch(function () { return {}; });
      if (!res.ok) throw new Error(body.error || t('loginFail'));
      sessionStorage.setItem(TOKEN_KEY, body.hubToken); $('loginPassword').value = '';
      gen++; pending = null; data = null; open = {}; cursor = '';
      show('loading'); await load(false);
    } catch (error) { $('loginError').textContent = error.message; }
  });

  applyStatic();
  if (sessionStorage.getItem(TOKEN_KEY)) { show('loading'); load(false); } else { show('login'); }
})();
