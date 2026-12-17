/**
 * 원고 고치기 — 다 짠 책자(완성본)를 만든 원고(NAS 책 폴더의 source/content*.py)를 앱에서 고친다.
 * 원고는 과마다 dict 하나(no, unit, title, …, t=dict(교사용 글)). 앱은 그것을 JSON 으로 받아 칸마다 고치고,
 * 원래 틀(build.py·core.py)을 그대로 돌려 같은 디자인으로 다시 짠다 (lib/pybuild.js).
 * 여기는 칸 이름·종류·구절 읽고 쓰기처럼 화면과 저장에 쓰는 순수한 도우미만 둔다.
 */

/** 칸 이름 — [이름, 묶음]. 묶음: 공통·중고등용·초등용·교사용. 여기 없는 칸은 키 이름 그대로 보여 준다 */
const LABELS = {
  unit: ['단원', '공통'], title: ['과 제목', '공통'], sub: ['부제', '공통'],
  passage: ['본문 구절', '공통'], show: ['책에 싣는 본문', '공통'], mem: ['외울 말씀', '공통'], also: ['함께 읽을 구절', '공통'],
  step: ['이번 과의 걸음', '공통'], scale_q: ['척도 질문', '공통'], lo: ['척도 낮은 쪽 말', '공통'], hi: ['척도 높은 쪽 말', '공통'],
  fills: ['빈칸 문장 ({ } 안이 정답)', '공통'], resolve: ['결단 문장', '공통'], cal: ['주간 말씀 달력', '공통'],
  pray: ['달력 기도 줄 이름', '공통'], do_row: ['달력 실천 줄 이름', '공통'], cal_marks: ['달력 칸 글자', '공통'],
  ex_mh: ['열기', '중고등용'], ex_mh_fields: ['열기 쓰는 칸', '중고등용'], w_mh: ['말씀 풀이', '중고등용'],
  q_mh: ['함께 이야기하기 질문', '중고등용'], do_mh: ['다음 걸음', '중고등용'], do_mh_rows: ['다음 걸음 쓰는 줄', '중고등용'],
  ex_el: ['열기', '초등용'], ex_el_ch: ['열기 고르기 낱말', '초등용'], ex_el_fields: ['열기 쓰는 칸', '초등용'], ex_el_draw: ['열기 그리기', '초등용'],
  w_el: ['말씀 풀이', '초등용'], q_el: ['함께 이야기하기 질문', '초등용'], do_el: ['다음 걸음 고르기', '초등용'],
  goal_el: ['목표 (초등)', '교사용'], goal_mh: ['목표 (중고등)', '교사용'], prep: ['준비물', '교사용'], core: ['핵심 문장', '교사용'],
  med: ['교사 묵상', '교사용'], words: ['낱말 풀이 (낱말 · 뜻)', '교사용'], reflect: ['교사 돌아보기 질문', '교사용'],
  open_say: ['열기 · 교사가 하는 말', '교사용'], open_guide: ['열기 · 안내', '교사용'], open_el: ['열기 · 초등 진행', '교사용'], open_mh: ['열기 · 중고등 진행', '교사용'],
  word_say: ['말씀 · 교사가 하는 말', '교사용'], word_bg: ['말씀 · 배경', '교사용'],
  exp_mh: ['예상 답 · 이끌기 (중고등)', '교사용'], exp_el: ['예상 답 · 이끌기 (초등)', '교사용'],
  next_say: ['다음 걸음 · 교사가 하는 말', '교사용'], tips: ['지도 도움말', '교사용'],
  short: ['시간이 짧을 때', '교사용'], long: ['시간이 넉넉할 때', '교사용'], check: ['다음 모임에서 확인', '교사용'],
};
const GROUPS = ['공통', '중고등용', '초등용', '교사용'];
const PAIR_HINT = { words: ['낱말', '뜻'], exp_mh: ['예상 답', '이끌기'], exp_el: ['예상 답', '이끌기'] };

const isStr = (v) => typeof v === 'string';
/** ("마태복음", 28, "16-20") 꼴 — 성경 이름은 원고 틀(bib.py)이 아는 것만 */
function isRef(v, books) {
  return Array.isArray(v) && v.length === 3 && isStr(v[0]) && Number.isInteger(v[1]) && (isStr(v[2]) || Number.isInteger(v[2]))
    && (!books || books.includes(v[0]));
}

