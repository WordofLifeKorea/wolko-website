/**
 * 판 고르기: 판 이름을 묶음(앞말)과 대상(끝말)으로 나눈다. 「12과 교사용」→ 12과 / 교사용, 「소책자 인도자용」→ 소책자 / 인도자용.
 * 화면(<script>, window.WolkoEdGroups)·안드로이드 앱·시험(require)이 같이 쓴다.
 */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.WolkoEdGroups = m;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  /**
   * @param {string[]} labels 판 이름들 (book.json editions 의 label)
   * @returns {null|{key:string, items:{i:number, who:string}[]}[]} 나눌 수 없으면 null (한 줄로 그대로 보여 준다)
   */
  function edGroups(labels) {
    if (!Array.isArray(labels) || labels.length < 2) return null;
    const rows = new Map();
    for (let i = 0; i < labels.length; i++) {
      const m = String(labels[i] == null ? '' : labels[i]).trim().replace(/\s+/g, ' ').match(/^(.+) (\S+)$/);
      if (!m) return null; // 「교사용」처럼 한 낱말뿐인 판이 있으면 묶지 않는다
      if (!rows.has(m[1])) rows.set(m[1], []);
      rows.get(m[1]).push({ i, who: m[2] });
    }
    const out = [...rows].map(([key, items]) => ({ key, items }));
    // 어느 묶음도 둘 이상 판을 갖지 않으면 묶는 뜻이 없다
    return out.some(g => g.items.length > 1) ? out : null;
  }
  return { edGroups };
}));
