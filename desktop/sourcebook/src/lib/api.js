'use strict';
/**
 * 월코 홈페이지 서버와 이야기하는 부분 — 로그인(포탈 계정), 번역, 용어집, 공유 책장(책 글은 서버, 원본·PDF 는 서버를 거쳐 NAS).
 * Claude API 키는 서버에만 있다. 이 프로그램은 포탈 로그인 토큰만 가진다.
 */
const DEFAULT_SERVER = 'https://wolko.org';
/** 요청 여럿이 함께 쉬라는 답(429)을 받았을 때 다시 보내는 때가 겹치지 않게 조금씩 어긋나게 (0~30% 더) */
const spread = (ms) => Math.round(ms * (1 + Math.random() * 0.3));
/** 멈추기(signal)를 누르면 바로 깨는 기다림 */
const sleep = (ms, signal) => new Promise((resolve) => {
  const t = setTimeout(resolve, ms);
  if (signal) signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
});

class ApiError extends Error {
  constructor(message, status, body) { super(message); this.status = status; this.body = body || {}; }
}

function createApi({ getServer, getToken, fetchImpl = fetch, fileWaitMs = 2 * 60 * 1000 }) {
  async function call(pathname, { method = 'GET', body, auth = true, signal, timeout, raw, headers: extra, binary, stream } = {}) {
    const headers = raw ? { ...extra } : { 'content-type': 'application/json', ...extra };
    if (auth) {
      const t = getToken();
      if (!t) throw new ApiError('먼저 월코 포탈 계정으로 로그인해 주세요.', 401);
      headers.Authorization = `Bearer ${t}`;
    }
    let res;
    // 책장 같은 짧은 요청은 너무 오래 기다리지 않는다 (번역은 몇 분 걸릴 수 있어 시간 제한 없음).
    // 큰 파일(stream)은 첫 응답까지만 잰다 — 몸통은 받는 쪽이 멈춘 연결을 따로 살핀다
    let timer = null;
    let tsig = null;
    if (timeout && stream) { const ac = new AbortController(); timer = setTimeout(() => ac.abort(), timeout); tsig = ac.signal; }
    else if (timeout) tsig = AbortSignal.timeout(timeout);
    const sig = tsig ? (signal ? AbortSignal.any([signal, tsig]) : tsig) : signal;
    try {
      res = await fetchImpl(`${(getServer() || DEFAULT_SERVER).replace(/\/+$/, '')}${pathname}`, { method, headers, body: raw || (body ? JSON.stringify(body) : undefined), signal: sig });
    } catch {
      if (signal && signal.aborted) throw new ApiError('멈췄어요.', -1);
      throw new ApiError('인터넷 연결을 확인해 주세요.', 0);
    } finally { if (timer) clearTimeout(timer); }
    if (binary && res.ok) return Buffer.from(await res.arrayBuffer());
    if (stream && res.ok) return res; // 큰 파일은 받는 쪽이 조금씩 읽는다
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
        const wait = spread(e.status === 429 ? (e.body.retryAfter || 60) * 1000 : 2000 * 2 ** attempt);
        if (onWait) onWait(wait, e.message);
        await sleep(wait, signal);
      }
    }
  }

  /** 두 판 엮기 (나누기 · 한 세션 · 한 곳 고치기). 429·5xx·연결 끊김은 기다렸다 다시(최대 4번) */
  async function edition(body, { signal, onWait } = {}) {
    for (let attempt = 0; ; attempt++) {
      if (signal && signal.aborted) throw new ApiError('멈췄어요.', -1);
      try {
        return await call('/api/sourcebook/edition', { method: 'POST', body, signal });
      } catch (e) {
        if (e.status === -1) throw e;
        const retryable = e.status === 0 || e.status === 429 || e.status >= 500;
        if (!retryable || attempt >= 4) throw e;
        const wait = spread(e.status === 429 ? (e.body.retryAfter || 60) * 1000 : 3000 * 2 ** attempt);
        if (onWait) onWait(wait, e.message);
        await sleep(wait, signal);
      }
    }
  }

  /**
   * 오른쪽 「Claude 대화」 — 답을 조금씩 받는다. onEvent 는 서버가 보낸 줄 하나마다({ type: text|thinking|ping|reset|done|error }).
   * 오래 아무것도 오지 않으면(stallMs) 끊는다. 끝나면 마지막 done 또는 error 를 돌려준다.
   */
  async function chatStream(body, { signal, onEvent = () => {}, stallMs = 150000 } = {}) {
    const ac = new AbortController();
    const sig = signal ? AbortSignal.any([signal, ac.signal]) : ac.signal;
    const res = await call('/api/sourcebook/chat', { method: 'POST', body, signal: sig, stream: true, timeout: 90000 });
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let last = null;
    let stalled = false;
    let timer = null;
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => { stalled = true; ac.abort(); }, stallMs); };
    const take = (line) => {
      if (!line.trim()) return;
      let ev;
      try { ev = JSON.parse(line); } catch { return; }
      if (ev.type === 'done' || ev.type === 'error') last = ev;
      onEvent(ev);
    };
    arm();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        arm();
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) { take(buf.slice(0, i)); buf = buf.slice(i + 1); }
      }
      take(buf + dec.decode());
    } catch {
      if (signal && signal.aborted) throw new ApiError('멈췄어요.', -1);
      throw new ApiError(stalled ? 'Claude 답이 너무 오래 멈춰 있어 끊었어요. 다시 보내 주세요.' : '답을 받다가 연결이 끊겼어요. 다시 보내 주세요.', 0);
    } finally { clearTimeout(timer); }
    if (!last) throw new ApiError('답을 받다가 연결이 끊겼어요. 다시 보내 주세요.', 0);
    return last;
  }

  return {
    edition,
    chatStream,
    login: (email, password) => call('/api/hub/account-login', { method: 'POST', body: { email, password }, auth: false }),
    getGlossary: () => call('/api/sourcebook/glossary'),
    saveGlossary: ({ items, base }) => call('/api/sourcebook/glossary', { method: 'PUT', body: { items, base } }),
    revise: (body) => call('/api/sourcebook/revise', { method: 'POST', body }),
    ripple: (body) => call('/api/sourcebook/ripple', { method: 'POST', body, timeout: 180000 }),
    translateBatch,
    // ── 공유 책장 ──
    listBooks: () => call('/api/sourcebook/books', { timeout: 30000 }),
    getBook: (id, ifRev) => call(`/api/sourcebook/books/${encodeURIComponent(id)}${ifRev ? `?ifRev=${Number(ifRev)}` : ''}`, { timeout: 60000 }),
    createBook: (project, { auto = false } = {}) => call('/api/sourcebook/books', { method: 'POST', body: auto ? { project, auto: true } : { project }, timeout: 60000 }),
    putBook: (id, rev, project) => call(`/api/sourcebook/books/${encodeURIComponent(id)}`, { method: 'PUT', body: { rev, project }, timeout: 60000 }),
    deleteBook: (id, { nasGone = false } = {}) => call(`/api/sourcebook/books/${encodeURIComponent(id)}${nasGone ? '?reason=nas-gone' : ''}`, { method: 'DELETE', timeout: 30000 }),
    runLock: (id, body) => call(`/api/sourcebook/books/${encodeURIComponent(id)}/run`, { method: 'POST', body, timeout: 30000 }),
    presence: (body) => call('/api/sourcebook/presence', { method: 'POST', body, timeout: 15000 }),
    /** 원본·책자 PDF 를 서버를 거쳐 NAS 에 올린다 (bytes = Buffer) */
    uploadFile: (id, { name, kind, bytes }) => call(`/api/sourcebook/books/${encodeURIComponent(id)}/files`, {
      method: 'POST', raw: bytes, timeout: 10 * 60 * 1000,
      headers: { 'content-type': 'application/octet-stream', 'X-Wolko-Filename': encodeURIComponent(name), 'X-Sourcebook-Kind': kind },
    }),
    downloadFile: (id, key) => call(`/api/sourcebook/books/${encodeURIComponent(id)}/files/${encodeURIComponent(key)}`, { binary: true, timeout: 10 * 60 * 1000 }),
    // ── NAS 모듈 (Translations 폴더, NAS 모듈 서비스를 서버가 대신 부른다) ──
    listModules: () => call('/api/sourcebook/modules', { timeout: 60000 }),
    downloadModuleFile: (p) => call(`/api/sourcebook/modules/file?path=${encodeURIComponent(p)}`, { binary: true, timeout: 10 * 60 * 1000 }),
    // 다 짠 책자의 원고(책 폴더의 source/) — 앱에서 고치고 같은 디자인으로 다시 짜려고
    // dir 'html': 책 폴더의 html/ (WOLKO 책 HTML 규약). 없으면 source/
    listSource: (folder, dir) => call(`/api/sourcebook/modules/source?path=${encodeURIComponent(folder)}${dir === 'html' ? '&dir=html' : ''}`, { timeout: 60000 }),
    // 앱에서 고친 원고를 NAS 책 폴더 안 「앱 수정본」에 쓴다 (files: [{ name, text }], 보낸 것으로 통째로 바꾼다)
    saveEdited: (folder, files) => call('/api/sourcebook/modules/edited', { method: 'POST', body: { path: folder, files }, timeout: 120000 }),
    // HTML 책 올리기: 파일 하나를 홈페이지를 거쳐 NAS 책 폴더의 html/ 에 (bytes = Buffer)
    uploadBookFile: (folder, file, bytes) => call(`/api/sourcebook/modules/upload?path=${encodeURIComponent(folder)}&file=${encodeURIComponent(file)}`, {
      method: 'PUT', raw: bytes, timeout: 5 * 60 * 1000, headers: { 'content-type': 'application/octet-stream' },
    }),
    downloadSourceFile: (folder, file, dir) => call(`/api/sourcebook/modules/source?path=${encodeURIComponent(folder)}&file=${encodeURIComponent(file)}${dir === 'html' ? '&dir=html' : ''}`, { binary: true, timeout: 5 * 60 * 1000 }),
    // ── 디자인 만들기 (Claude 가 시안 셋을 만들고 팀 서버에 쌓는다. 몇십 초 걸린다) ──
    listDesigns: () => call('/api/sourcebook/designs', { timeout: 30000 }),
    makeDesigns: (body) => call('/api/sourcebook/designs', { method: 'POST', body, timeout: 5 * 60 * 1000 }),
    deleteDesign: (id) => call(`/api/sourcebook/designs/${encodeURIComponent(id)}`, { method: 'DELETE', timeout: 30000 }),
    // 표지 그림 (Gemini 가 그린다, 1분 안팎). make 면 없을 때 그리고, again 이면 다시 그린다. 그림 바이트(Buffer)
    designArt: (id, { make = false, again = false } = {}) => call(`/api/sourcebook/designs/${encodeURIComponent(id)}/art${again ? '?again=1' : ''}`, { method: make || again ? 'POST' : 'GET', binary: true, timeout: make || again ? 4 * 60 * 1000 : 60000 }),
    // HTML 책 표지 그림 (서버가 Gemini 로 그린다. 한 장에 30초 안팎)
    makeBookCover: (id, body) => call(`/api/sourcebook/books/${encodeURIComponent(id)}/cover`, { method: 'POST', body, timeout: 4 * 60 * 1000 }),
    keepBookCover: (id, c) => call(`/api/sourcebook/books/${encodeURIComponent(id)}/cover`, { method: 'POST', body: { keep: c }, timeout: 60000 }),
    bookCover: (id, c) => call(`/api/sourcebook/books/${encodeURIComponent(id)}/cover?c=${encodeURIComponent(c)}`, { binary: true, timeout: 120000 }),
    // 프로그램 업데이트 — NAS 폴더가 안 보이는 곳에서 홈페이지 서버를 거쳐 NAS 의 설치 파일을 받는다
    updateLatest: (platform) => call(`/api/sourcebook/update/latest?platform=${encodeURIComponent(platform)}`, { timeout: 60000 }),
    updateFile: (version, name) => call(`/api/sourcebook/update/file?version=${encodeURIComponent(version)}&name=${encodeURIComponent(name)}`, { stream: true, timeout: fileWaitMs }), // 첫 응답까지만 기다린다
  };
}

module.exports = { createApi, ApiError, DEFAULT_SERVER };
