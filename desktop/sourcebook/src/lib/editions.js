'use strict';
/**
 * 판으로 엮기 — 번역을 마친 책 한 권을 코어 트레이닝판(강사용 지침서 · 참가자 노트),
 * 교회 공과판(교사용 · 초등용 · 중고등용 · 친구 초대 카드), 4주 강의안(공과 세 과를 한 주 한 시간 강의로)으로
 * 다시 엮은 결과를 책(project.editions)에 담고 고치는 부분.
 * 4주 강의안은 서버에 나누기를 묻지 않고 공과판의 과를 네 주로 묶는다(planLecture). 한 주의 내용 모양은 트레이닝판 세션과 같다.
 * 서버(/api/sourcebook/edition)가 나누기(plan) → 세션·과 하나씩(unit) 답을 주면, 여기서 책에 넣는다.
 *
 * project.editions[kind] = {
 *   kind, title, notes[], hint, plannedAt,
 *   units: [{ plan: { title, goal, ..., block_ids[] }, body: null | {...}, status: 'planned'|'built'|'failed', error, builtAt, history: [] }]
 * }
 */
const KINDS = ['training', 'lesson', 'lecture'];
const LABEL = { training: '코어 트레이닝판', lesson: '교회 공과판', lecture: '4주 강의안' };
const UNIT_WORD = { training: '세션', lesson: '과', lecture: '주' };
/** 판마다 찍는 책 (공과판 student 는 예전 「학생용」 자리, 이제 중고등용) */
const BOOKS = {
  training: [['leader', '강사용 지침서'], ['participant', '참가자 노트']],
  lesson: [['teacher', '교사용'], ['elementary', '초등용'], ['student', '중고등용'], ['cards', '친구 초대 카드']],
  lecture: [['leader', '4주 강의안']],
};
/** 내용 모양이 트레이닝판 세션과 같은 판 (진행표·강의·질문·활동·도움말) */
const SESSION_LIKE = new Set(['training', 'lecture']);
const LECTURE_WEEKS = 4;
const PLAN_LIMIT = 140000; // 서버 나누기 한도(150,000자) 안쪽
const UNIT_LIMIT = 55000; // 서버 한 세션 한도(60,000자) 안쪽
const HISTORY_MAX = 30;

const now = () => new Date().toISOString();
const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const int = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : d);
const arr = (v) => (Array.isArray(v) ? v : []);

/** 번역을 마친 문단만 { id, type, text(한국어) } 로 */
function translatedBlocks(project) {
  const out = [];
  for (const s of project.sections || []) for (const b of s.blocks || []) {
    const ko = str(b.ko).trim();
    if (ko && b.status !== 'pending' && b.status !== 'failed') out.push({ id: b.id, type: b.type, text: ko });
  }
  return out;
}
/** 번역이 끝났는지는 책장·진행 숫자와 같게 상태로만 본다 (일부러 비운 문단이 엮기를 막지 않게, 빈 문단은 translatedBlocks 가 뺀다) */
function isFullyTranslated(project) {
  let total = 0;
  for (const s of project.sections || []) for (const b of s.blocks || []) { total++; if (b.status === 'pending' || b.status === 'failed') return false; }
  return total > 0 && translatedBlocks(project).length > 0;
}