/** 값 꼴로 칸 종류를 고른다: text · texts · pairs · ref · refs · num · raw(앱에서 못 고침) */
function kindOf(v, books) {
  if (isStr(v)) return 'text';
  if (typeof v === 'number') return 'num';
  if (isRef(v, books)) return 'ref';
  if (Array.isArray(v) && v.length) {
    if (v.every(isStr)) return 'texts';
    if (v.every(x => isRef(x, books))) return 'refs';
    if (v.every(x => Array.isArray(x) && x.length === 2 && x.every(isStr))) return 'pairs';
  }
  return 'raw';
}

/** 「마태복음 28:16–20」 */
function refText(r) {
  return Array.isArray(r) ? `${r[0]} ${r[1]}:${String(r[2]).replace(/-/g, '–').replace(/,\s*/g, ', ')}` : '';
}
/** 「마태복음 28:16-20」 → ["마태복음", 28, "16-20"]. 모르는 성경 이름·꼴이면 null */
function parseRef(text, books) {
  const m = String(text || '').trim().match(/^(.+?)\s*(\d{1,3})\s*[:장]\s*(\d{1,3}(?:\s*[-–~]\s*\d{1,3})?(?:\s*,\s*\d{1,3}(?:\s*[-–~]\s*\d{1,3})?)*)\s*절?$/);
  if (!m) return null;
  const book = m[1].trim();
  if (books && !books.includes(book)) return null;
  return [book, Number(m[2]), m[3].replace(/\s+/g, '').replace(/[–~]/g, '-')];
}

/** 과 하나의 고칠 칸들 (화면에 보여 줄 차례: 묶음 → 원고에 적힌 차례). path 는 ['title'] 또는 ['t', 'med'] */
function lessonFields(lesson, books) {
  const out = [];
  const add = (key, value, path) => {
    // 켜고 끄는 표시(six·grow·chain …)·번호·빈 목록은 글이 아니라 틀의 짜임이라 보여 주지 않는다
    if (typeof value === 'boolean' || typeof value === 'number' || value == null || (Array.isArray(value) && !value.length)) return;
    const [label, group] = LABELS[key] || [key, path.length > 1 ? '교사용' : '공통'];
    const kind = kindOf(value, books);
    out.push({ key, path, label, group, kind, value, hint: PAIR_HINT[key] || null });
  };
  for (const [k, v] of Object.entries(lesson || {})) {
    if (k === 't' && v && typeof v === 'object' && !Array.isArray(v)) { for (const [tk, tv] of Object.entries(v)) add(tk, tv, ['t', tk]); continue; }
    if (k === 'no') continue;
    add(k, v, [k]);
  }
  const order = (f) => GROUPS.indexOf(f.group) === -1 ? GROUPS.length : GROUPS.indexOf(f.group);
  return out.map((f, i) => ({ f, i })).sort((a, b) => order(a.f) - order(b.f) || a.i - b.i).map(x => x.f);
}

const getAt = (obj, path) => path.reduce((o, k) => (o == null ? undefined : o[k]), obj);

/**
 * 칸 하나를 고친 값으로 바꾼다 (원래 꼴을 지킨다: 글 몇 개·짝 몇 개는 그대로, 구절은 읽을 수 있어야).
 * 바꿀 수 없으면 { error } 를, 되면 { lesson } (새 객체) 를 준다
 */
function setField(lesson, path, value, books) {
  const old = getAt(lesson, path);
  if (old === undefined || !Array.isArray(path) || !path.length || path.length > 2 || (path.length === 2 && path[0] !== 't') || path[0] === 'no') return { error: '고칠 수 없는 칸이에요.' };
  const kind = kindOf(old, books);
  let next;
  if (kind === 'text') {
    if (!isStr(value)) return { error: '글이 아니에요.' };
    next = value;
  } else if (kind === 'texts') {
    if (!Array.isArray(value) || value.length !== old.length || !value.every(isStr)) return { error: '글 수가 맞지 않아요.' };
    next = value.slice();
  } else if (kind === 'pairs') {
    if (!Array.isArray(value) || value.length !== old.length || !value.every(x => Array.isArray(x) && x.length === 2 && x.every(isStr))) return { error: '짝 수가 맞지 않아요.' };
    next = value.map(x => x.slice());
  } else if (kind === 'ref') {
    const r = isStr(value) ? parseRef(value, books) : (isRef(value, books) ? value.slice() : null);
    if (!r) return { error: `구절을 읽지 못했어요. 「${refText(old)}」처럼 적어 주세요.` };
    next = r;
  } else if (kind === 'refs') {
    if (!Array.isArray(value) || value.length !== old.length) return { error: '구절 수가 맞지 않아요.' };
    next = [];
    for (const v of value) {
      const r = isStr(v) ? parseRef(v, books) : (isRef(v, books) ? v.slice() : null);
      if (!r) return { error: `구절을 읽지 못했어요: ${v}` };
      next.push(r);
    }
  } else return { error: '이 칸은 앱에서 아직 고칠 수 없어요.' };
  const copy = JSON.parse(JSON.stringify(lesson));
  if (path.length === 1) copy[path[0]] = next; else copy.t[path[1]] = next;
  return { lesson: copy };
}

