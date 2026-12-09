/* 사무실 공용 대시보드(/dashboard) 왼쪽의 "창밖 하늘".
   하늘색은 지금 시각(평택의 해 뜨고 지는 시각 — hub-sky.js 의 WolkoSkyTime)을 따르고, 오늘 날씨에 따라 구름 · 비 · 눈 · 안개 · 번개가 움직인다.
   비나 눈이 오지 않을 때는 계절이 보인다: 봄 꽃잎, 여름 반딧불(밤) · 햇살 먼지(낮), 가을 낙엽, 겨울 눈가루.
   BoardSky.setWeather({ kind, isDay }) · BoardSky.setSeason('spring' | 'summer' | 'autumn' | 'winter') 로 바꾼다.
   움직임 줄이기 설정이면 색만 바뀌고 움직이지 않는다. 화면이 가려지면 멈춘다. */
(function () {
  var sky = document.getElementById('sky'), cv = document.getElementById('skyFx');
  if (!sky || !cv || !cv.getContext) { window.BoardSky = { setWeather: function () {}, setSeason: function () {} }; return; }
  var T = window.WolkoSkyTime;
  var starsEl = document.getElementById('skyStars'), orb = document.getElementById('skyOrb'), cloudsEl = document.getElementById('skyClouds'), flash = document.getElementById('skyFlash');
  var ctx = cv.getContext('2d');
  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var kind = 'clear', season = 'winter', mode = '', night = 0;
  var W = 1, H = 1, parts = [], lastT = 0, raf = 0, flashTimer = 0, cloudKey = '';

  var GREY = { clear: 0, partly: 0.1, cloudy: 0.55, fog: 0.62, rain: 0.72, snow: 0.5, storm: 0.86 };
  var CLOUDS = { clear: 1, partly: 4, cloudy: 8, fog: 5, rain: 7, snow: 6, storm: 9 };
  var DAY_GREY = [[104, 120, 136], [178, 190, 200]], NIGHT_GREY = [[22, 28, 40], [48, 56, 72]];

  function rand(a, b) { return a + Math.random() * (b - a); }
  function mix(a, b, t) { return [0, 1, 2].map(function (k) { return Math.round(a[k] + (b[k] - a[k]) * t); }); }
  function rgb(c) { return 'rgb(' + c.join(',') + ')'; }

  /* ── 하늘색 · 해 · 달 · 별 ── */
  function paint() {
    var s = T ? T.skyAt(T.nowMs()) : { a: [31, 127, 226], b: [116, 198, 248], sunUp: true, sx: 0.5, lift: 1, warm: 0, glow: 0, glowRgb: '255,160,90', night: 0 };
    night = s.night;
    var g = GREY[kind] || 0;
    var grey = [mix(DAY_GREY[0], NIGHT_GREY[0], night), mix(DAY_GREY[1], NIGHT_GREY[1], night)];
    var top = mix(s.a, grey[0], g), bottom = mix(s.b, grey[1], g);
    sky.style.setProperty('--sky-a', rgb(top));
    sky.style.setProperty('--sky-b', rgb(bottom));
    sky.style.setProperty('--night', night.toFixed(2));
    sky.style.setProperty('--glow', (s.glow * (1 - g)).toFixed(2));
    sky.style.setProperty('--glow-rgb', s.glowRgb);
    sky.style.setProperty('--cloud-rgb', (g > 0.5 ? mix([214, 220, 226], [70, 78, 92], night) : mix([255, 255, 255], [120, 132, 156], night)).join(','));
    document.body.dataset.night = night > 0.55 ? '1' : '0';

    var showSun = s.sunUp, showMoon = !showSun && night > 0.25;
    var veil = g > 0.6 ? 0 : g > 0.4 ? 0.35 : 1;                // 비 · 눈 · 안개에는 해와 달이 가려진다
    orb.className = 'bd-orb' + (showSun ? ' is-sun' : showMoon ? ' is-moon' : '');
    if (showSun) {
      orb.style.left = (10 + s.sx * 80) + '%';
      orb.style.top = (61 - s.lift * 24) + '%';   // 시계 · 날씨 글자 아래, 일정 판 위 사이로만 지나간다
      orb.style.setProperty('--warm', s.warm.toFixed(2));
    } else {
      orb.style.left = '80%'; orb.style.top = '43%';
    }
    orb.style.opacity = (showSun || showMoon) ? veil : 0;
    starsEl.style.opacity = (night * (g > 0.4 ? 0.15 : g > 0 ? 0.6 : 1)).toFixed(2);
  }
  function buildStars() {
    var html = '';
    for (var i = 0; i < 64; i++) html += '<i style="left:' + rand(1, 99).toFixed(1) + '%;top:' + rand(1, 58).toFixed(1) + '%;--s:' + rand(1, 2.6).toFixed(1) + 'px;animation-delay:-' + rand(0, 6).toFixed(1) + 's"></i>';
    starsEl.innerHTML = html;
  }
  function buildClouds() {
    var key = kind;
    if (key === cloudKey) return;
    cloudKey = key;
    var n = CLOUDS[kind] || 2, html = '';
    for (var i = 0; i < n; i++) {
      var low = kind === 'fog';
      var top = low ? rand(38, 74) : rand(3, 44), size = rand(low ? 46 : 22, low ? 80 : 46), dur = rand(110, 230);
      html += '<i class="bd-cloud" style="top:' + top.toFixed(1) + '%;--w:' + size.toFixed(0) + '%;--o:' + rand(low ? 0.3 : 0.45, low ? 0.55 : 0.9).toFixed(2) + ';animation-duration:' + dur.toFixed(0) + 's;animation-delay:-' + rand(0, dur).toFixed(0) + 's"></i>';
    }
    cloudsEl.innerHTML = html;
  }

  /* ── 내리는 것들(캔버스) ── */
  function pickMode() {
    if (reduce) return '';
    if (kind === 'rain' || kind === 'storm') return 'rain';
    if (kind === 'snow') return 'snow';
    if (kind === 'fog') return '';
    if (season === 'spring') return 'petal';
    if (season === 'autumn') return 'leaf';
    if (season === 'summer') return night > 0.5 ? 'firefly' : 'mote';
    return 'frost';
  }
  var COUNT = { rain: 90, snow: 70, petal: 16, leaf: 12, firefly: 14, mote: 16, frost: 22 };
  var PETAL = ['#ffd6e4', '#ffc0d6', '#fff0f5'], LEAF = ['#e08a2c', '#c9541e', '#e8b53a', '#b8421c'];
  function spawn(p, fresh) {
    p.x = rand(-0.1, 1.1) * W; p.y = fresh ? rand(-0.1, 1) * H : -rand(8, 60);
    if (mode === 'rain') { p.len = rand(10, 24) * (kind === 'storm' ? 1.3 : 1); p.vy = rand(700, 1150); p.vx = -p.vy * 0.16; p.a = rand(0.25, 0.6); }
    else if (mode === 'snow') { p.r = rand(1.4, 4.2); p.vy = rand(28, 78); p.ph = rand(0, 6.3); p.sw = rand(10, 34); p.a = rand(0.55, 0.95); }
    else if (mode === 'frost') { p.r = rand(0.8, 1.9); p.vy = rand(8, 22); p.ph = rand(0, 6.3); p.sw = rand(6, 18); p.a = rand(0.35, 0.8); }
    else if (mode === 'petal' || mode === 'leaf') {
      p.r = mode === 'petal' ? rand(4, 7.5) : rand(6, 11); p.vy = rand(26, 58); p.vx = rand(12, 44); p.rot = rand(0, 6.3); p.vr = rand(-1.6, 1.6); p.ph = rand(0, 6.3);
      p.c = (mode === 'petal' ? PETAL : LEAF)[Math.floor(rand(0, (mode === 'petal' ? PETAL : LEAF).length))]; p.a = rand(0.7, 0.95);
    } else if (mode === 'firefly') { p.y = rand(0.35, 0.95) * H; p.r = rand(1.6, 2.8); p.ph = rand(0, 6.3); p.vx = rand(-9, 9); p.vy = rand(-6, 6); p.a = 1; }
    else if (mode === 'mote') { p.y = rand(0, 1) * H; p.r = rand(0.8, 1.8); p.vy = -rand(3, 10); p.vx = rand(-4, 6); p.ph = rand(0, 6.3); p.a = rand(0.2, 0.5); }
    return p;
  }
  // 하늘 칸 크기에 캔버스를 맞춘다. 크기가 바뀌었으면 true (처음에는 화면이 가려져 있어 0일 수 있다 — 보이게 되면 다시 맞춘다)
  function resize() {
    var r = sky.getBoundingClientRect();
    var w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    if (w === W && h === H) return false;
    W = w; H = h;
    var dpr = Math.min(1.5, window.devicePixelRatio || 1);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  }
  function refit() { if (resize()) { mode = ''; setMode(); } }
  function setMode() {
    var next = pickMode();
    if (next === mode) return;
    mode = next; parts = [];
    ctx.clearRect(0, 0, W, H);
    if (!mode) { stop(); return; }
    var n = Math.round((COUNT[mode] || 0) * Math.min(1.6, Math.max(0.6, (W * H) / (620 * 1000))) * (kind === 'storm' ? 1.5 : 1));
    for (var i = 0; i < n; i++) parts.push(spawn({}, true));
    start();
  }
  function frame(t) {
    raf = requestAnimationFrame(frame);
    if (t - lastT < 30) return;                         // 초당 30장쯤이면 충분하다 — 휴대폰으로 모니터를 켜도 가볍게
    var dt = Math.min(0.08, (t - lastT) / 1000 || 0.033); lastT = t;
    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (mode === 'rain') {
        p.x += p.vx * dt; p.y += p.vy * dt;
        ctx.strokeStyle = 'rgba(214,232,250,' + p.a + ')'; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.len * 0.16, p.y - p.len); ctx.stroke();
      } else if (mode === 'snow' || mode === 'frost') {
        p.ph += dt * 1.2; p.y += p.vy * dt; p.x += Math.sin(p.ph) * p.sw * dt;
        ctx.fillStyle = 'rgba(255,255,255,' + (mode === 'frost' ? p.a * (0.6 + 0.4 * Math.sin(p.ph * 2.3)) : p.a) + ')';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.3); ctx.fill();
      } else if (mode === 'petal' || mode === 'leaf') {
        p.ph += dt * 1.6; p.rot += p.vr * dt; p.y += p.vy * dt; p.x += (p.vx + Math.sin(p.ph) * 22) * dt;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(p.ph)));
        ctx.globalAlpha = p.a; ctx.fillStyle = p.c; ctx.beginPath();
        if (mode === 'petal') ctx.ellipse(0, 0, p.r, p.r * 0.62, 0, 0, 6.3);
        else { ctx.moveTo(-p.r, 0); ctx.quadraticCurveTo(0, -p.r * 0.75, p.r, 0); ctx.quadraticCurveTo(0, p.r * 0.75, -p.r, 0); }
        ctx.fill(); ctx.restore();
      } else if (mode === 'firefly') {
        p.ph += dt * 1.4; p.x += (p.vx + Math.sin(p.ph * 0.7) * 10) * dt; p.y += (p.vy + Math.cos(p.ph * 0.9) * 8) * dt;
        var glow = 0.25 + 0.75 * Math.max(0, Math.sin(p.ph * 1.7));
        var grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 6);
        grad.addColorStop(0, 'rgba(226,255,150,' + glow + ')'); grad.addColorStop(1, 'rgba(226,255,150,0)');
        ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 6, 0, 6.3); ctx.fill();
        if (p.x < -20 || p.x > W + 20 || p.y < H * 0.25 || p.y > H + 20) spawn(p, true);
      } else if (mode === 'mote') {
        p.ph += dt; p.x += (p.vx + Math.sin(p.ph) * 5) * dt; p.y += p.vy * dt;
        ctx.fillStyle = 'rgba(255,250,224,' + p.a + ')'; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.3); ctx.fill();
        if (p.y < -10) { spawn(p, false); p.y = H + 8; }
      }
      if (p.y > H + 30 || p.x < -0.15 * W || p.x > 1.15 * W) spawn(p, false);
    }
  }
  function start() { if (!raf && mode && !document.hidden) { lastT = 0; raf = requestAnimationFrame(frame); } }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }

  /* 번개 — 천둥 치는 날에만 가끔 */
  function lightning() {
    clearTimeout(flashTimer);
    if (kind !== 'storm' || reduce) return;
    flashTimer = setTimeout(function () {
      flash.classList.remove('is-on'); void flash.offsetWidth; flash.classList.add('is-on');
      lightning();
    }, rand(5000, 15000));
  }

  function apply() {
    sky.dataset.kind = kind; document.body.dataset.kind = kind; document.body.dataset.season = season;
    paint(); buildClouds(); setMode(); lightning();
  }
  window.BoardSky = {
    setWeather: function (w) { var k = w && w.kind; if (!GREY.hasOwnProperty(k)) k = 'clear'; if (k === kind) return; kind = k; apply(); },
    setSeason: function (s) { if (['spring', 'summer', 'autumn', 'winter'].indexOf(s) < 0 || s === season) return; season = s; apply(); },
  };

  buildStars(); resize(); apply();
  setInterval(function () { paint(); refit(); setMode(); }, T && T.demo ? 500 : 30000);   // 하늘색은 30초마다 조금씩 (밤이 되면 반딧불로 바뀌는 것도 여기서)
  if (window.ResizeObserver) new ResizeObserver(refit).observe(sky);
  window.addEventListener('resize', refit);
  document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else { paint(); start(); } });
})();
