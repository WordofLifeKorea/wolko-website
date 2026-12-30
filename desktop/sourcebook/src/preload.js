'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (ch) => (fn) => { const h = (_e, d) => fn(d); ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h); };

contextBridge.exposeInMainWorld('sourcebook', {
  projects: {
    list: () => ipcRenderer.invoke('project:list'),
    load: (id) => ipcRenderer.invoke('project:load', id),
    patch: (p) => ipcRenderer.invoke('project:patch', p),
    remove: (id) => ipcRenderer.invoke('project:remove', id),
    import: (file) => ipcRenderer.invoke('project:import', file ? webUtils.getPathForFile(file) : undefined),
    // 모듈 넣기 (폴더·zip 고르는 창) — 끌어다 놓은 폴더·zip 은 import 가 알아서 모듈로 넣는다
    importModules: () => ipcRenderer.invoke('project:importModules'),
    poll: (id, rev) => ipcRenderer.invoke('project:poll', { id, rev }),
    presence: (id, editing) => ipcRenderer.invoke('project:presence', id || null, editing || null),
    onChanged: on('shelf:changed'),
    onNotice: on('shelf:notice'),
  },
  files: { download: (id, key) => ipcRenderer.invoke('file:download', { id, key }) },
  // 표지 그림: 후보 그리기(서버가 Gemini 로) · 고르기/빼기(c=null) · 받아 둔 그림 주소
  cover: {
    make: (id, wish, count) => ipcRenderer.invoke('cover:make', { id, wish, count }),
    set: (id, c) => ipcRenderer.invoke('cover:set', { id, c: c || null }),
    file: (id, c) => ipcRenderer.invoke('cover:file', { id, c }),
    nas: (ref) => ipcRenderer.invoke('cover:nas', { ref }),
  },
  modules: {
    list: () => ipcRenderer.invoke('modules:list'),
    download: (p) => ipcRenderer.invoke('modules:download', { path: p }),
    makeBook: (p, module, moduleIsFile, { finishedOnly = false } = {}) => ipcRenderer.invoke('modules:makeBook', { path: p, module, moduleIsFile: !!moduleIsFile, finishedOnly: !!finishedOnly }),
    makeHtmlBook: (folder, module, auto = false) => ipcRenderer.invoke('modules:makeHtmlBook', { folder, module, auto }),
    // 책장을 NAS 와 맞추기: 책 제목·판 목록·표지를 NAS book.json 대로 새로 읽기 · 폴더가 사라진 책 내리기
    refreshHtmlBook: (id) => ipcRenderer.invoke('modules:refreshHtmlBook', { id }),
    dropGoneBook: (id, ref) => ipcRenderer.invoke('modules:dropGoneBook', { id, ref }),
    openHtmlFolder: (dir) => ipcRenderer.invoke('books:openHtmlFolder', dir || null),
    // HTML 책 올리기 (홈페이지를 거쳐 NAS 로): 폴더 고르기 → 올리기. 올리는 동안 onUpload 로 몇 개째인지
    pickHtmlFolder: () => ipcRenderer.invoke('books:pickHtmlFolder'),
    uploadHtml: (dir, dest) => ipcRenderer.invoke('books:uploadHtml', { dir, dest }),
    onUpload: on('books:uploadProgress'),
  },
  // 완성본 (다 짠 한국어 책자 PDF 를 그대로 꽂은 책): NAS 목록과 맞추기, PDF 를 앱 화면에 띄울 주소
  // color: 원고 없는 책이라 PDF 자체에 책 디자인 색을 입혀서 (lib/pdfrecolor.js)
  finished: {
    sync: (id) => ipcRenderer.invoke('finished:sync', { id }),
    file: (id, p, { color = false } = {}) => ipcRenderer.invoke('finished:file', { id, path: p, color: !!color }),
    save: (id, p, { color = false } = {}) => ipcRenderer.invoke('finished:save', { id, path: p, color: !!color }),
    palette: (id) => ipcRenderer.invoke('finished:palette', { id }),
  },
  // 원고 고치기: 완성본을 만든 원고를 칸마다 고치고, 원래 틀 그대로 다시 짠다
  manuscript: {
    open: (id) => ipcRenderer.invoke('manuscript:open', { id }),
    save: (id, index, at, value, expected) => ipcRenderer.invoke('manuscript:save', { id, index, path: at, value, expected }),
    unit: (id, f, s) => ipcRenderer.invoke('manuscript:unit', { id, f, s }),
    reset: (id) => ipcRenderer.invoke('manuscript:reset', { id }),
    // NAS 「앱 수정본」에 고친 원고 쓰기 (저장하면 앱이 알아서 쓴다) — 상태 · 지금 쓰기 · 다 쓴 뒤 알림
    nasState: (id) => ipcRenderer.invoke('manuscript:nasState', { id }),
    nasPush: (id) => ipcRenderer.invoke('manuscript:nasPush', { id }),
    onNas: on('manuscript:nas'),
    preview: (id, edition) => ipcRenderer.invoke('manuscript:preview', { id, edition }),
    locate: (id, text, prefer, context, dataId, edition) => ipcRenderer.invoke('manuscript:locate', { id, text, prefer, context, dataId, edition }),
    ask: (id, at, note) => ipcRenderer.invoke('manuscript:ask', { id, index: at.index, fi: at.fi, j: at.j, k: at.k, unit: at.unit ? { f: at.unit.f, s: at.unit.s } : undefined, note }),
    // 판 하나를 PDF 로 짜서 내려받기 폴더에 (bleed: 인쇄소용)
    render: (id, edition, { bleed = false } = {}) => ipcRenderer.invoke('manuscript:render', { id, edition, bleed: !!bleed }),
  },
  auth: {
    status: () => ipcRenderer.invoke('auth:status'),
    login: (email, password) => ipcRenderer.invoke('auth:login', { email, password }),
    logout: () => ipcRenderer.invoke('auth:logout'),
    setServer: (s) => ipcRenderer.invoke('settings:server', s),
  },
  glossary: { get: () => ipcRenderer.invoke('glossary:get'), save: (body) => ipcRenderer.invoke('glossary:save', body) },
  translate: { start: (id) => ipcRenderer.invoke('translate:start', id), stop: (id) => ipcRenderer.invoke('translate:stop', id), onProgress: on('translate:progress') },
  // 고친 글을 다른 판·다른 책에도 (2026-12-20): 같은 글 찾기 · 비슷한 글 찾기(서버 Claude) · 고른 곳만 바꾸기
  ripple: {
    find: (p) => ipcRenderer.invoke('ripple:find', p),
    similar: (p) => ipcRenderer.invoke('ripple:similar', p),
    apply: (items) => ipcRenderer.invoke('ripple:apply', { items }),
  },
  revise: { all: (id, instruction) => ipcRenderer.invoke('revise:all', { id, instruction }), undoAll: (id) => ipcRenderer.invoke('revise:undoAll', { id }) },
  editions: {
    build: (id, opts = {}) => ipcRenderer.invoke('edition:build', { id, ...opts }),
    stop: (id) => ipcRenderer.invoke('translate:stop', id),
    preview: (id, kind, book) => ipcRenderer.invoke('edition:preview', { id, kind, book }),
    edit: (p) => ipcRenderer.invoke('edition:edit', p),
    undo: (p) => ipcRenderer.invoke('edition:undo', p),
    revise: (p) => ipcRenderer.invoke('edition:revise', p),
    pdf: (id, kind) => ipcRenderer.invoke('edition:pdf', { id, kind }),
    onProgress: on('edition:progress'),
  },
  // 디자인 만들기: Claude 가 만든 시안 셋, 팀이 만든 디자인 목록, 시안 미리보기(표지와 첫 장)
  designs: {
    list: () => ipcRenderer.invoke('designs:list'),
    make: (id, hint) => ipcRenderer.invoke('designs:make', { id, hint }),
    remove: (designId) => ipcRenderer.invoke('designs:remove', designId),
    sample: (id, design) => ipcRenderer.invoke('designs:sample', { id, design }),
    art: (designId, opts = {}) => ipcRenderer.invoke('designs:art', { designId, make: !!opts.make, again: !!opts.again }),
  },
  // 오른쪽 「Claude 대화」: 보내기(답은 onEvent 로 조금씩) · 멈추기 · 고친 안을 번역 문단에 넣기/되돌리기
  chat: {
    send: (reqId, messages, context) => ipcRenderer.invoke('chat:send', { reqId, messages, context }),
    stop: (reqId) => ipcRenderer.invoke('chat:stop', reqId),
    onEvent: on('chat:event'),
    setBlock: (id, blockId, text, base) => ipcRenderer.invoke('chat:setBlock', { id, blockId, text, base }),
    undoBlock: (id, blockId, at) => ipcRenderer.invoke('chat:undoBlock', { id, blockId, at }),
  },
  booklet: { pdf: (id) => ipcRenderer.invoke('booklet:pdf', id), pdfMany: (ids) => ipcRenderer.invoke('booklet:pdfMany', ids), preview: (id) => ipcRenderer.invoke('booklet:preview', id) },
  memos: {
    add: (id, m) => ipcRenderer.invoke('memo:add', { id, ...m }),
    remove: (id, memoId) => ipcRenderer.invoke('memo:remove', { id, memoId }),
    done: (id, memoId, done, name) => ipcRenderer.invoke('memo:done', { id, memoId, done, name }),
  },
  comments: {
    add: (id, blockId, note) => ipcRenderer.invoke('comment:add', { id, blockId, note }),
    revise: (id, blockId, commentId) => ipcRenderer.invoke('comment:revise', { id, blockId, commentId }),
    apply: (id, blockId, commentId, text) => ipcRenderer.invoke('comment:apply', { id, blockId, commentId, text }),
    dismiss: (id, blockId, commentId) => ipcRenderer.invoke('comment:dismiss', { id, blockId, commentId }),
    undo: (id, blockId) => ipcRenderer.invoke('block:undo', { id, blockId }),
  },
  update: { pickFolder: () => ipcRenderer.invoke('update:pickFolder'), check: () => ipcRenderer.invoke('update:check'), download: () => ipcRenderer.invoke('update:download'), onProgress: on('update:progress') },
  version: () => ipcRenderer.invoke('app:version'),
  launchInfo: () => ipcRenderer.invoke('app:launchInfo'),
  // 편집 메뉴의 되돌리기·다시 하기 ('undo' | 'redo')
  onHistory: on('edit:history'),
  // 보기 메뉴의 새로 고침 (⌘/Ctrl+R): 책장·NAS 목록을 바로 다시 읽는다
  onShelfRefresh: on('shelf:refresh'),
  // 창을 닫기 직전: 아직 저장하지 않은 입력을 저장하고 알린다
  onFlush: (fn) => ipcRenderer.on('app:flush', async (_e, token) => { try { await fn(); } finally { ipcRenderer.send('app:flushed', token); } }),
});