/** 원고에 쓰인 구절(장) 모두 — 성경 저장본(bib/)에 있는지 확인하려고 */
function chaptersUsed(lessons, books) {
  const seen = new Map();
  const visit = (v) => {
    if (isRef(v, books)) { seen.set(`${v[0]} ${v[1]}`, [v[0], v[1]]); return; }
    if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === 'object') Object.values(v).forEach(visit);
  };
  visit(lessons);
  return [...seen.values()];
}

/** 판 이름(교사용·초등용·중고등용 …) → 원고 틀의 판 이름(t·el·mh) */
function editionOf(label) {
  const s = String(label || '');
  if (/교사|강사|인도자|지도자/.test(s)) return 't';
  if (/초등/.test(s)) return 'el';
  if (/중고등|청소년/.test(s)) return 'mh';
  return null;
}

/** 비교용으로 글을 고른다: 띄어쓰기·꾸밈표·빈칸 표기를 뺀다 */
function norm(s) {
  return String(s || '').replace(/<[^>]+>/g, '').replace(/[\s\u00a0\u200b{}「」『』“”‘’"'·•…_]+/g, '').replace(/[–—~]/g, '-').toLowerCase();
}
/** 가장 긴 같은 토막 길이 (둘 다 짧을 때만 — 600자 넘으면 앞쪽만) */
function commonRun(a, b) {
  a = a.slice(0, 600); b = b.slice(0, 600);
  let best = 0;
  let prev = new Uint16Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Uint16Array(b.length + 1);
    for (let j = 1; j <= b.length; j++) if (a[i - 1] === b[j - 1]) { cur[j] = prev[j - 1] + 1; if (cur[j] > best) best = cur[j]; }
    prev = cur;
  }
  return best;
}
/** 칸 하나가 책에 찍히는 꼴들 (빈칸 문장은 정답을 넣은 꼴·뺀 꼴 둘 다, 구절은 「장:절」「장 절」) */
function shapes(f) {
  const out = [];
  const add = (text, j, k) => {
    const s = String(text);
    out.push({ text: s, j, k });
    if (/\{[^}]*\}/.test(s)) out.push({ text: s.replace(/\{[^}]*\}/g, ''), j, k });
  };
  if (f.kind === 'text') add(f.value);
  else if (f.kind === 'texts') f.value.forEach((v, j) => add(v, j));
  else if (f.kind === 'pairs') f.value.forEach((v, j) => v.forEach((x, k) => add(x, j, k)));
  else if (f.kind === 'ref') { add(refText(f.value)); add(`${f.value[0]} ${f.value[1]}장 ${f.value[2]}절`); }
  else if (f.kind === 'refs') f.value.forEach((v, j) => { add(refText(v), j); add(`${v[0]} ${v[1]}장 ${v[2]}절`, j); });
  return out;
}
/**
 * 책자 미리보기에서 누른 글이 원고의 어느 칸인지 찾는다.
 * lessons: 과마다 lessonFields 결과({ fields }) 목록, prefer: 누른 쪽이 속한 과 (같은 점수면 그 과).
 * 찾으면 { index, fi, j?, k? } (fi = 그 과 fields 의 차례), 못 찾으면 null
 */
