/* 사무실 공용 대시보드(/dashboard) — 터치 모니터에 늘 켜 두는 화면.
   · 15초마다 서버에 "바뀐 게 있나"만 묻고(도장 rev), 바뀌었을 때만 통째로 다시 받는다. 5분마다 한 번은 도장과 상관없이 다시 받는다.
   · 빈 칸을 누르고 이름을 고르면 신청, 이름을 누르면 취소. 포탈과 같은 데이터라 포탈·알림 문자와 그대로 이어진다.
   · 열쇠는 주소 뒤(#k=…)로 받거나, 관리자가 이 기기에서 한 번 켜면 기기에 저장된다. 서버에는 X-Board-Key 머리말로만 보낸다.
   · 미리보기: ?demo (예시 데이터, 서버 안 씀) · ?season=spring|summer|autumn|winter · ?weather=clear|partly|cloudy|fog|rain|snow|storm · ?sky=17:30 */
(function () {
  'use strict';
  var VERSION = '1.6.0';   // functions/lib/officeBoard.js 의 BOARD_VERSION 과 같은 값 — 서버 값이 달라지면 화면이 스스로 새로고침한다
  var $ = function (id) { return document.getElementById(id); };
  var qs = new URLSearchParams(location.search);
  var DEMO = qs.has('demo');
  var KEY_STORE = 'wolko-board-key', LANG_STORE = 'wolko-board-lang', USED_STORE = 'wolko-board-used';
  var POLL_MS = 15000, NIGHT_POLL_MS = 60000, FULL_MS = 5 * 60000, SETTLE_MS = [40000, 95000];
  var MODAL_IDLE_MS = 45000, ADMIN_IDLE_MS = 120000, WEEK_IDLE_MS = 90000, PANEL_MS = 5000;
  var SHEET_MS = 20000, SLIDE_MS = 10000, HOLD_MS = 30000, PIN_MS = 20000;   // 화면 넘기기: 신청표 20초, 다른 화면 10초, 신청표를 만진 뒤 30초는 그대로
  var K_SLOTS = ['am_prep', 'am_clean', 'lunch_prep', 'lunch_clean', 'dinner_prep', 'dinner_clean'], D_SLOTS = ['pickup', 'dropoff'];
  var DAY = 86400000, DENSE_COLS = 6;   // 요일이 6칸 이상 보이면 이름표를 작게

  var I18N = {
    ko: {
      doc: 'WOLKO 대시보드', title: '신청표', thisWeek: '이번 주', nextWeek: '다음 주', lang: 'English', full: '전체 화면', fullOff: '전체 화면 끄기', admin: '관리',
      kitchen: '주방 보조', drive: '차량 운행', today: '오늘', closed: '닫힘', add: '신청', spots: function (n) { return n + '자리'; },
      am_prep: '아침 준비', am_clean: '아침 클린업', lunch_prep: '점심 준비', lunch_clean: '점심 클린업', dinner_prep: '저녁 준비', dinner_clean: '저녁 클린업', pickup: '오전 픽업', dropoff: '드롭오프',
      mealAt: function (t) { return t + ' 식사'; }, meal: { am: '아침', lunch: '점심', dinner: '저녁' }, prep: '준비', clean: '클린업',
      days: ['일', '월', '화', '수', '목', '금', '토'],
      dateLong: function (p) { return (p.mo) + '월 ' + p.d + '일 ' + this.days[p.wd] + '요일'; },
      am: '오전', pm: '오후',
      wx: { clear: '맑음', partly: '구름 조금', cloudy: '흐림', fog: '안개', rain: '비', snow: '눈', storm: '천둥번개' },
      hi: '최고', lo: '최저', rain: '비 올 확률', feels: '체감',
      events: '다가오는 일정', noEvents: '30일 안에 잡힌 일정이 없어요.', eventsOff: '캘린더를 불러오지 못했어요.', allDay: '종일', inDays: function (n) { return n === 0 ? '오늘' : n === 1 ? '내일' : n + '일 뒤'; }, ongoing: '진행 중',
      ministryMonth: function (mo) { return mo + '월 사역 현황'; }, ministryYear: function (y) { return y + '년 사역 현황'; }, prayers: '기도제목', notices: '이번 주 공지', ministry: '사역 현황',
      next: function (x) { return '다음 화면: ' + x; }, cont: '(이어서)', tapBack: '화면을 누르면 신청표로 · 옆으로 밀면 다음 화면',
      stat: { reach: '복음 도달', heard: '복음 들은 인원', salvations: '구원', dedications: '헌신', camp: '캠프 참석', events: '행사 참석' },
      goalOf: function (g, p) { return '/ 목표 ' + g + ' · ' + p + '%'; }, goalAria: function (p) { return '올해 복음 도달 목표의 ' + p + '%'; },
      monthNote: function (mo, next) { return mo + '월 보고까지 모은 숫자예요 · ' + next + '월 숫자는 다음 달 초에 보여요'; }, partial: function (y) { return y + '년은 포탈 보고를 연중에 시작해 일부만 집계돼요'; },
      anon: '익명', pinned: '고정', due: function (d) { return '마감 ' + d; },
      hint: '빈 칸을 누르고 이름을 고르면 신청돼요. 이름을 누르면 취소할 수 있어요.', moreBelow: '아래에 더 있어요', toTop: '맨 위로',
      synced: function (t) { return t + ' 확인'; }, offline: '연결이 끊겼어요. 다시 시도하고 있어요.', demo: '예시 화면 — 실제 신청표가 아니에요',
      emptyWeek: '이 주에는 열린 칸이 없어요.',
      pickTitle: function (when, what) { return when + ' ' + what; }, pickSub: '이름을 누르면 바로 신청돼요.', often: '자주 신청하는 이름', everyone: '평택센터 멤버', close: '닫기', noMembers: '이름 목록을 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.',
      cancelTitle: function (name) { return name + ' 님 신청을 취소할까요?'; }, cancelDo: '신청 취소하기', cancelKeep: '그대로 두기',
      added: function (name, what) { return name + ' 님, ' + what + ' 신청했어요.'; }, noPhone: '포탈에 휴대폰 번호가 없어서 알림은 가지 않아요.', removed: function (name) { return name + ' 님 신청을 취소했어요.'; }, undo: '되돌리기',
      err: { input: '다시 눌러 주세요.', closed: '닫힌 칸이에요.', full: '방금 정원이 찼어요.', dup: '이미 신청한 칸이에요.', taken: function (n) { return (n || '다른 분') + ' 님이 먼저 신청했어요.'; }, past: '지난 날짜는 바꿀 수 없어요.', range: '화면에 보이는 두 주 안에서만 신청할 수 있어요.', member: '이름 목록이 바뀌었어요. 다시 골라 주세요.', race: '다른 분과 동시에 눌렀어요. 다시 눌러 주세요.', net: '연결이 불안정해요. 다시 눌러 주세요.' },
      setupFirst: '이 기기를 월코 대시보드로 켜기', setupFirstText: '이 화면은 전용 열쇠로만 열려요. 포탈 관리자 계정으로 한 번 로그인하면 이 기기에 열쇠가 저장되고, 그다음부터는 로그인 없이 켜집니다.',
      setupRevoked: '열쇠가 바뀌었어요', setupRevokedText: '관리자가 열쇠를 새로 만들어서 이 기기의 연결이 끊겼어요. 포탈 관리자 계정으로 다시 켜 주세요.',
      setupManage: '대시보드 관리', setupManageText: '포탈 관리자 계정으로 로그인하면 열쇠와 최근 기록을 볼 수 있어요.',
      email: '포탈 이메일', pw: '비밀번호', login: '로그인', loginFail: '로그인하지 못했어요.', adminOnly: '포탈 관리자 계정만 켤 수 있어요.',
      use: '이 기기를 대시보드로 쓰기', rotate: '열쇠 새로 만들기', rotateConfirm: '열쇠를 새로 만들면 지금 켜져 있는 다른 대시보드 화면은 모두 끊겨요. 새로 만들까요?', off: '이 기기에서 대시보드 끄기',
      link: '다른 기기에서 열 주소', logTitle: '화면에서 넣고 뺀 최근 기록', logAdd: '신청', logRemove: '취소', back: '대시보드로 돌아가기', demoLink: '예시 화면 보기',
    },
    en: {
      doc: 'WOLKO Dashboard', title: 'Sign-up sheet', thisWeek: 'This week', nextWeek: 'Next week', lang: '한국어', full: 'Full screen', fullOff: 'Exit full screen', admin: 'Manage',
      kitchen: 'Kitchen duty', drive: 'Rides', today: 'Today', closed: 'Closed', add: 'Sign up', spots: function (n) { return n + (n === 1 ? ' spot' : ' spots'); },
      am_prep: 'Breakfast prep', am_clean: 'Breakfast clean-up', lunch_prep: 'Lunch prep', lunch_clean: 'Lunch clean-up', dinner_prep: 'Dinner prep', dinner_clean: 'Dinner clean-up', pickup: 'Morning pick-up', dropoff: 'Drop-off',
      mealAt: function (t) { return 'Meal ' + t; }, meal: { am: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' }, prep: 'Prep', clean: 'Clean-up',
      days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], daysLong: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
      dateLong: function (p) { return this.daysLong[p.wd] + ', ' + this.months[p.mo - 1] + ' ' + p.d; },
      am: 'AM', pm: 'PM',
      wx: { clear: 'Clear', partly: 'Partly cloudy', cloudy: 'Cloudy', fog: 'Fog', rain: 'Rain', snow: 'Snow', storm: 'Thunderstorm' },
      hi: 'High', lo: 'Low', rain: 'Rain chance', feels: 'Feels like',
      events: 'Coming up', noEvents: 'Nothing on the calendar in the next 30 days.', eventsOff: 'Could not load the calendar.', allDay: 'All day', inDays: function (n) { return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : 'In ' + n + ' days'; }, ongoing: 'Now',
      ministryMonth: function (mo) { return 'Ministry in ' + this.months[mo - 1]; }, ministryYear: function (y) { return 'Ministry in ' + y + ' so far'; }, prayers: 'Prayer requests', notices: 'This week’s notices', ministry: 'Ministry',
      next: function (x) { return 'Next: ' + x; }, cont: '(cont.)', tapBack: 'Tap to go back to the sign-up sheet · swipe for the next screen',
      stat: { reach: 'Gospel reach', heard: 'Heard gospel', salvations: 'Salvations', dedications: 'Dedications', camp: 'At camps', events: 'At events' },
      goalOf: function (g, p) { return '/ goal ' + g + ' · ' + p + '%'; }, goalAria: function (p) { return p + '% of this year’s gospel reach goal'; },
      monthNote: function (mo, next) { return 'Monthly figures are for ' + this.months[mo - 1] + ' · ' + this.months[next - 1] + ' appears early next month'; }, partial: function (y) { return 'Partial totals: portal reports began mid-' + y; },
      anon: 'Anonymous', pinned: 'Pinned', due: function (d) { return 'Due ' + d; },
      hint: 'Tap an open spot and pick your name to sign up. Tap a name to cancel.', moreBelow: 'More below', toTop: 'Back to top',
      synced: function (t) { return 'Checked ' + t; }, offline: 'Connection lost. Trying again.', demo: 'Sample screen — not the real sheet',
      emptyWeek: 'No open spots this week.',
      pickTitle: function (when, what) { return what + ', ' + when; }, pickSub: 'Tap your name to sign up right away.', often: 'Often signs up', everyone: 'Pyeongtaek Center members', close: 'Close', noMembers: 'Could not load the name list. Try again in a moment.',
      cancelTitle: function (name) { return 'Cancel ' + name + '’s sign-up?'; }, cancelDo: 'Cancel sign-up', cancelKeep: 'Keep it',
      added: function (name, what) { return name + ' signed up for ' + what + '.'; }, noPhone: 'No mobile number on the portal account, so no reminder will be sent.', removed: function (name) { return name + '’s sign-up was cancelled.'; }, undo: 'Undo',
      err: { input: 'Please tap again.', closed: 'This spot is closed.', full: 'This spot just filled up.', dup: 'Already signed up for this spot.', taken: function (n) { return (n || 'Someone') + ' signed up first.'; }, past: 'Past dates cannot be changed.', range: 'Sign-ups are open for the two weeks on screen.', member: 'The name list changed. Please pick again.', race: 'Someone tapped at the same moment. Please tap again.', net: 'The connection is unstable. Please tap again.' },
      setupFirst: 'Turn this device into the WOLKO dashboard', setupFirstText: 'This screen opens only with its own key. Log in once with a portal admin account and the key is saved on this device. After that it opens without logging in.',
      setupRevoked: 'The key was changed', setupRevokedText: 'An admin made a new key, so this device was disconnected. Turn it on again with a portal admin account.',
      setupManage: 'Manage the dashboard', setupManageText: 'Log in with a portal admin account to see the key and recent activity.',
      email: 'Portal email', pw: 'Password', login: 'Log in', loginFail: 'Could not log in.', adminOnly: 'Only portal admin accounts can turn this on.',
      use: 'Use this device as the dashboard', rotate: 'Make a new key', rotateConfirm: 'A new key disconnects every other dashboard screen that is on right now. Make a new key?', off: 'Turn the dashboard off on this device',
      link: 'Address for another device', logTitle: 'Recent sign-ups and cancellations from the screen', logAdd: 'Signed up', logRemove: 'Cancelled', back: 'Back to the dashboard', demoLink: 'See a sample screen',
    },
  };
  var lang = (function () { try { return localStorage.getItem(LANG_STORE) === 'en' ? 'en' : 'ko'; } catch (e) { return 'ko'; } })();
  function t(k) { var v = I18N[lang][k]; if (v === undefined) v = I18N.ko[k]; if (typeof v !== 'function') return v; return v.apply(I18N[lang], Array.prototype.slice.call(arguments, 1)); }

  /* ── 시간(한국 시간) ── */
  function nowMs() { return window.WolkoSkyTime ? window.WolkoSkyTime.nowMs() : Date.now(); }
  function kst(ms) { var d = new Date(ms + 9 * 3600000); return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() }; }
  function pad(n) { return String(n).padStart(2, '0'); }
  function ymd(p) { return p.y + '-' + pad(p.mo) + '-' + pad(p.d); }
  function parseYmd(s) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; }
  function addDays(s, n) { return new Date(parseYmd(s) + n * DAY).toISOString().slice(0, 10); }
  function weekdayOf(s) { return new Date(parseYmd(s)).getUTCDay(); }
  function md(s) { var m = /^\d{4}-(\d{2})-(\d{2})/.exec(s); return (+m[1]) + '/' + (+m[2]); }
  function todayStr() { return ymd(kst(nowMs())); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; }

  /* ── 상태 ── */
  var board = null, rev = '', week = 0, weekPicked = false, seenKeys = null, idleRefitted = false;
  var key = '', badKey = '', lastFull = 0, lastOk = 0, offline = false, pollTimer = 0, settleTimers = [], polling = false, gen = 0;   // gen: 열쇠를 바꾸거나 끄면 올린다 — 그 전에 보낸 요청의 답은 버린다
  var lastTouch = Date.now(), startedAt = Date.now(), dayNow = todayStr();
  var modal = null;   // { type: 'pick' | 'cancel', kind, date, slot, person? }

  /* ── 열쇠 ── */
  function loadKey() {
    var m = /[#&]k=([a-z0-9]{24,})/.exec(location.hash || '');
    if (m) {
      try { localStorage.setItem(KEY_STORE, m[1]); } catch (e) {}
      key = m[1];
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}   // 주소창 · 방문 기록에 열쇠가 남지 않게
      return;
    }
    try { key = localStorage.getItem(KEY_STORE) || ''; } catch (e) { key = ''; }
  }
  function saveKey(k) { gen++; polling = false; key = k || ''; try { if (key) localStorage.setItem(KEY_STORE, key); else localStorage.removeItem(KEY_STORE); } catch (e) {} }

  /* ── 서버 ── */
  function api(method, path, body) {
    return fetch(path, { method: method, cache: 'no-store', headers: Object.assign({ 'X-Board-Key': key }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (data) { return { status: res.status, ok: res.ok, data: data }; }); });
  }
  function isNight() { var h = kst(Date.now()).h; return h >= 23 || h < 6; }
  function schedule(ms) { clearTimeout(pollTimer); pollTimer = setTimeout(function () { poll(false); }, ms === undefined ? (isNight() ? NIGHT_POLL_MS : POLL_MS) : ms); }

  function poll(force) {
    if (DEMO || !key || key === badKey) return Promise.resolve();   // 거절된 열쇠로는 다시 묻지 않는다(다시 물으면 적고 있던 로그인이 지워진다)
    if (polling) { if (force) setTimeout(function () { poll(true); }, 400); return Promise.resolve(); }
    polling = true;
    var g = gen;
    var full = force || !board || Date.now() - lastFull > FULL_MS;
    return api('GET', '/api/board/state' + (full || !rev ? '' : '?rev=' + encodeURIComponent(rev))).then(function (r) {
      if (g !== gen) return;                                   // 그 사이 열쇠를 바꾸거나 껐다 — 늦게 온 답은 버린다
      polling = false;
      if (r.status === 401) { badKey = key; stopBoard(); showSetup(board ? 'revoked' : 'first'); return; }
      if (!r.ok) throw new Error('state ' + r.status);
      offline = false; lastOk = Date.now();
      if (r.data.version && r.data.version !== VERSION && reloadFor(r.data.version)) return;
      if (r.data.same) { paintSync(); schedule(); return; }
      var changed = !!rev && r.data.rev !== rev;
      rev = r.data.rev || ''; lastFull = Date.now();
      apply(r.data);
      // KV 는 다른 지역에서 쓴 값이 1분쯤 늦게 보일 수 있다 — 바뀐 직후에는 조금 뒤에 두 번 더 통째로 읽는다
      if (changed) { clearSettle(); settleTimers = SETTLE_MS.map(function (ms) { return setTimeout(function () { poll(true); }, ms); }); }
      schedule();
    }).catch(function () {
      if (g !== gen) return;
      polling = false; offline = true; paintSync(); schedule();
    });
  }
  function clearSettle() { settleTimers.forEach(clearTimeout); settleTimers = []; }
  /** 서버의 화면 버전이 다르면 한 번 새로고침한다(true). 새로고침해도 여전히 다르면 그대로 쓴다(false) — 빈 화면으로 두지 않는다 */
  function reloadFor(version) {
    var flag = 'wolko-board-reloaded';
    try { if (sessionStorage.getItem(flag) === version) return false; sessionStorage.setItem(flag, version); } catch (e) { return false; }
    location.reload();
    return true;
  }

  /* ── 화면에 올릴 날(서버의 visibleDays 와 같은 규칙) ── */
  function weekDays(w) { return board.days.slice(w * 7, w * 7 + 7); }
  function visibleDays(days) {
    var k = Object.keys(board.kitchen.cells), d = board.drive.cells;
    return days.filter(function (date) {
      return k.some(function (id) { return id.indexOf(date + ':') === 0; }) || Object.keys(d).some(function (id) { return id.indexOf(date + ':') === 0 && (!d[id].closed || d[id].person); });
    });
  }
  /** 이번 주에 남은 날이 없으면(주말) 다음 주를 먼저 보여 준다 */
  function defaultWeek() {
    var vis = visibleDays(weekDays(0));
    return vis.some(function (d) { return d >= board.today; }) ? 0 : 1;
  }

  function apply(data) {
    var firstTime = !board;
    board = data;
    if (firstTime || !weekPicked) week = defaultWeek();
    if (firstTime) $('setup').hidden = true;                  // 관리 화면을 보고 있는 동안에는 뒤에서 새로 받아도 닫지 않는다
    $('board').hidden = false;
    if (window.BoardSky) window.BoardSky.setWeather(forcedWeather() || data.weather || { kind: 'clear' });
    renderGrid(); renderWeather(); renderPanel(true); renderSlides(true); paintSync();
    if (modal) refreshModal();
  }

  /* ── 신청표 ── */
  function slotLabel(slot) { return t(slot); }
  function cellKeysOf() {
    var keys = {};
    Object.keys(board.kitchen.cells).forEach(function (id) { board.kitchen.cells[id].people.forEach(function (p) { keys['k:' + id + ':' + p.id] = 1; }); });
    Object.keys(board.drive.cells).forEach(function (id) { var p = board.drive.cells[id].person; if (p) keys['d:' + id + ':' + p.id] = 1; });
    return keys;
  }
  function renderGrid() {
    var grid = $('grid');
    var days = weekDays(week), vis = visibleDays(days);
    var keysNow = cellKeysOf(), fresh = seenKeys ? function (k) { return !seenKeys[k]; } : function () { return false; };
    $('tabThis').classList.toggle('is-on', week === 0); $('tabNext').classList.toggle('is-on', week === 1);
    $('tabThis').setAttribute('aria-selected', week === 0); $('tabNext').setAttribute('aria-selected', week === 1);
    // "이번 주"와 날짜를 따로 담는다 — 자리가 모자라면 날짜가 아랫줄로 내려가 단추 밖으로 삐져나가지 않는다
    weekTab($('tabThis'), t('thisWeek'), md(board.days[0]) + '–' + md(board.days[6]));
    weekTab($('tabNext'), t('nextWeek'), md(board.days[7]) + '–' + md(board.days[13]));
    grid.textContent = '';
    if (!vis.length) { grid.className = 'bd-grid is-empty'; grid.style.gridTemplateRows = ''; grid.appendChild(el('p', 'bd-empty', t('emptyWeek'))); seenKeys = keysNow; fitRoom(); return; }   // 앞 주의 줄 높이 · '아래에 더 있어요' 단추가 남지 않게
    grid.className = 'bd-grid' + (vis.length >= DENSE_COLS ? ' is-dense' : '');   // can-scroll · at-end 는 끝에서 fitGrid 가 다시 붙인다
    grid.style.setProperty('--cols', vis.length);

    var kRows = K_SLOTS.filter(function (slot) { return vis.some(function (d) { return board.kitchen.cells[d + ':' + slot]; }); });
    // 줄마다 자리를 직접 정한다(grid-row) — 끼니(아침 · 점심 · 저녁)와 차량을 색 띠로 묶어 한눈에 구분되게.
    var rows = [], rowNo = 0;
    function put(node, row, col, rowEnd, colEnd) { node.style.gridRow = row + (rowEnd ? ' / ' + rowEnd : ''); node.style.gridColumn = col + (colEnd ? ' / ' + colEnd : ''); grid.appendChild(node); return node; }
    function addRow(size) { rows.push(size); return ++rowNo; }
    function head(text, cls) { var h = el('div', 'bd-sec ' + cls); var h2 = el('h2'); h2.appendChild(el('span', 'bd-sec-tag', text)); h.appendChild(h2); put(h, addRow('auto'), 1, 0, -1); }
    function band(group, from, to) { var b = el('div', 'bd-band'); b.dataset.group = group; b.setAttribute('aria-hidden', 'true'); grid.insertBefore(b, grid.firstChild); b.style.gridRow = from + ' / ' + (to + 1); b.style.gridColumn = '1 / -1'; }

    // 요일 줄
    var r0 = addRow('auto');
    var headBg = el('div', 'bd-head-bg'); headBg.setAttribute('aria-hidden', 'true'); put(headBg, r0, 1, 0, -1);
    vis.forEach(function (date, i) {
      var c = el('div', 'bd-day' + (date === board.today ? ' is-today' : '') + (date < board.today ? ' is-past' : ''));
      c.appendChild(el('span', 'bd-day-name', t('days')[weekdayOf(date)]));
      c.appendChild(el('span', 'bd-day-date', md(date)));
      if (date === board.today) c.appendChild(el('span', 'bd-day-today', t('today')));
      put(c, r0, i + 3);
    });

    if (kRows.length) {
      head(t('kitchen'), 'is-kitchen');
      var firstBand = true;
      ['am', 'lunch', 'dinner'].forEach(function (meal) {
        var slots = kRows.filter(function (slot) { return slot.indexOf(meal + '_') === 0; });
        if (!slots.length) return;
        if (!firstBand) addRow('0.3rem');   // 끼니 사이 틈
        firstBand = false;
        var first = rowNo + 1;
        slots.forEach(function (slot) {
          var r = addRow(rowWeight(vis, slot));
          var lab = el('div', 'bd-row-label'); lab.dataset.group = meal;
          lab.appendChild(el('strong', '', t(/_prep$/.test(slot) ? 'prep' : 'clean')));
          put(lab, r, 2);
          vis.forEach(function (date, i) { put(kitchenCell(date, slot, fresh), r, i + 3).dataset.group = meal; });
        });
        var ml = el('div', 'bd-meal'); ml.dataset.group = meal;
        ml.appendChild(el('strong', '', t('meal')[meal]));
        var at = board.kitchen.meals && board.kitchen.meals[meal];
        if (at) ml.appendChild(el('span', '', t('mealAt', at.replace(/^0/, ''))));
        put(ml, first, 1, rowNo + 1);
        band(meal, first, rowNo);
      });
    }
    head(t('drive'), 'is-drive');
    var dFirst = rowNo + 1;
    D_SLOTS.forEach(function (slot) {
      var r = addRow(rowSize(1, vis.length >= DENSE_COLS).replace(/[\d.]+fr/, '0.9fr'));
      var lab = el('div', 'bd-row-label is-wide'); lab.dataset.group = 'drive'; lab.appendChild(el('strong', '', slotLabel(slot)));
      put(lab, r, 1, 0, 3);
      vis.forEach(function (date, i) { put(driveCell(date, slot, fresh), r, i + 3).dataset.group = 'drive'; });
    });
    band('drive', dFirst, rowNo);
    grid.style.gridTemplateRows = rows.join(' ');
    seenKeys = keysNow;
    fitRoom();
  }
  function weekTab(btn, label, dates) { btn.textContent = ''; btn.appendChild(el('span', 'bd-tab-label', label)); btn.appendChild(document.createTextNode(' ')); btn.appendChild(el('span', 'bd-tab-dates', dates)); }
  // 단추 글씨가 단추 밖으로 나가거나 … 으로 잘리지 않게: 넘치는 단추만 글씨를 줄이고, 그래도 넘치면 두 줄로 내려 더 줄인다.
  // 읽기와 쓰기를 단계별로 모아서 한다(단추마다 번갈아 재면 화면 계산이 수십 번 일어난다).
  var FIT_SEL = 'button, a.bd-btn, span.bd-name';
  // 글씨 폭은 소수점까지 잰다 — "…" 은 0.1px 만 넘쳐도 붙기 때문에, 정수로 반올림된 scrollWidth 로는 놓친다
  function textWidth(node) { var r = document.createRange(); r.selectNodeContents(node); return r.getBoundingClientRect().width; }
  function innerWidth(e) {
    var cs = getComputedStyle(e);
    return e.getBoundingClientRect().width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) - (parseFloat(cs.borderLeftWidth) || 0) - (parseFloat(cs.borderRightWidth) || 0);
  }
  // 넘치는 정도: 1 이하면 맞는다(글씨 폭 ÷ 들어갈 자리). 두 줄일 때는 줄 수가 넘치는지만 본다
  function overflowRatio(b) {
    var wrap = b.classList.contains('is-wrap'), worst = 0;
    var t = b.querySelector('.bd-name-text');
    if (t) {
      if (t.scrollHeight > t.clientHeight + 1) return 2;
      if (!wrap) worst = Math.max(worst, textWidth(t) / Math.max(1, innerWidth(t)));
    }
    if (b.scrollHeight > b.clientHeight + 1 && getComputedStyle(b).overflow !== 'visible') return 2;
    if (!wrap) {
      var room = innerWidth(b);
      // 말줄임(…)이 없는 단추는 글씨 폭과 칸 폭이 같아 반올림으로 1px 미만 넘쳐 보일 수 있다 — 0.5px 넘게 넘칠 때만 넘친 것으로 친다
      var strict = getComputedStyle(b).textOverflow === 'ellipsis';
      for (var n = b.firstChild; n; n = n.nextSibling) if (n.nodeType === 3 && n.textContent.trim()) {
        var tw = textWidth(n);
        if (strict || tw - room > 0.5) worst = Math.max(worst, tw / Math.max(1, room));
      }
    }
    var br = b.getBoundingClientRect();
    for (var i = 0; i < b.children.length; i++) {
      var r = b.children[i].getBoundingClientRect();
      if (!r.width) continue;
      if (r.bottom > br.bottom + 0.5 || r.top < br.top - 0.5) return 2;
      if (r.right > br.right + 0.05 || r.left < br.left - 0.05) worst = Math.max(worst, (br.width + Math.max(0, br.left - r.left) + Math.max(0, r.right - br.right)) / Math.max(1, br.width));
    }
    return worst > 1.0005 ? worst : 0;
  }
  function overflowing(b) { return overflowRatio(b) > 0; }
  function fitButtons(root) {
    if (!root) return;
    var list = [].slice.call(root.querySelectorAll(FIT_SEL));
    list.forEach(function (b) { if (b.style.fontSize || b.classList.contains('is-wrap')) { b.style.fontSize = ''; b.classList.remove('is-wrap'); } });
    var bad = [];
    list.forEach(function (b) { if (b.offsetWidth > 0) { var over = overflowRatio(b); if (over) bad.push({ b: b, over: over }); } });
    if (!bad.length) return;
    bad.forEach(function (x) { x.base = parseFloat(getComputedStyle(x.b).fontSize) || 16; });
    // 1단계: 한 줄 그대로 맞는 크기까지(원래의 78%보다 작게는 줄이지 않는다). 글자 사이 · 반올림 여유로 조금 더 줄인다
    bad.forEach(function (x) { x.b.style.fontSize = Math.max(x.base * 0.78, x.base / x.over * 0.95).toFixed(2) + 'px'; });
    // 2~4단계: 두 줄로 내리고, 그래도 넘치면 조금씩 더 줄인다
    [0.86, 0.74, 0.64].forEach(function (scale, step) {
      bad = bad.filter(function (x) { return overflowing(x.b); });
      bad.forEach(function (x) { if (!step) x.b.classList.add('is-wrap'); x.b.style.fontSize = (x.base * scale).toFixed(2) + 'px'; });
    });
  }
  // 요일 머리칸("수 12/9 오늘" · "Wed 12/9 Today")이 칸보다 넓으면 촘촘한 보기처럼 세로로 쌓는다
  function fitDays(grid) {
    var days = [].slice.call(grid.querySelectorAll('.bd-day'));
    days.forEach(function (d) { d.classList.remove('is-stack'); });
    if (grid.classList.contains('is-dense')) return;
    days.filter(function (d) {
      var box = d.getBoundingClientRect(), cs = getComputedStyle(d), left = box.left + (parseFloat(cs.paddingLeft) || 0) - 0.05, right = box.right - (parseFloat(cs.paddingRight) || 0) + 0.05;
      return [].some.call(d.children, function (k) { var r = k.getBoundingClientRect(); return r.width && (r.left < left || r.right > right); });
    }).forEach(function (d) { d.classList.add('is-stack'); });
  }
  // 위아래 여백: 줄이 적어 자리가 남으면 넉넉하게, 줄이 많아 표가 밀릴 것 같으면(아침까지 열린 주 등) 여백을 줄여 한 화면에 담는다.
  // 한 번 줄이면 화면 크기가 바뀔 때까지 그대로 둔다 — 주를 바꾸거나 신청이 늘고 줄 때마다 머리줄 · 아랫줄이 위아래로 뛰지 않게.
  // fresh(화면 크기가 바뀜)일 때만 처음부터 다시 정한다. 미는 도중에는 바꾸지 않는다.
  function refit() { if (board) { renderPanel(true); renderSlides(true); fitRoom(true); } if (modal) fitButtons($('modal')); if (!$('setup').hidden) fitButtons($('setup')); }
  // 글꼴이 늦게 들어오면 칸 크기는 그대로여도 글자 폭이 바뀐다 — 넘어가는 화면의 장 나누기를 다시 잰다(창 크기 변화는 sig 에 칸 크기가 있어 따로 지우지 않는다)
  function refitFonts() { slideSig = ''; refit(); }
  function fitRoom(fresh) {
    var grid = $('grid'), sheet = grid.closest('.bd-sheet');
    fitDays(grid);
    fitButtons(sheet);
    if (fresh) sheet.classList.remove('is-tight');
    if (grid.scrollHeight > grid.clientHeight + 6) sheet.classList.add('is-tight');
    fitGrid();
  }
  // 줄이 많아 표가 위아래로 밀릴 때만: 아래쪽을 흐리게 하고 "아래에 더 있어요" 단추를 보인다(끝까지 내리면 "맨 위로")
  function fitGrid() {
    var grid = $('grid'), btn = $('moreBtn');
    var can = grid.scrollHeight > grid.clientHeight + 6, end = can && grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 6;
    grid.classList.toggle('can-scroll', can); grid.classList.toggle('at-end', end);
    btn.hidden = !can; btn.textContent = end ? t('toTop') : t('moreBelow');
  }
  // 한 칸에 들어가는 이름표 + 신청 단추 수가 가장 많은 날에 맞춰 줄 높이를 정한다(클린업 4명까지).
  // 최소 높이(rem)도 함께 준다 — 줄이 아주 많아 다 들어가지 않으면 이름표가 잘리는 대신 표가 위아래로 밀린다. 숫자는 board.css 의 이름표 최소 높이와 맞춘다.
  function rowSize(most, dense) {
    var tag = dense ? 1.5 : most >= 3 ? 1.55 : 1.7, gap = dense ? 0.18 : most >= 3 ? 0.22 : 0.3, pad = dense ? 0.5 : 0.66;
    return 'minmax(' + (pad + most * tag + (most - 1) * gap).toFixed(2) + 'rem, ' + (0.3 + most * 0.55).toFixed(2) + 'fr)';
  }
  function rowWeight(vis, slot) {
    var most = 1;
    vis.forEach(function (date) { var cell = board.kitchen.cells[date + ':' + slot]; if (cell) most = Math.max(most, itemsIn(cell, date)); });
    return rowSize(most, vis.length >= DENSE_COLS);
  }
  function itemsIn(cell, date) { return cell.people.length + (!cell.closed && date >= board.today && cell.people.length < cell.cap ? 1 : 0); }
  function cellBase(date, extra) { return el('div', 'bd-cell' + (date === board.today ? ' is-today' : '') + (date < board.today ? ' is-past' : '') + (extra || '')); }
  function nameTag(kind, date, slot, person, isNew) {
    var past = date < board.today;
    var b = el(past ? 'span' : 'button', 'bd-name' + (isNew ? ' is-new' : ''));
    b.appendChild(el('span', 'bd-name-text', person.name));   // 긴 이름은 끝을 … 으로 줄인다
    if (!past) { b.type = 'button'; b.addEventListener('click', function () { openCancel(kind, date, slot, person); }); }
    return b;
  }
  function addButton(kind, date, slot, left) {
    var b = el('button', 'bd-add'); b.type = 'button';
    b.appendChild(el('span', '', t('add')));
    if (left > 1) b.appendChild(el('small', '', t('spots', left)));
    b.addEventListener('click', function () { openPicker(kind, date, slot); });
    return b;
  }
  function kitchenCell(date, slot, fresh) {
    var cell = board.kitchen.cells[date + ':' + slot];
    if (!cell) { var c0 = cellBase(date, ' is-closed'); c0.appendChild(el('span', 'bd-closed', t('closed'))); return c0; }
    var c = cellBase(date, (cell.people.length >= cell.cap ? ' is-full' : '') + (itemsIn(cell, date) >= 3 ? ' is-many' : ''));
    cell.people.forEach(function (p) { c.appendChild(nameTag('kitchen', date, slot, p, fresh('k:' + date + ':' + slot + ':' + p.id))); });
    if (!cell.closed && date >= board.today && cell.people.length < cell.cap) c.appendChild(addButton('kitchen', date, slot, cell.cap - cell.people.length));
    return c;
  }
  function driveCell(date, slot, fresh) {
    var cell = board.drive.cells[date + ':' + slot];
    if (!cell || (cell.closed && !cell.person)) { var c0 = cellBase(date, ' is-closed'); c0.appendChild(el('span', 'bd-closed', t('closed'))); return c0; }
    var c = cellBase(date, cell.person ? ' is-full' : '');
    if (cell.person) c.appendChild(nameTag('drive', date, slot, cell.person, fresh('d:' + date + ':' + slot + ':' + cell.person.id)));
    else if (date >= board.today) c.appendChild(addButton('drive', date, slot, 1));
    return c;
  }

  /* ── 시계 ── */
  var shownClock = '';
  function tick() {
    var p = kst(nowMs());
    var h12 = p.h % 12 || 12, text = h12 + ':' + pad(p.mi);
    if (text !== shownClock) {
      var box = $('clockDigits'), old = shownClock;
      box.textContent = '';
      // 자릿수가 바뀌면(9:59 → 10:00) 모두 새로, 아니면 바뀐 숫자만 굴러 들어온다
      for (var i = 0; i < text.length; i++) {
        var ch = text[i], isNew = old.length !== text.length || old[i] !== ch;
        var s = el('span', ch === ':' ? 'bd-colon' : 'bd-digit' + (isNew && old ? ' is-in' : ''), ch);
        box.appendChild(s);
      }
      shownClock = text;
      $('clockAmpm').textContent = p.h < 12 ? t('am') : t('pm');
      $('dateText').textContent = t('dateLong', p);
    }
    $('clockSec').textContent = pad(p.s);
    if (screenIdx) paintSlideClock();
    var today = ymd(p);
    if (today !== dayNow) { dayNow = today; applySeason(); if (DEMO) { board = demoBoard(); apply(board); } else poll(true); }
  }

  /* ── 날씨 · 계절 ── */
  function forcedWeather() { var k = qs.get('weather'); return k && I18N.ko.wx[k] ? { kind: k } : null; }
  function seasonNow() {
    var s = qs.get('season'); if (['spring', 'summer', 'autumn', 'winter'].indexOf(s) >= 0) return s;
    var m = kst(nowMs()).mo; return m >= 3 && m <= 5 ? 'spring' : m >= 6 && m <= 8 ? 'summer' : m >= 9 && m <= 11 ? 'autumn' : 'winter';
  }
  function applySeason() { var s = seasonNow(); document.body.dataset.season = s; if (window.BoardSky) window.BoardSky.setSeason(s); }
  function renderWeather() {
    var w = board && board.weather, forced = forcedWeather();
    if (!w && !forced) { $('wx').hidden = true; return; }
    $('wx').hidden = false;
    var kind = (forced && forced.kind) || w.kind;
    $('wxTemp').textContent = w && w.temp !== null && w.temp !== undefined ? w.temp + '°' : '';
    $('wxKind').textContent = t('wx')[kind] || '';
    var more = $('wxMore'); more.textContent = '';
    function bit(label, value) { if (value === null || value === undefined) return; var s = el('span'); s.appendChild(document.createTextNode(label + ' ')); s.appendChild(el('b', '', value)); more.appendChild(s); }
    if (w) { bit(t('hi'), w.hi === null || w.hi === undefined ? null : w.hi + '°'); bit(t('lo'), w.lo === null || w.lo === undefined ? null : w.lo + '°'); bit(t('rain'), w.rain === null || w.rain === undefined ? null : w.rain + '%'); }
  }

  /* ── 왼쪽 아래 칸: 다가오는 일정 — 몇 개씩 5초마다 넘긴다 ── */
  var panelPages = [], panelIdx = 0, panelTimer = 0, panelSig = '';
  function eventDate(v) { return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ymd(kst(Date.parse(v))); }
  function eventTime(v) { var p = kst(Date.parse(v)); var h = p.h % 12 || 12; return lang === 'ko' ? (p.h < 12 ? '오전 ' : '오후 ') + h + (p.mi ? ':' + pad(p.mi) : '시') : h + (p.mi ? ':' + pad(p.mi) : '') + (p.h < 12 ? ' AM' : ' PM'); }
  // 한 번에 몇 개 보일지 — 시계 아래 남는 높이에 맞춘다(2~4개). 세로 화면은 3개. 칸의 높이도 이 값으로 고정한다(장이 바뀌어도 칸이 들썩이지 않게)
  function perPage() {
    if (window.matchMedia('(max-aspect-ratio: 1/1)').matches) return 3;
    var sky = $('sky'), now = sky.querySelector('.bd-now'), rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    var free = sky.clientHeight - (now ? now.offsetTop + now.offsetHeight : 0) - 9.2 * rem;
    return Math.max(2, Math.min(4, Math.floor(free / (3.3 * rem))));
  }
  function fmtNum(n) { return (Number(n) || 0).toLocaleString(lang === 'ko' ? 'ko-KR' : 'en-US'); }
  function remPx() { return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16; }

  function renderPanel(reset) {
    var body = $('panelBody'), card = $('events'), per = perPage(), events = board && board.events;
    // 15초마다 다시 받아도 내용이 그대로면 건드리지 않는다 — 넘기던 장이 처음으로 돌아가거나 깜빡이지 않게
    var sig = lang + '|' + (board ? board.today : '') + '|' + per + '|' + JSON.stringify(events || null);
    if (reset && sig === panelSig && body.firstChild) return;
    var was = panelIdx;
    panelSig = sig;
    card.style.setProperty('--per', per); card.dataset.per = per;
    panelPages = [];
    if (!events || !events.length) panelPages.push(null);
    else for (var i = 0; i < events.length; i += per) panelPages.push(events.slice(i, i + per));
    panelIdx = was < panelPages.length ? was : 0;
    paintPanel();
  }
  function paintPanel() {
    clearTimeout(panelTimer);
    var body = $('panelBody');
    if (!board || !panelPages.length) return;   // 열쇠를 바꾸거나 끄는 사이(board = null)에는 그리지 않는다
    body.textContent = '';
    $('eventsTitle').textContent = t('events');
    var list = el('ol', 'bd-events-list'), items = panelPages[panelIdx];
    body.appendChild(list);
    if (!items) list.appendChild(el('li', 'bd-event is-note', board.events ? t('noEvents') : t('eventsOff')));
    else items.forEach(function (e, i) { list.appendChild(eventNode(e, i, 'li')); });
    $('eventsPage').textContent = panelPages.length > 1 ? (panelIdx + 1) + ' / ' + panelPages.length : '';
    if (panelPages.length > 1) panelTimer = setTimeout(function () { panelIdx = (panelIdx + 1) % panelPages.length; paintPanel(); }, PANEL_MS);
  }
  function eventNode(e, i, tag) {
    var start = eventDate(e.start), endDay = e.allDay ? addDays(eventDate(e.end), -1) : eventDate(e.end || e.start);
    var days = Math.round((parseYmd(start) - parseYmd(board.today)) / DAY);
    var li = el(tag, 'bd-event' + (days <= 0 ? ' is-today' : ''));
    li.style.animationDelay = (i * 70) + 'ms';
    var when = el('div', 'bd-event-when');
    when.appendChild(el('strong', '', days < 0 ? t('ongoing') : t('inDays', days)));
    when.appendChild(el('span', '', md(start) + ' ' + t('days')[weekdayOf(start)] + (endDay > start ? ' – ' + md(endDay) : '')));
    var what = el('div', 'bd-event-what');
    var tr = e[lang] || {};   // 고른 언어로 옮겨 둔 제목 · 장소가 있으면 그쪽을, 없으면 원문을 보여 준다(서버 boardTranslate.js)
    what.appendChild(el('strong', '', tr.title || e.title));
    var meta = [e.allDay ? (endDay > start ? '' : t('allDay')) : eventTime(e.start), tr.location || e.location, e.cal ? (lang === 'ko' ? e.cal.ko : e.cal.en) : ''].filter(Boolean);
    if (meta.length) {
      var m = el('span', 'bd-event-meta');
      if (e.cal && /^#[0-9a-fA-F]{6}$/.test(e.cal.color || '')) { var dot = el('i', 'bd-cal-dot'); dot.style.background = e.cal.color; m.appendChild(dot); }
      meta.forEach(function (text) { m.appendChild(el('span', '', text)); });
      what.appendChild(m);
    }
    li.appendChild(when); li.appendChild(what);
    return li;
  }

  /* ── 화면 전체 넘기기: 신청표(20초) → 다가오는 일정 → 사역 현황 → 기도제목 → 이번 주 공지(10초씩) ──
     · 신청표를 누르고 있거나 이름 고르기 창이 열려 있으면 넘기지 않는다(마지막으로 만진 뒤 30초 기다린다).
     · 넘어간 화면을 누르면 바로 신청표로 돌아온다.
     · 일정 · 기도제목 · 공지는 화면에 그려 보며 장을 나눈다 — 넘치면 다음 단, 단이 다 차면 다음 장. 한 단보다 긴 글은 이어지는 장으로 나눈다. */
  var slidePages = [], screenIdx = 0, screenTimer = 0, slideSig = '';
  function renderSlides(reset) {
    var box = $('slides'), body = $('slideBody');
    // 위 · 아래 줄 글(제목 · 시계 · 안내)이 비어 있거나 다르면 가운데 칸 높이가 달라져 잰 값이 틀린다 — 장을 나누는 동안은 넘긴 화면과 같은 글을 넣어 두고 잰 뒤 되돌린다
    var bars = ['slideTitle', 'slideNote', 'slideNext'], keep = bars.map(function (id) { return $(id).textContent; });
    $('slideTitle').textContent = t('prayers') + ' (1/2)'; $('slideNote').textContent = t('tapBack'); $('slideNext').textContent = longestNext(); $('slideLang').textContent = t('lang'); paintSlideClock();
    function restore() { bars.forEach(function (id, i) { $(id).textContent = keep[i]; }); }
    var sig = lang + '|' + (board ? board.today : '') + '|' + body.clientWidth + 'x' + body.clientHeight + '|' + JSON.stringify(board ? [board.events || null, board.info || null] : null);
    if (reset && sig === slideSig) { restore(); return; }
    slideSig = sig;
    var was = screenIdx ? slidePages[screenIdx - 1] : null;
    box.classList.add('is-measuring');
    slidePages = buildSlides();
    box.classList.remove('is-measuring');
    restore();
    if (was) {
      var at = 0;
      for (var i = 0; i < slidePages.length; i++) if (slidePages[i].kind === was.kind && (slidePages[i].n === was.n || !at)) { at = i + 1; if (slidePages[i].n === was.n) break; }
      screenIdx = at;
      if (screenIdx) paintSlide(slidePages[screenIdx - 1]); else showScreen(0);
    } else body.textContent = '';
    if (!screenTimer) scheduleScreen();
  }
  function buildSlides() {
    var out = [], info = (board && board.info) || {}, body = $('slideBody'), rem = remPx(), w = body.clientWidth;
    function add(kind, pages, ncol) { pages.forEach(function (cols, i) { out.push({ kind: kind, cols: cols, ncol: ncol, part: i, parts: pages.length, n: kind + ':' + i }); }); }
    var events = (board && board.events) || [];
    if (events.length) {
      var ecol = w >= 56 * rem ? 2 : 1;
      add('events', fillPages(body, ecol, events.map(function (e, i) { return { make: function () { return eventNode(e, i, 'div'); } }; })), ecol);
    }
    if (info.ministry) out.push({ kind: 'ministry', n: 'ministry:0', part: 0, parts: 1 });
    var ccol = Math.max(1, Math.min(3, Math.floor(w / (26 * rem))));
    ['prayers', 'notices'].forEach(function (kind) {
      var items = (info[kind] || []).map(function (it) { return postItem(kind, it, postOf(it, kind)); });
      if (items.length) add(kind, fillPages(body, ccol, items), ccol);
    });
    body.textContent = '';
    return out;
  }
  function colsNode(ncol) {
    var wrap = el('div', 'bd-slide-cols'), cols = [];
    wrap.style.setProperty('--cols', ncol);
    for (var c = 0; c < ncol; c++) { var col = el('div', 'bd-slide-col'); wrap.appendChild(col); cols.push(col); }
    return { node: wrap, cols: cols };
  }
  function overflows(col) { return col.scrollHeight > col.clientHeight + 1; }
  /** 항목을 단 · 장으로 나눈다 — items: { make(lines, cont), lines? }. lines 가 있는 항목(기도제목 · 공지)은 한 단보다 길면 줄 단위로 끊어 이어지는 항목으로 */
  function fillPages(body, ncol, items) {
    body.textContent = '';
    var w = colsNode(ncol), cols = w.cols;
    body.appendChild(w.node);
    if (!cols[0].clientHeight) return [[items]];   // 아직 그려지지 않은 화면 — 한 장에 다 넣는다(크기가 잡히면 다시 나눈다)
    var pages = [], page = [[]], c = 0, queue = items.slice();
    while (queue.length) {
      var it = queue.shift(), col = cols[c], node = it.make(it.lines, it.cont);
      col.appendChild(node);
      if (!overflows(col)) { page[c].push(it); continue; }
      col.removeChild(node);
      if (!page[c].length) {
        // 빈 단에도 안 들어가는 긴 글: 들어가는 만큼만 두고 나머지는 이어지는 항목으로
        var k = 0;
        if (it.lines && it.lines.length > 1) {
          for (var n = 1; n < it.lines.length; n++) {
            var probe = it.make(it.lines.slice(0, n), it.cont);
            col.appendChild(probe);
            var over = overflows(col);
            col.removeChild(probe);
            if (over) break;
            k = n;
          }
        }
        var head = k ? { make: it.make, lines: it.lines.slice(0, k), cont: it.cont } : it;
        col.appendChild(head.make(head.lines, head.cont));
        page[c].push(head);
        if (k) queue.unshift({ make: it.make, lines: it.lines.slice(k), cont: true });
      } else queue.unshift(it);
      c++;
      if (c >= ncol && queue.length) { pages.push(page); page = []; for (c = 0; c < ncol; c++) page.push([]); c = 0; cols.forEach(function (x) { x.textContent = ''; }); }
      else if (c >= ncol) c = ncol - 1;
      if (!page[c]) page[c] = [];
    }
    pages.push(page);
    return pages;
  }
  /** 기도제목 · 공지 한 장(카드) — 제목(이어지는 장이면 「이어서」), 내용 줄, 이름 또는 고정 · 마감일 */
  function postItem(kind, it, post) {
    return {
      lines: post.lines,
      make: function (lines, cont) {
        var card = el('article', 'bd-card');
        if (post.title) card.appendChild(el('h3', 'bd-card-title', post.title + (cont ? ' ' + t('cont') : '')));
        if (lines && lines.length) { var ul = el('ul', 'bd-card-lines'); lines.forEach(function (l) { ul.appendChild(lineNode(l)); }); card.appendChild(ul); }
        var meta = [];
        if (kind === 'prayers') meta.push(it.name ? (lang === 'en' && it.nameEn ? it.nameEn : it.name) : t('anon'));
        else {
          if (it.pinned) meta.push(t('pinned'));
          if (it.dueDate) meta.push(t('due', md(it.dueDate) + ' (' + t('days')[weekdayOf(it.dueDate)] + ')'));
        }
        if (meta.length) { var mm = el('p', 'bd-card-meta'); meta.forEach(function (x) { mm.appendChild(el('span', '', x)); }); card.appendChild(mm); }
        return card;
      },
    };
  }
  /** 목록 한 줄 — "- " · "• " 로 시작하면 넘친 줄이 표시 뒤에서 이어지게(내어쓰기) */
  function lineNode(text) { return el('li', /^[-•*·]\s/.test(text) ? 'is-dash' : '', text); }
  /** 제목과 내용 줄 — 내용의 첫 줄이 제목과 같으면(제목 없이 올린 옛 기도제목) 빼고, 빈 줄은 뺀다 */
  function postOf(item, kind) {
    var title = shown(item, 'title'), lines = String(shown(item, kind === 'notices' ? 'body' : 'text')).split('\n').map(function (l) { return l.replace(/\s+$/, ''); }).filter(function (l) { return l.trim(); });
    if (title && lines.length && lines[0].trim() === title.trim()) lines.shift();
    return { title: title, lines: lines };
  }
  /** 고른 언어로 옮겨 둔 글이 있으면 그쪽을 — 기도제목 · 공지는 { tr: { lang, title, text } } */
  function shown(item, field) { var tr = item.tr; if (tr && tr.lang === lang && tr[field === 'body' ? 'text' : field]) return tr[field === 'body' ? 'text' : field]; return item[field] || ''; }

  /** 「다음 화면: …」 중 가장 긴 글 — 세로 화면에서 아래 줄이 몇 줄로 접히는지 가장 높은 쪽으로 잰다 */
  function longestNext() { return ['sheet', 'events', 'ministry', 'prayers', 'notices'].map(function (k) { return t('next', slideName(k)); }).sort(function (a, b) { return b.length - a.length; })[0]; }
  function slideName(kind) { return kind === 'sheet' ? t('title') : t(kind); }
  function paintSlide(page) {
    if (!page || !board) return;
    var body = $('slideBody'), note = '';
    $('slides').dataset.kind = page.kind;
    $('slideTitle').textContent = slideName(page.kind) + (page.parts > 1 ? ' (' + (page.part + 1) + '/' + page.parts + ')' : '');
    body.textContent = '';
    if (page.kind === 'ministry') note = paintMinistrySlide(body);
    else {
      var w = colsNode(page.ncol);
      page.cols.forEach(function (items, c) { items.forEach(function (it) { w.cols[c].appendChild(it.make(it.lines, it.cont)); }); });
      body.appendChild(w.node);
    }
    $('slideNote').textContent = note || t('tapBack');
    var next = slidePages[screenIdx] ? slidePages[screenIdx].kind : 'sheet';   // screenIdx 는 화면 번호(0 = 신청표), 다음 장은 slidePages[screenIdx]
    $('slideNext').textContent = t('next', slideName(next));
    paintSlideClock();
  }
  function paintSlideClock() {
    var p = kst(nowMs());
    $('slideClock').textContent = (lang === 'ko' ? (p.h < 12 ? t('am') + ' ' : t('pm') + ' ') : '') + (p.h % 12 || 12) + ':' + pad(p.mi) + (lang === 'en' ? ' ' + (p.h < 12 ? t('am') : t('pm')) : '');
    $('slideDate').textContent = t('dateLong', p);
  }
  function stat(key, value) {
    var s = el('div', 'bd-stat');
    s.appendChild(el('strong', '', fmtNum(value)));
    s.appendChild(el('span', '', t('stat')[key]));
    return s;
  }
  /** 달 칸에 보일 달 — 지난달(한 달 보고는 다음 달 초에 들어온다). 예전 서버 값(lastMonth 없음)이면 이번 달 */
  function shownMonth(m) { return m.lastMonth && m.lastMonthNums ? { mo: Number(m.lastMonth.slice(5)), nums: m.lastMonthNums } : { mo: Number(m.month.slice(5)), nums: m.thisMonth }; }
  /** 사역 현황 — 왼쪽 지난달(숫자 여섯 칸), 오른쪽 올해(복음 도달 목표 막대 + 숫자 네 칸). 아래 줄에 붙일 안내 글을 돌려준다 */
  function paintMinistrySlide(body) {
    var m = board.info.ministry, wrap = el('div', 'bd-ministry'), sm = shownMonth(m);
    [['month', t('ministryMonth', sm.mo)], ['year', t('ministryYear', m.year)]].forEach(function (x) {
      var sec = el('section', 'bd-ministry-part');
      sec.appendChild(el('h3', 'bd-ministry-title', x[1]));
      paintMinistry(sec, x[0]);
      wrap.appendChild(sec);
    });
    body.appendChild(wrap);
    return [t('monthNote', sm.mo, Number(m.month.slice(5))), m.partial ? t('partial', m.year) : ''].filter(Boolean).join(' · ');
  }
  function paintMinistry(body, kind) {
    var m = board.info.ministry, nums = kind === 'month' ? shownMonth(m).nums : m.thisYear, grid;
    if (kind === 'year' && m.goal > 0) {
      var raw = nums.reach / m.goal * 100, pct = raw > 0 && raw < 1 ? Math.round(raw * 10) / 10 : Math.round(raw);   // 포탈 복음 통계와 같은 반올림(1% 아래는 소수 한 자리)
      var goal = el('div', 'bd-goal');
      var head = el('div', 'bd-goal-head');
      head.appendChild(el('span', 'bd-goal-label', t('stat').reach));
      head.appendChild(el('strong', '', fmtNum(nums.reach)));
      head.appendChild(el('span', 'bd-goal-of', t('goalOf', fmtNum(m.goal), pct)));
      var bar = el('div', 'bd-goal-bar'); bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', t('goalAria', pct));
      var fill = el('i'); fill.style.width = Math.min(100, Math.max(0, nums.reach / m.goal * 100)) + '%'; bar.appendChild(fill);
      goal.appendChild(head); goal.appendChild(bar); body.appendChild(goal);
      grid = el('div', 'bd-stats is-four');
      ['heard', 'salvations', 'dedications', 'camp'].forEach(function (k) { grid.appendChild(stat(k, nums[k])); });
    } else {
      grid = el('div', 'bd-stats');
      ['reach', 'heard', 'salvations', 'dedications', 'camp', 'events'].forEach(function (k) { grid.appendChild(stat(k, nums[k])); });
    }
    body.appendChild(grid);
  }

  /** 화면 i 를 보인다(0 = 신청표, 1~ = 넘어가는 화면). ms: 이 화면에 머무를 시간(손가락으로 넘기면 20초), dir: 밀어 넘긴 방향(1 다음 · -1 이전) */
  function showScreen(i, ms, dir) {
    var box = $('slides');
    screenIdx = i;
    // 넘어간 화면이 덮고 있는 동안 신청표는 키보드 · 보조기기로도 누를 수 없게
    [$('sky'), document.querySelector('.bd-sheet')].forEach(function (n) { if (n) n.inert = i !== 0; });
    if (i === 0) {
      if (box.classList.contains('is-on')) { box.classList.remove('is-on'); box.setAttribute('aria-hidden', 'true'); }
    } else {
      paintSlide(slidePages[i - 1]);
      var body = $('slideBody'); body.classList.remove('is-in-next', 'is-in-prev');
      if (dir && box.classList.contains('is-on')) { void body.offsetWidth; body.classList.add(dir > 0 ? 'is-in-next' : 'is-in-prev'); }
      box.classList.add('is-on'); box.setAttribute('aria-hidden', 'false');
    }
    scheduleScreen(ms);
  }
  /** 다음으로 넘길 때를 정하고, 아래 시간 막대도 그 시간에 맞춰 다시 채운다 */
  function scheduleScreen(ms) {
    ms = ms || (screenIdx ? SLIDE_MS : SHEET_MS);
    clearTimeout(screenTimer); screenTimer = setTimeout(nextScreen, ms);
    if (screenIdx) { var bar = $('slideTimer'); bar.classList.remove('is-run'); bar.style.setProperty('--run', ms + 'ms'); void bar.offsetWidth; bar.classList.add('is-run'); }
  }
  /** 손가락으로 넘기기 — step 1 다음 · -1 이전(신청표 ↔ 마지막 화면도 이어진다). 넘긴 화면은 20초 그대로 둔다 */
  var swipeAt = 0;
  function flip(step) {
    var n = slidePages.length + 1;
    swipeAt = lastTouch = Date.now();
    showScreen((screenIdx + step + n) % n, PIN_MS, step);
  }
  /** 다음 화면 — 신청표를 쓰는 중이면(창이 열림 · 30초 안에 만짐 · 관리 화면) 신청표에 머문다 */
  function nextScreen() {
    if (!board || $('board').hidden) { screenTimer = 0; return; }
    var busy = modal || !$('setup').hidden, idle = Date.now() - lastTouch;
    // 신청표를 만진 뒤 30초는 그대로 — 단, 마지막 손길이 넘기기였으면(그 뒤로 안 만졌으면) 20초만 보여 주고 넘긴다
    if (screenIdx === 0 && (busy || (idle < HOLD_MS && lastTouch > swipeAt) || !slidePages.length)) {
      clearTimeout(screenTimer); screenTimer = setTimeout(nextScreen, busy || !slidePages.length ? 3000 : HOLD_MS - idle + 200);
      return;
    }
    if (busy) { showScreen(0); return; }
    showScreen((screenIdx + 1) % (slidePages.length + 1));
  }
  /** 손가락 하나로 화면 다루기 — 옆으로 밀면 다음 · 이전 화면(신청표에서도), 넘어간 화면을 톡 누르면 신청표로.
      · 민 손가락이나 누른 손가락이 뒤의 신청표 단추를 누르지 않게, 넘어간 화면은 손을 뗄 때까지 + 0.4초 가려 두고 민 뒤의 클릭은 버린다.
      · 이름 고르기 창 · 관리 화면이 열려 있거나 손가락이 둘 이상이면 넘기지 않는다. */
  function swipeMin() { return Math.max(60, window.innerWidth * 0.06); }
  function wireSlides() {
    var box = $('slides'), shield = 0, g = null, eatUntil = 0;
    function unshield(ms) { clearTimeout(shield); shield = setTimeout(function () { box.classList.remove('is-shield'); }, ms); }
    document.addEventListener('pointerdown', function (e) {
      if (!e.isPrimary) { if (g && g.slide) unshield(400); g = null; return; }   // 두 번째 손가락 — 이 터치는 넘기기로 치지 않고, 씌운 가림막도 곧 걷는다
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!board || $('board').hidden || modal || !$('setup').hidden) { g = null; return; }
      var onSlide = box.classList.contains('is-on');
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, slide: onSlide, swipe: false, moved: false, button: !!(e.target.closest && e.target.closest('#slideLang')) };
      if (onSlide) { box.classList.add('is-shield'); unshield(15000); }   // 손 뗌을 놓쳐도 15초 뒤엔 풀린다
    }, true);
    document.addEventListener('pointermove', function (e) {
      if (!g || e.pointerId !== g.id) return;
      var dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (Math.abs(dx) > 12 || Math.abs(dy) > 12) g.moved = true;
      if (Math.abs(dx) >= swipeMin() && Math.abs(dx) > 1.5 * Math.abs(dy)) g.swipe = true;
    }, true);
    function end(e, cancel) {
      if (!g) { if (box.classList.contains('is-shield')) unshield(400); return; }   // 넘기기로 치지 않은 터치(두 손가락 등)라도 가림막은 남기지 않는다
      if (e.pointerId !== g.id) return;
      var s = g, dx = e.clientX - s.x; g = null;
      if (!cancel && s.swipe && Math.abs(dx) >= swipeMin() && slidePages.length && !modal) { eatUntil = Date.now() + 500; flip(dx < 0 ? 1 : -1); }
      else if (!cancel && s.slide && !s.moved) { if (s.button) slideLang(); else showScreen(0); }
      if (s.slide) { box.classList.add('is-shield'); unshield(400); }   // 15초 넘게 대고 있다 떼도(안전 해제 뒤) 뒤의 단추가 눌리지 않게 다시 씌운다
    }
    window.addEventListener('pointerup', function (e) { end(e, false); }, true);
    window.addEventListener('pointercancel', function (e) { end(e, true); }, true);
    document.addEventListener('click', function (e) { if (Date.now() < eatUntil) { e.preventDefault(); e.stopPropagation(); } }, true);
    // 넘어간 화면의 클릭은 모두 버린다 — 한/영 단추도 손가락은 위(손 뗄 때)에서 처리하고, 키보드(Enter · Space, detail 0)만 클릭으로 받는다
    box.addEventListener('click', function (e) { if (!(e.detail === 0 && e.target.closest && e.target.closest('#slideLang'))) { e.preventDefault(); e.stopPropagation(); } }, true);
    $('slideLang').addEventListener('click', slideLang);
  }
  /** 넘어간 화면에서도 한/영 바꾸기 — 바꾼 화면은 20초 그대로 */
  function slideLang() { toggleLang(); if (screenIdx) scheduleScreen(PIN_MS); }
  function stopSlides() { clearTimeout(screenTimer); screenTimer = 0; screenIdx = 0; slidePages = []; slideSig = ''; var box = $('slides'); box.classList.remove('is-on'); box.setAttribute('aria-hidden', 'true'); $('slideBody').textContent = ''; [$('sky'), document.querySelector('.bd-sheet')].forEach(function (n) { if (n) n.inert = false; }); }

  /* ── 아래 줄: 동기화 상태 ── */
  function paintSync() {
    var s = $('sync');
    if (DEMO) { s.textContent = t('demo'); s.className = 'bd-sync is-demo'; return; }
    if (offline) { s.textContent = t('offline'); s.className = 'bd-sync is-off'; return; }
    var p = kst(lastOk || Date.now());
    s.textContent = t('synced', pad(p.h) + ':' + pad(p.mi) + ':' + pad(p.s)); s.className = 'bd-sync';
  }

  /* ── 알림 띠 ── */
  var toastTimer = 0;
  function toast(text, action) {
    var box = $('toast'); box.textContent = ''; box.hidden = false;
    box.appendChild(el('span', '', text));
    if (action) { var b = el('button', 'bd-btn', action.label); b.type = 'button'; b.addEventListener('click', function () { box.hidden = true; action.run(); }); box.appendChild(b); }
    fitButtons(box);
    box.classList.remove('is-in'); void box.offsetWidth; box.classList.add('is-in');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { box.hidden = true; }, action ? 8000 : 4500);
  }
  function errText(data) { var e = t('err'), v = e[data && data.code]; if (!v) return (data && data.error) || e.net; return typeof v === 'function' ? v(data.name) : v; }

  /* ── 이름 고르기 · 취소 ── */
  function whenText(date) { return md(date) + ' (' + t('days')[weekdayOf(date)] + ')'; }
  function used() { try { return JSON.parse(localStorage.getItem(USED_STORE) || '{}') || {}; } catch (e) { return {}; } }
  function countUse(id) { var u = used(); u[id] = (u[id] || 0) + 1; try { localStorage.setItem(USED_STORE, JSON.stringify(u)); } catch (e) {} }
  function peopleIn(kind, date, slot) {
    if (kind === 'kitchen') { var c = board.kitchen.cells[date + ':' + slot]; return c ? c.people : []; }
    var d = board.drive.cells[date + ':' + slot]; return d && d.person ? [d.person] : [];
  }
  function canAdd(kind, date, slot) {
    if (date < board.today) return false;
    if (kind === 'kitchen') { var c = board.kitchen.cells[date + ':' + slot]; return !!c && !c.closed && c.people.length < c.cap; }
    var d = board.drive.cells[date + ':' + slot]; return !!d && !d.closed && !d.person;
  }
  function openModal(m) { modal = m; lastTouch = Date.now(); $('modal').hidden = false; $('modalClose').textContent = t('close'); refreshModal(); }
  function closeModal() { modal = null; $('modal').hidden = true; }
  function openPicker(kind, date, slot) { openModal({ type: 'pick', kind: kind, date: date, slot: slot }); }
  function openCancel(kind, date, slot, person) { openModal({ type: 'cancel', kind: kind, date: date, slot: slot, person: person }); }
  function refreshModal() { fillModal(); if (modal) fitButtons($('modal')); }
  function fillModal() {
    if (!modal || !board) return;
    var body = $('modalBody'); body.textContent = '';
    var what = slotLabel(modal.slot), when = whenText(modal.date);
    var card = $('modal').querySelector('.bd-modal-card');
    card.dataset.group = modal.kind === 'drive' ? 'drive' : modal.slot.split('_')[0];   // 표와 같은 색으로 — 어느 칸인지 헷갈리지 않게
    $('modalKind').textContent = t(modal.kind === 'drive' ? 'drive' : 'kitchen');
    $('modalKind').className = 'bd-sec-tag ' + (modal.kind === 'drive' ? 'is-drive' : 'is-kitchen');
    if (modal.type === 'cancel') {
      if (!peopleIn(modal.kind, modal.date, modal.slot).some(function (p) { return p.id === modal.person.id; })) { closeModal(); return; }   // 다른 곳에서 이미 취소됨
      $('modalTitle').textContent = t('cancelTitle', modal.person.name);
      $('modalSub').textContent = t('pickTitle', when, what);
      var row = el('div', 'bd-confirm');
      var yes = el('button', 'bd-btn bd-btn-main', t('cancelDo')); yes.type = 'button';
      var no = el('button', 'bd-btn', t('cancelKeep')); no.type = 'button';
      yes.addEventListener('click', function () { var m = modal; closeModal(); cancelSignup(m.kind, m.date, m.slot, m.person, true); });
      no.addEventListener('click', closeModal);
      row.appendChild(yes); row.appendChild(no); body.appendChild(row);
      return;
    }
    if (!canAdd(modal.kind, modal.date, modal.slot)) { closeModal(); return; }   // 그 사이 찼거나 닫힘
    $('modalTitle').textContent = t('pickTitle', when, what);
    $('modalSub').textContent = t('pickSub');
    var members = board.members || [];
    if (!members.length) { body.appendChild(el('p', 'bd-modal-note', t('noMembers'))); return; }
    var taken = {}; peopleIn(modal.kind, modal.date, modal.slot).forEach(function (p) { taken[p.id] = 1; });
    var u = used();
    var often = members.filter(function (m) { return (u[m.id] || 0) >= 2 && !taken[m.id]; }).sort(function (a, b) { return u[b.id] - u[a.id]; }).slice(0, 6);
    function group(title, list) {
      body.appendChild(el('h3', 'bd-pick-title', title));
      var wrap = el('div', 'bd-pick');
      list.forEach(function (m) {
        var b = el('button', 'bd-pick-name', m.name); b.type = 'button'; b.disabled = !!taken[m.id];
        b.addEventListener('click', function () { var cur = modal; if (!cur) return; body.querySelectorAll('button').forEach(function (x) { x.disabled = true; }); b.classList.add('is-busy'); signUp(cur.kind, cur.date, cur.slot, m); });
        wrap.appendChild(b);
      });
      body.appendChild(wrap);
    }
    if (often.length && members.length > 8) group(t('often'), often);
    group(t('everyone'), members);
  }

  function signUp(kind, date, slot, member) {
    var what = whenText(date) + ' ' + slotLabel(slot);
    var done = function (r) {
      closeModal();
      if (r.ok) {
        countUse(member.id);
        toast(t('added', member.name, what) + (r.data.noPhone ? ' ' + t('noPhone') : ''), { label: t('undo'), run: function () { cancelSignup(kind, date, slot, member, true); } });
      } else toast(errText(r.data));
      return DEMO ? null : poll(true);
    };
    if (DEMO) { return done(demoAdd(kind, date, slot, member)); }
    return api('POST', '/api/board/signup', { kind: kind, date: date, slot: slot, member: member.id }).then(done).catch(function () { closeModal(); toast(t('err').net); });
  }
  function cancelSignup(kind, date, slot, person, announce) {
    var done = function (r) { if (r.ok) { if (announce) toast(t('removed', person.name)); } else toast(errText(r.data)); return DEMO ? null : poll(true); };
    if (DEMO) return done(demoRemove(kind, date, slot, person));
    return api('DELETE', '/api/board/signup?' + new URLSearchParams({ kind: kind, date: date, slot: slot, member: person.id })).then(done).catch(function () { toast(t('err').net); });
  }

  /* ── 예시 화면(?demo) — 서버를 쓰지 않고 이 탭 안에서만 바뀐다 ── */
  function demoBoard() {
    var today = todayStr(), wd = weekdayOf(addDays(today, 1));
    var monday = addDays(today, 1 - ((wd + 6) % 7));           // 새 주는 일요일에 올라온다(포탈과 같은 규칙)
    var days = []; for (var i = 0; i < 14; i++) days.push(addDays(monday, i));
    var names = ['김하늘', '이도윤', '박서연', 'Grace Lee', '최민준', 'Daniel Park', '정유나', '한지호', 'Sarah Kim', '오세훈', '윤아름', 'Joshua Choi', '강다은', '임재현', 'Hannah Jung', '송예준'];
    var members = names.map(function (n, i) { return { id: 'demo' + pad(i) + '0000000000', name: n }; }).sort(function (a, b) { return a.name.localeCompare(b.name, 'ko'); });
    var pick = function (n) { return members[n % members.length]; };
    var kc = {}, dc = {}, n = 0;
    days.forEach(function (d, idx) {
      var w = weekdayOf(d), firstWeek = idx < 7;
      if (w >= 2 && w <= 5) {
        ['lunch_prep', 'lunch_clean', 'dinner_prep', 'dinner_clean'].forEach(function (slot) {
          if (w === 5 && slot.indexOf('dinner') === 0) return;
          var cap = /_prep$/.test(slot) ? 1 : 2, people = [];
          var fill = firstWeek ? (slot === 'lunch_clean' ? 2 : (n % 3 === 0 ? 0 : 1)) : (n % 5 === 0 ? 1 : 0);
          for (var j = 0; j < Math.min(cap, fill); j++) people.push(pick(n * 3 + j + w));
          kc[d + ':' + slot] = { people: people, cap: cap, closed: false }; n++;
        });
        D_SLOTS.forEach(function (slot, j) { dc[d + ':' + slot] = { person: firstWeek && (w + j) % 3 !== 0 ? pick(w * 2 + j + 5) : null, closed: false }; });
      }
    });
    var ev = function (offset, title, opts) { var d = addDays(today, offset); return Object.assign({ title: title, allDay: true, start: d, end: addDays(d, 1), location: '' }, opts || {}); };
    return {
      version: VERSION, today: today, days: days, rev: 'demo',
      kitchen: { meals: { am: '09:00', lunch: '12:30', dinner: '17:00' }, cells: kc }, drive: { cells: dc },
      weather: { kind: 'partly', isDay: true, temp: 3, feels: 0, hi: 6, lo: -4, rain: 20, wind: 9 },
      events: [
        ev(0, '스태프 기도 모임', { allDay: false, start: today + 'T09:00:00+09:00', end: today + 'T09:40:00+09:00', location: '채플', en: { title: 'Staff Prayer Meeting', location: 'Chapel' } }),
        ev(2, '겨울 캠프 준비 미팅', { allDay: false, start: addDays(today, 2) + 'T14:00:00+09:00', end: addDays(today, 2) + 'T15:30:00+09:00', location: '2층 회의실', en: { title: 'Winter Camp Prep Meeting', location: '2F Meeting Room' } }),
        ev(4, 'School Ministry Visit', { cal: { ko: 'School Ministry', en: 'School Ministry', color: '#0b8043' }, ko: { title: '학교 사역 방문' } }),
        ev(7, '월코 윈터 캠프', { end: addDays(today, 10), en: { title: 'WOLKO Winter Camp' } }),
        ev(12, '센터 대청소', { en: { title: 'Center Cleaning Day' } }),
        ev(16, 'Missionary Retreat', { end: addDays(today, 18), location: 'Jeju', ko: { title: '선교사 리트릿', location: '제주' } }),
      ],
      members: members,
      info: {   // 예시 — 실제 기도제목 · 공지가 아니다
        ministry: { month: today.slice(0, 7), year: Number(today.slice(0, 4)), goal: 30000, partial: true,
          thisMonth: { reach: 0, heard: 0, salvations: 0, dedications: 0, camp: 0, events: 0 },
          lastMonth: addDays(today, -today.slice(8) * 1).slice(0, 7), lastMonthNums: { reach: 1284, heard: 212, salvations: 37, dedications: 15, camp: 640, events: 318 },
          thisYear: { reach: 18452, heard: 2931, salvations: 486, dedications: 203, camp: 9120, events: 4380 } },
        prayers: [
          { id: 'p1', title: '겨울 캠프를 위해', text: '캠퍼들이 말씀 앞에 마음을 열고, 스태프들이 끝까지 건강하게 섬길 수 있도록', name: '김하늘', tr: { lang: 'en', title: 'For the winter camps', text: 'That campers open their hearts to the Word, and staff serve in good health to the end' } },
          { id: 'p2', title: '새 학기 학교 사역', text: '내년 봄에 새로 문을 여는 학교 성경 클럽 세 곳을 위해', name: '', tr: { lang: 'en', title: 'School ministry next term', text: 'For the three new school Bible clubs opening next spring' } },
          { id: 'p3', title: '가족의 회복', text: '어머니의 수술이 잘 끝나고 빨리 회복하시도록', name: 'Grace Lee' },
          { id: 'p4', title: '12월 9일 스태프 모임 기도제목', text: '- 겨울 캠프 등록과 스태프 모집\n- 새로 오는 캠프 크루들의 건강과 안전\n- 제주 센터 공사가 일정대로 끝나도록\n- 성경 학교 학생들의 진로\n- 지역 교회 클럽 리더 훈련\n- 새해 사역을 위한 스태프 수련회\n- 연말 후원자 감사 모임\n- 내년 사역 계획 회의', name: '스태프 모임', nameEn: 'Staff meeting',
            tr: { lang: 'en', title: 'Staff meeting prayer requests · Dec 9', text: '- Winter camp registration and staff recruiting\n- Health and safety of the new camp crew\n- Jeju center construction finishing on schedule\n- Bible Institute students’ next steps\n- Club leader training for local churches\n- Staff retreat to prepare for the new year\n- Year-end supporter thank-you gathering\n- Ministry planning meeting for next year' } },
        ],
        notices: [
          { id: 'n1', title: '센터 대청소', body: '토요일 오전 10시부터 1층 강당과 식당을 함께 청소합니다. 편한 복장으로 와 주세요.', dueDate: addDays(today, 3), pinned: true, tr: { lang: 'en', title: 'Center cleaning day', text: 'Saturday from 10 AM we clean the main hall and dining room together. Please wear comfortable clothes.' } },
          { id: 'n2', title: '복음 통계 보고', body: '지난달 복음 통계 보고를 아직 안 내신 분은 금요일까지 포탈에서 내 주세요.', dueDate: addDays(today, 1), pinned: false },
        ],
      },
    };
  }
  function demoAdd(kind, date, slot, member) {
    var p = { id: member.id, name: member.name };
    if (kind === 'kitchen') { var c = board.kitchen.cells[date + ':' + slot]; if (!c || c.people.length >= c.cap) return { ok: false, data: { code: 'full' } }; c.people.push(p); }
    else { var d = board.drive.cells[date + ':' + slot]; if (!d || d.person) return { ok: false, data: { code: 'taken', name: d && d.person && d.person.name } }; d.person = p; }
    renderGrid(); return { ok: true, data: {} };
  }
  function demoRemove(kind, date, slot, person) {
    if (kind === 'kitchen') { var c = board.kitchen.cells[date + ':' + slot]; if (c) c.people = c.people.filter(function (p) { return p.id !== person.id; }); }
    else { var d = board.drive.cells[date + ':' + slot]; if (d && d.person && d.person.id === person.id) d.person = null; }
    renderGrid(); return { ok: true, data: {} };
  }

  /* ── 처음 켜기 · 관리 ── */
  var adminToken = '', setupMode = 'first';
  function portalFetch(method, path, body) {
    return fetch(path, { method: method, cache: 'no-store', headers: Object.assign({ Authorization: 'Bearer ' + adminToken }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (data) { return { status: res.status, ok: res.ok, data: data }; }); });
  }
  function stopBoard() { gen++; polling = false; clearTimeout(pollTimer); clearTimeout(panelTimer); stopSlides(); clearSettle(); closeModal(); }
  // 공용 화면이라 관리자 로그인은 남기지 않는다: 켜기를 누르거나 관리 화면을 닫으면 바로 지운다(다음에 "관리"를 누르면 다시 로그인)
  function endAdmin() {
    adminToken = '';
    $('setupAdmin').hidden = true; $('setupAdmin').dataset.key = ''; $('setupLink').textContent = ''; $('setupLog').textContent = '';
    $('setupEmail').value = ''; $('setupPw').value = '';
  }
  function showSetup(mode) {
    setupMode = mode;
    $('setup').hidden = false;
    if (mode !== 'manage') $('board').hidden = true;
    paintSetup();
    $('setupError').textContent = '';
    $('setupAdmin').hidden = true; $('setupLogin').hidden = true;
    endAdmin(); $('setupLogin').hidden = false;
  }
  function paintSetup() {
    var cap = setupMode.charAt(0).toUpperCase() + setupMode.slice(1);
    $('setupTitle').textContent = t('setup' + cap); $('setupText').textContent = t('setup' + cap + 'Text');
    $('setupEmailLabel').textContent = t('email'); $('setupPwLabel').textContent = t('pw'); $('setupLoginBtn').textContent = t('login');
    $('setupUse').textContent = t('use'); $('setupRotate').textContent = t('rotate'); $('setupOff').textContent = t('off');
    $('setupLogTitle').textContent = t('logTitle'); $('setupBack').textContent = t('back'); $('setupDemo').textContent = t('demoLink');
    $('setupBack').hidden = !(setupMode === 'manage' && board);
    $('setupDemo').hidden = setupMode === 'manage';
    $('setupOff').hidden = !key;
    fitButtons($('setup'));
  }
  function loadAdmin(quiet) {
    return portalFetch('GET', '/api/board/key').then(function (r) {
      if (r.status === 401 || r.status === 403) {
        adminToken = '';
        $('setupAdmin').hidden = true; $('setupLogin').hidden = false;
        if (!quiet || r.status === 403) $('setupError').textContent = r.status === 403 ? t('adminOnly') : t('loginFail');
        return;
      }
      if (!r.ok) throw new Error('key');
      $('setupLogin').hidden = true; $('setupAdmin').hidden = false; $('setupError').textContent = '';
      $('setupAdmin').dataset.key = r.data.key || '';
      var link = $('setupLink'); link.hidden = !r.data.key; link.textContent = '';
      if (r.data.key) { link.appendChild(el('span', '', t('link'))); link.appendChild(el('code', '', location.origin + location.pathname + '#k=' + r.data.key)); }
      var log = $('setupLog'); log.textContent = '';
      var entries = (r.data.log || []).slice(0, 12);
      $('setupLogTitle').hidden = !entries.length;
      entries.forEach(function (x) {
        var p = kst(Date.parse(x.at));
        log.appendChild(el('li', '', p.mo + '/' + p.d + ' ' + pad(p.h) + ':' + pad(p.mi) + '  ' + x.name + '  ' + (x.act === 'add' ? t('logAdd') : t('logRemove')) + '  ' + md(x.date) + ' ' + t(x.slot)));
      });
    }).catch(function () { $('setupError').textContent = t('err').net; });
  }
  // 켜기를 직접 누른 것이니, 전에 거절됐던 열쇠라도 한 번 더 물어본다(안 그러면 빈 화면으로 남는다)
  function useKey(k) { badKey = ''; endAdmin(); stopBoard(); saveKey(k); rev = ''; board = null; weekPicked = false; seenKeys = null; $('setup').hidden = true; poll(true); }
  function closeManage() { endAdmin(); $('setup').hidden = true; }
  function wireSetup() {
    $('setupLogin').addEventListener('submit', function (e) {
      e.preventDefault(); $('setupError').textContent = '';
      fetch('/api/hub/account-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: $('setupEmail').value.trim(), password: $('setupPw').value }) })
        .then(function (res) { return res.json().catch(function () { return {}; }).then(function (d) { return { ok: res.ok, data: d }; }); })
        .then(function (r) { if (!r.ok || !r.data.hubToken) { $('setupError').textContent = r.data.error || t('loginFail'); return; } adminToken = r.data.hubToken; $('setupPw').value = ''; return loadAdmin(false); })
        .catch(function () { $('setupError').textContent = t('err').net; });
    });
    $('setupUse').addEventListener('click', function () {
      var k = $('setupAdmin').dataset.key;
      if (k) { useKey(k); return; }
      portalFetch('POST', '/api/board/key', {}).then(function (r) { if (r.ok && r.data.key) useKey(r.data.key); else $('setupError').textContent = r.data.error || t('err').net; }).catch(function () { $('setupError').textContent = t('err').net; });
    });
    $('setupRotate').addEventListener('click', function () {
      if (!window.confirm(t('rotateConfirm'))) return;
      portalFetch('POST', '/api/board/key', {}).then(function (r) { if (r.ok && r.data.key) { saveKey(r.data.key); if (board) schedule(1000); return loadAdmin(false); } $('setupError').textContent = r.data.error || t('err').net; }).catch(function () { $('setupError').textContent = t('err').net; });
    });
    $('setupOff').addEventListener('click', function () { saveKey(''); stopBoard(); board = null; rev = ''; showSetup('first'); });
    $('setupBack').addEventListener('click', closeManage);
    $('adminBtn').addEventListener('click', function () { if (DEMO) { location.href = location.pathname; return; } showSetup('manage'); });
  }

  /* ── 글자(언어) ── */
  function toggleLang() { lang = lang === 'ko' ? 'en' : 'ko'; try { localStorage.setItem(LANG_STORE, lang); } catch (e) {} paintStatic(); }
  function paintStatic() {
    document.documentElement.lang = lang; document.title = t('doc');
    $('sheetTitle').textContent = t('title'); $('langBtn').textContent = t('lang'); $('slideLang').textContent = t('lang'); $('adminBtn').textContent = t('admin'); $('hint').textContent = t('hint');
    $('fullBtn').textContent = document.fullscreenElement ? t('fullOff') : t('full');
    shownClock = ''; tick();
    if (!$('setup').hidden) paintSetup();
    if (board) { renderGrid(); renderWeather(); renderPanel(false); renderSlides(false); paintSync(); if (modal) { $('modalClose').textContent = t('close'); refreshModal(); } }
  }

  /* ── 켜 두기: 화면 꺼짐 방지 · 전체 화면 · 가만히 두면 원래대로 ── */
  var wake = null;
  function keepAwake() { if (!navigator.wakeLock || document.hidden) return; navigator.wakeLock.request('screen').then(function (w) { wake = w; }).catch(function () {}); }
  function housekeeping() {
    var idle = Date.now() - lastTouch;
    if (modal && idle > MODAL_IDLE_MS) closeModal();
    // 관리 화면을 열어 둔 채 자리를 뜨면 닫고 로그인을 지운다
    if (!$('setup').hidden && idle > ADMIN_IDLE_MS) { if (setupMode === 'manage' && board) closeManage(); else if (adminToken) { if (key && key !== badKey) useKey(key); else { endAdmin(); $('setupLogin').hidden = false; } } }
    if (board && !modal && idle > WEEK_IDLE_MS && $('grid').scrollTop > 0) { $('grid').scrollTop = 0; fitGrid(); }
    if (board && weekPicked && idle > WEEK_IDLE_MS) { weekPicked = false; var w = defaultWeek(); if (w !== week) { week = w; renderGrid(); } }
    // 아무도 안 만질 때 한 번, 위아래 여백도 지금 표에 맞게 다시 정한다(줄였던 여백이 하루 종일 남지 않게)
    if (board && idle > WEEK_IDLE_MS && !idleRefitted) { idleRefitted = true; fitRoom(true); }
    if (idle <= WEEK_IDLE_MS) idleRefitted = false;
    // 하루 한 번, 새벽 4시대에 아무도 안 쓰고 있으면 새로고침해 오래 켜 둔 화면을 깨끗하게 한다
    if (!DEMO && !modal && Date.now() - startedAt > 20 * 3600000 && kst(Date.now()).h === 4 && idle > 10 * 60000) location.reload();
  }

  // 터치 정확도: 핀치 줌과 여러 손가락 터치를 막는다 — 손가락 하나로 또렷하게 누른 것만 받는다.
  // 손가락이 둘 이상 닿으면 그 터치는 모두 버리고(확대 · 누름 없음), 손을 다 뗀 뒤 잠깐 지나야 다시 받는다.
  function guardTouch() {
    var multi = false, timer = 0, opts = { passive: false, capture: true };
    function stop(e) { e.preventDefault(); }
    function release(e) { if (!multi) return; e.preventDefault(); if (!e.touches.length && !timer) timer = setTimeout(function () { multi = false; timer = 0; }, 350); }   // 쉬는 동안 누른 것은 버리되 쉬는 시간을 늘리지는 않는다(급하게 여러 번 눌러도 0.35초 뒤에는 받는다)
    document.addEventListener('touchstart', function (e) {
      if (e.touches.length > 1) { multi = true; clearTimeout(timer); timer = 0; e.preventDefault(); }
      else if (multi && !timer) multi = false;   // 손 뗌 신호를 놓쳤더라도, 새로 한 손가락만 닿았으면 다시 받는다(화면이 먹통이 되지 않게)
    }, opts);
    document.addEventListener('touchmove', function (e) { if (multi || e.touches.length > 1) e.preventDefault(); }, opts);
    document.addEventListener('touchend', release, opts);
    document.addEventListener('touchcancel', release, opts);
    document.addEventListener('click', function (e) { if (multi) { e.preventDefault(); e.stopPropagation(); } }, true);
    ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (type) { document.addEventListener(type, stop, opts); });   // 사파리 핀치
    document.addEventListener('wheel', function (e) { if (e.ctrlKey) e.preventDefault(); }, opts);                               // 터치패드 핀치 · Ctrl+휠
    document.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && /^[=+\-0]$/.test(e.key)) e.preventDefault(); }, true);
    // 길게 눌러 뜨는 메뉴도 막는다(로그인 칸에 붙여 넣을 수 있게 켜기 · 관리 화면은 그대로 둔다)
    document.addEventListener('contextmenu', function (e) { if (!(e.target.closest && e.target.closest('.bd-setup'))) e.preventDefault(); }, true);
  }

  function init() {
    guardTouch();
    loadKey(); applySeason(); wireSetup(); wireSlides();
    $('langBtn').addEventListener('click', toggleLang);
    if (!document.documentElement.requestFullscreen) $('fullBtn').hidden = true;
    $('fullBtn').addEventListener('click', function () { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(function () {}); });
    document.addEventListener('fullscreenchange', function () { $('fullBtn').textContent = document.fullscreenElement ? t('fullOff') : t('full'); });
    [$('tabThis'), $('tabNext')].forEach(function (b) { b.addEventListener('click', function () { week = +b.dataset.week; weekPicked = true; renderGrid(); }); });
    $('modalClose').addEventListener('click', closeModal);
    $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) closeModal(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && modal) closeModal(); });
    ['pointerdown', 'keydown', 'input', 'wheel'].forEach(function (type) { document.addEventListener(type, function () { lastTouch = Date.now(); }, true); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { keepAwake(); poll(true); } });
    window.addEventListener('online', function () { poll(true); });
    window.addEventListener('resize', refit);
    // 글꼴(지마켓 산스)이 늦게 들어오면 글자 폭이 바뀐다 — 그때 단추 글씨 크기 · 여백을 다시 맞춘다
    if (document.fonts) { if (document.fonts.ready) document.fonts.ready.then(refitFonts); if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', refitFonts); }
    $('grid').addEventListener('scroll', fitGrid, { passive: true });
    $('moreBtn').addEventListener('click', function () { var g = $('grid'); g.scrollTo({ top: g.classList.contains('at-end') ? 0 : g.scrollHeight, behavior: 'smooth' }); });
    paintStatic();
    setInterval(tick, 1000); setInterval(housekeeping, 5000);
    keepAwake();
    if (DEMO) { apply(demoBoard()); return; }
    if (!key) { showSetup('first'); return; }
    poll(true);
  }
  init();
})();
