'use strict';

/** 미저장 글은 계정·책·HTML 글 열쇠별로 이 기기에만 둔다. */
function createDraftStore(storage) {
  const cache = new Map();
  const unsynced = new Set();
  const scopeOf = (email, bookId) => 'wp.draft:' + JSON.stringify([email.trim().toLowerCase(), bookId]);

  function load(scope) {
    if (!cache.has(scope)) {
      let items = [];
      try { items = JSON.parse(storage.getItem(scope) || '[]'); } catch { /* 새 목록 */ }
      cache.set(scope, new Map(Array.isArray(items) ? items.filter(item =>
        Array.isArray(item) && typeof item[0] === 'string' &&
        typeof item[1]?.seen === 'string' && typeof item[1]?.value === 'string') : []));
    }
    return cache.get(scope);
  }

  function persist(scope, items) {
    try {
      if (items.size) storage.setItem(scope, JSON.stringify([...items]));
      else storage.removeItem(scope);
      unsynced.delete(scope);
      return true;
    } catch { unsynced.add(scope); return false; }
  }

  return {
    list(email, bookId) { return [...load(scopeOf(email, bookId))]; },
    get(email, bookId, key) { return load(scopeOf(email, bookId)).get(key); },
    isStored(email, bookId) { return !unsynced.has(scopeOf(email, bookId)); },
    set(email, bookId, key, draft) {
      const scope = scopeOf(email, bookId), items = load(scope);
      items.set(key, draft);
      return persist(scope, items);
    },
    remove(email, bookId, key) {
      const scope = scopeOf(email, bookId), items = load(scope);
      if (!items.has(key)) return true;
      const draft = items.get(key);
      items.delete(key);
      if (persist(scope, items)) return true;
      items.set(key, draft);
      return false;
    },
  };
}

function matchesUnit(draft, unit) {
  return !!unit && !!draft && draft.dataId === unit.id && unit.eds.includes(draft.ed)
    && Array.isArray(draft.editions) && draft.editions.length === unit.eds.length
    && draft.editions.every(ed => unit.eds.includes(ed));
}

module.exports = { createDraftStore, matchesUnit };