function locate(lessons, text, prefer = -1) {
  const a = norm(text);
  if (a.length < 2 || a.length > 3000) return null;
  let best = null;
  const consider = (score, hit) => {
    if (!best || score > best.score || (score === best.score && hit.index === prefer && best.index !== prefer)) best = { score, ...hit };
  };
  const tried = [];
  (lessons || []).forEach((l, index) => (l.fields || []).forEach((f, fi) => {
    for (const sh of shapes(f)) {
      const b = norm(sh.text);
      if (b.length < 2) continue;
      const hit = { index, fi, j: sh.j, k: sh.k };
      if (a === b) consider(3000 + b.length, hit);
      else if (b.includes(a) && a.length >= 4) consider(2000 + a.length, hit); // 칸 글의 한 토막을 눌렀다
      else if (a.includes(b) && b.length >= 4) consider(1000 + b.length, hit); // 칸 글을 품은 덩어리를 눌렀다 (번호·꾸밈이 붙은 줄)
      else tried.push([b, hit]);
    }
  }));
  if (best) { const { score, ...hit } = best; return hit; }
  // 띄어쓰기·꾸밈만 다른 게 아니면 가장 길게 겹치는 칸 (반은 겹쳐야)
  for (const [b, hit] of tried) {
    const n = commonRun(a, b);
    if (n >= 6 && n >= 0.5 * Math.min(a.length, b.length)) consider(n, hit);
  }
  if (!best) return null;
  const { score, ...hit } = best;
  return hit;
}

