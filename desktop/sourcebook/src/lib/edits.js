'use strict';
/**
 * 책에 얹는 고침들 — 공유 책장(shelf.update)에 넘기는 fn(project) 을 만든다.
 * 다른 분이 먼저 저장했으면 같은 fn 을 서버의 지금 판에 다시 얹으므로, 받은 책만 보고 바꾸게 쓴다 (여러 번 불려도 됨).
 * fn 이 false 를 돌려주면 저장하지 않는다.
 */
const { stats } = require('./organize');
const D = require('./designs');

const STATUSES = ['pending', 'translated', 'approved', 'failed'];
const TYPES = ['heading', 'subheading', 'paragraph', 'list', 'quote', 'scripture', 'question', 'note'];
const BOOKLET_KEYS = ['title', 'subtitle', 'series', 'originalCredit', 'team', 'edition', 'theme'];

function findBlock(project, blockId) {
  for (const s of project.sections) for (const b of s.blocks) if (b.id === blockId) return b;
  return null;
}
const newCid = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * 끊긴 동안 쓴 글이 다른 분의 고침과 부딪쳤을 때, 버리지 않고 그 문단의 메모로 남긴다.
 * 같은 고침을 두 번 보내도(응답이 끊겨 다시 보냄) 메모가 겹치지 않고, 끊긴 동안 이어 쓴 글은 앞 메모를 새 글로 바꾼다
 */
function keepOfflineDraft(b, p, at) {
  b.comments = b.comments || [];
  const open = b.comments.filter(c => c.offline && c.state === 'open');
  if (open.some(c => c.mine === p.ko)) return;
  const note = `인터넷이 끊긴 동안 쓴 글이에요. 그사이 이 문단이 다른 곳에서 바뀌어 바로 넣지 않았어요:\n${p.ko}`.slice(0, 2000);
  const prev = open.find(c => c.mine === p.base);
  if (prev) Object.assign(prev, { note, mine: p.ko, at });
  else b.comments.push({ id: newCid(), note, at, state: 'open', offline: true, mine: p.ko });
}

/**
 * 화면에서 고친 것. base 는 화면이 고치기 시작할 때 본 글 — 그사이 다른 곳(다른 분, 전체 다듬기)에서 바뀌었으면
 * 덮어쓰지 않고 conflicts 에 모은다. 끊긴 동안 고친 것을 나중에 보낼 때(replay)는, 부딪친 글을 버리지 않고 그 문단의 책자 메모로 남긴다
 */
function patchFn({ blocks = [], sections = [], booklet, instruction }, conflicts = [], { replay = false, now = () => new Date().toISOString() } = {}) {
  return (project) => {
    conflicts.length = 0;
    for (const p of blocks) {
      const b = findBlock(project, p.id);
      if (!b) continue;
      if (typeof p.ko === 'string') {
        if (typeof p.base === 'string' && (b.ko || '') !== p.base && (b.ko || '') !== p.ko) {
          conflicts.push({ id: b.id, mine: p.ko, theirs: b.ko || '' });
          if (replay && p.ko.trim()) keepOfflineDraft(b, p, now());
          continue;
        }
        b.ko = p.ko;
        // 상태 없이 글만 온 경우(책을 닫은 뒤 저장 등): 번역 전 문단에 쓴 글이 나중 번역에 덮이지 않게 번역됨으로
        if (!STATUSES.includes(p.status) && p.ko.trim() && (b.status === 'pending' || b.status === 'failed')) b.status = 'translated';
      }
      if (STATUSES.includes(p.status)) b.status = p.status;
      if (TYPES.includes(p.type)) b.type = p.type;
    }
    for (const p of sections) { const s = project.sections.find(x => x.id === p.id); if (s && typeof p.title === 'string') s.title = p.title; }
    if (booklet && typeof booklet === 'object') {
      project.booklet = project.booklet || {};
      for (const k of BOOKLET_KEYS) if (typeof booklet[k] === 'string') project.booklet[k] = booklet[k].slice(0, 200);
      // 「디자인 만들기」 디자인: 값 사본을 걸러서 같이 둔다. 기본 테마로 바꾸면 사본은 지운다
      if (booklet.design && typeof booklet.design === 'object') { const d = D.normalizeDesign(booklet.design); if (d) project.booklet.design = d; }
      if (typeof booklet.theme === 'string' && !D.isDesignTheme(project.booklet.theme)) delete project.booklet.design;
    }
    if (typeof instruction === 'string') project.instruction = instruction.slice(0, 2000);
    const st = stats(project);
    if (st.total && st.approved === st.total && project.stage !== 'done') project.stage = 'approved';
  };
}

