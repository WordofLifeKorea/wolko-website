/**
 * 책장 순서 (사용자 2026-12-20: 「트레이닝 순서대로 첫 번째부터 정리」). NAS book.json 의 "order"(1, 2, 3…)가 훈련 순서이고,
 * 숫자가 없는 책(교사 교육 자료 등)은 그 뒤에 제목 순. 화면(<script>, window.WolkoOrder)·안드로이드 앱·시험(require)이 같이 쓴다.
 */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.WolkoOrder = m;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const rank = (b) => (b && Number.isInteger(b.order) && b.order > 0 ? b.order : Infinity);
  const name = (b) => String((b && (b.bookTitle || b.title)) || '');
  /** 두 책: 훈련 순서 → 제목 */
  function byOrder(a, b) {
    const d = rank(a) - rank(b);
    return d && !Number.isNaN(d) ? d : name(a).localeCompare(name(b), 'ko');
  }
  /** 묶음 하나의 순서 = 그 안에서 가장 앞선 책 */
  const groupRank = (list) => Math.min(...list.map(rank));
  return { byOrder, rank, groupRank };
}));
