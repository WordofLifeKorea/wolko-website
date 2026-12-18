/**
 * Claude 가 만든 책 디자인 — 「디자인 만들기」로 나온 시안을 책자에 입힌다.
 *
 * 디자인 하나 = 색 네 가지(#rrggbb) + 정해진 낱말 고르기(표지 짜임·표지 바탕·제목 자리·제목 글꼴·본문 글꼴·장 머리·상자·모서리).
 * 표지 짜임은 2026-12-18 사용자 「표지가 2000년대 초반 디자인 같다」에 따라 그림 무늬(원·십자가·물결…)를 없애고,
 * 큰 제목·색 면·여백·큰 숫자 같은 요즘 출판 표지 짜임 다섯으로 바꿨다. 예전 낱말로 저장된 디자인은 가까운 새 짜임으로 옮긴다(OLD_LAYOUT).
 * 책자에 들어가는 것은 걸러 낸 색과 아래 CHOICES 의 낱말뿐이다. 임의 CSS·글자·스크립트는 받지 않는다.
 * 새 책 작업 지시문(2026-12-17, 사용자 지정)을 따라 바탕은 크림 #F8F4EC 로 고정하고, 본문은 Pretendard(고딕) 하나,
 * 상자는 카드처럼 보이는 테두리 상자 없이 옅은 색 면(fill) 또는 위아래 선(rule)만 쓴다. 예전에 저장된 디자인도 거를 때 이렇게 바뀐다.
 * 서버(functions/lib/sourcebookDesigns.js)도 같은 규칙으로 걸러 저장하지만, 책 글은 포탈 계정 누구나 고칠 수 있으니
 * 찍기 전에 여기서 다시 거른다. 메인 프로세스(require)와 화면(<script>, window.WolkoDesigns)이 같이 쓴다.
 *
 * 책에는 booklet.theme = 'd-<디자인 id>', booklet.design = 디자인 값 사본으로 저장한다 (디자인을 지워도 책 모양은 그대로).
 */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.WolkoDesigns = m;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CHOICES = {
    layout: ['poster', 'block', 'column', 'quiet', 'numeral'],
    tone: ['color', 'paper'],
    align: ['top', 'bottom'],
    title: ['serif', 'sans', 'sans-light'],
    body: ['sans'],
    heading: ['band', 'rule', 'number', 'tab'],
    box: ['fill', 'rule'],
    corner: ['round', 'square'],
  };
  /** 화면에 보일 이름 (고르는 창·설명) */
  const LABELS = {
    layout: { poster: '큰 제목 표지', block: '색 면 표지', column: '세로 기둥 표지', quiet: '여백 표지', numeral: '큰 숫자 표지' },
    tone: { color: '주색 바탕', paper: '크림 바탕' },
    title: { serif: '명조 제목', sans: '굵은 고딕 제목', 'sans-light': '가는 고딕 제목' },
    heading: { band: '색 띠 장 머리', rule: '굵은 선 장 머리', number: '큰 번호 장 머리', tab: '이름표 장 머리' },
  };
  /** 새 책 바탕(쪽 바탕·밝은 표지) — 작업 지시문의 오프화이트 크림. 디자인마다 바꾸지 않는다 */
  const PAPER = '#f8f4ec';
  const DEFAULT = {
    name: '새 디자인', mood: '',
    colors: { main: '#1e5aa8', accent: '#f5b83d', paper: PAPER, ink: '#1b2633' },
    cover: { layout: 'poster', tone: 'color', align: 'bottom' },
    type: { title: 'sans', body: 'sans' },
    heading: 'band', box: 'fill', corner: 'round',
  };
  const ID_RE = /^[a-z0-9-]{1,40}$/;
  /** 표지 그림 설명 최대 글자 수, 그림 그린 때 꼴 (서버 sourcebookDesigns.js 와 같다) */
  const ART_MAX = 700;
  const ISO_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
  /** 표지 그림 주소 — 메인 프로세스가 받아 둔 파일(file:)이나 JPEG data: 만 */
  const PHOTO_RE = /^(file:\/\/\/[^"'<>\s\\]+|data:image\/jpeg;base64,[a-z0-9+/=]+)$/i;
  const HEX_RE = /^#[0-9a-f]{6}$/;
  const THEME_PREFIX = 'd-';
  /** 예전(0.2.18 까지) 표지 짜임 → 새 짜임과 바탕. 예전 무늬(motif)는 버린다 */
  const OLD_LAYOUT = {
    solid: ['poster', 'color'], light: ['quiet', 'paper'], split: ['block', 'color'], frame: ['quiet', 'paper'], band: ['block', 'paper'],
  };

  // ── 색 ────────────────────────────────────────────────
  const hex = (v) => {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    if (HEX_RE.test(s)) return s;
    const m = s.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/);
    return m ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}` : null;
  };
  const rgb = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const toHex = (c) => `#${c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
  /** a 를 b 쪽으로 t 만큼 (0 이면 a, 1 이면 b) */
  const mix = (a, b, t) => { const x = rgb(a); const y = rgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
  const lum = (h) => {
    const [r, g, b] = rgb(h).map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  /** ok(색) 이 참이 될 때까지 검은색(또는 흰색) 쪽으로 조금씩 옮긴다 */
  function push(color, toward, ok) {
    let c = color;
    for (let i = 0; i < 24 && !ok(c); i++) c = mix(c, toward, 0.12);
    return ok(c) ? c : toward;
  }

  /**
   * 인쇄해서 읽을 수 있게 색을 고친다.
   *   바탕(paper)은 크림(PAPER)으로 고정, 주색(main)은 흰 글자와 바탕 위 글자로 읽히게, 글자색(ink)은 바탕·흰 종이 위에서 또렷하게.
   *   강조색(accent)은 장식이라 그대로 두고, 주색 위에 글자로 쓸 때만 따로(accentOnMain) 정한다.
   */
  function fixColors(colors) {
    const c = Object.assign({}, DEFAULT.colors);
    for (const k of Object.keys(c)) { const h = hex(colors && colors[k]); if (h) c[k] = h; }
    c.paper = PAPER;
    c.main = push(c.main, '#000000', (x) => contrast(x, '#ffffff') >= 4.6 && contrast(x, c.paper) >= 4.2);
    c.ink = push(c.ink, '#000000', (x) => contrast(x, '#ffffff') >= 11 && contrast(x, c.paper) >= 9);
    return c;
  }

  // ── 값 거르기 ─────────────────────────────────────────
  const pick = (v, list, def) => (list.includes(v) ? v : def);
  // 이름·설명은 화면에 글자로만 보인다(찍을 때 이스케이프). 제어 문자와 꺾쇠는 미리 뺀다
  const text = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

  /** 표지 낱말 — 예전 짜임 이름이면 새 짜임으로, 예전 가운데 자리(center)는 아래로 */
  function coverOf(cover) {
    const old = Object.prototype.hasOwnProperty.call(OLD_LAYOUT, cover.layout) ? OLD_LAYOUT[cover.layout] : null;
    return {
      layout: old ? old[0] : pick(cover.layout, CHOICES.layout, DEFAULT.cover.layout),
      tone: pick(cover.tone, CHOICES.tone, old ? old[1] : DEFAULT.cover.tone),
      align: pick(cover.align, CHOICES.align, cover.align === 'center' && old && old[0] === 'quiet' ? 'top' : DEFAULT.cover.align),
    };
  }

  /** 들어온 디자인을 안전한 모양으로. 객체가 아니면 null */
  function normalizeDesign(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    const cover = input.cover && typeof input.cover === 'object' ? input.cover : {};
    const type = input.type && typeof input.type === 'object' ? input.type : {};
    const out = {
      name: text(input.name, 24) || DEFAULT.name,
      mood: text(input.mood, 120),
      colors: fixColors(input.colors),
      cover: coverOf(cover),
      type: { title: pick(type.title, CHOICES.title, DEFAULT.type.title), body: DEFAULT.type.body },
      heading: pick(input.heading, CHOICES.heading, DEFAULT.heading),
      // 예전 테두리 상자(outline)는 카드처럼 보여 위아래 선(rule)으로 바꾼다
      box: input.box === 'outline' ? 'rule' : pick(input.box, CHOICES.box, DEFAULT.box),
      corner: pick(input.corner, CHOICES.corner, DEFAULT.corner),
    };
    // 표지 그림 (서버가 Gemini 로 그린다). art = 그림 설명, artAt = 그림을 다 그린 때. 그림 자체는 메인 프로세스가 받아 둔다
    const art = text(input.art, ART_MAX);
    if (art) out.art = art;
    if (typeof input.artAt === 'string' && ISO_RE.test(input.artAt)) out.artAt = input.artAt;
    if (typeof input.id === 'string' && ID_RE.test(input.id)) out.id = input.id;
    return out;
  }

  const themeKey = (id) => `${THEME_PREFIX}${id}`;
  const isDesignTheme = (theme) => typeof theme === 'string' && theme.startsWith(THEME_PREFIX) && ID_RE.test(theme.slice(THEME_PREFIX.length));

  /** 책(booklet)에 고른 디자인이 있으면 걸러 낸 값, 없으면 null (기본 테마를 쓴다) */
  function bookDesign(booklet) {
    if (!booklet || !isDesignTheme(booklet.theme)) return null;
    return normalizeDesign(booklet.design);
  }

  // ── 책자에 입히기 ─────────────────────────────────────
  /** body(또는 표지)에 붙일 클래스. 모두 CHOICES 의 낱말이다 */
  function designClasses(d) {
    return ['ds', `ds-cover-${d.cover.layout}`, `ds-tone-${d.cover.tone}`, `ds-align-${d.cover.align}`, `ds-title-${d.type.title}`,
      `ds-body-${d.type.body}`, `ds-head-${d.heading}`, `ds-box-${d.box}`, `ds-corner-${d.corner}`].join(' ');
  }
  /**
   * CSS 변수 (두 판 책자 --c1~ · A5 책자 --deep~ 를 함께). 값은 모두 #rrggbb
   *   --ds-paper 는 크림 바탕(밝은 표지), --c3·--soft 는 크림 쪽 위에서도 보이게 주색을 조금 섞은 상자 바탕
   */
  function designVars(d) {
    const c = d.colors;
    const onMain = contrast(c.accent, c.main) >= 3 ? c.accent : '#ffffff';
    const accentInk = contrast(c.accent, '#ffffff') >= 3 ? c.accent : c.main;
    const tint = mix(c.paper, c.main, 0.09); // 두 판 책자의 기본 테마도 같은 값을 쓴다 (editionBooklet.js BOX_TINT)
    return {
      '--c1': c.main, '--c2': c.accent, '--c3': tint, '--ink': c.ink, '--c2t': onMain, '--ds-paper': c.paper,
      '--ds-block': mix(c.paper, c.main, 0.16), '--ds-warm': mix(c.paper, c.accent, 0.32),
      '--ds-line': mix(c.paper, c.main, 0.45), '--ds-soft-line': mix(c.paper, c.main, 0.2),
      '--deep': c.main, '--soft': tint, '--line': mix(c.paper, c.main, 0.22), '--muted': mix(c.ink, '#ffffff', 0.38), '--accent': accentInk,
    };
  }
  const varsText = (d) => Object.entries(designVars(d)).map(([k, v]) => `${k}:${v}`).join(';');
  /** <style> 안에 넣을 한 줄 */
  const designRootCss = (d) => `:root{${varsText(d)}}`;
  /**
   * 표지 그림 자리 (design-covers.css 가 짜임에 따라 그린다). 큰 숫자 표지는 과·세션 수를 크게 찍는다 (없으면 숫자 대신 비움).
   * 다른 짜임에서는 숨는다. photo 는 표지 그림 주소 (없으면 그림 없이)
   */
  const coverArt = (count, photo) => {
    const n = Number.isInteger(count) && count > 0 && count < 1000 ? String(count) : '';
    // 표지 그림이 있으면 표지 전체에 깔고, 제목 쪽을 표지 바탕색으로 부드럽게 덮는다 (design-covers.css)
    const img = typeof photo === 'string' && PHOTO_RE.test(photo) ? `<img class="ds-photo" src="${photo}" alt=""><i class="ds-scrim" aria-hidden="true"></i>` : '';
    return `${img}<div class="ds-art" aria-hidden="true"><b class="ds-num">${n}</b></div>`;
  };
  /** 책장 표지·디자인 목록의 작은 표지에 붙일 { cls, style } */
  const miniCover = (d) => ({ cls: designClasses(d), style: varsText(d) });

  /**
   * 표지 제목이 길면 글자를 줄이는 클래스 (앞에 빈칸 포함). 큰 제목 짜임이 쪽 밖으로 밀리거나 꼬리말에 겹치지 않게.
   * 글자 수는 꺾쇠 태그·빈칸을 뺀 것
   */
  function titleFit(title) {
    const n = String(title == null ? '' : title).replace(/<[^>]*>/g, '').replace(/\s+/g, '').length;
    return n > 26 ? ' cv-xlong' : n > 14 ? ' cv-long' : '';
  }

  /** 한 줄 설명 (시안 카드 아래) */
  function describe(d) {
    return [LABELS.layout[d.cover.layout], LABELS.tone[d.cover.tone], LABELS.title[d.type.title], LABELS.heading[d.heading]].filter(Boolean).join(' · ');
  }

  return { CHOICES, LABELS, DEFAULT, PAPER, ID_RE, THEME_PREFIX, normalizeDesign, fixColors, contrast, mix, themeKey, isDesignTheme, bookDesign, designClasses, designVars, designRootCss, coverArt, titleFit, miniCover, describe };
}));
