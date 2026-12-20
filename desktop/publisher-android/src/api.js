'use strict';
/**
 * 홈페이지 서버(wolko.org)와 이야기하는 부분 — 데스크톱 앱(src/lib/api.js)과 같은 주소·같은 규칙. 폰은 포탈 로그인 토큰만 가진다.
 */
const SERVER = 'https://wolko.org';

class ApiError extends Error {
  constructor(message, status, body) { super(message); this.status = status; this.body = body || {}; }
}

function createApi({ getToken, fetchImpl = (...a) => fetch(...a), server = SERVER }) {
  async function call(pathname, { method = 'GET', body, auth = true, timeout = 60000, binary = false } = {}) {
    const headers = body ? { 'content-type': 'application/json' } : {};
    if (auth) {
      const t = getToken();
      if (!t) throw new ApiError('먼저 월코 포탈 계정으로 로그인해 주세요.', 401);
      headers.Authorization = `Bearer ${t}`;
    }
    let res;
    try {
      res = await fetchImpl(`${server}${pathname}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeout) });
    } catch { throw new ApiError('인터넷 연결을 확인해 주세요.', 0); }
    if (binary && res.ok) return res.arrayBuffer();
    let data = {};
    try { data = await res.json(); } catch { /* 빈 응답 */ }
    if (!res.ok) throw new ApiError(data.error || `서버 오류 (${res.status})`, res.status, data);
    return data;
  }
  const q = encodeURIComponent;
  return {
    login: (email, password) => call('/api/hub/account-login', { method: 'POST', body: { email, password }, auth: false }),
    listBooks: () => call('/api/sourcebook/books', { timeout: 30000 }),
    listModules: () => call('/api/sourcebook/modules', { timeout: 60000 }), // NAS 「앱용 HTML 책」 목록 (새로 고침 결과 알림)
    getBook: (id, ifRev) => call(`/api/sourcebook/books/${q(id)}${ifRev ? `?ifRev=${Number(ifRev)}` : ''}`),
    putBook: (id, rev, project) => call(`/api/sourcebook/books/${q(id)}`, { method: 'PUT', body: { rev, project } }),
    presence: (body) => call('/api/sourcebook/presence', { method: 'POST', body, timeout: 15000 }),
    listHtml: (ref) => call(`/api/sourcebook/modules/source?path=${q(ref)}&dir=html`),
    htmlFile: (ref, file) => call(`/api/sourcebook/modules/source?path=${q(ref)}&file=${q(file)}&dir=html`, { binary: true, timeout: 5 * 60 * 1000 }),
    saveEdited: (ref, files) => call('/api/sourcebook/modules/edited', { method: 'POST', body: { path: ref, files }, timeout: 120000 }),
    updateLatest: () => call('/api/sourcebook/update/latest?platform=android', { timeout: 20000 }),
    bookCover: (id, c) => call(`/api/sourcebook/books/${q(id)}/cover?c=${q(c)}`, { binary: true, timeout: 120000 }),
  };
}

module.exports = { createApi, ApiError, SERVER };
