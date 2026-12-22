/*
 * 계절 장식 — 성탄 (12월 1일 ~ 12월 26일, 한국 시간). 날짜가 되면 저절로 켜지고 지나면 꺼진다.
 *   홈페이지: 첫 화면(#heroSection) 위쪽 두 모서리에 전나무 · 호랑가시 장식(꼬마전구가 은은히 깜박인다)과 천천히 내리는 눈,
 *             그 아래에 베들레헴 밤 그림 띠(말씀 한 구절 + 성탄절까지 N일). 모든 페이지의 머리글 로고에 호랑가시 가지
 *   포탈: 메뉴 · 머리글 로고에 같은 가지, 첫 화면 인사 자리(.ph-head)를 눈 내린 교회 그림 배너로, 로그인 화면에도 장식과 눈
 * 그림은 제미나이로 그려 /images/season/xmas-*.webp 에 둔다(2026-12). 기간에만 받는다 — 기간이 지나면 이 파일이 아무것도 하지 않는다.
 * 미리 보기: 주소 끝에 ?season=christmas (끄기: ?season=off) — 이 탭에서만 기억한다.
 * 움직임 줄이기 설정이면 눈은 내리지 않는다. 장식은 모두 클릭을 막지 않는다(pointer-events: none).
 * BaseLayout(홈페이지)과 wolko-rail.js(포탈 도구 페이지)가 불러오므로, 두 번 불려도 한 번만 돈다.
 */