// ── 글 토막 꼴 (원고 모양이 정해지지 않은 틀: build.py 를 그대로 돌리고 파이썬 문자열 토막을 고친다) ──────────
const countOf = (h, w) => (w ? String(h).split(w).length - 1 : 0);
const HERO = /class="[^"]*\bhero\b[^"]*"/g;
const heroCount = (html) => (String(html).match(HERO) || []).length;
const plain = (h) => String(h).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
/** 경로 안 「(9과)」·「12과」에서 과 수 */
function lessonCount(p) { const m = String(p || '').match(/(\d{1,2})\s*과/); return m ? Number(m[1]) : 0; }
/**
 * 완성본 PDF 마다 틀이 짜는 HTML 중 맞는 것: 이름(인도자용·학생용…)이 제목·꼬리글에 있고 많이 나오는 것, 경로의 과 수와 과 머리(hero) 수가 같은 것.
 * outputs [{ name, html }], items [{ path, label }] → [{ path, label, ed }]
 */
function mapOutputs(outputs, items) {
  const labels = (items || []).map(i => i.label).filter(Boolean);
  const pairs = [];
  const nk = (t) => String(t || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  (items || []).forEach((it, ii) => {
    if (!it.label) return;
    // NAS 책 폴더 규칙: 틀이 쓰는 HTML 이름이 판 이름 그대로(「12주 교사용.html」)면 그것
    const same = (outputs || []).find(o => nk(o.name) === nk(it.label));
    if (same) { pairs.push({ sc: 100000, ii, name: same.name }); return; }
    const n = lessonCount(it.path);
    for (const o of outputs || []) {
      const h = String(o.html || '');
      const head = `${(h.match(/<title>[^<]*<\/title>/i) || [''])[0]} ${(h.match(/data-foot="([^"]*)"/i) || [, ''])[1]}`;
      const inHead = head.includes(it.label);
      const times = countOf(h, it.label);
      if (!inHead && !times) continue; // 이름(인도자용·학생용…)이 그 HTML 에 없으면 그 판이 아니다 (표지 PDF 같은 것)
      let sc = (inHead ? 100 : 0) + times;
      for (const l of labels) if (l !== it.label && !String(it.label).includes(l)) sc -= countOf(h, l);
      if (n) sc += heroCount(h) === n ? 50 : -50;
      if (sc <= 0) continue;
      pairs.push({ sc, ii, name: o.name });
    }
  });
  // 점수 높은 짝부터: PDF 하나에 판 하나, 판 하나에 PDF 하나
  pairs.sort((a, b) => b.sc - a.sc);
  const usedItem = new Set(), usedOut = new Set(), got = new Map();
  for (const p of pairs) {
    if (usedItem.has(p.ii) || usedOut.has(p.name)) continue;
    usedItem.add(p.ii); usedOut.add(p.name); got.set(p.ii, p.name);
  }
  return (items || []).map((it, ii) => (got.has(ii) ? { path: it.path, label: it.label, ed: got.get(ii) } : null)).filter(Boolean);
}
/**
 * 앱에서 고친 글(edits [{ f, s, o, t }])을 지금 NAS 원고의 토막(units [{ f, s, t }])에 얹는다 — 파이썬 apply 와 같은 규칙:
 * 그 자리(s)에 원래 글(o)이 그대로 있으면 그 토막, 아니면 같은 글이 원고에 하나뿐일 때 그것. 한 토막에 여럿이면 나중 것.
 * { at: Map(토막 차례 → edit), missed: [못 얹은 edit] }
 */
function resolveEdits(units, edits) {
  const at = new Map();
  const missed = [];
  const exact = new Map();
  const byText = new Map();
  (units || []).forEach((u, i) => {
    exact.set(`${u.f}\u0000${u.s}\u0000${u.t}`, i);
    const k = `${u.f}\u0000${u.t}`;
    byText.set(k, byText.has(k) ? -1 : i);
  });
  for (const e of edits || []) {
    let i = exact.get(`${e.f}\u0000${e.s}\u0000${e.o}`);
    if (i === undefined) { const j = byText.get(`${e.f}\u0000${e.o}`); i = j === undefined || j < 0 ? undefined : j; }
    if (i === undefined) { missed.push(e); continue; }
    at.set(i, e);
  }
  return { at, missed };
}
/** 판(ed) 이름으로 틀이 짠 HTML 고르기. 인쇄소용(bleed)이면 그 이름 뒤에 붙은 것(A_l_bleed)을 먼저 */
function pickOutput(outputs, edition, bleed = 0) {
  const exact = (outputs || []).find(o => o.name === edition) || null;
  if (!bleed) return exact;
  const more = (outputs || []).filter(o => o.name !== edition && o.name.startsWith(edition)).sort((a, b) => a.name.length - b.name.length)[0];
  return more || exact;
}
/** 짠 HTML 의 과 머리(.hero)들 → 왼쪽 과 목록 [{ no, title, unit, fields: [] }] */
function heroes(html) {
  const h = String(html || '');
  const list = [];
  let m;
  HERO.lastIndex = 0;
  while ((m = HERO.exec(h))) {
    const chunk = h.slice(m.index, m.index + 4000);
    const t = chunk.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    if (!t) continue;
    const no = (chunk.match(/class="lno"[^>]*>\s*0*(\d+)/) || [, String(list.length + 1)])[1];
    list.push({ no, title: plain(t[1]), unit: '', fields: [] });
  }
  return list;
}
/**
 * 미리보기에서 누른 글이 어느 토막인지 (차례). 같은 점수가 여럿이면 그 쪽(context)에 이웃 토막이 더 많이 보이는 것.
 * 못 찾으면 -1
 */
function locateUnit(units, text, context = '') {
  const a = norm(text);
  if (a.length < 2 || a.length > 3000) return -1;
  const sc = (units || []).map((u) => {
    const b = norm(u.t);
    if (b.length < 2) return 0;
    if (a === b) return 3000 + b.length;
    if (b.includes(a) && a.length >= 4) return 2000 + a.length;
    if (a.includes(b) && b.length >= 4) return 1000 + b.length;
    return 0;
  });
  let top = Math.max(0, ...sc);
  if (!top) {
    (units || []).forEach((u, i) => {
      const b = norm(u.t);
      const n = b.length >= 6 ? commonRun(a, b) : 0;
      if (n >= 6 && n >= 0.5 * Math.min(a.length, b.length)) sc[i] = n;
    });
    top = Math.max(0, ...sc);
    if (!top) return -1;
  }
  const cands = [];
  sc.forEach((v, i) => { if (v === top) cands.push(i); });
  if (cands.length === 1 || !context) return cands[0];
  const c = norm(context);
  let best = cands[0], bestN = -1;
  for (const i of cands) {
    let n = 0; // 가까운 이웃일수록 더 친다
    const mine = norm(units[i].t);
    for (let d = -6; d <= 6; d++) {
      const v = units[i + d];
      if (!d || !v || v.f !== units[i].f) continue;
      const b = norm(v.t);
      if (b.length >= 2 && b !== mine && c.includes(b)) n += 1 / Math.abs(d);
    }
    if (n > bestN) { best = i; bestN = n; }
  }
  return best;
}

module.exports = { mapOutputs, resolveEdits, pickOutput, heroes, locateUnit, lessonCount, LABELS, GROUPS, kindOf, isRef, refText, parseRef, lessonFields, setField, getAt, chaptersUsed, editionOf, norm, locate };
