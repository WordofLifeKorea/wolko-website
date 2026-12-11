/* 업무 진행상황(/portal/work-status) — 김환규 선교사의 업무 계획을 그래프와 함께 한 화면에. 보기 전용(원본은 Notion).
   API: GET /api/portal/work-status. 그래프는 외부 라이브러리 없이 SVG 로 그린다. */
(function () {
  'use strict';
  var TOKEN_KEY = 'wolko-hub-token';
  var $ = function (id) { return document.getElementById(id); };
  var lang = 'ko';
  try { lang = localStorage.getItem('wolkoCarLang') === 'en' ? 'en' : 'ko'; } catch (e) { /* 기본 한국어 */ }
  var data = null, open = {}, pending = null, gen = 0, alertsOpen = false;

  var T = {
    ko: {
      pageTitle: '업무 진행상황', loading: '불러오는 중…', loginTitle: '포탈 로그인', loginHelp: 'WOLKO 포탈 계정으로 로그인해 주세요.',
      email: '이메일', password: '비밀번호', loginBtn: '로그인하고 계속하기', loginFail: '로그인하지 못했습니다.', retry: '다시 불러오기', refresh: '새로고침',
      alertsTitle: '주의할 일', weeksTitle: '주별 계획과 실제', areasTitle: '큰 업무별 진행률', statusTitle: '업무 상태', timelineTitle: '앞으로 6주 마감과 일정',
      treeTitle: '전체 업무', notStarted: '시작 전', moreAlerts: '더 보기', expandAll: '모두 펼치기', collapseAll: '모두 접기', expandOne: '펼치기', collapseOne: '접기', stale: 'Notion 에 잠시 연결되지 않아 마지막으로 읽은 자료를 보여 드립니다.',
      tlDue: '마감(색은 상태)', tlSpan: '계획 기간', tlOff: '쉬는 날', tlEvent: '종일 일정(캠프·행사)',
      weeksNote: '막대: 계획 시간 · 실제로 끝낸 시간 / 선: 그 주에 쓸 수 있는 시간(근무일 × 5.5h − 일정)',
      sub: '김환규 선교사 · 화–금 10:00–16:30', updated: '업데이트', source: '원본: Notion 「WOLKO 업무 진행상황」 · 이 페이지는 보기 전용입니다',
      calOff: '캘린더가 연결되지 않아 일정 시간은 빼지 않았습니다.', calErr: '캘린더를 읽지 못해 일정 시간은 빼지 않았습니다.', offErr: 'Notion 「업무 쉬는 날」을 읽지 못해 휴가는 빼지 않았습니다.',
      kPlanned: '이번 주 계획', kRate: '이번 주 달성률', kHours: '이번 주 계획 / 가용', kVelocity: '업무 속도', kOverdue: '지연', kInProgress: '진행 중',
      perWeek: '주 평균', noVelocity: '아직 기록 없음', items: '개', of: '중', recommend: '권장', h: 'h',
      legendPlan: '계획 시간', legendDone: '끝낸 시간', legendCap: '가용 시간', thisWeek: '이번 주',
      aOverdue: '마감 지남', aOverload: '계획이 가용 시간보다 많음', aOffday: '쉬는 날 마감', aWeekend: '근무일이 아닌 날 마감', aEvent: '마감일에 종일 일정',
      weekOf: '주', noAlerts: '', emptyTree: '아직 업무가 없습니다.', due: '마감', planWeek: '계획', doneAt: '완료',
      st: { '예정': '예정', '진행 중': '진행 중', '보류': '보류', '완료': '완료' }, total: '전체',
      errSetupT: 'Notion 연결을 기다리는 중', errSetup: '포탈에 Notion 토큰(NOTION_TOKEN)이 아직 설정되지 않았습니다. 설정되면 바로 보입니다.',
      errAccessT: 'Notion 데이터베이스에 접근할 수 없습니다', errAccess: 'Notion 통합이 「WOLKO 업무 진행상황」 데이터베이스에 연결되어 있는지 확인해 주세요.',
      errT: '불러오지 못했습니다', err: '잠시 뒤 다시 시도해 주세요.', offday: '쉬는 날', noDue: '앞으로 6주 안에 마감이 있는 업무가 없습니다.',
    },
    en: {
      pageTitle: 'Work Status', loading: 'Loading…', loginTitle: 'Portal sign-in', loginHelp: 'Sign in with your WOLKO portal account.',
      email: 'Email', password: 'Password', loginBtn: 'Sign in', loginFail: 'Could not sign in.', retry: 'Try again', refresh: 'Refresh',
      alertsTitle: 'Needs attention', weeksTitle: 'Planned vs done by week', areasTitle: 'Progress by area', statusTitle: 'Task status', timelineTitle: 'Deadlines and events, next 6 weeks',
      treeTitle: 'All work', notStarted: 'Not started', moreAlerts: 'Show more', expandAll: 'Expand all', collapseAll: 'Collapse all', expandOne: 'Expand', collapseOne: 'Collapse', stale: 'Notion is briefly unreachable, so this shows the last data read.',
      tlDue: 'Due (colour = status)', tlSpan: 'Planned span', tlOff: 'Day off', tlEvent: 'All-day event (camp, event)',
      weeksNote: 'Bars: planned hours · hours finished / Line: hours available that week (work days × 5.5h − events)',
      sub: 'Hwankyu Kim · Tue–Fri 10:00–16:30', updated: 'Updated', source: 'Source: Notion “WOLKO 업무 진행상황” · this page is view-only',
      calOff: 'Calendar is not connected, so event time is not subtracted.', calErr: 'Could not read the calendar, so event time is not subtracted.', offErr: 'Could not read the Notion days-off list, so leave is not subtracted.',
      kPlanned: 'Planned this week', kRate: 'Done this week', kHours: 'Planned / available', kVelocity: 'Pace', kOverdue: 'Overdue', kInProgress: 'In progress',
      perWeek: 'per week', noVelocity: 'No history yet', items: '', of: 'of', recommend: 'Suggested', h: 'h',
      legendPlan: 'Planned', legendDone: 'Finished', legendCap: 'Available', thisWeek: 'This week',
      aOverdue: 'Past due', aOverload: 'More planned than available', aOffday: 'Due on a day off', aWeekend: 'Due on a non-work day', aEvent: 'All-day event on the due date',
      weekOf: 'week of', noAlerts: '', emptyTree: 'No work yet.', due: 'Due', planWeek: 'Plan', doneAt: 'Done',
      st: { '예정': 'Planned', '진행 중': 'In progress', '보류': 'On hold', '완료': 'Done' }, total: 'Total',
      errSetupT: 'Waiting for Notion', errSetup: 'The portal does not have a Notion token (NOTION_TOKEN) yet. It will show as soon as it is set.',
      errAccessT: 'Cannot reach the Notion database', errAccess: 'Check that the Notion integration is connected to the “WOLKO 업무 진행상황” database.',
      errT: 'Could not load', err: 'Please try again in a moment.', offday: 'Day off', noDue: 'No deadlines in the next 6 weeks.',
    },
  };
  var t = function (k) { return T[lang][k] != null ? T[lang][k] : T.ko[k]; };
  var STATUS_COLOR = { '예정': '#9aabb4', '진행 중': '#007ea1', '보류': '#e0a526', '완료': '#22a06b' };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var pct = function (v) { return v == null ? '–' : Math.round(v * 100) + '%'; };
  var fmtH = function (v) { return (Math.round((v || 0) * 10) / 10) + t('h'); };
  var md = function (d) { if (!d) return ''; var p = d.split('-'); return Number(p[1]) + '/' + Number(p[2]); };
  var dayMs = 86400000;
  var dnum = function (d) { return Date.parse(d + 'T00:00:00Z') / dayMs; };
  var isMobile = function () { return window.matchMedia('(max-width: 760px)').matches; };
  var WD = { ko: ['일', '월', '화', '수', '목', '금', '토'], en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] };

  function show(which) {
    $('loadStatus').hidden = which !== 'loading';
    $('loginPanel').hidden = which !== 'login';
    $('errorPanel').hidden = which !== 'error';
    $('app').hidden = which !== 'app';
  }

  function applyStatic() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-t]').forEach(function (el) { el.textContent = t(el.dataset.t); });
    document.title = t('pageTitle') + ' — WOLKO';
    $('langKoBtn').classList.toggle('active', lang === 'ko');
    $('langEnBtn').classList.toggle('active', lang === 'en');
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
        if (!Object.keys(open).length) (data.tree || []).forEach(function (n) { open[n.id] = n.status === '진행 중'; });
        show('app'); render();   // 화면에 보인 뒤에 그려야 그래프 폭을 제대로 잰다
      })
      .catch(function () { if (my === gen) showError(); })
      .finally(function () { if (pending === mine) pending = null; });   // 다시 로그인한 뒤의 새 요청을 지우지 않게
    return pending;
  }

  function showError(code, reason) {
    var k = code === 'notion_not_configured' ? 'errSetup' : code === 'notion_access' ? 'errAccess' : 'err';
    $('errorTitle').textContent = t(k + 'T'); $('errorText').textContent = t(k) + (reason ? ' (' + reason + ')' : '');
    show('error');
  }

  /* ── 그리기 ── */
  function render() {
    applyStatic();
    if (!data) return;
    $('subLine').textContent = t('sub');
    renderKpis(); renderAlerts(); renderWeeks(); renderAreas(); renderDonut(); renderTimeline(); renderTimelineList(); renderTree();
    var foot = [t('updated') + ' ' + new Date(data.updatedAt).toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }), t('source')];
    if (data.calendar === 'off') foot.push(t('calOff'));
    if (data.calendar === 'error') foot.push(t('calErr'));
    if (data.offDaysSource === 'error') foot.push(t('offErr'));
    $('staleNote').hidden = !data.stale; $('staleNote').textContent = data.stale ? t('stale') : '';
    $('footLine').textContent = foot.join(' · ');
  }

  function kpi(label, value, sub, tone) {
    return '<div class="ws-kpi' + (tone ? ' ws-kpi-' + tone : '') + '"><span class="ws-kpi-label">' + esc(label) + '</span><b class="ws-kpi-value">' + value + '</b>' + (sub ? '<span class="ws-kpi-sub">' + sub + '</span>' : '') + '</div>';
  }
  function renderKpis() {
    var k = data.kpi;
    var over = k.planHours > k.capacity;
    $('kpis').innerHTML = [
      kpi(t('kPlanned'), k.planned + '<small>' + esc(t('items')) + '</small>', k.done + ' ' + esc(lang === 'en' ? 'done' : '완료')),
      kpi(t('kRate'), pct(k.rate), k.planned ? (k.done + ' / ' + k.planned) : ''),
      kpi(t('kHours'), esc(fmtH(k.planHours)) + '<small> / ' + esc(fmtH(k.capacity)) + '</small>', esc(t('recommend')) + ' ' + esc(fmtH(k.recommended)), over ? 'warn' : ''),
      kpi(t('kVelocity'), k.velocity == null ? '<small>' + esc(t('noVelocity')) + '</small>' : esc(fmtH(k.velocity)), k.velocity == null ? '' : esc(t('perWeek'))),
      kpi(t('kInProgress'), String(k.inProgress), ''),
      kpi(t('kOverdue'), String(k.overdue), '', k.overdue ? 'bad' : ''),
    ].join('');
  }

  function renderAlerts() {
    var list = data.alerts || [];
    $('alertCard').hidden = !list.length;
    var limit = isMobile() && !alertsOpen ? 3 : 12;   // 휴대폰에서는 3개만, 나머지는 '더 보기'
    $('alertList').innerHTML = list.slice(0, limit).map(function (a) {
      var label = { overdue: t('aOverdue'), overload: t('aOverload'), offday: t('aOffday'), weekend: t('aWeekend'), event: t('aEvent') }[a.kind];
      var what = a.kind === 'overload'
        ? esc(lang === 'en' ? 'Week of ' + md(a.week) : md(a.week) + ' 주') + ' — ' + esc(fmtH(a.planHours)) + ' / ' + esc(fmtH(a.capacity))
        : '<b>' + esc(a.num ? a.num + ' ' : '') + esc(a.title) + '</b> · ' + esc(md(a.date)) + (a.note ? ' (' + esc(a.note) + ')' : '');
      return '<li class="ws-alert ws-alert-' + a.kind + '"><span class="ws-alert-kind">' + esc(label) + '</span><span class="ws-alert-what">' + what + '</span></li>';
    }).join('') + (list.length > limit && limit === 3 ? '<li><button type="button" class="ws-btn ws-btn-sm" id="alertMore">' + esc(t('moreAlerts')) + ' (' + (Math.min(list.length, 12) - 3) + ')</button></li>' : '');
  }

  function width(el, min) { return Math.max(min || 280, Math.round(el.clientWidth || el.parentNode.clientWidth || 600)); }

  function renderWeeks() {
    var box = $('weeksChart'), rows = data.weeks || [];
    if (isMobile()) { var ci = rows.findIndex(function (q) { return q.isCurrent; }); rows = rows.slice(Math.max(0, ci - 3), ci + 4); }   // 휴대폰: 지난 3주 · 이번 주 · 앞으로 3주
    var W = width(box, 300), H = isMobile() ? 190 : 240, padL = 34, padR = 10, padT = 14, padB = 34;
    var max = Math.max(5, Math.max.apply(null, rows.map(function (r) { return Math.max(r.planHours, r.doneHours, r.capacity); })));
    max = Math.ceil(max / 5) * 5;
    var iw = W - padL - padR, ih = H - padT - padB, step = iw / rows.length, bw = Math.min(16, step * 0.32);
    var y = function (v) { return padT + ih - (v / max) * ih; };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="' + H + '" role="img" aria-label="' + esc(t('weeksTitle')) + '">';
    for (var g = 0; g <= max; g += max / 5) {
      s += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y(g) + '" y2="' + y(g) + '" class="ws-grid-line"/><text x="' + (padL - 6) + '" y="' + (y(g) + 4) + '" class="ws-axis" text-anchor="end">' + g + '</text>';
    }
    var line = '';
    rows.forEach(function (r, i) {
      var cx = padL + step * i + step / 2;
      if (r.isCurrent) s += '<rect x="' + (cx - step / 2 + 1) + '" y="' + padT + '" width="' + (step - 2) + '" height="' + ih + '" class="ws-cur-band" rx="6"/>';
      s += '<rect x="' + (cx - bw - 1) + '" y="' + y(r.planHours) + '" width="' + bw + '" height="' + (y(0) - y(r.planHours)) + '" rx="3" class="ws-bar-plan"><title>' + esc(t('legendPlan')) + ' ' + esc(fmtH(r.planHours)) + '</title></rect>';
      s += '<rect x="' + (cx + 1) + '" y="' + y(r.doneHours) + '" width="' + bw + '" height="' + (y(0) - y(r.doneHours)) + '" rx="3" class="ws-bar-done"><title>' + esc(t('legendDone')) + ' ' + esc(fmtH(r.doneHours)) + '</title></rect>';
      line += (i ? 'L' : 'M') + cx + ' ' + y(r.capacity);
      var every = Math.max(1, Math.ceil(52 / step)), ci = rows.findIndex(function (q) { return q.isCurrent; });
      var show = r.isCurrent || ((i - ci) % every === 0 && Math.abs(i - ci) >= every);   // 글자가 겹치지 않을 만큼만, 이번 주 옆은 비운다
      if (show) s += '<text x="' + cx + '" y="' + (H - padB + 16) + '" class="ws-axis' + (r.isCurrent ? ' ws-axis-cur' : '') + '" text-anchor="middle">' + esc(r.isCurrent ? t('thisWeek') : md(r.week)) + '</text>';
    });
    s += '<path d="' + line + '" class="ws-cap-line"/>';
    rows.forEach(function (r, i) { var cx = padL + step * i + step / 2; s += '<circle cx="' + cx + '" cy="' + y(r.capacity) + '" r="3" class="ws-cap-dot"><title>' + esc(t('legendCap')) + ' ' + esc(fmtH(r.capacity)) + '</title></circle>'; });
    box.innerHTML = s + '</svg>';
    $('weeksLegend').innerHTML = '<span><i class="ws-sw ws-sw-plan"></i>' + esc(t('legendPlan')) + '</span><span><i class="ws-sw ws-sw-done"></i>' + esc(t('legendDone')) + '</span><span><i class="ws-sw ws-sw-cap"></i>' + esc(t('legendCap')) + '</span>';
  }

  function renderAreas() {
    // 아래 업무까지 모두 '예정'이고 진행률도 없을 때만 '시작 전'으로 접는다
    var allPlanned = function (n) { return n.status === '예정' && n.progress == null && (n.children || []).every(allPlanned); };
    var started = (data.tree || []).filter(function (n) { return !allPlanned(n); });
    var waiting = (data.tree || []).filter(function (n) { return started.indexOf(n) < 0; });
    $('areaBars').innerHTML = started.map(function (n) {
      var p = n.progress == null ? 0 : n.progress;
      return '<div class="ws-area"><div class="ws-area-top"><span class="ws-area-name">' + esc(n.title) + '</span><span class="ws-area-pct">' + pct(n.progress) + '</span></div>'
        + '<div class="ws-track"><div class="ws-fill" style="width:' + Math.round(p * 100) + '%"></div></div></div>';
    }).join('') + (waiting.length ? '<p class="ws-waiting"><span>' + esc(t('notStarted')) + ':</span> ' + waiting.map(function (n) { return esc(n.title); }).join(' · ') + '</p>' : '')
      || '<p class="ws-empty">' + esc(t('emptyTree')) + '</p>';
  }

  function renderDonut() {
    var items = (data.status || []).filter(function (s) { return s.count > 0; });
    var total = items.reduce(function (s, x) { return s + x.count; }, 0);
    var R = 54, C = 2 * Math.PI * R, off = 0;
    var s = '<svg viewBox="0 0 140 140" width="140" height="140" role="img" aria-label="' + esc(t('statusTitle')) + '"><circle cx="70" cy="70" r="' + R + '" class="ws-donut-bg"/>';
    items.forEach(function (x) {
      var len = total ? (x.count / total) * C : 0;
      s += '<circle cx="70" cy="70" r="' + R + '" fill="none" stroke="' + STATUS_COLOR[x.status] + '" stroke-width="18" stroke-dasharray="' + len + ' ' + (C - len) + '" stroke-dashoffset="' + (-off) + '" transform="rotate(-90 70 70)"/>';
      off += len;
    });
    s += '<text x="70" y="68" text-anchor="middle" class="ws-donut-num">' + total + '</text><text x="70" y="88" text-anchor="middle" class="ws-donut-cap">' + esc(t('total')) + '</text></svg>';
    var legend = (data.status || []).map(function (x) { return '<li><i style="background:' + STATUS_COLOR[x.status] + '"></i><span>' + esc(t('st')[x.status]) + '</span><b>' + x.count + '</b></li>'; }).join('');
    var bar = '<div class="ws-stack" role="img" aria-label="' + esc(t('statusTitle')) + '">' + items.map(function (x) { return '<span style="flex:' + x.count + ';background:' + STATUS_COLOR[x.status] + '"></span>'; }).join('') + '</div>';
    $('statusDonut').innerHTML = '<div class="ws-donut-svg">' + s + '</div>' + bar + '<ul class="ws-donut-legend">' + legend + '</ul>';
  }

  function renderTimeline() {
    var box = $('timeline');
    var start = data.today, days = 42, end = dnum(start) + days;
    var flat = [];
    (function walk(list, area) { list.forEach(function (n) { if (n.due && n.status !== '완료' && dnum(n.due) <= end && (!n.children || !n.children.length)) flat.push({ n: n, area: area || n.title }); walk(n.children || [], area || n.title); }); })(data.tree || []);
    flat.sort(function (a, b) { return a.n.due.localeCompare(b.n.due); });
    var W = width(box, 300), rowH = 26, top = 30, labelW = Math.min(220, W * 0.38), iw = W - labelW - 12;
    // 겹치는 종일 일정은 줄을 나눠 그린다
    var evLanes = [];
    (data.events || []).slice().sort(function (p, q) { return p.from.localeCompare(q.from); }).forEach(function (ev) {
      var lane = evLanes.find(function (l) { return l[l.length - 1].to < ev.from; });
      if (lane) lane.push(ev); else evLanes.push([ev]);
    });
    evLanes = evLanes.slice(0, 4);
    var H = top + Math.max(1, flat.length) * rowH + (evLanes.length ? 8 + evLanes.length * 22 : 8);
    var x = function (d) { return labelW + Math.max(0, Math.min(days, dnum(d) - dnum(start))) / days * iw; };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="' + H + '" role="img" aria-label="' + esc(t('timelineTitle')) + '">';
    (data.offDays || []).forEach(function (o) { if (dnum(o.date) >= dnum(start) && dnum(o.date) <= end) s += '<rect x="' + x(o.date) + '" y="' + (top - 6) + '" width="' + Math.max(2, iw / days) + '" height="' + (H - top) + '" class="ws-off-band"><title>' + esc(t('offday')) + ': ' + esc(o.name) + ' (' + md(o.date) + ')</title></rect>'; });
    evLanes.forEach(function (lane, li) {
      lane.forEach(function (ev) {
        var a = ev.from < start ? start : ev.from;
        var ey = top + Math.max(1, flat.length) * rowH + 18 + li * 22;   // 줄마다 글자(12px) + 막대(8px) 자리
        s += '<rect x="' + x(a) + '" y="' + ey + '" width="' + Math.max(3, x(ev.to) - x(a) + iw / days) + '" height="8" rx="4" class="ws-ev-bar"><title>' + esc(ev.summary) + ' (' + md(ev.from) + '–' + md(ev.to) + ')</title></rect>';
        var room = Math.floor((x(ev.to) - x(a) + iw / days - 4) / 6.5);   // 막대 폭 안에 들어가는 글자 수만큼
        if (room >= 6) s += '<text x="' + (x(a) + 2) + '" y="' + (ey - 3) + '" class="ws-ev-text">' + esc(ev.summary.length > room ? ev.summary.slice(0, room - 1) + '…' : ev.summary) + '</text>';
      });
    });
    for (var w = 0; w <= days; w += 7) {
      var d = new Date((dnum(start) + w) * dayMs).toISOString().slice(0, 10);
      s += '<line x1="' + x(d) + '" x2="' + x(d) + '" y1="' + (top - 8) + '" y2="' + H + '" class="ws-grid-line"/><text x="' + x(d) + '" y="' + (top - 14) + '" class="ws-axis" text-anchor="middle">' + md(d) + '</text>';
    }
    if (!flat.length) s += '<text x="' + (labelW + iw / 2) + '" y="' + (top + 16) + '" class="ws-axis" text-anchor="middle">' + esc(t('noDue')) + '</text>';
    flat.forEach(function (f, i) {
      var cy = top + i * rowH + rowH / 2, n = f.n;
      var name = (n.num ? n.num + ' ' : '') + n.title;
      var maxChars = Math.floor(labelW / 7.2);
      s += '<text x="0" y="' + (cy + 4) + '" class="ws-tl-label"><title>' + esc(name) + '</title>' + esc(name.length > maxChars ? name.slice(0, maxChars - 1) + '…' : name) + '</text>';
      if (n.planWeek) s += '<rect x="' + x(n.planWeek) + '" y="' + (cy - 5) + '" width="' + Math.max(4, x(n.due) - x(n.planWeek)) + '" height="10" rx="5" class="ws-tl-span"/>';
      s += '<circle cx="' + x(n.due) + '" cy="' + cy + '" r="6" fill="' + STATUS_COLOR[n.status] + '"><title>' + esc(t('due')) + ' ' + md(n.due) + '</title></circle>';
    });
    box.innerHTML = s + '</svg>';
    $('timelineLegend').innerHTML = '<span><i class="ws-sw ws-sw-due"></i>' + esc(t('tlDue')) + '</span><span><i class="ws-sw ws-sw-span"></i>' + esc(t('tlSpan')) + '</span><span><i class="ws-sw ws-sw-off"></i>' + esc(t('tlOff')) + '</span><span><i class="ws-sw ws-sw-ev"></i>' + esc(t('tlEvent')) + '</span>';
  }

  /* 휴대폰: 타임라인 대신 날짜순 목록 — 마감 업무와 다가오는 종일 일정 */
  function renderTimelineList() {
    var start = data.today, end = dnum(start) + 42, items = [];
    (function walk(list) { list.forEach(function (n) { if (n.due && n.status !== '완료' && dnum(n.due) <= end && (!n.children || !n.children.length)) items.push(n); walk(n.children || []); }); })(data.tree || []);
    items.sort(function (a, b) { return a.due.localeCompare(b.due); });
    var warn = {}; (data.alerts || []).forEach(function (a) { if (a.taskId) warn[a.taskId] = true; });
    var dday = function (d) { var n = Math.round(dnum(d) - dnum(start)); return n === 0 ? 'D-day' : n > 0 ? 'D-' + n : 'D+' + (-n); };
    var dlabel = function (d) { return md(d) + ' (' + WD[lang][new Date(d + 'T00:00:00Z').getUTCDay()] + ')'; };
    var html = items.length ? '<ul class="ws-dl">' + items.map(function (n) {
      return '<li class="ws-dl-item' + (warn[n.id] ? ' ws-dl-warn' : '') + '"><span class="ws-dl-date"><b>' + esc(dlabel(n.due)) + '</b><small>' + esc(dday(n.due)) + '</small></span>'
        + '<span class="ws-dl-name"><i style="background:' + STATUS_COLOR[n.status] + '"></i>' + esc((n.num ? n.num + ' ' : '') + n.title) + '</span></li>';
    }).join('') + '</ul>' : '<p class="ws-empty">' + esc(t('noDue')) + '</p>';
    var evs = (data.events || []).filter(function (ev) { return !/out of office|\booo\b/i.test(ev.summary); }).sort(function (a, b) { return a.from.localeCompare(b.from); }).slice(0, 5);
    if (evs.length) html += '<p class="ws-dl-sub">' + esc(t('tlEvent')) + '</p><ul class="ws-ev-list">' + evs.map(function (ev) {
      return '<li><span>' + esc(md(ev.from < start ? start : ev.from) + (ev.to !== ev.from ? '–' + md(ev.to) : '')) + '</span>' + esc(ev.summary) + '</li>';
    }).join('') + '</ul>';
    $('timelineList').innerHTML = html;
  }

  function nodeHtml(n, depth) {
    var kids = n.children || [], has = kids.length > 0, isOpen = !!open[n.id];
    var meta = [];
    if (n.planWeek) meta.push(t('planWeek') + ' ' + md(n.planWeek));
    if (n.due) meta.push(t('due') + ' ' + md(n.due));
    if (n.doneAt) meta.push(t('doneAt') + ' ' + md(n.doneAt));
    if (n.hours) meta.push(fmtH(n.hours));
    var row = '<div class="ws-node ws-depth-' + Math.min(depth, 2) + '" role="treeitem" aria-level="' + (depth + 1) + '"' + (has ? ' aria-expanded="' + isOpen + '"' : '') + '>'
      + (has ? '<button type="button" class="ws-tog" data-id="' + esc(n.id) + '" aria-label="' + esc((isOpen ? t('collapseOne') : t('expandOne')) + ': ' + n.title) + '">' + (isOpen ? '−' : '+') + '</button>' : '<span class="ws-tog-sp"></span>')
      + '<span class="ws-num">' + esc(n.num) + '</span>'
      + '<span class="ws-name">' + esc(n.title) + (n.memo ? '<span class="ws-memo">' + esc(n.memo) + '</span>' : '') + '</span>'
      + '<span class="ws-meta">' + esc(meta.join(' · ')) + '</span>'
      + '<span class="ws-st" style="--st:' + STATUS_COLOR[n.status] + '">' + esc(t('st')[n.status] || n.status) + '</span>'
      + '<span class="ws-prog' + (n.progress == null ? ' ws-prog-none' : '') + '"><span class="ws-track ws-track-sm"><span class="ws-fill" style="width:' + Math.round((n.progress || 0) * 100) + '%"></span></span><span class="ws-prog-n">' + pct(n.progress) + '</span></span>'
      + '</div>';
    return row + (has && isOpen ? '<div class="ws-kids" role="group">' + kids.map(function (c) { return nodeHtml(c, depth + 1); }).join('') + '</div>' : '');
  }
  function renderTree() {
    $('tree').innerHTML = (data.tree || []).map(function (n) { return nodeHtml(n, 0); }).join('') || '<p class="ws-empty">' + esc(t('emptyTree')) + '</p>';
  }
  function setAll(v) { (function walk(list) { list.forEach(function (n) { if (n.children && n.children.length) { open[n.id] = v; walk(n.children); } }); })(data.tree || []); renderTree(); }

  /* ── 이벤트 ── */
  $('tree').addEventListener('click', function (e) { var b = e.target.closest('.ws-tog'); if (!b) return; open[b.dataset.id] = !open[b.dataset.id]; renderTree(); });
  $('alertList').addEventListener('click', function (e) { if (e.target.id === 'alertMore') { alertsOpen = true; renderAlerts(); } });
  $('expandAll').addEventListener('click', function () { setAll(true); });
  $('collapseAll').addEventListener('click', function () { setAll(false); });
  $('refreshBtn').addEventListener('click', function () { load(true); });
  $('retryBtn').addEventListener('click', function () { show('loading'); load(true); });
  function setLang(next) { if (next === lang) return; lang = next; try { localStorage.setItem('wolkoCarLang', lang); } catch (e) { /* 이 화면만 바뀐다 */ } render(); if (!data) applyStatic(); }
  $('langKoBtn').addEventListener('click', function () { setLang('ko'); });
  $('langEnBtn').addEventListener('click', function () { setLang('en'); });
  var rz; window.addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { if (data && !$('app').hidden) { renderWeeks(); renderTimeline(); renderAlerts(); } }, 150); });

  $('loginForm').addEventListener('submit', async function (event) {
    event.preventDefault(); $('loginError').textContent = '';
    try {
      var res = await fetch('/api/hub/account-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: $('loginEmail').value, password: $('loginPassword').value }) });
      var body = await res.json().catch(function () { return {}; });
      if (!res.ok) throw new Error(body.error || t('loginFail'));
      sessionStorage.setItem(TOKEN_KEY, body.hubToken); $('loginPassword').value = '';
      gen++; pending = null; data = null; open = {};
      show('loading'); await load(false);
    } catch (error) { $('loginError').textContent = error.message; }
  });

  applyStatic();
  if (sessionStorage.getItem(TOKEN_KEY)) { show('loading'); load(false); } else { show('login'); }
})();
