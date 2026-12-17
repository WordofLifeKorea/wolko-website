/**
 * 오른쪽 「Claude 대화」에서 쓰는 순수한 부분 — 화면 내용을 Claude 에게 보낼 글로 묶고, 답에서 고친 안(<edit id="…">…</edit>)과
 * 새 책 디자인(<design>{…}</design>)을 골라낸다.
 * 화면(<script>, window.WolkoChat)과 시험(require)이 같이 쓴다. 서버 쪽 규칙은 functions/lib/sourcebookChat.js.
 */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.WolkoChat = m;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ID_RE = /^[A-Za-z0-9_.-]{1,40}$/;
  /** 화면 글은 이만큼까지 (서버는 80000 자에서 자른다) */
  const SCREEN_BUDGET = 60000;
  /** 대화는 뒤에서부터 이만큼까지 보낸다 */
  const HISTORY_BUDGET = 50000;
  const MAX_EDITS = 10;
  const MAX_DESIGNS = 3;

  const clean = (s) => String(s == null ? '' : s).replace(/<\/(item|screen|design-now)>/gi, '</ $1>');

  /**
   * 지금 화면을 글로. items 는 고칠 수 있는 글 [{ id, label, text, source?, pri? }] (pri 가 작을수록 먼저 넣는다),
   * extra 는 화면의 다른 글(참고만). 길면 pri 순서로 넣을 수 있는 만큼만 넣고, 넣은 것은 원래 순서대로 적는다.
   * design 은 이 책의 지금 디자인을 적은 글(있으면 <design-now> 로 — 이 화면에서는 새 디자인을 낼 수 있다는 표시).
   * @returns {{ text: string, ids: string[], dropped: number }}
   */
  function buildScreen({ where = '', book = '', note = '', selected = '', items = [], extra = '', design = '', budget = SCREEN_BUDGET } = {}) {
    const head = [where && `지금 화면: ${where}`, book && `책: ${book}`, note].filter(Boolean).map(clean).join('\n');
    const designText = design ? `[이 책의 디자인 — <design>{…}</design> 로 새 디자인을 낼 수 있어요]\n<design-now>\n${clean(design).slice(0, 3000)}\n</design-now>` : '';
    const render = (it) => `<item id="${it.id}" label="${clean(it.label).replace(/"/g, "'")}">\n${it.source ? `원문: ${clean(it.source)}\n지금 글: ` : ''}${clean(it.text)}\n</item>`;
    const valid = items.map((it, i) => ({ ...it, i })).filter(it => ID_RE.test(it.id) && typeof it.text === 'string');
    let left = budget - head.length - designText.length - 400;
    const extraText = clean(extra).slice(0, Math.max(0, Math.min(String(extra || '').length, Math.floor(left / 3))));
    left -= extraText.length;
    const order = [...valid].sort((a, b) => (a.pri || 0) - (b.pri || 0) || a.i - b.i);
    const take = new Set();
    for (const it of order) {
      const n = render(it).length + 1;
      if (n > left) continue;
      left -= n;
      take.add(it.i);
    }
    const kept = valid.filter(it => take.has(it.i));
    const dropped = valid.length - kept.length;
    const parts = [head, designText];
    if (selected && kept.some(it => it.id === selected)) parts.push(`사용자가 지금 고르고 있는 글: ${selected}`);
    if (kept.length) {
      parts.push(`[고칠 수 있는 글 ${kept.length}개 — <edit id="…">로 고친 안을 낼 수 있어요]`);
      parts.push(kept.map(render).join('\n'));
    }
    if (dropped) parts.push(`(글이 길어 ${dropped}개는 빼고 보냈어요. 필요하면 그 부분을 열거나 골라 달라고 하세요.)`);
    if (extraText.trim()) parts.push(`[화면의 다른 글 — 참고만, 여기서는 고칠 수 없어요]\n${extraText}`);
    return { text: parts.filter(Boolean).join('\n\n'), ids: kept.map(it => it.id), dropped };
  }

  /** design 안의 JSON (코드 울타리나 앞뒤 말이 붙어 와도 { … } 만). 읽지 못하면 null */
  function designJson(body) {
    const a = body.indexOf('{');
    const b = body.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { const v = JSON.parse(body.slice(a, b + 1)); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
  }

  /**
   * 답 글을 조각으로: [{ type: 'text', text }, { type: 'edit', id, text, done }, { type: 'design', text, spec, done }]
   * 아직 닫히지 않은 마지막 조각은 done: false (스트리밍 중), design 의 spec 은 닫힌 뒤에만 (JSON 을 읽지 못하면 null).
   * 한 답에 edit 는 MAX_EDITS 개, design 은 MAX_DESIGNS 개까지만 본다 (넘친 것은 글로).
   */
  function parseReply(raw) {
    const s = String(raw || '');
    const out = [];
    const re = /<edit\s+id\s*=\s*["']([^"']{1,60})["']\s*>|<design\s*>/gi;
    let at = 0;
    let edits = 0;
    let designs = 0;
    let m;
    const pushText = (t) => { if (t) { const last = out[out.length - 1]; if (last && last.type === 'text') last.text += t; else out.push({ type: 'text', text: t }); } };
    while ((m = re.exec(s))) {
      pushText(s.slice(at, m.index));
      const isEdit = m[1] != null;
      const close = isEdit ? '</edit>' : '</design>';
      const start = m.index + m[0].length;
      const end = s.indexOf(close, start);
      const body = (end < 0 ? s.slice(start) : s.slice(start, end)).replace(/^\n/, '').replace(/\n$/, '');
      // 글 속에서 <design> 이라는 낱말을 말한 것(뒤가 { 로 시작하지 않음)은 디자인이 아니라 글이다
      const lead = body.replace(/^\s*(```[a-z]*\s*)?/i, '');
      if (!isEdit && lead && lead[0] !== '{') { pushText(m[0]); at = start; re.lastIndex = start; continue; }
      if (isEdit && edits < MAX_EDITS) { out.push({ type: 'edit', id: m[1].trim(), text: body, done: end >= 0 }); edits++; }
      else if (!isEdit && designs < MAX_DESIGNS) { out.push({ type: 'design', text: body, spec: end >= 0 ? designJson(body) : null, done: end >= 0 }); designs++; }
      else if (!isEdit) { if (designs++ === MAX_DESIGNS) pushText(`\n(디자인은 한 번에 ${MAX_DESIGNS}개까지만 보여요.)\n`); }
      else pushText(body);
      if (end < 0) { at = s.length; break; }
      at = end + close.length;
      re.lastIndex = at;
    }
    // 쓰는 중에 잘린 여는 꼬리(<edit id="p · <desi 처럼)는 아직 보여 주지 않는다
    const rest = s.slice(at);
    const cut = rest.search(/<(?:e(?:d(?:i(?:t(?:\s[^>]*)?)?)?)?|d(?:e(?:s(?:i(?:g(?:n\s*)?)?)?)?)?)$/i);
    pushText(cut >= 0 ? rest.slice(0, cut) : rest);
    return out.map(p => (p.type === 'text' ? { ...p, text: p.text.replace(/\n{3,}/g, '\n\n') } : p)).filter(p => p.type !== 'text' || p.text.trim());
  }

  /** 보낼 대화: 뒤에서부터 budget 안으로, 첫 말은 사용자 말 */
  function clipHistory(messages, budget = HISTORY_BUDGET) {
    const list = (messages || []).filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim());
    const kept = [];
    let total = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      total += list[i].content.length;
      if (kept.length && total > budget) break;
      kept.unshift({ role: list[i].role, content: list[i].content });
    }
    while (kept.length && kept[0].role !== 'user') kept.shift();
    return kept;
  }

  /** 아주 가벼운 글 꾸밈: **굵게** 와 줄바꿈만 (esc 를 먼저 한 글에) */
  function inline(escaped) {
    return String(escaped).replace(/\*\*([^*\n]{1,200})\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
  }

  return { ID_RE, SCREEN_BUDGET, HISTORY_BUDGET, MAX_EDITS, MAX_DESIGNS, buildScreen, parseReply, clipHistory, inline };
}));