/** 글 길이 합이 limit 를 넘으면 문단마다 같은 길이로 줄인다 (나누기는 흐름만 보면 되므로) */
function fit(blocks, limit) {
  const size = (list) => list.reduce((n, b) => n + b.text.length + b.id.length, 0);
  if (size(blocks) <= limit) return blocks;
  let cap = Math.floor(limit / Math.max(1, blocks.length)) - 70;
  // 문단이 너무 많아 한 문단 몫이 아주 작으면 앞에서부터 담는다
  if (cap < 40) {
    const out = [];
    let n = 0;
    for (const b of blocks) {
      const t = b.text.length > 300 ? `${b.text.slice(0, 300)}…` : b.text;
      if (n + t.length + b.id.length > limit) break;
      out.push({ ...b, text: t }); n += t.length + b.id.length;
    }
    return out;
  }
  for (;;) {
    const cut = blocks.map(b => (b.text.length > cap ? { ...b, text: `${b.text.slice(0, cap)}…` } : b));
    if (size(cut) <= limit || cap < 40) return cut;
    cap = Math.floor(cap * 0.9);
  }
}
const planBlocks = (project) => fit(translatedBlocks(project), PLAN_LIMIT);
/** 세션·과 하나의 근거 문단 (나누기가 고른 순서대로). 고른 문단이 없으면 책 전체를 줄여 보낸다 */
function unitBlocks(project, ids) {
  const all = translatedBlocks(project);
  const byId = new Map(all.map(b => [b.id, b]));
  const picked = arr(ids).map(id => byId.get(id)).filter(Boolean);
  return fit(picked.length ? picked : all, UNIT_LIMIT);
}

const edition = (project, kind) => (project.editions && project.editions[kind]) || null;
const progress = (ed) => {
  const units = ed ? arr(ed.units) : [];
  return { total: units.length, built: units.filter(u => u.status === 'built').length, failed: units.filter(u => u.status === 'failed').length };
};
const outline = (ed) => arr(ed && ed.units).map(u => str(u.plan && u.plan.title));
/** 서버에 보낼 세션·과 정보 (문단 id 목록은 따로 보내므로 뺀다) */
function unitRequest(ed, index) {
  const plan = { ...(ed.units[index].plan || {}) };
  delete plan.block_ids;
  return plan;
}

/** 나누기 결과를 책에 넣는다. 이미 엮은 판은 새 나누기로 바뀐다 (나누기 지시는 남긴다) */
function applyPlan(project, kind, plan, at = now()) {
  project.editions = project.editions || {};
  const prev = project.editions[kind];
  project.editions[kind] = {
    kind,
    title: str(plan.title),
    notes: arr(plan.notes).map(str),
    hint: prev ? str(prev.hint) : '',
    plannedAt: at,
    ...(plan.fromPlannedAt ? { fromPlannedAt: str(plan.fromPlannedAt) } : {}),
    units: arr(plan.units).map(u => ({ plan: { ...u, block_ids: arr(u.block_ids).map(str) }, body: null, status: 'planned', error: '', builtAt: '', history: [] })),
  };
  return project.editions[kind];
}

/**
 * 4주 강의안 나누기 — 공과판의 과를 앞에서부터 네 주로 고르게 묶는다 (12과면 한 주에 세 과).
 * 한 주의 근거 문단은 묶인 과들의 근거 문단을 합친 것. 공과판을 아직 나누지 않았으면 null
 * @returns {{ title, units, notes, fromPlannedAt } | null}
 */
function planLecture(project) {
  const les = edition(project, 'lesson');
  const n = les ? arr(les.units).length : 0;
  if (!n) return null;
  const weeks = Math.min(LECTURE_WEEKS, n);
  const units = [];
  for (let w = 0; w < weeks; w++) {
    const from = Math.floor((w * n) / weeks), to = Math.floor(((w + 1) * n) / weeks); // [from, to)
    const picked = les.units.slice(from, to);
    const ids = [];
    const seen = new Set();
    for (const u of picked) for (const id of arr(u.plan && u.plan.block_ids)) if (!seen.has(id)) { seen.add(id); ids.push(str(id)); }
    const name = (u, k) => `${from + k + 1}과 「${stripBlanks(str((u.body && u.body.title) || (u.plan && u.plan.title)))}」`;
    units.push({
      title: picked.length > 1 ? `${from + 1}~${to}과` : `${from + 1}과`,
      minutes: 60,
      lessons: picked.map(name).join(', ').slice(0, 600),
      goal: picked.map(u => str((u.body && u.body.goal) || (u.plan && u.plan.goal))).filter(Boolean).join(' / ').slice(0, 600),
      focus: picked.map((u, k) => `${name(u, k)}: ${str(u.plan && u.plan.focus)}`).join('\n').slice(0, 1500),
      lesson_from: from + 1,
      lesson_to: to,
      block_ids: ids,
    });
  }
  return { title: str(les.title), units, notes: [], fromPlannedAt: les.plannedAt };
}
/**
 * 4주 강의안 한 주를 쓸 때 함께 보낼, 이미 엮은 공과 과들의 요점 (본문·핵심 문장과 빈칸·첫 질문·실천·암송).
 * 강의의 빈칸 정답과 낱말을 공과 책과 맞추려고. 서버 한 주 정보 한도(4,000자) 안에 들게 줄인다
 */
