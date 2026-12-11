/*
 * 뉴스레터 파일(PDF · Word .docx)에서 사진(과 Word 는 글까지)을 브라우저에서 뽑는다 — 포탈 '내 페이지'의 뉴스레터 올리기가 쓴다.
 *  - PDF: pdf.js 로 쪽마다 그려지는 그림을 찾아(쪽 안의 자리도 함께) JPEG 로 만든다. 로고 · 아이콘처럼 작은 그림, 쪽 전체를 덮는 배경은 뺀다.
 *  - Word: mammoth 로 문서를 읽어 제목(#) · 목록(-) · 문단 글을 만들고, 사진 자리에 [[PHOTO n]] 을 넣는다.
 * 결과: { kind: 'pdf'|'docx', images: [{ blob, w, h, page, box:[왼,위,오른,아래](0~1) }], docText, pdfText }
 *  pdfText: PDF 에 글자로 들어 있는 글(스캔 PDF 면 빈칸). 서버가 웹페이지 글이 원문과 같은지 맞춰 볼 때만 쓴다.
 * 사진을 못 뽑아도(오류) 빈 목록으로 돌려준다 — 올리기는 계속된다.
 */
(function () {
  var PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  var MAMMOTH = 'https://cdn.jsdelivr.net/npm/mammoth@1.13.1/mammoth.browser.min.js';
  var MAX_IMAGES = 24, MAX_PAGES = 40, MAX_EDGE = 1600, MIN_PX = 160, MAX_BYTES = 1400 * 1024;

  var loaded = {};
  function load(src) {
    if (!loaded[src]) loaded[src] = new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = function () { delete loaded[src]; rej(new Error('load')); }; document.head.appendChild(s); });
    return loaded[src];
  }
  function mul(m, n) { return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]; }
  function apply(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }

  /** 캔버스 → JPEG (너무 크면 줄인다) */
  function toJpeg(canvas) {
    var tries = [[MAX_EDGE, 0.82], [1200, 0.72], [900, 0.65]];
    function attempt(i) {
      if (i >= tries.length) return Promise.resolve(null);
      var c = canvas, scale = Math.min(1, tries[i][0] / Math.max(canvas.width, canvas.height));
      if (scale < 1) {
        c = document.createElement('canvas'); c.width = Math.round(canvas.width * scale); c.height = Math.round(canvas.height * scale);
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(canvas, 0, 0, c.width, c.height);
      }
      return new Promise(function (res) { c.toBlob(res, 'image/jpeg', tries[i][1]); }).then(function (blob) {
        return blob && blob.size <= MAX_BYTES ? { blob: blob, w: c.width, h: c.height } : attempt(i + 1);
      });
    }
    return attempt(0);
  }

  /** pdf.js 그림 객체 → 캔버스 */
  function objCanvas(obj) {
    var w = obj.width, h = obj.height;
    if (!w || !h) return null;
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    if (obj.bitmap) { ctx.drawImage(obj.bitmap, 0, 0); return c; }
    if (!obj.data) return null;
    var src = obj.data, id = ctx.createImageData(w, h), d = id.data, n = w * h, i, j;
    if (obj.kind === 3 || src.length === n * 4) { d.set(src.subarray ? src.subarray(0, n * 4) : src.slice(0, n * 4)); }
    else if (obj.kind === 2 || src.length === n * 3) { for (i = 0, j = 0; i < n; i++) { d[j++] = src[i * 3]; d[j++] = src[i * 3 + 1]; d[j++] = src[i * 3 + 2]; d[j++] = 255; } }
    else if (obj.kind === 1) { var row = (w + 7) >> 3; for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) { var bit = (src[y * row + (x >> 3)] >> (7 - (x & 7))) & 1, v = bit ? 255 : 0, k = (y * w + x) * 4; d[k] = d[k + 1] = d[k + 2] = v; d[k + 3] = 255; } }
    else return null;
    // 투명한 부분은 흰 바탕으로
    var tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h; tmp.getContext('2d').putImageData(id, 0, 0);
    ctx.drawImage(tmp, 0, 0);
    return c;
  }
  function getObj(page, id) {
    var store = id.indexOf('g_') === 0 ? page.commonObjs : page.objs;
    return new Promise(function (res) {
      var done = false, t = setTimeout(function () { done = true; res(null); }, 6000);
      try { store.get(id, function (o) { if (!done) { done = true; clearTimeout(t); res(o); } }); } catch (e) { clearTimeout(t); res(null); }
    });
  }

  function pdfImages(bytes, onStep) {
    return load(PDFJS + 'pdf.min.js').then(function () {
      var lib = window.pdfjsLib; lib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
      var OPS = lib.OPS;
      return lib.getDocument({ data: bytes, isEvalSupported: false }).promise.then(function (doc) {
        var out = [], seen = {}, texts = [], pages = Math.min(doc.numPages, MAX_PAGES), p = 0;
        function nextPage() {
          if (++p > pages) return Promise.resolve(out);
          if (onStep) onStep(p, pages);
          return doc.getPage(p).then(function (page) {
            var vp = page.getViewport({ scale: 1 });
            return page.getTextContent().then(function (tc) {
              texts.push(tc.items.map(function (it) { return (it.str || '') + (it.hasEOL ? '\n' : ' '); }).join(''));
            }).catch(function () {}).then(function () { return page.getOperatorList(); }).then(function (ops) {
              var ctm = [1, 0, 0, 1, 0, 0], stack = [], found = [];
              for (var i = 0; i < ops.fnArray.length; i++) {
                var fn = ops.fnArray[i], a = ops.argsArray[i];
                if (fn === OPS.save) stack.push(ctm);
                else if (fn === OPS.restore) ctm = stack.pop() || ctm;
                else if (fn === OPS.transform) ctm = mul(ctm, a);
                else if (fn === OPS.paintFormXObjectBegin) { stack.push(ctm); if (a && a[0] && a[0].length === 6) ctm = mul(ctm, a[0]); }
                else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() || ctm;
                else if (fn === OPS.paintImageXObject || fn === OPS.paintJpegXObject) {
                  var m = mul(vp.transform, ctm), pts = [apply(m, 0, 0), apply(m, 1, 0), apply(m, 0, 1), apply(m, 1, 1)];
                  var xs = pts.map(function (q) { return q[0]; }), ys = pts.map(function (q) { return q[1]; });
                  var l = Math.max(0, Math.min.apply(null, xs) / vp.width), t = Math.max(0, Math.min.apply(null, ys) / vp.height);
                  var r = Math.min(1, Math.max.apply(null, xs) / vp.width), b = Math.min(1, Math.max.apply(null, ys) / vp.height);
                  found.push({ id: a[0], box: [l, t, r, b] });
                }
              }
              var j = 0;
              function nextImg() {
                if (j >= found.length || out.length >= MAX_IMAGES) return Promise.resolve();
                var f = found[j++], area = Math.max(0, f.box[2] - f.box[0]) * Math.max(0, f.box[3] - f.box[1]);
                var key = f.id.indexOf('g_') === 0 ? f.id : p + ':' + f.id;
                if (seen[key] || area < 0.015 || area > 0.85) return nextImg();   // 작은 아이콘 · 쪽 전체 배경은 뺀다
                seen[key] = 1;
                return getObj(page, f.id).then(function (obj) {
                  if (!obj || obj.width < MIN_PX || obj.height < MIN_PX) return;
                  var ratio = obj.width / obj.height; if (ratio > 5 || ratio < 0.2) return;   // 띠 · 선 장식
                  var c = objCanvas(obj); if (!c) return;
                  return toJpeg(c).then(function (j2) { if (j2) out.push({ blob: j2.blob, w: j2.w, h: j2.h, page: p, box: f.box.map(function (v) { return Math.round(v * 1000) / 1000; }) }); });
                }).catch(function () {}).then(nextImg);
              }
              return nextImg();
            }).then(function () { page.cleanup(); });
          }).then(nextPage);
        }
        // 40쪽을 넘으면 글을 일부만 뽑게 되어 원문 비교가 틀어지므로 글을 넘기지 않는다(비교를 건너뜀)
        var partial = doc.numPages > MAX_PAGES;
        return nextPage().then(function (r) { doc.destroy(); return { images: r, text: partial ? '' : texts.join('\n\n') }; });
      });
    });
  }

  /** Word → { images, docText } */
  function docxRead(bytes) {
    return load(MAMMOTH).then(function () {
      var images = [], pending = [];
      var opts = {
        convertImage: window.mammoth.images.imgElement(function (image) {
          var n = pending.length + 1;
          var p = image.read('base64').then(function (b64) {
            return new Promise(function (res) {
              var im = new Image();
              im.onload = function () {
                if (im.naturalWidth < MIN_PX || im.naturalHeight < MIN_PX) return res(null);
                var c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
                var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0);
                toJpeg(c).then(res, function () { res(null); });
              };
              im.onerror = function () { res(null); };   // EMF · WMF 처럼 브라우저가 못 읽는 그림은 뺀다
              im.src = 'data:' + image.contentType + ';base64,' + b64;
            });
          });
          pending.push(p);
          return Promise.resolve({ src: 'nlimg:' + n });
        }),
      };
      return window.mammoth.convertToHtml({ arrayBuffer: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }, opts).then(function (res) {
        return Promise.all(pending).then(function (jpgs) {
          var map = {};   // mammoth 번호 → 실제 사진 번호(작은 그림 · 못 읽은 그림은 빠진다)
          jpgs.forEach(function (j, i) { if (j && images.length < MAX_IMAGES) { images.push({ blob: j.blob, w: j.w, h: j.h, page: 0, box: null }); map[i + 1] = images.length; } });
          var doc = new DOMParser().parseFromString('<body>' + res.value + '</body>', 'text/html');
          var parts = [];
          var text = function (el) { return (el.textContent || '').replace(/\s+/g, ' ').trim(); };
          var photos = function (el) { [].forEach.call(el.querySelectorAll('img'), function (im) { var k = map[+(String(im.getAttribute('src') || '').split(':')[1])]; if (k) parts.push('[[PHOTO ' + k + ']]'); }); };
          [].forEach.call(doc.body.children, function (el) {
            var tag = el.tagName.toLowerCase();
            photos(el);
            if (/^h[1-6]$/.test(tag)) { var t = text(el); if (t) parts.push((tag === 'h1' ? '# ' : '## ') + t); }
            else if (tag === 'ul' || tag === 'ol') { var items = [].map.call(el.querySelectorAll('li'), text).filter(Boolean); if (items.length) parts.push(items.map(function (x) { return '- ' + x; }).join('\n')); }
            else if (tag === 'table') { [].forEach.call(el.querySelectorAll('tr'), function (tr) { var t2 = [].map.call(tr.children, text).filter(Boolean).join(' · '); if (t2) parts.push(t2); }); }
            else { var t3 = text(el); if (t3) parts.push(t3); }
          });
          return { images: images, docText: parts.join('\n\n') };
        });
      });
    });
  }

  function extract(file, onStep) {
    return file.arrayBuffer().then(function (buf) {
      var bytes = new Uint8Array(buf);
      var isPdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
      if (isPdf) return pdfImages(bytes.slice(), onStep).catch(function () { return { images: [], text: '' }; }).then(function (r) { return { kind: 'pdf', images: r.images, docText: '', pdfText: r.text }; });
      if (/\.docx$/i.test(file.name)) return docxRead(bytes).then(function (r) { return { kind: 'docx', images: r.images, docText: r.docText }; });
      return { kind: '', images: [], docText: '' };
    });
  }

  window.WolkoNewsletterExtract = { extract: extract };
})();
