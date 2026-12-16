'use strict';
/**
 * 월코 홈페이지 서버와 이야기하는 부분 — 로그인(포탈 계정), 번역, 용어집.
 * Claude API 키는 서버에만 있다. 이 프로그램은 포탈 로그인 토큰만 가진다.
 */
const DEFAULT_SERVER = 'https://wolko.org';
/** 멈추기(signal)를 누르면 바로 깨는 기다림 */
const sleep = (ms, signal) => new Promise((resolve) => {
  const t = setTimeout(resolve, ms);
  if (signal) signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
});

class ApiError extends Error {
  constructor(message, status, body) { super(message); this.status = status; this.body = body || {}; }
}

function createApi({ getServer, getToken, fetchImpl = fetch }) {
  async function call(pathname, { method = 'GET', body, auth = true, signal } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (auth) {
      const t = getToken();
      if (!t) throw new ApiError('먼저 월코 포탈 계정으로 로그인해 주세요.', 401);
      headers.Authorization = `Bearer ${t}`;
    }
    let res;
    try {
      res = await fetchImpl(`${(getServer() || DEFAULT_SERVER).replace(/\/+$/, '')}${pathname}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal });
    } catch {
      if (signal && signal.aborted) throw new ApiError('멈췄어요.', -1);
      throw new ApiError('인터넷 연결을 확인해 주세요.', 0);
    }
    let data = {};
    try { data = await res.json(); } catch { /* 빈 응답 */ }
    if (!res.ok) throw new ApiError(data.error || `서버 오류 (${res.status})`, res.status, data);
    return data;
  }

  /**
   * 번역 한 묶음. 429·5xx 는 기다렸다 다시(최대 4번), 너무 길다는 답이면 반으로 나눠 다시 보낸다.
   * @returns {{segments:{id,text}[], notes:string[]}}
   */
  async function translateBatch({ docTitle, previous, segments, instruction }, { signal, onWait } = {}) {
    for (let attempt = 0; ; attempt++) {
      if (signal && signal.aborted) throw new ApiError('멈췄어요.', -1);
      try {
        return await call('/api/sourcebook/translate', { method: 'POST', body: { docTitle, previous, segments, ...(instruction ? { instruction } : {}) }, signal });
      } catch (e) {
        if (e.status === -1) throw e;
        if (e.body && e.body.retrySmaller && segments.length > 1) {
          const half = Math.ceil(segments.length / 2);
          const a = await translateBatch({ docTitle, previous, instruction, segments: segments.slice(0, half) }, { signal, onWait });
          const b = await translateBatch({ docTitle, instruction, previous: a.segments.map(s => s.text).join('\n'), segments: segments.slice(half) }, { signal, onWait });
          return { segments: [...a.segments, ...b.segments], notes: [...a.notes, ...b.notes] };
        }
        const retryable = e.status === 0 || e.status === 429 || e.status >= 500;
        if (!retryable || attempt >= 4) throw e;
        const wait = e.status === 429 ? (e.body.retryAfter || 60) * 1000 : 2000 * 2 ** attempt;
        if (onWait) onWait(wait, e.message);
        await sleep(wait, signal);
      }
    }
  }

  return {
    login: (email, password) => call('/api/hub/account-login', { method: 'POST', body: { email, password }, auth: false }),
    getGlossary: () => call('/api/sourcebook/glossary'),
    saveGlossary: ({ items, base }) => call('/api/sourcebook/glossary', { method: 'PUT', body: { items, base } }),
    revise: (body) => call('/api/sourcebook/revise', { method: 'POST', body }),
    translateBatch,
  };
}

module.exports = { createApi, ApiError, DEFAULT_SERVER };
