/* 사역자 개인 뉴스레터 웹뷰 — 한국어/English 전환, 공유하기 단추, 그리고 웹으로 바꾸지 못한 호는 PDF 쪽을 그림으로 보여 준다 (pdf.js) */
(function () {
  var en = function () { return document.documentElement.classList.contains('lang-en'); };
  var bi = !!document.querySelector('.nlv-bi');

  /* 한국어/English 전환 — 사이트 한/영 토글(BaseLayout 의 toggleLang)과 같은 것을 쓴다.
     그래서 화면 단추 글까지 같은 언어로 바뀌고, 고른 언어는 사이트 다른 쪽에서도 이어진다.
     주소에도 ?lang= 을 남겨 지금 보는 언어 그대로 공유된다. */
  function syncSwitch() {
    if (!bi) return;
    var cur = en() ? 'en' : 'ko';
    document.querySelectorAll('[data-nlv-lang]').forEach(function (a) {
      var on = a.getAttribute('data-nlv-lang') === cur;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
    try { var u = new URL(location.href); if (u.searchParams.get('lang') !== cur) { u.searchParams.set('lang', cur); history.replaceState(history.state, '', u); } } catch (e) {}
  }
  if (bi) {
    syncSwitch();
    // 머리의 사이트 한/영 토글로 바꿔도 단추 · 주소를 맞춘다
    new MutationObserver(syncSwitch).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest('[data-nlv-lang]'); if (!a || typeof window.toggleLang !== 'function') return;
    e.preventDefault();
    var want = a.getAttribute('data-nlv-lang');
    if ((want === 'en') !== en()) window.toggleLang();
    syncSwitch();
  });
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
