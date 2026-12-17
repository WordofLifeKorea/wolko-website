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

module.exports = { runPool };
