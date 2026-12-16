/* 사역자 개인 뉴스레터 웹뷰 — 언어별 공유 주소, 공유하기 단추, 그리고 웹으로 바꾸지 못한 호는 PDF 쪽을 그림으로 보여 준다 (pdf.js) */
(function () {
  var en = function () { return document.documentElement.classList.contains('lang-en'); };
  var bi = !!document.querySelector('.nlv-bi');

  /* 언어는 사이트 머리의 한/영 토글로만 바꾼다(BaseLayout 의 toggleLang → html.lang-en).
     번역본이 있는 호는 주소에 ?lang= 을 남겨 지금 보는 언어 그대로 공유된다. */
  function syncLangParam() {
    if (!bi) return;
    var cur = en() ? 'en' : 'ko';
    try { var u = new URL(location.href); if (u.searchParams.get('lang') !== cur) { u.searchParams.set('lang', cur); history.replaceState(history.state, '', u); } } catch (e) {}
  }
  if (bi) {
    syncLangParam();
    // 머리의 사이트 한/영 토글로 바꾸면 주소도 맞춘다
    new MutationObserver(syncLangParam).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }
  function toast(msg) {
    var t = document.querySelector('.nlv-toast');
    if (!t) { t = document.createElement('div'); t.className = 'nlv-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-nlv-share]'); if (!b) return;
    var url = location.origin + location.pathname + (bi ? '?lang=' + (en() ? 'en' : 'ko') : ''), h = bi && document.querySelector('.nlv-v-' + (en() ? 'en' : 'ko') + ' h1'), title = (h && h.textContent) || document.title;
    if (navigator.share) { navigator.share({ title: title, url: url }).catch(function () {}); return; }
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { toast(en() ? 'Link copied.' : '링크를 복사했어요.'); }, function () { window.prompt(en() ? 'Copy this link' : '이 링크를 복사해 주세요', url); });
  });

  /* 소개 페이지의 뉴스레터 창(모달) 안(?embed=1)에서 — 다른 호 · 목록은 창 안에서 바꿔 보여 주되 기록을 쌓지 않는다(location.replace → 뒤로가기는 창을 닫는다).
     소개 페이지로 가는 링크는 창만 닫고, 그 밖의 링크는 창 밖(바깥 페이지)에서 연다. Esc 도 창을 닫는다. */
  if (document.documentElement.classList.contains('nlv-embed')) {
    // '소개 페이지 보기'를 숨기고 나면 빈 칸만 남는 경우 그 칸을 뺀다
    [].forEach.call(document.querySelectorAll('.nlv-cta'), function (c) { if (!c.querySelector('.nlv-btn-primary')) c.remove(); });
    var host = null;
    try { if (window.parent !== window && window.parent.location.origin === location.origin) host = window.parent; } catch (e) { host = null; }
    var hostModal = function () { try { return host && host.wolkoNewsletterModal; } catch (e) { return null; } };
    document.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      var u; try { u = new URL(a.href, location.href); } catch (x) { return; }
      if (!/^https?:$/.test(u.protocol)) return;
      if (u.origin === location.origin && u.pathname === location.pathname && u.search === location.search) return;   // 같은 쪽 안(#…)
      e.preventDefault();
      if (u.origin === location.origin && /^\/newsletter\/[a-z0-9-]+\//.test(u.pathname)) { u.searchParams.set('embed', '1'); location.replace(u.href); return; }
      var m = hostModal();
      if (m && u.origin === location.origin && host.location.pathname.replace(/\/+$/, '') === u.pathname.replace(/\/+$/, '')) { m.close(); return; }
      (host || window).location.href = u.href;
    });
    document.addEventListener('keydown', function (e) { var m = hostModal(); if (e.key === 'Escape' && m) m.close(); });
  }

  var box = document.querySelector('[data-nlv-pdf]'); if (!box) return;
  var src = box.getAttribute('data-nlv-pdf');
  var s = document.createElement('script');
  s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  s.onerror = fail;
  s.onload = function () {
    var lib = window.pdfjsLib; if (!lib) return fail();
    // isEvalSupported: false — PDF 글꼴에 숨긴 스크립트가 실행되지 않게 한다 (pdf.js 3.x 의 CVE-2024-4367)
    lib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    lib.getDocument({ url: src, isEvalSupported: false }).promise.then(function (doc) {
      box.innerHTML = '';
      var n = Math.min(doc.numPages, 60), chain = Promise.resolve();
      for (var i = 1; i <= n; i++) (function (p) {
        chain = chain.then(function () { return doc.getPage(p); }).then(function (page) {
          var w = Math.min(box.clientWidth || 720, 1000) * Math.min(window.devicePixelRatio || 1, 2);
          var vp = page.getViewport({ scale: w / page.getViewport({ scale: 1 }).width });
          var c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
          c.setAttribute('role', 'img'); c.setAttribute('aria-label', (en() ? 'Page ' : '') + p + (en() ? '' : '쪽'));
          box.appendChild(c);
          return page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        });
      })(i);
      return chain;
    }).catch(fail);
  };
  document.head.appendChild(s);
  function fail() { box.innerHTML = '<p class="nlv-pdf-loading">' + (en() ? 'Could not show the PDF here. Use the "Original PDF" button above.' : 'PDF를 여기서 보여 드리지 못했어요. 위의 "PDF 원본"을 눌러 주세요.') + '</p>'; }
})();