function lectureDigest(project, plan) {
  const les = edition(project, 'lesson');
  // 공과판을 다시 나눠 묶음이 낡았으면 과 번호가 다른 과를 가리킨다 → 요점 없이 원문만으로 쓴다
  if (!les || !plan || lectureStale(project)) return '';
  const from = int(plan.lesson_from), to = int(plan.lesson_to);
  const parts = [];
  for (let k = from; k >= 1 && k <= to && k <= les.units.length; k++) {
    const b = les.units[k - 1].body;
    if (!b) continue;
    const pts = arr(b.word && b.word.points).map(p => str(p.text)).filter(Boolean).join(' / ');
    const q = str(b.share && b.share.questions && b.share.questions[0] && b.share.questions[0].q);
    parts.push([`${k}과 「${stripBlanks(b.title)}」`, b.passage.ref ? `본문 ${b.passage.ref}` : '', pts ? `핵심: ${pts}` : '', q ? `첫 질문: ${q}` : '', b.challenge.student ? `실천: ${b.challenge.student}` : '', b.memory.ref ? `암송 ${b.memory.ref}` : ''].filter(Boolean).join(' · ').slice(0, 800));
  }
  return parts.join('\n').slice(0, 2600);
}
/** 공과판을 그사이 다시 나눠 4주 강의안의 묶음이 맞지 않는지 */
function lectureStale(project) {
  const lec = edition(project, 'lecture');
  const les = edition(project, 'lesson');
  return !!(lec && les && lec.fromPlannedAt && lec.fromPlannedAt !== les.plannedAt);
}

const TRAINING_PARTS = ['subheading', 'say', 'cue', 'scripture', 'discuss', 'activity', 'tip'];
/** 서버 답을 화면·책자가 믿고 쓸 모양으로 (빠진 칸은 빈 글로) */
function normalizeUnit(kind, b) {
  b = b && typeof b === 'object' ? b : {};
  const scripture = (x) => ({ ref: str(x && x.ref), text: str(x && x.text) });
  if (SESSION_LIKE.has(kind)) {
    return {
      title: str(b.title), goal: str(b.goal), minutes: int(b.minutes), passage: scripture(b.passage),
      timeline: arr(b.timeline).map(t => ({ minutes: int(t && t.minutes), what: str(t && t.what) })),
      parts: arr(b.parts).map(p => {
        const k = TRAINING_PARTS.includes(p && p.kind) ? p.kind : 'say';
        // 진행 안내 앞의 ▸ 는 책자가 붙이므로, 글에 들어온 표시는 뗀다
        const text = k === 'cue' ? str(p && p.text).replace(/^\s*[▸▶►•·\-]\s*/, '') : str(p && p.text);
        return { kind: k, text, ref: str(p && p.ref), participant: str(p && p.participant) };
      }),
      notes: arr(b.notes).map(str),
    };
  }
  const sec = (x, keys) => Object.fromEntries(keys.map(k => [k, k === 'minutes' ? int(x && x[k]) : str(x && x[k])]));
  return {
    title: str(b.title), step_label: str(b.step_label), goal: str(b.goal),
    passage: scripture(b.passage), memory: scripture(b.memory),
    materials: arr(b.materials).map(str), devotion: str(b.devotion),
    open: sec(b.open, ['minutes', 'teacher', 'student']),
    word: { ...sec(b.word, ['minutes', 'teacher']), points: arr(b.word && b.word.points).map(p => ({ text: str(p && p.text), teacher_note: str(p && p.teacher_note) })) },
    share: { minutes: int(b.share && b.share.minutes), questions: arr(b.share && b.share.questions).map(q => ({ q: str(q && q.q), help: str(q && q.help) })) },
    challenge: { ...sec(b.challenge, ['minutes', 'teacher', 'student']), kind: b.challenge && b.challenge.kind === 'friends' ? 'friends' : 'lines' },
    close: sec(b.close, ['minutes', 'commitment', 'teacher']),
    momentum: sec(b.momentum, ['teacher', 'card_front']),
    short_version: str(b.short_version),
    // 초등용 (예전에 엮은 과에는 없다 → 책자는 중고등용 글을 그대로 쓴다)
    el: {
      open: str(b.el && b.el.open),
      points: arr(b.el && b.el.points).map(p => ({ text: str(p && p.text) })),
      questions: arr(b.el && b.el.questions).map(q => ({ q: str(q && q.q), help: str(q && q.help) })),
      challenge: str(b.el && b.el.challenge),
      commitment: str(b.el && b.el.commitment),
    },
    notes: arr(b.notes).map(str),
  };
}

