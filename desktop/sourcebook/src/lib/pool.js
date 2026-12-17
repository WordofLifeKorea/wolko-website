'use strict';
/**
 * 여러 일을 한꺼번에 limit 개까지만 돌린다 (번역 묶음 등 Claude 요청을 동시에 보내 빠르게).
 * 일은 들어온 순서대로 집어 가고, stop() 이 참이 되면 새 일은 더 집지 않는다 (돌던 일은 끝까지 기다린다).
 * fn 이 던지면 남은 일은 집지 않고, 돌던 일이 끝난 뒤 그 오류를 던진다.
 */
async function runPool(items, limit, fn, { stop = () => false } = {}) {
  let next = 0;
  let failed = null;
  const worker = async () => {
    while (!failed && !stop() && next < items.length) {
      const i = next++;
      try { await fn(items[i], i); } catch (e) { if (!failed) failed = e; }
    }
  };
  const n = Math.max(1, Math.min(Number(limit) || 1, items.length));
  await Promise.all(Array.from({ length: n }, worker));
  if (failed) throw failed;
}

/**
 * 여러 곳에서 함께 부르는 일을 모두 합쳐 limit 개까지만 돌게 하는 문지기 (판 여럿을 함께 엮어도 Claude 요청은 limit 개까지).
 * gate(fn) 은 자리가 날 때까지 기다렸다 fn 을 돌리고 그 결과를 돌려준다.
 */
function createLimiter(limit) {
  const max = Math.max(1, Number(limit) || 1);
  let active = 0;
  const waiting = [];
  // 자리를 비우면 기다리던 쪽에 그 자리를 바로 넘긴다 (세었다 다시 세는 사이에 다른 쪽이 끼어들어 limit 를 넘지 않게)
  const release = () => { const next = waiting.shift(); if (next) next(); else active--; };
  return async function gate(fn) {
    if (active >= max) await new Promise(resolve => waiting.push(resolve));
    else active++;
    try { return await fn(); } finally { release(); }
  };
}

module.exports = { runPool, createLimiter };