/** 메모 남기기 (같은 메모를 두 번 넣지 않게 id 를 미리 정한다) */
function commentFn({ blockId, note, cid, at }) {
  return (p) => {
    const b = findBlock(p, blockId);
    if (!b || !note || (b.comments || []).some(c => c.id === cid)) return false;
    b.comments = b.comments || [];
    b.comments.push({ id: cid, note, at, state: 'open' });
  };
}

/**
 * Claude 가 고친 안을 반영. 안을 만든 뒤 그 문단이 다른 곳에서 바뀌었으면 덮어쓰지 않고 out.conflict 를 켠다
 * (「다시 고치기」로 지금 글에 맞춘 안을 받게 한다)
 */
function applyCommentFn({ blockId, commentId, text, at }, out = {}) {
  return (p) => {
    out.conflict = false;
    const b = findBlock(p, blockId);
    const c = b && (b.comments || []).find(x => x.id === commentId);
    if (!c) return false;
    const next = typeof text === 'string' ? text : c.proposal;
    if (!String(next || '').trim()) return false;
    if (typeof c.base === 'string' && (b.ko || '') !== c.base && (b.ko || '') !== next) { out.conflict = true; return false; }
    b.history = b.history || [];
    b.history.push({ at, before: b.ko || '', after: next, note: c.note });
    b.ko = next;
    // 글이 바뀌었으니 감수 완료였어도 다시 감수할 문단으로 돌린다
    b.status = 'translated';
    c.state = 'applied';
    c.historyAt = at;
    c.appliedAt = at;
    p.log.push({ at, text: `책자 메모 반영: ${c.note.slice(0, 40)}` });
  };
}

/**
 * 오른쪽 「Claude 대화」의 고친 안을 한 문단에 넣는다. base 는 Claude 가 안을 만들 때 본 글 —
 * 그사이 다른 곳에서 바뀌었으면 덮어쓰지 않고 out.conflict 를 켠다. 되돌리기는 chatUndoFn (이 고침이 마지막일 때만).
 */
function chatEditFn({ blockId, text, base, at }, out = {}) {
  return (p) => {
    out.conflict = false; out.missing = false; out.same = false;
    const b = findBlock(p, blockId);
    if (!b) { out.missing = true; return false; }
    const next = String(text == null ? '' : text);
    if (!next.trim()) return false;
    if ((b.ko || '') === next) { out.same = true; return false; }
    if (typeof base === 'string' && (b.ko || '') !== base) { out.conflict = true; return false; }
    b.history = b.history || [];
    b.history.push({ at, before: b.ko || '', after: next, note: 'Claude 대화', chat: true, status: b.status });
    b.ko = next;
    b.status = 'translated';
    p.log.push({ at, text: 'Claude 대화에서 고친 안을 넣음' });
  };
}
/** 대화에서 넣은 고침(at)을 되돌린다. 그 뒤에 다른 고침이 있거나 손으로 더 고쳤으면 out.refused */
function chatUndoFn({ blockId, at, now }, out = {}) {
  return (p) => {
    out.refused = false; out.missing = false;
    const b = findBlock(p, blockId);
    const h = b && b.history && b.history[b.history.length - 1];
    if (!b || !h) { out.missing = true; return false; }
    if (h.at !== at || !h.chat || (b.ko || '') !== h.after) { out.refused = true; return false; }
    b.history.pop();
    b.ko = h.before;
    if (h.status) b.status = h.status; // 감수 완료였으면 그대로 돌려 둔다
    p.log.push({ at: now, text: 'Claude 대화에서 넣은 고침을 되돌림' });
  };
}

module.exports = { findBlock, newCid, patchFn, commentFn, applyCommentFn, chatEditFn, chatUndoFn };