/** 같은 나누기(plannedAt)의 그 자리에만 넣는다 — 그사이 다시 나눴으면 버린다 */
function unitAt(project, kind, plannedAt, index) {
  const ed = edition(project, kind);
  if (!ed || ed.plannedAt !== plannedAt) return null;
  return ed.units[index] || null;
}
/** 본문 지문 (FNV-1a 32비트 + 길이) — 다시 쓴 뒤 그대로인지만 알면 된다 */
function sig(v) {
  const t = JSON.stringify(v) || '';
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${t.length}:${h.toString(16)}`;
}
function pushHistory(u, entry) {
  u.history = arr(u.history);
  u.history.push(entry);
  // 통째로 다시 쓴 기록(본문 전체를 담음)은 마지막 하나만 남긴다
  let whole = 0;
  for (let i = u.history.length - 1; i >= 0; i--) if (u.history[i].path === '*' && ++whole > 1) u.history.splice(i, 1);
  if (u.history.length > HISTORY_MAX) u.history.splice(0, u.history.length - HISTORY_MAX);
}
function applyUnit(project, kind, plannedAt, index, body, at = now()) {
  const u = unitAt(project, kind, plannedAt, index);
  if (!u) return false;
  const next = normalizeUnit(kind, body);
  // 다시 쓴 기록은 앞 본문만 통째로 두고, 뒤 본문은 지문만 (책 크기를 서버 한도 안에 두려고)
  if (u.body) pushHistory(u, { at, path: '*', before: u.body, afterSig: sig(next), note: '다시 쓰기' });
  u.body = next;
  u.status = 'built';
  u.error = '';
  u.builtAt = at;
  return true;
}
function failUnit(project, kind, plannedAt, index, message) {
  const u = unitAt(project, kind, plannedAt, index);
  if (!u) return false;
  // 이미 엮은 내용이 있으면(다시 쓰다 실패) 그대로 두고 알림만 남긴다
  if (u.status !== 'built') u.status = 'failed';
  u.error = str(message).slice(0, 300);
  return true;
}

// ── 엮은 글 한 곳 고치기 (경로: 'word.points.1.text' 처럼) ─────────────
const PATH_RE = /^[a-z_]+(\.(\d{1,3}|[a-z_]+))*$/;
function getPath(obj, path) {
  if (!PATH_RE.test(path)) return undefined;
  let cur = obj;
  for (const k of path.split('.')) { if (cur == null || typeof cur !== 'object') return undefined; cur = cur[k]; }
  return cur;
}
function setPath(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  const parent = keys.reduce((o, k) => (o == null ? o : o[k]), obj);
  if (parent == null || typeof parent !== 'object' || typeof parent[last] !== 'string') return false;
  parent[last] = value;
  return true;
}
/**
 * @returns {{ ok: true } | { missing: true } | { conflict: true, theirs: string }}
 * base 는 고치기 시작할 때 본 글. 그사이 다른 곳에서 바뀌었으면 덮어쓰지 않는다
 */
function editPart(project, { kind, plannedAt, index, path, text, base, note = '' }, at = now()) {
  const u = unitAt(project, kind, plannedAt, index);
  const cur = u && u.body ? getPath(u.body, path) : undefined;
  if (typeof cur !== 'string') return { missing: true };
  if (typeof base === 'string' && cur !== base) return { conflict: true, theirs: cur };
  const next = str(text);
  if (next === cur) return { ok: true, same: true };
  setPath(u.body, path, next);
  pushHistory(u, { at, path, before: cur, after: next, note: str(note).slice(0, 200) });
  return { ok: true };
}
/** 그 세션·과의 마지막 고침을 되돌린다. 그 뒤에 또 고쳤으면(글이 다르면) 되돌리지 않는다 */
function undoUnit(project, { kind, plannedAt, index }) {
  const u = unitAt(project, kind, plannedAt, index);
  const h = u && arr(u.history)[u.history.length - 1];
  if (!h) return { none: true };
  if (h.path === '*') {
    if (h.afterSig ? sig(u.body) !== h.afterSig : JSON.stringify(u.body) !== JSON.stringify(h.after)) return { refused: true };
    u.body = h.before;
  } else {
    if (getPath(u.body, h.path) !== h.after) return { refused: true };
    setPath(u.body, h.path, h.before);
  }
  u.history.pop();
  return { ok: true, path: h.path };
}

// ── 빈칸 [[낱말]] ─────────────────────────────────────────
/** 글을 빈칸과 나머지로 나눈다 */
function splitBlanks(text) {
  const out = [];
  const re = /\[\[([^\]\n]{1,60})\]\]/g;
  let last = 0, m;
  const s = str(text);
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ blank: false, text: s.slice(last, m.index) });
    out.push({ blank: true, text: m[1] });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ blank: false, text: s.slice(last) });
  return out;
}
const stripBlanks = (text) => str(text).replace(/\[\[([^\]\n]{1,60})\]\]/g, '$1');

// ── 고치는 곳의 이름 (Claude 에게 「어디를 고치는지」 알릴 때, 화면에 보일 때) ─────
const TRAINING_KIND_LABEL = { subheading: '작은 제목', say: '강의', cue: '진행 안내', scripture: '성경 본문', discuss: '생각 나눔 질문', activity: '활동 진행', tip: '강사 도움말' };
const LESSON_LABEL = {
  title: '과 제목', step_label: '큰 틀', goal: '목표', devotion: '교사 묵상', 'passage.text': '본문', 'passage.ref': '본문 장절', 'memory.text': '암송', 'memory.ref': '암송 장절',
  'open.student': '열기 (학생용)', 'open.teacher': '열기 진행', 'word.teacher': '말씀 진행', 'challenge.student': '다음 걸음 실천 (학생용)', 'challenge.teacher': '다음 걸음 진행',
  'close.commitment': '결단 문장', 'close.teacher': '결단·마무리 진행', 'momentum.teacher': '모멘텀으로 잇기', 'momentum.card_front': '초대 카드 앞면', short_version: '줄여 쓰는 방법',
  'el.open': '열기 (초등용)', 'el.challenge': '다음 걸음 실천 (초등용)', 'el.commitment': '결단 문장 (초등용)',
};
const LESSON_LEARNER = new Set(['title', 'passage.text', 'memory.text', 'open.student', 'challenge.student', 'close.commitment', 'momentum.card_front']);
/** @returns {{ label: string, audience: string }} audience 는 그 글을 읽는 사람 (말투를 정한다) */
function describePath(kind, body, path) {
  if (SESSION_LIKE.has(kind)) {
    // 트레이닝판은 강사·참가자, 4주 강의안은 교사·학생
    const [lead, learnerName, word] = kind === 'lecture' ? ['교사', '학생', '주'] : ['강사', '참가자', '세션'];
    let m;
    if ((m = /^parts\.(\d+)\.(text|participant|ref)$/.exec(path))) {
      const p = arr(body && body.parts)[+m[1]] || {};
      if (m[2] === 'participant') return { label: `활동 (${kind === 'lecture' ? '학생 안내' : '참가자 노트'})`, audience: learnerName };
      if (m[2] === 'ref') return { label: '성경 장절', audience: learnerName };
      const learner = ['say', 'discuss', 'scripture', 'subheading'].includes(p.kind);
      const label = kind === 'lecture' ? ({ tip: '교사 도움말', discuss: '나눔 질문' }[p.kind] || TRAINING_KIND_LABEL[p.kind] || '강의') : (TRAINING_KIND_LABEL[p.kind] || '강의');
      return { label, audience: learner ? `${learnerName} (${lead}가 소리 내어 말하는 글)` : lead };
    }
    if ((m = /^timeline\.(\d+)\.what$/.exec(path))) return { label: `진행표 ${+m[1] + 1}`, audience: lead };
    const fixed = { title: [`${word} 제목`, learnerName], goal: [`${word} 목표`, lead], 'passage.text': ['본문', learnerName], 'passage.ref': ['본문 장절', learnerName] }[path];
    return fixed ? { label: fixed[0], audience: fixed[1] } : { label: path, audience: lead };
  }
  let m;
  if ((m = /^el\.points\.(\d+)\.text$/.exec(path))) return { label: `핵심 문장 ${+m[1] + 1} (초등용)`, audience: '초등학생' };
  if ((m = /^el\.questions\.(\d+)\.(q|help)$/.exec(path))) return m[2] === 'q' ? { label: `나눔 질문 ${+m[1] + 1} (초등용)`, audience: '초등학생' } : { label: `나눔 질문 ${+m[1] + 1} 도움말 (초등용)`, audience: '교사' };
  if (/^el\.(open|challenge|commitment)$/.test(path)) return { label: LESSON_LABEL[path], audience: '초등학생' };
  if ((m = /^word\.points\.(\d+)\.(text|teacher_note)$/.exec(path))) return m[2] === 'text' ? { label: `핵심 문장 ${+m[1] + 1}`, audience: '학생' } : { label: `핵심 문장 ${+m[1] + 1} 설명`, audience: '교사' };
  if ((m = /^share\.questions\.(\d+)\.(q|help)$/.exec(path))) return m[2] === 'q' ? { label: `나눔 질문 ${+m[1] + 1}`, audience: '학생' } : { label: `나눔 질문 ${+m[1] + 1} 도움말`, audience: '교사' };
  if ((m = /^materials\.(\d+)$/.exec(path))) return { label: `준비물 ${+m[1] + 1}`, audience: '교사' };
  return { label: LESSON_LABEL[path] || path, audience: LESSON_LEARNER.has(path) ? '학생' : '교사' };
}
function unitName(kind, index, u) {
  const title = str((u && u.body && u.body.title) || (u && u.plan && u.plan.title));
  if (kind === 'training') return `세션 ${index + 1} 「${stripBlanks(title)}」`;
  if (kind === 'lecture') return `${index + 1}주 「${stripBlanks(title)}」`;
  return `${index + 1}과 「${stripBlanks(title)}」`;
}

module.exports = {
  KINDS, LABEL, UNIT_WORD, BOOKS, SESSION_LIKE, PLAN_LIMIT, UNIT_LIMIT, planLecture, lectureStale, lectureDigest,
  translatedBlocks, isFullyTranslated, planBlocks, unitBlocks, fit,
  edition, progress, outline, unitRequest,
  applyPlan, normalizeUnit, applyUnit, failUnit,
  getPath, setPath, editPart, undoUnit,
  splitBlanks, stripBlanks, describePath, unitName,
};