(function () {
  if (window.__wolkoSeason) return;
  window.__wolkoSeason = true;

  var KEY = 'wolko-season-preview';
  function preview() {
    try {
      var q = new URLSearchParams(location.search).get('season');
      if (q === 'christmas' || q === 'off') sessionStorage.setItem(KEY, q);
      return sessionStorage.getItem(KEY) || '';
    } catch (e) { return ''; }
  }
  /** 한국 시간 오늘 { y, m, d } */
  function kstToday() {
    var p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-');
    return { y: +p[0], m: +p[1], d: +p[2] };
  }
  var today = kstToday(), mode = preview();
  function inSeason() { return mode === 'christmas' || (mode !== 'off' && today.m === 12 && today.d <= 26); }
  if (!inSeason()) return;
  var alive = true;   // 기간이 끝나면(포탈을 며칠씩 켜 두는 경우) false — 장식을 모두 걷는다
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ───────── 스타일 (이 파일 하나로 끝나게 직접 넣는다) ───────── */
  var css = ''
    + '.ws-snow{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1}'
    + '.ws-holly-host{position:relative}'
    + '.ws-holly{position:absolute;pointer-events:none;z-index:2;filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.3));animation:ws-pop .7s .3s cubic-bezier(.2,.9,.3,1.3) both}'
    + '.ws-holly img{display:block!important;width:100%!important;height:100%!important;max-width:none!important;margin:0!important;padding:0!important;border-radius:0!important;box-shadow:none!important;background:none!important;filter:none!important;object-fit:contain!important}'
    + '@keyframes ws-pop{from{opacity:0;transform:scale(.5) rotate(-20deg)}}'
    + '.ws-xmas{display:inline-flex;align-items:center;gap:7px;margin:2px 0 10px;padding:5px 12px 5px 9px;border-radius:var(--ws-radius-sm,8px);background:rgba(8,36,76,.55);color:#fff;font-weight:800;font-size:14px;letter-spacing:-.01em;text-shadow:0 1px 3px rgba(4,18,40,.55);backdrop-filter:blur(3px)}'
    + '.ws-xmas svg{flex:none;width:15px;height:15px;filter:drop-shadow(0 0 4px rgba(255,214,90,.8))}'
    + '@media (max-width:640px){.ws-xmas{font-size:13px;margin-bottom:8px}}'
    // 그림 장식 공통 — 원본 위에 전구 빛만 따로 그린 그림(-glow)을 겹쳐 깜박이게 한다
    + '.ws-art{position:absolute;pointer-events:none;margin:0!important;-webkit-user-select:none;user-select:none}'
    + '.ws-art img{position:absolute;inset:0;display:block;width:100%;height:100%;max-width:none;margin:0;border:0;border-radius:0;box-shadow:none}'
    + '.ws-art .ws-glow{mix-blend-mode:screen;animation:ws-twinkle 2.8s ease-in-out infinite alternate}'
    + '@keyframes ws-twinkle{from{opacity:.25}to{opacity:1}}'
    // 모서리 전나무 · 호랑가시: 왼쪽 그림을 뒤집어 오른쪽에 쓴다
    + '.ws-bough{top:0;z-index:1;width:clamp(170px,31vw,440px);aspect-ratio:840/850;filter:drop-shadow(0 8px 14px rgba(0,0,0,.35));animation:ws-drop 1.1s .2s cubic-bezier(.2,.8,.2,1) both}'
    + '.ws-bough--l{left:-10px;--ws-flip:1}.ws-bough--r{right:-10px;--ws-flip:-1}'
    + '@keyframes ws-drop{from{opacity:0;transform:translateY(-36px) scaleX(var(--ws-flip))}to{opacity:1;transform:scaleX(var(--ws-flip))}}'
    // 포탈 로그인: 카드는 장식 · 눈보다 위, 언어 단추는 장식 위에서도 읽히게 바탕을 짙게
    + '.login-screen.portal-auth>.login-card{position:relative;z-index:2}'
    + '.login-screen.portal-auth>.ws-bough--r{right:0}'   // 이 화면은 스스로 스크롤하므로 밖으로 내밀면 옆으로 밀린다
    + '.auth-lang{background:rgba(4,34,46,.82)!important}'
    // 홈페이지: 베들레헴 밤 띠
    + '.ws-nativity{position:relative;isolation:isolate;overflow:hidden;background:#0d1b2b;color:#fff}'
    + '.ws-nativity-art{position:absolute;inset:0;width:100%;height:100%;max-width:none;object-fit:cover;object-position:50% 62%}'
    + '.ws-nativity::after{content:"";position:absolute;inset:0;z-index:0;background:linear-gradient(90deg,rgba(8,18,30,.78) 0,rgba(8,18,30,.5) 42%,rgba(8,18,30,0) 66%)}'
    + '.ws-nativity-in{position:relative;z-index:2;display:flex;flex-direction:column;justify-content:center;box-sizing:border-box;width:min(1200px,100% - 48px);min-height:clamp(380px,34vw,540px);margin:0 auto;padding:56px 0}'
    + '.ws-nativity-in>*{max-width:min(520px,48%)}'
    + '.ws-nativity-hi{margin:0;color:#f3dca6;font-size:16px;font-weight:700;line-height:1.5}'
    + '.ws-nativity-verse{margin:14px 0 0;color:#fff;font-family:var(--ff-serif,inherit);font-size:clamp(26px,2.7vw,38px);font-weight:700;line-height:1.45;letter-spacing:-.03em;word-break:keep-all;text-wrap:balance;text-shadow:0 2px 14px rgba(4,12,24,.6)}'
    + '.ws-nativity-ref{margin:16px 0 0;color:rgba(255,255,255,.88);font-size:15px;font-weight:600;line-height:1.5}'
    // 포탈 첫 화면: 눈 내린 교회 배너
    + '.ws-banner{position:absolute;inset:0;isolation:isolate;overflow:hidden;border-radius:12px;background:linear-gradient(180deg,#1f3d54 0,#2c4f68 62%,#4a6478 100%);pointer-events:none}'
    + '.ws-banner-art{position:absolute;right:0;bottom:-14px;width:640px;max-width:none;height:auto;-webkit-mask-image:linear-gradient(90deg,transparent 0,#000 48%);mask-image:linear-gradient(90deg,transparent 0,#000 48%)}'
    + '.ws-banner .ws-garland{top:-24px;left:0;width:620px;aspect-ratio:1493/295;-webkit-mask-image:linear-gradient(90deg,#000 62%,transparent 98%);mask-image:linear-gradient(90deg,#000 62%,transparent 98%)}'
    + 'html body .ph .ph-head.ws-has-banner{position:relative}'
    + 'html body .ph .ph-head.ws-has-banner>:not(.ws-banner){position:relative}'
    + 'html body .ph .ph-head.ws-has-banner h1.ph-title{color:#fff!important;text-shadow:0 1px 8px rgba(6,20,34,.55)}'
    + 'html body .ph .ph-head.ws-has-banner .ph-meta{color:rgba(255,255,255,.94);text-shadow:0 1px 5px rgba(6,20,34,.6)}'
    + 'html body .ph .ph-head.ws-has-banner .ph-meta-xmas{color:#ffe2a0;font-weight:700}'
    + 'html body .ph .ph-head.ws-has-banner .ph-meta-xmas::before{display:none}'
    + '@media (min-width:768px){'
    +   'html body .ph .ph-head.ws-has-banner{flex-direction:column;align-items:flex-start;justify-content:flex-end;flex-wrap:nowrap;min-height:262px;box-sizing:border-box;padding:0 24px 22px}'
    + '}'
    + '@media (max-width:767px){'
    +   '.ws-banner{inset:-14px -16px 0;border-radius:0;background:linear-gradient(180deg,#1f5465 0,#2a5268 60%,#1e4e5f 100%);-webkit-mask-image:linear-gradient(180deg,#000 72%,transparent);mask-image:linear-gradient(180deg,#000 72%,transparent)}'
    +   '.ws-banner-art{width:470px;right:-16px;bottom:0;-webkit-mask-image:linear-gradient(90deg,transparent 12%,#000 62%),linear-gradient(180deg,transparent 0,#000 26%);mask-image:linear-gradient(90deg,transparent 12%,#000 62%),linear-gradient(180deg,transparent 0,#000 26%);-webkit-mask-composite:source-in;mask-composite:intersect}'
    +   '.ws-banner .ws-garland{display:none}'
    +   'html body .ph .ph-head.ws-has-banner{min-height:196px}'
    +   'html body .ph .ph-head.ws-has-banner .ph-head-text{max-width:58%}'
    +   '.ws-nativity-art{height:330px;object-position:96% 50%}'
    +   '.ws-nativity::after{background:linear-gradient(180deg,rgba(13,27,43,0) 0,rgba(13,27,43,0) 232px,#0d1b2b 330px)}'
    +   '.ws-nativity-in{min-height:0;padding:322px 0 44px}.ws-nativity-in>*{max-width:none}'
    +   '.ws-nativity-verse{font-size:25px}'
    + '}'
    + '@media print{.ws-art,.ws-snow,.ws-nativity,.ws-banner{display:none!important}}'
    + '@media (prefers-reduced-motion:reduce){.ws-holly,.ws-bough,.ws-art .ws-glow{animation:none}.ws-bough{transform:scaleX(var(--ws-flip))}}';
  var style = document.createElement('style');
  style.setAttribute('data-wolko-season', '');
  style.textContent = css;
  (document.head || document.documentElement).appendChild(style);

  /* ───────── 그림(제미나이로 그린 것) — 장식이라 읽어 주지 않고(alt=""), 그림을 바꾸면 V 를 올린다 ───────── */
  var IMG = '/images/season/xmas-', V = '.webp?v=1';
  function pic(name, cls) { return '<img src="' + IMG + name + V + '" alt="" decoding="async" draggable="false"' + (cls ? ' class="' + cls + '"' : '') + '>'; }
  /** 전구가 깜박이는 장식 한 개 */
  function art(name, cls) {
    var el = document.createElement('div');
    el.className = 'ws-art ' + cls; el.setAttribute('aria-hidden', 'true');
    el.innerHTML = pic(name) + pic(name + '-glow', 'ws-glow');
    return el;
  }
  /** 위쪽 두 모서리에 전나무 · 호랑가시. before 가 있으면 그 앞(글자 아래)에 둔다 */
  function boughs(host, before) {
    if (!host || host.querySelector('.ws-bough')) return;
    ['l', 'r'].forEach(function (side) { host.insertBefore(art('corner', 'ws-bough ws-bough--' + side), before || null); });
  }
  var HOLLY = pic('sprig');
  var STAR = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.5l2.6 6.1 6.6.6-5 4.4 1.5 6.5L12 16.7 6.3 20.1l1.5-6.5-5-4.4 6.6-.6z" fill="#ffd65a" stroke="#c99a12" stroke-width="1" stroke-linejoin="round"/></svg>';

  /* 장식을 붙일 로고 — 장식은 로고 그림(img)의 왼쪽 위 모서리에 걸친다. 그림 위치로 계산하므로 메뉴 칸의 여백과 상관없다 */
  var MENU_LOGOS = ['.nav-logo', '.wolko-rail-logo-link', '.hub-sidebar-brand'];   // 홈페이지 머리글 · 포탈 왼쪽 메뉴 · 포탈 첫 화면 메뉴(폰은 위 가로 바)
  var HEADER_LOGOS = ['.car-header-logo', '.sc-logo', '.ex-title', '.app-brand', '.portal-brand', '.adm-header-logo', '.brand'];   // 포탈 도구 페이지 머리글(페이지마다 이름이 다르다)
  var LOGOS = MENU_LOGOS.concat(HEADER_LOGOS);
  /** 지금 보이는 메뉴 로고가 있으면(컴퓨터) 머리글 로고는 꾸미지 않는다 — 한 화면에 장식 하나 */
  function menuLogoShown() {
    return MENU_LOGOS.some(function (sel) { var img = document.querySelector(sel + ' img:not(.ws-holly img)'); return img && shown(img); });
  }
  // 접힌 왼쪽 패널(포탈 첫 화면 「모든 도구」)처럼 폭은 있어도 숨겨진 로고는 보이지 않는 것으로 친다
  function shown(img) { return img.offsetWidth > 0 && getComputedStyle(img).visibility !== 'hidden'; }
  var hollies = [];
  function placeHolly(item) {
    var img = item.img, s = item.el;
    // 숨겨진 로고(다른 화면 크기용)는 장식도 숨긴다. 머리글 로고는 메뉴 로고가 보이면 숨긴다
    var header = HEADER_LOGOS.some(function (sel) { return item.host.matches(sel); });
    if (!shown(img) || (header && menuLogoShown())) { s.style.display = 'none'; return; }
    s.style.display = '';
    var size = Math.max(24, Math.min(36, img.offsetHeight * 0.88));
    s.style.width = size + 'px'; s.style.height = Math.round(size * 0.95) + 'px';
    s.style.left = Math.round(img.offsetLeft - size * 0.36) + 'px';
    s.style.top = Math.round(img.offsetTop - size * 0.3) + 'px';
  }
  function decorateLogos() {
    LOGOS.forEach(function (sel) {
      document.querySelectorAll(sel).forEach(function (host) {
        var img = host.querySelector('img');
        if (!alive || !img || host.querySelector('.ws-holly')) return;
        host.classList.add('ws-holly-host');
        var s = document.createElement('span');
        s.className = 'ws-holly'; s.setAttribute('aria-hidden', 'true'); s.innerHTML = HOLLY;
        host.appendChild(s);
        var item = { host: host, img: img, el: s }; hollies.push(item);
        placeHolly(item);
        if (!img.complete) img.addEventListener('load', function () { placeHolly(item); });
      });
    });
    hollies.forEach(placeHolly);   // 왼쪽 메뉴가 나중에 생기면 머리글 장식을 다시 숨겨야 하므로 모두 다시 맞춘다
  }
  window.addEventListener('resize', function () { hollies.forEach(placeHolly); });

  /* ───────── 눈 — 크기 · 속도가 다른 눈송이가 천천히 흔들리며 내린다. 화면 밖이거나 탭이 숨으면 멈춘다 ───────── */
  function snow(host, opt) {
    if (reduce || !host || host.querySelector('.ws-snow')) return;
    opt = opt || {};
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    var c = document.createElement('canvas');
    c.className = 'ws-snow'; c.setAttribute('aria-hidden', 'true');
    // 배경 위 · 글자 아래: 글자 묶음(opt.below) 바로 앞에 둔다 — 둘 다 z-index 1 이면 문서 순서로 글자가 위에 온다
    var below = opt.below && host.querySelector(opt.below);
    host.insertBefore(c, below || null);
    var ctx = c.getContext('2d'), flakes = [], w = 0, h = 0, dpr = 1, raf = 0, visible = true, last = 0;
    // 눈송이 한 장을 미리 그려 둔다(가운데는 하얗고 가장자리는 부드럽게 흐려지는 동그라미) — 매번 그리지 않고 찍기만 한다
    var sprite = document.createElement('canvas'), SP = 32; sprite.width = sprite.height = SP;
    var sc = sprite.getContext('2d'), g = sc.createRadialGradient(SP / 2, SP / 2, 0, SP / 2, SP / 2, SP / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.45, 'rgba(255,255,255,.85)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    sc.fillStyle = g; sc.fillRect(0, 0, SP, SP);
    function size() {
      var r = host.getBoundingClientRect(); dpr = Math.min(2, window.devicePixelRatio || 1);
      w = r.width; h = r.height; c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      var want = Math.min(opt.max || 70, Math.round(w * h / (opt.density || 9000)));
      while (flakes.length < want) flakes.push(make(true));
      flakes.length = want;
    }
    function make(anywhere) {
      var r = Math.random() * 2.6 + 1.4;   // 반지름(px) — 부드러운 가장자리까지 포함
      return { x: Math.random() * w, y: anywhere ? Math.random() * h : -8, r: r, v: 0.2 + r * 0.12 + Math.random() * 0.15, a: 0.55 + Math.random() * 0.4, p: Math.random() * 6.28, s: 0.25 + Math.random() * 0.5 };
    }
    var idle = 0;
    function frame(t) {
      raf = 0;
      if (!alive) { c.remove(); return; }
      if (!visible || document.hidden) return;
      var dt = last ? Math.min(3, (t - last) / 16.7) : 1; last = t;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      // 쉬는 동안(날씨 카드가 이미 눈을 그릴 때)은 매 프레임 돌지 않고 1초마다 다시 본다
      if (opt.skip && opt.skip()) { idle = setTimeout(function () { idle = 0; last = 0; start(); }, 1000); return; }
      {
        for (var i = 0; i < flakes.length; i++) {
          var f = flakes[i];
          f.y += f.v * dt; f.p += 0.012 * dt; f.x += Math.sin(f.p) * f.s * 0.35 * dt;
          if (f.y > h + 6 || f.x < -8 || f.x > w + 8) { flakes[i] = make(false); continue; }
          ctx.globalAlpha = f.a;
          ctx.drawImage(sprite, f.x - f.r * 1.6, f.y - f.r * 1.6, f.r * 3.2, f.r * 3.2);
        }
      }
      raf = requestAnimationFrame(frame);
    }
    function start() { if (alive && !raf && !idle && visible && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } }
    size();
    if ('ResizeObserver' in window) new ResizeObserver(size).observe(host); else window.addEventListener('resize', size);
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { visible = es[es.length - 1].isIntersecting; start(); }).observe(host);
    document.addEventListener('visibilitychange', start);
    start();
  }

  /* ───────── 포탈 첫 화면 인사 카드: '성탄절까지 N일' 한 줄 ───────── */
  function daysToChristmas() {
    var t = Date.UTC(today.y, today.m - 1, today.d), x = Date.UTC(today.y, 11, 25);
    return Math.round((x - t) / 864e5);
  }
  function xmasText(lang) {
    var en = (lang || document.documentElement.lang || '').slice(0, 2) === 'en', n = daysToChristmas();
    if (n > 1) return en ? n + ' days until Christmas' : '성탄절까지 ' + n + '일';
    if (n === 1) return en ? 'Christmas is tomorrow' : '내일은 성탄절이에요';
    return en ? 'Merry Christmas!' : '메리 크리스마스!';
  }
  function decorateHub() {
    // 포탈 첫 화면: 자리(data-xmas-slot)가 있으면 그 안에 글만 넣는다(2026-12 런처 화면 — 밝은 바탕이라 눈은 그리지 않는다).
    // 자리가 없으면 예전처럼 하늘 배너(#hubSky)의 인사 아래에 한 줄을 넣고 눈을 그린다
    var slot = document.querySelector('[data-xmas-slot]');
    var sky = document.getElementById('hubSky'), kick = document.getElementById('hubKicker');
    if (!slot && (!sky || !kick)) return;
    var line = document.getElementById('wsXmasLine');
    if (!line) {
      line = document.createElement(slot ? 'span' : 'p'); line.id = 'wsXmasLine'; line.className = slot ? 'ws-xmas-text' : 'ws-xmas';
      if (slot) { slot.appendChild(line); slot.hidden = false; } else kick.parentNode.insertBefore(line, kick.nextSibling);
      // 화면 언어를 바꾸면(문서 lang 이 바뀌면) 글도 바꾼다
      new MutationObserver(function () { paint(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    }
    function paint() { if (alive) line.innerHTML = slot ? '<span>' + xmasText() + '</span>' : STAR + '<span>' + xmasText() + '</span>'; }
    repaintLine = paint;
    paint();
    if (slot) return;
    // 날씨가 '눈'이면 카드가 이미 눈을 그리므로 겹쳐 그리지 않는다
    snow(sky, { below: '.hub-sky-content', max: 55, density: 6000, skip: function () { return sky.dataset.kind === 'snow'; } });
  }

  /** 포탈 첫 화면: 인사 · 날짜 · 검색 뒤에 눈 내린 교회 그림. 그림은 따로 자른 칸에 두어 검색 목록이 잘리지 않는다 */
  function decoratePortalHead() {
    var head = document.querySelector('.ph .ph-head');
    if (!head || head.querySelector('.ws-banner')) return;
    var box = document.createElement('div');
    box.className = 'ws-banner'; box.setAttribute('aria-hidden', 'true');
    box.innerHTML = pic('church', 'ws-banner-art');
    box.appendChild(art('garland', 'ws-garland'));
    head.insertBefore(box, head.firstChild);
    head.classList.add('ws-has-banner');
    snow(box, { max: 60, density: 5200 });
  }
  /** 포탈 로그인 · 가입 · 비밀번호 화면: 보이는 화면에만 장식과 눈 */
  function decorateLogin() {
    document.querySelectorAll('.login-screen.portal-auth').forEach(function (scr) {
      if (scr.classList.contains('hidden') || scr.querySelector('.ws-bough') || getComputedStyle(scr).display === 'none') return;   // 로그인한 뒤에는 style 로 숨긴다 — 그때는 그림을 받지 않는다
      var card = scr.querySelector('.login-card');
      boughs(scr, card);
      snow(scr, { below: '.login-card', max: 70, density: 12000 });
    });
  }
  /** 홈페이지: 첫 화면 바로 아래 베들레헴 밤 띠 — 말씀은 개역개정 누가복음 2:11 / 영어는 World English Bible */
  function decorateHome() {
    var hero = document.getElementById('heroSection');
    if (!hero) return;
    boughs(hero, hero.querySelector('.hm-hero-inner'));
    if (document.querySelector('.ws-nativity')) return;
    var sec = document.createElement('section');
    sec.className = 'ws-nativity'; sec.setAttribute('aria-label', 'Merry Christmas');
    sec.innerHTML = '<img class="ws-nativity-art" src="' + IMG + 'nativity' + V + '" alt="" loading="lazy" decoding="async">'
      + '<div class="ws-nativity-in"><p class="ws-nativity-hi"></p>'
      + '<h2 class="ws-nativity-verse"><span class="wl-ko">오늘 다윗의 동네에 너희를 위하여 구주가 나셨으니 곧 그리스도 주시니라</span>'
      + '<span class="wl-en">For there is born to you today, in David’s city, a Savior, who is Christ the Lord.</span></h2>'
      + '<p class="ws-nativity-ref"><span class="wl-ko">누가복음 2장 11절</span><span class="wl-en">Luke 2:11</span></p></div>';
    var after = document.getElementById('pcStrip') || hero;
    after.parentNode.insertBefore(sec, after.nextSibling);
    paintHome = function () { sec.querySelector('.ws-nativity-hi').innerHTML = '<span class="wl-ko">' + xmasText('ko') + '</span><span class="wl-en">' + xmasText('en') + '</span>'; };
    paintHome();
  }

  /** 날짜를 다시 본다 — 탭으로 돌아올 때와 한 시간마다. 'N일' 글을 고치고, 기간이 끝났으면 장식을 걷는다 */
  var repaintLine = null, paintHome = null;
  function recheck() {
    if (!alive) return;
    today = kstToday();
    if (inSeason()) { if (repaintLine) repaintLine(); if (paintHome) paintHome(); return; }
    alive = false;   // 눈 캔버스는 다음 프레임에 스스로 지운다
    watcher.disconnect();
    document.querySelectorAll('.ws-holly, #wsXmasLine, .ws-snow, .ws-art, .ws-banner, .ws-nativity').forEach(function (el) { el.remove(); });
    document.querySelectorAll('[data-xmas-slot]').forEach(function (el) { el.hidden = true; });
    document.querySelectorAll('.ws-has-banner').forEach(function (el) { el.classList.remove('ws-has-banner'); });
    style.remove();
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) recheck(); });
  setInterval(recheck, 60 * 60 * 1000);

  function run() {
    decorateLogos();
    snow(document.getElementById('heroSection'), { below: '.hm-hero-inner', max: 110, density: 8000 });
    decorateHome();
    decorateHub();
    decoratePortalHead();
    decorateLogin();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
  // 포탈 메뉴 · 머리글은 나중에 그려진다(wolko-rail.js, CRS 는 로그인 확인 뒤). 새로 생긴 로고에 장식을 붙이도록
  // 문서 변화를 지켜본다 — 변화가 몰려도 0.3초에 한 번만 보고, 이미 붙은 곳은 건너뛴다. 기간이 끝나면 그만 본다
  var pendingLogos = 0;
  var watcher = new MutationObserver(function () {
    if (!alive) { watcher.disconnect(); return; }
    if (!pendingLogos) pendingLogos = setTimeout(function () { pendingLogos = 0; if (alive) { decorateLogos(); decorateLogin(); } }, 300);
  });
  function watch() { if (document.body) watcher.observe(document.body, { childList: true, subtree: true });
    // 로그인 화면은 hidden 클래스로 바뀐다 — 그 화면들만 따로 본다
    if (document.body) document.querySelectorAll('.login-screen.portal-auth').forEach(function (el) { watcher.observe(el, { attributes: true, attributeFilter: ['class', 'style'] }); }); }
  if (document.body) watch(); else document.addEventListener('DOMContentLoaded', watch);
  window.addEventListener('load', decorateLogos);
})();
