/**
 * 완성본에 「디자인 만들기」 디자인 입히기 — 색만 바꾼다.
 *
 * 완성본은 NAS 원고 폴더의 원래 틀(build.py — 12과는 core.py, 모빌라이즈는 base_ms.css·mobcore.py)이 짠 책자다.
 * 틀마다 쪽 짜임·글꼴이 다르니 그것은 그대로 두고, 틀이 쓴 색을 색 계열별로 디자인 색에 맞춘다.
 *   주색 계열(틀의 가장 짙은 브랜드 색, 월코 틀은 청록)  → 디자인 main (옅은 칸·짙은 글자는 같은 비율로)
 *   강조색 계열(그다음 브랜드 색, 월코 틀은 금색)        → 디자인 accent
 *   본문 글자처럼 아주 짙은 무채색                         → 디자인 ink
 *   크림 바탕·선 같은 따뜻한 무채색, 흰색·검은색           → 그대로 (디자인 바탕도 크림이다)
 * 색이 연한 것(선·옅은 칸·흐린 글자)은 밝기를 그대로 두고 빛깔만 바꿔서 글자와 바탕의 대비가 틀과 같게 남는다.
 *
 * 바꾸는 곳: <style> 의 선언 값, style="" , 그림 속성(fill·stroke·stop-color …), data:image/svg+xml 그림.
 * 글(본문 글자)·스크립트·선택자(#id)·url(#id) 참조·PNG 그림은 건드리지 않는다. 쪽 나누기에 쓰는 길이도 그대로라 쪽은 바뀌지 않는다.
 *
 * 책에는 다른 책과 똑같이 booklet.theme = 'd-<id>', booklet.design 으로 저장한다(lib/designs.js).
 * 메인 프로세스(require)는 짠 HTML 에, 화면(<script>, window.WolkoFinDesign)은 시안 미리보기에 같이 쓴다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./designs'));
  else root.WolkoFinDesign = factory(root.WolkoDesigns);
}(typeof self !== 'undefined' ? self : this, function (D) {
  'use strict';

  // ── 색 다루기 ─────────────────────────────────────────
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  function hexRgb(hex) {
    let h = hex.toLowerCase();
    if (h.length <= 4) h = h.split('').map(c => c + c).join('');
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? h.slice(6, 8) : '' };
  }
  const hex2 = (n) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0');
  function rgbHsl({ r, g, b }) {
    const R = r / 255, G = g / 255, B = b / 255;
    const max = Math.max(R, G, B), min = Math.min(R, G, B);
    const l = (max + min) / 2, c = max - min;
    let h = 0;
    if (c) {
      if (max === R) h = ((G - B) / c) % 6;
      else if (max === G) h = (B - R) / c + 2;
      else h = (R - G) / c + 4;
      h *= 60; if (h < 0) h += 360;
    }
    const s = c ? c / (1 - Math.abs(2 * l - 1)) : 0;
    return { h, s: clamp(s), l, c };
  }
  function hslRgb({ h, s, l }) {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const hp = (((h % 360) + 360) % 360) / 60;
    const x = c * (1 - Math.abs((hp % 2) - 1));
    const [r1, g1, b1] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
    const m = l - c / 2;
    return { r: (r1 + m) * 255, g: (g1 + m) * 255, b: (b1 + m) * 255 };
  }
  const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
  /** 크림 바탕·선 같은 따뜻한 무채색 (빛깔이 노랑~주황 쪽이고 아주 옅은 것) */
  const warmNeutral = (x) => x.c < 0.115 && x.l > 0.3 && x.h >= 15 && x.h <= 65;

  // 색 낱말: #rgb #rgba #rrggbb #rrggbbaa (data URL 안에서는 %23…), rgb()/rgba(). url(#id) 참조는 빼고
  const COLOR_RE = /(?<!url\()(#|%23)([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![0-9a-zA-Z_-])|\brgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*(?:[,/]\s*([\d.]+%?)\s*)?\)/g;
  function eachColor(text, fn) {
    return String(text).replace(COLOR_RE, (m, pre, hex, r, g, b, a) => {
      const rgb = hex ? hexRgb(hex) : { r: +r, g: +g, b: +b, a: a == null ? null : a };
      if (rgb.r > 255 || rgb.g > 255 || rgb.b > 255) return m;
      const out = fn(rgb, m);
      if (!out) return m;
      if (hex) return `${pre}${hex2(out.r)}${hex2(out.g)}${hex2(out.b)}${rgb.a}`;
      return rgb.a == null ? `rgb(${Math.round(out.r)},${Math.round(out.g)},${Math.round(out.b)})` : `rgba(${Math.round(out.r)},${Math.round(out.g)},${Math.round(out.b)},${rgb.a})`;
    });
  }

  // ── HTML·CSS 에서 색이 있는 곳만 고르기 ───────────────────
  /** CSS 를 선택자·@규칙 머리와 선언으로 나눠 선언 값에만 fn 을 건다 (문자열·url()·주석은 통째로 넘긴다) */
  function mapCss(css, fn) {
    const s = String(css);
    let out = '', seg = '', i = 0;
    const flush = (end) => {
      if (end === '{') out += seg; // 선택자 · @media 머리
      else {
        const k = seg.indexOf(':');
        out += k < 0 || /^\s*@/.test(seg) ? seg : seg.slice(0, k + 1) + mapValue(seg.slice(k + 1), fn);
      }
      seg = '';
    };
    while (i < s.length) {
      const ch = s[i];
      if (ch === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i + 2); const j = e < 0 ? s.length : e + 2; seg += s.slice(i, j); i = j; continue; }
      if (ch === '"' || ch === "'") {
        let j = i + 1;
        while (j < s.length && s[j] !== ch) j += s[j] === '\\' ? 2 : 1;
        seg += s.slice(i, j + 1); i = j + 1; continue;
      }
      if ((ch === 'u' || ch === 'U') && /^url\(/i.test(s.slice(i, i + 4))) {
        let j = i + 4, q = '';
        while (j < s.length && /\s/.test(s[j])) j++;
        if (s[j] === '"' || s[j] === "'") { q = s[j]; j++; while (j < s.length && s[j] !== q) j += s[j] === '\\' ? 2 : 1; j++; }
        const e = s.indexOf(')', j);
        const k = e < 0 ? s.length : e + 1;
        seg += s.slice(i, k); i = k; continue;
      }
      if (ch === '{' || ch === '}' || ch === ';') { flush(ch); out += ch; i++; continue; }
      seg += ch; i++;
    }
    if (seg) flush('');
    return out;
  }
  /**
   * CSS 선언 값 하나: 문자열("…")·주석은 그대로, url() 은 data:image/svg+xml 그림만 속을 칠하고, 나머지 글에 fn
   * (content:"#fade" 같은 글자, url(#id) 참조, PNG 주소는 건드리지 않는다)
   */
  function mapValue(v, fn) {
    const s = String(v);
    let out = '', plain = '', i = 0;
    const take = () => { if (plain) { out += fn(plain); plain = ''; } };
    while (i < s.length) {
      const ch = s[i];
      if (ch === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i + 2); const j = e < 0 ? s.length : e + 2; take(); out += s.slice(i, j); i = j; continue; }
      if (ch === '"' || ch === "'") {
        let j = i + 1;
        while (j < s.length && s[j] !== ch) j += s[j] === '\\' ? 2 : 1;
        take(); out += s.slice(i, j + 1); i = j + 1; continue;
      }
      if ((ch === 'u' || ch === 'U') && /^url\(/i.test(s.slice(i, i + 4))) {
        let a = i + 4;
        while (a < s.length && /\s/.test(s[a])) a++;
        const q = s[a] === '"' || s[a] === "'" ? s[a] : '';
        take();
        if (q) {
          let c = a + 1; // 닫는 따옴표
          while (c < s.length && s[c] !== q) c += s[c] === '\\' ? 2 : 1;
          const e = c < s.length ? s.indexOf(')', c) : -1;
          const k = e < 0 ? s.length : e + 1;
          out += c < s.length ? s.slice(i, a + 1) + mapDataUrl(s.slice(a + 1, c), fn) + s.slice(c, k) : s.slice(i, k);
          i = k; continue;
        }
        const e = s.indexOf(')', a);
        const k = e < 0 ? s.length : e + 1;
        const url = s.slice(a, e < 0 ? s.length : e).trimEnd();
        out += s.slice(i, a) + mapDataUrl(url, fn) + s.slice(a + url.length, k);
        i = k; continue;
      }
      plain += ch; i++;
    }
    take();
    return out;
  }
  /** 다시 감쌀 때 그대로 둘 글자: 원래 그림 주소에 날것으로 있던 글자만 (따옴표·괄호가 주소를 끊지 않게) */
  function reEncode(text, payload) {
    const raw = new Set(String(payload).replace(/%[0-9a-fA-F]{2}/g, ''));
    let out = '';
    for (const ch of text) {
      if (/[A-Za-z0-9\-_.~]/.test(ch) || (ch !== '%' && raw.has(ch))) out += ch;
      else out += encodeURIComponent(ch).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    }
    return out;
  }
  /**
   * data:image/svg+xml 그림 주소: 속을 풀어 SVG 로 칠하고(href="#id"·url(#id) 는 그대로), 바뀐 게 있을 때만 다시 감싼다.
   * base64 그림·풀 수 없는 주소·다른 주소는 그대로
   */
  const dataMemo = new WeakMap(); // fn → (주소 → 칠한 주소): 같은 그림을 여러 번 쓴 책은 한 번만 칠한다
  function mapDataUrl(url, fn) {
    const m = /^(\s*data:image\/svg\+xml(?:;[^,;]*)*,)([\s\S]*)$/i.exec(url);
    if (!m || /;base64,$/i.test(m[1])) return url;
    let memo = dataMemo.get(fn);
    if (!memo) dataMemo.set(fn, (memo = new Map()));
    if (memo.has(url)) return memo.get(url);
    let text, out = url;
    try { text = decodeURIComponent(m[2]); } catch { text = null; }
    if (text != null) {
      const done = mapMarkup(text, fn);
      if (done !== text) out = m[1] + reEncode(done, m[2]);
    }
    memo.set(url, out);
    return out;
  }
  /** 속성 값의 문자 참조(&quot; &lt; &#39; …)를 풀고, 바꾼 값을 다시 그 따옴표에 맞게 감싼다 (짠 뒤 화면의 HTML 은 이렇게 적힌다) */
  const NAMED = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&', nbsp: '\u00a0' };
  const deEnt = (v) => v.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(quot|apos|lt|gt|amp|nbsp));/gi, (m, d, x, n) => {
    if (n) return NAMED[n.toLowerCase()];
    const c = d ? +d : parseInt(x, 16);
    return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : m;
  });
  const enEnt = (v, q) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(q === "'" ? /'/g : q === '"' ? /"/g : /["']/g, (c) => (c === '"' ? '&quot;' : '&#39;'));
  /** 바깥 .svg 그림을 넣는 주소 (따옴표·괄호도 %.. 로 — 어떤 따옴표 안에 넣어도 끊기지 않게) */
  const svgDataUrl = (text) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
  const PAINT_ATTRS = /^(fill|stroke|stop-color|flood-color|lighting-color|color|bgcolor)$/i;
  /** 태그 하나의 속성: style="", 그림 색 속성, data:image/svg+xml 그림 (svgSrc 로 바깥 .svg 그림도 바꿔 넣는다) */
  function mapTag(tag, fn, svgSrc) {
    const isImg = /^<\s*img\b/i.test(tag);
    return tag.replace(/(\s)([^\s"'<>\/=]+)(\s*=\s*)("[^"]*"|'[^']*'|[^\s"'<>`]+)/g, (m, sp, name, eq, val) => {
      const q = val[0] === '"' || val[0] === "'" ? val[0] : '';
      const raw = q ? val.slice(1, -1) : val;
      const v = deEnt(raw);
      // 모르는 이름 참조(&middot; 같은 것)가 남으면 다시 감쌀 때 &amp;middot; 이 되니 그 값은 건드리지 않는다
      if (/&[A-Za-z][\w]*;/.test(v.replace(/&(?:quot|apos|lt|gt|amp|nbsp);/gi, ''))) return m;
      let out = v;
      if (/^style$/i.test(name)) out = mapCss(v, fn);
      else if (PAINT_ATTRS.test(name)) out = mapValue(v, fn);
      else if (/^(src|href|xlink:href)$/i.test(name)) {
        if (/^\s*data:image\/svg\+xml/i.test(v)) out = mapDataUrl(v, fn);
        else if (svgSrc && isImg && /\.svg(?:[?#].*)?$/i.test(v)) {
          const text = svgSrc(v);
          // 원래 색 그대로 넣은 주소를 같은 길로 칠한다 — 넣어 둔 뒤에 칠한 것(화면 미리보기)과 글자 하나 같게
          if (text) out = mapDataUrl(svgDataUrl(text), fn);
        }
      }
      if (out === v) return m;
      // 따옴표 없던 값을 바꾸면 "…" 로 감싼다 (넣은 그림 주소의 charset=… 처럼 따옴표 없이는 못 쓰는 글자가 생긴다)
      return q && v === raw ? `${sp}${name}${eq}${q}${out}${q}` : `${sp}${name}${eq}"${enEnt(out, '"')}"`;
    });
  }
  /** 태그 하나의 끝(>) — 따옴표 안의 > 는 건너뛴다 (속성 값 안의 data: 그림 <svg>…</svg>) */
  function tagEnd(s, i) {
    let j = i + 1;
    while (j < s.length) {
      const ch = s[j];
      if (ch === '>') return j;
      if (ch === '=') {
        let k = j + 1;
        while (k < s.length && /\s/.test(s[k])) k++;
        if (s[k] === '"' || s[k] === "'") { const e = s.indexOf(s[k], k + 1); if (e < 0) return -1; j = e + 1; continue; }
      }
      j++;
    }
    return -1;
  }
  /** 글 사이의 태그들에만 mapTag */
  function mapTags(s, fn, svgSrc) {
    let out = '', i = 0;
    for (;;) {
      const lt = s.indexOf('<', i);
      if (lt < 0 || lt + 1 >= s.length) break;
      if (!/[A-Za-z]/.test(s[lt + 1])) { out += s.slice(i, lt + 1); i = lt + 1; continue; }
      const gt = tagEnd(s, lt);
      if (gt < 0) break;
      out += s.slice(i, lt) + mapTag(s.slice(lt, gt + 1), fn, svgSrc);
      i = gt + 1;
    }
    return out + s.slice(i);
  }
  /** HTML·SVG 글 전체: <style> 은 CSS 로, 태그는 속성만, <script>·글은 그대로 */
  function mapMarkup(html, fn, svgSrc) {
    const s = String(html);
    let out = '', i = 0;
    const RAW = /<(style|script)\b[^>]*>/gi;
    const CLOSE = { style: /<\/style/gi, script: /<\/script/gi };
    while (i < s.length) {
      RAW.lastIndex = i;
      const m = RAW.exec(s);
      const end = m ? m.index : s.length;
      out += mapTags(s.slice(i, end), fn, svgSrc);
      if (!m) break;
      const cl = CLOSE[m[1].toLowerCase()];
      cl.lastIndex = m.index + m[0].length;
      const c = cl.exec(s);
      const stop = c ? c.index : s.length;
      const open = mapTag(m[0], fn, svgSrc);
      out += open + (m[1].toLowerCase() === 'style' ? mapCss(s.slice(m.index + m[0].length, stop), fn) : s.slice(m.index + m[0].length, stop));
      i = stop;
    }
    return out;
  }

  // ── 틀의 색 찾기 ─────────────────────────────────────────
  const MAIN_VARS = ['--main', '--primary', '--brand', '--teal', '--navy', '--c1'];
  const ACCENT_VARS = ['--accent', '--gold', '--point', '--c2'];
  const INK_VARS = ['--ink', '--text', '--fg'];
  /** 이 HTML 의 틀이 쓴 색들 → { main, accent, ink } (각각 rgb 또는 null) */
  function templatePalette(html) {
    const count = new Map();
    const vars = {};
    mapMarkup(html, (v) => eachColor(v, (rgb) => { const k = `${hex2(rgb.r)}${hex2(rgb.g)}${hex2(rgb.b)}`; count.set(k, (count.get(k) || 0) + 1); return null; }));
    // 이름 있는 색 (:root{--teal:#0F4C5C …}) — 앞의 것이 기본, 뒤에서 다시 정하면 그것
    String(html).replace(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})\b/g, (m, n, v) => { vars[n.toLowerCase()] = hexRgb(v.slice(1)); return m; });
    return paletteFromCounts(count, vars);
  }
  /**
   * 쓴 색과 쓴 횟수(Map '#' 없는 rrggbb → 횟수)로 틀의 색 찾기 — HTML 틀(templatePalette)과 PDF(lib/pdfrecolor.js)가 같이 쓴다
   * @param {Map<string, number>} count
   * @param {object} [vars] 이름 있는 색 { '--teal': rgb }
   * @param {{ tintedInk?: boolean }} [opts] tintedInk: 글자색 후보에서 순수 무채색(검정·회색)은 뺀다 —
   *   PDF 는 --ink 이름이 없고 가장 많이 쓴 짙은 색이 흔히 순검정인데, 그것을 글자색으로 잡으면 빛깔 있는 짙은 글자가 옅어진다
   */
  function paletteFromCounts(count, vars = {}, opts = {}) {
    const pick = (names) => { for (const n of names) if (vars[n]) return vars[n]; return null; };
    const colors = [...count].map(([k, n]) => ({ rgb: hexRgb(k), n, ...rgbHsl(hexRgb(k)) }));
    let main = pick(MAIN_VARS), accent = pick(ACCENT_VARS);
    let ink = pick(INK_VARS);
    if (!main || !accent) {
      // 브랜드 색: 빛깔이 뚜렷한 색을 빛깔끼리 묶어, 많이 쓴 두 묶음 중 짙은 쪽이 주색
      const strong = colors.filter(x => x.c >= 0.25 && x.l > 0.08 && x.l < 0.9);
      const groups = [];
      for (const x of strong.sort((a, b) => b.n - a.n)) {
        const g = groups.find(gr => hueDist(gr.h, x.h) <= 40);
        if (g) { g.list.push(x); g.n += x.n; } else groups.push({ h: x.h, n: x.n, list: [x] });
      }
      groups.sort((a, b) => b.n - a.n);
      const top = groups.slice(0, 2);
      const lum = (g) => g.list.reduce((t, x) => t + x.l * x.n, 0) / g.n;
      top.sort((a, b) => lum(a) - lum(b));
      const darkest = (g) => g.list.reduce((a, b) => (b.l < a.l ? b : a)).rgb;
      const vivid = (g) => g.list.reduce((a, b) => (b.c > a.c ? b : a)).rgb;
      if (!main && top[0]) main = darkest(top[0]);
      if (!accent && top[1]) accent = vivid(top[1]);
    }
    if (!ink) {
      const dark = colors.filter(x => x.l < 0.25 && x.c < 0.15 && !(opts.tintedInk && x.c < 0.02)).sort((a, b) => b.n - a.n);
      if (dark[0]) ink = dark[0].rgb;
    }
    return { main, accent, ink };
  }

  /**
   * 틀 색 → 디자인 색으로 바꾸는 함수. 같은 계열 안의 차이(더 옅은 칸, 더 짙은 글자)는 같은 비율로 옮긴다
   * @returns {(rgb) => rgb|null}  null 이면 그대로 둔다
   */
  function mapper(palette, design) {
    const d = D.normalizeDesign(design);
    if (!d) return () => null;
    const fam = [];
    const add = (from, to, kind) => { if (from && to) fam.push({ kind, a: rgbHsl(from), t: rgbHsl(hexRgb(to.slice(1))) }); };
    add(palette.main, d.colors.main, 'main');
    add(palette.accent, d.colors.accent, 'accent');
    const ink = palette.ink ? { a: rgbHsl(palette.ink), t: rgbHsl(hexRgb(d.colors.ink.slice(1))) } : null;
    const memo = new Map();
    const moveL = (l, a, t) => (l <= a ? (a ? t * (l / a) : t) : t + (1 - t) * ((l - a) / (1 - a || 1)));
    return (rgb) => {
      const key = `${rgb.r},${rgb.g},${rgb.b}`;
      if (memo.has(key)) return memo.get(key);
      const x = rgbHsl(rgb);
      let out = null;
      if (x.c < 0.02 || warmNeutral(x)) out = null; // 흰색·검은색·회색·크림 바탕과 선
      else if (ink && x.l < 0.25 && x.c < 0.15) out = hslRgb({ h: ink.t.h, s: clamp(ink.a.s ? x.s * (ink.t.s / ink.a.s) : ink.t.s), l: moveL(x.l, ink.a.l, ink.t.l) });
      else {
        let best = null;
        for (const f of fam) { const dd = hueDist(x.h, f.a.h); if (dd <= 50 && (!best || dd < best.dd)) best = { f, dd }; }
        if (best) {
          const { a, t } = best.f;
          const h = t.h + (x.h - a.h);
          const s = clamp(a.s ? x.s * (t.s / a.s) : t.s);
          // 연한 색(선·옅은 칸·흐린 글자)은 밝기를 그대로 — 대비가 틀과 같게. 짙은 브랜드 색은 디자인 색 밝기에 맞춘다
          const l = x.c < 0.12 ? x.l : moveL(x.l, a.l, t.l);
          out = hslRgb({ h, s, l: clamp(l) });
        }
      }
      memo.set(key, out);
      return out;
    };
  }

  /**
   * 원래 틀로 짠 완성본 HTML 에 디자인 색을 입힌다. 디자인이 없거나 틀에서 브랜드 색을 못 찾으면 그대로 돌려준다
   * @param {string} html
   * @param {object} design  booklet.design (걸러 쓴다)
   * @param {{ svg?: (src: string) => string|null, palette?: object }} [opts]
   *   svg: <img src="….svg"> 그림 글을 읽어 주는 함수 (메인 프로세스) · palette: 미리 찾은 틀의 색 (쪽 몇 장만 바꿀 때 책 전체에서 찾은 것)
   */
  function recolorHtml(html, design, opts = {}) {
    if (!design || !D.normalizeDesign(design)) return String(html);
    // 바깥 .svg 그림을 먼저 원래 색으로 넣고 나서 색을 찾고 칠한다 — 화면 미리보기(넣어 둔 HTML 에 칠함)와 같은 결과
    const src = opts.svg ? mapMarkup(html, (v) => v, opts.svg) : String(html);
    const palette = opts.palette || templatePalette(src);
    if (!palette.main && !palette.accent) return src;
    const map = mapper(palette, design);
    return mapMarkup(src, (v) => eachColor(v, map));
  }

  return { recolorHtml, templatePalette, paletteFromCounts, mapper, mapCss, mapMarkup, eachColor, rgbHsl, hslRgb, hexRgb };
}));
