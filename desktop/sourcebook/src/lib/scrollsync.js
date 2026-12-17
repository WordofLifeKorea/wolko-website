/**
 * 완성본 편집 화면: 가운데 책자에서 지금 보이는 글이 원고의 어느 칸인지 (오른쪽 칸 하이라이트·따라 스크롤에 쓴다).
 * 화면(<script>, window.WolkoSync)과 시험(require)이 같이 쓴다. 비교 규칙은 manuscript.js 의 norm·shapes 와 같다.
 */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.WolkoSync = m;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** 비교용: 띄어쓰기·꾸밈표·빈칸 표기를 뺀다 (manuscript.js norm 과 같음) */
  const norm = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/[\s\u00a0\u200b{}「」『』“”‘’"'·•…_]+/g, '').replace(/[–—~]/g, '-').toLowerCase();
  const refText = (r) => `${r[0]} ${r[1]}:${String(r[2]).replace(/-/g, '–')}`;
  /** 칸 하나가 책에 찍히는 꼴들 (빈칸 문장은 정답을 넣은 꼴·뺀 꼴, 구절은 「장:절」「장 절」) */
  function shapes(f) {
    const out = [];
    const add = (text) => {
      const s = String(text == null ? '' : text);
      out.push(s);
      if (/\{[^}]*\}/.test(s)) out.push(s.replace(/\{[^}]*\}/g, ''));
    };
    const v = f && f.value;
    if (!f) return out;
    if (f.kind === 'text') add(v);
    else if (f.kind === 'texts') v.forEach(add);
    else if (f.kind === 'pairs') v.forEach(p => p.forEach(add));
    else if (f.kind === 'ref') { add(refText(v)); add(`${v[0]} ${v[1]}장 ${v[2]}절`); }
    else if (f.kind === 'refs') v.forEach(r => { add(refText(r)); add(`${r[0]} ${r[1]}장 ${r[2]}절`); });
    return out;
  }
  // 칸 글의 앞 토막으로 찾는다 (긴 글이 화면 위로 걸쳐 있어도 그 글이 든 문단 전체를 보이는 글로 친다). 너무 짧은 글은 아무 데나 걸려 뺀다
  const KEY = 16;
  const MIN = 5;
  /**
   * fields: 그 과의 칸들 [{kind, value}], text: 지금 보이는 글. 보이는 칸의 차례(fi)를 화면 위에서부터 순서대로
   */
  function visible(fields, text) {
    const t = norm(text);
    const at = new Map();
    if (!t) return [];
    (fields || []).forEach((f, fi) => {
      for (const s of shapes(f)) {
        const b = norm(s);
        if (b.length < MIN) continue;
        const p = t.indexOf(b.slice(0, KEY));
        if (p >= 0 && (!at.has(fi) || p < at.get(fi))) at.set(fi, p);
      }
    });
    return [...at].sort((a, b) => a[1] - b[1] || a[0] - b[0]).map(x => x[0]);
  }
  return { norm, shapes, visible };
}));
